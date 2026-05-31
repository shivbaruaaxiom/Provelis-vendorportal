from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import CHAR, Date, DateTime, Numeric, String, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import VendorInvoiceStatus
from app.models.mixins import TimestampMixin


class VendorInvoice(TimestampMixin, Base):
    __tablename__ = "vendor_invoices"

    invoice_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        sa.ForeignKey("vendors.vendor_id", ondelete="CASCADE"),
        nullable=False,
    )
    vendor_invoice_number: Mapped[str] = mapped_column(String, nullable=False)
    invoice_month: Mapped[date] = mapped_column(Date, nullable=False)
    invoice_date: Mapped[date] = mapped_column(Date, nullable=False)
    currency_code: Mapped[str] = mapped_column(
        CHAR(3),
        sa.ForeignKey("currencies.currency_code"),
        nullable=False,
        server_default=text("'USD'"),
    )
    total_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    status: Mapped[VendorInvoiceStatus] = mapped_column(
        sa.Enum(VendorInvoiceStatus, name="vendor_invoice_status", create_type=False),
        nullable=False,
        server_default=text("'DRAFT'"),
    )
    qb_bill_id: Mapped[str | None] = mapped_column(String, nullable=True)
    submitted_by_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        sa.ForeignKey("vendor_users.user_id"),
        nullable=True,
    )
    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    validated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    approved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    paid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    vendor: Mapped["Vendor"] = relationship(back_populates="invoices")
    submitted_by_user: Mapped["VendorUser | None"] = relationship(
        back_populates="submitted_invoices",
        foreign_keys=[submitted_by_user_id],
    )
    files: Mapped[list["VendorInvoiceFile"]] = relationship(
        back_populates="invoice",
        order_by="VendorInvoiceFile.uploaded_at.desc()",
        cascade="all, delete-orphan",
    )
    lines: Mapped[list["VendorInvoiceLine"]] = relationship(
        back_populates="invoice",
        order_by="VendorInvoiceLine.week_start",
        cascade="all, delete-orphan",
    )
    quickbooks_bill: Mapped["QuickbooksBill | None"] = relationship(
        back_populates="invoice",
        uselist=False,
    )
    lifecycle_events: Mapped[list["InvoiceLifecycleEvent"]] = relationship(
        back_populates="invoice",
        cascade="all, delete-orphan",
    )
