from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


ComplianceDocumentStatusLiteral = Literal[
    "MISSING",
    "PENDING_REVIEW",
    "PENDING_REPLACEMENT_REVIEW",
    "APPROVED",
    "REJECTED",
    "EXPIRED",
]

ComplianceDocumentVersionStatusLiteral = Literal[
    "PENDING_REVIEW",
    "APPROVED",
    "REJECTED",
    "SUPERSEDED",
    "EXPIRED",
]

ComplianceDocumentEventTypeLiteral = Literal[
    "CREATED",
    "UPLOADED",
    "REPLACEMENT_UPLOADED",
    "APPROVED",
    "REJECTED",
    "SUPERSEDED",
    "EXPIRED",
    "METADATA_UPDATED",
]

ComplianceDocumentActorTypeLiteral = Literal["VENDOR", "AXIOM", "SYSTEM"]


class ComplianceDocumentVersionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    version_id: UUID
    document_id: UUID
    vendor_id: UUID
    version_no: int
    status: ComplianceDocumentVersionStatusLiteral | str
    file_name: str
    content_type: str | None = None
    file_size_bytes: int | None = None
    checksum_sha256: str | None = None
    storage_provider: str
    bucket_name: str
    storage_path: str
    storage_url: str
    submitted_by_user_id: UUID | None = None
    submitted_at: datetime
    reviewed_by_internal_user_id: UUID | None = None
    reviewed_at: datetime | None = None
    review_note: str | None = None
    rejection_reason: str | None = None
    expires_at: date | None = None
    created_at: datetime
    updated_at: datetime


class ComplianceDocumentVersionSummary(BaseModel):
    version_id: UUID
    version_no: int
    status: ComplianceDocumentVersionStatusLiteral | str
    file_name: str
    content_type: str | None = None
    file_size_bytes: int | None = None
    submitted_by_user_id: UUID | None = None
    submitted_by_name: str | None = None
    submitted_at: datetime
    reviewed_by_internal_user_id: UUID | None = None
    reviewed_by_name: str | None = None
    reviewed_at: datetime | None = None
    review_note: str | None = None
    rejection_reason: str | None = None
    expires_at: date | None = None


class ComplianceDocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    document_id: UUID
    vendor_id: UUID
    document_type: str
    label: str
    description: str | None = None
    is_custom: bool
    is_required: bool
    status: ComplianceDocumentStatusLiteral | str
    active_version_id: UUID | None = None
    pending_version_id: UUID | None = None
    expires_at: date | None = None
    created_by_user_id: UUID | None = None
    updated_by_internal_user_id: UUID | None = None
    created_at: datetime
    updated_at: datetime
    active_version: ComplianceDocumentVersionSummary | None = None
    pending_version: ComplianceDocumentVersionSummary | None = None
    versions: list[ComplianceDocumentVersionSummary] = Field(default_factory=list)


class ComplianceDocumentEventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    event_id: UUID
    document_id: UUID
    version_id: UUID | None = None
    vendor_id: UUID
    event_type: ComplianceDocumentEventTypeLiteral | str
    actor_type: ComplianceDocumentActorTypeLiteral | str
    actor_vendor_user_id: UUID | None = None
    actor_internal_user_id: UUID | None = None
    actor_display_name: str | None = None
    previous_status: str | None = None
    new_status: str | None = None
    note: str | None = None
    metadata: dict | None = Field(default=None, validation_alias="event_metadata")
    created_at: datetime


class ComplianceDocumentListResponse(BaseModel):
    vendor_id: UUID
    documents: list[ComplianceDocumentResponse]


class ComplianceEligibilityBlocker(BaseModel):
    document_id: UUID
    document_type: str
    label: str
    status: ComplianceDocumentStatusLiteral | str
    reason: str


class ComplianceEligibilityResponse(BaseModel):
    vendor_id: UUID
    can_submit_invoice: bool
    approved_required_count: int
    required_count: int
    pending_review_count: int
    blockers: list[ComplianceEligibilityBlocker] = Field(default_factory=list)


class ComplianceDocumentUploadRequest(BaseModel):
    document_type: str = Field(min_length=1, max_length=100)
    label: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    expires_at: date | None = None


class ComplianceDocumentApproveRequest(BaseModel):
    review_note: str | None = Field(default=None, max_length=2000)
    expires_at: date | None = None


class ComplianceDocumentRejectRequest(BaseModel):
    rejection_reason: str = Field(min_length=1, max_length=2000)

    @field_validator("rejection_reason")
    @classmethod
    def validate_rejection_reason(cls, value: str) -> str:
        reason = value.strip()
        if not reason:
            raise ValueError("Rejection reason is required.")
        return reason


class ComplianceDocumentReviewResponse(BaseModel):
    document: ComplianceDocumentResponse
    eligibility: ComplianceEligibilityResponse
