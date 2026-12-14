from __future__ import annotations

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class IGLoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)
    verification_code: Optional[str] = Field(default=None, max_length=32)


class IGVerifyCodeRequest(BaseModel):
    code: str = Field(min_length=4, max_length=32)


class IGStatusResponse(BaseModel):
    status: str
    username: Optional[str] = None
    ig_user_id: Optional[str] = None
    last_error: Optional[str] = None
    last_verified_at: Optional[datetime] = None


class IGAuthActionResponse(BaseModel):
    status: str
    username: str
    ig_user_id: Optional[str] = None
    challenge_channel: Optional[str] = None
    message: str


class LiveFollowingUser(BaseModel):
    ig_user_id: str
    username: str
    full_name: str
    profile_pic_url: Optional[str] = None
    is_private: bool = False


class LiveStoryItem(BaseModel):
    story_pk: str
    ig_code: Optional[str] = None
    username: str
    user_pk: str
    media_type: str
    media_url: str
    proxy_url: str
    thumbnail_url: Optional[str] = None
    duration_seconds: Optional[float] = None
    taken_at: datetime
    already_saved: bool = False


from app.schemas.media import MediaItemResponse


class SaveLiveStoryRequest(BaseModel):
    user_pk: str = Field(min_length=1, max_length=64)
    story_pk: str = Field(min_length=1, max_length=128)


class LiveProfileLookupResponse(BaseModel):
    ig_user_id: str
    username: str
    full_name: str
    profile_pic_url: Optional[str] = None
    is_private: bool = False
    biography: Optional[str] = None
    media_count: Optional[int] = None


class LivePostResource(BaseModel):
    ig_media_id: str
    media_type: str
    media_url: str
    proxy_url: str
    thumbnail_url: Optional[str] = None
    proxy_thumbnail_url: Optional[str] = None
    duration_seconds: Optional[float] = None
    already_saved: bool = False


class LivePostItem(BaseModel):
    post_pk: str
    ig_code: Optional[str] = None
    username: str
    user_pk: str
    avatar_url: Optional[str] = None
    source_type: str
    media_type: str
    caption: Optional[str] = None
    taken_at: datetime
    resources: list[LivePostResource]
    already_saved: bool = False


class InspectUrlRequest(BaseModel):
    url: str = Field(min_length=5, max_length=512)


class SaveLivePostRequest(BaseModel):
    post_pk: str = Field(min_length=1, max_length=64)


class SaveByUrlRequest(BaseModel):
    url: str = Field(min_length=5, max_length=512)


class SavePostResult(BaseModel):
    saved_items: list[MediaItemResponse]
    newly_saved_count: int
    already_existed_count: int


class LiveHighlightSummary(BaseModel):
    highlight_pk: str
    title: str
    cover_url: Optional[str] = None
    proxy_cover_url: Optional[str] = None
    media_count: int = 0
    username: str
    user_pk: str


class LiveHighlightItem(BaseModel):
    story_pk: str
    ig_code: Optional[str] = None
    username: str
    user_pk: str
    media_type: str
    media_url: str
    proxy_url: str
    thumbnail_url: Optional[str] = None
    duration_seconds: Optional[float] = None
    taken_at: datetime
    already_saved: bool = False


class LiveHighlightDetail(BaseModel):
    highlight_pk: str
    title: str
    username: str
    user_pk: str
    items: list[LiveHighlightItem]
    all_saved: bool = False


class SaveHighlightRequest(BaseModel):
    highlight_pk: str = Field(min_length=1, max_length=64)
    story_pk: Optional[str] = Field(default=None, max_length=128)


