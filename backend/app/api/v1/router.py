from fastapi import APIRouter

from app.api.v1.endpoints.aca_compliance import router as aca_compliance_router
from app.api.v1.endpoints.dashboard import router as dashboard_router
from app.api.v1.endpoints.health import router as health_router
from app.api.v1.endpoints.internal_auth import router as internal_auth_router
from app.api.v1.endpoints.jobdiva import router as jobdiva_router
from app.api.v1.endpoints.quickbooks import router as quickbooks_router
from app.api.v1.endpoints.sourcing import router as sourcing_router
from app.api.v1.endpoints.surveys import router as surveys_router
from app.api.v1.endpoints.tickets import router as tickets_router
from app.api.v1.endpoints.vendors import router as vendors_router
from app.api.v1.endpoints.vendor_compliance_documents import (
    router as vendor_compliance_documents_router,
)
from app.api.v1.endpoints.vendor_change_requests import (
    router as vendor_change_requests_router,
)
from app.api.v1.endpoints.vendor_invoices import router as vendor_invoices_router
from app.api.v1.endpoints.vendor_onboarding import router as vendor_onboarding_router
from app.api.v1.endpoints.vendor_scorecards import router as vendor_scorecards_router
from app.api.v1.endpoints.ws import router as ws_router

router = APIRouter()
router.include_router(health_router, prefix="/health", tags=["health"])
router.include_router(
    internal_auth_router,
    prefix="/auth",
    tags=["auth"],
)
router.include_router(
    quickbooks_router,
    prefix="/integrations/qb",
    tags=["quickbooks"],
)
# ws_router must be included before tickets_router so that the fixed path
# /vendor/tickets/unread-count takes precedence over /vendor/tickets/{ticket_id}.
router.include_router(ws_router, tags=["websocket"])
router.include_router(
    tickets_router,
    tags=["tickets"],
)
router.include_router(
    vendors_router,
    tags=["vendors"],
)
router.include_router(
    vendor_compliance_documents_router,
    tags=["vendor-compliance-documents"],
)
router.include_router(
    vendor_invoices_router,
    tags=["vendor-invoices"],
)
router.include_router(
    vendor_onboarding_router,
    tags=["vendor-onboarding"],
)
router.include_router(
    vendor_change_requests_router,
    tags=["vendor-change-requests"],
)
router.include_router(
    vendor_scorecards_router,
    tags=["vendor-scorecards"],
)
router.include_router(
    dashboard_router,
    tags=["dashboard"],
)
router.include_router(
    jobdiva_router,
    tags=["jobdiva-sourcing"],
)
router.include_router(
    sourcing_router,
    tags=["candidate-sourcing"],
)
router.include_router(
    surveys_router,
    tags=["vendor-survey"],
)
router.include_router(
    aca_compliance_router,
    tags=["aca-compliance"],
)
