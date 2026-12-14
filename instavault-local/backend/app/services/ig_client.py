from __future__ import annotations

import asyncio
import json
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

from instagrapi import Client
from instagrapi.exceptions import (
    BadPassword,
    ChallengeRequired,
    ClientError,
    LoginRequired,
    PleaseWaitFewMinutes,
    RateLimitError,
    TwoFactorRequired,
)
from instagrapi.mixins.challenge import ChallengeChoice
from sqlalchemy import select

from app.core.config import get_settings
from app.core.crypto import CryptoError, get_crypto_service
from app.core.exceptions import AppException
from app.db.models import InstagramAccount
from app.db.session import AsyncSessionLocal
from app.utils.logger import log_manager


@dataclass
class CachedFollowing:
    fetched_at: float
    items: list[dict[str, Any]]


@dataclass
class PendingTwoFactor:
    username: str
    password: str
    client: Client
    created_at: float


@dataclass
class PendingChallenge:
    username: str
    password: str
    choice: Optional[str]
    code_event: threading.Event
    done_event: threading.Event
    submitted_code: Optional[str] = None
    error: Optional[Exception] = None
    authenticated_client: Optional[Client] = None


class InstagramService:
    """Thread-safe async wrapper around instagrapi.Client with 2FA, challenge, and session persistence."""

    def __init__(self) -> None:
        self._settings = get_settings()
        self._crypto = get_crypto_service()
        # Dedicated single-worker executor prevents concurrent mutations of instagrapi.Client
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="instagrapi-worker")
        self._client_lock = asyncio.Lock()
        self._client: Optional[Client] = None
        self._status: str = "disconnected"
        self._active_username: Optional[str] = None
        self._active_ig_user_id: Optional[str] = None
        self._last_error: Optional[str] = None
        self._last_verified_at: Optional[datetime] = None

        self._following_cache: Optional[CachedFollowing] = None
        self._pending_2fa: Optional[PendingTwoFactor] = None
        self._pending_challenge: Optional[PendingChallenge] = None

    @property
    def status(self) -> str:
        return self._status

    @property
    def active_username(self) -> Optional[str]:
        return self._active_username

    @property
    def active_ig_user_id(self) -> Optional[str]:
        return self._active_ig_user_id

    @property
    def last_error(self) -> Optional[str]:
        return self._last_error

    @property
    def last_verified_at(self) -> Optional[datetime]:
        return self._last_verified_at

    def _build_fresh_client(self) -> Client:
        cl = Client()
        cl.delay_range = [1, 3]
        return cl

    def _write_session_file(self, cl: Client) -> str:
        settings_dict = cl.get_settings()
        session_path: Path = self._settings.resolved_session_path
        session_path.parent.mkdir(parents=True, exist_ok=True)
        serialized = json.dumps(settings_dict, indent=2)
        session_path.write_text(serialized, encoding="utf-8")
        try:
            os.chmod(session_path, 0o600)
        except OSError:
            pass
        return serialized

    async def _persist_account_state(
        self,
        username: str,
        password: Optional[str],
        status: str,
        ig_user_id: Optional[str] = None,
        session_json: Optional[str] = None,
        last_error: Optional[str] = None,
        verified_at: Optional[datetime] = None,
    ) -> None:
        async with AsyncSessionLocal() as db:
            result = await db.execute(select(InstagramAccount).where(InstagramAccount.username == username))
            account = result.scalar_one_or_none()

            encrypted_pw = self._crypto.encrypt(password) if password else (account.encrypted_password if account else "")
            encrypted_blob = self._crypto.encrypt(session_json) if session_json else (
                account.encrypted_session_blob if account else None
            )

            if account is None:
                account = InstagramAccount(
                    username=username,
                    ig_user_id=ig_user_id,
                    encrypted_password=encrypted_pw,
                    encrypted_session_blob=encrypted_blob,
                    status=status,
                    last_error=last_error,
                    last_verified_at=verified_at,
                )
                db.add(account)
            else:
                if password:
                    account.encrypted_password = encrypted_pw
                if session_json is not None:
                    account.encrypted_session_blob = encrypted_blob
                if ig_user_id is not None:
                    account.ig_user_id = ig_user_id
                account.status = status
                account.last_error = last_error
                if verified_at is not None:
                    account.last_verified_at = verified_at

            # Ensure only one primary active account row or keep others disconnected
            others = await db.execute(select(InstagramAccount).where(InstagramAccount.username != username))
            for other in others.scalars().all():
                if status == "connected":
                    other.status = "disconnected"

            await db.commit()

        self._status = status
        self._active_username = username
        if ig_user_id is not None:
            self._active_ig_user_id = ig_user_id
        self._last_error = last_error
        if verified_at is not None:
            self._last_verified_at = verified_at

    async def _update_status_only(self, status: str, last_error: Optional[str] = None) -> None:
        self._status = status
        self._last_error = last_error
        if not self._active_username:
            return
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(InstagramAccount).where(InstagramAccount.username == self._active_username)
            )
            account = result.scalar_one_or_none()
            if account:
                account.status = status
                account.last_error = last_error
                await db.commit()

    async def _run_ig(self, func: Any, *args: Any, **kwargs: Any) -> Any:
        loop = asyncio.get_running_loop()
        async with self._client_lock:
            return await loop.run_in_executor(self._executor, lambda: func(*args, **kwargs))

    async def restore_session_on_startup(self) -> None:
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(InstagramAccount).order_by(InstagramAccount.updated_at.desc()).limit(1)
            )
            account = result.scalar_one_or_none()

        if not account:
            self._status = "disconnected"
            return

        self._active_username = account.username
        self._active_ig_user_id = account.ig_user_id
        self._last_verified_at = account.last_verified_at

        session_dict: Optional[dict[str, Any]] = None
        if account.encrypted_session_blob:
            try:
                decrypted_blob = self._crypto.decrypt(account.encrypted_session_blob)
                session_dict = json.loads(decrypted_blob)
            except (CryptoError, json.JSONDecodeError) as exc:
                await self._update_status_only("session_expired", f"No se pudo descifrar la sesión guardada: {exc}")
                await log_manager.log("WARNING", "instagram", "Sesión cifrada incompatible; inicia sesión de nuevo.")
                return

        session_path = self._settings.resolved_session_path
        if session_dict is None and session_path.exists():
            try:
                session_dict = json.loads(session_path.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                session_dict = None

        if not session_dict:
            await self._update_status_only("disconnected", None)
            return

        def _load_and_verify() -> tuple[Client, str]:
            cl = self._build_fresh_client()
            cl.set_settings(session_dict)
            cl.get_timeline_feed()
            uid = str(cl.user_id)
            return cl, uid

        try:
            cl, uid = await self._run_ig(_load_and_verify)
            self._client = cl
            serialized = self._write_session_file(cl)
            now = datetime.now(timezone.utc)
            await self._persist_account_state(
                username=account.username,
                password=None,
                status="connected",
                ig_user_id=uid,
                session_json=serialized,
                last_error=None,
                verified_at=now,
            )
            await log_manager.log("SUCCESS", "instagram", f"Sesión restaurada correctamente para @{account.username}.")
        except (LoginRequired, ChallengeRequired) as exc:
            await self._update_status_only("session_expired", str(exc))
            await log_manager.log("WARNING", "instagram", f"Sesión de @{account.username} expirada: {exc}")
        except (PleaseWaitFewMinutes, RateLimitError) as exc:
            # Keep client loaded in memory so user can retry after cooldown
            cl = self._build_fresh_client()
            cl.set_settings(session_dict)
            self._client = cl
            await self._update_status_only("rate_limited", str(exc))
            await log_manager.log("WARNING", "instagram", f"Rate-limit detectado al verificar sesión: {exc}")
        except Exception as exc:
            await self._update_status_only("session_expired", str(exc))
            await log_manager.log("WARNING", "instagram", f"Error restaurando sesión de Instagram: {exc}")

    async def login(self, username: str, password: str, verification_code: Optional[str] = None) -> dict[str, Any]:
        clean_user = username.strip().lstrip("@")
        self._pending_2fa = None
        self._pending_challenge = None
        self._following_cache = None

        # Check if a fresh login or 2FA code was supplied immediately
        cl = self._build_fresh_client()

        def _attempt_direct_login() -> str:
            if verification_code:
                cl.login(clean_user, password, verification_code=verification_code.strip())
            else:
                cl.login(clean_user, password)
            return str(cl.user_id)

        try:
            uid = await self._run_ig(_attempt_direct_login)
            self._client = cl
            serialized = self._write_session_file(cl)
            now = datetime.now(timezone.utc)
            await self._persist_account_state(
                username=clean_user,
                password=password,
                status="connected",
                ig_user_id=uid,
                session_json=serialized,
                last_error=None,
                verified_at=now,
            )
            await log_manager.log("SUCCESS", "instagram", f"Conectado a Instagram como @{clean_user}.")
            return {
                "status": "connected",
                "username": clean_user,
                "ig_user_id": uid,
                "message": f"Sesión iniciada correctamente como @{clean_user}.",
            }
        except TwoFactorRequired as exc:
            self._pending_2fa = PendingTwoFactor(
                username=clean_user,
                password=password,
                client=cl,
                created_at=time.time(),
            )
            await self._persist_account_state(
                username=clean_user,
                password=password,
                status="2fa_required",
                last_error=str(exc),
            )
            await log_manager.log("INFO", "instagram", f"@{clean_user} requiere código 2FA.")
            return {
                "status": "2fa_required",
                "username": clean_user,
                "message": "Se requiere el código de autenticación en dos pasos (2FA).",
            }
        except ChallengeRequired:
            # Start interactive challenge resolution in a dedicated background thread
            return await self._start_interactive_challenge(clean_user, password)
        except BadPassword as exc:
            await self._persist_account_state(
                username=clean_user,
                password=password,
                status="disconnected",
                last_error="Contraseña incorrecta.",
            )
            raise AppException(
                "Usuario o contraseña de Instagram incorrectos.",
                code="IG_BAD_CREDENTIALS",
                status_code=401,
            ) from exc
        except (PleaseWaitFewMinutes, RateLimitError) as exc:
            await self._persist_account_state(
                username=clean_user,
                password=password,
                status="rate_limited",
                last_error=str(exc),
            )
            raise
        except ClientError as exc:
            await self._persist_account_state(
                username=clean_user,
                password=password,
                status="disconnected",
                last_error=str(exc),
            )
            raise

    async def verify_2fa(self, code: str) -> dict[str, Any]:
        if not self._pending_2fa:
            raise AppException(
                "No hay ninguna verificación 2FA pendiente. Inicia sesión nuevamente.",
                code="NO_PENDING_2FA",
                status_code=400,
            )

        pending = self._pending_2fa

        def _complete_2fa() -> str:
            pending.client.login(pending.username, pending.password, verification_code=code.strip())
            return str(pending.client.user_id)

        try:
            uid = await self._run_ig(_complete_2fa)
            self._client = pending.client
            self._pending_2fa = None
            serialized = self._write_session_file(pending.client)
            now = datetime.now(timezone.utc)
            await self._persist_account_state(
                username=pending.username,
                password=pending.password,
                status="connected",
                ig_user_id=uid,
                session_json=serialized,
                last_error=None,
                verified_at=now,
            )
            await log_manager.log("SUCCESS", "instagram", f"Verificación 2FA completada para @{pending.username}.")
            return {
                "status": "connected",
                "username": pending.username,
                "ig_user_id": uid,
                "message": "Verificación 2FA completada y sesión guardada.",
            }
        except ChallengeRequired:
            self._pending_2fa = None
            return await self._start_interactive_challenge(pending.username, pending.password)

    async def _start_interactive_challenge(self, username: str, password: str) -> dict[str, Any]:
        pending = PendingChallenge(
            username=username,
            password=password,
            choice=None,
            code_event=threading.Event(),
            done_event=threading.Event(),
        )
        self._pending_challenge = pending
        challenge_prompt_ready = threading.Event()

        def _challenge_handler(_uname: str, choice: ChallengeChoice) -> str:
            pending.choice = "email" if choice == ChallengeChoice.EMAIL else "sms"
            challenge_prompt_ready.set()
            # Wait up to 5 minutes for user to submit code via web panel
            signaled = pending.code_event.wait(timeout=300)
            if not signaled or not pending.submitted_code:
                raise ChallengeRequired("Tiempo de espera agotado para ingresar el código de verificación.")
            return pending.submitted_code

        def _run_challenge_flow() -> None:
            cl = self._build_fresh_client()
            cl.challenge_code_handler = _challenge_handler
            try:
                cl.login(username, password)
                pending.authenticated_client = cl
            except Exception as exc:
                pending.error = exc
            finally:
                challenge_prompt_ready.set()
                pending.done_event.set()

        thread = threading.Thread(target=_run_challenge_flow, daemon=True, name="ig-challenge-worker")
        thread.start()

        # Wait briefly until instagrapi reaches challenge_code_handler or finishes/errors
        await asyncio.to_thread(challenge_prompt_ready.wait, 25.0)

        if pending.done_event.is_set() and pending.authenticated_client is not None:
            cl = pending.authenticated_client
            self._client = cl
            self._pending_challenge = None
            uid = str(cl.user_id)
            serialized = self._write_session_file(cl)
            now = datetime.now(timezone.utc)
            await self._persist_account_state(
                username=username,
                password=password,
                status="connected",
                ig_user_id=uid,
                session_json=serialized,
                last_error=None,
                verified_at=now,
            )
            return {
                "status": "connected",
                "username": username,
                "ig_user_id": uid,
                "message": f"Sesión conectada como @{username}.",
            }

        if pending.done_event.is_set() and pending.error is not None:
            err = pending.error
            self._pending_challenge = None
            await self._persist_account_state(
                username=username,
                password=password,
                status="challenge_required",
                last_error=str(err),
            )
            raise AppException(
                f"Instagram rechazó o bloqueó el desafío de seguridad: {err}",
                code="IG_CHALLENGE_FAILED",
                status_code=403,
            )

        channel = pending.choice or "email/sms"
        await self._persist_account_state(
            username=username,
            password=password,
            status="challenge_required",
            last_error=f"Código de desafío enviado por {channel}.",
        )
        await log_manager.log("INFO", "instagram", f"@{username} requiere código de desafío ({channel}).")
        return {
            "status": "challenge_required",
            "username": username,
            "challenge_channel": channel,
            "message": f"Ingresa el código de seguridad enviado por Instagram ({channel}).",
        }

    async def verify_challenge(self, code: str) -> dict[str, Any]:
        pending = self._pending_challenge
        if not pending:
            raise AppException(
                "No hay ningún desafío de seguridad pendiente. Inicia sesión nuevamente.",
                code="NO_PENDING_CHALLENGE",
                status_code=400,
            )

        pending.submitted_code = code.strip()
        pending.code_event.set()

        finished = await asyncio.to_thread(pending.done_event.wait, 30.0)
        self._pending_challenge = None

        if not finished:
            raise AppException(
                "Tiempo de espera agotado esperando respuesta de Instagram.",
                code="CHALLENGE_TIMEOUT",
                status_code=504,
            )

        if pending.error or pending.authenticated_client is None:
            msg = str(pending.error) if pending.error else "No se pudo verificar el desafío."
            await self._persist_account_state(
                username=pending.username,
                password=pending.password,
                status="challenge_required",
                last_error=msg,
            )
            raise AppException(
                f"Código inválido o desafío fallido: {msg}",
                code="IG_CHALLENGE_FAILED",
                status_code=400,
            )

        cl = pending.authenticated_client
        self._client = cl
        uid = str(cl.user_id)
        serialized = self._write_session_file(cl)
        now = datetime.now(timezone.utc)
        await self._persist_account_state(
            username=pending.username,
            password=pending.password,
            status="connected",
            ig_user_id=uid,
            session_json=serialized,
            last_error=None,
            verified_at=now,
        )
        await log_manager.log("SUCCESS", "instagram", f"Desafío superado para @{pending.username}.")
        return {
            "status": "connected",
            "username": pending.username,
            "ig_user_id": uid,
            "message": "Desafío verificado y sesión guardada.",
        }

    async def logout(self) -> None:
        self._pending_2fa = None
        self._pending_challenge = None
        self._following_cache = None

        if self._client is not None:
            cl = self._client
            try:
                await self._run_ig(cl.logout)
            except Exception:
                pass
            self._client = None

        session_path = self._settings.resolved_session_path
        if session_path.exists():
            session_path.unlink(missing_ok=True)

        if self._active_username:
            await self._persist_account_state(
                username=self._active_username,
                password=None,
                status="disconnected",
                session_json="",
                last_error=None,
            )
            await log_manager.log("INFO", "instagram", f"Sesión cerrada para @{self._active_username}.")
        self._status = "disconnected"

    def _require_connected_client(self) -> Client:
        if self._client is None or self._status in {"disconnected", "session_expired"}:
            raise AppException(
                "No hay una sesión de Instagram activa. Conecta una cuenta bot en Configuración.",
                code="IG_NOT_CONNECTED",
                status_code=400,
            )
        return self._client

    async def handle_ig_runtime_exception(self, exc: Exception) -> None:
        if isinstance(exc, (LoginRequired, ChallengeRequired)):
            await self._update_status_only("session_expired", str(exc))
        elif isinstance(exc, (PleaseWaitFewMinutes, RateLimitError)):
            await self._update_status_only("rate_limited", str(exc))

    async def get_following(self, refresh: bool = False) -> list[dict[str, Any]]:
        cl = self._require_connected_client()
        now = time.time()
        if not refresh and self._following_cache and (now - self._following_cache.fetched_at) < 300:
            return self._following_cache.items

        def _fetch() -> list[dict[str, Any]]:
            if not cl.user_id:
                raise LoginRequired("User ID not present in session.")
            following_map = cl.user_following(cl.user_id, amount=0)
            users: list[dict[str, Any]] = []
            for uid, user_short in following_map.items():
                users.append(
                    {
                        "ig_user_id": str(uid),
                        "username": user_short.username,
                        "full_name": user_short.full_name or user_short.username,
                        "profile_pic_url": str(user_short.profile_pic_url) if user_short.profile_pic_url else None,
                        "is_private": bool(getattr(user_short, "is_private", False)),
                    }
                )
            users.sort(key=lambda u: u["username"].lower())
            return users

        try:
            users = await self._run_ig(_fetch)
            self._following_cache = CachedFollowing(fetched_at=now, items=users)
            if self._status == "rate_limited":
                await self._update_status_only("connected", None)
            return users
        except (LoginRequired, ChallengeRequired, PleaseWaitFewMinutes, RateLimitError) as exc:
            await self.handle_ig_runtime_exception(exc)
            raise

    async def get_user_stories(self, user_pk: str) -> list[dict[str, Any]]:
        cl = self._require_connected_client()

        def _fetch() -> list[dict[str, Any]]:
            stories = cl.user_stories(int(user_pk))
            result: list[dict[str, Any]] = []
            for st in stories:
                is_video = st.media_type == 2 and bool(st.video_url)
                media_url = str(st.video_url) if is_video else (str(st.thumbnail_url) if st.thumbnail_url else None)
                if not media_url:
                    continue
                taken_at = st.taken_at
                if taken_at.tzinfo is None:
                    taken_at = taken_at.replace(tzinfo=timezone.utc)
                result.append(
                    {
                        "story_pk": str(st.pk),
                        "ig_code": getattr(st, "code", None),
                        "username": st.user.username,
                        "user_pk": str(st.user.pk),
                        "avatar_url": str(st.user.profile_pic_url) if st.user.profile_pic_url else None,
                        "media_type": "video" if is_video else "photo",
                        "media_url": media_url,
                        "thumbnail_url": str(st.thumbnail_url) if st.thumbnail_url else None,
                        "duration_seconds": float(getattr(st, "video_duration", 0.0) or 0.0) if is_video else None,
                        "taken_at": taken_at,
                    }
                )
            return result

        try:
            return await self._run_ig(_fetch)
        except (LoginRequired, ChallengeRequired, PleaseWaitFewMinutes, RateLimitError) as exc:
            await self.handle_ig_runtime_exception(exc)
            raise

    async def get_user_medias(self, user_pk: str, amount: int = 12) -> list[dict[str, Any]]:
        cl = self._require_connected_client()

        def _fetch() -> list[dict[str, Any]]:
            medias = cl.user_medias(int(user_pk), amount=amount)
            parsed: list[dict[str, Any]] = []
            for m in medias:
                taken_at = m.taken_at
                if taken_at.tzinfo is None:
                    taken_at = taken_at.replace(tzinfo=timezone.utc)
                product_type = getattr(m, "product_type", "") or ""
                source_type = "reel" if product_type == "clips" else "post"

                if m.media_type == 8 and getattr(m, "resources", None):
                    for idx, res in enumerate(m.resources):
                        is_video = res.media_type == 2 and bool(res.video_url)
                        url = str(res.video_url) if is_video else (str(res.thumbnail_url) if res.thumbnail_url else None)
                        if not url:
                            continue
                        parsed.append(
                            {
                                "ig_media_id": f"{m.pk}_{res.pk or idx}",
                                "ig_parent_pk": str(m.pk),
                                "ig_code": getattr(m, "code", None),
                                "source_type": source_type,
                                "media_type": "video" if is_video else "photo",
                                "media_url": url,
                                "caption": m.caption_text or None,
                                "taken_at": taken_at,
                                "duration_seconds": None,
                            }
                        )
                else:
                    is_video = m.media_type == 2 and bool(m.video_url)
                    url = str(m.video_url) if is_video else (str(m.thumbnail_url) if m.thumbnail_url else None)
                    if not url:
                        continue
                    parsed.append(
                        {
                            "ig_media_id": str(m.pk),
                            "ig_parent_pk": str(m.pk),
                            "ig_code": getattr(m, "code", None),
                            "source_type": source_type,
                            "media_type": "video" if is_video else "photo",
                            "media_url": url,
                            "caption": m.caption_text or None,
                            "taken_at": taken_at,
                            "duration_seconds": float(getattr(m, "video_duration", 0.0) or 0.0) if is_video else None,
                        }
                    )
            return parsed

        try:
            return await self._run_ig(_fetch)
        except (LoginRequired, ChallengeRequired, PleaseWaitFewMinutes, RateLimitError) as exc:
            await self.handle_ig_runtime_exception(exc)
            raise

    @staticmethod
    def _extract_username_from_input(raw: str) -> str:
        text = raw.strip()
        if text.startswith("http://") or text.startswith("https://"):
            parsed = urlparse(text)
            host = (parsed.hostname or "").lower()
            if host not in {"instagram.com", "www.instagram.com", "m.instagram.com"}:
                raise AppException(
                    "La URL debe pertenecer a instagram.com.",
                    code="INVALID_IG_URL",
                    status_code=400,
                )
            parts = [p for p in parsed.path.split("/") if p]
            if not parts or parts[0].lower() in {"p", "reel", "reels", "tv", "stories", "explore"}:
                raise AppException(
                    "La URL no corresponde a un perfil de Instagram válido.",
                    code="INVALID_IG_PROFILE_URL",
                    status_code=400,
                )
            text = parts[0]

        cleaned = text.lstrip("@").strip()
        if not re.match(r"^[a-zA-Z0-9._]{1,30}$", cleaned):
            raise AppException(
                "Nombre de usuario de Instagram inválido.",
                code="INVALID_IG_USERNAME",
                status_code=400,
            )
        return cleaned

    @staticmethod
    def _extract_shortcode_from_url(raw_url: str) -> str:
        text = raw_url.strip()
        parsed = urlparse(text)
        if parsed.scheme not in {"http", "https"}:
            raise AppException(
                "Ingresa una URL válida que comience con https://.",
                code="INVALID_IG_URL",
                status_code=400,
            )
        host = (parsed.hostname or "").lower()
        if host not in {"instagram.com", "www.instagram.com", "m.instagram.com"}:
            raise AppException(
                "Solo se admiten URLs oficiales de instagram.com.",
                code="INVALID_IG_URL",
                status_code=400,
            )
        match = re.match(
            r"^/(?:[A-Za-z0-9._-]+/)?(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)/?",
            parsed.path,
        )
        if not match:
            raise AppException(
                "La URL debe apuntar a una publicación (/p/...), Reel (/reel/...) o video (/tv/...).",
                code="INVALID_IG_MEDIA_URL",
                status_code=400,
            )
        return match.group(1)

    @staticmethod
    def _build_grouped_post(m: Any) -> Optional[dict[str, Any]]:
        taken_at = m.taken_at
        if taken_at.tzinfo is None:
            taken_at = taken_at.replace(tzinfo=timezone.utc)

        product_type = getattr(m, "product_type", "") or ""
        source_type = "reel" if product_type == "clips" else "post"
        user_obj = getattr(m, "user", None)
        username = getattr(user_obj, "username", None) or "instagram_user"
        user_pk = str(getattr(user_obj, "pk", "") or "")
        avatar_url = str(user_obj.profile_pic_url) if getattr(user_obj, "profile_pic_url", None) else None

        resources: list[dict[str, Any]] = []
        if m.media_type == 8 and getattr(m, "resources", None):
            post_media_type = "carousel"
            for idx, res in enumerate(m.resources):
                is_video = res.media_type == 2 and bool(res.video_url)
                url = str(res.video_url) if is_video else (str(res.thumbnail_url) if res.thumbnail_url else None)
                if not url:
                    continue
                resources.append(
                    {
                        "ig_media_id": f"{m.pk}_{res.pk or idx}",
                        "media_type": "video" if is_video else "photo",
                        "media_url": url,
                        "thumbnail_url": str(res.thumbnail_url) if res.thumbnail_url else None,
                        "duration_seconds": None,
                    }
                )
        else:
            is_video = m.media_type == 2 and bool(m.video_url)
            url = str(m.video_url) if is_video else (str(m.thumbnail_url) if m.thumbnail_url else None)
            if url:
                post_media_type = "video" if is_video else "photo"
                resources.append(
                    {
                        "ig_media_id": str(m.pk),
                        "media_type": "video" if is_video else "photo",
                        "media_url": url,
                        "thumbnail_url": str(m.thumbnail_url) if m.thumbnail_url else None,
                        "duration_seconds": float(getattr(m, "video_duration", 0.0) or 0.0) if is_video else None,
                    }
                )
            else:
                post_media_type = "photo"

        if not resources:
            return None

        return {
            "post_pk": str(m.pk),
            "ig_code": getattr(m, "code", None),
            "username": username,
            "user_pk": user_pk,
            "avatar_url": avatar_url,
            "source_type": source_type,
            "media_type": post_media_type,
            "caption": getattr(m, "caption_text", None) or None,
            "taken_at": taken_at,
            "resources": resources,
        }

    async def lookup_user(self, username_or_url: str) -> dict[str, Any]:
        cl = self._require_connected_client()
        username = self._extract_username_from_input(username_or_url)

        def _fetch() -> dict[str, Any]:
            info = cl.user_info_by_username(username)
            return {
                "ig_user_id": str(info.pk),
                "username": info.username,
                "full_name": info.full_name or info.username,
                "profile_pic_url": str(info.profile_pic_url) if info.profile_pic_url else None,
                "is_private": bool(getattr(info, "is_private", False)),
                "biography": getattr(info, "biography", None) or None,
                "media_count": getattr(info, "media_count", None),
            }

        try:
            return await self._run_ig(_fetch)
        except (LoginRequired, ChallengeRequired, PleaseWaitFewMinutes, RateLimitError) as exc:
            await self.handle_ig_runtime_exception(exc)
            raise
        except ClientError as exc:
            raise AppException(
                f"No se pudo obtener el perfil @{username}: {exc}",
                code="IG_PROFILE_NOT_FOUND",
                status_code=404,
            ) from exc

    async def get_user_posts_live(self, user_pk: str, amount: int = 18) -> list[dict[str, Any]]:
        cl = self._require_connected_client()

        def _fetch() -> list[dict[str, Any]]:
            medias = cl.user_medias(int(user_pk), amount=amount)
            posts: list[dict[str, Any]] = []
            for m in medias:
                grouped = self._build_grouped_post(m)
                if grouped:
                    posts.append(grouped)
            return posts

        try:
            return await self._run_ig(_fetch)
        except (LoginRequired, ChallengeRequired, PleaseWaitFewMinutes, RateLimitError) as exc:
            await self.handle_ig_runtime_exception(exc)
            raise

    @staticmethod
    def _extract_highlight_pk_from_url(raw_url: str) -> Optional[str]:
        parsed = urlparse(raw_url.strip())
        if parsed.scheme not in {"http", "https"}:
            return None
        host = (parsed.hostname or "").lower()
        if host not in {"instagram.com", "www.instagram.com", "m.instagram.com"}:
            return None
        match = re.match(r"^/stories/highlights/(\d+)/?", parsed.path)
        return match.group(1) if match else None

    @staticmethod
    def _extract_cover_url(cover_media: Any) -> Optional[str]:
        if not cover_media:
            return None
        if isinstance(cover_media, dict):
            cropped = cover_media.get("cropped_image_version") or {}
            url = cropped.get("url")
            return str(url) if url else None
        cropped = getattr(cover_media, "cropped_image_version", None)
        if isinstance(cropped, dict):
            url = cropped.get("url")
            return str(url) if url else None
        url = getattr(cropped, "url", None) if cropped else None
        return str(url) if url else None

    async def get_user_highlights(self, user_pk: str) -> list[dict[str, Any]]:
        cl = self._require_connected_client()

        def _fetch() -> list[dict[str, Any]]:
            highlights = cl.user_highlights(int(user_pk))
            results: list[dict[str, Any]] = []
            for h in highlights:
                clean_pk = str(h.pk).replace("highlight:", "")
                user_obj = getattr(h, "user", None)
                uname = getattr(user_obj, "username", None) or ""
                uid = str(getattr(user_obj, "pk", "") or user_pk)
                cover_url = self._extract_cover_url(getattr(h, "cover_media", None))
                results.append(
                    {
                        "highlight_pk": clean_pk,
                        "title": getattr(h, "title", None) or "Destacada",
                        "cover_url": cover_url,
                        "media_count": int(getattr(h, "media_count", 0) or 0),
                        "username": uname,
                        "user_pk": uid,
                    }
                )
            return results

        try:
            return await self._run_ig(_fetch)
        except (LoginRequired, ChallengeRequired, PleaseWaitFewMinutes, RateLimitError) as exc:
            await self.handle_ig_runtime_exception(exc)
            raise

    async def get_highlight_detail(self, highlight_pk: str) -> dict[str, Any]:
        cl = self._require_connected_client()
        clean_pk = str(highlight_pk).replace("highlight:", "").strip()

        def _fetch() -> dict[str, Any]:
            info = cl.highlight_info(int(clean_pk))
            user_obj = getattr(info, "user", None)
            uname = getattr(user_obj, "username", None) or "instagram_user"
            uid = str(getattr(user_obj, "pk", "") or "")
            avatar_url = (
                str(user_obj.profile_pic_url)
                if getattr(user_obj, "profile_pic_url", None)
                else None
            )

            items: list[dict[str, Any]] = []
            for st in getattr(info, "items", None) or []:
                is_video = st.media_type == 2 and bool(st.video_url)
                media_url = (
                    str(st.video_url)
                    if is_video
                    else (str(st.thumbnail_url) if st.thumbnail_url else None)
                )
                if not media_url:
                    continue
                st_user = getattr(st, "user", None)
                st_uname = getattr(st_user, "username", None) or uname
                st_uid = str(getattr(st_user, "pk", "") or uid)
                if not avatar_url and getattr(st_user, "profile_pic_url", None):
                    avatar_url = str(st_user.profile_pic_url)
                taken_at = st.taken_at
                if taken_at.tzinfo is None:
                    taken_at = taken_at.replace(tzinfo=timezone.utc)
                items.append(
                    {
                        "story_pk": str(st.pk),
                        "ig_code": getattr(st, "code", None),
                        "username": st_uname,
                        "user_pk": st_uid,
                        "media_type": "video" if is_video else "photo",
                        "media_url": media_url,
                        "thumbnail_url": str(st.thumbnail_url) if st.thumbnail_url else None,
                        "duration_seconds": (
                            float(getattr(st, "video_duration", 0.0) or 0.0) if is_video else None
                        ),
                        "taken_at": taken_at,
                    }
                )

            return {
                "highlight_pk": clean_pk,
                "title": getattr(info, "title", None) or "Destacada",
                "username": items[0]["username"] if items and uname == "instagram_user" else uname,
                "user_pk": items[0]["user_pk"] if items and not uid else uid,
                "avatar_url": avatar_url,
                "items": items,
            }

        try:
            return await self._run_ig(_fetch)
        except (LoginRequired, ChallengeRequired, PleaseWaitFewMinutes, RateLimitError) as exc:
            await self.handle_ig_runtime_exception(exc)
            raise
        except ClientError as exc:
            raise AppException(
                f"No se pudo acceder a la historia destacada: {exc}",
                code="IG_HIGHLIGHT_UNAVAILABLE",
                status_code=404,
            ) from exc

    async def get_media_by_url(self, raw_url: str) -> dict[str, Any]:
        highlight_pk = self._extract_highlight_pk_from_url(raw_url)
        if highlight_pk:
            detail = await self.get_highlight_detail(highlight_pk)
            if not detail["items"]:
                raise AppException(
                    "La historia destacada no contiene elementos descargables.",
                    code="MEDIA_EMPTY",
                    status_code=404,
                )
            resources = [
                {
                    "ig_media_id": item["story_pk"],
                    "media_type": item["media_type"],
                    "media_url": item["media_url"],
                    "thumbnail_url": item.get("thumbnail_url"),
                    "duration_seconds": item.get("duration_seconds"),
                }
                for item in detail["items"]
            ]
            return {
                "post_pk": detail["highlight_pk"],
                "ig_code": None,
                "username": detail["username"],
                "user_pk": detail["user_pk"],
                "avatar_url": detail.get("avatar_url"),
                "source_type": "highlight",
                "media_type": "carousel" if len(resources) > 1 else resources[0]["media_type"],
                "caption": f"Destacada: {detail['title']}",
                "taken_at": detail["items"][0]["taken_at"],
                "resources": resources,
            }

        cl = self._require_connected_client()
        shortcode = self._extract_shortcode_from_url(raw_url)

        def _fetch() -> dict[str, Any]:
            pk = cl.media_pk_from_code(shortcode)
            media = cl.media_info(pk)
            grouped = self._build_grouped_post(media)
            if not grouped:
                raise AppException(
                    "No se encontraron archivos descargables en la publicación.",
                    code="MEDIA_EMPTY",
                    status_code=404,
                )
            return grouped

        try:
            return await self._run_ig(_fetch)
        except AppException:
            raise
        except (LoginRequired, ChallengeRequired, PleaseWaitFewMinutes, RateLimitError) as exc:
            await self.handle_ig_runtime_exception(exc)
            raise
        except ClientError as exc:
            raise AppException(
                f"No se pudo acceder a la publicación (puede ser privada o eliminada): {exc}",
                code="IG_MEDIA_UNAVAILABLE",
                status_code=404,
            ) from exc

    async def get_media_by_pk(self, post_pk: str) -> dict[str, Any]:
        cl = self._require_connected_client()

        def _fetch() -> dict[str, Any]:
            media = cl.media_info(int(post_pk))
            grouped = self._build_grouped_post(media)
            if not grouped:
                raise AppException(
                    "No se encontraron archivos descargables en la publicación.",
                    code="MEDIA_EMPTY",
                    status_code=404,
                )
            return grouped

        try:
            return await self._run_ig(_fetch)
        except AppException:
            raise
        except (LoginRequired, ChallengeRequired, PleaseWaitFewMinutes, RateLimitError) as exc:
            await self.handle_ig_runtime_exception(exc)
            raise
        except ClientError as exc:
            raise AppException(
                f"No se pudo acceder a la publicación: {exc}",
                code="IG_MEDIA_UNAVAILABLE",
                status_code=404,
            ) from exc

    async def shutdown(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=True)


ig_service = InstagramService()
