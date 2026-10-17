from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from decimal import Decimal
from uuid import UUID

from sqlalchemy import or_, text
from sqlalchemy.orm import Session, joinedload

from app.models.enums import (
    AttachmentType,
    MatchStatus,
    PurchaseOrderLineStatus,
    VendorBillingFrequency,
    VendorInvoiceStatus,
)
from app.models.internal_user import InternalUser
from app.models.invoice_lifecycle_event import InvoiceLifecycleEvent
from app.models.quickbooks_bill import QuickbooksBill
from app.models.quickbooks_bill_payment import QuickbooksBillPayment
from app.models.quickbooks_bill_payment_link import QuickbooksBillPaymentLink
from app.models.quickbooks_purchase_order_line import QuickbooksPurchaseOrderLine
from app.models.ticket import Ticket, TicketCategory, TicketPriority, TicketStatus
from app.models.ticket_message import MessageSenderType, TicketMessage
from app.models.vendor_billing_period import VendorBillingPeriod
from app.models.vendor_invoice import VendorInvoice
from app.models.vendor_invoice_file import VendorInvoiceFile
from app.models.vendor_invoice_line import VendorInvoiceLine
from app.models.vendor_user import VendorUser
from app.models.worker import Worker
from app.schemas.vendor_invoices import VendorInvoiceCreateLineRequest
from app.schemas.vendor_invoices import VendorInvoiceCreateResponse
from app.schemas.vendor_invoices import VendorInvoiceCorrectionLineRequest
from app.schemas.vendor_invoices import VendorInvoiceCorrectionResponse
from app.schemas.vendor_invoices import VendorInvoiceDetailLineItem
from app.schemas.vendor_invoices import VendorInvoiceDetailResponse
from app.schemas.vendor_invoices import VendorBillingPeriodItem
from app.schemas.vendor_invoices import VendorBillingPeriodListResponse
from app.schemas.vendor_invoices import VendorBillingPeriodWeekItem
from app.schemas.vendor_invoices import VendorBillingPeriodWeekListResponse
from app.schemas.vendor_invoices import VendorNotificationItem
from app.schemas.vendor_invoices import VendorNotificationListResponse
from app.schemas.vendor_invoices import VendorInvoiceFileItem
from app.schemas.vendor_invoices import VendorInvoiceFileListResponse
from app.schemas.vendor_invoices import VendorOpenWeekItem
from app.schemas.vendor_invoices import VendorOpenWeekListResponse
from app.schemas.vendor_invoices import VendorInvoiceStatusItem
from app.schemas.vendor_invoices import VendorInvoiceStatusListResponse
from app.schemas.vendor_invoices import AxiomPendingInvoiceItem
from app.schemas.vendor_invoices import AxiomPendingInvoiceListResponse
from app.schemas.vendor_invoices import VendorInvoiceValidationLineResult
from app.schemas.vendor_invoices import VendorInvoiceValidationResponse
from app.schemas.vendor_invoices import AxiomInvoiceDetailLineItem
from app.schemas.vendor_invoices import AxiomInvoiceDetailResponse
from app.schemas.vendor_invoices import AxiomBillListItem
from app.schemas.vendor_invoices import AxiomBillListResponse
from app.schemas.vendor_invoices import AxiomBillDetailLineItem
from app.schemas.vendor_invoices import AxiomBillDetailResponse
from app.schemas.vendor_invoices import AxiomInvoiceLineApproveResponse
from app.schemas.vendor_invoices import AxiomInvoiceTicketCreateResponse
from app.schemas.vendor_invoices import VendorWorkerItem
from app.schemas.vendor_invoices import VendorWorkerListResponse
from app.schemas.vendor_invoices import WorkerInvoicedPeriodsResponse
from app.schemas.vendor_invoices import InvoiceLifecycleEventItem
from app.schemas.vendor_invoices import PaymentTimelineStage
from app.services.storage import AzureBlobStorageService, StoredFile, StorageServiceError

# Vendor-facing payment timeline: five fixed stages an invoice moves through.
# Each stage maps to a timestamp on the invoice (or its QuickBooks bill).
_PAYMENT_TIMELINE_STAGES: tuple[tuple[str, str], ...] = (
    ("submitted", "Submitted"),
    ("reviewed", "Reviewed"),
    ("approved", "Approved"),
    ("scheduled", "Payment scheduled"),
    ("paid", "Paid"),
)

# status -> (highest stage index already completed, whether the flow is blocked here).
# When blocked, the stage immediately after the last completed one is the blocking stage
# (e.g. an EXCEPTION/CORRECTION/REJECTION halts the invoice at the "Reviewed" stage).
_PAYMENT_TIMELINE_STATUS_MAP: dict[VendorInvoiceStatus, tuple[int, bool]] = {
    VendorInvoiceStatus.DRAFT: (-1, False),
    VendorInvoiceStatus.SUBMITTED: (0, False),
    VendorInvoiceStatus.UNDER_VALIDATION: (0, False),
    VendorInvoiceStatus.VALIDATED: (1, False),
    VendorInvoiceStatus.EXCEPTION: (0, True),
    VendorInvoiceStatus.CORRECTION_NEEDED: (0, True),
    VendorInvoiceStatus.REJECTED: (0, True),
    VendorInvoiceStatus.APPROVED_AWAITING_CLIENT_PAYMENT: (2, False),
    VendorInvoiceStatus.PARTIALLY_PAYABLE: (2, False),
    VendorInvoiceStatus.PAYABLE: (2, False),
    VendorInvoiceStatus.SCHEDULED: (3, False),
    VendorInvoiceStatus.SENT_TO_QB: (3, False),
    VendorInvoiceStatus.QB_CREATED: (3, False),
    VendorInvoiceStatus.PARTIALLY_PAID: (3, False),
    VendorInvoiceStatus.PAID: (4, False),
    VendorInvoiceStatus.CLOSED: (4, False),
}

INVOICE_PENDING_REVIEW_NOTIFICATION_TYPE = "INVOICE_PENDING_REVIEW"
COMPLIANCE_NOTIFICATION_TYPES = (
    "COMPLIANCE_DOCUMENT_PENDING_REVIEW",
    "COMPLIANCE_DOCUMENT_REPLACEMENT_PENDING_REVIEW",
    "COMPLIANCE_DOCUMENT_APPROVED",
    "COMPLIANCE_DOCUMENT_REJECTED",
)
LIFECYCLE_AUDIENCE_AXIOM = "AXIOM"
LIFECYCLE_AUDIENCE_VENDOR = "VENDOR"
VENDOR_LIFECYCLE_EVENT_TYPES = {
    "INVOICE_SUBMITTED",
    "INVOICE_RESUBMITTED",
    "INVOICE_CORRECTION_REQUESTED",
    "INVOICE_REJECTED",
    "INVOICE_APPROVED",
}
LIFECYCLE_EVENT_SORT_ORDER = {
    "INVOICE_SUBMITTED": 10,
    "INVOICE_RESUBMITTED": 20,
    "INVOICE_VALIDATED": 30,
    "INVOICE_VALIDATION_ISSUES_FOUND": 40,
    "EXCEPTION_LINE_APPROVED": 45,
    "INVOICE_CORRECTION_REQUESTED": 50,
    "INVOICE_REJECTED": 60,
    "INVOICE_APPROVED": 70,
    "QB_BILL_CREATED": 80,
    "PURCHASE_ORDERS_UPDATED": 90,
    "PURCHASE_ORDERS_SYNCED_TO_QB": 100,
    "PAYMENT_POSTED": 110,
}


class VendorInvoiceServiceError(Exception):
    def __init__(
        self,
        detail: str,
        *,
        status_code: int,
        context: dict[str, object] | None = None,
    ) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code
        self.context: dict[str, object] = context or {}


@dataclass(slots=True)
class VendorInvoiceFileCreate:
    file_name: str
    content_type: str
    file_size: int
    file_data: bytes
    attachment_type: AttachmentType


class VendorInvoiceStatusService:
    """Service for vendor invoice status data."""

    _MAX_FILE_BYTES = 10 * 1024 * 1024
    _MAX_FILE_COUNT = 10
    _BILLING_PERIOD_SELECTION_WINDOW_MONTHS = 3
    _PO_BLOCKING_INVOICE_STATUSES = (
        VendorInvoiceStatus.DRAFT,
        VendorInvoiceStatus.SUBMITTED,
        VendorInvoiceStatus.UNDER_VALIDATION,
        VendorInvoiceStatus.VALIDATED,
        VendorInvoiceStatus.EXCEPTION,
        VendorInvoiceStatus.REJECTED,
        VendorInvoiceStatus.CORRECTION_NEEDED,
        VendorInvoiceStatus.APPROVED_AWAITING_CLIENT_PAYMENT,
        VendorInvoiceStatus.PARTIALLY_PAYABLE,
        VendorInvoiceStatus.PAYABLE,
        VendorInvoiceStatus.SCHEDULED,
        VendorInvoiceStatus.SENT_TO_QB,
        VendorInvoiceStatus.QB_CREATED,
        VendorInvoiceStatus.PARTIALLY_PAID,
        VendorInvoiceStatus.PAID,
    )
    _CORRECTABLE_INVOICE_STATUSES = (
        VendorInvoiceStatus.EXCEPTION,
        VendorInvoiceStatus.CORRECTION_NEEDED,
        VendorInvoiceStatus.REJECTED,
    )
    _AXIOM_REVIEW_INVOICE_STATUSES = (
        VendorInvoiceStatus.SUBMITTED,
        VendorInvoiceStatus.UNDER_VALIDATION,
        VendorInvoiceStatus.VALIDATED,
        VendorInvoiceStatus.EXCEPTION,
    )
    _AXIOM_HISTORY_INVOICE_STATUSES = (
        VendorInvoiceStatus.CORRECTION_NEEDED,
        VendorInvoiceStatus.REJECTED,
        VendorInvoiceStatus.DRAFT,
        VendorInvoiceStatus.APPROVED_AWAITING_CLIENT_PAYMENT,
        VendorInvoiceStatus.PARTIALLY_PAYABLE,
        VendorInvoiceStatus.PAYABLE,
        VendorInvoiceStatus.SCHEDULED,
        VendorInvoiceStatus.SENT_TO_QB,
        VendorInvoiceStatus.QB_CREATED,
        VendorInvoiceStatus.PARTIALLY_PAID,
        VendorInvoiceStatus.PAID,
        VendorInvoiceStatus.CLOSED,
    )

    def __init__(
        self,
        *,
        db: Session,
        storage_service: AzureBlobStorageService | None = None,
    ) -> None:
        self._db = db
        self._storage_service = storage_service

    def record_invoice_lifecycle_event(
        self,
        *,
        invoice_id: UUID,
        event_type: str,
        event_at: datetime | None = None,
        actor_type: str | None = None,
        internal_title: str,
        internal_detail: str | None = None,
        vendor_title: str | None = None,
        vendor_detail: str | None = None,
        metadata: dict[str, object] | None = None,
        commit: bool = False,
    ) -> InvoiceLifecycleEvent:
        event_timestamp = event_at or datetime.now(UTC)
        event = InvoiceLifecycleEvent(
            invoice_id=invoice_id,
            event_type=event_type,
            actor_type=actor_type,
            event_at=event_timestamp,
            internal_title=internal_title,
            internal_detail=internal_detail,
            vendor_title=vendor_title,
            vendor_detail=vendor_detail,
            metadata_json=metadata,
        )
        self._db.add(event)
        if commit:
            self._db.commit()
            self._db.refresh(event)
        return event

    def get_invoice_current_state(
        self,
        invoice_id: UUID,
    ) -> dict | None:
        """Return a lightweight dict with the invoice's current status, qb_bill_id,
        validated_at, and line count.  Returns ``None`` when not found."""
        row = self._db.execute(
            text(
                """
                SELECT vi.status::text   AS status,
                       vi.qb_bill_id,
                       vi.validated_at,
                       count(vil.invoice_line_id) AS line_count
                FROM vendor_invoices vi
                LEFT JOIN vendor_invoice_lines vil ON vil.invoice_id = vi.invoice_id
                WHERE vi.invoice_id = :invoice_id
                GROUP BY vi.invoice_id
                """
            ),
            {"invoice_id": str(invoice_id)},
        ).mappings().first()
        if row is None:
            return None
        return dict(row)

    def list_pending_invoices(self) -> AxiomPendingInvoiceListResponse:
        """Return vendor invoices that still require Axiom review action."""
        return self._list_axiom_invoices_by_status(
            statuses=self._axiom_review_invoice_status_values(),
            include_review_priority=True,
        )

    def list_invoice_history(self) -> AxiomPendingInvoiceListResponse:
        """Return vendor invoices that no longer require Axiom review action."""
        return self._list_axiom_invoices_by_status(
            statuses=self._axiom_history_invoice_status_values(),
            include_review_priority=False,
        )

    def _list_axiom_invoices_by_status(
        self,
        *,
        statuses: list[str],
        include_review_priority: bool,
    ) -> AxiomPendingInvoiceListResponse:
        status_list_sql = ", ".join(f"'{status}'" for status in statuses)
        order_by_sql = (
            """
                    CASE vi.status::text
                        WHEN 'EXCEPTION'         THEN 1
                        WHEN 'VALIDATED'         THEN 2
                        WHEN 'UNDER_VALIDATION'  THEN 3
                        WHEN 'SUBMITTED'         THEN 4
                        ELSE 99
                    END,
                    vi.submitted_at DESC
            """
            if include_review_priority
            else "vi.submitted_at DESC, vi.invoice_date DESC, vi.created_at DESC"
        )
        rows = self._db.execute(
            text(
                f"""
                SELECT vi.invoice_id,
                       coalesce(vi.vendor_invoice_number, vi.invoice_id::text) AS vendor_invoice_number,
                       coalesce(v.vendor_name, v.qb_company_name, v.qb_display_name) AS vendor_name,
                       vi.status::text AS status,
                       vi.total_amount,
                       vi.submitted_at,
                       count(vil.invoice_line_id) AS line_count,
                       count(vil.invoice_line_id) FILTER (
                           WHERE vil.match_status::text NOT IN ('MATCHED', 'EXCEPTION_APPROVED')
                             AND vil.match_status IS NOT NULL
                       ) AS exception_count,
                       string_agg(DISTINCT vil.candidate_name_snapshot, ', '
                           ORDER BY vil.candidate_name_snapshot
                       ) FILTER (WHERE vil.candidate_name_snapshot IS NOT NULL) AS worker_names
                FROM vendor_invoices vi
                LEFT JOIN vendors v ON v.vendor_id = vi.vendor_id
                LEFT JOIN vendor_invoice_lines vil ON vil.invoice_id = vi.invoice_id
                WHERE vi.status::text IN ({status_list_sql})
                GROUP BY vi.invoice_id, vi.vendor_invoice_number, v.vendor_name, v.qb_company_name, v.qb_display_name,
                         vi.status, vi.total_amount, vi.submitted_at
                ORDER BY
                    {order_by_sql}
                """
            )
        ).mappings().all()

        return AxiomPendingInvoiceListResponse(
            invoices=[
                AxiomPendingInvoiceItem(
                    invoice_id=row["invoice_id"],
                    vendor_invoice_number=row["vendor_invoice_number"],
                    vendor_name=row["vendor_name"],
                    status=row["status"],
                    total_amount=row["total_amount"],
                    submitted_at=row["submitted_at"],
                    line_count=row["line_count"],
                    exception_count=row["exception_count"],
                    worker_names=row["worker_names"],
                )
                for row in rows
            ]
        )

    @classmethod
    def _axiom_review_invoice_status_values(cls) -> list[str]:
        return [status.value for status in cls._AXIOM_REVIEW_INVOICE_STATUSES]

    @classmethod
    def _axiom_history_invoice_status_values(cls) -> list[str]:
        return [status.value for status in cls._AXIOM_HISTORY_INVOICE_STATUSES]

    def get_axiom_invoice_detail(
        self,
        *,
        invoice_id: UUID,
    ) -> AxiomInvoiceDetailResponse:
        invoice = (
            self._db.query(VendorInvoice)
            .options(
                joinedload(VendorInvoice.vendor),
                joinedload(VendorInvoice.files),
                joinedload(VendorInvoice.lines),
                joinedload(VendorInvoice.quickbooks_bill),
            )
            .filter(VendorInvoice.invoice_id == invoice_id)
            .first()
        )
        if invoice is None:
            raise VendorInvoiceServiceError(
                "Vendor invoice not found.",
                status_code=404,
            )
        linked_ticket = self._find_latest_invoice_ticket(invoice_id=invoice.invoice_id)

        worker_names = sorted(
            {
                line.candidate_name_snapshot.strip()
                for line in invoice.lines
                if line.candidate_name_snapshot and line.candidate_name_snapshot.strip()
            }
        )
        total_hours = sum((line.hours_billed for line in invoice.lines), start=Decimal("0.00"))
        exception_count = sum(
            1
            for line in invoice.lines
            if line.match_status not in {MatchStatus.MATCHED, MatchStatus.EXCEPTION_APPROVED}
        )
        active_file_count = sum(1 for file in invoice.files if getattr(file, "is_active", True))

        week_starts = [line.week_start for line in invoice.lines if line.week_start is not None]
        week_ends = [line.week_end for line in invoice.lines if line.week_end is not None]
        week_range = None
        if week_starts and week_ends:
            week_range = (
                f"{min(week_starts).strftime('%b %d, %Y')} - "
                f"{max(week_ends).strftime('%b %d, %Y')}"
            )

        note = None
        if invoice.status in {VendorInvoiceStatus.EXCEPTION, VendorInvoiceStatus.CORRECTION_NEEDED}:
            reason_codes = sorted(
                {
                    (line.match_reason_code or line.match_status.value).strip()
                    for line in invoice.lines
                    if (line.match_reason_code or line.match_status.value)
                }
            )
            note = ", ".join(reason_codes) if reason_codes else None

        return AxiomInvoiceDetailResponse(
            invoice_id=invoice.invoice_id,
            vendor_invoice_number=invoice.vendor_invoice_number,
            vendor_name=(
                invoice.vendor.vendor_name
                or invoice.vendor.qb_company_name
                or invoice.vendor.qb_display_name
            )
            if invoice.vendor is not None
            else None,
            period_label=invoice.invoice_month.strftime("%b %Y") if invoice.invoice_month else None,
            invoice_date=self._to_datetime(invoice.invoice_date),
            submitted_at=invoice.submitted_at,
            validated_at=invoice.validated_at,
            approved_at=invoice.approved_at,
            amount=invoice.total_amount,
            status=invoice.status.value,
            qb_bill_id=invoice.qb_bill_id,
            note=note,
            line_count=len(invoice.lines),
            exception_count=exception_count,
            worker_names=", ".join(worker_names) if worker_names else None,
            total_hours=total_hours if invoice.lines else None,
            file_count=active_file_count,
            week_range=week_range,
            linked_ticket_id=linked_ticket.ticket_id if linked_ticket is not None else None,
            linked_ticket_number=(
                linked_ticket.ticket_number if linked_ticket is not None else None
            ),
            linked_ticket_status=(
                linked_ticket.status.value
                if linked_ticket is not None and hasattr(linked_ticket.status, "value")
                else (str(linked_ticket.status) if linked_ticket is not None else None)
            ),
            lifecycle_events=self._build_invoice_lifecycle_events(
                invoice=invoice,
                audience=LIFECYCLE_AUDIENCE_AXIOM,
                linked_ticket=linked_ticket,
            ),
            lines=[
                AxiomInvoiceDetailLineItem(
                    invoice_line_id=line.invoice_line_id,
                    candidate_name=line.candidate_name_snapshot,
                    week_start=self._to_datetime(line.week_start),
                    week_end=self._to_datetime(line.week_end),
                    hours_billed=line.hours_billed,
                    pay_rate=line.pay_rate,
                    line_amount=line.line_amount,
                    qb_po_line_id=line.qb_po_line_id,
                    match_status=line.match_status.value,
                    match_reason_code=line.match_reason_code,
                )
                for line in invoice.lines
            ],
        )

    def create_vendor_invoice(
        self,
        *,
        current_vendor_user: VendorUser,
        invoice_number: str,
        invoice_date: date,
        invoice_month: date,
        lines: list[VendorInvoiceCreateLineRequest],
        files: list[VendorInvoiceFileCreate],
    ) -> VendorInvoiceCreateResponse:
        normalized_invoice_number = invoice_number.strip()
        if normalized_invoice_number == "":
            raise VendorInvoiceServiceError(
                "Invoice number is required.",
                status_code=400,
            )

        if not lines:
            raise VendorInvoiceServiceError(
                "At least one invoice line is required.",
                status_code=400,
            )

        if invoice_date > date.today():
            raise VendorInvoiceServiceError(
                "Invoice date cannot be in the future.",
                status_code=400,
            )

        # ── Pre-check 1: invoice number uniqueness ──────────────────────────
        existing_by_number = (
            self._db.query(VendorInvoice)
            .filter(
                VendorInvoice.vendor_id == current_vendor_user.vendor_id,
                VendorInvoice.vendor_invoice_number == normalized_invoice_number,
                ~VendorInvoice.status.in_(
                    [VendorInvoiceStatus.REJECTED, VendorInvoiceStatus.CLOSED]
                ),
            )
            .first()
        )
        if existing_by_number is not None:
            raise VendorInvoiceServiceError(
                f"Invoice number '{normalized_invoice_number}' is already in use. "
                "Update the existing invoice instead of creating a new one.",
                status_code=409,
                context={"existing_invoice_id": str(existing_by_number.invoice_id)},
            )

        # ── Pre-check 2: billing period uniqueness per worker ───────────────
        validated_files = self._validate_invoice_files(files)
        if validated_files:
            if self._storage_service is None or not self._storage_service.has_vendor_invoice_storage:
                raise VendorInvoiceServiceError(
                    "Vendor invoice file storage is not configured.",
                    status_code=503,
                )
        normalized_invoice_month = invoice_month.replace(day=1)
        existing_period_invoice = self._find_existing_invoice_for_worker_period(
            vendor_id=current_vendor_user.vendor_id,
            invoice_month=normalized_invoice_month,
            lines=lines,
        )
        if existing_period_invoice is not None:
            raise VendorInvoiceServiceError(
                "An invoice for this worker and billing month already exists. "
                "Update the existing invoice instead of creating a new one.",
                status_code=409,
                context={"existing_invoice_id": str(existing_period_invoice.invoice_id)},
            )

        total_amount = sum(
            (
                self._quantize_amount(line.hours_billed * line.pay_rate)
                for line in lines
            ),
            start=Decimal("0.00"),
        )
        if total_amount <= Decimal("0.00"):
            raise VendorInvoiceServiceError(
                "Invoice total must be greater than zero.",
                status_code=400,
            )

        invoice = VendorInvoice(
            vendor_id=current_vendor_user.vendor_id,
            vendor_invoice_number=normalized_invoice_number,
            invoice_month=normalized_invoice_month,
            invoice_date=invoice_date,
            currency_code=(current_vendor_user.vendor.currency_code or "USD"),
            total_amount=total_amount,
            status=VendorInvoiceStatus.SUBMITTED,
            submitted_by_user_id=current_vendor_user.user_id,
            submitted_at=datetime.now(UTC),
        )
        self._db.add(invoice)
        self._db.flush()

        for line in lines:
            line_amount = self._quantize_amount(line.hours_billed * line.pay_rate)
            self._db.add(
                VendorInvoiceLine(
                    invoice_id=invoice.invoice_id,
                    qb_po_line_id=line.qb_po_line_id,
                    worker_id=line.worker_id,
                    candidate_name_snapshot=self._normalize_optional_string(
                        line.candidate_name_snapshot
                    ),
                    week_start=line.week_start,
                    week_end=line.week_end,
                    hours_billed=line.hours_billed,
                    pay_rate=line.pay_rate,
                    line_amount=line_amount,
                    match_status="MATCHED",
                )
            )

        uploaded_files: list[StoredFile] = []
        try:
            self._store_invoice_files(
                invoice=invoice,
                current_vendor_user=current_vendor_user,
                files=validated_files,
                uploaded_files=uploaded_files,
            )
            self.record_invoice_lifecycle_event(
                invoice_id=invoice.invoice_id,
                event_type="INVOICE_SUBMITTED",
                event_at=invoice.submitted_at,
                actor_type="VENDOR",
                internal_title="Invoice submitted",
                internal_detail="The vendor submitted the invoice to start processing.",
                vendor_title="Invoice submitted",
                vendor_detail="Your invoice was submitted.",
            )
            self._db.commit()
            return VendorInvoiceCreateResponse(
                invoice_id=invoice.invoice_id,
                vendor_invoice_number=invoice.vendor_invoice_number,
                status=str(invoice.status.value if hasattr(invoice.status, "value") else invoice.status),
                total_amount=invoice.total_amount,
            )
        except StorageServiceError as exc:
            self._db.rollback()
            self._cleanup_uploaded_files(uploaded_files)
            raise VendorInvoiceServiceError(exc.detail, status_code=502) from exc
        except Exception:
            self._db.rollback()
            self._cleanup_uploaded_files(uploaded_files)
            raise

    def correct_vendor_invoice(
        self,
        *,
        invoice_id: UUID,
        current_vendor_user: VendorUser,
        invoice_number: str,
        line_updates: list[VendorInvoiceCorrectionLineRequest],
        files: list[VendorInvoiceFileCreate],
        invoice_month: date | None = None,
        replacement_lines: list[VendorInvoiceCreateLineRequest] | None = None,
    ) -> VendorInvoiceCorrectionResponse:
        invoice = (
            self._db.query(VendorInvoice)
            .options(joinedload(VendorInvoice.lines), joinedload(VendorInvoice.files))
            .filter(
                VendorInvoice.invoice_id == invoice_id,
                VendorInvoice.vendor_id == current_vendor_user.vendor_id,
            )
            .first()
        )
        if invoice is None:
            raise VendorInvoiceServiceError(
                "Vendor invoice not found.",
                status_code=404,
            )
        if invoice.status not in self._CORRECTABLE_INVOICE_STATUSES:
            raise VendorInvoiceServiceError(
                "Only invoices that need correction can be edited and resubmitted.",
                status_code=409,
            )

        normalized_invoice_number = invoice_number.strip()
        if normalized_invoice_number == "":
            raise VendorInvoiceServiceError(
                "Invoice number is required.",
                status_code=400,
            )
        if replacement_lines is not None:
            if invoice_month is None:
                raise VendorInvoiceServiceError(
                    "Billing period is required when replacing invoice lines.",
                    status_code=400,
                )
            if not replacement_lines:
                raise VendorInvoiceServiceError(
                    "At least one replacement invoice line is required.",
                    status_code=400,
                )
            line_updates_by_id: dict[UUID, VendorInvoiceCorrectionLineRequest] = {}
        else:
            if not line_updates:
                raise VendorInvoiceServiceError(
                    "At least one corrected invoice line is required.",
                    status_code=400,
                )
            line_updates_by_id = {
                line_update.invoice_line_id: line_update for line_update in line_updates
            }
            invoice_lines_by_id = {line.invoice_line_id: line for line in invoice.lines}
            unknown_line_ids = set(line_updates_by_id) - set(invoice_lines_by_id)
            if unknown_line_ids:
                raise VendorInvoiceServiceError(
                    "One or more invoice lines could not be found for this invoice.",
                    status_code=400,
                )

        validated_files = self._validate_invoice_files(files)
        if validated_files:
            if self._storage_service is None or not self._storage_service.has_vendor_invoice_storage:
                raise VendorInvoiceServiceError(
                    "Vendor invoice file storage is not configured.",
                    status_code=503,
                )

        uploaded_files: list[StoredFile] = []
        try:
            if replacement_lines is not None:
                for existing_line in list(invoice.lines):
                    self._db.delete(existing_line)
                self._db.flush()

                new_db_lines: list[VendorInvoiceLine] = []
                for rep_line in replacement_lines:
                    line_amount = self._quantize_amount(rep_line.hours_billed * rep_line.pay_rate)
                    new_db_line = VendorInvoiceLine(
                        invoice_id=invoice.invoice_id,
                        qb_po_line_id=rep_line.qb_po_line_id,
                        worker_id=rep_line.worker_id,
                        candidate_name_snapshot=self._normalize_optional_string(
                            rep_line.candidate_name_snapshot
                        ),
                        week_start=rep_line.week_start,
                        week_end=rep_line.week_end,
                        hours_billed=rep_line.hours_billed,
                        pay_rate=rep_line.pay_rate,
                        line_amount=line_amount,
                        match_status=MatchStatus.MATCHED,
                    )
                    self._db.add(new_db_line)
                    new_db_lines.append(new_db_line)
                self._db.flush()

                total_amount = sum(
                    (self._quantize_amount(line.line_amount) for line in new_db_lines),
                    start=Decimal("0.00"),
                )
                if total_amount <= Decimal("0.00"):
                    raise VendorInvoiceServiceError(
                        "Invoice total must be greater than zero.",
                        status_code=400,
                    )

                remaining_lines = new_db_lines
                invoice.invoice_month = invoice_month.replace(day=1)  # type: ignore[union-attr]
            else:
                for existing_line in list(invoice.lines):
                    update = line_updates_by_id.get(existing_line.invoice_line_id)
                    if update is None:
                        continue
                    updated_hours = self._quantize_amount(update.hours_billed)
                    if updated_hours <= Decimal("0.00"):
                        self._db.delete(existing_line)
                        continue
                    existing_line.hours_billed = updated_hours
                    existing_line.line_amount = self._quantize_amount(
                        updated_hours * existing_line.pay_rate
                    )
                    existing_line.match_status = MatchStatus.MATCHED
                    existing_line.match_reason_code = None

                self._db.flush()
                remaining_lines = (
                    self._db.query(VendorInvoiceLine)
                    .filter(VendorInvoiceLine.invoice_id == invoice.invoice_id)
                    .order_by(VendorInvoiceLine.week_start.asc())
                    .all()
                )
                if not remaining_lines:
                    raise VendorInvoiceServiceError(
                        "At least one invoice line with hours greater than zero is required.",
                        status_code=400,
                    )
                total_amount = sum(
                    (self._quantize_amount(line.line_amount) for line in remaining_lines),
                    start=Decimal("0.00"),
                )

            invoice.lines = remaining_lines
            invoice.vendor_invoice_number = normalized_invoice_number
            invoice.total_amount = total_amount
            invoice.status = VendorInvoiceStatus.SUBMITTED
            invoice.validated_at = None
            invoice.approved_at = None
            invoice.qb_bill_id = None
            invoice.submitted_by_user_id = current_vendor_user.user_id
            invoice.submitted_at = datetime.now(UTC)

            self._store_invoice_files(
                invoice=invoice,
                current_vendor_user=current_vendor_user,
                files=validated_files,
                uploaded_files=uploaded_files,
            )
            self.record_invoice_lifecycle_event(
                invoice_id=invoice.invoice_id,
                event_type="INVOICE_RESUBMITTED",
                event_at=invoice.submitted_at,
                actor_type="VENDOR",
                internal_title="Invoice re-submitted",
                internal_detail="The vendor corrected the invoice and submitted it again.",
                vendor_title="Invoice re-submitted",
                vendor_detail="Your corrected invoice was submitted again and re-entered validation.",
            )

            self._db.commit()
            self._db.refresh(invoice)
        except StorageServiceError as exc:
            self._db.rollback()
            self._cleanup_uploaded_files(uploaded_files)
            raise VendorInvoiceServiceError(exc.detail, status_code=502) from exc
        except Exception:
            self._db.rollback()
            self._cleanup_uploaded_files(uploaded_files)
            raise

        linked_ticket = self._find_latest_invoice_ticket(invoice_id=invoice.invoice_id)
        return VendorInvoiceCorrectionResponse(
            invoice_id=invoice.invoice_id,
            vendor_invoice_number=invoice.vendor_invoice_number,
            status=invoice.status.value,
            total_amount=invoice.total_amount,
            linked_ticket_id=linked_ticket.ticket_id if linked_ticket is not None else None,
            linked_ticket_number=(
                linked_ticket.ticket_number if linked_ticket is not None else None
            ),
        )

    def list_invoiced_periods_for_worker(
        self,
        *,
        vendor_id: UUID,
        worker_id: UUID,
    ) -> WorkerInvoicedPeriodsResponse:
        invoice_months = (
            self._db.query(VendorInvoice.invoice_month)
            .join(VendorInvoiceLine, VendorInvoiceLine.invoice_id == VendorInvoice.invoice_id)
            .filter(
                VendorInvoice.vendor_id == vendor_id,
                VendorInvoiceLine.worker_id == worker_id,
                VendorInvoice.status.in_(self._billing_period_blocking_invoice_statuses()),
            )
            .distinct()
            .order_by(VendorInvoice.invoice_month.asc())
            .all()
        )

        return WorkerInvoicedPeriodsResponse(
            worker_id=worker_id,
            invoiced_periods=[
                invoice_month.strftime("%Y-%m")
                for (invoice_month,) in invoice_months
                if invoice_month is not None
            ],
        )

    def get_axiom_bill_detail(
        self,
        *,
        qb_bill_id: str,
    ) -> AxiomBillDetailResponse:
        bill = (
            self._db.query(QuickbooksBill)
            .options(
                joinedload(QuickbooksBill.invoice).joinedload(VendorInvoice.vendor),
                joinedload(QuickbooksBill.lines),
            )
            .filter(QuickbooksBill.qb_bill_id == qb_bill_id)
            .first()
        )
        if bill is None:
            raise VendorInvoiceServiceError(
                "QuickBooks bill not found.",
                status_code=404,
            )

        invoice = bill.invoice
        vendor = invoice.vendor if invoice is not None else bill.vendor
        invoice_status = invoice.status.value if invoice is not None else VendorInvoiceStatus.QB_CREATED.value

        return AxiomBillDetailResponse(
            qb_bill_id=bill.qb_bill_id,
            invoice_id=invoice.invoice_id if invoice is not None else None,
            vendor_invoice_number=invoice.vendor_invoice_number if invoice is not None else None,
            vendor_name=(
                vendor.vendor_name or vendor.qb_company_name or vendor.qb_display_name
                if vendor is not None
                else None
            ),
            doc_number=bill.doc_number,
            status=invoice_status,
            txn_date=self._to_datetime(bill.txn_date),
            due_date=self._to_datetime(bill.due_date),
            total_amount=bill.total_amount,
            qb_total_tax=bill.qb_total_tax,
            balance_amount=bill.balance_amount,
            currency_code=bill.currency_code,
            private_note=bill.private_note,
            memo=bill.memo,
            qb_environment=bill.qb_environment,
            qb_created_at=bill.qb_created_at,
            qb_last_updated_at=bill.qb_last_updated_at,
            line_count=len(bill.lines),
            lines=[
                AxiomBillDetailLineItem(
                    qb_bill_line_id=line.qb_bill_line_id,
                    candidate_name=line.candidate_name_snapshot,
                    week_start=self._to_datetime(line.week_start),
                    week_end=self._to_datetime(line.week_end),
                    hours_billed=line.hours_billed,
                    pay_rate=line.pay_rate,
                    line_amount=line.line_amount,
                    qb_po_line_id=line.qb_po_line_id,
                    description=line.qb_description,
                )
                for line in sorted(
                    bill.lines,
                    key=lambda line: (
                        line.qb_line_num if line.qb_line_num is not None else 0,
                        str(line.qb_bill_line_id),
                    ),
                )
            ],
        )

    def list_axiom_bills(self) -> AxiomBillListResponse:
        bills = (
            self._db.query(QuickbooksBill)
            .options(
                joinedload(QuickbooksBill.invoice).joinedload(VendorInvoice.vendor),
                joinedload(QuickbooksBill.lines),
            )
            .order_by(
                QuickbooksBill.txn_date.desc().nullslast(),
                QuickbooksBill.qb_last_updated_at.desc().nullslast(),
                QuickbooksBill.qb_bill_id.desc(),
            )
            .all()
        )

        return AxiomBillListResponse(
            bills=[
                AxiomBillListItem(
                    qb_bill_id=bill.qb_bill_id,
                    invoice_id=bill.invoice.invoice_id if bill.invoice is not None else None,
                    vendor_invoice_number=(
                        bill.invoice.vendor_invoice_number if bill.invoice is not None else None
                    ),
                    vendor_name=(
                        (
                            bill.invoice.vendor.vendor_name
                            or bill.invoice.vendor.qb_company_name
                            or bill.invoice.vendor.qb_display_name
                        )
                        if bill.invoice is not None and bill.invoice.vendor is not None
                        else (
                            bill.vendor.vendor_name
                            or bill.vendor.qb_company_name
                            or bill.vendor.qb_display_name
                            if bill.vendor is not None
                            else None
                        )
                    ),
                    doc_number=bill.doc_number,
                    status=(
                        bill.invoice.status.value
                        if bill.invoice is not None
                        else VendorInvoiceStatus.QB_CREATED.value
                    ),
                    txn_date=self._to_datetime(bill.txn_date),
                    total_amount=bill.total_amount,
                    balance_amount=bill.balance_amount,
                    currency_code=bill.currency_code,
                    line_count=len(bill.lines),
                    qb_environment=bill.qb_environment,
                    payment_status=self._derive_bill_payment_status(bill),
                    due_date=self._to_datetime(bill.due_date),
                )
                for bill in bills
            ]
        )

    def list_vendor_workers(self, *, vendor_id: UUID) -> VendorWorkerListResponse:
        workers = (
            self._db.query(Worker)
            .filter(Worker.vendor_id == vendor_id)
            .order_by(Worker.display_name.asc())
            .all()
        )
        return VendorWorkerListResponse(
            workers=[
                VendorWorkerItem(
                    worker_id=worker.worker_id,
                    external_worker_id=worker.external_worker_id,
                    display_name=worker.display_name,
                    default_pay_rate=worker.default_pay_rate,
                    currency_code=worker.currency_code,
                )
                for worker in workers
            ]
        )

    def list_available_billing_periods_for_worker(
        self,
        *,
        vendor_id: UUID,
        worker_id: UUID,
        billing_frequency: VendorBillingFrequency = VendorBillingFrequency.MONTHLY,
    ) -> VendorBillingPeriodListResponse:
        periods = self._get_selectable_billing_periods_for_worker(
            vendor_id=vendor_id,
            worker_id=worker_id,
            billing_frequency=billing_frequency,
        )
        return VendorBillingPeriodListResponse(
            periods=[
                VendorBillingPeriodItem(
                    billing_period_id=period.billing_period_id,
                    billing_frequency=period.billing_frequency.value,
                    period_label=period.period_label,
                    period_year=period.period_year,
                    period_sequence=period.period_sequence,
                    period_start=self._to_datetime(period.period_start),
                    period_end=self._to_datetime(period.period_end),
                    scheduled_pay_date=self._to_datetime(period.scheduled_pay_date),
                )
                for period in periods
            ]
        )

    def get_billing_period_weeks_for_worker(
        self,
        *,
        vendor_id: UUID,
        worker_id: UUID,
        period_label: str,
        billing_frequency: VendorBillingFrequency = VendorBillingFrequency.MONTHLY,
    ) -> VendorBillingPeriodWeekListResponse:
        worker = self._get_worker_for_vendor(vendor_id=vendor_id, worker_id=worker_id)
        period = next(
            (
                selectable_period
                for selectable_period in self._get_selectable_billing_periods_for_worker(
                    vendor_id=vendor_id,
                    worker_id=worker_id,
                    billing_frequency=billing_frequency,
                )
                if selectable_period.period_label == period_label
            ),
            None,
        )
        if period is None:
            raise VendorInvoiceServiceError(
                "Billing period is not available for invoicing.",
                status_code=409,
            )

        week_rows = self._build_billing_period_weeks(
            worker=worker,
            period=period,
        )

        return VendorBillingPeriodWeekListResponse(
            billing_period_id=period.billing_period_id,
            period_label=period.period_label,
            billing_frequency=period.billing_frequency.value,
            period_start=self._to_datetime(period.period_start),
            period_end=self._to_datetime(period.period_end),
            scheduled_pay_date=self._to_datetime(period.scheduled_pay_date),
            weeks=[
                VendorBillingPeriodWeekItem(
                    id=f"{worker_id}-{period.period_label}-{index}",
                    qb_po_line_id=None,
                    week_start=self._to_datetime(row["week_start"]),
                    week_end=self._to_datetime(row["week_end"]),
                    pay_rate=row["pay_rate"],
                    expected_amount=row["expected_amount"],
                )
                for index, row in enumerate(week_rows, start=1)
            ],
        )

    def get_vendor_invoice_detail(
        self,
        *,
        invoice_id: UUID,
        vendor_id: UUID,
    ) -> VendorInvoiceDetailResponse:
        invoice = (
            self._db.query(VendorInvoice)
            .options(
                joinedload(VendorInvoice.files),
                joinedload(VendorInvoice.lines),
                joinedload(VendorInvoice.quickbooks_bill),
            )
            .filter(
                VendorInvoice.invoice_id == invoice_id,
                VendorInvoice.vendor_id == vendor_id,
            )
            .first()
        )
        if invoice is None:
            raise VendorInvoiceServiceError(
                "Vendor invoice not found.",
                status_code=404,
            )

        linked_ticket = self._find_latest_invoice_ticket(invoice_id=invoice.invoice_id)
        worker_names = self._collect_invoice_worker_names(invoice=invoice)
        total_hours = sum((line.hours_billed for line in invoice.lines), start=Decimal("0.00"))
        active_file_count = sum(1 for file in invoice.files if getattr(file, "is_active", True))

        return VendorInvoiceDetailResponse(
            invoice_id=invoice.invoice_id,
            vendor_invoice_number=invoice.vendor_invoice_number,
            period_label=invoice.invoice_month.strftime("%b %Y") if invoice.invoice_month else None,
            invoice_date=self._to_datetime(invoice.invoice_date),
            submitted_at=invoice.submitted_at,
            validated_at=invoice.validated_at,
            approved_at=invoice.approved_at,
            amount=invoice.total_amount,
            status=invoice.status.value,
            qb_bill_id=invoice.qb_bill_id,
            note=self._build_invoice_note(invoice=invoice),
            line_count=len(invoice.lines),
            worker_names=", ".join(worker_names) if worker_names else None,
            total_hours=total_hours if invoice.lines else None,
            file_count=active_file_count,
            week_range=self._build_invoice_week_range(invoice=invoice),
            linked_ticket_id=linked_ticket.ticket_id if linked_ticket is not None else None,
            linked_ticket_number=(
                linked_ticket.ticket_number if linked_ticket is not None else None
            ),
            linked_ticket_status=(
                linked_ticket.status.value
                if linked_ticket is not None and hasattr(linked_ticket.status, "value")
                else linked_ticket.status
                if linked_ticket is not None
                else None
            ),
            can_resubmit=invoice.status in self._CORRECTABLE_INVOICE_STATUSES,
            payment_timeline=self._build_payment_timeline(invoice=invoice),
            lifecycle_events=self._build_invoice_lifecycle_events(
                invoice=invoice,
                audience=LIFECYCLE_AUDIENCE_VENDOR,
                linked_ticket=linked_ticket,
            ),
            lines=[
                VendorInvoiceDetailLineItem(
                    invoice_line_id=line.invoice_line_id,
                    worker_id=line.worker_id,
                    candidate_name=line.candidate_name_snapshot,
                    week_start=self._to_datetime(line.week_start),
                    week_end=self._to_datetime(line.week_end),
                    hours_billed=line.hours_billed,
                    pay_rate=line.pay_rate,
                    line_amount=line.line_amount,
                    match_status=line.match_status.value,
                    match_reason_code=line.match_reason_code,
                )
                for line in invoice.lines
            ],
        )

    def validate_vendor_invoice(
        self,
        *,
        invoice_id: UUID,
    ) -> VendorInvoiceValidationResponse:
        invoice = (
            self._db.query(VendorInvoice)
            .options(joinedload(VendorInvoice.lines))
            .filter(VendorInvoice.invoice_id == invoice_id)
            .first()
        )
        if invoice is None:
            raise VendorInvoiceServiceError(
                "Vendor invoice not found.",
                status_code=404,
            )
        if not invoice.lines:
            raise VendorInvoiceServiceError(
                "Vendor invoice has no lines to validate.",
                status_code=400,
            )

        worker_ids = {line.worker_id for line in invoice.lines if line.worker_id is not None}
        external_worker_ids = {
            line.external_worker_id
            for line in invoice.lines
            if line.external_worker_id is not None
        }

        po_lines = (
            self._db.query(QuickbooksPurchaseOrderLine)
            .filter(
                QuickbooksPurchaseOrderLine.vendor_id == invoice.vendor_id,
                QuickbooksPurchaseOrderLine.line_status.in_(
                    [
                        PurchaseOrderLineStatus.OPEN,
                        PurchaseOrderLineStatus.PARTIALLY_BILLED,
                    ]
                ),
            )
            .all()
        )

        relevant_po_lines = [
            po_line
            for po_line in po_lines
            if (
                (po_line.worker_id is not None and po_line.worker_id in worker_ids)
                or (
                    po_line.external_worker_id is not None
                    and po_line.external_worker_id in external_worker_ids
                )
            )
        ]

        # Exhausted PO lines (BILLED / CLOSED / CANCELLED) for the same workers.
        # Used to distinguish "no PO exists" from "PO was already fully invoiced."
        exhausted_po_lines = [
            po_line
            for po_line in (
                self._db.query(QuickbooksPurchaseOrderLine)
                .filter(
                    QuickbooksPurchaseOrderLine.vendor_id == invoice.vendor_id,
                    ~QuickbooksPurchaseOrderLine.line_status.in_(
                        [
                            PurchaseOrderLineStatus.OPEN,
                            PurchaseOrderLineStatus.PARTIALLY_BILLED,
                        ]
                    ),
                    QuickbooksPurchaseOrderLine.week_start.isnot(None),
                    QuickbooksPurchaseOrderLine.week_end.isnot(None),
                )
                .all()
            )
            if (
                (po_line.worker_id is not None and po_line.worker_id in worker_ids)
                or (
                    po_line.external_worker_id is not None
                    and po_line.external_worker_id in external_worker_ids
                )
            )
        ]
        exhausted_po_lines_by_id = {p.qb_po_line_id: p for p in exhausted_po_lines}

        po_lines_by_id = {po_line.qb_po_line_id: po_line for po_line in relevant_po_lines}
        duplicate_po_line_ids = {
            row.qb_po_line_id
            for row in (
                self._db.query(VendorInvoiceLine)
                .join(VendorInvoice, VendorInvoice.invoice_id == VendorInvoiceLine.invoice_id)
                .filter(
                    VendorInvoice.invoice_id != invoice.invoice_id,
                    VendorInvoice.vendor_id == invoice.vendor_id,
                    VendorInvoice.status.in_(self._po_blocking_invoice_statuses()),
                    VendorInvoiceLine.qb_po_line_id.isnot(None),
                )
                .all()
            )
            if row.qb_po_line_id is not None
        }
        duplicate_period_targets = self._get_duplicate_invoice_targets(
            invoice_id=invoice.invoice_id,
            vendor_id=invoice.vendor_id,
            invoice_month=invoice.invoice_month,
        )
        duplicate_invoice_number_targets = self._get_duplicate_invoice_targets(
            invoice_id=invoice.invoice_id,
            vendor_id=invoice.vendor_id,
            invoice_month=None,
            invoice_number=invoice.vendor_invoice_number,
        )

        results: list[VendorInvoiceValidationLineResult] = []
        matched_line_count = 0
        exception_line_count = 0
        validation_timestamp = datetime.now(UTC)

        for line in invoice.lines:
            candidate_po_line = self._find_matching_po_line(
                line=line,
                po_lines_by_id=po_lines_by_id,
                po_lines=relevant_po_lines,
            )
            duplicate_reason_code = (
                self._derive_duplicate_invoice_reason_code(
                    line=line,
                    duplicate_period_targets=duplicate_period_targets,
                    duplicate_invoice_number_targets=duplicate_invoice_number_targets,
                )
                if candidate_po_line is not None
                else None
            )
            if duplicate_reason_code is not None:
                match_status = MatchStatus.DUPLICATE
                reason_code = duplicate_reason_code
            else:
                match_status, reason_code = self._evaluate_invoice_line_match(
                    line=line,
                    po_line=candidate_po_line,
                    duplicate_po_line_ids=duplicate_po_line_ids,
                )
                # If no open PO line matched, check whether an exhausted (BILLED/CLOSED)
                # PO line exists for the same worker and week.  If it does the period was
                # already invoiced, which is a different problem from "no PO at all".
                if reason_code == "NO_MATCHING_PO_LINE":
                    exhausted_match = self._find_matching_po_line(
                        line=line,
                        po_lines_by_id=exhausted_po_lines_by_id,
                        po_lines=exhausted_po_lines,
                    )
                    if exhausted_match is not None:
                        candidate_po_line = exhausted_match
                        match_status = MatchStatus.DUPLICATE
                        reason_code = "PO_LINE_ALREADY_INVOICED"

            line.qb_po_line_id = candidate_po_line.qb_po_line_id if candidate_po_line else None
            line.match_status = match_status
            line.match_reason_code = reason_code

            if match_status == MatchStatus.MATCHED:
                matched_line_count += 1
            else:
                exception_line_count += 1

            results.append(
                VendorInvoiceValidationLineResult(
                    invoice_line_id=line.invoice_line_id,
                    qb_po_line_id=line.qb_po_line_id,
                    match_status=match_status.value,
                    match_reason_code=reason_code,
                )
            )

        invoice.validated_at = validation_timestamp
        invoice.status = (
            VendorInvoiceStatus.VALIDATED
            if exception_line_count == 0
            else VendorInvoiceStatus.EXCEPTION
        )
        if exception_line_count == 0:
            self.record_invoice_lifecycle_event(
                invoice_id=invoice.invoice_id,
                event_type="INVOICE_VALIDATED",
                event_at=validation_timestamp,
                actor_type="SYSTEM",
                internal_title="Invoice validated",
                internal_detail="Validation completed successfully and the invoice is ready for internal approval.",
                vendor_title="Invoice validated",
                vendor_detail="Validation completed successfully and your invoice is now under review.",
            )
        else:
            self.record_invoice_lifecycle_event(
                invoice_id=invoice.invoice_id,
                event_type="INVOICE_VALIDATION_ISSUES_FOUND",
                event_at=validation_timestamp,
                actor_type="SYSTEM",
                internal_title="Validation found issues",
                internal_detail=f"Validation completed with {exception_line_count} exception(s) requiring review.",
                vendor_title="Validation found issues",
                vendor_detail="Validation found one or more issues that need review before the invoice can proceed.",
                metadata={"exception_line_count": exception_line_count},
            )
        self._db.commit()

        return VendorInvoiceValidationResponse(
            invoice_id=invoice.invoice_id,
            status=invoice.status.value,
            validated_at=invoice.validated_at,
            matched_line_count=matched_line_count,
            exception_line_count=exception_line_count,
            lines=results,
        )

    def approve_exception_line(
        self,
        *,
        invoice_id: UUID,
        invoice_line_id: UUID,
        note: str | None = None,
    ) -> AxiomInvoiceLineApproveResponse:
        invoice = (
            self._db.query(VendorInvoice)
            .options(joinedload(VendorInvoice.lines))
            .filter(VendorInvoice.invoice_id == invoice_id)
            .first()
        )
        if invoice is None:
            raise VendorInvoiceServiceError(
                "Vendor invoice not found.",
                status_code=404,
            )

        line = next(
            (candidate for candidate in invoice.lines if candidate.invoice_line_id == invoice_line_id),
            None,
        )
        if line is None:
            raise VendorInvoiceServiceError(
                "Invoice line not found.",
                status_code=404,
            )
        if invoice.status in {
            VendorInvoiceStatus.QB_CREATED,
            VendorInvoiceStatus.PARTIALLY_PAID,
            VendorInvoiceStatus.PAID,
            VendorInvoiceStatus.CLOSED,
        }:
            raise VendorInvoiceServiceError(
                "Processed invoices can no longer be edited in review.",
                status_code=409,
            )

        if line.match_status == MatchStatus.MATCHED:
            line.notes = self._normalize_optional_string(note) or line.notes
        else:
            line.match_status = MatchStatus.EXCEPTION_APPROVED
            line.notes = self._normalize_optional_string(note)

        if all(
            candidate.match_status in {MatchStatus.MATCHED, MatchStatus.EXCEPTION_APPROVED}
            for candidate in invoice.lines
        ):
            invoice.status = VendorInvoiceStatus.VALIDATED
        self.record_invoice_lifecycle_event(
            invoice_id=invoice.invoice_id,
            event_type="EXCEPTION_LINE_APPROVED",
            actor_type="AXIOM",
            internal_title="Exception line approved",
            internal_detail="An invoice exception line was manually approved during review.",
            metadata={"invoice_line_id": str(line.invoice_line_id)},
        )

        self._db.commit()
        self._db.refresh(invoice)
        self._db.refresh(line)

        return AxiomInvoiceLineApproveResponse(
            invoice_id=invoice.invoice_id,
            invoice_line_id=line.invoice_line_id,
            invoice_status=invoice.status.value,
            match_status=line.match_status.value,
            match_reason_code=line.match_reason_code,
            notes=line.notes,
        )

    def create_axiom_invoice_ticket(
        self,
        *,
        invoice_id: UUID,
        current_internal_user: InternalUser,
        message_text: str,
        invoice_status: VendorInvoiceStatus,
    ) -> AxiomInvoiceTicketCreateResponse:
        if invoice_status not in {
            VendorInvoiceStatus.CORRECTION_NEEDED,
            VendorInvoiceStatus.REJECTED,
        }:
            raise VendorInvoiceServiceError(
                "Unsupported invoice ticket transition.",
                status_code=400,
            )

        invoice = (
            self._db.query(VendorInvoice)
            .options(joinedload(VendorInvoice.lines))
            .filter(VendorInvoice.invoice_id == invoice_id)
            .first()
        )
        if invoice is None:
            raise VendorInvoiceServiceError(
                "Vendor invoice not found.",
                status_code=404,
            )
        if invoice.status in {
            VendorInvoiceStatus.QB_CREATED,
            VendorInvoiceStatus.PARTIALLY_PAID,
            VendorInvoiceStatus.PAID,
            VendorInvoiceStatus.CLOSED,
        }:
            raise VendorInvoiceServiceError(
                "Processed invoices can no longer be moved back to ticket review.",
                status_code=409,
            )

        normalized_message = self._normalize_optional_string(message_text)
        if normalized_message is None:
            raise VendorInvoiceServiceError(
                "A vendor-visible ticket message is required.",
                status_code=400,
            )

        ticket = self._upsert_axiom_invoice_ticket(
            invoice=invoice,
            current_internal_user=current_internal_user,
            invoice_status=invoice_status,
            message_text=normalized_message,
        )
        invoice.status = invoice_status
        if invoice_status == VendorInvoiceStatus.REJECTED:
            self.record_invoice_lifecycle_event(
                invoice_id=invoice.invoice_id,
                event_type="INVOICE_REJECTED",
                actor_type="AXIOM",
                internal_title="Invoice rejected",
                internal_detail="Axiom rejected the invoice and opened a vendor-visible issue ticket.",
                vendor_title="Invoice rejected",
                vendor_detail="Your invoice was rejected. Review the ticket details and submit a corrected invoice if needed.",
            )
        else:
            self.record_invoice_lifecycle_event(
                invoice_id=invoice.invoice_id,
                event_type="INVOICE_CORRECTION_REQUESTED",
                actor_type="AXIOM",
                internal_title="Correction requested",
                internal_detail="Axiom requested corrections and opened a vendor-visible issue ticket.",
                vendor_title="Correction requested",
                vendor_detail="A correction was requested for this invoice. Review the ticket details and re-submit the invoice.",
            )

        self._db.commit()
        self._db.refresh(invoice)
        self._db.refresh(ticket)

        return AxiomInvoiceTicketCreateResponse(
            invoice_id=invoice.invoice_id,
            invoice_status=invoice.status.value,
            ticket_id=ticket.ticket_id,
            ticket_number=ticket.ticket_number,
            ticket_status=ticket.status.value if hasattr(ticket.status, "value") else str(ticket.status),
        )

    def list_vendor_invoice_statuses(
        self,
        *,
        vendor_id: UUID,
    ) -> VendorInvoiceStatusListResponse:
        # Prefer portal-native invoice rows when available so the vendor screens can
        # reflect the full workflow, not just synced QuickBooks payment state.
        if hasattr(self._db, "execute"):
            invoice_rows = self._db.execute(
                text(
                    """
                    select
                        vi.invoice_id::text as invoice_id,
                        coalesce(vi.vendor_invoice_number, vi.invoice_id::text) as vendor_invoice_number,
                        to_char(vi.invoice_month::date, 'Mon YYYY') as period_label,
                        vi.invoice_date,
                        vi.submitted_at,
                        vi.total_amount as amount,
                        vi.status::text as status,
                        vi.qb_bill_id,
                        vp.released_total as released_amount,
                        vp.paid_total as paid_amount,
                        case
                            when vi.status::text in ('EXCEPTION', 'REJECTED', 'CORRECTION_NEEDED')
                                then string_agg(distinct coalesce(vil.match_reason_code::text, vil.match_status::text), ', ')
                            when vi.status::text in ('PARTIALLY_PAID', 'PAID')
                                then case
                                    when coalesce(vp.paid_total, 0) > 0
                                        then 'Paid ' || trim(to_char(vp.paid_total, 'FM999999999999990.00'))
                                    else null
                                end
                            else null
                        end as note,
                        count(vil.invoice_line_id) as line_count,
                        string_agg(distinct vil.candidate_name_snapshot, ', '
                            order by vil.candidate_name_snapshot
                        ) filter (where vil.candidate_name_snapshot is not null) as worker_names,
                        sum(vil.hours_billed) as total_hours,
                        coalesce(fc.file_count, 0) as file_count,
                        case
                            when min(vil.week_start) is not null and max(vil.week_end) is not null
                                then to_char(min(vil.week_start), 'Mon DD') || ' – ' || to_char(max(vil.week_end), 'Mon DD, YYYY')
                            else null
                        end as week_range
                    from vendor_invoices vi
                    left join vw_vendor_invoice_payability vp
                        on vp.invoice_id = vi.invoice_id
                    left join vendor_invoice_lines vil
                        on vil.invoice_id = vi.invoice_id
                    left join lateral (
                        select count(*) as file_count
                        from vendor_invoice_files vif
                        where vif.invoice_id = vi.invoice_id
                          and vif.is_active = true
                    ) fc on true
                    where vi.vendor_id = :vendor_id
                    group by
                        vi.invoice_id,
                        vi.vendor_invoice_number,
                        vi.invoice_month,
                        vi.invoice_date,
                        vi.submitted_at,
                        vi.total_amount,
                        vi.status,
                        vi.qb_bill_id,
                        vp.released_total,
                        vp.paid_total,
                        vi.created_at,
                        fc.file_count
                    order by coalesce(vi.submitted_at, vi.invoice_date, vi.created_at) desc
                    """
                ),
                {"vendor_id": vendor_id},
            ).mappings().all()

            if invoice_rows:
                latest_tickets = self._get_latest_invoice_tickets(
                    invoice_ids=[row["invoice_id"] for row in invoice_rows]
                )
                return VendorInvoiceStatusListResponse(
                    invoices=[
                        VendorInvoiceStatusItem(
                            invoice_id=row["invoice_id"],
                            vendor_invoice_number=row["vendor_invoice_number"],
                            period_label=row["period_label"],
                            invoice_date=self._to_datetime(row["invoice_date"]),
                            submitted_at=self._to_datetime(row["submitted_at"]),
                            amount=row["amount"],
                            status=row["status"],
                            qb_bill_id=row["qb_bill_id"],
                            released_amount=row["released_amount"],
                            paid_amount=row["paid_amount"],
                            note=row["note"],
                            line_count=row["line_count"],
                            worker_names=row["worker_names"],
                            total_hours=row["total_hours"],
                            file_count=row["file_count"],
                            week_range=row["week_range"],
                            linked_ticket_id=(
                                str(latest_tickets[row["invoice_id"]].ticket_id)
                                if row["invoice_id"] in latest_tickets
                                else None
                            ),
                            linked_ticket_number=(
                                latest_tickets[row["invoice_id"]].ticket_number
                                if row["invoice_id"] in latest_tickets
                                else None
                            ),
                            linked_ticket_status=(
                                latest_tickets[row["invoice_id"]].status.value
                                if row["invoice_id"] in latest_tickets
                                and hasattr(latest_tickets[row["invoice_id"]].status, "value")
                                else latest_tickets[row["invoice_id"]].status
                                if row["invoice_id"] in latest_tickets
                                else None
                            ),
                        )
                        for row in invoice_rows
                    ]
                )

        # Primary scope key is internal vendor_id from the authenticated vendor user.
        # This is resolved during Bill sync using VendorRef.value -> vendors.qb_vendor_id -> vendors.vendor_id.
        bills = (
            self._db.query(QuickbooksBill)
            .filter(QuickbooksBill.vendor_id == vendor_id)
            .all()
        )
        if not bills:
            return VendorInvoiceStatusListResponse(invoices=[])

        bill_ids = [bill.qb_bill_id for bill in bills]
        links = (
            self._db.query(QuickbooksBillPaymentLink)
            .join(
                QuickbooksBillPayment,
                QuickbooksBillPayment.qb_bill_payment_id
                == QuickbooksBillPaymentLink.qb_bill_payment_id,
            )
            .filter(
                or_(
                    QuickbooksBillPaymentLink.qb_bill_id.in_(bill_ids),
                    QuickbooksBillPaymentLink.linked_txn_id.in_(bill_ids),
                ),
                # BillPayment links are supporting evidence only.
                # Ignore links tied to an explicitly different vendor to fail closed.
                or_(
                    QuickbooksBillPayment.vendor_id == vendor_id,
                    QuickbooksBillPayment.vendor_id.is_(None),
                ),
            )
            .all()
        )
        bill_ids_with_payment_links = self._collect_linked_bill_ids(
            bill_ids=set(bill_ids),
            links=links,
        )

        sorted_bills = sorted(
            bills,
            key=lambda bill: (
                self._date_to_datetime_utc(bill.txn_date),
                bill.qb_created_at or datetime(1970, 1, 1, tzinfo=UTC),
                bill.qb_last_updated_at or datetime(1970, 1, 1, tzinfo=UTC),
                bill.created_at or datetime(1970, 1, 1, tzinfo=UTC),
            ),
            reverse=True,
        )

        invoices = [
            VendorInvoiceStatusItem(
                invoice_id=self._derive_invoice_id(bill),
                vendor_invoice_number=self._derive_invoice_id(bill),
                period_label=self._derive_period_label(bill),
                invoice_date=self._date_to_datetime_utc(bill.txn_date),
                submitted_at=self._derive_submitted_at(bill),
                amount=bill.total_amount,
                status=self._map_vendor_status(
                    self._derive_raw_payment_status(
                        balance_amount=bill.balance_amount,
                        total_amount=bill.total_amount,
                        has_payment_link=bill.qb_bill_id in bill_ids_with_payment_links,
                    )
                ),
                note=self._derive_vendor_note(bill),
            )
            for bill in sorted_bills
        ]
        return VendorInvoiceStatusListResponse(invoices=invoices)

    def list_vendor_open_weeks(
        self,
        *,
        vendor_id: UUID,
    ) -> VendorOpenWeekListResponse:
        consumed_po_line_ids = self._get_active_invoice_po_line_ids(vendor_id=vendor_id)
        rows = self._db.execute(
            text(
                """
                select
                    ow.qb_po_line_id,
                    ow.qb_po_id,
                    ow.po_number,
                    ow.assignment_id,
                    ow.worker_id,
                    ow.client_id,
                    ow.candidate_name_snapshot as candidate_name,
                    c.client_name,
                    ow.week_start,
                    ow.week_end,
                    ow.hours_authorized,
                    ow.pay_rate,
                    ow.expected_amount,
                    ow.billed_amount,
                    ow.remaining_amount,
                    ow.line_status::text as line_status
                from vw_open_weeks_to_bill ow
                left join clients c
                    on c.client_id = ow.client_id
                where ow.vendor_id = :vendor_id
                  and ow.line_status in ('OPEN', 'PARTIALLY_BILLED')
                  and ow.week_start is not null
                  and ow.week_end is not null
                  and coalesce(ow.hours_authorized, 0) > 0
                  and coalesce(ow.pay_rate, 0) > 0
                  and coalesce(ow.remaining_amount, ow.expected_amount, 0) > 0
                order by ow.week_end desc nulls last, ow.po_number nulls last, ow.qb_po_line_id
                """
            ),
            {"vendor_id": vendor_id},
        ).mappings().all()

        return VendorOpenWeekListResponse(
            open_weeks=[
                VendorOpenWeekItem(
                    qb_po_line_id=row["qb_po_line_id"],
                    qb_po_id=row["qb_po_id"],
                    po_number=row["po_number"],
                    assignment_id=row["assignment_id"],
                    worker_id=row["worker_id"],
                    client_id=row["client_id"],
                    candidate_name=row["candidate_name"],
                    client_name=row["client_name"],
                    week_start=self._to_datetime(row["week_start"]),
                    week_end=self._to_datetime(row["week_end"]),
                    hours_authorized=row["hours_authorized"],
                    pay_rate=row["pay_rate"],
                    expected_amount=row["expected_amount"],
                    billed_amount=row["billed_amount"],
                    remaining_amount=row["remaining_amount"],
                    line_status=row["line_status"],
                )
                for row in rows
                if row["qb_po_line_id"] not in consumed_po_line_ids
            ]
        )

    def list_vendor_notifications(
        self,
        *,
        vendor_user_id: UUID,
    ) -> VendorNotificationListResponse:
        rows = self._db.execute(
            text(
                """
                select
                    n.notification_id,
                    n.notification_type::text as notification_type,
                    n.entity_type,
                    n.entity_id::text as entity_id,
                    n.is_read,
                    n.created_at,
                    case
                        when n.entity_type = 'compliance_document'
                            then '/vendor/compliance-documents'
                        else null
                    end as route_path,
                    case
                        when n.notification_type::text = 'TICKET_REPLY'
                            then 'Ticket reply received'
                        when n.notification_type::text = 'TICKET_STATUS_CHANGED'
                            then case
                                when t.status::text = 'CLOSED' then 'Ticket closed'
                                when t.status::text in ('WAITING_ON_VENDOR', 'RESOLVED') then 'Ticket reminder'
                                else 'Ticket status changed'
                            end
                        when n.notification_type::text = 'INVOICE_STATUS_CHANGED'
                            then 'Invoice status updated'
                        when n.notification_type::text = 'INVOICE_REJECTED'
                            then 'Invoice requires correction'
                        when n.notification_type::text = 'INVOICE_APPROVED'
                            then 'Invoice approved'
                        when n.notification_type::text = 'PAYMENT_RELEASED'
                            then 'Payment released'
                        when n.notification_type::text = 'PAYMENT_POSTED'
                            then 'Payment posted'
                        when n.notification_type::text = 'COMPLIANCE_DOCUMENT_APPROVED'
                            then 'Compliance document approved'
                        when n.notification_type::text = 'COMPLIANCE_DOCUMENT_REJECTED'
                            then 'Compliance document rejected'
                        when n.notification_type::text = 'COMPLIANCE_DOCUMENT_EXPIRING'
                            then 'Compliance document expiring soon'
                        when n.notification_type::text = 'COMPLIANCE_DOCUMENT_EXPIRED'
                            then 'Compliance document expired'
                        else replace(initcap(replace(n.notification_type::text, '_', ' ')), '_', ' ')
                    end as title,
                    case
                        when n.entity_type = 'ticket' and t.ticket_number is not null
                            then t.ticket_number || ' - ' || t.subject
                        when n.entity_type = 'invoice' and vi.vendor_invoice_number is not null
                            then vi.vendor_invoice_number || ' - ' || vi.status::text
                        when n.entity_type = 'compliance_document' and vcd.document_id is not null
                            then case
                                when n.notification_type::text = 'COMPLIANCE_DOCUMENT_REJECTED'
                                    then vcd.label || coalesce(' - ' || vcdv.rejection_reason, '')
                                else vcd.label || ' - ' || vcd.status::text
                            end
                        else coalesce(n.entity_type, 'Activity') || ' update'
                    end as detail
                from notifications n
                left join tickets t
                    on n.entity_type = 'ticket'
                   and t.ticket_id::text = n.entity_id::text
                left join vendor_invoices vi
                    on n.entity_type = 'invoice'
                   and vi.invoice_id::text = n.entity_id::text
                left join vendor_compliance_documents vcd
                    on n.entity_type = 'compliance_document'
                   and vcd.document_id::text = n.entity_id::text
                left join lateral (
                    select rejection_reason
                    from vendor_compliance_document_versions
                    where document_id = vcd.document_id
                      and rejection_reason is not null
                      and reviewed_at <= n.created_at
                    order by reviewed_at desc, version_no desc
                    limit 1
                ) vcdv on true
                where n.user_type = 'VENDOR'
                  and n.user_id = :vendor_user_id
                order by n.created_at desc
                limit 20
                """
            ),
            {"vendor_user_id": vendor_user_id},
        ).mappings().all()

        return VendorNotificationListResponse(
            notifications=[
                VendorNotificationItem(
                    notification_id=row["notification_id"],
                    notification_type=row["notification_type"],
                    entity_type=row["entity_type"],
                    entity_id=row["entity_id"],
                    route_path=row["route_path"],
                    title=row["title"],
                    detail=row["detail"],
                    is_read=row["is_read"],
                    created_at=row["created_at"],
                )
                for row in rows
            ]
        )

    def list_internal_notifications(
        self,
        *,
        internal_user_id: UUID,
    ) -> VendorNotificationListResponse:
        rows = self._db.execute(
            text(
                """
                select
                    n.notification_id,
                    n.notification_type::text as notification_type,
                    n.entity_type,
                    n.entity_id::text as entity_id,
                    n.is_read,
                    n.created_at,
                    case
                        when n.entity_type = 'compliance_document' and vcd.vendor_id is not null
                            then '/axiom/vendors/' || vcd.vendor_id::text || '?tab=compliance'
                        else null
                    end as route_path,
                    case
                        when n.notification_type::text = 'TICKET_REPLY'
                            then 'New vendor message'
                        when n.notification_type::text = 'TICKET_STATUS_CHANGED'
                            then case
                                when t.status::text = 'NEW' then 'New ticket created'
                                when t.status::text = 'CLOSED' then 'Ticket closed'
                                else 'Ticket status changed'
                            end
                        when n.notification_type::text = 'INVOICE_PENDING_REVIEW'
                            then 'Invoice pending review'
                        when n.notification_type::text = 'COMPLIANCE_DOCUMENT_PENDING_REVIEW'
                            then 'Compliance document pending review'
                        when n.notification_type::text = 'COMPLIANCE_DOCUMENT_REPLACEMENT_PENDING_REVIEW'
                            then 'Compliance replacement pending review'
                        else replace(initcap(replace(n.notification_type::text, '_', ' ')), '_', ' ')
                    end as title,
                    case
                        when n.entity_type = 'ticket' and t.ticket_number is not null
                            then t.ticket_number || ' - ' || t.subject
                        when n.entity_type = 'invoice' and vi.vendor_invoice_number is not null
                            then vi.vendor_invoice_number || ' - ' || vi.status::text
                        when n.entity_type = 'compliance_document' and vcd.document_id is not null
                            then coalesce(v.vendor_name, 'Vendor') || ' - ' || vcd.label
                        else coalesce(n.entity_type, 'Activity') || ' update'
                    end as detail
                from notifications n
                left join tickets t
                    on n.entity_type = 'ticket'
                   and t.ticket_id::text = n.entity_id::text
                left join vendor_invoices vi
                    on n.entity_type = 'invoice'
                   and vi.invoice_id::text = n.entity_id::text
                left join vendor_compliance_documents vcd
                    on n.entity_type = 'compliance_document'
                   and vcd.document_id::text = n.entity_id::text
                left join vendors v
                    on v.vendor_id = vcd.vendor_id
                where n.user_type = 'AXIOM'
                  and n.user_id = :internal_user_id
                order by n.created_at desc
                limit 20
                """
            ),
            {"internal_user_id": internal_user_id},
        ).mappings().all()

        return VendorNotificationListResponse(
            notifications=[
                VendorNotificationItem(
                    notification_id=row["notification_id"],
                    notification_type=row["notification_type"],
                    entity_type=row["entity_type"],
                    entity_id=row["entity_id"],
                    route_path=row["route_path"],
                    title=row["title"],
                    detail=row["detail"],
                    is_read=row["is_read"],
                    created_at=row["created_at"],
                )
                for row in rows
            ]
        )

    def count_internal_unread_notifications(
        self,
        *,
        internal_user_id: UUID,
    ) -> int:
        row = self._db.execute(
            text(
                """
                select count(*) as cnt
                from notifications
                where user_type = 'AXIOM'
                  and user_id = :internal_user_id
                  and is_read = false
                """
            ),
            {"internal_user_id": internal_user_id},
        ).mappings().one()
        return int(row["cnt"])

    def count_internal_unread_invoice_review_notifications(
        self,
        *,
        internal_user_id: UUID,
    ) -> int:
        row = self._db.execute(
            text(
                """
                select count(*) as cnt
                from notifications
                where user_type = 'AXIOM'
                  and user_id = :internal_user_id
                  and is_read = false
                  and notification_type::text = :notification_type
                """
            ),
            {
                "internal_user_id": internal_user_id,
                "notification_type": INVOICE_PENDING_REVIEW_NOTIFICATION_TYPE,
            },
        ).mappings().one()
        return int(row["cnt"])

    def count_internal_unread_compliance_notifications(
        self,
        *,
        internal_user_id: UUID,
    ) -> int:
        row = self._db.execute(
            text(
                """
                select count(*) as cnt
                from notifications
                where user_type = 'AXIOM'
                  and user_id = :internal_user_id
                  and is_read = false
                  and notification_type::text = any(cast(:notification_types as text[]))
                """
            ),
            {
                "internal_user_id": internal_user_id,
                "notification_types": list(COMPLIANCE_NOTIFICATION_TYPES),
            },
        ).mappings().one()
        return int(row["cnt"])

    def count_vendor_unread_compliance_notifications(
        self,
        *,
        vendor_user_id: UUID,
    ) -> int:
        row = self._db.execute(
            text(
                """
                select count(*) as cnt
                from notifications
                where user_type = 'VENDOR'
                  and user_id = :vendor_user_id
                  and is_read = false
                  and notification_type::text = any(cast(:notification_types as text[]))
                """
            ),
            {
                "vendor_user_id": vendor_user_id,
                "notification_types": list(COMPLIANCE_NOTIFICATION_TYPES),
            },
        ).mappings().one()
        return int(row["cnt"])

    def count_vendor_unread_notifications(
        self,
        *,
        vendor_user_id: UUID,
    ) -> int:
        row = self._db.execute(
            text(
                """
                select count(*) as cnt
                from notifications
                where user_type = 'VENDOR'
                  and user_id = :vendor_user_id
                  and is_read = false
                """
            ),
            {"vendor_user_id": vendor_user_id},
        ).mappings().one()
        return int(row["cnt"])

    def mark_vendor_notifications_read(
        self,
        *,
        vendor_user_id: UUID,
        notification_ids: list[UUID] | None = None,
    ) -> int:
        query = """
            update notifications
            set is_read = true
            where user_type = 'VENDOR'
              and user_id = :vendor_user_id
              and is_read = false
        """
        params: dict[str, object] = {"vendor_user_id": vendor_user_id}
        if notification_ids:
            query += " and notification_id = any(cast(:notification_ids as uuid[]))"
            params["notification_ids"] = [str(notification_id) for notification_id in notification_ids]

        result = self._db.execute(text(query), params)
        self._db.commit()
        return int(result.rowcount or 0)

    def mark_internal_notifications_read(
        self,
        *,
        internal_user_id: UUID,
        notification_ids: list[UUID] | None = None,
    ) -> int:
        query = """
            update notifications
            set is_read = true
            where user_type = 'AXIOM'
              and user_id = :internal_user_id
              and is_read = false
        """
        params: dict[str, object] = {"internal_user_id": internal_user_id}
        if notification_ids:
            query += " and notification_id = any(cast(:notification_ids as uuid[]))"
            params["notification_ids"] = [str(notification_id) for notification_id in notification_ids]

        result = self._db.execute(text(query), params)
        self._db.commit()
        return int(result.rowcount or 0)

    def mark_internal_invoice_review_notifications_read(
        self,
        *,
        internal_user_id: UUID,
    ) -> int:
        result = self._db.execute(
            text(
                """
                update notifications
                set is_read = true
                where user_type = 'AXIOM'
                  and user_id = :internal_user_id
                  and is_read = false
                  and notification_type::text = :notification_type
                """
            ),
            {
                "internal_user_id": internal_user_id,
                "notification_type": INVOICE_PENDING_REVIEW_NOTIFICATION_TYPE,
            },
        )
        self._db.commit()
        return int(result.rowcount or 0)

    def list_invoice_files_for_vendor(
        self,
        *,
        invoice_id: UUID,
        vendor_id: UUID,
    ) -> VendorInvoiceFileListResponse:
        invoice = (
            self._db.query(VendorInvoice)
            .filter(
                VendorInvoice.invoice_id == invoice_id,
                VendorInvoice.vendor_id == vendor_id,
            )
            .first()
        )
        if invoice is None:
            raise VendorInvoiceServiceError("Invoice not found.", status_code=404)
        return VendorInvoiceFileListResponse(
            files=[
                VendorInvoiceFileItem(
                    file_id=f.invoice_file_id,
                    file_name=f.file_name,
                    content_type=f.content_type,
                    file_size_bytes=f.file_size_bytes,
                    attachment_type=f.attachment_type.value if hasattr(f.attachment_type, "value") else str(f.attachment_type),
                    uploaded_at=f.uploaded_at,
                )
                for f in invoice.files
                if f.is_active
            ]
        )

    def list_invoice_files_for_axiom(
        self,
        *,
        invoice_id: UUID,
    ) -> VendorInvoiceFileListResponse:
        invoice = (
            self._db.query(VendorInvoice)
            .filter(VendorInvoice.invoice_id == invoice_id)
            .first()
        )
        if invoice is None:
            raise VendorInvoiceServiceError("Invoice not found.", status_code=404)
        return VendorInvoiceFileListResponse(
            files=[
                VendorInvoiceFileItem(
                    file_id=f.invoice_file_id,
                    file_name=f.file_name,
                    content_type=f.content_type,
                    file_size_bytes=f.file_size_bytes,
                    attachment_type=f.attachment_type.value if hasattr(f.attachment_type, "value") else str(f.attachment_type),
                    uploaded_at=f.uploaded_at,
                )
                for f in invoice.files
                if f.is_active
            ]
        )

    def get_invoice_file_for_vendor(
        self,
        *,
        invoice_id: UUID,
        file_id: UUID,
        vendor_id: UUID,
    ) -> VendorInvoiceFile:
        record = (
            self._db.query(VendorInvoiceFile)
            .join(VendorInvoice, VendorInvoiceFile.invoice_id == VendorInvoice.invoice_id)
            .filter(
                VendorInvoiceFile.invoice_file_id == file_id,
                VendorInvoiceFile.invoice_id == invoice_id,
                VendorInvoice.vendor_id == vendor_id,
                VendorInvoiceFile.is_active.is_(True),
            )
            .first()
        )
        if record is None:
            raise VendorInvoiceServiceError("File not found.", status_code=404)
        return record

    def get_invoice_file_for_axiom(
        self,
        *,
        invoice_id: UUID,
        file_id: UUID,
    ) -> VendorInvoiceFile:
        record = (
            self._db.query(VendorInvoiceFile)
            .filter(
                VendorInvoiceFile.invoice_file_id == file_id,
                VendorInvoiceFile.invoice_id == invoice_id,
                VendorInvoiceFile.is_active.is_(True),
            )
            .first()
        )
        if record is None:
            raise VendorInvoiceServiceError("File not found.", status_code=404)
        return record

    def read_invoice_file_bytes(self, *, file: VendorInvoiceFile) -> bytes:
        if not (file.storage_path and file.bucket_name):
            raise VendorInvoiceServiceError("File data is unavailable.", status_code=404)
        if self._storage_service is None:
            raise VendorInvoiceServiceError(
                "File storage is not configured.", status_code=503
            )
        try:
            return self._storage_service.download_attachment(
                bucket_name=file.bucket_name,
                storage_path=file.storage_path,
            )
        except StorageServiceError as exc:
            raise VendorInvoiceServiceError(str(exc), status_code=502) from exc

    def close_invoice_issue_ticket(
        self,
        *,
        invoice_id: UUID,
        resolution_message: str,
    ) -> Ticket | None:
        ticket = self._find_latest_invoice_ticket(invoice_id=invoice_id)
        if ticket is None:
            return None

        current_status = (
            ticket.status.value if hasattr(ticket.status, "value") else str(ticket.status)
        )
        self._append_invoice_ticket_message(
            ticket=ticket,
            message_text=resolution_message,
            is_visible_to_vendor=True,
        )
        if current_status != "CLOSED":
            ticket.status = TicketStatus.CLOSED
        self._db.commit()
        self._db.refresh(ticket)
        return ticket

    def _build_payment_timeline(self, *, invoice: VendorInvoice) -> list[PaymentTimelineStage]:
        """Project the invoice's current status onto the fixed five-stage vendor payment
        timeline (Submitted -> Reviewed -> Approved -> Payment scheduled -> Paid), attaching
        the timestamp each stage occurred at."""
        states = self._payment_timeline_states(invoice.status)

        qb_bill_created_at = None
        if invoice.quickbooks_bill is not None:
            qb_bill_created_at = (
                invoice.quickbooks_bill.qb_created_at or invoice.quickbooks_bill.synced_at
            )
        occurred_at = [
            self._to_datetime(invoice.submitted_at),
            self._to_datetime(invoice.validated_at),
            self._to_datetime(invoice.approved_at),
            self._to_datetime(qb_bill_created_at),
            self._to_datetime(invoice.paid_at),
        ]

        return [
            PaymentTimelineStage(
                key=key,
                label=label,
                state=states[index],
                occurred_at=occurred_at[index],
            )
            for index, (key, label) in enumerate(_PAYMENT_TIMELINE_STAGES)
        ]

    @staticmethod
    def _payment_timeline_states(status: VendorInvoiceStatus) -> list[str]:
        """Return the per-stage state (completed/current/upcoming/blocked) for a status."""
        completed_through, blocked = _PAYMENT_TIMELINE_STATUS_MAP.get(status, (-1, False))
        blocked_index = completed_through + 1 if blocked else None

        states: list[str] = []
        for index in range(len(_PAYMENT_TIMELINE_STAGES)):
            if blocked_index is not None and index == blocked_index:
                states.append("blocked")
            elif index <= completed_through:
                states.append("completed")
            elif blocked_index is None and index == completed_through + 1:
                states.append("current")
            else:
                states.append("upcoming")
        return states

    def _build_invoice_lifecycle_events(
        self,
        *,
        invoice: VendorInvoice,
        audience: str,
        linked_ticket: Ticket | None,
    ) -> list[InvoiceLifecycleEventItem]:
        persisted_events = self._list_invoice_lifecycle_events(
            invoice_id=invoice.invoice_id,
            audience=audience,
        )
        if persisted_events:
            return persisted_events
        return self._derive_invoice_lifecycle_events(
            invoice=invoice,
            audience=audience,
            linked_ticket=linked_ticket,
        )

    def _list_invoice_lifecycle_events(
        self,
        *,
        invoice_id: UUID,
        audience: str,
    ) -> list[InvoiceLifecycleEventItem]:
        rows = (
            self._db.query(InvoiceLifecycleEvent)
            .filter(InvoiceLifecycleEvent.invoice_id == invoice_id)
            .order_by(
                InvoiceLifecycleEvent.event_at.asc(),
                InvoiceLifecycleEvent.created_at.asc(),
            )
            .all()
        )
        mapped_items = [
            (
                row,
                self._map_lifecycle_event_for_audience(event=row, audience=audience),
            )
            for row in rows
        ]
        filtered_items = [
            (row, item) for row, item in mapped_items if item is not None
        ]
        filtered_items.sort(
            key=lambda pair: (
                pair[1].event_at,
                self._get_lifecycle_sort_rank(pair[0].event_type),
                pair[0].created_at,
                str(pair[0].event_id),
            )
        )
        return [item for _, item in filtered_items]

    def _map_lifecycle_event_for_audience(
        self,
        *,
        event: InvoiceLifecycleEvent,
        audience: str,
    ) -> InvoiceLifecycleEventItem | None:
        if audience == LIFECYCLE_AUDIENCE_VENDOR:
            if event.event_type not in VENDOR_LIFECYCLE_EVENT_TYPES:
                return None
            if not event.vendor_title:
                return None
            return InvoiceLifecycleEventItem(
                event_type=event.event_type,
                title=event.vendor_title,
                detail=event.vendor_detail,
                event_at=event.event_at,
                is_internal_only=False,
            )
        return InvoiceLifecycleEventItem(
            event_type=event.event_type,
            title=event.internal_title,
            detail=event.internal_detail,
            event_at=event.event_at,
            is_internal_only=event.vendor_title is None,
        )

    def _derive_invoice_lifecycle_events(
        self,
        *,
        invoice: VendorInvoice,
        audience: str,
        linked_ticket: Ticket | None,
    ) -> list[InvoiceLifecycleEventItem]:
        events: list[InvoiceLifecycleEventItem] = []

        def add_event(
            event_type: str,
            event_at: datetime | None,
            internal_title: str,
            internal_detail: str | None,
            vendor_title: str | None,
            vendor_detail: str | None,
        ) -> None:
            normalized_event_at = self._to_datetime(event_at)
            if normalized_event_at is None:
                return
            if audience == LIFECYCLE_AUDIENCE_VENDOR:
                if vendor_title is None or event_type not in VENDOR_LIFECYCLE_EVENT_TYPES:
                    return
                events.append(
                    InvoiceLifecycleEventItem(
                        event_type=event_type,
                        title=vendor_title,
                        detail=vendor_detail,
                        event_at=normalized_event_at,
                        is_internal_only=False,
                    )
                )
                return
            events.append(
                InvoiceLifecycleEventItem(
                    event_type=event_type,
                    title=internal_title,
                    detail=internal_detail,
                    event_at=normalized_event_at,
                    is_internal_only=vendor_title is None,
                )
            )

        add_event(
            "INVOICE_SUBMITTED",
            invoice.submitted_at or self._to_datetime(invoice.invoice_date),
            "Invoice submitted",
            "The vendor submitted the invoice to start processing.",
            "Invoice submitted",
            "Your invoice was submitted.",
        )
        if invoice.status == VendorInvoiceStatus.EXCEPTION:
            add_event(
                "INVOICE_VALIDATION_ISSUES_FOUND",
                invoice.validated_at,
                "Validation found issues",
                "Validation completed with issues that require internal review.",
                "Validation found issues",
                "Validation found one or more issues that need review before the invoice can proceed.",
            )
        else:
            add_event(
                "INVOICE_VALIDATED",
                invoice.validated_at,
                "Invoice validated",
                "Validation completed successfully and the invoice is ready for internal approval.",
                "Invoice validated",
                "Validation completed successfully and your invoice is now under review.",
            )

        ticket_created_at = linked_ticket.created_at if linked_ticket is not None else None
        if invoice.status == VendorInvoiceStatus.CORRECTION_NEEDED:
            add_event(
                "INVOICE_CORRECTION_REQUESTED",
                ticket_created_at,
                "Correction requested",
                "Axiom requested corrections before the invoice can continue.",
                "Correction requested",
                "A correction was requested for this invoice. Review the ticket details and re-submit the invoice.",
            )
        if invoice.status == VendorInvoiceStatus.REJECTED:
            add_event(
                "INVOICE_REJECTED",
                ticket_created_at,
                "Invoice rejected",
                "Axiom rejected the invoice.",
                "Invoice rejected",
                "Your invoice was rejected. Review the ticket details and submit a corrected invoice if needed.",
            )

        add_event(
            "INVOICE_APPROVED",
            invoice.approved_at,
            "Invoice approved",
            "Axiom approved the invoice for billing.",
            "Invoice approved",
            "Your invoice was approved for billing.",
        )

        bill_event_at = None
        if invoice.quickbooks_bill is not None:
            bill_event_at = (
                invoice.quickbooks_bill.qb_created_at
                or invoice.quickbooks_bill.synced_at
                or invoice.approved_at
            )
        add_event(
            "QB_BILL_CREATED",
            bill_event_at,
            "QuickBooks bill created",
            "A consolidated bill was created and linked to the invoice.",
            "QuickBooks bill created",
            "A QuickBooks bill was created for this invoice.",
        )

        add_event(
            "PAYMENT_POSTED",
            invoice.paid_at,
            "Payment posted",
            "Payment was posted against the invoice.",
            "Payment posted",
            "Payment was posted for this invoice.",
        )

        return sorted(
            events,
            key=lambda item: (
                item.event_at,
                self._get_lifecycle_sort_rank(item.event_type),
            ),
        )

    @staticmethod
    def _get_lifecycle_sort_rank(event_type: str) -> int:
        return LIFECYCLE_EVENT_SORT_ORDER.get(event_type, 999)

    def _collect_invoice_worker_names(self, *, invoice: VendorInvoice) -> list[str]:
        return sorted(
            {
                line.candidate_name_snapshot.strip()
                for line in invoice.lines
                if line.candidate_name_snapshot and line.candidate_name_snapshot.strip()
            }
        )

    def _build_invoice_week_range(self, *, invoice: VendorInvoice) -> str | None:
        week_starts = [line.week_start for line in invoice.lines if line.week_start is not None]
        week_ends = [line.week_end for line in invoice.lines if line.week_end is not None]
        if not week_starts or not week_ends:
            return None
        return (
            f"{min(week_starts).strftime('%b %d, %Y')} - "
            f"{max(week_ends).strftime('%b %d, %Y')}"
        )

    def _build_invoice_note(self, *, invoice: VendorInvoice) -> str | None:
        if invoice.status not in {
            VendorInvoiceStatus.EXCEPTION,
            VendorInvoiceStatus.CORRECTION_NEEDED,
            VendorInvoiceStatus.REJECTED,
        }:
            return None
        reason_codes = self._collect_invoice_reason_codes(invoice=invoice)
        return self._build_vendor_validation_message(reason_codes=reason_codes)

    def _get_latest_invoice_tickets(
        self,
        *,
        invoice_ids: list[str],
    ) -> dict[str, Ticket]:
        normalized_invoice_ids = [
            UUID(str(invoice_id)) for invoice_id in invoice_ids if invoice_id
        ]
        if not normalized_invoice_ids:
            return {}
        tickets = (
            self._db.query(Ticket)
            .filter(Ticket.linked_invoice_id.in_(normalized_invoice_ids))
            .order_by(Ticket.created_at.desc())
            .all()
        )
        latest_by_invoice: dict[str, Ticket] = {}
        for ticket in tickets:
            invoice_key = str(ticket.linked_invoice_id) if ticket.linked_invoice_id else None
            if invoice_key is None or invoice_key in latest_by_invoice:
                continue
            latest_by_invoice[invoice_key] = ticket
        return latest_by_invoice

    def _find_latest_invoice_ticket(self, *, invoice_id: UUID) -> Ticket | None:
        latest_tickets = self._get_latest_invoice_tickets(invoice_ids=[str(invoice_id)])
        return latest_tickets.get(str(invoice_id))

    def _get_selectable_billing_periods_for_worker(
        self,
        *,
        vendor_id: UUID,
        worker_id: UUID,
        billing_frequency: VendorBillingFrequency,
    ) -> list[VendorBillingPeriod]:
        self._get_worker_for_vendor(vendor_id=vendor_id, worker_id=worker_id)
        window_start_year, window_start_month, current_year, current_month = (
            self._get_billing_period_selection_window()
        )
        blocked_invoice_months = self._get_blocked_invoice_months_for_worker(
            vendor_id=vendor_id,
            worker_id=worker_id,
        )

        periods = (
            self._db.query(VendorBillingPeriod)
            .filter(
                VendorBillingPeriod.billing_frequency == billing_frequency,
                VendorBillingPeriod.is_active.is_(True),
                VendorBillingPeriod.period_end < date.today(),
            )
            .order_by(
                VendorBillingPeriod.period_year.desc(),
                VendorBillingPeriod.period_sequence.desc(),
            )
            .all()
        )

        return [
            period
            for period in periods
            if self._is_period_within_selection_window(
                period=period,
                window_start_year=window_start_year,
                window_start_month=window_start_month,
                current_year=current_year,
                current_month=current_month,
            )
            and date(period.period_year, period.period_sequence, 1) not in blocked_invoice_months
        ]

    def _get_blocked_invoice_months_for_worker(
        self,
        *,
        vendor_id: UUID,
        worker_id: UUID,
    ) -> set[date]:
        rows = (
            self._db.query(VendorInvoice.invoice_month)
            .join(VendorInvoiceLine, VendorInvoiceLine.invoice_id == VendorInvoice.invoice_id)
            .filter(
                VendorInvoice.vendor_id == vendor_id,
                VendorInvoiceLine.worker_id == worker_id,
                VendorInvoice.status.in_(self._billing_period_blocking_invoice_statuses()),
            )
            .distinct()
            .all()
        )
        return {invoice_month for (invoice_month,) in rows if invoice_month is not None}

    def _find_existing_invoice_for_worker_period(
        self,
        *,
        vendor_id: UUID,
        invoice_month: date,
        lines: list[VendorInvoiceCreateLineRequest],
    ) -> VendorInvoice | None:
        worker_ids = sorted({line.worker_id for line in lines if line.worker_id is not None})
        external_worker_ids = sorted(
            {
                line.external_worker_id
                for line in lines
                if line.external_worker_id is not None and line.external_worker_id.strip()
            }
        )
        if not worker_ids and not external_worker_ids:
            return None

        query = (
            self._db.query(VendorInvoice)
            .join(VendorInvoiceLine, VendorInvoiceLine.invoice_id == VendorInvoice.invoice_id)
            .filter(
                VendorInvoice.vendor_id == vendor_id,
                VendorInvoice.invoice_month == invoice_month,
                VendorInvoice.status.in_(self._billing_period_blocking_invoice_statuses()),
            )
        )
        if worker_ids and external_worker_ids:
            query = query.filter(
                or_(
                    VendorInvoiceLine.worker_id.in_(worker_ids),
                    VendorInvoiceLine.external_worker_id.in_(external_worker_ids),
                )
            )
        elif worker_ids:
            query = query.filter(VendorInvoiceLine.worker_id.in_(worker_ids))
        else:
            query = query.filter(VendorInvoiceLine.external_worker_id.in_(external_worker_ids))

        return query.order_by(VendorInvoice.submitted_at.desc()).first()

    @classmethod
    def _get_billing_period_selection_window(cls) -> tuple[date, date]:
        current_month_start = date.today().replace(day=1)
        window_start = cls._shift_month(
            current_month_start,
            -(cls._BILLING_PERIOD_SELECTION_WINDOW_MONTHS),
        )
        return (
            window_start.year,
            window_start.month,
            current_month_start.year,
            current_month_start.month,
        )

    def _get_duplicate_invoice_targets(
        self,
        *,
        invoice_id: UUID,
        vendor_id: UUID,
        invoice_month: date | None,
        invoice_number: str | None = None,
    ) -> dict[str, set[object]]:
        params: dict[str, object] = {
            "vendor_id": str(vendor_id),
            "invoice_id": str(invoice_id),
        }
        filters = ["vi.vendor_id = :vendor_id", "vi.invoice_id != :invoice_id"]
        if invoice_month is not None:
            filters.append("vi.invoice_month = :invoice_month")
            params["invoice_month"] = invoice_month
        if invoice_number is not None:
            filters.append("vi.vendor_invoice_number = :invoice_number")
            params["invoice_number"] = invoice_number

        duplicate_rows = self._db.execute(
            text(
                f"""
                SELECT DISTINCT
                       vil.worker_id,
                       vil.external_worker_id
                FROM vendor_invoice_lines vil
                JOIN vendor_invoices vi ON vi.invoice_id = vil.invoice_id
                WHERE {" AND ".join(filters)}
                """
            ),
            params,
        ).mappings().all()

        return {
            "worker_ids": {
                row["worker_id"] for row in duplicate_rows if row["worker_id"] is not None
            },
            "external_worker_ids": {
                row["external_worker_id"]
                for row in duplicate_rows
                if row["external_worker_id"] is not None
            },
        }

    @staticmethod
    def _derive_duplicate_invoice_reason_code(
        *,
        line: VendorInvoiceLine,
        duplicate_period_targets: dict[str, set[object]],
        duplicate_invoice_number_targets: dict[str, set[object]],
    ) -> str | None:
        has_duplicate_period = VendorInvoiceStatusService._line_matches_duplicate_target(
            line=line,
            duplicate_targets=duplicate_period_targets,
        )
        has_duplicate_invoice_number = VendorInvoiceStatusService._line_matches_duplicate_target(
            line=line,
            duplicate_targets=duplicate_invoice_number_targets,
        )

        reason_codes: list[str] = []
        if has_duplicate_period:
            reason_codes.append("DUPLICATE_BILLING_PERIOD")
        if has_duplicate_invoice_number:
            reason_codes.append("DUPLICATE_INVOICE_NUMBER")

        if not reason_codes:
            return None
        return "|".join(reason_codes)

    @staticmethod
    def _line_matches_duplicate_target(
        *,
        line: VendorInvoiceLine,
        duplicate_targets: dict[str, set[object]],
    ) -> bool:
        if (
            line.worker_id is not None
            and line.worker_id in duplicate_targets.get("worker_ids", set())
        ):
            return True
        if (
            line.external_worker_id is not None
            and line.external_worker_id
            in duplicate_targets.get("external_worker_ids", set())
        ):
            return True
        return False

    def _store_invoice_files(
        self,
        *,
        invoice: VendorInvoice,
        current_vendor_user: VendorUser,
        files: list[VendorInvoiceFileCreate],
        uploaded_files: list[StoredFile],
    ) -> None:
        if not files:
            return
        if self._storage_service is None:
            raise VendorInvoiceServiceError(
                "Vendor invoice file storage is not configured.",
                status_code=503,
            )

        existing_file_count = len(invoice.files)
        for index, file in enumerate(files):
            stored_file = self._storage_service.upload_vendor_invoice_file(
                invoice_id=invoice.invoice_id,
                file_name=file.file_name,
                content_type=file.content_type,
                file_data=file.file_data,
            )
            uploaded_files.append(stored_file)
            self._db.add(
                VendorInvoiceFile(
                    invoice_id=invoice.invoice_id,
                    uploaded_by_user_id=current_vendor_user.user_id,
                    attachment_type=file.attachment_type,
                    file_name=file.file_name,
                    content_type=stored_file.content_type,
                    file_size_bytes=file.file_size,
                    storage_provider=stored_file.storage_provider,
                    bucket_name=stored_file.bucket_name,
                    storage_path=stored_file.storage_path,
                    storage_url=stored_file.storage_url,
                    is_primary=(
                        existing_file_count == 0
                        and index == 0
                        and file.attachment_type == AttachmentType.INVOICE_PDF
                    ),
                )
            )

    def _sync_exception_ticket_for_invoice(
        self,
        *,
        invoice: VendorInvoice,
    ) -> Ticket:
        reason_codes = self._collect_invoice_reason_codes(invoice=invoice)
        vendor_summary = self._build_vendor_validation_message(reason_codes=reason_codes)
        message_text = (
            f"Invoice validation failed. {vendor_summary} "
            "Please correct this same invoice and resubmit it."
        )
        ticket = self._find_latest_invoice_ticket(invoice_id=invoice.invoice_id)
        if ticket is None:
            ticket = Ticket(
                vendor_id=invoice.vendor_id,
                created_by_user_id=invoice.submitted_by_user_id,
                ticket_number=self._generate_ticket_number(),
                category=self._derive_invoice_ticket_category(reason_codes=reason_codes),
                priority=TicketPriority.NORMAL,
                status=TicketStatus.OPEN,
                linked_invoice_id=invoice.invoice_id,
                linked_qb_po_id=None,
                linked_qb_po_line_id=None,
                subject=f"Invoice validation issue - {invoice.vendor_invoice_number}",
                assigned_to=None,
            )
            self._db.add(ticket)
            self._db.flush()
            self._append_invoice_ticket_message(
                ticket=ticket,
                message_text=message_text,
                is_visible_to_vendor=True,
            )
            return ticket

        current_status = (
            ticket.status.value if hasattr(ticket.status, "value") else str(ticket.status)
        )
        if current_status == "CLOSED":
            ticket.status = TicketStatus.OPEN
        elif current_status == "RESOLVED":
            ticket.status = TicketStatus.WAITING_ON_AXIOM
        self._append_invoice_ticket_message(
            ticket=ticket,
            message_text=message_text,
            is_visible_to_vendor=True,
        )
        return ticket

    def _upsert_axiom_invoice_ticket(
        self,
        *,
        invoice: VendorInvoice,
        current_internal_user: InternalUser,
        invoice_status: VendorInvoiceStatus,
        message_text: str,
    ) -> Ticket:
        reason_codes = self._collect_invoice_reason_codes(invoice=invoice)
        subject_prefix = (
            "Invoice rejected"
            if invoice_status == VendorInvoiceStatus.REJECTED
            else "Invoice correction required"
        )
        ticket = self._find_latest_invoice_ticket(invoice_id=invoice.invoice_id)
        if ticket is None:
            ticket = Ticket(
                vendor_id=invoice.vendor_id,
                created_by_user_id=current_internal_user.internal_user_id,
                ticket_number=self._generate_ticket_number(),
                category=self._derive_invoice_ticket_category(reason_codes=reason_codes),
                priority=TicketPriority.NORMAL,
                status=TicketStatus.WAITING_ON_VENDOR,
                linked_invoice_id=invoice.invoice_id,
                linked_qb_po_id=None,
                linked_qb_po_line_id=None,
                subject=f"{subject_prefix} - {invoice.vendor_invoice_number}",
                assigned_to=current_internal_user.internal_user_id,
            )
            self._db.add(ticket)
            self._db.flush()
        else:
            ticket.category = self._derive_invoice_ticket_category(reason_codes=reason_codes)
            ticket.assigned_to = current_internal_user.internal_user_id
            ticket.status = TicketStatus.WAITING_ON_VENDOR

        self._append_axiom_invoice_ticket_message(
            ticket=ticket,
            current_internal_user=current_internal_user,
            message_text=message_text,
        )
        return ticket

    def _append_invoice_ticket_message(
        self,
        *,
        ticket: Ticket,
        message_text: str,
        is_visible_to_vendor: bool,
    ) -> TicketMessage:
        message = TicketMessage(
            ticket_id=ticket.ticket_id,
            sender_type=MessageSenderType.SYSTEM,
            sender_user_id=None,
            sender_display_name="System",
            message_text=message_text,
            sender_user_type="SYSTEM",
            message_type="PUBLIC_REPLY" if is_visible_to_vendor else "INTERNAL_NOTE",
            is_visible_to_vendor=is_visible_to_vendor,
        )
        self._db.add(message)
        return message

    def _append_axiom_invoice_ticket_message(
        self,
        *,
        ticket: Ticket,
        current_internal_user: InternalUser,
        message_text: str,
    ) -> TicketMessage:
        message = TicketMessage(
            ticket_id=ticket.ticket_id,
            sender_type=MessageSenderType.AXIOM_USER,
            sender_user_id=current_internal_user.internal_user_id,
            sender_display_name=current_internal_user.full_name,
            message_text=message_text,
            sender_user_type="INTERNAL",
            message_type="PUBLIC_REPLY",
            is_visible_to_vendor=True,
        )
        self._db.add(message)
        return message

    @staticmethod
    def _derive_invoice_ticket_category(*, reason_codes: list[str]) -> TicketCategory:
        if any("RATE" in reason_code for reason_code in reason_codes):
            return TicketCategory.RATE_DISPUTE
        if any(
            "HOURS" in reason_code or "AMOUNT" in reason_code
            for reason_code in reason_codes
        ):
            return TicketCategory.HOURS_DISPUTE
        if any("PO" in reason_code for reason_code in reason_codes):
            return TicketCategory.PO_MISMATCH
        return TicketCategory.INVOICE_STATUS

    def _generate_ticket_number(self) -> str:
        self._db.execute(text("SELECT pg_advisory_xact_lock(:lock_key)"), {"lock_key": 830001})
        latest_number = (
            self._db.execute(
                text(
                    "SELECT ticket_number "
                    "FROM tickets "
                    "WHERE ticket_number LIKE 'AX-T-%' "
                    "ORDER BY ticket_number DESC "
                    "LIMIT 1"
                )
            )
            .scalar_one_or_none()
        )
        if latest_number is None:
            next_index = 1
        else:
            try:
                next_index = int(str(latest_number).split("-")[-1]) + 1
            except (TypeError, ValueError):
                next_index = 1
        return f"AX-T-{next_index:06d}"

    def _get_worker_for_vendor(
        self,
        *,
        vendor_id: UUID,
        worker_id: UUID,
    ) -> Worker:
        worker = (
            self._db.query(Worker)
            .filter(Worker.worker_id == worker_id, Worker.vendor_id == vendor_id)
            .first()
        )
        if worker is None:
            raise VendorInvoiceServiceError(
                "Worker not found for this vendor.",
                status_code=404,
            )
        return worker

    def _build_billing_period_weeks(
        self,
        *,
        worker: Worker,
        period: VendorBillingPeriod,
    ) -> list[dict[str, object]]:
        weeks: list[dict[str, object]] = []
        current_week_start = period.period_start
        default_rate = worker.default_pay_rate

        while current_week_start <= period.period_end:
            current_week_end = min(
                current_week_start.fromordinal(current_week_start.toordinal() + 6),
                period.period_end,
            )
            weeks.append(
                {
                    "week_start": current_week_start,
                    "week_end": current_week_end,
                    "pay_rate": default_rate,
                    "expected_amount": None,
                }
            )
            current_week_start = current_week_start.fromordinal(
                current_week_start.toordinal() + 7
            )

        return weeks

    def _list_open_po_lines_for_worker(
        self,
        *,
        vendor_id: UUID,
        worker: Worker,
    ) -> list[QuickbooksPurchaseOrderLine]:
        po_lines = (
            self._db.query(QuickbooksPurchaseOrderLine)
            .filter(
                QuickbooksPurchaseOrderLine.vendor_id == vendor_id,
                QuickbooksPurchaseOrderLine.line_status.in_(
                    [
                        PurchaseOrderLineStatus.OPEN,
                        PurchaseOrderLineStatus.PARTIALLY_BILLED,
                    ]
                ),
                QuickbooksPurchaseOrderLine.week_start.isnot(None),
                QuickbooksPurchaseOrderLine.week_end.isnot(None),
            )
            .all()
        )
        duplicate_po_line_ids = self._get_active_invoice_po_line_ids(vendor_id=vendor_id)

        return [
            po_line
            for po_line in po_lines
            if self._po_line_matches_worker(po_line=po_line, worker=worker)
            and po_line.qb_po_line_id not in duplicate_po_line_ids
            and (
                po_line.remaining_amount is None
                or self._quantize_amount(po_line.remaining_amount) > Decimal("0.00")
            )
        ]

    def _get_active_invoice_po_line_ids(
        self,
        *,
        vendor_id: UUID,
    ) -> set[str]:
        return {
            row.qb_po_line_id
            for row in (
                self._db.query(VendorInvoiceLine)
                .join(VendorInvoice, VendorInvoice.invoice_id == VendorInvoiceLine.invoice_id)
                .filter(
                    VendorInvoice.vendor_id == vendor_id,
                    VendorInvoice.status.in_(self._po_blocking_invoice_statuses()),
                    VendorInvoiceLine.qb_po_line_id.isnot(None),
                )
                .all()
            )
            if row.qb_po_line_id is not None
        }

    @classmethod
    def _po_blocking_invoice_statuses(cls) -> tuple[VendorInvoiceStatus, ...]:
        return cls._PO_BLOCKING_INVOICE_STATUSES

    @classmethod
    def _po_blocking_invoice_status_values(cls) -> list[str]:
        return [status.value for status in cls._PO_BLOCKING_INVOICE_STATUSES]

    @classmethod
    def _billing_period_blocking_invoice_statuses(cls) -> tuple[VendorInvoiceStatus, ...]:
        return tuple(
            status for status in VendorInvoiceStatus if status != VendorInvoiceStatus.REJECTED
        )

    @classmethod
    def _select_po_backed_periods(
        cls,
        *,
        po_lines: list[QuickbooksPurchaseOrderLine],
        periods: list[VendorBillingPeriod],
    ) -> list[VendorBillingPeriod]:
        return [
            period
            for period in periods
            if any(
                cls._po_line_belongs_to_period(po_line=po_line, period=period)
                for po_line in po_lines
            )
        ]

    @staticmethod
    def _po_line_matches_worker(
        *,
        po_line: QuickbooksPurchaseOrderLine,
        worker: Worker,
    ) -> bool:
        if po_line.worker_id is not None and po_line.worker_id == worker.worker_id:
            return True
        if (
            po_line.external_worker_id is not None
            and worker.external_worker_id is not None
            and po_line.external_worker_id == worker.external_worker_id
        ):
            return True
        return False

    @staticmethod
    def _collect_invoice_reason_codes(*, invoice: VendorInvoice) -> list[str]:
        return sorted(
            {
                (line.match_reason_code or line.match_status.value).strip()
                for line in invoice.lines
                if (line.match_reason_code or line.match_status.value)
            }
        )

    @classmethod
    def _build_vendor_validation_message(cls, *, reason_codes: list[str]) -> str:
        atomic_codes: set[str] = set()
        for reason_code in reason_codes:
            for code in str(reason_code).split("|"):
                normalized = code.strip()
                if normalized:
                    atomic_codes.add(normalized)

        messages: list[str] = []
        if {"NO_MATCHING_PO_LINE", "NO_VALID_BILLING_BASIS", "BILLING_PERIOD_NOT_AVAILABLE"} & atomic_codes:
            messages.append(
                "The selected billing period could not be validated for this worker."
            )
        if {"HOURS_MISMATCH", "AMOUNT_MISMATCH", "RATE_MISMATCH"} & atomic_codes:
            messages.append(
                "One or more weekly hours or amounts did not match the billing basis on file."
            )
        if "EXCEEDS_PO_REMAINING" in atomic_codes:
            messages.append(
                "The submitted amount exceeds the amount currently available for this billing period."
            )
        if {"DUPLICATE_BILLING_PERIOD", "PO_LINE_ALREADY_INVOICED"} & atomic_codes:
            messages.append(
                "An invoice for this worker and billing period is already being tracked in the system."
            )
        if "DUPLICATE_INVOICE_NUMBER" in atomic_codes:
            messages.append(
                "This invoice number is already in use for this worker."
            )

        if not messages:
            return (
                "The invoice could not be validated. "
                "Please review the billing period and resubmit, or contact support through this ticket."
            )

        return " ".join(messages) + " Please review the invoice and resubmit, or contact support through this ticket."

    @staticmethod
    def _po_line_belongs_to_period(
        *,
        po_line: QuickbooksPurchaseOrderLine,
        period: VendorBillingPeriod,
    ) -> bool:
        if po_line.week_end is None:
            return False
        return period.period_start <= po_line.week_end <= period.period_end

    @staticmethod
    def _collect_linked_bill_ids(
        *,
        bill_ids: set[str],
        links: list[QuickbooksBillPaymentLink],
    ) -> set[str]:
        linked_bill_ids: set[str] = set()
        for link in links:
            if link.qb_bill_id and link.qb_bill_id in bill_ids:
                linked_bill_ids.add(link.qb_bill_id)
                continue
            linked_txn_type = (link.linked_txn_type or "").strip().lower()
            if linked_txn_type == "bill" and link.linked_txn_id in bill_ids:
                linked_bill_ids.add(link.linked_txn_id)
        return linked_bill_ids

    @staticmethod
    def _derive_invoice_id(bill: QuickbooksBill) -> str:
        if bill.doc_number and bill.doc_number.strip():
            return bill.doc_number
        return bill.qb_bill_id

    @staticmethod
    def _derive_period_label(bill: QuickbooksBill) -> str | None:
        if bill.txn_date is None:
            return None
        return bill.txn_date.strftime("%B %Y")

    @staticmethod
    def _derive_submitted_at(bill: QuickbooksBill) -> datetime | None:
        if bill.txn_date is not None:
            return VendorInvoiceStatusService._date_to_datetime_utc(bill.txn_date)
        if bill.qb_created_at is not None:
            return bill.qb_created_at
        if bill.qb_last_updated_at is not None:
            return bill.qb_last_updated_at
        return bill.created_at

    @staticmethod
    def _date_to_datetime_utc(value: date | None) -> datetime:
        if value is None:
            return datetime(1970, 1, 1, tzinfo=UTC)
        return datetime.combine(value, time.min, tzinfo=UTC)

    @staticmethod
    def _find_matching_po_line(
        *,
        line: VendorInvoiceLine,
        po_lines_by_id: dict[str, QuickbooksPurchaseOrderLine],
        po_lines: list[QuickbooksPurchaseOrderLine],
    ) -> QuickbooksPurchaseOrderLine | None:
        if line.qb_po_line_id:
            po_line = po_lines_by_id.get(line.qb_po_line_id)
            if po_line is not None:
                return po_line

        exact_worker_matches = [
            po_line
            for po_line in po_lines
            if po_line.worker_id == line.worker_id
            and po_line.week_start == line.week_start
            and po_line.week_end == line.week_end
        ]
        if len(exact_worker_matches) == 1:
            return exact_worker_matches[0]

        external_worker_matches = [
            po_line
            for po_line in po_lines
            if po_line.external_worker_id == line.external_worker_id
            and po_line.week_start == line.week_start
            and po_line.week_end == line.week_end
        ]
        if len(external_worker_matches) == 1:
            return external_worker_matches[0]

        candidate_name_matches = [
            po_line
            for po_line in po_lines
            if po_line.candidate_name_snapshot == line.candidate_name_snapshot
            and po_line.week_start == line.week_start
            and po_line.week_end == line.week_end
        ]
        if len(candidate_name_matches) == 1:
            return candidate_name_matches[0]

        return None

    @classmethod
    def _evaluate_invoice_line_match(
        cls,
        *,
        line: VendorInvoiceLine,
        po_line: QuickbooksPurchaseOrderLine | None,
        duplicate_po_line_ids: set[str],
    ) -> tuple[MatchStatus, str | None]:
        if po_line is None:
            return MatchStatus.NO_PO_LINE, "NO_MATCHING_PO_LINE"

        if po_line.qb_po_line_id in duplicate_po_line_ids:
            return MatchStatus.DUPLICATE, "PO_LINE_ALREADY_INVOICED"

        mismatch_reasons: list[str] = []
        line_amount = cls._quantize_amount(line.line_amount)
        expected_amount = cls._quantize_amount(po_line.expected_amount or Decimal("0.00"))
        remaining_amount = cls._quantize_amount(po_line.remaining_amount or Decimal("0.00"))
        authorized_hours = cls._quantize_amount(po_line.hours_authorized or Decimal("0.00"))
        expected_rate = cls._quantize_rate(po_line.pay_rate or Decimal("0.00"))
        billed_rate = cls._quantize_rate(line.pay_rate)

        if cls._quantize_amount(line.hours_billed) != authorized_hours:
            mismatch_reasons.append("HOURS_MISMATCH")
        if billed_rate != expected_rate:
            mismatch_reasons.append("RATE_MISMATCH")
        if line_amount != expected_amount:
            mismatch_reasons.append("AMOUNT_MISMATCH")

        if mismatch_reasons:
            return MatchStatus.MISMATCH, "|".join(mismatch_reasons)

        if line_amount > remaining_amount:
            return MatchStatus.EXCEEDS_PO_REMAINING, "EXCEEDS_PO_REMAINING"

        return MatchStatus.MATCHED, None

    @staticmethod
    def _derive_raw_payment_status(
        *,
        balance_amount: Decimal | None,
        total_amount: Decimal | None,
        has_payment_link: bool,
    ) -> str:
        if balance_amount is not None:
            if balance_amount <= Decimal("0.00"):
                return "paid"
            if total_amount is not None and balance_amount < total_amount:
                return "partial"
            return "unpaid"

        if has_payment_link:
            return "partial"
        return "unknown"

    @staticmethod
    def _map_vendor_status(raw_status: str) -> str:
        if raw_status == "paid":
            return "paid"
        if raw_status in {"partial", "unpaid"}:
            return "pending"
        return "unknown"

    @staticmethod
    def _derive_vendor_note(bill: QuickbooksBill) -> str | None:
        note = bill.private_note or bill.memo
        if note is None:
            return None
        cleaned = " ".join(note.split())
        return cleaned or None

    @staticmethod
    def _derive_bill_payment_status(bill: QuickbooksBill) -> str:
        total = bill.total_amount or Decimal("0")
        balance = bill.balance_amount
        if balance is None:
            return "OPEN"
        zero = Decimal("0.005")
        if total <= zero and balance <= zero:
            return "VOIDED"
        if balance <= zero:
            return "PAID"
        if balance < total - zero:
            if bill.due_date is not None and bill.due_date < date.today():
                return "OVERDUE"
            return "PARTIAL"
        if bill.due_date is not None and bill.due_date < date.today():
            return "OVERDUE"
        return "OPEN"

    @staticmethod
    def _to_datetime(value: date | datetime | None) -> datetime | None:
        if value is None:
            return None
        if isinstance(value, datetime):
            if value.tzinfo is None:
                return value.replace(tzinfo=UTC)
            return value.astimezone(UTC)
        return datetime.combine(value, time.min, tzinfo=UTC)

    @staticmethod
    def _normalize_optional_string(value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        return normalized or None

    @staticmethod
    def _shift_month(value: date, offset: int) -> date:
        shifted_month_index = (value.month - 1) + offset
        shifted_year = value.year + (shifted_month_index // 12)
        shifted_month = (shifted_month_index % 12) + 1
        return date(shifted_year, shifted_month, 1)

    @staticmethod
    def _is_period_within_selection_window(
        *,
        period: VendorBillingPeriod,
        window_start_year: int,
        window_start_month: int,
        current_year: int,
        current_month: int,
    ) -> bool:
        period_key = (period.period_year, period.period_sequence)
        return (window_start_year, window_start_month) <= period_key < (
            current_year,
            current_month,
        )

    @staticmethod
    def _quantize_amount(value: Decimal) -> Decimal:
        return value.quantize(Decimal("0.01"))

    @staticmethod
    def _quantize_rate(value: Decimal) -> Decimal:
        return value.quantize(Decimal("0.0001"))

    def _validate_invoice_files(
        self,
        files: list[VendorInvoiceFileCreate],
    ) -> list[VendorInvoiceFileCreate]:
        if not files:
            return []
        if len(files) > self._MAX_FILE_COUNT:
            raise VendorInvoiceServiceError(
                f"Upload up to {self._MAX_FILE_COUNT} files per invoice.",
                status_code=400,
            )

        validated: list[VendorInvoiceFileCreate] = []
        for file in files:
            file_name = file.file_name.strip()
            if file_name == "":
                raise VendorInvoiceServiceError(
                    "File name is required.",
                    status_code=400,
                )
            if file.file_size <= 0:
                raise VendorInvoiceServiceError(
                    f"{file_name} is empty. Please upload a valid file.",
                    status_code=400,
                )
            if file.file_size > self._MAX_FILE_BYTES:
                raise VendorInvoiceServiceError(
                    f"{file_name} exceeds the 10 MB upload limit.",
                    status_code=400,
                )
            validated.append(
                VendorInvoiceFileCreate(
                    file_name=file_name,
                    content_type=file.content_type or "application/octet-stream",
                    file_size=file.file_size,
                    file_data=file.file_data,
                    attachment_type=file.attachment_type,
                )
            )
        return validated

    def _cleanup_uploaded_files(self, uploaded_files: list[StoredFile]) -> None:
        if self._storage_service is None:
            return
        for stored_file in uploaded_files:
            self._storage_service.delete_attachment(
                bucket_name=stored_file.bucket_name,
                storage_path=stored_file.storage_path,
            )
