from __future__ import annotations

import math
from datetime import date, datetime, time, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.db.models import AdminUser, MediaItem, TrackedUser
from app.db.session import get_db
from app.schemas.media import (
    FavoriteToggleResponse,
    MediaItemResponse,
    MediaListResponse,
    MediaStatsResponse,
    TrackedUserSummary,
)
from app.services.storage import storage_service
from app.utils.files import build_range_file_response, resolve_safe_path
from app.utils.logger import log_manager

router = APIRouter(prefix="/media", tags=["Local Media Gallery"])


def _to_media_response(item: MediaItem) -> MediaItemResponse:
    return MediaItemResponse(
        id=item.id,
        ig_media_id=item.ig_media_id,
        ig_parent_pk=item.ig_parent_pk,
        ig_code=item.ig_code,
        username=item.username,
        source_type=item.source_type,
        media_type=item.media_type,
        file_url=f"/api/v1/media/file/{item.id}",
        file_rel_path=item.file_rel_path,
        file_size_bytes=item.file_size_bytes,
        mime_type=item.mime_type,
        duration_seconds=item.duration_seconds,
        caption=item.caption,
        taken_at=item.taken_at,
        downloaded_at=item.downloaded_at,
        is_favorite=item.is_favorite,
    )


@router.get("/stats", response_model=MediaStatsResponse)
async def get_media_stats(
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MediaStatsResponse:
    counts_stmt = select(
        func.count(MediaItem.id),
        func.coalesce(func.sum(case((MediaItem.source_type == "story", 1), else_=0)), 0),
        func.coalesce(func.sum(case((MediaItem.source_type == "highlight", 1), else_=0)), 0),
        func.coalesce(func.sum(case((MediaItem.source_type == "post", 1), else_=0)), 0),
        func.coalesce(func.sum(case((MediaItem.source_type == "reel", 1), else_=0)), 0),
        func.coalesce(func.sum(case((MediaItem.is_favorite.is_(True), 1), else_=0)), 0),
    )
    res = await db.execute(counts_stmt)
    total_items, stories_count, highlights_count, posts_count, reels_count, favorites_count = res.one()

    users_count_res = await db.execute(select(func.count(TrackedUser.id)))
    tracked_users_count = int(users_count_res.scalar_one() or 0)

    return MediaStatsResponse(
        total_items=int(total_items or 0),
        stories_count=int(stories_count or 0),
        highlights_count=int(highlights_count or 0),
        posts_count=int(posts_count or 0),
        reels_count=int(reels_count or 0),
        favorites_count=int(favorites_count or 0),
        tracked_users_count=tracked_users_count,
        storage_usage_bytes=storage_service.get_storage_usage_bytes(),
    )


@router.get("/users", response_model=list[TrackedUserSummary])
async def get_tracked_users(
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[TrackedUserSummary]:
    stmt = (
        select(
            TrackedUser,
            func.count(MediaItem.id).label("total_count"),
            func.coalesce(
                func.sum(case((MediaItem.source_type.in_(["story", "highlight"]), 1), else_=0)), 0
            ).label("story_count"),
            func.coalesce(
                func.sum(case((MediaItem.source_type.in_(["post", "reel"]), 1), else_=0)), 0
            ).label("post_count"),
        )
        .outerjoin(MediaItem, MediaItem.tracked_user_id == TrackedUser.id)
        .group_by(TrackedUser.id)
        .order_by(TrackedUser.last_media_at.desc().nullslast(), TrackedUser.username.asc())
    )
    rows = (await db.execute(stmt)).all()
    summaries: list[TrackedUserSummary] = []
    for user, total_count, story_count, post_count in rows:
        if int(total_count or 0) == 0:
            continue
        summaries.append(
            TrackedUserSummary(
                id=user.id,
                ig_user_id=user.ig_user_id,
                username=user.username,
                full_name=user.full_name,
                avatar_url=f"/api/v1/media/avatar/{user.username}" if user.avatar_rel_path else None,
                story_count=int(story_count or 0),
                post_count=int(post_count or 0),
                total_count=int(total_count or 0),
                last_media_at=user.last_media_at,
            )
        )
    return summaries


@router.get("/avatar/{username}")
async def get_user_avatar(
    username: str,
    request: Request,
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    result = await db.execute(select(TrackedUser).where(TrackedUser.username == username))
    user = result.scalar_one_or_none()
    if not user or not user.avatar_rel_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar no encontrado.")

    settings = get_settings()
    file_path = resolve_safe_path(settings.resolved_media_dir, user.avatar_rel_path)
    return build_range_file_response(file_path, request, mime_type="image/jpeg")


@router.get("", response_model=MediaListResponse)
async def list_media(
    username: Optional[str] = Query(default=None),
    source_type: Optional[str] = Query(default=None, pattern="^(story|post|reel|highlight)$"),
    media_type: Optional[str] = Query(default=None, pattern="^(photo|video)$"),
    favorites_only: bool = Query(default=False),
    date_from: Optional[date] = Query(default=None),
    date_to: Optional[date] = Query(default=None),
    search: Optional[str] = Query(default=None, max_length=120),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=36, ge=1, le=100),
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MediaListResponse:
    filters = []
    if username:
        filters.append(MediaItem.username == username.strip().lstrip("@"))
    if source_type:
        filters.append(MediaItem.source_type == source_type)
    if media_type:
        filters.append(MediaItem.media_type == media_type)
    if favorites_only:
        filters.append(MediaItem.is_favorite.is_(True))
    if date_from:
        start_dt = datetime.combine(date_from, time.min, tzinfo=timezone.utc)
        filters.append(MediaItem.taken_at >= start_dt)
    if date_to:
        end_dt = datetime.combine(date_to, time.max, tzinfo=timezone.utc)
        filters.append(MediaItem.taken_at <= end_dt)
    if search and search.strip():
        term = f"%{search.strip()}%"
        filters.append((MediaItem.username.ilike(term)) | (MediaItem.caption.ilike(term)))

    count_stmt = select(func.count(MediaItem.id)).where(*filters)
    total = int((await db.execute(count_stmt)).scalar_one() or 0)
    total_pages = max(1, math.ceil(total / page_size))

    stmt = (
        select(MediaItem)
        .where(*filters)
        .order_by(MediaItem.taken_at.desc(), MediaItem.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    items = (await db.execute(stmt)).scalars().all()

    return MediaListResponse(
        items=[_to_media_response(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get("/file/{media_id}")
async def stream_media_file(
    media_id: int,
    request: Request,
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    item = await db.get(MediaItem, media_id)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Elemento multimedia no encontrado.")

    settings = get_settings()
    file_path = resolve_safe_path(settings.resolved_media_dir, item.file_rel_path)
    return build_range_file_response(file_path, request, mime_type=item.mime_type)


@router.patch("/{media_id}/favorite", response_model=FavoriteToggleResponse)
async def toggle_favorite(
    media_id: int,
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FavoriteToggleResponse:
    item = await db.get(MediaItem, media_id)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Elemento multimedia no encontrado.")

    item.is_favorite = not item.is_favorite
    await db.commit()
    await db.refresh(item)
    return FavoriteToggleResponse(id=item.id, is_favorite=item.is_favorite)


@router.delete("/{media_id}")
async def delete_media_item(
    media_id: int,
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    item = await db.get(MediaItem, media_id)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Elemento multimedia no encontrado.")

    rel_path = item.file_rel_path
    storage_service.delete_media_file(rel_path)

    await db.delete(item)
    await db.commit()
    await log_manager.log("INFO", "storage", f"Archivo eliminado del disco y BD: {rel_path}")
    return {"deleted": True, "id": media_id}
