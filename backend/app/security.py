from __future__ import annotations

import hmac
import time
from collections import defaultdict, deque
from typing import Deque, Dict, Optional

from fastapi import Header, HTTPException, Request

from app.config import get_settings

# Sliding-window in-memory rate limiter per (client_ip, bucket)
_RATE_BUCKETS: Dict[str, Deque[float]] = defaultdict(deque)


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def enforce_rate_limit(bucket: str, max_per_minute: Optional[int] = None):
    """FastAPI dependency enforcing a per-IP sliding-window rate limit."""
    async def _dependency(request: Request) -> None:
        settings = get_settings()
        limit = max_per_minute or settings.rate_limit_per_minute
        now = time.monotonic()
        window_start = now - 60.0
        key = f"{_client_ip(request)}:{bucket}"
        q = _RATE_BUCKETS[key]
        while q and q[0] < window_start:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(
                status_code=429,
                detail=f"Limite de requisições atingido ({limit}/min). Aguarde alguns segundos.",
            )
        q.append(now)

    return _dependency


async def require_api_key(
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
    authorization: Optional[str] = Header(default=None),
) -> None:
    """Protect mutating/costly routes when API_ACCESS_KEY is configured in environment."""
    settings = get_settings()
    if not settings.is_auth_enabled:
        return

    expected = settings.api_access_key.strip()
    candidate = (x_api_key or "").strip()

    # Also allow Authorization: Bearer <API_ACCESS_KEY or CRON_SECRET>
    if not candidate and authorization and authorization.lower().startswith("bearer "):
        bearer = authorization[7:].strip()
        if settings.cron_secret and hmac.compare_digest(bearer, settings.cron_secret.strip()):
            return
        candidate = bearer

    if not candidate or not hmac.compare_digest(candidate, expected):
        raise HTTPException(
            status_code=401,
            detail="Chave de acesso inválida ou ausente (header X-API-Key).",
        )
