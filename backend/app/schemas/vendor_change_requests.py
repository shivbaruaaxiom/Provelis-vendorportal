from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


class BillAddressPayload(BaseModel):
    line1: str | None = None
    line2: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    country: str | None = None


class VendorAccountResponse(BaseModel):
    vendor_id: UUID
    vendor_name: str | None = None
    bill_address: BillAddressPayload
    payment_terms_text: str | None = None
    has_pending_bill_address_request: bool = False
    linked_to_quickbooks: bool = False


class VendorBillAddressChangeRequest(BaseModel):
    bill_address: BillAddressPayload


class VendorChangeRequestItem(BaseModel):
    change_request_id: UUID
    vendor_id: UUID
    vendor_name: str | None = None
    request_type: str
    status: str
    current_value: dict | None = None
    proposed_value: dict
    requested_by_name: str | None = None
    reviewed_by_name: str | None = None
    review_note: str | None = None
    requested_at: datetime
    reviewed_at: datetime | None = None


class VendorChangeRequestListResponse(BaseModel):
    requests: list[VendorChangeRequestItem]


class VendorChangeRequestReviewRequest(BaseModel):
    review_note: str | None = None
