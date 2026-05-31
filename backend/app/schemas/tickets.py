from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class TicketSenderType(str, Enum):
    VENDOR = "VENDOR"
    AXIOM_USER = "AXIOM_USER"
    SYSTEM = "SYSTEM"


class TicketSenderUserType(str, Enum):
    VENDOR = "VENDOR"
    INTERNAL = "INTERNAL"
    SYSTEM = "SYSTEM"


class TicketMessageType(str, Enum):
    PUBLIC_REPLY = "PUBLIC_REPLY"
    INTERNAL_NOTE = "INTERNAL_NOTE"


class TicketActorSummary(BaseModel):
    user_id: UUID | None = None
    user_type: str
    display_name: str | None = None


class TicketLifecycleSummary(BaseModel):
    created_at: datetime
    updated_at: datetime
    status: str
    last_updated_at: datetime | None = None
    closed_at: datetime | None = None
    reopened_at: datetime | None = None
    resolved_at: datetime | None = None
    closed_by: TicketActorSummary | None = None
    reopened_by: TicketActorSummary | None = None


class TicketEventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    event_id: UUID
    ticket_id: UUID
    event_type: str
    actor_user_type: str
    actor_user_id: UUID | None
    actor_display_name: str | None = None
    field_name: str | None = None
    summary: str | None = None
    old_value: dict | list | str | int | float | bool | None = None
    new_value: dict | list | str | int | float | bool | None = None
    metadata: dict = Field(
        default_factory=dict,
        validation_alias="event_metadata",
    )
    created_at: datetime


TicketPriority = Literal["LOW", "NORMAL", "HIGH", "URGENT"]
TicketCategory = Literal[
    "INVOICE_SUBMISSION_HELP",
    "INVOICE_STATUS",
    "COMPLIANCE_DOCUMENT_ISSUE",
    "PO_NOT_FOUND",
    "PO_MISMATCH",
    "HOURS_DISPUTE",
    "RATE_DISPUTE",
    "PAYMENT_QUERY",
    "TECH_SUPPORT",
    "OTHER",
]


class TicketComplianceDocumentLinkRequest(BaseModel):
    document_id: UUID
    version_id: UUID | None = None


class TicketCreateRequest(BaseModel):
    category: TicketCategory
    priority: TicketPriority
    subject: str = Field(min_length=1, max_length=500)
    status: str | None = None
    linked_invoice_id: UUID | None = None
    linked_invoice_ids: list[UUID] = Field(default_factory=list)
    linked_compliance_document_id: UUID | None = None
    linked_compliance_document_version_id: UUID | None = None
    linked_compliance_documents: list["TicketComplianceDocumentLinkRequest"] = Field(
        default_factory=list
    )
    linked_qb_po_id: str | None = None
    linked_qb_po_line_id: str | None = None


class TicketAttachmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    attachment_id: UUID
    file_name: str
    content_type: str | None
    file_size: int
    created_at: datetime


class TicketLinkResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    ticket_link_id: UUID
    link_type: str
    entity_id: UUID
    entity_version_id: UUID | None = None
    label: str | None = Field(default=None, validation_alias="label_snapshot")
    version_label: str | None = None
    metadata: dict = Field(default_factory=dict, validation_alias="link_metadata")
    created_at: datetime


class TicketMessageCreateRequest(BaseModel):
    message_text: str = Field(min_length=1, max_length=10000)


class TicketMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    message_id: UUID
    ticket_id: UUID
    sender_type: str
    sender_user_id: UUID | None
    sender_display_name: str | None
    message_text: str
    created_at: datetime
    sender_user_type: str
    message_type: str
    is_visible_to_vendor: bool
    updated_at: datetime
    attachments: list[TicketAttachmentResponse] = Field(default_factory=list)


class TicketListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ticket_id: UUID
    vendor_id: UUID
    vendor_name: str | None = None
    created_by_user_id: UUID | None
    ticket_number: str
    category: str
    priority: str
    status: str
    linked_invoice_id: UUID | None
    linked_invoice_number: str | None = None
    linked_compliance_document_id: UUID | None = None
    linked_compliance_document_label: str | None = None
    linked_compliance_document_version_id: UUID | None = None
    linked_compliance_document_version_no: int | None = None
    linked_qb_po_id: str | None
    linked_qb_po_line_id: str | None
    subject: str
    assigned_to: UUID | None
    created_at: datetime
    updated_at: datetime
    last_message_at: datetime | None = None
    last_message_by_user_type: str | None = None
    resolved_at: datetime | None = None
    closed_at: datetime | None = None
    closed_reason: str | None = None
    closed_by_user_id: UUID | None = None
    closed_by_user_type: str | None = None
    reopened_at: datetime | None = None
    reopened_by_user_id: UUID | None = None
    reopened_by_user_type: str | None = None
    reopened_count: int = 0
    attachment_count: int = 0
    links: list[TicketLinkResponse] = Field(default_factory=list)


class TicketDetailResponse(TicketListItem):
    attachments: list[TicketAttachmentResponse] = Field(default_factory=list)
    messages: list[TicketMessageResponse]
    lifecycle_summary: TicketLifecycleSummary
    events: list[TicketEventResponse] = Field(default_factory=list)


class TicketUpdateRequest(BaseModel):
    status: str | None = None
    priority: TicketPriority | None = None
    category: TicketCategory | None = None
    assigned_to: UUID | None = None
