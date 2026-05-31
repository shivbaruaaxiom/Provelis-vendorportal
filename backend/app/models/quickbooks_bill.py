from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import CHAR, Date, DateTime, ForeignKey, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin


class QuickbooksBill(TimestampMixin, Base):
    __tablename__ = "qb_bills"

    qb_bill_id: Mapped[str] = mapped_column(String, primary_key=True)
    invoice_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_invoices.invoice_id", ondelete="SET NULL"),
        nullable=True,
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id"),
        nullable=False,
    )
    doc_number: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_vendor_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_object_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_realm_id: Mapped[str | None] = mapped_column(String, nullable=True)
    txn_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    currency_code: Mapped[str] = mapped_column(
        CHAR(3),
        ForeignKey("currencies.currency_code"),
        nullable=False,
        default="USD",
    )
    total_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    balance_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    private_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    memo: Mapped[str | None] = mapped_column(Text, nullable=True)
    qb_ap_account_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_ap_account_name: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_sales_term_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_total_tax: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    qb_global_tax_calculation: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_vendor_addr_json: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    qb_tax_detail_json: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    qb_sync_token: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_environment: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    qb_last_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    raw_payload_json: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)

    vendor: Mapped["Vendor"] = relationship()
    invoice: Mapped["VendorInvoice | None"] = relationship(back_populates="quickbooks_bill")
    lines: Mapped[list["QuickbooksBillLine"]] = relationship(
        back_populates="bill",
        cascade="all, delete-orphan",
    )
