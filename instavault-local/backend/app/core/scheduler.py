from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger
from sqlalchemy import select

from app.db.models import BotSettings
from app.db.session import AsyncSessionLocal
from app.services.downloader import downloader_service
from app.utils.logger import log_manager

SYNC_JOB_ID = "instavault_auto_sync"


class SchedulerManager:
    def __init__(self) -> None:
        self._scheduler = AsyncIOScheduler(timezone=timezone.utc)
        self._started = False

    async def start(self) -> None:
        if not self._started:
            self._scheduler.start()
            self._started = True

        async with AsyncSessionLocal() as db:
            result = await db.execute(select(BotSettings).where(BotSettings.id == 1))
            cfg = result.scalar_one_or_none()
            if cfg is None:
                cfg = BotSettings(id=1)
                db.add(cfg)
                await db.commit()
                await db.refresh(cfg)

        await self.reschedule(cfg.bot_enabled, cfg.interval_hours)

    async def _scheduled_job(self) -> None:
        await downloader_service.run_sync(trigger="scheduler")

    async def reschedule(self, bot_enabled: bool, interval_hours: float) -> None:
        if not self._started:
            return

        existing = self._scheduler.get_job(SYNC_JOB_ID)
        if not bot_enabled:
            if existing is not None:
                self._scheduler.remove_job(SYNC_JOB_ID)
                await log_manager.log("INFO", "system", "Programador automático desactivado.")
            return

        safe_hours = max(0.25, float(interval_hours))
        trigger = IntervalTrigger(hours=safe_hours, timezone=timezone.utc)
        self._scheduler.add_job(
            self._scheduled_job,
            trigger=trigger,
            id=SYNC_JOB_ID,
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        await log_manager.log(
            "INFO",
            "system",
            f"Programador automático activo: ejecución cada {safe_hours:g} hora(s).",
        )

    def get_next_run_time(self) -> Optional[datetime]:
        if not self._started:
            return None
        job = self._scheduler.get_job(SYNC_JOB_ID)
        return job.next_run_time if job else None

    async def shutdown(self) -> None:
        if self._started:
            self._scheduler.shutdown(wait=False)
            self._started = False


scheduler_manager = SchedulerManager()
