from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import secrets
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import Depends, Header, HTTPException, Request
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import ExternalCache, User, UserActivityLog, get_db

logger = logging.getLogger(__name__)

PBKDF2_ITERATIONS = 200_000
TOKEN_TTL_SECONDS = 7 * 24 * 3600  # 7 days

_CACHED_SECRET: Optional[str] = None


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode((encoded + padding).encode("ascii"))


def get_auth_secret(db: Session) -> str:
    """Resolve persistent HMAC signing secret from env or Neon Postgres."""
    global _CACHED_SECRET
    settings = get_settings()
    if settings.auth_secret.strip():
        return settings.auth_secret.strip()
    if _CACHED_SECRET:
        return _CACHED_SECRET

    row = db.query(ExternalCache).filter(ExternalCache.key == "system:auth_secret").first()
    if row and row.payload_json:
        _CACHED_SECRET = row.payload_json.strip()
        return _CACHED_SECRET

    generated = secrets.token_hex(32)
    try:
        db.add(
            ExternalCache(
                key="system:auth_secret",
                payload_json=generated,
                updated_at=datetime.now(timezone.utc),
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        existing = (
            db.query(ExternalCache).filter(ExternalCache.key == "system:auth_secret").first()
        )
        if existing and existing.payload_json:
            generated = existing.payload_json.strip()
    _CACHED_SECRET = generated
    return generated


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS
    )
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        parts = stored_hash.split("$")
        if len(parts) != 4 or parts[0] != "pbkdf2_sha256":
            return False
        iterations = int(parts[1])
        salt = bytes.fromhex(parts[2])
        expected = bytes.fromhex(parts[3])
        actual = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt, iterations
        )
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def create_access_token(user: User, db: Session) -> str:
    secret = get_auth_secret(db)
    payload = {
        "uid": user.id,
        "u": user.username,
        "r": user.role,
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    payload_b64 = _b64url_encode(
        json.dumps(payload, separators=(",", ":")).encode("utf-8")
    )
    sig = hmac.new(
        secret.encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256
    ).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def decode_access_token(token: str, db: Session) -> Optional[Dict[str, Any]]:
    try:
        parts = token.strip().split(".")
        if len(parts) != 2:
            return None
        payload_b64, sig_b64 = parts
        secret = get_auth_secret(db)
        expected_sig = hmac.new(
            secret.encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256
        ).digest()
        if not hmac.compare_digest(_b64url_encode(expected_sig), sig_b64):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def _extract_ip(request: Optional[Request]) -> Optional[str]:
    if not request:
        return None
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()[:64]
    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return None


def log_user_activity(
    db: Session,
    user: Optional[User],
    action: str,
    target: str = "",
    details: Optional[Dict[str, Any]] = None,
    request: Optional[Request] = None,
) -> None:
    if not user:
        return
    try:
        db.add(
            UserActivityLog(
                user_id=user.id,
                action=action[:48],
                target=(target or "")[:300],
                details=details or {},
                ip_address=_extract_ip(request),
            )
        )
        db.commit()
    except Exception as exc:
        logger.debug("Activity log skipped: %s", exc)
        db.rollback()


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=401,
            detail="Autenticação necessária. Faça login para continuar.",
        )
    token = authorization[7:].strip()
    payload = decode_access_token(token, db)
    if not payload or not payload.get("uid"):
        raise HTTPException(
            status_code=401,
            detail="Sessão inválida ou expirada. Faça login novamente.",
        )
    user = db.query(User).filter(User.id == int(payload["uid"])).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=401,
            detail="Conta desativada ou não encontrada.",
        )
    return user


def require_developer(user: User = Depends(get_current_user)) -> User:
    if user.role != "developer":
        raise HTTPException(
            status_code=403,
            detail="Acesso restrito ao espaço do desenvolvedor.",
        )
    return user
