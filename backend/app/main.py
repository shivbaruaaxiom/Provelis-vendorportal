from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import get_settings
from app.core.http_security import install_http_security_middleware
from app.core.logging import configure_logging
from app.db.session import SessionLocal
from app.services.auth_session_cleanup_scheduler import AuthSessionCleanupSchedulerService
from app.services.compliance_expiry_scheduler import ComplianceExpirySchedulerService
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
    compliance_expiry_scheduler = ComplianceExpirySchedulerService(
        settings=settings,
        session_factory=SessionLocal,
    )
    await hourly_sync_service.start()
    await ticket_auto_close_scheduler.start()
    await auth_session_cleanup_scheduler.start()
    await compliance_expiry_scheduler.start()
    try:
        yield
    finally:
        await compliance_expiry_scheduler.stop()
        await auth_session_cleanup_scheduler.stop()
        await ticket_auto_close_scheduler.stop()
        await hourly_sync_service.stop()


def create_application() -> FastAPI:
    settings = get_settings()
    # Interactive API docs and the OpenAPI schema are useful in non-prod but
    # needlessly expose the full API surface in production — gate them off.
    expose_docs = settings.environment != "production"
    app = FastAPI(
        title=settings.project_name,
        version=settings.version,
        debug=settings.debug,
        lifespan=lifespan,
        openapi_url=f"{settings.api_v1_str}/openapi.json" if expose_docs else None,
        docs_url="/docs" if expose_docs else None,
        redoc_url="/redoc" if expose_docs else None,
    )

    # Added inner-first: the hardening stack goes on, then CORS last so CORS is
    # the OUTERMOST layer — it must wrap even the 429/413 responses our limiter
    # and body-size guard emit, or a browser couldn't read those cross-origin.
    install_http_security_middleware(app, settings=settings)

    if settings.backend_cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.backend_cors_origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type", "X-System-Key"],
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

