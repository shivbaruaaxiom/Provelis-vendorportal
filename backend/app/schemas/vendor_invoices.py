from __future__ import annotations

from typing import Any, Literal
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field


class VendorInvoiceCreateLineRequest(BaseModel):
    qb_po_line_id: str | None = None
    worker_id: UUID | None = None
    external_worker_id: str | None = None
    candidate_name_snapshot: str | None = None
    week_start: date | None = None
    week_end: date | None = None
    hours_billed: Decimal = Field(gt=0)
    pay_rate: Decimal = Field(ge=0)


class VendorInvoiceCreateResponse(BaseModel):
    invoice_id: UUID
    vendor_invoice_number: str
    status: str
    total_amount: Decimal
    processing_message: str | None = None
    qb_bill_id: str | None = None


class VendorInvoiceCorrectionLineRequest(BaseModel):
    invoice_line_id: UUID
    hours_billed: Decimal = Field(ge=0)


class VendorWorkerItem(BaseModel):
    worker_id: UUID
    external_worker_id: str | None
    display_name: str
    default_pay_rate: Decimal | None = None
    currency_code: str | None = None


class VendorWorkerListResponse(BaseModel):
    workers: list[VendorWorkerItem]


class VendorBillingPeriodItem(BaseModel):
    billing_period_id: UUID
    billing_frequency: str
    period_label: str
    period_year: int
    period_sequence: int
    period_start: datetime
    period_end: datetime
    scheduled_pay_date: datetime | None = None


class VendorBillingPeriodListResponse(BaseModel):
    periods: list[VendorBillingPeriodItem]


class VendorBillingPeriodWeekItem(BaseModel):
    id: str
    qb_po_line_id: str | None = None
    week_start: datetime
    week_end: datetime
    pay_rate: Decimal | None = None
    expected_amount: Decimal | None = None


class VendorBillingPeriodWeekListResponse(BaseModel):
    billing_period_id: UUID
    period_label: str
    billing_frequency: str
    period_start: datetime
    period_end: datetime
    scheduled_pay_date: datetime | None = None
    weeks: list[VendorBillingPeriodWeekItem]


class VendorInvoiceValidationLineResult(BaseModel):
    invoice_line_id: UUID
    qb_po_line_id: str | None = None
    match_status: str
    match_reason_code: str | None = None


class VendorInvoiceValidationResponse(BaseModel):
    invoice_id: UUID
    status: str
    validated_at: datetime | None = None
    matched_line_count: int = 0
    exception_line_count: int = 0
    lines: list[VendorInvoiceValidationLineResult]


class VendorInvoiceBillCreateResponse(BaseModel):
    invoice_id: UUID
    qb_bill_id: str
    status: str
    realm_id: str
    data: dict[str, Any]


class AxiomPendingInvoiceItem(BaseModel):
    invoice_id: UUID
    vendor_invoice_number: str
    vendor_name: str | None = None
    status: str
    total_amount: Decimal | None = None
    submitted_at: datetime | None = None
    line_count: int = 0
    exception_count: int = 0
    worker_names: str | None = None


class AxiomPendingInvoiceListResponse(BaseModel):
    invoices: list[AxiomPendingInvoiceItem]


class AxiomInvoiceDetailLineItem(BaseModel):
    invoice_line_id: UUID
    candidate_name: str | None = None
    week_start: datetime | None = None
    week_end: datetime | None = None
    hours_billed: Decimal
    pay_rate: Decimal
    line_amount: Decimal
    qb_po_line_id: str | None = None
    match_status: str
    match_reason_code: str | None = None


class InvoiceLifecycleEventItem(BaseModel):
    event_type: str
    title: str
    detail: str | None = None
    event_at: datetime
    is_internal_only: bool = False


class PaymentTimelineStage(BaseModel):
    key: str
    label: str
    state: Literal["completed", "current", "upcoming", "blocked"]
    occurred_at: datetime | None = None


class AxiomInvoiceDetailResponse(BaseModel):
    invoice_id: UUID
    vendor_invoice_number: str
    vendor_name: str | None = None
    period_label: str | None = None
    invoice_date: datetime | None = None
    submitted_at: datetime | None = None
    validated_at: datetime | None = None
    approved_at: datetime | None = None
    amount: Decimal | None = None
    status: str
    qb_bill_id: str | None = None
    note: str | None = None
    line_count: int = 0
    exception_count: int = 0
    worker_names: str | None = None
    total_hours: Decimal | None = None
    file_count: int = 0
    week_range: str | None = None
    linked_ticket_id: UUID | None = None
    linked_ticket_number: str | None = None
    linked_ticket_status: str | None = None
    lifecycle_events: list[InvoiceLifecycleEventItem] = []
    lines: list[AxiomInvoiceDetailLineItem]


class AxiomInvoiceLineApproveRequest(BaseModel):
    note: str | None = Field(default=None, max_length=2000)


class AxiomInvoiceLineApproveResponse(BaseModel):
    invoice_id: UUID
    invoice_line_id: UUID
    invoice_status: str
    match_status: str
    match_reason_code: str | None = None
    notes: str | None = None


class AxiomInvoiceTicketCreateRequest(BaseModel):
    message_text: str = Field(min_length=1, max_length=10000)
    invoice_status: Literal["CORRECTION_NEEDED", "REJECTED"] = "CORRECTION_NEEDED"


class AxiomInvoiceTicketCreateResponse(BaseModel):
    invoice_id: UUID
    invoice_status: str
    ticket_id: UUID
    ticket_number: str
    ticket_status: str


class AxiomInvoiceApproveResponse(BaseModel):
    invoice_id: UUID
    qb_bill_id: str
    status: str
    realm_id: str
    data: dict[str, Any]


class AxiomBillDetailLineItem(BaseModel):
    qb_bill_line_id: str
    candidate_name: str | None = None
    week_start: datetime | None = None
    week_end: datetime | None = None
    hours_billed: Decimal | None = None
    pay_rate: Decimal | None = None
    line_amount: Decimal | None = None
    qb_po_line_id: str | None = None
    description: str | None = None


class AxiomBillDetailResponse(BaseModel):
    qb_bill_id: str
    invoice_id: UUID | None = None
    vendor_invoice_number: str | None = None
    vendor_name: str | None = None
    doc_number: str | None = None
    status: str
    txn_date: datetime | None = None
    due_date: datetime | None = None
    total_amount: Decimal | None = None
    qb_total_tax: Decimal | None = None
    balance_amount: Decimal | None = None
    currency_code: str | None = None
    private_note: str | None = None
    memo: str | None = None
    qb_environment: str | None = None
    qb_created_at: datetime | None = None
    qb_last_updated_at: datetime | None = None
    line_count: int = 0
    lines: list[AxiomBillDetailLineItem]


class AxiomBillListItem(BaseModel):
    qb_bill_id: str
    invoice_id: UUID | None = None
    vendor_invoice_number: str | None = None
    vendor_name: str | None = None
    doc_number: str | None = None
    status: str
    txn_date: datetime | None = None
    total_amount: Decimal | None = None
    balance_amount: Decimal | None = None
    currency_code: str | None = None
    line_count: int = 0
    qb_environment: str | None = None
    payment_status: str = "OPEN"
    due_date: datetime | None = None


class AxiomBillListResponse(BaseModel):
    bills: list[AxiomBillListItem]


class VendorInvoiceProcessResponse(BaseModel):
    invoice_id: UUID
    status: str
    validated_at: datetime | None = None
    matched_line_count: int = 0
    exception_line_count: int = 0
    lines: list[VendorInvoiceValidationLineResult] = []
    qb_bill_id: str | None = None
    realm_id: str | None = None
    bill_data: dict[str, Any] | None = None
    message: str


class VendorInvoiceStatusItem(BaseModel):
    invoice_id: str
    vendor_invoice_number: str
    period_label: str | None
    invoice_date: datetime | None = None
    submitted_at: datetime | None
    amount: Decimal | None
    status: str
    qb_bill_id: str | None = None
    released_amount: Decimal | None = None
    paid_amount: Decimal | None = None
    note: str | None = None
    line_count: int = 0
    worker_names: str | None = None
    total_hours: Decimal | None = None
    file_count: int = 0
    week_range: str | None = None
    linked_ticket_id: str | None = None
    linked_ticket_number: str | None = None
    linked_ticket_status: str | None = None


class VendorInvoiceStatusListResponse(BaseModel):
    invoices: list[VendorInvoiceStatusItem]


class VendorInvoiceDetailLineItem(BaseModel):
    invoice_line_id: UUID
    worker_id: UUID | None = None
    candidate_name: str | None = None
    week_start: datetime | None = None
    week_end: datetime | None = None
    hours_billed: Decimal
    pay_rate: Decimal
    line_amount: Decimal
    match_status: str
    match_reason_code: str | None = None


class VendorInvoiceDetailResponse(BaseModel):
    invoice_id: UUID
    vendor_invoice_number: str
    period_label: str | None = None
    invoice_date: datetime | None = None
    submitted_at: datetime | None = None
    validated_at: datetime | None = None
    approved_at: datetime | None = None
    amount: Decimal | None = None
    status: str
    qb_bill_id: str | None = None
    note: str | None = None
    line_count: int = 0
    worker_names: str | None = None
    total_hours: Decimal | None = None
    file_count: int = 0
    week_range: str | None = None
    linked_ticket_id: UUID | None = None
    linked_ticket_number: str | None = None
    linked_ticket_status: str | None = None
    can_resubmit: bool = False
    payment_timeline: list[PaymentTimelineStage] = []
    lifecycle_events: list[InvoiceLifecycleEventItem] = []
    lines: list[VendorInvoiceDetailLineItem]


class VendorInvoiceCorrectionResponse(BaseModel):
    invoice_id: UUID
    vendor_invoice_number: str
    status: str
    total_amount: Decimal
    processing_message: str | None = None
    qb_bill_id: str | None = None
    linked_ticket_id: UUID | None = None
    linked_ticket_number: str | None = None


class VendorOpenWeekItem(BaseModel):
    qb_po_line_id: str
    qb_po_id: str
    po_number: str | None
    assignment_id: UUID | None
    worker_id: UUID | None
    client_id: UUID | None
    candidate_name: str | None
    client_name: str | None
    week_start: datetime | None
    week_end: datetime | None
    hours_authorized: Decimal | None
    pay_rate: Decimal | None
    expected_amount: Decimal | None
    billed_amount: Decimal | None
    remaining_amount: Decimal | None
    line_status: str


class VendorOpenWeekListResponse(BaseModel):
    open_weeks: list[VendorOpenWeekItem]


class WorkerInvoicedPeriodsResponse(BaseModel):
    worker_id: UUID
    invoiced_periods: list[str]


class VendorNotificationItem(BaseModel):
    notification_id: UUID | str
    notification_type: str
    entity_type: str | None
    entity_id: str | None
    route_path: str | None = None
    title: str
    detail: str
    is_read: bool
    created_at: datetime


class VendorNotificationListResponse(BaseModel):
    notifications: list[VendorNotificationItem]


class VendorInvoiceFileItem(BaseModel):
    file_id: UUID
    file_name: str
    content_type: str | None
    file_size_bytes: int | None
    attachment_type: str
    uploaded_at: datetime


class VendorInvoiceFileListResponse(BaseModel):
    files: list[VendorInvoiceFileItem]
