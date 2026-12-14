from __future__ import annotations

import asyncio
import random
from datetime import datetime, timezone
from typing import Any, Optional

from instagrapi.exceptions import (
    ChallengeRequired,
    LoginRequired,
    PleaseWaitFewMinutes,
    RateLimitError,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.db.models import BotSettings, MediaItem, TrackedUser
from app.db.session import AsyncSessionLocal
from app.services.ig_client import ig_service
from app.services.storage import storage_service
from app.utils.files import build_media_rel_path
from app.utils.logger import log_manager


class DownloaderService:
    """Coordinates automated and manual Instagram sync cycles with deduplication and jitter."""

    def __init__(self) -> None:
        self._run_lock = asyncio.Lock()
        self._is_running: bool = False
        self._stop_requested: bool = False
        self._current_username: Optional[str] = None
        self._started_at: Optional[datetime] = None
        self._last_run_at: Optional[datetime] = None
        self._last_summary: Optional[dict[str, Any]] = None
        self._active_task: Optional[asyncio.Task[None]] = None

    @property
    def is_running(self) -> bool:
        return self._is_running

    def get_status(self) -> dict[str, Any]:
        return {
            "is_running": self._is_running,
            "stop_requested": self._stop_requested,
            "current_username": self._current_username,
            "started_at": self._started_at.isoformat() if self._started_at else None,
            "last_run_at": self._last_run_at.isoformat() if self._last_run_at else None,
            "last_summary": self._last_summary,
        }

    async def trigger_manual_run(self) -> dict[str, Any]:
        if self._is_running:
            raise AppException(
                "Ya hay una sincronización en curso.",
                code="BOT_ALREADY_RUNNING",
                status_code=409,
            )
        if ig_service.status != "connected":
            raise AppException(
                "La cuenta bot de Instagram no está conectada.",
                code="IG_NOT_CONNECTED",
                status_code=400,
            )

        self._active_task = asyncio.create_task(self.run_sync(trigger="manual"))
        return {"started": True, "message": "Ejecución manual iniciada en segundo plano."}

    def request_stop(self) -> dict[str, Any]:
        if not self._is_running:
            return {"stopping": False, "message": "El bot no está ejecutándose actualmente."}
        self._stop_requested = True
        return {"stopping": True, "message": "Se solicitó detener la ejecución actual tras finalizar el elemento en curso."}

    async def _get_or_create_settings(self, db: AsyncSession) -> BotSettings:
        result = await db.execute(select(BotSettings).where(BotSettings.id == 1))
        cfg = result.scalar_one_or_none()
        if cfg is None:
            cfg = BotSettings(id=1)
            db.add(cfg)
            await db.commit()
            await db.refresh(cfg)
        return cfg

    async def _upsert_tracked_user(
        self,
        db: AsyncSession,
        ig_user_id: str,
        username: str,
        full_name: Optional[str],
        avatar_url: Optional[str],
    ) -> TrackedUser:
        result = await db.execute(select(TrackedUser).where(TrackedUser.ig_user_id == ig_user_id))
        user = result.scalar_one_or_none()
        avatar_rel = await storage_service.save_avatar_if_needed(username, avatar_url)
        now = datetime.now(timezone.utc)

        if user is None:
            user = TrackedUser(
                ig_user_id=ig_user_id,
                username=username,
                full_name=full_name,
                avatar_rel_path=avatar_rel,
                last_checked_at=now,
            )
            db.add(user)
            await db.flush()
        else:
            user.username = username
            if full_name:
                user.full_name = full_name
            if avatar_rel:
                user.avatar_rel_path = avatar_rel
            user.last_checked_at = now
        return user

    async def _is_already_downloaded(self, db: AsyncSession, ig_media_id: str) -> bool:
        result = await db.execute(select(MediaItem.id).where(MediaItem.ig_media_id == ig_media_id))
        return result.scalar_one_or_none() is not None

    async def _download_and_record_item(
        self,
        db: AsyncSession,
        tracked_user: TrackedUser,
        ig_media_id: str,
        ig_parent_pk: str,
        ig_code: Optional[str],
        source_type: str,
        media_type: str,
        media_url: str,
        taken_at: datetime,
        caption: Optional[str] = None,
        duration_seconds: Optional[float] = None,
    ) -> Optional[MediaItem]:
        if await self._is_already_downloaded(db, ig_media_id):
            return None

        ext = "mp4" if media_type == "video" else "jpg"
        rel_path = build_media_rel_path(
            username=tracked_user.username,
            source_type=source_type,
            taken_at=taken_at,
            media_id=ig_media_id,
            extension=ext,
        )

        _, size_bytes, mime_type = await storage_service.save_stream_from_url(media_url, rel_path)
        now = datetime.now(timezone.utc)
        item = MediaItem(
            ig_media_id=ig_media_id,
            ig_parent_pk=ig_parent_pk,
            ig_code=ig_code,
            tracked_user_id=tracked_user.id,
            username=tracked_user.username,
            source_type=source_type,
            media_type=media_type,
            file_rel_path=rel_path,
            file_size_bytes=size_bytes,
            mime_type=mime_type,
            duration_seconds=duration_seconds,
            caption=caption,
            taken_at=taken_at,
            downloaded_at=now,
        )
        db.add(item)
        tracked_user.last_media_at = now
        await db.commit()
        await db.refresh(item)
        return item

    async def save_live_story(self, user_pk: str, story_pk: str) -> MediaItem:
        stories = await ig_service.get_user_stories(user_pk)
        match = next((s for s in stories if s["story_pk"] == story_pk), None)
        if not match:
            raise AppException(
                "La historia ya no está disponible o expiró en Instagram.",
                code="STORY_NOT_FOUND",
                status_code=404,
            )

        async with AsyncSessionLocal() as db:
            existing = await db.execute(select(MediaItem).where(MediaItem.ig_media_id == story_pk))
            found = existing.scalar_one_or_none()
            if found:
                return found

            tracked = await self._upsert_tracked_user(
                db=db,
                ig_user_id=match["user_pk"],
                username=match["username"],
                full_name=match["username"],
                avatar_url=match.get("avatar_url"),
            )
            item = await self._download_and_record_item(
                db=db,
                tracked_user=tracked,
                ig_media_id=match["story_pk"],
                ig_parent_pk=match["story_pk"],
                ig_code=match.get("ig_code"),
                source_type="story",
                media_type=match["media_type"],
                media_url=match["media_url"],
                taken_at=match["taken_at"],
                duration_seconds=match.get("duration_seconds"),
            )
            if item is None:
                raise AppException("No se pudo guardar la historia.", code="SAVE_FAILED", status_code=500)

            await log_manager.log(
                "SUCCESS",
                "bot",
                f"Historia guardada manualmente de @{match['username']} ({match['story_pk']}).",
            )
            return item

    async def _save_grouped_post_to_db(self, post_data: dict[str, Any]) -> tuple[list[MediaItem], int, int]:
        saved_items: list[MediaItem] = []
        newly_saved = 0
        already_existed = 0

        async with AsyncSessionLocal() as db:
            user_pk = post_data.get("user_pk") or post_data["username"]
            tracked = await self._upsert_tracked_user(
                db=db,
                ig_user_id=str(user_pk),
                username=post_data["username"],
                full_name=post_data["username"],
                avatar_url=post_data.get("avatar_url"),
            )
            await db.commit()
            await db.refresh(tracked)

            for res in post_data["resources"]:
                existing_q = await db.execute(
                    select(MediaItem).where(MediaItem.ig_media_id == res["ig_media_id"])
                )
                existing = existing_q.scalar_one_or_none()
                if existing is not None:
                    already_existed += 1
                    saved_items.append(existing)
                    continue

                item = await self._download_and_record_item(
                    db=db,
                    tracked_user=tracked,
                    ig_media_id=res["ig_media_id"],
                    ig_parent_pk=post_data["post_pk"],
                    ig_code=post_data.get("ig_code"),
                    source_type=post_data["source_type"],
                    media_type=res["media_type"],
                    media_url=res["media_url"],
                    taken_at=post_data["taken_at"],
                    caption=post_data.get("caption"),
                    duration_seconds=res.get("duration_seconds"),
                )
                if item is not None:
                    newly_saved += 1
                    saved_items.append(item)

        if newly_saved > 0:
            await log_manager.log(
                "SUCCESS",
                "bot",
                (
                    f"[{post_data['source_type'].title()}] Guardado manualmente de @{post_data['username']} "
                    f"({newly_saved} archivo(s) nuevo(s), {already_existed} ya existente(s))."
                ),
            )
        return saved_items, newly_saved, already_existed

    async def save_live_post(self, post_pk: str) -> tuple[list[MediaItem], int, int]:
        post_data = await ig_service.get_media_by_pk(post_pk)
        return await self._save_grouped_post_to_db(post_data)

    async def save_post_by_url(self, url: str) -> tuple[list[MediaItem], int, int]:
        post_data = await ig_service.get_media_by_url(url)
        return await self._save_grouped_post_to_db(post_data)

    async def save_highlight(
        self,
        highlight_pk: str,
        story_pk: Optional[str] = None,
    ) -> tuple[list[MediaItem], int, int]:
        detail = await ig_service.get_highlight_detail(highlight_pk)
        items = detail["items"]
        if story_pk:
            items = [it for it in items if it["story_pk"] == story_pk]
            if not items:
                raise AppException(
                    "El elemento de la historia destacada no fue encontrado.",
                    code="HIGHLIGHT_ITEM_NOT_FOUND",
                    status_code=404,
                )
        if not items:
            raise AppException(
                "La historia destacada no contiene elementos descargables.",
                code="MEDIA_EMPTY",
                status_code=404,
            )

        grouped = {
            "post_pk": detail["highlight_pk"],
            "ig_code": None,
            "username": detail["username"],
            "user_pk": detail["user_pk"],
            "avatar_url": detail.get("avatar_url"),
            "source_type": "highlight",
            "media_type": "carousel" if len(items) > 1 else items[0]["media_type"],
            "caption": f"Destacada: {detail['title']}",
            "taken_at": items[0]["taken_at"],
            "resources": [
                {
                    "ig_media_id": it["story_pk"],
                    "media_type": it["media_type"],
                    "media_url": it["media_url"],
                    "thumbnail_url": it.get("thumbnail_url"),
                    "duration_seconds": it.get("duration_seconds"),
                }
                for it in items
            ],
        }
        return await self._save_grouped_post_to_db(grouped)

    async def _sleep_jitter(self, min_sec: int, max_sec: int) -> None:
        low = max(1, min_sec)
        high = max(low, max_sec)
        delay = random.uniform(low, high)
        # Sleep in small increments so cooperative stop responds fast
        end = asyncio.get_running_loop().time() + delay
        while not self._stop_requested:
            remaining = end - asyncio.get_running_loop().time()
            if remaining <= 0:
                break
            await asyncio.sleep(min(0.5, remaining))

    async def run_sync(self, trigger: str = "scheduler") -> None:
        if self._run_lock.locked():
            return

        async with self._run_lock:
            self._is_running = True
            self._stop_requested = False
            self._started_at = datetime.now(timezone.utc)
            self._current_username = None

            stats = {
                "trigger": trigger,
                "users_processed": 0,
                "stories_downloaded": 0,
                "posts_downloaded": 0,
                "skipped_existing": 0,
                "errors": 0,
                "status": "completed",
            }

            try:
                async with AsyncSessionLocal() as db:
                    cfg = await self._get_or_create_settings(db)

                if trigger == "scheduler" and not cfg.bot_enabled:
                    return

                if ig_service.status != "connected":
                    await log_manager.log(
                        "WARNING",
                        "bot",
                        f"Ciclo ({trigger}) omitido: cuenta bot de Instagram desconectada ({ig_service.status}).",
                    )
                    stats["status"] = "skipped_disconnected"
                    return

                if not (cfg.download_stories or cfg.download_posts or cfg.download_reels):
                    await log_manager.log("WARNING", "bot", "Ciclo omitido: todos los tipos de descarga están desactivados.")
                    stats["status"] = "skipped_no_types"
                    return

                await log_manager.log("INFO", "bot", f"Iniciando ciclo de sincronización ({trigger})...")

                following = await ig_service.get_following(refresh=True)
                targets = {u.strip().lstrip("@").lower() for u in (cfg.target_usernames or []) if u.strip()}
                excludes = {u.strip().lstrip("@").lower() for u in (cfg.exclude_usernames or []) if u.strip()}

                filtered_users = []
                for user in following:
                    uname = user["username"].lower()
                    if targets and uname not in targets:
                        continue
                    if uname in excludes:
                        continue
                    filtered_users.append(user)

                await log_manager.log(
                    "INFO",
                    "bot",
                    f"Cuentas seleccionadas para revisar: {len(filtered_users)} de {len(following)} seguidos.",
                )

                for user in filtered_users:
                    if self._stop_requested:
                        stats["status"] = "stopped_by_user"
                        await log_manager.log("WARNING", "bot", "Sincronización detenida por solicitud del usuario.")
                        break

                    uname = user["username"]
                    uid = user["ig_user_id"]
                    self._current_username = uname
                    stats["users_processed"] += 1

                    try:
                        async with AsyncSessionLocal() as db:
                            tracked = await self._upsert_tracked_user(
                                db=db,
                                ig_user_id=uid,
                                username=uname,
                                full_name=user.get("full_name"),
                                avatar_url=user.get("profile_pic_url"),
                            )
                            await db.commit()
                            await db.refresh(tracked)

                        # 1. Stories
                        if cfg.download_stories and not self._stop_requested:
                            stories = await ig_service.get_user_stories(uid)
                            for st in stories:
                                if self._stop_requested:
                                    break
                                async with AsyncSessionLocal() as db:
                                    tracked_db = await db.get(TrackedUser, tracked.id)
                                    assert tracked_db is not None
                                    item = await self._download_and_record_item(
                                        db=db,
                                        tracked_user=tracked_db,
                                        ig_media_id=st["story_pk"],
                                        ig_parent_pk=st["story_pk"],
                                        ig_code=st.get("ig_code"),
                                        source_type="story",
                                        media_type=st["media_type"],
                                        media_url=st["media_url"],
                                        taken_at=st["taken_at"],
                                        duration_seconds=st.get("duration_seconds"),
                                    )
                                    if item:
                                        stats["stories_downloaded"] += 1
                                        await log_manager.log(
                                            "SUCCESS",
                                            "bot",
                                            f"[Story] @{uname} -> {item.file_rel_path}",
                                        )
                                    else:
                                        stats["skipped_existing"] += 1

                        # 2. Posts & Reels
                        if (cfg.download_posts or cfg.download_reels) and not self._stop_requested:
                            await self._sleep_jitter(max(1, cfg.min_delay_seconds // 2), max(2, cfg.max_delay_seconds // 2))
                            medias = await ig_service.get_user_medias(uid, amount=cfg.max_posts_per_user)
                            for media in medias:
                                if self._stop_requested:
                                    break
                                src_type = media["source_type"]
                                if src_type == "reel" and not cfg.download_reels:
                                    continue
                                if src_type == "post" and not cfg.download_posts:
                                    continue

                                async with AsyncSessionLocal() as db:
                                    tracked_db = await db.get(TrackedUser, tracked.id)
                                    assert tracked_db is not None
                                    item = await self._download_and_record_item(
                                        db=db,
                                        tracked_user=tracked_db,
                                        ig_media_id=media["ig_media_id"],
                                        ig_parent_pk=media["ig_parent_pk"],
                                        ig_code=media.get("ig_code"),
                                        source_type=src_type,
                                        media_type=media["media_type"],
                                        media_url=media["media_url"],
                                        taken_at=media["taken_at"],
                                        caption=media.get("caption"),
                                        duration_seconds=media.get("duration_seconds"),
                                    )
                                    if item:
                                        stats["posts_downloaded"] += 1
                                        await log_manager.log(
                                            "SUCCESS",
                                            "bot",
                                            f"[{src_type.title()}] @{uname} -> {item.file_rel_path}",
                                        )
                                    else:
                                        stats["skipped_existing"] += 1

                    except (LoginRequired, ChallengeRequired) as exc:
                        stats["errors"] += 1
                        stats["status"] = "aborted_auth"
                        await log_manager.log(
                            "ERROR",
                            "instagram",
                            f"Sesión de Instagram invalidada durante sincronización: {exc}",
                        )
                        break
                    except (PleaseWaitFewMinutes, RateLimitError) as exc:
                        stats["errors"] += 1
                        stats["status"] = "aborted_rate_limit"
                        await log_manager.log(
                            "ERROR",
                            "instagram",
                            f"Rate-limit de Instagram detectado; ciclo abortado por seguridad: {exc}",
                        )
                        break
                    except Exception as exc:
                        stats["errors"] += 1
                        await log_manager.log("ERROR", "bot", f"Error procesando @{uname}: {exc}")

                    if not self._stop_requested:
                        await self._sleep_jitter(cfg.min_delay_seconds, cfg.max_delay_seconds)

                await log_manager.log(
                    "INFO",
                    "bot",
                    (
                        f"Ciclo finalizado ({stats['status']}): "
                        f"{stats['stories_downloaded']} historias, "
                        f"{stats['posts_downloaded']} posts/reels descargados, "
                        f"{stats['skipped_existing']} omitidos (duplicados)."
                    ),
                    details=stats,
                )
            except Exception as exc:
                stats["status"] = "failed"
                stats["errors"] += 1
                await log_manager.log("ERROR", "bot", f"Fallo crítico en ciclo del bot: {exc}")
            finally:
                self._is_running = False
                self._stop_requested = False
                self._current_username = None
                self._last_run_at = datetime.now(timezone.utc)
                self._last_summary = stats


downloader_service = DownloaderService()
