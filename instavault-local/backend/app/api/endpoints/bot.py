from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.scheduler import scheduler_manager
from app.db.models import AdminUser, BotSettings
from app.db.session import get_db
from app.schemas.settings import BotStatusResponse
from app.services.downloader import downloader_service
from app.services.ig_client import ig_service

router = APIRouter(prefix="/bot", tags=["Bot Control"])


@router.get("/status", response_model=BotStatusResponse)
async def get_bot_status(
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BotStatusResponse:
    res = await db.execute(select(BotSettings).where(BotSettings.id == 1))
    cfg = res.scalar_one_or_none()
    next_run = scheduler_manager.get_next_run_time()
    runtime = downloader_service.get_status()

    return BotStatusResponse(
        is_running=runtime["is_running"],
        stop_requested=runtime["stop_requested"],
        bot_enabled=bool(cfg.bot_enabled) if cfg else False,
        ig_status=ig_service.status,
        current_username=runtime["current_username"],
        started_at=runtime["started_at"],
        last_run_at=runtime["last_run_at"],
        next_run_at=next_run.isoformat() if next_run else None,
        last_summary=runtime["last_summary"],
    )


@router.post("/run")
async def run_bot_now(
    _current_user: AdminUser = Depends(get_current_user),
) -> dict[str, object]:
    return await downloader_service.trigger_manual_run()


@router.post("/stop")
async def stop_bot(
    _current_user: AdminUser = Depends(get_current_user),
) -> dict[str, object]:
    return downloader_service.request_stop()
