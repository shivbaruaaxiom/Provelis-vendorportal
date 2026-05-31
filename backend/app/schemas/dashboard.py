from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict


class DashboardVendorMetrics(BaseModel):
    total: int
    active: int
    inactive: int
    created_last_30d: int
    active_users: int


class DashboardInvoiceStatusBucket(BaseModel):
    status: str
    count: int
    total_amount: Decimal


class DashboardTrendPoint(BaseModel):
    date: date
    count: int


class DashboardInvoiceMetrics(BaseModel):
    by_status: list[DashboardInvoiceStatusBucket]
    pending_axiom_review: int
    needs_vendor_action: int
    payable: int
    paid_this_month: int
    submitted_this_month: int
    total_payable_amount: Decimal
    total_paid_this_month: Decimal
    submission_trend: list[DashboardTrendPoint]


class DashboardCategoryBucket(BaseModel):
    key: str
    count: int


class DashboardTicketMetrics(BaseModel):
    open: int
    waiting_on_axiom: int
    waiting_on_vendor: int
    resolved_last_7d: int
    urgent_open: int
    by_category: list[DashboardCategoryBucket]
    by_priority: list[DashboardCategoryBucket]
    creation_trend: list[DashboardTrendPoint]


class DashboardComplianceMetrics(BaseModel):
    pending_review: int
    approved: int
    rejected: int
    missing_required: int
    expired: int
    expiring_in_30d: int


class DashboardQbEntityState(BaseModel):
    entity_name: str
    environment: str | None
    last_status: str
    last_successful_sync_at: datetime | None
    last_started_at: datetime | None
    last_error: str | None


class DashboardQbConnection(BaseModel):
    realm_id: str
    environment: str
    is_active: bool
    connected_at: datetime


class DashboardQuickbooksMetrics(BaseModel):
    connections: list[DashboardQbConnection]
    entity_states: list[DashboardQbEntityState]
    running_count: int
    failed_last_24h: int


class DashboardActivityItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    type: str
    label: str
    vendor_name: str | None
    at: datetime
    href: str | None = None


class DashboardResponse(BaseModel):
    generated_at: datetime
    vendors: DashboardVendorMetrics
    invoices: DashboardInvoiceMetrics
    tickets: DashboardTicketMetrics
    compliance: DashboardComplianceMetrics
    quickbooks: DashboardQuickbooksMetrics
    recent_activity: list[DashboardActivityItem]
