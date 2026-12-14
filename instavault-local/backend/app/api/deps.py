from __future__ import annotations

from typing import Optional
from urllib.parse import urlparse

from fastapi import Depends, HTTPException, Request, WebSocket, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import decode_access_token
from app.db.models import AdminUser
from app.db.session import AsyncSessionLocal, get_db

_MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def _verify_cookie_csrf(request: Request) -> None:
    if request.method not in _MUTATING_METHODS:
        return
    if request.headers.get("X-Requested-With"):
        return
    origin = request.headers.get("origin")
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    if origin and host:
        parsed = urlparse(origin)
        if parsed.netloc == host:
            return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Validación CSRF requerida para sesiones basadas en cookies.",
    )


def _extract_bearer_or_cookie(request: Request) -> tuple[Optional[str], bool]:
    auth_header = request.headers.get("authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        return auth_header.split(" ", 1)[1].strip(), False

    settings = get_settings()
    cookie_token = request.cookies.get(settings.COOKIE_NAME)
    if cookie_token:
        return cookie_token, True
    return None, False


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> AdminUser:
    token, used_cookie = _extract_bearer_or_cookie(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No autenticado. Inicia sesión para continuar.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if used_cookie:
        _verify_cookie_csrf(request)

    payload = decode_access_token(token)
    if not payload or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token inválido o expirado.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    username = str(payload["sub"])
    result = await db.execute(select(AdminUser).where(AdminUser.username == username))
    user = result.scalar_one_or_none()
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario no autorizado o inactivo.",
        )
    return user


async def authenticate_websocket(websocket: WebSocket) -> Optional[AdminUser]:
    settings = get_settings()
    token = websocket.query_params.get("token")
    if not token:
        auth_header = websocket.headers.get("authorization")
        if auth_header and auth_header.lower().startswith("bearer "):
            token = auth_header.split(" ", 1)[1].strip()
    if not token:
        token = websocket.cookies.get(settings.COOKIE_NAME)

    if not token:
        return None

    payload = decode_access_token(token)
    if not payload or not payload.get("sub"):
        return None

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(AdminUser).where(AdminUser.username == str(payload["sub"])))
        user = result.scalar_one_or_none()
        if user and user.is_active:
            return user
    return None
