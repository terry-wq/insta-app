from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.exceptions import AppException
from app.core.security import create_access_token, hash_password, verify_password
from app.db.models import AdminUser
from app.db.session import get_db
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    SetupAdminRequest,
    SetupStatusResponse,
    TokenResponse,
    UserMeResponse,
)
from app.utils.logger import log_manager

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _set_auth_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    max_age = settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=token,
        max_age=max_age,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        path="/",
    )


@router.get("/setup-status", response_model=SetupStatusResponse)
async def get_setup_status(db: AsyncSession = Depends(get_db)) -> SetupStatusResponse:
    settings = get_settings()
    count_res = await db.execute(select(func.count(AdminUser.id)))
    user_count = int(count_res.scalar_one() or 0)
    env_pw_set = bool(settings.ADMIN_PASSWORD.strip())
    return SetupStatusResponse(
        needs_setup=(user_count == 0 and not env_pw_set),
        admin_username=settings.ADMIN_USERNAME,
        env_password_configured=env_pw_set,
    )


@router.post("/setup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def setup_initial_admin(
    payload: SetupAdminRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    settings = get_settings()
    if settings.ADMIN_PASSWORD.strip():
        raise AppException(
            "La contraseña de administrador ya está definida mediante variables de entorno.",
            code="SETUP_LOCKED",
            status_code=403,
        )

    count_res = await db.execute(select(func.count(AdminUser.id)))
    if int(count_res.scalar_one() or 0) > 0:
        raise AppException(
            "El administrador inicial ya fue configurado.",
            code="SETUP_ALREADY_COMPLETED",
            status_code=403,
        )

    user = AdminUser(
        username=payload.username.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(
        subject=user.username,
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    _set_auth_cookie(response, token)
    await log_manager.log("SUCCESS", "auth", f"Cuenta administradora inicial creada: {user.username}.")

    return TokenResponse(
        access_token=token,
        expires_in_minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES,
        user=UserMeResponse(
            id=user.id,
            username=user.username,
            is_active=user.is_active,
            created_at=user.created_at,
        ),
    )


@router.post("/login", response_model=TokenResponse)
async def login(
    payload: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    settings = get_settings()
    username = payload.username.strip()

    result = await db.execute(select(AdminUser).where(AdminUser.username == username))
    user = result.scalar_one_or_none()

    if user is None or not user.is_active or not verify_password(payload.password, user.password_hash):
        await log_manager.log("WARNING", "auth", f"Intento de inicio de sesión fallido para '{username}'.")
        raise AppException(
            "Credenciales inválidas.",
            code="INVALID_CREDENTIALS",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    token = create_access_token(
        subject=user.username,
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    _set_auth_cookie(response, token)
    await log_manager.log("INFO", "auth", f"Inicio de sesión exitoso en el panel web ({user.username}).")

    return TokenResponse(
        access_token=token,
        expires_in_minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES,
        user=UserMeResponse(
            id=user.id,
            username=user.username,
            is_active=user.is_active,
            created_at=user.created_at,
        ),
    )


@router.post("/logout")
async def logout(response: Response) -> dict[str, bool]:
    settings = get_settings()
    response.delete_cookie(key=settings.COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me", response_model=UserMeResponse)
async def get_me(current_user: AdminUser = Depends(get_current_user)) -> UserMeResponse:
    return UserMeResponse(
        id=current_user.id,
        username=current_user.username,
        is_active=current_user.is_active,
        created_at=current_user.created_at,
    )


@router.post("/change-password")
async def change_password(
    payload: ChangePasswordRequest,
    current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    if not verify_password(payload.current_password, current_user.password_hash):
        raise AppException(
            "La contraseña actual es incorrecta.",
            code="INVALID_CURRENT_PASSWORD",
            status_code=400,
        )

    current_user.password_hash = hash_password(payload.new_password)
    db.add(current_user)
    await db.commit()
    await log_manager.log("INFO", "auth", f"Contraseña actualizada para {current_user.username}.")
    return {"message": "Contraseña actualizada correctamente."}
