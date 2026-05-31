from __future__ import annotations

from typing import Any
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import QuickbooksSyncStatus, QuickbooksSyncTriggerSource


class QuickbooksConnectionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    realm_id: str
    environment: str
    scopes: list[str] | None
    connected_by_user_id: UUID
    connected_at: datetime
    updated_at: datetime
    access_token_expires_at: datetime
    refresh_token_expires_at: datetime | None
    disconnected_at: datetime | None
    is_active: bool


class QuickbooksAuthorizationUrlResponse(BaseModel):
    authorization_url: str


class QuickbooksConnectionStatusResponse(BaseModel):
    connected: bool
    connection: QuickbooksConnectionResponse | None = None


class QuickbooksHealthResponse(BaseModel):
    healthy: bool
    checked_at: datetime
    detail: str
    error_detail: str | None = None
    company_info: dict[str, Any] | None = None
    connection: QuickbooksConnectionResponse | None = None


class QuickbooksSyncResponse(BaseModel):
    sync_run_id: str
    realm_id: str
    entity_name: str
    trigger_source: QuickbooksSyncTriggerSource
    status: QuickbooksSyncStatus
    started_at: datetime
    finished_at: datetime
    records_fetched: int
    records_inserted: int
    records_updated: int
    records_deleted: int


class QuickbooksSyncRunSummaryResponse(BaseModel):
    sync_run_id: str
    entity_name: str
    trigger_source: QuickbooksSyncTriggerSource
    status: QuickbooksSyncStatus
    started_at: datetime
    finished_at: datetime | None = None
    records_fetched: int
    records_upserted: int
    records_deleted: int
    error: str | None = None
    duration_seconds: float | None = None


class QuickbooksSyncMonitorEntityResponse(BaseModel):
    entity_key: str
    entity_name: str
    label: str
    scheduled: bool
    next_run_at: datetime | None = None
    last_status: QuickbooksSyncStatus | None = None
    last_started_at: datetime | None = None
    last_successful_sync_at: datetime | None = None
    last_error: str | None = None
    last_run_id: str | None = None
    latest_run: QuickbooksSyncRunSummaryResponse | None = None
    recent_runs: list[QuickbooksSyncRunSummaryResponse]


class QuickbooksSyncSchedulerResponse(BaseModel):
    enabled: bool
    paused: bool
    running: bool
    can_start: bool
    minute: int
    entities: list[str]
    next_run_at: datetime | None = None


class QuickbooksSyncMonitorResponse(BaseModel):
    server_time: datetime
    scheduler: QuickbooksSyncSchedulerResponse
    connection: QuickbooksConnectionResponse | None = None
    entities: list[QuickbooksSyncMonitorEntityResponse]


class QuickbooksPurchaseOrderCreateRequest(BaseModel):
    payload: dict[str, Any]


class QuickbooksRawPayloadRequest(BaseModel):
    payload: dict[str, Any]


class QuickbooksRawPayloadResponse(BaseModel):
    realm_id: str
    data: dict[str, Any]


class QuickbooksDebugEnvironmentPayload(BaseModel):
    environment: str
    connected: bool
    realm_id: str | None = None
    query: str | None = None
    count: int = 0
    data: list[dict[str, Any]] = Field(default_factory=list)
    error_detail: str | None = None


class QuickbooksDebugObjectsResponse(BaseModel):
    entity_key: str
    entity_name: str
    max_results: int
    sandbox: QuickbooksDebugEnvironmentPayload
    production: QuickbooksDebugEnvironmentPayload


class QuickbooksDebugObjectEnvironmentPayload(BaseModel):
    environment: str
    connected: bool
    realm_id: str | None = None
    object_id: str | None = None
    company_path: str | None = None
    data: dict[str, Any] | None = None
    error_detail: str | None = None


class QuickbooksDebugObjectByIdResponse(BaseModel):
    entity_key: str
    entity_name: str
    minor_version: int
    sandbox: QuickbooksDebugObjectEnvironmentPayload
    production: QuickbooksDebugObjectEnvironmentPayload


class QuickbooksBillCreateRequest(BaseModel):
    payload: dict[str, Any]


class QuickbooksVendorBillAddress(BaseModel):
    line1: str | None = None
    line2: str | None = None
    line3: str | None = None
    city: str | None = None
    country: str | None = None
    country_sub_division_code: str | None = None
    postal_code: str | None = None


class QuickbooksVendorCreateInput(BaseModel):
    vendor_name: str = Field(min_length=1, max_length=100)
    company_name: str | None = Field(default=None, max_length=100)
    primary_email: str | None = Field(default=None, max_length=100)
    primary_phone: str | None = Field(default=None, max_length=30)
    mobile_phone: str | None = Field(default=None, max_length=30)
    website_uri: str | None = Field(default=None, max_length=255)
    tax_identifier: str | None = Field(default=None, max_length=30)
    account_number: str | None = Field(default=None, max_length=100)
    print_on_check_name: str | None = Field(default=None, max_length=100)
    given_name: str | None = Field(default=None, max_length=100)
    family_name: str | None = Field(default=None, max_length=100)
    title: str | None = Field(default=None, max_length=30)
    suffix: str | None = Field(default=None, max_length=30)
    bill_addr: QuickbooksVendorBillAddress | None = None


class QuickbooksVendorCreateRequest(BaseModel):
    vendors: list[QuickbooksVendorCreateInput] = Field(min_length=1, max_length=10)


class QuickbooksVendorCreateResultItem(BaseModel):
    qb_vendor_id: str | None = None
    display_name: str | None = None
    company_name: str | None = None
    sync_token: str | None = None
    data: dict[str, Any]


class QuickbooksVendorCreateResponse(BaseModel):
    realm_id: str
    created: list[QuickbooksVendorCreateResultItem]


class QuickbooksWorkerCreateInput(BaseModel):
    vendor_id: UUID
    display_name: str = Field(min_length=1, max_length=100)
    item_name: str | None = Field(default=None, max_length=100)
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    external_worker_id: str | None = Field(default=None, max_length=100)
    work_order_id: str | None = Field(default=None, max_length=100)
    default_pay_rate: Decimal | None = None
    default_bill_rate: Decimal | None = None
    income_account_ref: str
    expense_account_ref: str | None = None
    tax_code_ref: str | None = Field(default="NON", max_length=20)
    sales_description: str | None = Field(default=None, max_length=4095)
    purchase_description: str | None = Field(default=None, max_length=4095)
    use_preferred_vendor: bool = True


class QuickbooksWorkerCreateRequest(BaseModel):
    workers: list[QuickbooksWorkerCreateInput] = Field(min_length=1, max_length=20)


class QuickbooksWorkerCreateResultItem(BaseModel):
    worker_id: UUID
    vendor_id: UUID
    qb_item_id: str | None = None
    qb_item_name: str | None = None
    external_worker_id: str | None = None
    data: dict[str, Any]


class QuickbooksWorkerCreateResponse(BaseModel):
    realm_id: str
    created: list[QuickbooksWorkerCreateResultItem]


class QuickbooksPurchaseOrderLineCreateInput(BaseModel):
    worker_id: UUID
    work_order_id: str | None = Field(default=None, max_length=100)
    week_start: date | None = None
    week_end: date | None = None
    hours_authorized: Decimal
    pay_rate: Decimal
    expected_amount: Decimal | None = None
    description: str | None = Field(default=None, max_length=4095)
    tax_code_ref: str | None = Field(default=None, max_length=20)
    customer_ref: str | None = Field(default=None, max_length=100)
    class_ref: str | None = Field(default=None, max_length=100)


class QuickbooksPurchaseOrderCreateStructuredRequest(BaseModel):
    vendor_id: UUID
    po_number: str | None = Field(default=None, max_length=100)
    txn_date: date | None = None
    expected_date: date | None = None
    private_note: str | None = Field(default=None, max_length=4000)
    currency_code: str | None = Field(default="USD", min_length=3, max_length=3)
    lines: list[QuickbooksPurchaseOrderLineCreateInput] = Field(min_length=1, max_length=50)


class QuickbooksPurchaseOrderCreateResultItem(BaseModel):
    qb_po_id: str
    qb_po_line_ids: list[str]
    data: dict[str, Any]


class QuickbooksPurchaseOrderCreateStructuredResponse(BaseModel):
    realm_id: str
    created: QuickbooksPurchaseOrderCreateResultItem
