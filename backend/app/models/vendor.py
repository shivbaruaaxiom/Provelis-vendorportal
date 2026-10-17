from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import BOOLEAN, CHAR, DateTime, Numeric, String, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import PayoutPolicy, VendorStatus
from app.models.mixins import TimestampMixin


class Vendor(TimestampMixin, Base):
    __tablename__ = "vendors"

    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    qb_vendor_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_realm_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_display_name: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_company_name: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_primary_email: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_primary_phone: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_account_number: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_t4a_eligible: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    qb_t5018_eligible: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    qb_sync_token: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_environment: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_active: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    qb_created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    qb_last_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    vendor_code: Mapped[str | None] = mapped_column(String, nullable=True)
    vendor_name: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[VendorStatus] = mapped_column(
        sa.Enum(VendorStatus, name="vendor_status", create_type=False),
        nullable=False,
        server_default=text("'ACTIVE'"),
    )
    payout_policy: Mapped[PayoutPolicy | None] = mapped_column(
        sa.Enum(PayoutPolicy, name="payout_policy", create_type=False),
        nullable=True,
    )
    partial_release_min_unit: Mapped[str] = mapped_column(
        String,
        nullable=False,
        server_default=text("'WEEK'"),
    )
    partial_release_min_amount: Mapped[Decimal | None] = mapped_column(
        Numeric,
        nullable=True,
    )
    currency_code: Mapped[str | None] = mapped_column(
        CHAR(3),
        sa.ForeignKey("currencies.currency_code"),
        nullable=True,
    )
    payment_terms_text: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_bill_addr_line1: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_bill_addr_line2: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_bill_addr_city: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_bill_addr_country_sub_division_code: Mapped[str | None] = mapped_column(
        String, nullable=True
    )
    qb_bill_addr_postal_code: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_bill_addr_country: Mapped[str | None] = mapped_column(String, nullable=True)

    users: Mapped[list["VendorUser"]] = relationship(back_populates="vendor")
    invites: Mapped[list["VendorUserInvite"]] = relationship(back_populates="vendor")
    invoices: Mapped[list["VendorInvoice"]] = relationship(
        back_populates="vendor",
        order_by="VendorInvoice.created_at.desc()",
    )
    workers: Mapped[list["Worker"]] = relationship(
        back_populates="vendor",
        order_by="Worker.display_name",
    )
    terms: Mapped[list["VendorTerms"]] = relationship(
        back_populates="vendor",
        order_by="VendorTerms.effective_from.desc()",
        cascade="all, delete-orphan",
    )
    change_requests: Mapped[list["VendorChangeRequest"]] = relationship(
        back_populates="vendor",
        order_by="VendorChangeRequest.requested_at.desc()",
        cascade="all, delete-orphan",
    )
    compliance_documents: Mapped[list["VendorComplianceDocument"]] = relationship(
        back_populates="vendor",
        order_by="VendorComplianceDocument.document_type",
        cascade="all, delete-orphan",
    )
    compliance_document_versions: Mapped[list["VendorComplianceDocumentVersion"]] = relationship(
        back_populates="vendor",
        order_by="VendorComplianceDocumentVersion.submitted_at.desc()",
    )
    compliance_document_events: Mapped[list["VendorComplianceDocumentEvent"]] = relationship(
        back_populates="vendor",
        order_by="VendorComplianceDocumentEvent.created_at.desc()",
    )
