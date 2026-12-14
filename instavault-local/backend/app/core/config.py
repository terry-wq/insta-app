from __future__ import annotations

import secrets
from functools import lru_cache
from pathlib import Path
from typing import List

from cryptography.fernet import Fernet
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolves to instavault-local/ regardless of working directory
PROJECT_ROOT: Path = Path(__file__).resolve().parents[3]


def _resolve_project_path(raw_path: str) -> Path:
    candidate = Path(raw_path)
    if candidate.is_absolute():
        return candidate
    return (PROJECT_ROOT / candidate).resolve()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    APP_NAME: str = "InstaVault Local"
    APP_ENV: str = "production"
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    LOG_LEVEL: str = "INFO"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Web Panel Admin Auth
    ADMIN_USERNAME: str = "admin"
    ADMIN_PASSWORD: str = ""

    # JWT & Cookies
    JWT_SECRET_KEY: str = Field(default="")
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720
    COOKIE_NAME: str = "instavault_token"
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"

    # Fernet Encryption Key
    FERNET_KEY: str = Field(default="")

    # Storage & Paths
    STORAGE_DIR: str = "./storage"
    DATABASE_URL: str = "sqlite+aiosqlite:///./storage/db/instavault.db"
    IG_SESSION_PATH: str = "./storage/db/session.json"
    MEDIA_DIR: str = "./storage/media"
    FRONTEND_DIST_DIR: str = "./frontend/dist"

    # Bot Defaults
    DEFAULT_BOT_INTERVAL_HOURS: float = 4.0
    DEFAULT_MIN_DELAY_SECONDS: int = 4
    DEFAULT_MAX_DELAY_SECONDS: int = 12
    DEFAULT_MAX_POSTS_PER_USER: int = 12

    # Ephemeral runtime fallbacks (populated only if env vars are empty)
    _runtime_jwt_secret: str = ""
    _runtime_fernet_key: str = ""

    @field_validator("COOKIE_SAMESITE")
    @classmethod
    def validate_samesite(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in {"lax", "strict", "none"}:
            return "lax"
        return normalized

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def resolved_storage_dir(self) -> Path:
        return _resolve_project_path(self.STORAGE_DIR)

    @property
    def resolved_db_dir(self) -> Path:
        return self.resolved_storage_dir / "db"

    @property
    def resolved_media_dir(self) -> Path:
        return _resolve_project_path(self.MEDIA_DIR)

    @property
    def resolved_session_path(self) -> Path:
        return _resolve_project_path(self.IG_SESSION_PATH)

    @property
    def resolved_frontend_dist_dir(self) -> Path:
        return _resolve_project_path(self.FRONTEND_DIST_DIR)

    @property
    def resolved_database_url(self) -> str:
        prefix = "sqlite+aiosqlite:///"
        if self.DATABASE_URL.startswith(prefix):
            raw_db_path = self.DATABASE_URL[len(prefix):]
            if raw_db_path == ":memory:":
                return self.DATABASE_URL
            resolved = _resolve_project_path(raw_db_path)
            return f"{prefix}{resolved.as_posix()}"
        return self.DATABASE_URL

    @property
    def effective_jwt_secret(self) -> str:
        if self.JWT_SECRET_KEY.strip():
            return self.JWT_SECRET_KEY.strip()
        if not self._runtime_jwt_secret:
            object.__setattr__(self, "_runtime_jwt_secret", secrets.token_urlsafe(48))
        return self._runtime_jwt_secret

    @property
    def effective_fernet_key(self) -> str:
        if self.FERNET_KEY.strip():
            return self.FERNET_KEY.strip()
        if not self._runtime_fernet_key:
            object.__setattr__(self, "_runtime_fernet_key", Fernet.generate_key().decode("utf-8"))
        return self._runtime_fernet_key

    @property
    def has_persistent_jwt_key(self) -> bool:
        return bool(self.JWT_SECRET_KEY.strip())

    @property
    def has_persistent_fernet_key(self) -> bool:
        return bool(self.FERNET_KEY.strip())

    def ensure_directories(self) -> None:
        self.resolved_storage_dir.mkdir(parents=True, exist_ok=True)
        self.resolved_db_dir.mkdir(parents=True, exist_ok=True)
        self.resolved_media_dir.mkdir(parents=True, exist_ok=True)
        self.resolved_session_path.parent.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_directories()
    return settings
