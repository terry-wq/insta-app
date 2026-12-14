from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.deps import get_current_user
from app.db.models import AdminUser
from app.schemas.instagram import (
    IGAuthActionResponse,
    IGLoginRequest,
    IGStatusResponse,
    IGVerifyCodeRequest,
)
from app.services.ig_client import ig_service

router = APIRouter(prefix="/instagram", tags=["Instagram Account"])


@router.get("/status", response_model=IGStatusResponse)
async def get_instagram_status(
    _current_user: AdminUser = Depends(get_current_user),
) -> IGStatusResponse:
    return IGStatusResponse(
        status=ig_service.status,
        username=ig_service.active_username,
        ig_user_id=ig_service.active_ig_user_id,
        last_error=ig_service.last_error,
        last_verified_at=ig_service.last_verified_at,
    )


@router.post("/login", response_model=IGAuthActionResponse)
async def instagram_login(
    payload: IGLoginRequest,
    _current_user: AdminUser = Depends(get_current_user),
) -> IGAuthActionResponse:
    res = await ig_service.login(
        username=payload.username,
        password=payload.password,
        verification_code=payload.verification_code,
    )
    return IGAuthActionResponse(**res)


@router.post("/verify-2fa", response_model=IGAuthActionResponse)
async def instagram_verify_2fa(
    payload: IGVerifyCodeRequest,
    _current_user: AdminUser = Depends(get_current_user),
) -> IGAuthActionResponse:
    res = await ig_service.verify_2fa(code=payload.code)
    return IGAuthActionResponse(**res)


@router.post("/verify-challenge", response_model=IGAuthActionResponse)
async def instagram_verify_challenge(
    payload: IGVerifyCodeRequest,
    _current_user: AdminUser = Depends(get_current_user),
) -> IGAuthActionResponse:
    res = await ig_service.verify_challenge(code=payload.code)
    return IGAuthActionResponse(**res)


@router.post("/logout")
async def instagram_logout(
    _current_user: AdminUser = Depends(get_current_user),
) -> dict[str, str]:
    await ig_service.logout()
    return {"status": "disconnected", "message": "Sesión de Instagram desconectada."}
