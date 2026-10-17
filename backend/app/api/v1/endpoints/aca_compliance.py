from __future__ import annotations

import base64
import binascii
import logging
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.api.dependencies import (
    get_vendor_compliance_document_service,
    require_system_key,
)
from app.core.config import Settings, get_settings
from app.services.email_delivery import (
    EmailAttachment,
    EmailDeliveryError,
    OutboundEmailMessage,
    build_email_delivery_client,
)
from app.services.vendor_compliance_documents import (
    ComplianceDocumentFileCreate,
    VendorComplianceDocumentService,
    VendorComplianceDocumentServiceError,
)

router = APIRouter()
logger = logging.getLogger(__name__)

# Upper bound on a single ACA-supplied file/attachment (decoded). Bounds memory
# use before we materialize the bytes; the global request-body middleware caps
# the whole request, this caps the individual payload.
_MAX_ACA_FILE_BYTES = 15 * 1024 * 1024


def _decode_bounded_base64(data_base64: str, *, what: str) -> bytes:
    """Decode base64, rejecting payloads whose decoded size exceeds the cap.

    The length check runs *before* decoding (decoded size ≈ 3/4 of the encoded
    length) so we never allocate the oversized buffer."""
    estimated_bytes = (len(data_base64) * 3) // 4
    if estimated_bytes > _MAX_ACA_FILE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"{what} exceeds the maximum allowed size.",
        )
    try:
        return base64.b64decode(data_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid base64 {what.lower()} data.",
        ) from exc


class SignedAgreementFile(BaseModel):
    name: str
    content_type: str
    data_base64: str


class FromSignedAgreementRequest(BaseModel):
    vendor_id: UUID
    agreement_type: str = "SSA"
    agreement_number: str | None = None
    signed_at: datetime | None = None
    document_sha256: str | None = None
    source_submission_id: int | None = None
    file: SignedAgreementFile


class FromSignedAgreementResponse(BaseModel):
    document_id: UUID
    version_id: UUID | None
    status: str


@router.post(
    "/internal/compliance-documents/from-signed-agreement",
    response_model=FromSignedAgreementResponse,
    dependencies=[Depends(require_system_key)],
    tags=["aca-compliance"],
)
def ingest_signed_agreement(
    payload: FromSignedAgreementRequest,
    service: VendorComplianceDocumentService = Depends(get_vendor_compliance_document_service),
) -> FromSignedAgreementResponse:
    """Record an ACA-signed agreement as an APPROVED compliance-document version
    for the vendor, so it feeds the existing invoice-eligibility gate. System-key
    authenticated; idempotent on the file checksum (safe to retry)."""
    file_data = _decode_bounded_base64(payload.file.data_base64, what="File")
    if not file_data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty file.")

    file = ComplianceDocumentFileCreate(
        file_name=payload.file.name,
        content_type=payload.file.content_type,
        file_size=len(file_data),
        file_data=file_data,
    )
    try:
        document = service.ingest_signed_agreement_as_approved(
            vendor_id=payload.vendor_id,
            document_type=payload.agreement_type,
            file=file,
            agreement_number=payload.agreement_number,
            signed_at=payload.signed_at,
            source_submission_id=payload.source_submission_id,
        )
    except VendorComplianceDocumentServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    doc_status = document.status
    return FromSignedAgreementResponse(
        document_id=document.document_id,
        version_id=document.active_version_id,
        status=doc_status.value if hasattr(doc_status, "value") else str(doc_status),
    )


# ── ACA email via the portal's Microsoft Graph sender ────────────────────────
class AcaEmailAttachment(BaseModel):
    name: str
    content_type: str = "application/octet-stream"
    data_base64: str


class AcaEmailRequest(BaseModel):
    to_email: str
    to_name: str = ""
    subject: str
    html: str
    text: str | None = None
    attachment: AcaEmailAttachment | None = None


@router.post(
    "/internal/aca/send-email",
    dependencies=[Depends(require_system_key)],
    tags=["aca-compliance"],
)
def aca_send_email(
    payload: AcaEmailRequest,
    settings: Settings = Depends(get_settings),
) -> dict:
    """Send an ACA email (invite link, signing link, executed copy, amendment
    notice) through the portal's existing Microsoft Graph sender, so the whole
    portal uses one email system. System-key authenticated."""
    attachments = None
    if payload.attachment is not None:
        _decode_bounded_base64(payload.attachment.data_base64, what="Attachment")
        attachments = [
            EmailAttachment(
                file_name=payload.attachment.name,
                content_type=payload.attachment.content_type,
                content_base64=payload.attachment.data_base64,
            )
        ]

    client = build_email_delivery_client(settings=settings)
    try:
        client.send_email(
            OutboundEmailMessage(
                recipient_email=payload.to_email,
                recipient_name=payload.to_name or payload.to_email,
                subject=payload.subject,
                html_body=payload.html,
                text_body=payload.text or "",
                from_address=settings.password_reset_email_from_address,
                from_name=settings.password_reset_email_from_name,
                attachments=attachments,
            )
        )
    except EmailDeliveryError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return {"ok": True}
