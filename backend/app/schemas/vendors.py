from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class VendorListItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    vendor_id: UUID
    qb_vendor_id: str | None
    qb_environment: str | None
    qb_realm_id: str | None
    vendor_name: str
    status: str
    payout_policy: str | None
    currency_code: str | None
    payment_terms_text: str | None
    qb_display_name: str | None
    qb_company_name: str | None
    qb_primary_email: str | None
    qb_primary_phone: str | None
    qb_active: bool | None
    user_count: int
    active_user_count: int
    created_at: datetime
    updated_at: datetime


class VendorUserInviteSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    invite_id: UUID
    expires_at: datetime
    used_at: datetime | None
    revoked_at: datetime | None
    last_sent_at: datetime
    status: str


class VendorUserSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: UUID
    email: str
    full_name: str
    role: str
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime
    updated_at: datetime
    latest_invite: VendorUserInviteSummaryResponse | None = None


class VendorTermsSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    vendor_terms_id: UUID
    source: str
    effective_from: str
    effective_to: str | None
    billing_frequency: str | None
    payment_terms_days: int | None
    payment_terms_text: str | None
    payment_release_basis: str | None
    contingent_on_client_payment: bool | None
    payout_policy: str | None
    currency_code: str | None
    payment_notes: str | None
    is_default: bool
    is_active: bool


class VendorDetailResponse(VendorListItemResponse):
    terms: list[VendorTermsSummaryResponse]
    users: list[VendorUserSummaryResponse]


class VendorWorkerSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    worker_id: UUID
    external_worker_id: str | None
    display_name: str
    default_pay_rate: Decimal | None = None
    currency_code: str | None = None
    qb_item_id: str | None = None
    qb_item_name: str | None = None
    qb_environment: str | None = None
    qb_realm_id: str | None = None


class VendorWorkerListResponse(BaseModel):
    workers: list[VendorWorkerSummaryResponse]


class VendorUserCreateRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    full_name: str = Field(min_length=1, max_length=255)
    role: str


class VendorUserUpdateRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    full_name: str = Field(min_length=1, max_length=255)
    role: str


class VendorInviteGenerateResponse(BaseModel):
    class EmailPreview(BaseModel):
        model_config = ConfigDict(from_attributes=True)

        subject: str
        from_address: str
        from_name: str
        support_email: str
        signature_name: str
        signature_title: str
        invoice_cutover_date: str

    invite: VendorUserInviteSummaryResponse
    setup_link: str
    email_preview: EmailPreview
