import logging
from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import Response
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.dependencies import (
    get_current_internal_user,
    get_current_vendor_user,
    get_quickbooks_bill_workflow_service,
    get_vendor_compliance_document_service,
    get_vendor_invoice_service,
    get_vendor_invoice_status_service,
)
from app.db.session import get_db_session
from app.models.enums import AttachmentType, VendorInvoiceStatus
from app.models.internal_user import InternalUser
from app.models.ticket import Ticket
from app.models.vendor_user import VendorUser
from app.schemas.vendor_invoices import VendorInvoiceCreateLineRequest
from app.schemas.vendor_invoices import VendorInvoiceCreateResponse
from app.schemas.vendor_invoices import VendorInvoiceCorrectionLineRequest
from app.schemas.vendor_invoices import VendorInvoiceCorrectionResponse
from app.schemas.vendor_invoices import VendorBillingPeriodListResponse
from app.schemas.vendor_invoices import VendorBillingPeriodWeekListResponse
from app.schemas.vendor_invoices import VendorNotificationListResponse
from app.schemas.vendor_invoices import VendorOpenWeekListResponse
from app.schemas.vendor_invoices import VendorInvoiceDetailResponse
from app.schemas.vendor_invoices import VendorInvoiceStatusListResponse
from app.schemas.vendor_invoices import VendorInvoiceBillCreateResponse
from app.schemas.vendor_invoices import AxiomPendingInvoiceListResponse
from app.schemas.vendor_invoices import AxiomInvoiceDetailResponse
from app.schemas.vendor_invoices import AxiomInvoiceApproveResponse
from app.schemas.vendor_invoices import AxiomBillListResponse
from app.schemas.vendor_invoices import AxiomBillDetailResponse
from app.schemas.vendor_invoices import AxiomInvoiceLineApproveRequest
from app.schemas.vendor_invoices import AxiomInvoiceLineApproveResponse
from app.schemas.vendor_invoices import AxiomInvoiceTicketCreateRequest
from app.schemas.vendor_invoices import AxiomInvoiceTicketCreateResponse
from app.schemas.vendor_invoices import VendorInvoiceProcessResponse
from app.schemas.vendor_invoices import VendorInvoiceValidationResponse
from app.schemas.vendor_invoices import VendorWorkerListResponse
from app.schemas.vendor_invoices import WorkerInvoicedPeriodsResponse
from app.schemas.vendor_invoices import VendorInvoiceFileListResponse
from app.services.vendor_invoices import VendorInvoiceFileCreate
from app.services.vendor_invoices import INVOICE_PENDING_REVIEW_NOTIFICATION_TYPE
from app.services.vendor_invoices import VendorInvoiceServiceError
from app.services.vendor_invoices import VendorInvoiceStatusService
from app.services.vendor_compliance_documents import VendorComplianceDocumentService
from app.services.ws_manager import ws_manager
from app.services.quickbooks_bill_workflow import (
    QuickbooksBillWorkflowError,
    QuickbooksBillWorkflowService,
)
from app.services.quickbooks_client import QuickbooksClientError

router = APIRouter()
logger = logging.getLogger(__name__)

INVOICE_REVIEW_NOTIFICATION_STATUSES = {
    VendorInvoiceStatus.VALIDATED.value,
    VendorInvoiceStatus.EXCEPTION.value,
}
INVOICE_APPROVED_NOTIFICATION_TYPE = "INVOICE_APPROVED"


async def _safe_ws_broadcast(*, channel: str, payload: dict, context: str) -> None:
    try:
        await ws_manager.broadcast(channel, payload)
    except Exception:
        logger.exception("Non-blocking websocket broadcast failed: %s", context)


def _safe_close_invoice_issue_ticket(
    *,
    invoice_service: VendorInvoiceStatusService,
    invoice_id: UUID,
    resolution_message: str,
    context: str,
) -> None:
    try:
        invoice_service.close_invoice_issue_ticket(
            invoice_id=invoice_id,
            resolution_message=resolution_message,
        )
    except Exception:
        logger.exception("Non-blocking invoice ticket close failed: %s", context)


async def _notify_internal_invoice_review(*, db: Session, invoice_id: UUID) -> None:
    await _safe_ws_broadcast(
        channel="internal",
        payload={
            "type": INVOICE_PENDING_REVIEW_NOTIFICATION_TYPE,
            "invoice_id": str(invoice_id),
        },
        context=f"invoice review notification for invoice {invoice_id}",
    )
    try:
        db.execute(
            text(
                """
                INSERT INTO notifications
                    (notification_type, entity_type, entity_id, user_type, user_id, is_read)
                SELECT
                    :notification_type, 'invoice', :entity_id, 'AXIOM', internal_user_id, false
                FROM internal_users
                WHERE is_active = true
                """
            ),
            {
                "notification_type": INVOICE_PENDING_REVIEW_NOTIFICATION_TYPE,
                "entity_id": str(invoice_id),
            },
        )
        db.commit()
    except Exception:
        logger.exception(
            "Failed to insert invoice review notification for invoice %s — "
            "check that the notification_type enum includes 'INVOICE_PENDING_REVIEW'.",
            invoice_id,
        )
        db.rollback()


async def _notify_vendor_invoice_approved(*, db: Session, invoice_id: UUID) -> None:
    row = db.execute(
        text(
            """
            SELECT vendor_id
            FROM vendor_invoices
            WHERE invoice_id = :invoice_id
            """
        ),
        {"invoice_id": str(invoice_id)},
    ).mappings().first()
    if row is None:
        logger.warning(
            "Could not notify vendor for approved invoice %s because invoice was not found.",
            invoice_id,
        )
        return

    vendor_id = row["vendor_id"]
    await _safe_ws_broadcast(
        channel=f"vendor:{vendor_id}",
        payload={
            "type": INVOICE_APPROVED_NOTIFICATION_TYPE,
            "entity_type": "invoice",
            "entity_id": str(invoice_id),
            "invoice_id": str(invoice_id),
            "vendor_id": str(vendor_id),
        },
        context=f"vendor invoice approval notification for invoice {invoice_id}",
    )
    try:
        db.execute(
            text(
                """
                INSERT INTO notifications
                    (notification_type, entity_type, entity_id, user_type, user_id, is_read)
                SELECT
                    :notification_type, 'invoice', :entity_id, 'VENDOR', user_id, false
                FROM vendor_users
                WHERE vendor_id = :vendor_id
                  AND is_active = true
                """
            ),
            {
                "notification_type": INVOICE_APPROVED_NOTIFICATION_TYPE,
                "entity_id": str(invoice_id),
                "vendor_id": str(vendor_id),
            },
        )
        db.commit()
    except Exception:
        logger.exception(
            "Failed to insert vendor invoice approval notification for invoice %s. "
            "Check that the notification_type enum includes 'INVOICE_APPROVED'.",
            invoice_id,
        )
        db.rollback()


def _process_invoice_after_submission(
    *,
    invoice_id: UUID,
    invoice_service: VendorInvoiceStatusService,
) -> tuple[str, str | None, str | None]:
    processing_message: str | None = None
    qb_bill_id: str | None = None
    final_status = VendorInvoiceStatus.SUBMITTED.value

    try:
        validation = invoice_service.validate_vendor_invoice(invoice_id=invoice_id)
        if validation.status == VendorInvoiceStatus.VALIDATED.value:
            final_status = validation.status
            processing_message = (
                "Invoice submitted successfully. Background validation passed and "
                "the invoice is now pending Axiom approval."
            )
        else:
            final_status = validation.status
            processing_message = (
                f"Validation found {validation.exception_line_count} exception(s). "
                "The Axiom team will review the invoice and raise a portal ticket if "
                "correction is required."
            )
    except Exception:
        logger.exception(
            "Auto-processing failed for invoice %s - invoice was created but "
            "validation will need manual review.",
            invoice_id,
        )
        processing_message = (
            "Invoice submitted successfully. Automated validation could not "
            "complete - the Axiom team will review it shortly."
        )

    return final_status, processing_message, qb_bill_id


@router.post(
    "/vendor/invoices",
    response_model=VendorInvoiceCreateResponse,
    summary="Create a vendor invoice for the authenticated vendor",
)
async def create_vendor_invoice(
    invoice_number: Annotated[str, Form(...)],
    invoice_date: Annotated[date, Form(...)],
    invoice_month: Annotated[date, Form(...)],
    lines_json: Annotated[str, Form(...)],
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
    compliance_service: VendorComplianceDocumentService = Depends(
        get_vendor_compliance_document_service
    ),
    db: Session = Depends(get_db_session),
    documents: list[UploadFile] = File(default=[]),
    document_types: list[str] = Form(default=[]),
) -> VendorInvoiceCreateResponse:
    eligibility = compliance_service.compute_invoice_eligibility(
        vendor_id=current_vendor_user.vendor_id
    )
    if not eligibility.can_submit_invoice:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "message": (
                    "Invoice submission is blocked until all required compliance "
                    "documents are approved."
                ),
                "blockers": [
                    {
                        "document_id": str(blocker.document_id),
                        "document_type": blocker.document_type,
                        "label": blocker.label,
                        "status": blocker.status,
                        "reason": blocker.reason,
                    }
                    for blocker in eligibility.blockers
                ],
            },
        )

    try:
        lines = TypeAdapter(list[VendorInvoiceCreateLineRequest]).validate_json(lines_json)
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid invoice lines payload.",
        ) from exc

    if len(documents) != len(document_types):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Each uploaded document must include a document type.",
        )

    invoice_files: list[VendorInvoiceFileCreate] = []
    for upload, document_type in zip(documents, document_types, strict=False):
        try:
            attachment_type = _map_attachment_type(document_type)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc
        file_bytes = await upload.read()
        invoice_files.append(
            VendorInvoiceFileCreate(
                file_name=upload.filename or "upload.bin",
                content_type=upload.content_type or "application/octet-stream",
                file_size=len(file_bytes),
                file_data=file_bytes,
                attachment_type=attachment_type,
            )
        )

    try:
        create_result = invoice_service.create_vendor_invoice(
            current_vendor_user=current_vendor_user,
            invoice_number=invoice_number,
            invoice_date=invoice_date,
            invoice_month=invoice_month,
            lines=lines,
            files=invoice_files,
        )
    except VendorInvoiceServiceError as exc:
        detail = {"message": exc.detail, **exc.context} if exc.context else exc.detail
        raise HTTPException(status_code=exc.status_code, detail=detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Vendor invoice creation failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create vendor invoice.",
        ) from exc

    create_result = VendorInvoiceCreateResponse.model_validate(create_result)
    final_status, processing_message, qb_bill_id = _process_invoice_after_submission(
        invoice_id=create_result.invoice_id,
        invoice_service=invoice_service,
    )

    if final_status in INVOICE_REVIEW_NOTIFICATION_STATUSES:
        await _notify_internal_invoice_review(db=db, invoice_id=create_result.invoice_id)

    return VendorInvoiceCreateResponse(
        invoice_id=create_result.invoice_id,
        vendor_invoice_number=create_result.vendor_invoice_number,
        status=final_status,
        total_amount=create_result.total_amount,
        processing_message=processing_message,
        qb_bill_id=qb_bill_id,
    )


@router.get(
    "/vendor/invoices/status",
    response_model=VendorInvoiceStatusListResponse,
    summary="List invoice statuses for the authenticated vendor",
)
def list_vendor_invoice_statuses(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> VendorInvoiceStatusListResponse:
    try:
        return invoice_status_service.list_vendor_invoice_statuses(
            vendor_id=current_vendor_user.vendor_id
        )
    except ProgrammingError as exc:
        logger.exception("Vendor invoice-status query failed due to schema/programming error.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "Vendor invoice-status schema is not initialized. "
                "Apply backend/db/scripts/create_quickbooks_bill_tables.sql to the "
                "database configured by POSTGRES_URI, then retry."
            ),
        ) from exc
    except SQLAlchemyError as exc:
        logger.exception("Vendor invoice-status query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load vendor invoice statuses.",
        ) from exc


@router.get(
    "/vendor/invoices/{invoice_id}",
    response_model=VendorInvoiceDetailResponse,
    summary="Get vendor invoice detail for the authenticated vendor",
)
def get_vendor_invoice_detail(
    invoice_id: UUID,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> VendorInvoiceDetailResponse:
    try:
        return invoice_service.get_vendor_invoice_detail(
            invoice_id=invoice_id,
            vendor_id=current_vendor_user.vendor_id,
        )
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Vendor invoice detail query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load vendor invoice detail.",
        ) from exc


@router.patch(
    "/vendor/invoices/{invoice_id}",
    response_model=VendorInvoiceCorrectionResponse,
    summary="Correct and resubmit an existing vendor invoice",
)
async def correct_vendor_invoice(
    invoice_id: UUID,
    invoice_number: Annotated[str, Form(...)],
    lines_json: Annotated[str, Form(...)],
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
    db: Session = Depends(get_db_session),
    documents: list[UploadFile] = File(default=[]),
    document_types: list[str] = Form(default=[]),
    invoice_month: date | None = Form(default=None),
    replacement_lines_json: str | None = Form(default=None),
) -> VendorInvoiceCorrectionResponse:
    try:
        line_updates = TypeAdapter(list[VendorInvoiceCorrectionLineRequest]).validate_json(
            lines_json
        )
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid corrected invoice lines payload.",
        ) from exc

    replacement_lines: list[VendorInvoiceCreateLineRequest] | None = None
    if replacement_lines_json is not None:
        try:
            replacement_lines = TypeAdapter(list[VendorInvoiceCreateLineRequest]).validate_json(
                replacement_lines_json
            )
        except ValidationError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid replacement invoice lines payload.",
            ) from exc

    if len(documents) != len(document_types):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Each uploaded document must include a document type.",
        )

    invoice_files: list[VendorInvoiceFileCreate] = []
    for upload, document_type in zip(documents, document_types, strict=False):
        try:
            attachment_type = _map_attachment_type(document_type)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc
        file_bytes = await upload.read()
        invoice_files.append(
            VendorInvoiceFileCreate(
                file_name=upload.filename or "upload.bin",
                content_type=upload.content_type or "application/octet-stream",
                file_size=len(file_bytes),
                file_data=file_bytes,
                attachment_type=attachment_type,
            )
        )

    try:
        correction_result = invoice_service.correct_vendor_invoice(
            invoice_id=invoice_id,
            current_vendor_user=current_vendor_user,
            invoice_number=invoice_number,
            line_updates=line_updates,
            files=invoice_files,
            invoice_month=invoice_month,
            replacement_lines=replacement_lines,
        )
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Vendor invoice correction failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to correct vendor invoice.",
        ) from exc

    final_status, processing_message, qb_bill_id = _process_invoice_after_submission(
        invoice_id=correction_result.invoice_id,
        invoice_service=invoice_service,
    )

    if final_status in INVOICE_REVIEW_NOTIFICATION_STATUSES:
        await _notify_internal_invoice_review(
            db=db, invoice_id=correction_result.invoice_id
        )

    if correction_result.linked_ticket_id is not None:
        linked_ticket = db.query(Ticket).filter(Ticket.ticket_id == correction_result.linked_ticket_id).first()
        if linked_ticket is not None:
            await _safe_ws_broadcast(
                channel="internal",
                payload={
                    "type": "NEW_VENDOR_MESSAGE",
                    "ticket_id": str(linked_ticket.ticket_id),
                    "sender_display_name": current_vendor_user.full_name,
                },
                context=f"vendor correction ticket update for ticket {linked_ticket.ticket_id}",
            )
            try:
                db.execute(
                    text(
                        """
                        INSERT INTO notifications
                            (notification_type, entity_type, entity_id, user_type, user_id, is_read)
                        SELECT
                            'TICKET_REPLY', 'ticket', :entity_id, 'AXIOM', internal_user_id, false
                        FROM internal_users
                        WHERE is_active = true
                        """
                    ),
                    {"entity_id": str(linked_ticket.ticket_id)},
                )
                db.commit()
            except Exception:
                db.rollback()

    return VendorInvoiceCorrectionResponse(
        invoice_id=correction_result.invoice_id,
        vendor_invoice_number=correction_result.vendor_invoice_number,
        status=final_status,
        total_amount=correction_result.total_amount,
        processing_message=processing_message,
        qb_bill_id=qb_bill_id,
        linked_ticket_id=correction_result.linked_ticket_id,
        linked_ticket_number=correction_result.linked_ticket_number,
    )


@router.get(
    "/vendor/workers",
    response_model=VendorWorkerListResponse,
    summary="List workers/candidates for the authenticated vendor",
)
def list_vendor_workers(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> VendorWorkerListResponse:
    try:
        return invoice_service.list_vendor_workers(vendor_id=current_vendor_user.vendor_id)
    except SQLAlchemyError as exc:
        logger.exception("Vendor workers query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load vendor workers.",
        ) from exc


@router.get(
    "/vendor/workers/{worker_id}/invoiced-periods",
    response_model=WorkerInvoicedPeriodsResponse,
    summary="List billing periods that already have invoices for a specific worker",
)
def list_invoiced_periods_for_worker(
    worker_id: UUID,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> WorkerInvoicedPeriodsResponse:
    try:
        return invoice_service.list_invoiced_periods_for_worker(
            vendor_id=current_vendor_user.vendor_id,
            worker_id=worker_id,
        )
    except SQLAlchemyError as exc:
        logger.exception("Worker invoiced-periods query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load invoiced periods.",
        ) from exc


@router.get(
    "/vendor/workers/{worker_id}/billing-periods",
    response_model=VendorBillingPeriodListResponse,
    summary="List available billing periods for a specific worker",
)
def list_billing_periods_for_worker(
    worker_id: UUID,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> VendorBillingPeriodListResponse:
    try:
        return invoice_service.list_available_billing_periods_for_worker(
            vendor_id=current_vendor_user.vendor_id,
            worker_id=worker_id,
        )
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Worker billing-period query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load billing periods.",
        ) from exc


@router.get(
    "/vendor/workers/{worker_id}/billing-periods/{period_label}/weeks",
    response_model=VendorBillingPeriodWeekListResponse,
    summary="List scheduled weekly rows for a billing period and worker",
)
def list_billing_period_weeks_for_worker(
    worker_id: UUID,
    period_label: str,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> VendorBillingPeriodWeekListResponse:
    try:
        return invoice_service.get_billing_period_weeks_for_worker(
            vendor_id=current_vendor_user.vendor_id,
            worker_id=worker_id,
            period_label=period_label,
        )
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Worker billing-period weeks query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load billing-period weeks.",
        ) from exc


@router.get(
    "/axiom/vendor-invoices/pending",
    response_model=AxiomPendingInvoiceListResponse,
    summary="List invoices pending review or with exceptions for the Axiom team",
)
def list_pending_invoices(
    scope: str = Query(default="review"),
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> AxiomPendingInvoiceListResponse:
    try:
        normalized_scope = scope.strip().lower()
        if normalized_scope == "history":
            return invoice_service.list_invoice_history()
        if normalized_scope != "review":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unsupported invoice scope.",
            )
        return invoice_service.list_pending_invoices()
    except SQLAlchemyError as exc:
        logger.exception("Pending invoice list query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load pending invoices.",
        ) from exc


@router.get(
    "/axiom/vendor-invoices/{invoice_id}",
    response_model=AxiomInvoiceDetailResponse,
    summary="Get Axiom invoice detail with line breakdown",
)
def get_axiom_invoice_detail(
    invoice_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> AxiomInvoiceDetailResponse:
    try:
        return invoice_service.get_axiom_invoice_detail(invoice_id=invoice_id)
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Axiom invoice detail query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load invoice detail.",
        ) from exc


@router.get(
    "/axiom/bills",
    response_model=AxiomBillListResponse,
    summary="List Axiom QuickBooks bills",
)
def list_axiom_bills(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> AxiomBillListResponse:
    try:
        return invoice_service.list_axiom_bills()
    except SQLAlchemyError as exc:
        logger.exception("Axiom bill list query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load bills.",
        ) from exc


@router.get(
    "/axiom/bills/{qb_bill_id}",
    response_model=AxiomBillDetailResponse,
    summary="Get Axiom QuickBooks bill detail",
)
def get_axiom_bill_detail(
    qb_bill_id: str,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> AxiomBillDetailResponse:
    try:
        return invoice_service.get_axiom_bill_detail(qb_bill_id=qb_bill_id)
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Axiom bill detail query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load bill detail.",
        ) from exc


@router.post(
    "/axiom/vendor-invoices/{invoice_id}/validate",
    response_model=VendorInvoiceValidationResponse,
    summary="Validate a vendor invoice for Axiom review",
)
def validate_vendor_invoice(
    invoice_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> VendorInvoiceValidationResponse:
    try:
        return invoice_service.validate_vendor_invoice(invoice_id=invoice_id)
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Axiom invoice validation failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to validate vendor invoice.",
        ) from exc


@router.post(
    "/axiom/vendor-invoices/{invoice_id}/lines/{invoice_line_id}/approve",
    response_model=AxiomInvoiceLineApproveResponse,
    summary="Approve an exception line during Axiom invoice review",
)
def approve_axiom_invoice_line(
    invoice_id: UUID,
    invoice_line_id: UUID,
    payload: AxiomInvoiceLineApproveRequest,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> AxiomInvoiceLineApproveResponse:
    try:
        return invoice_service.approve_exception_line(
            invoice_id=invoice_id,
            invoice_line_id=invoice_line_id,
            note=payload.note,
        )
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Axiom invoice line approval failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to approve invoice line.",
        ) from exc


@router.post(
    "/axiom/vendor-invoices/{invoice_id}/ticket",
    response_model=AxiomInvoiceTicketCreateResponse,
    summary="Create or update a vendor-visible ticket from invoice review",
)
def create_axiom_invoice_ticket(
    invoice_id: UUID,
    payload: AxiomInvoiceTicketCreateRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> AxiomInvoiceTicketCreateResponse:
    try:
        return invoice_service.create_axiom_invoice_ticket(
            invoice_id=invoice_id,
            current_internal_user=current_internal_user,
            message_text=payload.message_text,
            invoice_status=VendorInvoiceStatus(payload.invoice_status),
        )
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except SQLAlchemyError as exc:
        logger.exception("Axiom invoice ticket creation failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create invoice ticket.",
        ) from exc


@router.post(
    "/axiom/vendor-invoices/{invoice_id}/approve",
    response_model=AxiomInvoiceApproveResponse,
    summary="Approve a reviewed invoice and create its QuickBooks bill",
)
async def approve_axiom_invoice(
    invoice_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
    bill_workflow_service: QuickbooksBillWorkflowService = Depends(
        get_quickbooks_bill_workflow_service
    ),
    db: Session = Depends(get_db_session),
) -> AxiomInvoiceApproveResponse:
    try:
        result = bill_workflow_service.create_bill_for_validated_invoice(
            invoice_id=invoice_id
        )
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc
    except QuickbooksBillWorkflowError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Axiom invoice approval failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to approve reviewed vendor invoice.",
        ) from exc

    _safe_close_invoice_issue_ticket(
        invoice_service=invoice_service,
        invoice_id=invoice_id,
        resolution_message=(
            "Axiom approved the invoice and the QuickBooks bill was created successfully."
        ),
        context=f"approve_axiom_invoice for invoice {invoice_id}",
    )
    await _notify_vendor_invoice_approved(db=db, invoice_id=invoice_id)

    return AxiomInvoiceApproveResponse(
        invoice_id=result.invoice_id,
        qb_bill_id=result.qb_bill_id,
        status=result.status,
        realm_id=result.realm_id,
        data=result.data,
    )


@router.post(
    "/axiom/vendor-invoices/{invoice_id}/create-bill",
    response_model=VendorInvoiceBillCreateResponse,
    summary="Create a QuickBooks bill from a validated vendor invoice",
)
def create_bill_for_vendor_invoice(
    invoice_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
    bill_workflow_service: QuickbooksBillWorkflowService = Depends(
        get_quickbooks_bill_workflow_service
    ),
) -> VendorInvoiceBillCreateResponse:
    try:
        result = bill_workflow_service.create_bill_for_validated_invoice(
            invoice_id=invoice_id
        )
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc
    except QuickbooksBillWorkflowError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Vendor invoice bill creation failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create QuickBooks bill from vendor invoice.",
        ) from exc

    _safe_close_invoice_issue_ticket(
        invoice_service=invoice_service,
        invoice_id=invoice_id,
        resolution_message=(
            "Invoice validated successfully and the QuickBooks bill was created."
        ),
        context=f"create_bill_for_vendor_invoice for invoice {invoice_id}",
    )

    return VendorInvoiceBillCreateResponse(
        invoice_id=result.invoice_id,
        qb_bill_id=result.qb_bill_id,
        status=result.status,
        realm_id=result.realm_id,
        data=result.data,
    )


@router.post(
    "/axiom/vendor-invoices/{invoice_id}/process",
    response_model=VendorInvoiceProcessResponse,
    summary="Validate a vendor invoice and automatically create a QuickBooks bill on success",
)
def process_vendor_invoice(
    invoice_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
    bill_workflow_service: QuickbooksBillWorkflowService = Depends(
        get_quickbooks_bill_workflow_service
    ),
) -> VendorInvoiceProcessResponse:
    # ── Pre-check: look up current invoice state before doing anything ──
    existing = invoice_service.get_invoice_current_state(invoice_id=invoice_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Vendor invoice not found.")

    # Already has a QuickBooks bill — return the existing state, no re-processing
    if existing["status"] in (
        VendorInvoiceStatus.QB_CREATED.value,
        VendorInvoiceStatus.PAID.value,
        VendorInvoiceStatus.CLOSED.value,
        VendorInvoiceStatus.PARTIALLY_PAID.value,
    ):
        return VendorInvoiceProcessResponse(
            invoice_id=invoice_id,
            status=existing["status"],
            validated_at=existing.get("validated_at"),
            matched_line_count=existing.get("line_count", 0),
            exception_line_count=0,
            lines=[],
            qb_bill_id=existing.get("qb_bill_id"),
            message=(
                f"This invoice has already been processed. "
                f"QuickBooks bill: {existing.get('qb_bill_id', 'N/A')}."
            ),
        )

    # ── Step 1: Validate ──
    try:
        validation = invoice_service.validate_vendor_invoice(invoice_id=invoice_id)
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Invoice validation failed during process.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to validate vendor invoice.",
        ) from exc

    # ── Step 2: If validation produced exceptions, return early ──
    if validation.status != "VALIDATED":
        return VendorInvoiceProcessResponse(
            invoice_id=validation.invoice_id,
            status=validation.status,
            validated_at=validation.validated_at,
            matched_line_count=validation.matched_line_count,
            exception_line_count=validation.exception_line_count,
            lines=validation.lines,
            message=(
                f"Validation found {validation.exception_line_count} exception(s). "
                "Review mismatched lines and correct the invoice before resubmitting."
            ),
        )

    # ── Step 3: Validation passed — create QuickBooks bill automatically ──
    try:
        bill_result = bill_workflow_service.create_bill_for_validated_invoice(
            invoice_id=invoice_id
        )
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc
    except QuickbooksBillWorkflowError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Bill creation failed during process.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Invoice validated but QuickBooks bill creation failed.",
        ) from exc

    _safe_close_invoice_issue_ticket(
        invoice_service=invoice_service,
        invoice_id=invoice_id,
        resolution_message=(
            "Invoice corrected successfully. Validation passed and the QuickBooks "
            "bill was created."
        ),
        context=f"process_vendor_invoice for invoice {invoice_id}",
    )

    return VendorInvoiceProcessResponse(
        invoice_id=validation.invoice_id,
        status=bill_result.status,
        validated_at=validation.validated_at,
        matched_line_count=validation.matched_line_count,
        exception_line_count=validation.exception_line_count,
        lines=validation.lines,
        qb_bill_id=bill_result.qb_bill_id,
        realm_id=bill_result.realm_id,
        bill_data=bill_result.data,
        message="Invoice validated and QuickBooks bill created successfully.",
    )


@router.get(
    "/vendor/open-weeks",
    response_model=VendorOpenWeekListResponse,
    summary="List open weeks available to bill for the authenticated vendor",
)
def list_vendor_open_weeks(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> VendorOpenWeekListResponse:
    try:
        return invoice_status_service.list_vendor_open_weeks(
            vendor_id=current_vendor_user.vendor_id
        )
    except SQLAlchemyError as exc:
        logger.exception("Vendor open-weeks query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load open weeks.",
        ) from exc


@router.get(
    "/vendor/notifications",
    response_model=VendorNotificationListResponse,
    summary="List vendor notifications for the authenticated user",
)
def list_vendor_notifications(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> VendorNotificationListResponse:
    try:
        return invoice_status_service.list_vendor_notifications(
            vendor_user_id=current_vendor_user.user_id
        )
    except SQLAlchemyError as exc:
        logger.exception("Vendor notifications query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load notifications.",
        ) from exc


@router.get(
    "/vendor/notifications/unread-count",
    summary="Unread notification count for the authenticated vendor user",
)
def get_vendor_unread_notification_count(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> dict:
    try:
        count = invoice_status_service.count_vendor_unread_notifications(
            vendor_user_id=current_vendor_user.user_id
        )
        return {"unread_count": count}
    except SQLAlchemyError as exc:
        logger.exception("Vendor unread count query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load unread count.",
        ) from exc


@router.post(
    "/vendor/notifications/read",
    summary="Mark vendor notifications as read",
)
async def mark_vendor_notifications_read(
    request: Request,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> dict:
    try:
        payload = await request.json()
    except ValueError:
        payload = {}

    raw_ids = payload.get("notification_ids", []) if isinstance(payload, dict) else []
    notification_ids: list[UUID] = []
    try:
        if isinstance(raw_ids, list):
            notification_ids = [UUID(str(notification_id)) for notification_id in raw_ids]
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid notification_ids supplied.",
        ) from exc

    try:
        updated = invoice_status_service.mark_vendor_notifications_read(
            vendor_user_id=current_vendor_user.user_id,
            notification_ids=notification_ids or None,
        )
        return {"updated_count": updated}
    except SQLAlchemyError as exc:
        logger.exception("Vendor notification read update failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update notifications.",
        ) from exc


@router.get(
    "/axiom/notifications",
    response_model=VendorNotificationListResponse,
    summary="List notifications for the authenticated internal user",
)
def list_internal_notifications(
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> VendorNotificationListResponse:
    try:
        return invoice_status_service.list_internal_notifications(
            internal_user_id=current_internal_user.internal_user_id
        )
    except SQLAlchemyError as exc:
        logger.exception("Internal notifications query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load notifications.",
        ) from exc


@router.post(
    "/axiom/notifications/read",
    summary="Mark internal notifications as read",
)
async def mark_internal_notifications_read(
    request: Request,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> dict:
    try:
        payload = await request.json()
    except ValueError:
        payload = {}

    raw_ids = payload.get("notification_ids", []) if isinstance(payload, dict) else []
    notification_ids: list[UUID] = []
    try:
        if isinstance(raw_ids, list):
            notification_ids = [UUID(str(notification_id)) for notification_id in raw_ids]
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid notification_ids supplied.",
        ) from exc

    try:
        updated = invoice_status_service.mark_internal_notifications_read(
            internal_user_id=current_internal_user.internal_user_id,
            notification_ids=notification_ids or None,
        )
        return {"updated_count": updated}
    except SQLAlchemyError as exc:
        logger.exception("Internal notification read update failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update notifications.",
        ) from exc


@router.get(
    "/axiom/notifications/unread-count",
    summary="Unread notification count for the authenticated internal user",
)
def get_internal_unread_notification_count(
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> dict:
    try:
        count = invoice_status_service.count_internal_unread_notifications(
            internal_user_id=current_internal_user.internal_user_id
        )
        return {"unread_count": count}
    except SQLAlchemyError as exc:
        logger.exception("Internal unread count query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load unread count.",
        ) from exc


@router.get(
    "/axiom/notifications/invoice-review/unread-count",
    summary="Unread invoice review notification count for the authenticated internal user",
)
def get_internal_invoice_review_unread_notification_count(
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> dict:
    try:
        count = invoice_status_service.count_internal_unread_invoice_review_notifications(
            internal_user_id=current_internal_user.internal_user_id
        )
        return {"unread_count": count}
    except SQLAlchemyError as exc:
        logger.exception("Internal invoice review unread count query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load invoice review unread count.",
        ) from exc


@router.get(
    "/axiom/notifications/compliance/unread-count",
    summary="Unread compliance document notification count for the authenticated internal user",
)
def get_internal_compliance_unread_notification_count(
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> dict:
    try:
        count = invoice_status_service.count_internal_unread_compliance_notifications(
            internal_user_id=current_internal_user.internal_user_id
        )
        return {"unread_count": count}
    except SQLAlchemyError as exc:
        logger.exception("Internal compliance unread count query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load compliance unread count.",
        ) from exc


@router.get(
    "/vendor/notifications/compliance/unread-count",
    summary="Unread compliance document notification count for the authenticated vendor user",
)
def get_vendor_compliance_unread_notification_count(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> dict:
    try:
        count = invoice_status_service.count_vendor_unread_compliance_notifications(
            vendor_user_id=current_vendor_user.user_id
        )
        return {"unread_count": count}
    except SQLAlchemyError as exc:
        logger.exception("Vendor compliance unread count query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load compliance unread count.",
        ) from exc


@router.post(
    "/axiom/notifications/invoice-review/read",
    summary="Mark internal invoice review notifications as read",
)
def mark_internal_invoice_review_notifications_read(
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_status_service: VendorInvoiceStatusService = Depends(
        get_vendor_invoice_status_service
    ),
) -> dict:
    try:
        updated = invoice_status_service.mark_internal_invoice_review_notifications_read(
            internal_user_id=current_internal_user.internal_user_id
        )
        return {"updated_count": updated}
    except SQLAlchemyError as exc:
        logger.exception("Internal invoice review notification read update failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update invoice review notifications.",
        ) from exc


@router.get(
    "/vendor/invoices/{invoice_id}/attachments",
    response_model=VendorInvoiceFileListResponse,
    summary="List attachments for a vendor invoice",
)
def list_vendor_invoice_attachments(
    invoice_id: UUID,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> VendorInvoiceFileListResponse:
    try:
        return invoice_service.list_invoice_files_for_vendor(
            invoice_id=invoice_id,
            vendor_id=current_vendor_user.vendor_id,
        )
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Invoice attachment list query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load invoice attachments.",
        ) from exc


@router.get(
    "/vendor/invoices/{invoice_id}/attachments/{file_id}",
    summary="Download or preview a vendor invoice attachment",
)
def download_vendor_invoice_attachment(
    invoice_id: UUID,
    file_id: UUID,
    download: int = 0,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> Response:
    try:
        file = invoice_service.get_invoice_file_for_vendor(
            invoice_id=invoice_id,
            file_id=file_id,
            vendor_id=current_vendor_user.vendor_id,
        )
        file_bytes = invoice_service.read_invoice_file_bytes(file=file)
        disposition = (
            f'attachment; filename="{file.file_name}"'
            if download
            else f'inline; filename="{file.file_name}"'
        )
        return Response(
            content=file_bytes,
            media_type=file.content_type or "application/octet-stream",
            headers={"Content-Disposition": disposition},
        )
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Invoice attachment download failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to retrieve invoice attachment.",
        ) from exc


@router.get(
    "/axiom/vendor-invoices/{invoice_id}/attachments",
    response_model=VendorInvoiceFileListResponse,
    summary="List attachments for a vendor invoice (Axiom)",
)
def list_axiom_invoice_attachments(
    invoice_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> VendorInvoiceFileListResponse:
    try:
        return invoice_service.list_invoice_files_for_axiom(invoice_id=invoice_id)
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Axiom invoice attachment list query failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load invoice attachments.",
        ) from exc


@router.get(
    "/axiom/vendor-invoices/{invoice_id}/attachments/{file_id}",
    summary="Download or preview a vendor invoice attachment (Axiom)",
)
def download_axiom_invoice_attachment(
    invoice_id: UUID,
    file_id: UUID,
    download: int = 0,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    invoice_service: VendorInvoiceStatusService = Depends(get_vendor_invoice_service),
) -> Response:
    try:
        file = invoice_service.get_invoice_file_for_axiom(
            invoice_id=invoice_id,
            file_id=file_id,
        )
        file_bytes = invoice_service.read_invoice_file_bytes(file=file)
        disposition = (
            f'attachment; filename="{file.file_name}"'
            if download
            else f'inline; filename="{file.file_name}"'
        )
        return Response(
            content=file_bytes,
            media_type=file.content_type or "application/octet-stream",
            headers={"Content-Disposition": disposition},
        )
    except VendorInvoiceServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except SQLAlchemyError as exc:
        logger.exception("Axiom invoice attachment download failed.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to retrieve invoice attachment.",
        ) from exc


def _map_attachment_type(document_type: str) -> AttachmentType:
    normalized = document_type.strip().upper()
    if normalized == "INVOICE_PDF":
        return AttachmentType.INVOICE_PDF
    if normalized in {"SUPPORTING_TIMESHEETS", "TIMESHEET_ATTACHMENTS", "TIMESHEET"}:
        return AttachmentType.TIMESHEET
    if normalized in {"SUPPORTING_DOCUMENTS", "OTHER"}:
        return AttachmentType.OTHER
    raise ValueError("Invalid document type supplied.")
