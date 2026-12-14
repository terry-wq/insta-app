from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from app.api.router import api_router
from app.core.config import get_settings
from app.core.exceptions import register_exception_handlers
from app.core.scheduler import scheduler_manager
from app.core.security import hash_password
from app.db.base import Base
from app.db.models import AdminUser, BotSettings
from app.db.session import AsyncSessionLocal, engine
from app.services.ig_client import ig_service
from app.utils.logger import configure_stdlib_logging, log_manager


async def _bootstrap_database_defaults() -> None:
    settings = get_settings()
    # Ensure schema exists if Alembic wasn't invoked prior to dev run
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        # Ensure singleton BotSettings row
        bot_cfg = await db.get(BotSettings, 1)
        if bot_cfg is None:
            bot_cfg = BotSettings(
                id=1,
                bot_enabled=False,
                interval_hours=settings.DEFAULT_BOT_INTERVAL_HOURS,
                min_delay_seconds=settings.DEFAULT_MIN_DELAY_SECONDS,
                max_delay_seconds=settings.DEFAULT_MAX_DELAY_SECONDS,
                max_posts_per_user=settings.DEFAULT_MAX_POSTS_PER_USER,
            )
            db.add(bot_cfg)

        # If ADMIN_PASSWORD is configured via env, ensure/sync the admin user cleanly
        env_pw = settings.ADMIN_PASSWORD.strip()
        if env_pw:
            res = await db.execute(select(AdminUser).where(AdminUser.username == settings.ADMIN_USERNAME))
            admin = res.scalar_one_or_none()
            if admin is None:
                db.add(
                    AdminUser(
                        username=settings.ADMIN_USERNAME,
                        password_hash=hash_password(env_pw),
                        is_active=True,
                    )
                )
            else:
                admin.password_hash = hash_password(env_pw)
                admin.is_active = True

        await db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    configure_stdlib_logging(settings.LOG_LEVEL)
    settings.ensure_directories()

    await _bootstrap_database_defaults()

    if not settings.has_persistent_jwt_key:
        await log_manager.log(
            "WARNING",
            "system",
            "JWT_SECRET_KEY no está definida en .env; se usará una clave temporal en memoria.",
            persist=False,
        )
    if not settings.has_persistent_fernet_key:
        await log_manager.log(
            "WARNING",
            "system",
            "FERNET_KEY no está definida en .env; configura una clave fija para persistir sesiones de Instagram.",
            persist=False,
        )

    await ig_service.restore_session_on_startup()
    await scheduler_manager.start()
    await log_manager.log("INFO", "system", f"{settings.APP_NAME} iniciado y listo.")

    try:
        yield
    finally:
        await scheduler_manager.shutdown()
        await ig_service.shutdown()
        await engine.dispose()


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title=settings.APP_NAME,
        version="1.0.0",
        description="Self-hosted Instagram Stories, Posts & Reels archiver and live viewer.",
        lifespan=lifespan,
        docs_url="/api/docs" if settings.APP_ENV != "production" else None,
        redoc_url=None,
    )

    # CORS only needed in separate dev server mode (e.g. Vite :5173 -> FastAPI :8000)
    if settings.APP_ENV != "production" and settings.cors_origins_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins_list,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
        )

    register_exception_handlers(app)

    @app.get("/api/v1/health", tags=["Health"])
    async def health_check() -> dict[str, str]:
        return {"status": "ok", "app": settings.APP_NAME, "ig_status": ig_service.status}

    app.include_router(api_router, prefix="/api/v1")

    # Unified Native Production Serving of React SPA (frontend/dist)
    dist_dir: Path = settings.resolved_frontend_dist_dir
    index_html = dist_dir / "index.html"
    assets_dir = dist_dir / "assets"

    if assets_dir.exists() and assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        # Never swallow unknown API routes
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Endpoint de API no encontrado.")

        if not index_html.exists():
            return JSONResponse(
                status_code=200,
                content={
                    "app": settings.APP_NAME,
                    "mode": "api-only",
                    "message": "Frontend build no encontrado en frontend/dist. Ejecuta 'npm run build' en frontend/.",
                    "health": "/api/v1/health",
                },
            )

        if full_path:
            dist_resolved = dist_dir.resolve()
            candidate = (dist_resolved / full_path).resolve()
            if candidate.is_relative_to(dist_resolved) and candidate.is_file():
                return FileResponse(candidate)

        return FileResponse(index_html)

    return app


app = create_app()
