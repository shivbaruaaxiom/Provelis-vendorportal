from functools import lru_cache
from typing import Any
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session, joinedload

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


def resolve_authenticated_token(
    token: str,
    *,
    auth_session_service: AuthSessionService,
) -> dict[str, Any]:
    payload = decode_access_token(token)
    auth_session_service.validate_token_payload(payload)
    return payload

