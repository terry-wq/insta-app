from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.scheduler import scheduler_manager
from app.db.models import AdminUser, BotSettings
from app.db.session import get_db
from app.schemas.settings import BotSettingsSchema, BotSettingsUpdate
from app.utils.logger import log_manager

router = APIRouter(prefix="/settings", tags=["Bot Settings"])


@router.get("", response_model=BotSettingsSchema)
async def get_bot_settings(
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BotSettingsSchema:
    result = await db.execute(select(BotSettings).where(BotSettings.id == 1))
    cfg = result.scalar_one_or_none()
    if cfg is None:
        cfg = BotSettings(id=1)
        db.add(cfg)
        await db.commit()
        await db.refresh(cfg)
    return BotSettingsSchema.model_validate(cfg)


@router.put("", response_model=BotSettingsSchema)
async def update_bot_settings(
    payload: BotSettingsUpdate,
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BotSettingsSchema:
    result = await db.execute(select(BotSettings).where(BotSettings.id == 1))
    cfg = result.scalar_one_or_none()
    if cfg is None:
        cfg = BotSettings(id=1)
        db.add(cfg)

    cfg.bot_enabled = payload.bot_enabled
    cfg.interval_hours = payload.interval_hours
    cfg.download_stories = payload.download_stories
    cfg.download_posts = payload.download_posts
    cfg.download_reels = payload.download_reels
    cfg.min_delay_seconds = payload.min_delay_seconds
    cfg.max_delay_seconds = payload.max_delay_seconds
    cfg.max_posts_per_user = payload.max_posts_per_user
    cfg.target_usernames = payload.target_usernames
    cfg.exclude_usernames = payload.exclude_usernames

    await db.commit()
    await db.refresh(cfg)

    await scheduler_manager.reschedule(cfg.bot_enabled, cfg.interval_hours)
    await log_manager.log("INFO", "system", "Configuración del bot actualizada.")

    return BotSettingsSchema.model_validate(cfg)
