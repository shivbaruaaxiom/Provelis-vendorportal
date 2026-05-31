from __future__ import annotations

from datetime import datetime
from enum import Enum
from uuid import UUID

from sqlalchemy import DateTime, Enum as SAEnum, ForeignKey, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class TicketCategory(str, Enum):
    INVOICE_SUBMISSION_HELP = "INVOICE_SUBMISSION_HELP"
    INVOICE_STATUS = "INVOICE_STATUS"
    COMPLIANCE_DOCUMENT_ISSUE = "COMPLIANCE_DOCUMENT_ISSUE"
    PO_NOT_FOUND = "PO_NOT_FOUND"
    PO_MISMATCH = "PO_MISMATCH"
    HOURS_DISPUTE = "HOURS_DISPUTE"
    RATE_DISPUTE = "RATE_DISPUTE"
    PAYMENT_QUERY = "PAYMENT_QUERY"
    TECH_SUPPORT = "TECH_SUPPORT"
    OTHER = "OTHER"


class TicketPriority(str, Enum):
    LOW = "LOW"
    NORMAL = "NORMAL"
    HIGH = "HIGH"
    URGENT = "URGENT"


class TicketStatus(str, Enum):
    NEW = "NEW"
    OPEN = "OPEN"
    WAITING_ON_AXIOM = "WAITING_ON_AXIOM"
    WAITING_ON_VENDOR = "WAITING_ON_VENDOR"
    RESOLVED = "RESOLVED"
    CLOSED = "CLOSED"


class Ticket(Base):
    __tablename__ = "tickets"

    ticket_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id"),
        nullable=False,
    )
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    ticket_number: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    category: Mapped[TicketCategory] = mapped_column(
        SAEnum(
            TicketCategory,
            name="ticket_category",
            create_type=False,
            native_enum=True,
        ),
        nullable=False,
    )
    priority: Mapped[TicketPriority] = mapped_column(
        SAEnum(
            TicketPriority,
            name="ticket_priority",
            create_type=False,
            native_enum=True,
        ),
        nullable=False,
    )
    status: Mapped[TicketStatus] = mapped_column(
        SAEnum(
            TicketStatus,
            name="ticket_status",
            create_type=False,
            native_enum=True,
        ),
        nullable=False,
    )
    linked_invoice_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    linked_compliance_document_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    linked_compliance_document_version_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    linked_qb_po_id: Mapped[str | None] = mapped_column(String, nullable=True)
    linked_qb_po_line_id: Mapped[str | None] = mapped_column(String, nullable=True)
    subject: Mapped[str] = mapped_column(String, nullable=False)
    assigned_to: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_user_type: Mapped[str | None] = mapped_column(String, nullable=True)
    source_channel: Mapped[str | None] = mapped_column(String, nullable=True)
    linked_assignment_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    assigned_to_internal_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    queue: Mapped[str | None] = mapped_column(String, nullable=True)
    first_response_due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    resolved_due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_message_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_message_by_user_type: Mapped[str | None] = mapped_column(String, nullable=True)
    first_response_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    closed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    closed_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    closed_by_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    closed_by_user_type: Mapped[str | None] = mapped_column(String, nullable=True)
    reopened_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    reopened_by_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    reopened_by_user_type: Mapped[str | None] = mapped_column(String, nullable=True)
    reopened_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("0"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
        onupdate=text("now()"),
    )

    messages: Mapped[list["TicketMessage"]] = relationship(
        back_populates="ticket",
        order_by="TicketMessage.created_at",
    )
    attachments: Mapped[list["TicketAttachment"]] = relationship(
        back_populates="ticket",
        order_by="TicketAttachment.created_at",
    )
    events: Mapped[list["TicketEvent"]] = relationship(
        back_populates="ticket",
        order_by="TicketEvent.created_at.desc()",
    )
    links: Mapped[list["TicketLink"]] = relationship(
        back_populates="ticket",
        cascade="all, delete-orphan",
        order_by="TicketLink.created_at",
    )
    vendor: Mapped["Vendor"] = relationship()
    linked_invoice: Mapped["VendorInvoice | None"] = relationship(
        primaryjoin="foreign(Ticket.linked_invoice_id) == VendorInvoice.invoice_id",
        viewonly=True,
        lazy="noload",
    )
    linked_compliance_document: Mapped["VendorComplianceDocument | None"] = relationship(
        primaryjoin=(
            "foreign(Ticket.linked_compliance_document_id) == "
            "VendorComplianceDocument.document_id"
        ),
        viewonly=True,
        lazy="noload",
    )
    linked_compliance_document_version: Mapped[
        "VendorComplianceDocumentVersion | None"
    ] = relationship(
        primaryjoin=(
            "foreign(Ticket.linked_compliance_document_version_id) == "
            "VendorComplianceDocumentVersion.version_id"
        ),
        viewonly=True,
        lazy="noload",
    )

    @property
    def vendor_name(self) -> str | None:
        return self.vendor.vendor_name if self.vendor is not None else None

    @property
    def linked_invoice_number(self) -> str | None:
        return self.linked_invoice.vendor_invoice_number if self.linked_invoice is not None else None

    @property
    def linked_compliance_document_label(self) -> str | None:
        if self.linked_compliance_document is None:
            return None
        return self.linked_compliance_document.label

    @property
    def linked_compliance_document_version_no(self) -> int | None:
        if self.linked_compliance_document_version is None:
            return None
        return self.linked_compliance_document_version.version_no
