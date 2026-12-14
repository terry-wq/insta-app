from __future__ import annotations

import ipaddress
import mimetypes
import re
from collections.abc import AsyncIterator
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse

import aiofiles
from fastapi import HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse

_USERNAME_RE = re.compile(r"[^a-zA-Z0-9._-]")
_ALLOWED_CDN_SUFFIXES = (".cdninstagram.com", ".fbcdn.net", ".instagram.com")
_CHUNK_SIZE = 65536


def sanitize_username(username: str) -> str:
    cleaned = _USERNAME_RE.sub("_", username.strip().lstrip("@"))
    cleaned = cleaned.strip(".")
    if not cleaned or cleaned in {".", ".."}:
        raise ValueError("Invalid username for storage path.")
    return cleaned


def sanitize_id_token(token: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]", "_", str(token))
    if not cleaned:
        raise ValueError("Invalid media identifier.")
    return cleaned


def resolve_safe_path(base_dir: Path, rel_path: str) -> Path:
    base_resolved = base_dir.resolve()
    candidate = (base_resolved / rel_path).resolve()
    if candidate == base_resolved or not candidate.is_relative_to(base_resolved):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso denegado: ruta fuera del directorio permitido.",
        )
    return candidate


def build_media_rel_path(
    username: str,
    source_type: str,
    taken_at: datetime,
    media_id: str,
    extension: str,
) -> str:
    safe_user = sanitize_username(username)
    if source_type == "story":
        bucket = "stories"
    elif source_type == "highlight":
        bucket = "highlights"
    else:
        bucket = "posts"
    date_prefix = taken_at.strftime("%Y-%m-%d")
    safe_id = sanitize_id_token(media_id)
    ext = extension.lstrip(".").lower()
    if ext not in {"jpg", "jpeg", "png", "webp", "mp4"}:
        ext = "mp4" if ext in {"mov", "m4v"} else "jpg"
    return f"{safe_user}/{bucket}/{date_prefix}_{safe_id}.{ext}"


def guess_mime_type(file_path: Path, fallback: str = "application/octet-stream") -> str:
    ext = file_path.suffix.lower()
    if ext == ".mp4":
        return "video/mp4"
    if ext in {".jpg", ".jpeg"}:
        return "image/jpeg"
    if ext == ".png":
        return "image/png"
    if ext == ".webp":
        return "image/webp"
    guessed, _ = mimetypes.guess_type(str(file_path))
    return guessed or fallback


def is_allowed_ig_cdn_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
    except Exception:
        return False

    if parsed.scheme != "https" or not parsed.hostname:
        return False

    host = parsed.hostname.lower()
    # Reject raw IP addresses (loopback/private/link-local)
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass

    return any(host == suffix.lstrip(".") or host.endswith(suffix) for suffix in _ALLOWED_CDN_SUFFIXES)


async def _iter_file_range(file_path: Path, start: int, end: int) -> AsyncIterator[bytes]:
    remaining = end - start + 1
    async with aiofiles.open(file_path, "rb") as f:
        await f.seek(start)
        while remaining > 0:
            read_size = min(_CHUNK_SIZE, remaining)
            chunk = await f.read(read_size)
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


def build_range_file_response(
    file_path: Path,
    request: Request,
    mime_type: str | None = None,
) -> Response:
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Archivo multimedia no encontrado en el disco.",
        )

    file_size = file_path.stat().st_size
    content_type = mime_type or guess_mime_type(file_path)
    range_header = request.headers.get("range")

    base_headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=3600",
        "Content-Disposition": f'inline; filename="{file_path.name}"',
    }

    if not range_header:
        if file_size == 0:
            return Response(content=b"", status_code=status.HTTP_200_OK, media_type=content_type, headers=base_headers)
        headers = {**base_headers, "Content-Length": str(file_size)}
        return StreamingResponse(
            _iter_file_range(file_path, 0, file_size - 1),
            status_code=status.HTTP_200_OK,
            media_type=content_type,
            headers=headers,
        )

    # Parse Range: bytes=<start>-<end>
    match = re.match(r"bytes=(\d*)-(\d*)", range_header.strip())
    if not match:
        raise HTTPException(
            status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
            detail="Cabecera Range inválida.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    start_str, end_str = match.groups()
    if start_str == "" and end_str == "":
        raise HTTPException(
            status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
            detail="Rango vacío.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    if start_str == "":
        suffix_length = int(end_str)
        start = max(0, file_size - suffix_length)
        end = file_size - 1
    else:
        start = int(start_str)
        end = int(end_str) if end_str != "" else file_size - 1

    if start >= file_size or end < start:
        raise HTTPException(
            status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
            detail="Rango fuera de los límites del archivo.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    end = min(end, file_size - 1)
    content_length = end - start + 1

    headers = {
        **base_headers,
        "Content-Range": f"bytes {start}-{end}/{file_size}",
        "Content-Length": str(content_length),
    }
    return StreamingResponse(
        _iter_file_range(file_path, start, end),
        status_code=status.HTTP_206_PARTIAL_CONTENT,
        media_type=content_type,
        headers=headers,
    )
