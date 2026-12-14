from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

import aiofiles
import httpx

from app.core.config import get_settings
from app.core.exceptions import AppException
from app.utils.files import (
    guess_mime_type,
    is_allowed_ig_cdn_url,
    resolve_safe_path,
    sanitize_username,
)


class StorageService:
    def __init__(self) -> None:
        self._settings = get_settings()

    @property
    def media_dir(self) -> Path:
        return self._settings.resolved_media_dir

    async def save_stream_from_url(
        self,
        url: str,
        rel_path: str,
        timeout_seconds: float = 60.0,
    ) -> tuple[Path, int, str]:
        if not is_allowed_ig_cdn_url(url):
            raise AppException(
                "URL multimedia rechazada por política de seguridad (origen no permitido).",
                code="UNSAFE_MEDIA_URL",
                status_code=400,
            )

        dest_path = resolve_safe_path(self.media_dir, rel_path)
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = dest_path.with_suffix(dest_path.suffix + ".part")

        bytes_written = 0
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) "
                "AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 336.0.0.23.90"
            )
        }

        try:
            async with httpx.AsyncClient(timeout=timeout_seconds, follow_redirects=False) as client:
                async with client.stream("GET", url, headers=headers) as response:
                    if response.is_redirect and response.headers.get("location"):
                        redirect_url = response.headers["location"]
                        if not is_allowed_ig_cdn_url(redirect_url):
                            raise AppException(
                                "Redirección hacia dominio externo no permitido.",
                                code="UNSAFE_REDIRECT_URL",
                                status_code=400,
                            )
                        async with client.stream("GET", redirect_url, headers=headers) as redir_resp:
                            redir_resp.raise_for_status()
                            async with aiofiles.open(temp_path, "wb") as f:
                                async for chunk in redir_resp.aiter_bytes(chunk_size=65536):
                                    await f.write(chunk)
                                    bytes_written += len(chunk)
                    else:
                        response.raise_for_status()
                        async with aiofiles.open(temp_path, "wb") as f:
                            async for chunk in response.aiter_bytes(chunk_size=65536):
                                await f.write(chunk)
                                bytes_written += len(chunk)

            os.replace(temp_path, dest_path)
        except Exception:
            if temp_path.exists():
                temp_path.unlink(missing_ok=True)
            raise

        mime_type = guess_mime_type(dest_path)
        return dest_path, bytes_written, mime_type

    async def save_avatar_if_needed(
        self,
        username: str,
        avatar_url: Optional[str],
        force: bool = False,
    ) -> Optional[str]:
        if not avatar_url or not is_allowed_ig_cdn_url(avatar_url):
            return None

        safe_user = sanitize_username(username)
        rel_path = f"{safe_user}/avatar.jpg"
        dest_path = resolve_safe_path(self.media_dir, rel_path)
        if dest_path.exists() and not force:
            return rel_path

        try:
            await self.save_stream_from_url(avatar_url, rel_path, timeout_seconds=20.0)
            return rel_path
        except Exception:
            return rel_path if dest_path.exists() else None

    def delete_media_file(self, rel_path: str) -> bool:
        target = resolve_safe_path(self.media_dir, rel_path)
        if not target.exists():
            return False

        target.unlink()
        # Clean up empty parent directories up to media_dir
        parent = target.parent
        media_root = self.media_dir.resolve()
        while parent != media_root and parent.is_relative_to(media_root):
            try:
                if any(parent.iterdir()):
                    break
                parent.rmdir()
                parent = parent.parent
            except OSError:
                break
        return True

    def get_storage_usage_bytes(self) -> int:
        total = 0
        root = self.media_dir
        if not root.exists():
            return 0
        for dirpath, _dirnames, filenames in os.walk(root):
            for name in filenames:
                if name.endswith(".part"):
                    continue
                fp = Path(dirpath) / name
                try:
                    total += fp.stat().st_size
                except OSError:
                    continue
        return total


storage_service = StorageService()
