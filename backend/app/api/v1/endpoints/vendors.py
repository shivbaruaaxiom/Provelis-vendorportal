from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.api.dependencies import get_current_internal_user, get_vendor_management_service
from app.models.internal_user import InternalUser
from app.schemas.vendors import (
    VendorDetailResponse,
    VendorInviteGenerateResponse,
    VendorListItemResponse,
    VendorUserCreateRequest,
    VendorUserUpdateRequest,
    VendorUserSummaryResponse,
    VendorWorkerListResponse,
    VendorWorkerSummaryResponse,
)
from app.services.vendors import VendorManagementService, VendorManagementServiceError

router = APIRouter()


class VendorInviteRequest(BaseModel):
    setup_base_url: str


@router.get("/axiom/vendors", response_model=list[VendorListItemResponse])
def list_axiom_vendors(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    vendor_management_service: VendorManagementService = Depends(
        get_vendor_management_service
    ),
) -> list[VendorListItemResponse]:
    vendors = vendor_management_service.list_vendors()
    return [
        VendorListItemResponse.model_validate(vendor, from_attributes=True)
        for vendor in vendors
    ]


@router.get("/axiom/vendors/{vendor_id}", response_model=VendorDetailResponse)
def get_axiom_vendor_detail(
    vendor_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    vendor_management_service: VendorManagementService = Depends(
        get_vendor_management_service
    ),
) -> VendorDetailResponse:
    try:
        vendor = vendor_management_service.get_vendor_detail(vendor_id=vendor_id)
        return VendorDetailResponse.model_validate(vendor, from_attributes=True)
    except VendorManagementServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.get(
    "/axiom/vendors/{vendor_id}/workers",
    response_model=VendorWorkerListResponse,
)
def list_axiom_vendor_workers(
    vendor_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    vendor_management_service: VendorManagementService = Depends(
        get_vendor_management_service
    ),
) -> VendorWorkerListResponse:
    try:
        workers = vendor_management_service.list_vendor_workers(vendor_id=vendor_id)
        return VendorWorkerListResponse(
            workers=[
                VendorWorkerSummaryResponse.model_validate(worker, from_attributes=True)
                for worker in workers
            ]
        )
    except VendorManagementServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/axiom/vendors/{vendor_id}/users",
    response_model=VendorUserSummaryResponse,
    status_code=201,
)
def create_axiom_vendor_user(
    vendor_id: UUID,
    payload: VendorUserCreateRequest,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    vendor_management_service: VendorManagementService = Depends(
        get_vendor_management_service
    ),
) -> VendorUserSummaryResponse:
    try:
        user = vendor_management_service.create_vendor_user(
            vendor_id=vendor_id,
            email=payload.email,
            full_name=payload.full_name,
            role=payload.role,
        )
        return VendorUserSummaryResponse.model_validate(user, from_attributes=True)
    except VendorManagementServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.patch(
    "/axiom/vendors/{vendor_id}/users/{user_id}",
    response_model=VendorUserSummaryResponse,
)
def update_axiom_vendor_user(
    vendor_id: UUID,
    user_id: UUID,
    payload: VendorUserUpdateRequest,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    vendor_management_service: VendorManagementService = Depends(
        get_vendor_management_service
    ),
) -> VendorUserSummaryResponse:
    try:
        user = vendor_management_service.update_vendor_user(
            vendor_id=vendor_id,
            user_id=user_id,
            email=payload.email,
            full_name=payload.full_name,
            role=payload.role,
        )
        return VendorUserSummaryResponse.model_validate(user, from_attributes=True)
    except VendorManagementServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.delete("/axiom/vendors/{vendor_id}/users/{user_id}", status_code=204)
def deactivate_axiom_vendor_user(
    vendor_id: UUID,
    user_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    vendor_management_service: VendorManagementService = Depends(
        get_vendor_management_service
    ),
) -> None:
    try:
        vendor_management_service.deactivate_vendor_user(
            vendor_id=vendor_id,
            user_id=user_id,
        )
    except VendorManagementServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/axiom/vendors/{vendor_id}/users/{user_id}/invite",
    response_model=VendorInviteGenerateResponse,
)
def generate_axiom_vendor_user_invite(
    vendor_id: UUID,
    user_id: UUID,
    payload: VendorInviteRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    vendor_management_service: VendorManagementService = Depends(
        get_vendor_management_service
    ),
) -> VendorInviteGenerateResponse:
    try:
        invite, setup_link, email_preview = vendor_management_service.generate_vendor_user_invite(
            vendor_id=vendor_id,
            user_id=user_id,
            invited_by_user_id=current_internal_user.internal_user_id,
            setup_base_url=payload.setup_base_url,
        )
        return VendorInviteGenerateResponse(
            invite=invite,
            setup_link=setup_link,
            email_preview=email_preview,
        )
    except VendorManagementServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
