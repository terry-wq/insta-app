from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
from pydantic import BaseModel, ConfigDict, Field, model_validator


class BotSettingsSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    bot_enabled: bool
    interval_hours: float
    download_stories: bool
    download_posts: bool
    download_reels: bool
    min_delay_seconds: int
    max_delay_seconds: int
    max_posts_per_user: int
    target_usernames: list[str]
    exclude_usernames: list[str]
    updated_at: datetime


class BotSettingsUpdate(BaseModel):
    bot_enabled: bool = False
    interval_hours: float = Field(default=4.0, ge=0.25, le=168.0)
    download_stories: bool = True
    download_posts: bool = True
    download_reels: bool = True
    min_delay_seconds: int = Field(default=4, ge=1, le=120)
    max_delay_seconds: int = Field(default=12, ge=1, le=300)
    max_posts_per_user: int = Field(default=12, ge=1, le=100)
    target_usernames: list[str] = Field(default_factory=list)
    exclude_usernames: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_delays(self) -> "BotSettingsUpdate":
        if self.max_delay_seconds < self.min_delay_seconds:
            raise ValueError("max_delay_seconds debe ser mayor o igual a min_delay_seconds.")
        self.target_usernames = [u.strip().lstrip("@") for u in self.target_usernames if u.strip()]
        self.exclude_usernames = [u.strip().lstrip("@") for u in self.exclude_usernames if u.strip()]
        return self


class BotStatusResponse(BaseModel):
    is_running: bool
    stop_requested: bool
    bot_enabled: bool
    ig_status: str
    current_username: Optional[str] = None
    started_at: Optional[str] = None
    last_run_at: Optional[str] = None
    next_run_at: Optional[str] = None
    last_summary: Optional[dict[str, Any]] = None
