from __future__ import annotations

from typing import Any, Optional

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from instagrapi.exceptions import (
    BadPassword,
    ChallengeRequired,
    ClientError,
    LoginRequired,
    PleaseWaitFewMinutes,
    RateLimitError,
    TwoFactorRequired,
)
from starlette.exceptions import HTTPException as StarletteHTTPException


class AppException(Exception):
    def __init__(
        self,
        message: str,
        code: str = "APP_ERROR",
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: Optional[Any] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details


def _error_payload(code: str, message: str, details: Optional[Any] = None) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "error": {
            "code": code,
            "message": message,
        }
    }
    if details is not None:
        payload["error"]["details"] = details
    return payload


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppException)
    async def app_exception_handler(_request: Request, exc: AppException) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=_error_payload(exc.code, exc.message, exc.details),
        )

    @app.exception_handler(LoginRequired)
    async def ig_login_required_handler(_request: Request, exc: LoginRequired) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content=_error_payload(
                "IG_LOGIN_REQUIRED",
                "La sesión de Instagram ha expirado o requiere iniciar sesión nuevamente.",
                str(exc),
            ),
        )

    @app.exception_handler(TwoFactorRequired)
    async def ig_2fa_required_handler(_request: Request, exc: TwoFactorRequired) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content=_error_payload(
                "IG_2FA_REQUIRED",
                "Instagram requiere verificación en dos pasos (2FA).",
                str(exc),
            ),
        )

    @app.exception_handler(ChallengeRequired)
    async def ig_challenge_required_handler(_request: Request, exc: ChallengeRequired) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content=_error_payload(
                "IG_CHALLENGE_REQUIRED",
                "Instagram solicita superar un desafío de seguridad (código por correo o SMS).",
                str(exc),
            ),
        )

    @app.exception_handler(PleaseWaitFewMinutes)
    @app.exception_handler(RateLimitError)
    async def ig_rate_limit_handler(_request: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content=_error_payload(
                "IG_RATE_LIMITED",
                "Instagram ha limitado temporalmente las peticiones. Espera unos minutos antes de reintentar.",
                str(exc),
            ),
        )

    @app.exception_handler(BadPassword)
    async def ig_bad_password_handler(_request: Request, exc: BadPassword) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content=_error_payload(
                "IG_BAD_CREDENTIALS",
                "Usuario o contraseña de Instagram incorrectos.",
                str(exc),
            ),
        )

    @app.exception_handler(ClientError)
    async def ig_client_error_handler(_request: Request, exc: ClientError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_502_BAD_GATEWAY,
            content=_error_payload(
                "IG_CLIENT_ERROR",
                "Error de comunicación con Instagram.",
                str(exc),
            ),
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        detail = exc.detail if isinstance(exc.detail, str) else "Error en la solicitud"
        return JSONResponse(
            status_code=exc.status_code,
            content=_error_payload(f"HTTP_{exc.status_code}", detail),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content=_error_payload(
                "VALIDATION_ERROR",
                "Los datos enviados no son válidos.",
                exc.errors(),
            ),
        )
