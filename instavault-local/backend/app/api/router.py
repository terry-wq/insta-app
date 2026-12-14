from __future__ import annotations

from fastapi import APIRouter

from app.api.endpoints import (
    auth,
    bot,
    instagram_account,
    live,
    logs,
    media,
    settings,
)

api_router = APIRouter()

api_router.include_router(auth.router)
api_router.include_router(instagram_account.router)
api_router.include_router(settings.router)
api_router.include_router(bot.router)
api_router.include_router(media.router)
api_router.include_router(live.router)
api_router.include_router(logs.router)
