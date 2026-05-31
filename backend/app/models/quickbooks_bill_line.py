from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin


class QuickbooksBillLine(TimestampMixin, Base):
    __tablename__ = "qb_bill_lines"
    __table_args__ = (
        UniqueConstraint("qb_bill_id", "qb_line_num", name="uq_qb_bill_lines_bill_id_line_num"),
    )

    qb_bill_line_id: Mapped[str] = mapped_column(String, primary_key=True)
    qb_bill_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("qb_bills.qb_bill_id", ondelete="CASCADE"),
        nullable=False,
    )
    invoice_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_invoices.invoice_id", ondelete="SET NULL"),
        nullable=True,
    )
    invoice_line_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_invoice_lines.invoice_line_id", ondelete="SET NULL"),
        nullable=True,
    )
    qb_po_line_id: Mapped[str | None] = mapped_column(
        String,
        ForeignKey("qb_po_lines.qb_po_line_id", ondelete="SET NULL"),
        nullable=True,
    )
    vendor_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id", ondelete="SET NULL"),
        nullable=True,
    )
    worker_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("workers.worker_id", ondelete="SET NULL"),
        nullable=True,
    )
    candidate_name_snapshot: Mapped[str | None] = mapped_column(String, nullable=True)
    week_start: Mapped[date | None] = mapped_column(Date, nullable=True)
    week_end: Mapped[date | None] = mapped_column(Date, nullable=True)
    hours_billed: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    pay_rate: Mapped[Decimal | None] = mapped_column(Numeric(12, 4), nullable=True)
    line_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    qb_line_num: Mapped[int | None] = mapped_column(Integer, nullable=True)
    qb_line_object_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_detail_type: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_item_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_account_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_tax_code_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_billable_status: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_linked_txn_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_linked_txn_type: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_linked_txn_line_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    qb_environment: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_realm_id: Mapped[str | None] = mapped_column(String, nullable=True)
    synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    raw_payload_json: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)

    bill: Mapped["QuickbooksBill"] = relationship(back_populates="lines")
    invoice: Mapped["VendorInvoice | None"] = relationship()
    invoice_line: Mapped["VendorInvoiceLine | None"] = relationship()
    po_line: Mapped["QuickbooksPurchaseOrderLine | None"] = relationship()
    vendor: Mapped["Vendor | None"] = relationship()
    worker: Mapped["Worker | None"] = relationship()
