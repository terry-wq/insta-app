from __future__ import annotations

import asyncio
import logging
from collections import deque
from datetime import datetime, timezone
from typing import Any, Optional

from app.db.models import ActivityLog
from app.db.session import AsyncSessionLocal

logger = logging.getLogger("instavault")


def configure_stdlib_logging(level: str = "INFO") -> None:
    numeric_level = getattr(logging, level.upper(), logging.INFO)
    logging.basicConfig(
        level=numeric_level,
        format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )


class LogManager:
    """Thread/async-safe real-time log broadcaster backed by SQLite ActivityLog."""

    def __init__(self, history_limit: int = 200) -> None:
        self._subscribers: set[asyncio.Queue[dict[str, Any]]] = set()
        self._recent: deque[dict[str, Any]] = deque(maxlen=history_limit)
        self._lock = asyncio.Lock()

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=250)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._subscribers.discard(queue)

    def get_recent_buffer(self) -> list[dict[str, Any]]:
        return list(self._recent)

    async def log(
        self,
        level: str,
        category: str,
        message: str,
        details: Optional[dict[str, Any]] = None,
        persist: bool = True,
    ) -> dict[str, Any]:
        normalized_level = level.upper()
        now = datetime.now(timezone.utc)

        std_level = {
            "ERROR": logging.ERROR,
            "WARNING": logging.WARNING,
            "SUCCESS": logging.INFO,
            "INFO": logging.INFO,
        }.get(normalized_level, logging.INFO)
        logger.log(std_level, "[%s] %s", category, message)

        record_id: Optional[int] = None
        if persist:
            try:
                async with AsyncSessionLocal() as session:
                    entry = ActivityLog(
                        level=normalized_level,
                        category=category,
                        message=message,
                        details=details,
                        created_at=now,
                    )
                    session.add(entry)
                    await session.commit()
                    await session.refresh(entry)
                    record_id = entry.id
            except Exception as exc:
                logger.warning("Failed to persist activity log to SQLite: %s", exc)

        event = {
            "id": record_id,
            "level": normalized_level,
            "category": category,
            "message": message,
            "details": details,
            "created_at": now.isoformat(),
        }

        async with self._lock:
            self._recent.append(event)
            dead: list[asyncio.Queue[dict[str, Any]]] = []
            for queue in self._subscribers:
                try:
                    if queue.full():
                        queue.get_nowait()
                    queue.put_nowait(event)
                except Exception:
                    dead.append(queue)
            for queue in dead:
                self._subscribers.discard(queue)

        return event


log_manager = LogManager()
