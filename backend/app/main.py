from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import SessionLocal
from app.services.auth_session_cleanup_scheduler import AuthSessionCleanupSchedulerService
from app.services.quickbooks_api_logs import QuickbooksApiLogService
from app.services.quickbooks_hourly_sync import QuickbooksHourlySyncService
from app.services.quickbooks_oauth import QuickbooksOAuthService
from app.services.ticket_auto_close_scheduler import TicketAutoCloseSchedulerService


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    settings = get_settings()
    quickbooks_api_log_service = QuickbooksApiLogService(session_factory=SessionLocal)
    hourly_sync_service = QuickbooksHourlySyncService(
        settings=settings,
        session_factory=SessionLocal,
        oauth_service=QuickbooksOAuthService(
            settings=settings,
            api_log_service=quickbooks_api_log_service,
        ),
    )
    app.state.quickbooks_hourly_sync_service = hourly_sync_service
    ticket_auto_close_scheduler = TicketAutoCloseSchedulerService(
        settings=settings,
        session_factory=SessionLocal,
    )
    auth_session_cleanup_scheduler = AuthSessionCleanupSchedulerService(
        settings=settings,
        session_factory=SessionLocal,
    )
    await hourly_sync_service.start()
    await ticket_auto_close_scheduler.start()
    await auth_session_cleanup_scheduler.start()
    try:
        yield
    finally:
        await auth_session_cleanup_scheduler.stop()
        await ticket_auto_close_scheduler.stop()
        await hourly_sync_service.stop()


def create_application() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.project_name,
        version=settings.version,
        debug=settings.debug,
        lifespan=lifespan,
        openapi_url=f"{settings.api_v1_str}/openapi.json",
        docs_url="/docs",
        redoc_url="/redoc",
    )

    if settings.backend_cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.backend_cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    @app.get("/", tags=["meta"])
    async def root() -> dict[str, str]:
        return {
            "message": f"{settings.project_name} is running.",
            "docs_url": "/docs",
        }

    app.include_router(api_router, prefix=settings.api_v1_str)
    return app


app = create_application()

