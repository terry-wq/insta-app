from __future__ import annotations

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict


class TrackedUserSummary(BaseModel):
    id: int
    ig_user_id: str
    username: str
    full_name: Optional[str] = None
    avatar_url: Optional[str] = None
    story_count: int = 0
    post_count: int = 0
    total_count: int = 0
    last_media_at: Optional[datetime] = None


class MediaItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    ig_media_id: str
    ig_parent_pk: str
    ig_code: Optional[str] = None
    username: str
    source_type: str
    media_type: str
    file_url: str
    file_rel_path: str
    file_size_bytes: int
    mime_type: str
    duration_seconds: Optional[float] = None
    caption: Optional[str] = None
    taken_at: datetime
    downloaded_at: datetime
    is_favorite: bool


class MediaListResponse(BaseModel):
    items: list[MediaItemResponse]
    total: int
    page: int
    page_size: int
    total_pages: int


class FavoriteToggleResponse(BaseModel):
    id: int
    is_favorite: bool


class MediaStatsResponse(BaseModel):
    total_items: int
    stories_count: int
    highlights_count: int
    posts_count: int
    reels_count: int
    favorites_count: int
    tracked_users_count: int
    storage_usage_bytes: int
