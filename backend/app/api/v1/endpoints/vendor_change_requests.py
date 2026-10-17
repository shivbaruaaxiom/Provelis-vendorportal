from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.dependencies import (
    get_current_internal_user,
    get_current_vendor_user,
    get_vendor_change_request_service,
)
from app.db.session import get_db_session
from app.models.internal_user import InternalUser
from app.models.vendor_user import VendorUser
from app.schemas.vendor_change_requests import (
    VendorAccountResponse,
    VendorBillAddressChangeRequest,
    VendorChangeRequestItem,
    VendorChangeRequestListResponse,
    VendorChangeRequestReviewRequest,
)
from app.services.quickbooks_vendor_update import QuickbooksVendorUpdateError
from app.services.vendor_change_requests import (
    VendorChangeRequestService,
    VendorChangeRequestServiceError,
)

router = APIRouter()


def _raise_for_service_error(exc: VendorChangeRequestServiceError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


# ----- vendor-facing -----


@router.get("/vendor/account", response_model=VendorAccountResponse)
def get_vendor_account(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    service: VendorChangeRequestService = Depends(get_vendor_change_request_service),
) -> VendorAccountResponse:
    try:
        return service.get_account_overview(vendor_id=current_vendor_user.vendor_id)
    except VendorChangeRequestServiceError as exc:
        _raise_for_service_error(exc)


@router.post(
    "/vendor/account/change-requests/bill-address",
    response_model=VendorChangeRequestItem,
    status_code=201,
)
def create_bill_address_change_request(
    payload: VendorBillAddressChangeRequest,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    service: VendorChangeRequestService = Depends(get_vendor_change_request_service),
) -> VendorChangeRequestItem:
    try:
        change_request = service.create_bill_address_request(
            vendor_id=current_vendor_user.vendor_id,
            requested_by_user_id=current_vendor_user.user_id,
            proposed=payload.bill_address,
        )
    except VendorChangeRequestServiceError as exc:
        _raise_for_service_error(exc)
    return service.to_item(change_request)


@router.get(
    "/vendor/account/change-requests",
    response_model=VendorChangeRequestListResponse,
)
def list_vendor_change_requests(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    service: VendorChangeRequestService = Depends(get_vendor_change_request_service),
) -> VendorChangeRequestListResponse:
    requests = service.list_for_vendor(vendor_id=current_vendor_user.vendor_id)
    return VendorChangeRequestListResponse(
        requests=[service.to_item(request) for request in requests]
    )


# ----- axiom-facing -----


@router.get(
    "/axiom/vendor-change-requests",
    response_model=VendorChangeRequestListResponse,
)
def list_pending_vendor_change_requests(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    service: VendorChangeRequestService = Depends(get_vendor_change_request_service),
) -> VendorChangeRequestListResponse:
    requests = service.list_pending()
    return VendorChangeRequestListResponse(
        requests=[service.to_item(request) for request in requests]
    )


@router.post(
    "/axiom/vendor-change-requests/{change_request_id}/approve",
    response_model=VendorChangeRequestItem,
)
def approve_vendor_change_request(
    change_request_id: UUID,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    service: VendorChangeRequestService = Depends(get_vendor_change_request_service),
) -> VendorChangeRequestItem:
    try:
        change_request = service.approve(
            change_request_id=change_request_id,
            current_internal_user=current_internal_user,
        )
    except VendorChangeRequestServiceError as exc:
        _raise_for_service_error(exc)
    except QuickbooksVendorUpdateError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return service.to_item(change_request)


@router.post(
    "/axiom/vendor-change-requests/{change_request_id}/reject",
    response_model=VendorChangeRequestItem,
)
def reject_vendor_change_request(
    change_request_id: UUID,
    payload: VendorChangeRequestReviewRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    service: VendorChangeRequestService = Depends(get_vendor_change_request_service),
) -> VendorChangeRequestItem:
    try:
        change_request = service.reject(
            change_request_id=change_request_id,
            current_internal_user=current_internal_user,
            review_note=payload.review_note,
        )
    except VendorChangeRequestServiceError as exc:
        _raise_for_service_error(exc)
    return service.to_item(change_request)
