from __future__ import annotations

import asyncio
import logging
import re
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import List, Optional

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from app.auth import (
    create_access_token,
    get_current_user,
    hash_password,
    log_user_activity,
    require_developer,
    verify_password,
)
from app.config import get_settings
from app.database import (
    AirdropTask,
    Project,
    RoadmapSnapshot,
    ScoreHistory,
    User,
    UserActivityLog,
    get_db,
    init_db,
)
from app.security import enforce_rate_limit, require_api_key
from app.schemas import (
    AdminActivityLogResponse,
    AdminCreateUserRequest,
    AdminOverviewResponse,
    AdminProjectItemResponse,
    AdminUpdateUserRequest,
    AdminUserSummaryResponse,
    AnalyzeProjectRequest,
    AuthLoginRequest,
    AuthSetupRequest,
    AuthStatusResponse,
    AuthTokenResponse,
    ChangePasswordRequest,
    DashboardStatsResponse,
    DiscoverProjectItem,
    FomoTokenItem,
    HealthResponse,
    MonitorCheckResponse,
    MonitorToggleRequest,
    ParticipatingToggleRequest,
    ProjectDetailResponse,
    ProjectListItem,
    TaskResponse,
    TaskToggleRequest,
    UpdateProfileRequest,
    UpdateReferralRequest,
    UpdateTelegramRequest,
    UpdateTrackerRequest,
    UserProfileResponse,
    WalletCheckRequest,
)
from app.services.ai_analyzer import AIDueDiligenceAnalyzer
from app.services.airdrop_trackers import check_airdrop_platforms, fetch_galxe_space
from app.services.deep_research import build_deep_metrics
from app.services.fomo_radar import get_fomo_radar
from app.services.monitor import RoadmapMonitor
from app.services.notifier import TelegramNotifier
from app.services.onchain_data import DefiLlamaClient
from app.services.scraper import Web3Scraper, extract_domain, infer_name_from_domain, normalize_url
from app.services.smart_money_radar import (
    get_arkham_whales,
    get_nansen_smart_money,
    lookup_arkham_address,
)
from app.services.wallet_checker import check_wallet_anti_sybil

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

settings = get_settings()
scheduler = AsyncIOScheduler()
roadmap_monitor = RoadmapMonitor()


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug or "project"


def _serialize_project_list_item(p: Project) -> ProjectListItem:
    return ProjectListItem(
        id=p.id,
        name=p.name,
        slug=p.slug,
        url=p.url,
        docs_url=p.docs_url,
        twitter_url=p.twitter_url,
        telegram_url=p.telegram_url,
        instagram_url=p.instagram_url,
        category=p.category,
        chains=p.chains or [],
        tvl_usd=p.tvl_usd,
        funding_usd=p.funding_usd,
        fundamental_score=p.fundamental_score,
        verdict=p.verdict,
        analysis_mode=p.analysis_mode,
        monitoring_enabled=p.monitoring_enabled,
        last_checked_at=p.last_checked_at,
        created_at=p.created_at,
        tasks_total=len(p.tasks),
        tasks_completed=sum(1 for t in p.tasks if t.completed),
        alerts_count=len(p.roadmap_snapshots),
        has_waitlist=bool(p.has_waitlist),
        has_referral=bool(p.has_referral or p.user_referral_link),
        is_participating=bool(p.is_participating),
        waitlist_url=p.waitlist_url,
        user_referral_link=p.user_referral_link,
        cost_model=(p.deep_metrics or {}).get("cost_model"),
        profitability_rating=(p.deep_metrics or {}).get("profitability_rating"),
        fees_30d_usd=(p.deep_metrics or {}).get("fees_30d_usd"),
        hacks_count=int((p.deep_metrics or {}).get("hacks_count") or 0),
        capital_invested_usd=float(p.capital_invested_usd or 0.0),
        gas_spent_usd=float(p.gas_spent_usd or 0.0),
        time_spent_hours=float(p.time_spent_hours or 0.0),
        points_accumulated=p.points_accumulated or "",
        reward_received_usd=float(p.reward_received_usd or 0.0),
    )


def _resolve_user_chat_id(user: User) -> Optional[str]:
    own = (user.telegram_chat_id or "").strip()
    if own:
        return own
    if user.role == "developer":
        return (settings.telegram_chat_id or "").strip() or None
    return None


def _build_admin_user_summary(db: Session, u: User) -> AdminUserSummaryResponse:
    u_projects = db.query(Project).filter(Project.owner_id == u.id).all()
    act_count = (
        db.query(UserActivityLog).filter(UserActivityLog.user_id == u.id).count()
    )
    avg_score = (
        round(sum(p.fundamental_score for p in u_projects) / len(u_projects), 1)
        if u_projects
        else 0.0
    )
    resolved_tg = _resolve_user_chat_id(u)
    return AdminUserSummaryResponse(
        id=u.id,
        username=u.username,
        display_name=u.display_name,
        role=u.role,
        is_active=bool(u.is_active),
        telegram_chat_id=u.telegram_chat_id,
        telegram_connected=bool(resolved_tg),
        avatar_url=u.avatar_url,
        notes=u.notes or "",
        projects_count=len(u_projects),
        approved_count=sum(1 for p in u_projects if p.verdict == "APPROVED"),
        participating_count=sum(1 for p in u_projects if bool(p.is_participating)),
        avg_score=avg_score,
        activity_count=act_count,
        created_at=u.created_at,
        last_login_at=u.last_login_at,
    )


def _get_accessible_project(
    db: Session, project_id: int, current_user: User, allow_developer: bool = False
) -> Project:
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")
    if project.owner_id != current_user.id:
        if not (allow_developer and current_user.role == "developer"):
            raise HTTPException(status_code=404, detail="Projeto não encontrado.")
    return project


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if not settings.is_vercel:
        scheduler.add_job(
            roadmap_monitor.run_scheduled_check,
            trigger="interval",
            minutes=max(5, settings.monitor_interval_minutes),
            id="roadmap_monitor_job",
            replace_existing=True,
        )
        scheduler.start()
    logger.info(
        "Airdrop Alpha Engine started (Vercel: %s, Monitor interval: %d min, Gemini: %s, Telegram: %s)",
        settings.is_vercel,
        settings.monitor_interval_minutes,
        settings.has_gemini_key,
        settings.has_telegram_config,
    )
    yield
    if scheduler.running:
        scheduler.shutdown(wait=False)


app = FastAPI(
    title="Airdrop Alpha & Due Diligence Engine",
    description="Web3 fundamental due diligence, Anti-Sybil strategic task planner, and roadmap monitor.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    return HealthResponse(
        status="ok",
        gemini_configured=settings.has_gemini_key,
        gemini_model=settings.gemini_model,
        telegram_configured=settings.has_telegram_config,
        auth_required=settings.is_auth_enabled,
        monitor_interval_minutes=settings.monitor_interval_minutes,
        scheduler_running=scheduler.running,
    )


# ---------------------------------------------------------------------------
# Authentication & User Session Routes
# ---------------------------------------------------------------------------


@app.get("/api/auth/status", response_model=AuthStatusResponse)
def auth_status(db: Session = Depends(get_db)) -> AuthStatusResponse:
    has_dev = db.query(User).filter(User.role == "developer").first() is not None
    return AuthStatusResponse(initialized=has_dev, auth_required=True)


@app.post(
    "/api/auth/setup",
    response_model=AuthTokenResponse,
    dependencies=[Depends(enforce_rate_limit("auth_setup", max_per_minute=5))],
)
def setup_developer_account(
    payload: AuthSetupRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    if db.query(User).filter(User.role == "developer").first() is not None:
        raise HTTPException(
            status_code=403,
            detail="O sistema já possui uma conta de desenvolvedor configurada.",
        )

    username = re.sub(r"[^a-z0-9._-]", "", payload.username.strip().lower())
    if len(username) < 3:
        raise HTTPException(
            status_code=400,
            detail="Nome de usuário inválido (mínimo 3 caracteres alfanuméricos).",
        )

    now = datetime.now(timezone.utc)
    dev_user = User(
        username=username,
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
        role="developer",
        is_active=True,
        notes="Conta principal do desenvolvedor",
        last_login_at=now,
    )
    db.add(dev_user)
    db.flush()

    # Assign all pre-existing projects in the DB to the developer account
    db.query(Project).filter(Project.owner_id.is_(None)).update(
        {Project.owner_id: dev_user.id}, synchronize_session=False
    )
    db.commit()
    db.refresh(dev_user)

    log_user_activity(db, dev_user, "SETUP_DEVELOPER", dev_user.username, {}, request)
    token = create_access_token(dev_user, db)
    return AuthTokenResponse(
        access_token=token,
        user=UserProfileResponse.model_validate(dev_user),
    )


@app.post(
    "/api/auth/login",
    response_model=AuthTokenResponse,
    dependencies=[Depends(enforce_rate_limit("auth_login", max_per_minute=10))],
)
def login_user(
    payload: AuthLoginRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    username = payload.username.strip().lower()
    user = db.query(User).filter(User.username == username).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=401,
            detail="Usuário ou senha incorretos.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=403,
            detail="Esta conta foi desativada pelo administrador.",
        )

    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)

    log_user_activity(db, user, "LOGIN", user.username, {}, request)
    token = create_access_token(user, db)
    return AuthTokenResponse(
        access_token=token,
        user=UserProfileResponse.model_validate(user),
    )


@app.get("/api/auth/me", response_model=UserProfileResponse)
def get_me(current_user: User = Depends(get_current_user)) -> UserProfileResponse:
    return UserProfileResponse.model_validate(current_user)


@app.post(
    "/api/auth/change-password",
    response_model=UserProfileResponse,
    dependencies=[Depends(enforce_rate_limit("auth_pw", max_per_minute=6))],
)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Senha atual incorreta.")
    current_user.password_hash = hash_password(payload.new_password)
    current_user.must_change_password = False
    db.commit()
    db.refresh(current_user)
    log_user_activity(db, current_user, "CHANGE_PASSWORD", current_user.username, {}, request)
    return UserProfileResponse.model_validate(current_user)


@app.post("/api/auth/dismiss-password-prompt", response_model=UserProfileResponse)
def dismiss_password_prompt(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    current_user.must_change_password = False
    db.commit()
    db.refresh(current_user)
    return UserProfileResponse.model_validate(current_user)


@app.patch("/api/auth/profile", response_model=UserProfileResponse)
def update_user_profile(
    payload: UpdateProfileRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    if payload.display_name is not None:
        cleaned_name = payload.display_name.strip()
        if len(cleaned_name) < 2:
            raise HTTPException(
                status_code=400, detail="Nome precisa ter pelo menos 2 caracteres."
            )
        current_user.display_name = cleaned_name

    if payload.avatar_url is not None:
        raw_avatar = payload.avatar_url.strip()
        if not raw_avatar:
            current_user.avatar_url = None
        else:
            allowed_prefixes = (
                "data:image/jpeg;base64,",
                "data:image/png;base64,",
                "data:image/webp;base64,",
            )
            if not raw_avatar.startswith(allowed_prefixes):
                raise HTTPException(
                    status_code=400,
                    detail="Formato de imagem inválido. Use JPG, PNG ou WebP.",
                )
            if len(raw_avatar) > 350_000:
                raise HTTPException(
                    status_code=400,
                    detail="Imagem muito grande após compressão. Tente novamente.",
                )
            current_user.avatar_url = raw_avatar

    db.commit()
    db.refresh(current_user)
    log_user_activity(db, current_user, "UPDATE_PROFILE", current_user.username, {}, request)
    return UserProfileResponse.model_validate(current_user)


@app.patch("/api/auth/telegram", response_model=UserProfileResponse)
def update_user_telegram(
    payload: UpdateTelegramRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    cleaned = (payload.telegram_chat_id or "").strip()
    if cleaned and not re.match(r"^-?\d{5,20}$", cleaned):
        raise HTTPException(
            status_code=400,
            detail="Chat ID inválido. Use apenas números (ex: 49967820).",
        )
    current_user.telegram_chat_id = cleaned or None
    db.commit()
    db.refresh(current_user)
    log_user_activity(
        db,
        current_user,
        "UPDATE_TELEGRAM",
        cleaned or "removido",
        {},
        request,
    )
    return UserProfileResponse.model_validate(current_user)


# ---------------------------------------------------------------------------
# Exclusive Developer Space Routes (role == "developer" only)
# ---------------------------------------------------------------------------


@app.get("/api/admin/overview", response_model=AdminOverviewResponse)
def admin_overview(
    dev: User = Depends(require_developer),
    db: Session = Depends(get_db),
) -> AdminOverviewResponse:
    users = db.query(User).order_by(User.created_at.asc()).all()
    summaries = [_build_admin_user_summary(db, u) for u in users]
    all_projects = db.query(Project).all()
    total_activities = db.query(UserActivityLog).count()
    searches_count = (
        db.query(UserActivityLog)
        .filter(
            UserActivityLog.action.in_(
                ["FOMO_SEARCH", "DISCOVER_SEARCH", "WALLET_CHECK", "ANALYZE_PROJECT"]
            )
        )
        .count()
    )
    return AdminOverviewResponse(
        total_users=len(users),
        active_users=sum(1 for u in users if u.is_active),
        telegram_connected_users=sum(1 for s in summaries if s.telegram_connected),
        total_projects=len(all_projects),
        approved_projects=sum(1 for p in all_projects if p.verdict == "APPROVED"),
        watchlist_projects=sum(1 for p in all_projects if p.verdict == "WATCHLIST"),
        rejected_projects=sum(1 for p in all_projects if p.verdict == "REJECTED"),
        participating_projects=sum(1 for p in all_projects if bool(p.is_participating)),
        total_activities=total_activities,
        searches_count=searches_count,
        users=summaries,
    )


@app.get("/api/admin/users", response_model=List[AdminUserSummaryResponse])
def admin_list_users(
    dev: User = Depends(require_developer),
    db: Session = Depends(get_db),
) -> List[AdminUserSummaryResponse]:
    users = db.query(User).order_by(User.created_at.asc()).all()
    return [_build_admin_user_summary(db, u) for u in users]


@app.post("/api/admin/users", response_model=AdminUserSummaryResponse)
def admin_create_user(
    payload: AdminCreateUserRequest,
    dev: User = Depends(require_developer),
    db: Session = Depends(get_db),
) -> AdminUserSummaryResponse:
    username = re.sub(r"[^a-z0-9._-]", "", payload.username.strip().lower())
    if len(username) < 3:
        raise HTTPException(
            status_code=400,
            detail="Usuário deve ter pelo menos 3 caracteres (letras, números, . _ -).",
        )
    if db.query(User).filter(User.username == username).first():
        raise HTTPException(
            status_code=409,
            detail=f"O usuário '{username}' já existe.",
        )

    new_user = User(
        username=username,
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=True,
        must_change_password=(payload.role != "developer"),
        notes=payload.notes.strip(),
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    return AdminUserSummaryResponse(
        id=new_user.id,
        username=new_user.username,
        display_name=new_user.display_name,
        role=new_user.role,
        is_active=True,
        notes=new_user.notes or "",
        projects_count=0,
        participating_count=0,
        activity_count=0,
        created_at=new_user.created_at,
        last_login_at=new_user.last_login_at,
    )


@app.patch("/api/admin/users/{user_id}", response_model=AdminUserSummaryResponse)
def admin_update_user(
    user_id: int,
    payload: AdminUpdateUserRequest,
    dev: User = Depends(require_developer),
    db: Session = Depends(get_db),
) -> AdminUserSummaryResponse:
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")
    if user.id == dev.id and payload.is_active is False:
        raise HTTPException(
            status_code=400, detail="Você não pode desativar sua própria conta."
        )
    if payload.display_name is not None:
        user.display_name = payload.display_name.strip()
    if payload.password is not None and payload.password.strip():
        user.password_hash = hash_password(payload.password)
        if user.role != "developer":
            user.must_change_password = True
    if payload.is_active is not None:
        user.is_active = payload.is_active
    if payload.notes is not None:
        user.notes = payload.notes.strip()
    db.commit()
    db.refresh(user)

    u_projects = db.query(Project).filter(Project.owner_id == user.id).all()
    act_count = (
        db.query(UserActivityLog).filter(UserActivityLog.user_id == user.id).count()
    )
    return AdminUserSummaryResponse(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        role=user.role,
        is_active=bool(user.is_active),
        notes=user.notes or "",
        projects_count=len(u_projects),
        participating_count=sum(1 for p in u_projects if bool(p.is_participating)),
        activity_count=act_count,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
    )


@app.delete("/api/admin/users/{user_id}")
def admin_delete_user(
    user_id: int,
    dev: User = Depends(require_developer),
    db: Session = Depends(get_db),
) -> dict:
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")
    if user.id == dev.id:
        raise HTTPException(
            status_code=400, detail="Você não pode excluir sua própria conta de desenvolvedor."
        )
    # Delete projects owned by this user
    db.query(Project).filter(Project.owner_id == user.id).delete()
    db.delete(user)
    db.commit()
    return {"deleted": True, "id": user_id}


@app.get("/api/admin/activity", response_model=List[AdminActivityLogResponse])
def admin_list_activity(
    user_id: Optional[int] = Query(default=None),
    action: Optional[str] = Query(default=None),
    limit: int = Query(default=80, ge=1, le=200),
    dev: User = Depends(require_developer),
    db: Session = Depends(get_db),
) -> List[AdminActivityLogResponse]:
    q = db.query(UserActivityLog).order_by(UserActivityLog.created_at.desc())
    if user_id is not None:
        q = q.filter(UserActivityLog.user_id == user_id)
    if action and action != "ALL":
        q = q.filter(UserActivityLog.action == action)
    logs = q.limit(limit).all()

    users_map = {u.id: u for u in db.query(User).all()}
    items: List[AdminActivityLogResponse] = []
    for lg in logs:
        u = users_map.get(lg.user_id)
        items.append(
            AdminActivityLogResponse(
                id=lg.id,
                user_id=lg.user_id,
                username=u.username if u else "desconhecido",
                display_name=u.display_name if u else "Desconhecido",
                action=lg.action,
                target=lg.target,
                details=lg.details or {},
                ip_address=lg.ip_address,
                created_at=lg.created_at,
            )
        )
    return items


@app.get("/api/admin/projects", response_model=List[AdminProjectItemResponse])
def admin_list_all_projects(
    user_id: Optional[int] = Query(default=None),
    scope: str = Query(default="all", description="all or guests"),
    dev: User = Depends(require_developer),
    db: Session = Depends(get_db),
) -> List[AdminProjectItemResponse]:
    q = db.query(Project).order_by(Project.created_at.desc())
    if user_id is not None:
        q = q.filter(Project.owner_id == user_id)
    elif scope == "guests":
        q = q.filter(Project.owner_id != dev.id)
    projects = q.all()
    users_map = {u.id: u for u in db.query(User).all()}
    result: List[AdminProjectItemResponse] = []
    for p in projects:
        base = _serialize_project_list_item(p).model_dump()
        u = users_map.get(p.owner_id) if p.owner_id else None
        result.append(
            AdminProjectItemResponse(
                **base,
                owner_id=p.owner_id,
                owner_username=u.username if u else None,
                owner_display_name=u.display_name if u else None,
            )
        )
    return result


@app.get("/api/stats", response_model=DashboardStatsResponse)
def get_dashboard_stats(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardStatsResponse:
    projects = db.query(Project).filter(Project.owner_id == current_user.id).all()
    project_ids = [p.id for p in projects]
    tasks = (
        db.query(AirdropTask).filter(AirdropTask.project_id.in_(project_ids)).all()
        if project_ids
        else []
    )
    alerts_count = (
        db.query(RoadmapSnapshot)
        .filter(RoadmapSnapshot.project_id.in_(project_ids))
        .count()
        if project_ids
        else 0
    )

    total_capital = sum(float(p.capital_invested_usd or 0.0) for p in projects)
    total_gas = sum(float(p.gas_spent_usd or 0.0) for p in projects)
    total_hours = sum(float(p.time_spent_hours or 0.0) for p in projects)
    total_rewards = sum(float(p.reward_received_usd or 0.0) for p in projects)

    return DashboardStatsResponse(
        total_projects=len(projects),
        approved_projects=sum(1 for p in projects if p.verdict == "APPROVED"),
        watchlist_projects=sum(1 for p in projects if p.verdict == "WATCHLIST"),
        rejected_projects=sum(1 for p in projects if p.verdict == "REJECTED"),
        participating_projects=sum(1 for p in projects if bool(p.is_participating)),
        total_tasks=len(tasks),
        completed_tasks=sum(1 for t in tasks if t.completed),
        monitored_projects=sum(1 for p in projects if p.monitoring_enabled),
        roadmap_alerts=alerts_count,
        total_capital_usd=round(total_capital, 2),
        total_gas_usd=round(total_gas, 2),
        total_hours=round(total_hours, 2),
        total_rewards_usd=round(total_rewards, 2),
        net_roi_usd=round(total_rewards - total_gas, 2),
    )


@app.get("/api/discover", response_model=List[DiscoverProjectItem])
async def discover_projects(
    request: Request,
    min_tvl: float = Query(default=100_000, ge=0),
    max_tvl: float = Query(default=1_000_000_000, ge=0),
    chain: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    sort: str = Query(default="profitability"),
    limit: int = Query(default=24, ge=1, le=60),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[DiscoverProjectItem]:
    if search and search.strip():
        log_user_activity(
            db,
            current_user,
            "DISCOVER_SEARCH",
            search.strip(),
            {"chain": chain or "ALL", "sort": sort},
            request,
        )
    defillama = DefiLlamaClient()
    gems = await defillama.discover_tokenless_gems(
        min_tvl=min_tvl,
        max_tvl=max_tvl,
        chain=chain,
        search=search,
        sort=sort,
        limit=limit,
    )
    existing_slugs = {
        (p.slug or "").lower()
        for p in db.query(Project.slug)
        .filter(Project.owner_id == current_user.id)
        .all()
        if p.slug
    }
    return [
        DiscoverProjectItem(
            **g,
            already_analyzed=(g["slug"].lower() in existing_slugs),
        )
        for g in gems
    ]


@app.get("/api/fomo/radar", response_model=List[FomoTokenItem])
async def fomo_radar(
    request: Request,
    radar_mode: str = Query(default="all", description="all, off_radar, pumping, buy_pressure"),
    chain: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    min_liquidity: float = Query(default=10_000, ge=0),
    sort: str = Query(default="fomo_score"),
    limit: int = Query(default=30, ge=1, le=60),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[FomoTokenItem]:
    if search and search.strip():
        log_user_activity(
            db,
            current_user,
            "FOMO_SEARCH",
            search.strip(),
            {"chain": chain or "all", "radar_mode": radar_mode},
            request,
        )
    items = await get_fomo_radar(
        radar_mode=radar_mode,
        chain=chain,
        search=search,
        min_liquidity=min_liquidity,
        sort=sort,
        limit=limit,
    )
    return [FomoTokenItem(**item) for item in items]


@app.get("/api/radar/nansen")
async def nansen_smart_money_radar(
    request: Request,
    chain: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    sort: str = Query(default="smart_score"),
    limit: int = Query(default=24, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if search and search.strip():
        log_user_activity(
            db,
            current_user,
            "NANSEN_SEARCH",
            search.strip(),
            {"chain": chain or "all", "sort": sort},
            request,
        )
    return await get_nansen_smart_money(
        chain=chain,
        search=search,
        sort=sort,
        limit=limit,
    )


@app.get("/api/radar/arkham")
async def arkham_whales_radar(
    request: Request,
    category: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if search and search.strip():
        log_user_activity(
            db,
            current_user,
            "ARKHAM_SEARCH",
            search.strip(),
            {"category": category or "all"},
            request,
        )
    return await get_arkham_whales(category=category, search=search)


@app.post(
    "/api/radar/arkham/lookup",
    dependencies=[Depends(enforce_rate_limit("wallet", max_per_minute=15))],
)
async def arkham_address_lookup(
    payload: WalletCheckRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        result = await lookup_arkham_address(payload.address)
        log_user_activity(
            db,
            current_user,
            "ARKHAM_LOOKUP",
            payload.address.strip(),
            {"whale_tier": result.get("whale_tier"), "wallet_type": result.get("wallet_type")},
            request,
        )
        return result
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/projects", response_model=List[ProjectListItem])
def list_projects(
    request: Request,
    verdict: Optional[str] = Query(default=None, description="Filter by APPROVED, WATCHLIST, or REJECTED"),
    participating: Optional[bool] = Query(default=None, description="Filter only projects the user is participating in"),
    search: Optional[str] = Query(default=None, description="Search by name, category, or URL"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[ProjectListItem]:
    query = (
        db.query(Project)
        .filter(Project.owner_id == current_user.id)
        .order_by(Project.fundamental_score.desc(), Project.created_at.desc())
    )
    if verdict and verdict.upper() in {"APPROVED", "WATCHLIST", "REJECTED"}:
        query = query.filter(Project.verdict == verdict.upper())
    if participating is True:
        query = query.filter(Project.is_participating.is_(True))

    projects = query.all()
    if search and search.strip():
        needle = search.strip().lower()
        projects = [
            p
            for p in projects
            if needle in (p.name or "").lower()
            or needle in (p.category or "").lower()
            or needle in (p.url or "").lower()
            or any(needle in str(c).lower() for c in (p.chains or []))
        ]

    return [_serialize_project_list_item(p) for p in projects]


@app.get("/api/projects/{project_id}", response_model=ProjectDetailResponse)
def get_project_detail(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    project = _get_accessible_project(
        db, project_id, current_user, allow_developer=True
    )
    return ProjectDetailResponse.model_validate(project)


@app.post(
    "/api/projects/analyze",
    response_model=ProjectDetailResponse,
    dependencies=[
        Depends(require_api_key),
        Depends(enforce_rate_limit("analyze", max_per_minute=12)),
    ],
)
async def analyze_project(
    payload: AnalyzeProjectRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    normalized = normalize_url(str(payload.url))
    existing = (
        db.query(Project)
        .filter(Project.owner_id == current_user.id, Project.url == normalized)
        .first()
    )

    if existing and not payload.force_refresh:
        return ProjectDetailResponse.model_validate(existing)

    previous_score = existing.fundamental_score if existing else None
    previous_verdict = existing.verdict if existing else None

    scraper = Web3Scraper()
    defillama = DefiLlamaClient()
    analyzer = AIDueDiligenceAnalyzer()
    notifier = TelegramNotifier()

    inferred_domain = extract_domain(normalized)
    inferred_name = infer_name_from_domain(inferred_domain)
    inferred_slug = _slugify(inferred_name)

    # Phase 1: Run scraping, DefiLlama, 5 airdrop platforms, and Galxe IN PARALLEL
    scraped, onchain, airdrop_platforms, galxe_space = await asyncio.gather(
        scraper.scrape_project(
            url=normalized,
            explicit_docs_url=str(payload.docs_url) if payload.docs_url else None,
        ),
        defillama.fetch_metrics(
            project_name=inferred_name,
            domain=inferred_domain,
        ),
        check_airdrop_platforms(
            project_name=inferred_name,
            slug=inferred_slug,
        ),
        fetch_galxe_space(inferred_name),
    )

    # Phase 2: Run AI Due Diligence (Gemini Structured Outputs with retry or heuristic fallback)
    report, analysis_mode = await analyzer.analyze(scraped, onchain)

    # If Gemini/DefiLlama resolved a substantially different name than domain, enrich Galxe if missed
    resolved_name = report.project_name
    if not galxe_space and resolved_name.lower() != inferred_name.lower():
        galxe_space = await fetch_galxe_space(resolved_name)

    now = datetime.now(timezone.utc)
    if existing:
        project = existing
        # Replace old tasks on refresh
        db.query(AirdropTask).filter(AirdropTask.project_id == project.id).delete()
    else:
        project = Project(url=normalized, owner_id=current_user.id)
        db.add(project)

    project.name = report.project_name
    project.slug = onchain.slug or _slugify(report.project_name)
    project.docs_url = scraped.docs_url
    project.github_url = scraped.github_url or onchain.defillama_github
    project.twitter_url = scraped.twitter_url or onchain.defillama_twitter
    project.discord_url = scraped.discord_url
    project.telegram_url = scraped.telegram_url
    project.instagram_url = scraped.instagram_url

    # Build complete deduplicated attachment of all linked project channels
    eco_links: List[dict] = []
    seen_eco: set[str] = set()

    def _add_eco(label: str, kind: str, link_url: Optional[str]) -> None:
        if not link_url:
            return
        clean = link_url.strip().rstrip("/")
        if clean and clean.lower() not in seen_eco:
            seen_eco.add(clean.lower())
            eco_links.append({"label": label, "type": kind, "url": link_url.strip()})

    _add_eco("Site Oficial", "website", onchain.official_url or normalized)
    if onchain.official_url and normalize_url(onchain.official_url) != normalized:
        _add_eco("App / dApp", "app", normalized)
    _add_eco("X (Twitter)", "twitter", project.twitter_url)
    _add_eco("Telegram", "telegram", project.telegram_url)
    _add_eco("Instagram", "instagram", project.instagram_url)
    _add_eco("Discord", "discord", project.discord_url)
    _add_eco("GitHub", "github", project.github_url)
    _add_eco("Documentação / Docs", "docs", project.docs_url)
    _add_eco("Roadmap", "roadmap", scraped.roadmap_url)
    _add_eco("Waitlist / Early Access", "waitlist", scraped.waitlist_url)
    _add_eco("Programa de Referral / Pontos", "referral", scraped.referral_url)
    if onchain.slug:
        _add_eco("DefiLlama", "analytics", f"https://defillama.com/protocol/{onchain.slug}")
    for idx, audit_u in enumerate(onchain.audit_links[:4], start=1):
        _add_eco(f"Auditoria #{idx}", "audit", audit_u)
    for extra in scraped.extra_links:
        _add_eco(extra["label"], extra["type"], extra["url"])

    project.ecosystem_links = eco_links

    # Merge DefiLlama chains + detected chains from website/docs text
    merged_chains = list(onchain.chains)
    for ch in scraped.detected_chains:
        if ch not in merged_chains:
            merged_chains.append(ch)

    project.category = report.category or onchain.category
    project.chains = merged_chains
    project.chain_tvls = onchain.chain_tvls
    project.tvl_usd = onchain.tvl_usd
    project.tvl_change_7d = onchain.tvl_change_7d
    project.funding_usd = onchain.total_funding_usd
    project.investors = onchain.investors

    if scraped.github_metrics:
        project.github_stars = scraped.github_metrics.stars
        project.github_repos_count = scraped.github_metrics.repos_count
        project.github_last_push = scraped.github_metrics.last_push

    project.fundamental_score = report.fundamental_score
    project.verdict = report.verdict
    project.analysis_mode = analysis_mode
    project.score_breakdown = report.score_breakdown.model_dump()
    project.deep_metrics = build_deep_metrics(
        scraped=scraped,
        onchain=onchain,
        fundamental_score=report.fundamental_score,
        airdrop_platforms=airdrop_platforms,
        galxe_space=galxe_space,
    )
    project.executive_summary = report.executive_summary
    project.bull_case = report.bull_case
    project.red_flags = report.red_flags
    project.roadmap_summary = report.roadmap_summary
    project.roadmap_url = scraped.roadmap_url
    project.roadmap_milestones = [m.model_dump() for m in report.roadmap_milestones]
    project.has_waitlist = scraped.has_waitlist
    project.waitlist_url = scraped.waitlist_url or project.waitlist_url
    project.has_referral = scraped.has_referral or bool(project.user_referral_link)
    project.referral_url = scraped.referral_url
    project.waitlist_notes = scraped.waitlist_notes
    project.anti_sybil_strategy = report.anti_sybil_strategy

    project.monitored_url = scraped.monitored_url
    project.monitoring_enabled = report.fundamental_score >= 50
    project.last_content_hash = scraped.content_hash
    project.last_content_snapshot = scraped.monitored_text_snapshot
    project.last_checked_at = now

    db.flush()

    for task_data in report.strategic_tasks:
        db.add(
            AirdropTask(
                project_id=project.id,
                title=task_data.title,
                description=task_data.description,
                category=task_data.category,
                priority=task_data.priority,
                frequency=task_data.frequency,
                estimated_cost_usd=task_data.estimated_cost_usd,
                anti_sybil_tip=task_data.anti_sybil_tip,
                action_url=task_data.action_url,
            )
        )

    # Record Score History snapshot
    db.add(
        ScoreHistory(
            project_id=project.id,
            score=project.fundamental_score,
            verdict=project.verdict,
            analysis_mode=analysis_mode,
            tvl_usd=project.tvl_usd,
            fees_30d_usd=onchain.fees_30d_usd,
            recorded_at=now,
        )
    )

    db.commit()
    db.refresh(project)

    log_user_activity(
        db,
        current_user,
        "ANALYZE_PROJECT",
        f"{project.name} ({project.url})",
        {
            "project_id": project.id,
            "score": project.fundamental_score,
            "verdict": project.verdict,
            "mode": analysis_mode,
        },
        request,
    )

    # Notify Telegram on score upgrades/drops or newly approved projects (per-user chat_id)
    user_chat_id = _resolve_user_chat_id(current_user)
    if user_chat_id:
        if previous_score is not None and previous_verdict is not None:
            crossed_approved = previous_score < 70 and project.fundamental_score >= 70
            big_delta = abs(project.fundamental_score - previous_score) >= 10
            if crossed_approved or big_delta:
                await notifier.send_score_change_alert(
                    project_name=project.name,
                    url=project.url,
                    old_score=previous_score,
                    new_score=project.fundamental_score,
                    old_verdict=previous_verdict,
                    new_verdict=project.verdict,
                    chat_id=user_chat_id,
                )
        elif project.fundamental_score >= 70:
            await notifier.send_project_approved_alert(
                project_name=project.name,
                url=project.url,
                score=project.fundamental_score,
                category=project.category,
                tvl_usd=project.tvl_usd,
                funding_usd=project.funding_usd,
                executive_summary=project.executive_summary,
                top_tasks=[t.title for t in project.tasks],
                chains=project.chains,
                links=project.ecosystem_links,
                chat_id=user_chat_id,
            )

    return ProjectDetailResponse.model_validate(project)


@app.delete(
    "/api/projects/{project_id}",
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("write"))],
)
def delete_project(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = _get_accessible_project(db, project_id, current_user, allow_developer=True)
    db.delete(project)
    db.commit()
    return {"deleted": True, "id": project_id}


@app.patch(
    "/api/projects/{project_id}/participating",
    response_model=ProjectDetailResponse,
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("write"))],
)
def update_project_participating(
    project_id: int,
    payload: ParticipatingToggleRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    project = _get_accessible_project(db, project_id, current_user)
    project.is_participating = payload.is_participating
    db.commit()
    db.refresh(project)
    log_user_activity(
        db,
        current_user,
        "TOGGLE_PARTICIPATING",
        project.name,
        {"project_id": project.id, "is_participating": payload.is_participating},
        request,
    )
    return ProjectDetailResponse.model_validate(project)


@app.patch(
    "/api/projects/{project_id}/monitoring",
    response_model=ProjectDetailResponse,
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("write"))],
)
def update_monitoring(
    project_id: int,
    payload: MonitorToggleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    project = _get_accessible_project(db, project_id, current_user)
    project.monitoring_enabled = payload.monitoring_enabled
    if payload.monitored_url:
        project.monitored_url = normalize_url(str(payload.monitored_url))
    db.commit()
    db.refresh(project)
    return ProjectDetailResponse.model_validate(project)


@app.patch(
    "/api/projects/{project_id}/referral",
    response_model=ProjectDetailResponse,
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("write"))],
)
def update_project_referral(
    project_id: int,
    payload: UpdateReferralRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    project = _get_accessible_project(db, project_id, current_user)
    if payload.user_referral_link is not None:
        cleaned_ref = payload.user_referral_link.strip()
        project.user_referral_link = cleaned_ref or None
        if cleaned_ref:
            project.has_referral = True
    if payload.waitlist_url is not None:
        cleaned_wl = payload.waitlist_url.strip()
        project.waitlist_url = cleaned_wl or None
        if cleaned_wl:
            project.has_waitlist = True
    db.commit()
    db.refresh(project)
    return ProjectDetailResponse.model_validate(project)


@app.patch(
    "/api/projects/{project_id}/tracker",
    response_model=ProjectDetailResponse,
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("write"))],
)
def update_project_tracker(
    project_id: int,
    payload: UpdateTrackerRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    project = _get_accessible_project(db, project_id, current_user)
    project.capital_invested_usd = payload.capital_invested_usd
    project.gas_spent_usd = payload.gas_spent_usd
    project.time_spent_hours = payload.time_spent_hours
    project.points_accumulated = payload.points_accumulated.strip()
    project.reward_received_usd = payload.reward_received_usd
    project.investment_notes = payload.investment_notes.strip()
    db.commit()
    db.refresh(project)
    return ProjectDetailResponse.model_validate(project)


@app.post(
    "/api/projects/{project_id}/check-updates",
    response_model=MonitorCheckResponse,
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("monitor", max_per_minute=15))],
)
async def check_project_updates(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MonitorCheckResponse:
    project = _get_accessible_project(db, project_id, current_user, allow_developer=True)
    return await roadmap_monitor.check_project(db, project)


@app.get(
    "/api/monitor/run-all",
    response_model=List[MonitorCheckResponse],
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("monitor", max_per_minute=6))],
)
@app.post(
    "/api/monitor/run-all",
    response_model=List[MonitorCheckResponse],
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("monitor", max_per_minute=6))],
)
async def run_all_monitors() -> List[MonitorCheckResponse]:
    return await roadmap_monitor.run_scheduled_check()


@app.patch(
    "/api/tasks/{task_id}",
    response_model=TaskResponse,
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("write"))],
)
def toggle_task(
    task_id: int,
    payload: TaskToggleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskResponse:
    task = db.query(AirdropTask).filter(AirdropTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Tarefa não encontrada.")
    _get_accessible_project(db, task.project_id, current_user)
    task.completed = payload.completed
    task.completed_at = datetime.now(timezone.utc) if payload.completed else None
    db.commit()
    db.refresh(task)
    return TaskResponse.model_validate(task)


@app.post(
    "/api/notifications/test",
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("notify", max_per_minute=6))],
)
async def test_telegram_notification(
    current_user: User = Depends(get_current_user),
) -> dict:
    chat_id = _resolve_user_chat_id(current_user)
    if not chat_id:
        return {
            "sent": False,
            "reason": "Configure seu Telegram Chat ID primeiro para receber alertas.",
        }
    notifier = TelegramNotifier()
    return await notifier.send_test_alert(
        chat_id=chat_id, display_name=current_user.display_name
    )


@app.post(
    "/api/wallet/check",
    dependencies=[Depends(require_api_key), Depends(enforce_rate_limit("wallet", max_per_minute=15))],
)
async def check_wallet_health(
    payload: WalletCheckRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        result = await check_wallet_anti_sybil(payload.address)
        log_user_activity(
            db,
            current_user,
            "WALLET_CHECK",
            payload.address.strip(),
            {
                "wallet_type": result.get("wallet_type"),
                "sybil_score": result.get("sybil_score"),
            },
            request,
        )
        return result
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
