import hmac
from functools import lru_cache
from typing import Any
from uuid import UUID

import jwt
from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session, joinedload

from app.core.clerk import ClerkAuthError, verify_clerk_token
from app.core.config import Settings, get_settings
from app.core.security import JWTError, decode_access_token
from app.db.session import SessionLocal, get_db_session
from app.integrations.quickbooks.services import QuickbooksIntegrationService
from app.models.enums import InternalUserRole, VendorStatus
from app.models.internal_user import InternalUser
from app.models.vendor_user import VendorUser
from app.services.health import HealthService
from app.services.password_reset import PasswordResetService
from app.services.quickbooks_bill_payment_sync import QuickbooksBillPaymentSyncService
from app.services.quickbooks_api_logs import QuickbooksApiLogService
from app.services.quickbooks_bill_create import QuickbooksBillCreateService
from app.services.quickbooks_bill_workflow import QuickbooksBillWorkflowService
from app.services.quickbooks_bill_sync import QuickbooksBillSyncService
from app.services.quickbooks_client import QuickbooksClient
from app.services.quickbooks_hourly_sync import QuickbooksHourlySyncService
from app.services.quickbooks_oauth import QuickbooksOAuthService
from app.services.quickbooks_purchase_order_sync import QuickbooksPurchaseOrderSyncService
from app.services.quickbooks_purchase_order_create import QuickbooksPurchaseOrderCreateService
from app.services.quickbooks_sync_monitor import QuickbooksSyncMonitorService
from app.services.quickbooks_sync import QuickbooksSyncRunner
from app.services.quickbooks_vendor_update import QuickbooksVendorUpdateService
from app.services.vendor_change_requests import VendorChangeRequestService
from app.services.quickbooks_vendor_create import QuickbooksVendorCreateService
from app.services.quickbooks_vendor_sync import QuickbooksVendorSyncService
from app.services.quickbooks_worker_create import QuickbooksWorkerCreateService
from app.services.quickbooks_worker_sync import QuickbooksWorkerSyncService
from app.services.storage import AzureBlobStorageService
from app.services.ticketing import TicketingService
from app.services.vendors import VendorManagementService
from app.services.vendor_compliance_documents import VendorComplianceDocumentService
from app.services.vendor_invoices import VendorInvoiceStatusService
from app.services.email_delivery import (
    EmailDeliveryClient,
    PasswordResetEmailSender,
    VendorTicketStatusEmailSender,
    VendorInviteEmailSender,
    build_email_delivery_client,
)
from app.services.auth_rate_limits import AuthRateLimitService
from app.services.auth_sessions import AuthSessionError, AuthSessionService

bearer_scheme = HTTPBearer(auto_error=False)


def get_auth_session_service(
    db: Session = Depends(get_db_session),
) -> AuthSessionService:
    return AuthSessionService(db=db)


@lru_cache
def get_health_service() -> HealthService:
    settings: Settings = get_settings()
    return HealthService(settings=settings)


def get_current_internal_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db_session),
    auth_session_service: AuthSessionService = Depends(get_auth_session_service),
) -> InternalUser:
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    try:
        payload = resolve_authenticated_token(
            credentials.credentials,
            auth_session_service=auth_session_service,
            db=db,
        )
        if payload.get("user_type") not in (None, "internal"):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Internal user authentication required.",
            )
        user_id = UUID(str(payload["user_id"]))
    except (JWTError, AuthSessionError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        ) from exc

    user = db.get(InternalUser, user_id)
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User is not authorized.",
        )

    return user


def get_current_vendor_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db_session),
    auth_session_service: AuthSessionService = Depends(get_auth_session_service),
) -> VendorUser:
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    try:
        payload = resolve_authenticated_token(
            credentials.credentials,
            auth_session_service=auth_session_service,
            db=db,
        )
        if payload.get("user_type") != "vendor":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Vendor user authentication required.",
            )
        user_id = UUID(str(payload["user_id"]))
        token_vendor_id = (
            UUID(str(payload["vendor_id"])) if payload.get("vendor_id") else None
        )
    except (JWTError, AuthSessionError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        ) from exc

    user = (
        db.query(VendorUser)
        .options(joinedload(VendorUser.vendor))
        .filter(VendorUser.user_id == user_id)
        .first()
    )
    if user is None or not user.is_active or user.vendor.status != VendorStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User is not authorized.",
        )

    if token_vendor_id is not None and user.vendor_id != token_vendor_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )

    return user


def require_super_admin(
    current_user: InternalUser = Depends(get_current_internal_user),
) -> InternalUser:
    if current_user.role != InternalUserRole.SUPER_ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="SUPER_ADMIN access required.",
        )
    return current_user


def require_system_key(
    x_system_key: str | None = Header(default=None, alias="X-System-Key"),
    settings: Settings = Depends(get_settings),
) -> None:
    """System-to-system auth for internal calls (e.g. the ACA signed-agreement
    compliance handoff). Fail-closed: if ACA_SYSTEM_KEY is unset, every call is
    rejected. Constant-time comparison avoids timing leaks."""
    expected = settings.aca_system_key
    if not expected or not x_system_key or not hmac.compare_digest(x_system_key, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid system key.",
        )


@lru_cache
def get_quickbooks_api_log_service() -> QuickbooksApiLogService:
    return QuickbooksApiLogService(session_factory=SessionLocal)


@lru_cache
def get_quickbooks_oauth_service() -> QuickbooksOAuthService:
    settings: Settings = get_settings()
    return QuickbooksOAuthService(
        settings=settings,
        api_log_service=get_quickbooks_api_log_service(),
    )


def get_quickbooks_client(
    db: Session = Depends(get_db_session),
    oauth_service: QuickbooksOAuthService = Depends(get_quickbooks_oauth_service),
    api_log_service: QuickbooksApiLogService = Depends(get_quickbooks_api_log_service),
) -> QuickbooksClient:
    return QuickbooksClient(
        db=db,
        oauth_service=oauth_service,
        api_log_service=api_log_service,
    )


def get_quickbooks_sync_runner(
    db: Session = Depends(get_db_session),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksSyncRunner:
    return QuickbooksSyncRunner(db=db, quickbooks_client=quickbooks_client)


def get_quickbooks_vendor_sync_service(
    db: Session = Depends(get_db_session),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
    sync_runner: QuickbooksSyncRunner = Depends(get_quickbooks_sync_runner),
) -> QuickbooksVendorSyncService:
    return QuickbooksVendorSyncService(
        db=db,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )


def get_quickbooks_vendor_create_service(
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksVendorCreateService:
    return QuickbooksVendorCreateService(quickbooks_client=quickbooks_client)


def get_quickbooks_vendor_update_service(
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksVendorUpdateService:
    return QuickbooksVendorUpdateService(quickbooks_client=quickbooks_client)


def get_vendor_change_request_service(
    db: Session = Depends(get_db_session),
    quickbooks_vendor_update_service: QuickbooksVendorUpdateService = Depends(
        get_quickbooks_vendor_update_service
    ),
) -> VendorChangeRequestService:
    return VendorChangeRequestService(
        db=db,
        quickbooks_vendor_update_service=quickbooks_vendor_update_service,
    )


def get_quickbooks_worker_create_service(
    db: Session = Depends(get_db_session),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksWorkerCreateService:
    return QuickbooksWorkerCreateService(
        db=db,
        quickbooks_client=quickbooks_client,
    )


def get_quickbooks_worker_sync_service(
    db: Session = Depends(get_db_session),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
    sync_runner: QuickbooksSyncRunner = Depends(get_quickbooks_sync_runner),
) -> QuickbooksWorkerSyncService:
    return QuickbooksWorkerSyncService(
        db=db,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )


def get_quickbooks_purchase_order_sync_service(
    db: Session = Depends(get_db_session),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
    sync_runner: QuickbooksSyncRunner = Depends(get_quickbooks_sync_runner),
) -> QuickbooksPurchaseOrderSyncService:
    return QuickbooksPurchaseOrderSyncService(
        db=db,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )


def get_quickbooks_purchase_order_create_service(
    db: Session = Depends(get_db_session),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksPurchaseOrderCreateService:
    return QuickbooksPurchaseOrderCreateService(
        db=db,
        quickbooks_client=quickbooks_client,
    )


def get_quickbooks_bill_sync_service(
    db: Session = Depends(get_db_session),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
    sync_runner: QuickbooksSyncRunner = Depends(get_quickbooks_sync_runner),
) -> QuickbooksBillSyncService:
    return QuickbooksBillSyncService(
        db=db,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )


def get_quickbooks_bill_create_service(
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksBillCreateService:
    return QuickbooksBillCreateService(quickbooks_client=quickbooks_client)


def get_quickbooks_bill_workflow_service(
    db: Session = Depends(get_db_session),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
    settings: Settings = Depends(get_settings),
) -> QuickbooksBillWorkflowService:
    return QuickbooksBillWorkflowService(
        db=db,
        quickbooks_client=quickbooks_client,
        storage_service=AzureBlobStorageService(settings=settings),
    )


def get_quickbooks_bill_payment_sync_service(
    db: Session = Depends(get_db_session),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
    sync_runner: QuickbooksSyncRunner = Depends(get_quickbooks_sync_runner),
) -> QuickbooksBillPaymentSyncService:
    return QuickbooksBillPaymentSyncService(
        db=db,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )


def get_quickbooks_integration_service(
    oauth_service: QuickbooksOAuthService = Depends(get_quickbooks_oauth_service),
) -> QuickbooksIntegrationService:
    return QuickbooksIntegrationService(oauth_service)


def get_quickbooks_hourly_sync_service(
    request: Request,
) -> QuickbooksHourlySyncService:
    hourly_sync_service = getattr(
        request.app.state,
        "quickbooks_hourly_sync_service",
        None,
    )
    if not isinstance(hourly_sync_service, QuickbooksHourlySyncService):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="QuickBooks scheduler is not available.",
        )
    return hourly_sync_service


def get_quickbooks_sync_monitor_service(
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
    integration_service: QuickbooksIntegrationService = Depends(
        get_quickbooks_integration_service
    ),
    hourly_sync_service: QuickbooksHourlySyncService = Depends(
        get_quickbooks_hourly_sync_service
    ),
) -> QuickbooksSyncMonitorService:
    return QuickbooksSyncMonitorService(
        db=db,
        settings=settings,
        integration_service=integration_service,
        hourly_sync_service=hourly_sync_service,
    )


@lru_cache
def get_email_delivery_client() -> EmailDeliveryClient:
    settings = get_settings()
    return build_email_delivery_client(settings=settings)


@lru_cache
def get_password_reset_email_sender() -> PasswordResetEmailSender:
    settings = get_settings()
    return PasswordResetEmailSender(
        client=get_email_delivery_client(),
        settings=settings,
    )


@lru_cache
def get_vendor_invite_email_sender() -> VendorInviteEmailSender:
    settings = get_settings()
    return VendorInviteEmailSender(
        client=get_email_delivery_client(),
        settings=settings,
    )


@lru_cache
def get_vendor_ticket_status_email_sender() -> VendorTicketStatusEmailSender:
    settings = get_settings()
    return VendorTicketStatusEmailSender(
        client=get_email_delivery_client(),
        settings=settings,
    )


def get_ticketing_service(
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
    email_sender: VendorTicketStatusEmailSender = Depends(get_vendor_ticket_status_email_sender),
) -> TicketingService:
    return TicketingService(
        db=db,
        storage_service=AzureBlobStorageService(settings=settings),
        email_sender=email_sender,
    )


def get_vendor_management_service(
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
    email_sender: VendorInviteEmailSender = Depends(get_vendor_invite_email_sender),
) -> VendorManagementService:
    return VendorManagementService(db=db, settings=settings, email_sender=email_sender)


def get_vendor_compliance_document_service(
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> VendorComplianceDocumentService:
    return VendorComplianceDocumentService(
        db=db,
        storage_service=AzureBlobStorageService(settings=settings),
    )


def get_auth_rate_limit_service(
    db: Session = Depends(get_db_session),
) -> AuthRateLimitService:
    return AuthRateLimitService(db=db)


def get_password_reset_service(
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
    email_sender: PasswordResetEmailSender = Depends(get_password_reset_email_sender),
    auth_session_service: AuthSessionService = Depends(get_auth_session_service),
) -> PasswordResetService:
    return PasswordResetService(
        db=db,
        settings=settings,
        email_sender=email_sender,
        auth_session_service=auth_session_service,
    )


def get_vendor_invoice_status_service(
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> VendorInvoiceStatusService:
    return VendorInvoiceStatusService(
        db=db,
        storage_service=AzureBlobStorageService(settings=settings),
    )


def get_vendor_invoice_service(
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> VendorInvoiceStatusService:
    return VendorInvoiceStatusService(
        db=db,
        storage_service=AzureBlobStorageService(settings=settings),
    )


# Value written to ``sso_provider`` for users linked to the shared Clerk
# instance. The dual-verify seam only resolves Clerk subjects against rows
# carrying this provider.
CLERK_SSO_PROVIDER = "clerk"


def _token_algorithm(token: str) -> str | None:
    """Best-effort read of a JWT's ``alg`` header without verifying it.

    Our own access tokens are always HS256; Clerk session tokens are RS256.
    This lets us route a token to the right verifier without trial-decoding.
    """
    try:
        return jwt.get_unverified_header(token).get("alg")
    except Exception:  # noqa: BLE001 - malformed token => not a Clerk token
        return None


def _resolve_clerk_payload(claims: dict[str, Any], *, db: Session) -> dict[str, Any]:
    """Map a verified Clerk subject to one of our users and synthesize the
    same payload shape legacy HS256 tokens carry, so the route layer stays
    agnostic to which provider authenticated the request.

    Strict linking: the Clerk subject must already be linked to exactly one
    user row via ``sso_subject``. No just-in-time linking or provisioning
    happens here — that is a separate, explicit migration step.
    """
    sub = str(claims.get("sub") or "")
    if not sub:
        raise JWTError("Clerk token is missing a subject.")

    internal_user = (
        db.query(InternalUser)
        .filter(
            InternalUser.sso_provider == CLERK_SSO_PROVIDER,
            InternalUser.sso_subject == sub,
        )
        .first()
    )
    vendor_user = (
        db.query(VendorUser)
        .filter(
            VendorUser.sso_provider == CLERK_SSO_PROVIDER,
            VendorUser.sso_subject == sub,
        )
        .first()
    )

    if internal_user is not None and vendor_user is not None:
        # A Clerk identity must resolve to exactly one portal user.
        raise JWTError("Clerk subject is linked to multiple users.")

    if internal_user is not None:
        return {
            "sub": str(internal_user.internal_user_id),
            "user_id": str(internal_user.internal_user_id),
            "user_type": "internal",
            "portal_role": "axiom",
            "role": internal_user.role.value,
            "email": internal_user.email,
            "auth_provider": CLERK_SSO_PROVIDER,
        }

    if vendor_user is not None:
        return {
            "sub": str(vendor_user.user_id),
            "user_id": str(vendor_user.user_id),
            "user_type": "vendor",
            "portal_role": "vendor",
            "role": vendor_user.role.value,
            "email": vendor_user.email,
            "vendor_id": str(vendor_user.vendor_id),
            "auth_provider": CLERK_SSO_PROVIDER,
        }

    # Strict reject: a valid Clerk token with no linked portal user is denied.
    raise JWTError("No portal user is linked to this Clerk identity.")


def resolve_authenticated_token(
    token: str,
    *,
    auth_session_service: AuthSessionService,
    db: Session | None = None,
    settings: Settings | None = None,
) -> dict[str, Any]:
    settings = settings or get_settings()

    # Clerk path: only when enabled and the token is an RS256 JWT. Our own
    # tokens are always HS256, so this never intercepts a legacy session.
    if settings.clerk_enabled and _token_algorithm(token) == "RS256":
        if db is None:
            # Clerk subjects can only be resolved with DB access. Callers
            # without a session (e.g. the WS-ticket endpoint) do not support
            # Clerk tokens yet.
            raise JWTError("Clerk authentication is not supported here.")
        try:
            claims = verify_clerk_token(token, settings=settings)
        except ClerkAuthError as exc:
            raise JWTError(str(exc)) from exc
        return _resolve_clerk_payload(claims, db=db)

    # Legacy path (unchanged): HS256 verify + stateful auth_sessions check.
    payload = decode_access_token(token)
    auth_session_service.validate_token_payload(payload)
    return payload

