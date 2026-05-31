from __future__ import annotations

import logging
from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.dependencies import (
    get_current_internal_user,
    get_current_vendor_user,
    get_vendor_compliance_document_service,
)
from app.db.session import get_db_session
from app.models.internal_user import InternalUser
from app.models.vendor_compliance_document import (
    VendorComplianceDocument,
    VendorComplianceDocumentVersion,
)
from app.models.vendor_user import VendorUser
from app.schemas.vendor_compliance_documents import (
    ComplianceDocumentApproveRequest,
    ComplianceDocumentListResponse,
    ComplianceDocumentRejectRequest,
    ComplianceDocumentResponse,
    ComplianceDocumentReviewResponse,
    ComplianceDocumentVersionSummary,
    ComplianceEligibilityBlocker,
    ComplianceEligibilityResponse,
)
from app.services.vendor_compliance_documents import (
    ComplianceDocumentFileCreate,
    ComplianceEligibilityResult,
    VendorComplianceDocumentService,
    VendorComplianceDocumentServiceError,
)
from app.services.ws_manager import ws_manager

router = APIRouter()
logger = logging.getLogger(__name__)

COMPLIANCE_DOCUMENT_PENDING_REVIEW_NOTIFICATION_TYPE = "COMPLIANCE_DOCUMENT_PENDING_REVIEW"
COMPLIANCE_DOCUMENT_REPLACEMENT_PENDING_REVIEW_NOTIFICATION_TYPE = (
    "COMPLIANCE_DOCUMENT_REPLACEMENT_PENDING_REVIEW"
)
COMPLIANCE_DOCUMENT_APPROVED_NOTIFICATION_TYPE = "COMPLIANCE_DOCUMENT_APPROVED"
COMPLIANCE_DOCUMENT_REJECTED_NOTIFICATION_TYPE = "COMPLIANCE_DOCUMENT_REJECTED"


def _raise_http_for_compliance_error(exc: VendorComplianceDocumentServiceError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


async def _safe_ws_broadcast(*, channel: str, payload: dict, context: str) -> None:
    try:
        await ws_manager.broadcast(channel, payload)
    except Exception:
        logger.exception("Non-blocking websocket broadcast failed: %s", context)


def _status_value(status: object) -> str:
    return str(status.value if hasattr(status, "value") else status)


def _notify_internal_compliance_review(
    *,
    db: Session,
    document: VendorComplianceDocument,
    notification_type: str,
) -> None:
    try:
        db.execute(
            text(
                """
                INSERT INTO notifications
                    (notification_type, entity_type, entity_id, user_type, user_id, is_read)
                SELECT
                    :notification_type, 'compliance_document', :entity_id, 'AXIOM',
                    internal_user_id, false
                FROM internal_users
                WHERE is_active = true
                """
            ),
            {
                "notification_type": notification_type,
                "entity_id": str(document.document_id),
            },
        )
        db.commit()
    except Exception:
        logger.exception(
            "Failed to insert compliance review notification for document %s. "
            "Check that the notification_type enum includes '%s'.",
            document.document_id,
            notification_type,
        )
        db.rollback()


def _notify_vendor_compliance_review_result(
    *,
    db: Session,
    document: VendorComplianceDocument,
    notification_type: str,
) -> None:
    try:
        db.execute(
            text(
                """
                INSERT INTO notifications
                    (notification_type, entity_type, entity_id, user_type, user_id, is_read)
                SELECT
                    :notification_type, 'compliance_document', :entity_id, 'VENDOR',
                    user_id, false
                FROM vendor_users
                WHERE vendor_id = :vendor_id
                  AND is_active = true
                """
            ),
            {
                "notification_type": notification_type,
                "entity_id": str(document.document_id),
                "vendor_id": str(document.vendor_id),
            },
        )
        db.commit()
    except Exception:
        logger.exception(
            "Failed to insert vendor compliance notification for document %s. "
            "Check that the notification_type enum includes '%s'.",
            document.document_id,
            notification_type,
        )
        db.rollback()


def _version_summary(
    version: VendorComplianceDocumentVersion | None,
) -> ComplianceDocumentVersionSummary | None:
    if version is None:
        return None
    submitted_by_name = (
        version.submitted_by_user.full_name
        if getattr(version, "submitted_by_user", None) is not None
        else None
    )
    reviewed_by_name = (
        version.reviewed_by_internal_user.full_name
        if getattr(version, "reviewed_by_internal_user", None) is not None
        else None
    )
    return ComplianceDocumentVersionSummary(
        version_id=version.version_id,
        version_no=version.version_no,
        status=str(version.status.value if hasattr(version.status, "value") else version.status),
        file_name=version.file_name,
        content_type=version.content_type,
        file_size_bytes=version.file_size_bytes,
        submitted_by_user_id=version.submitted_by_user_id,
        submitted_by_name=submitted_by_name,
        submitted_at=version.submitted_at,
        reviewed_by_internal_user_id=version.reviewed_by_internal_user_id,
        reviewed_by_name=reviewed_by_name,
        reviewed_at=version.reviewed_at,
        review_note=version.review_note,
        rejection_reason=version.rejection_reason,
        expires_at=version.expires_at,
    )


def _document_response(document: VendorComplianceDocument) -> ComplianceDocumentResponse:
    active_version = _version_summary(document.active_version)
    pending_version = _version_summary(document.pending_version)
    active_or_pending_ids = {
        version_id
        for version_id in (document.active_version_id, document.pending_version_id)
        if version_id is not None
    }
    versions = [
        summary
        for summary in (_version_summary(version) for version in document.versions)
        if summary is not None and summary.version_id not in active_or_pending_ids
    ]
    return ComplianceDocumentResponse(
        document_id=document.document_id,
        vendor_id=document.vendor_id,
        document_type=document.document_type,
        label=document.label,
        description=document.description,
        is_custom=document.is_custom,
        is_required=document.is_required,
        status=str(document.status.value if hasattr(document.status, "value") else document.status),
        active_version_id=document.active_version_id,
        pending_version_id=document.pending_version_id,
        expires_at=document.expires_at,
        created_by_user_id=document.created_by_user_id,
        updated_by_internal_user_id=document.updated_by_internal_user_id,
        created_at=document.created_at,
        updated_at=document.updated_at,
        active_version=active_version,
        pending_version=pending_version,
        versions=versions,
    )


def _eligibility_response(result: ComplianceEligibilityResult) -> ComplianceEligibilityResponse:
    return ComplianceEligibilityResponse(
        vendor_id=result.vendor_id,
        can_submit_invoice=result.can_submit_invoice,
        approved_required_count=result.approved_required_count,
        required_count=result.required_count,
        pending_review_count=result.pending_review_count,
        blockers=[
            ComplianceEligibilityBlocker(
                document_id=blocker.document_id,
                document_type=blocker.document_type,
                label=blocker.label,
                status=blocker.status,
                reason=blocker.reason,
            )
            for blocker in result.blockers
        ],
    )


@router.get(
    "/vendor/compliance-documents",
    response_model=ComplianceDocumentListResponse,
)
def list_vendor_compliance_documents(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
) -> ComplianceDocumentListResponse:
    documents = compliance_service.list_vendor_documents(
        vendor_id=current_vendor_user.vendor_id
    )
    return ComplianceDocumentListResponse(
        vendor_id=current_vendor_user.vendor_id,
        documents=[_document_response(document) for document in documents],
    )


@router.get(
    "/vendor/compliance-documents/eligibility",
    response_model=ComplianceEligibilityResponse,
)
def get_vendor_compliance_eligibility(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
) -> ComplianceEligibilityResponse:
    result = compliance_service.compute_invoice_eligibility(
        vendor_id=current_vendor_user.vendor_id
    )
    return _eligibility_response(result)


@router.post(
    "/vendor/compliance-documents",
    response_model=ComplianceDocumentReviewResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_vendor_compliance_document(
    document_type: str = Form(...),
    label: str | None = Form(default=None),
    description: str | None = Form(default=None),
    expires_at: date | None = Form(default=None),
    file: UploadFile = File(...),
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
    db: Session = Depends(get_db_session),
) -> ComplianceDocumentReviewResponse:
    file_bytes = await file.read()
    try:
        document = compliance_service.upload_vendor_document(
            current_vendor_user=current_vendor_user,
            document_type=document_type,
            label=label,
            description=description,
            expires_at=expires_at,
            file=ComplianceDocumentFileCreate(
                file_name=file.filename or "compliance-document",
                content_type=file.content_type or "application/octet-stream",
                file_size=len(file_bytes),
                file_data=file_bytes,
            ),
        )
        eligibility = compliance_service.compute_invoice_eligibility(
            vendor_id=current_vendor_user.vendor_id
        )
        notification_type = (
            COMPLIANCE_DOCUMENT_REPLACEMENT_PENDING_REVIEW_NOTIFICATION_TYPE
            if _status_value(document.status) == "PENDING_REPLACEMENT_REVIEW"
            else COMPLIANCE_DOCUMENT_PENDING_REVIEW_NOTIFICATION_TYPE
        )
        await _safe_ws_broadcast(
            channel="internal",
            payload={
                "type": notification_type,
                "entity_type": "compliance_document",
                "entity_id": str(document.document_id),
                "document_id": str(document.document_id),
                "vendor_id": str(document.vendor_id),
            },
            context=f"compliance review notification for document {document.document_id}",
        )
        _notify_internal_compliance_review(
            db=db,
            document=document,
            notification_type=notification_type,
        )
        return ComplianceDocumentReviewResponse(
            document=_document_response(document),
            eligibility=_eligibility_response(eligibility),
        )
    except VendorComplianceDocumentServiceError as exc:
        _raise_http_for_compliance_error(exc)


@router.get(
    "/vendor/compliance-documents/{document_id}/versions/{version_id}/file",
)
def download_vendor_compliance_document_version(
    document_id: UUID,
    version_id: UUID,
    download: int = 0,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
) -> Response:
    try:
        version = compliance_service.get_version_for_vendor(
            vendor_id=current_vendor_user.vendor_id,
            document_id=document_id,
            version_id=version_id,
        )
        file_bytes = compliance_service.read_version_bytes(version=version)
        disposition = (
            f'attachment; filename="{version.file_name}"'
            if download
            else f'inline; filename="{version.file_name}"'
        )
        return Response(
            content=file_bytes,
            media_type=version.content_type or "application/octet-stream",
            headers={"Content-Disposition": disposition},
        )
    except VendorComplianceDocumentServiceError as exc:
        _raise_http_for_compliance_error(exc)


@router.get(
    "/axiom/vendors/{vendor_id}/compliance-documents",
    response_model=ComplianceDocumentListResponse,
)
def list_axiom_vendor_compliance_documents(
    vendor_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
) -> ComplianceDocumentListResponse:
    documents = compliance_service.list_vendor_documents(vendor_id=vendor_id)
    return ComplianceDocumentListResponse(
        vendor_id=vendor_id,
        documents=[_document_response(document) for document in documents],
    )


@router.get(
    "/axiom/vendors/{vendor_id}/compliance-documents/eligibility",
    response_model=ComplianceEligibilityResponse,
)
def get_axiom_vendor_compliance_eligibility(
    vendor_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
) -> ComplianceEligibilityResponse:
    result = compliance_service.compute_invoice_eligibility(vendor_id=vendor_id)
    return _eligibility_response(result)


@router.post(
    "/axiom/compliance-documents/{document_id}/approve",
    response_model=ComplianceDocumentReviewResponse,
)
async def approve_compliance_document(
    document_id: UUID,
    payload: ComplianceDocumentApproveRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
    db: Session = Depends(get_db_session),
) -> ComplianceDocumentReviewResponse:
    try:
        document = compliance_service.approve_pending_version(
            document_id=document_id,
            current_internal_user=current_internal_user,
            review_note=payload.review_note,
            expires_at=payload.expires_at,
        )
        eligibility = compliance_service.compute_invoice_eligibility(
            vendor_id=document.vendor_id
        )
        await _safe_ws_broadcast(
            channel=f"vendor:{document.vendor_id}",
            payload={
                "type": COMPLIANCE_DOCUMENT_APPROVED_NOTIFICATION_TYPE,
                "entity_type": "compliance_document",
                "entity_id": str(document.document_id),
                "document_id": str(document.document_id),
                "vendor_id": str(document.vendor_id),
            },
            context=f"vendor compliance approval notification for document {document.document_id}",
        )
        _notify_vendor_compliance_review_result(
            db=db,
            document=document,
            notification_type=COMPLIANCE_DOCUMENT_APPROVED_NOTIFICATION_TYPE,
        )
        return ComplianceDocumentReviewResponse(
            document=_document_response(document),
            eligibility=_eligibility_response(eligibility),
        )
    except VendorComplianceDocumentServiceError as exc:
        _raise_http_for_compliance_error(exc)


@router.post(
    "/axiom/compliance-documents/{document_id}/reject",
    response_model=ComplianceDocumentReviewResponse,
)
async def reject_compliance_document(
    document_id: UUID,
    payload: ComplianceDocumentRejectRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
    db: Session = Depends(get_db_session),
) -> ComplianceDocumentReviewResponse:
    try:
        document = compliance_service.reject_pending_version(
            document_id=document_id,
            current_internal_user=current_internal_user,
            rejection_reason=payload.rejection_reason,
        )
        eligibility = compliance_service.compute_invoice_eligibility(
            vendor_id=document.vendor_id
        )
        await _safe_ws_broadcast(
            channel=f"vendor:{document.vendor_id}",
            payload={
                "type": COMPLIANCE_DOCUMENT_REJECTED_NOTIFICATION_TYPE,
                "entity_type": "compliance_document",
                "entity_id": str(document.document_id),
                "document_id": str(document.document_id),
                "vendor_id": str(document.vendor_id),
            },
            context=f"vendor compliance rejection notification for document {document.document_id}",
        )
        _notify_vendor_compliance_review_result(
            db=db,
            document=document,
            notification_type=COMPLIANCE_DOCUMENT_REJECTED_NOTIFICATION_TYPE,
        )
        return ComplianceDocumentReviewResponse(
            document=_document_response(document),
            eligibility=_eligibility_response(eligibility),
        )
    except VendorComplianceDocumentServiceError as exc:
        _raise_http_for_compliance_error(exc)


@router.get(
    "/axiom/compliance-documents/{document_id}/versions/{version_id}/file",
)
def download_axiom_compliance_document_version(
    document_id: UUID,
    version_id: UUID,
    download: int = 0,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
) -> Response:
    try:
        version = compliance_service.get_version_for_axiom(
            document_id=document_id,
            version_id=version_id,
        )
        file_bytes = compliance_service.read_version_bytes(version=version)
        disposition = (
            f'attachment; filename="{version.file_name}"'
            if download
            else f'inline; filename="{version.file_name}"'
        )
        return Response(
            content=file_bytes,
            media_type=version.content_type or "application/octet-stream",
            headers={"Content-Disposition": disposition},
        )
    except VendorComplianceDocumentServiceError as exc:
        _raise_http_for_compliance_error(exc)
