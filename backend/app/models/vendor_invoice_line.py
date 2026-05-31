from __future__ import annotations

from datetime import date
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import Date, ForeignKey, Numeric, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import MatchStatus
from app.models.mixins import TimestampMixin


class VendorInvoiceLine(TimestampMixin, Base):
    __tablename__ = "vendor_invoice_lines"
    __table_args__ = (
        UniqueConstraint(
            "invoice_id",
            "qb_po_line_id",
            name="uq_vendor_invoice_lines_invoice_po_line",
        ),
    )

    invoice_line_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    invoice_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_invoices.invoice_id", ondelete="CASCADE"),
        nullable=False,
    )
    qb_po_line_id: Mapped[str | None] = mapped_column(
        String,
        ForeignKey("qb_po_lines.qb_po_line_id"),
        nullable=True,
    )
    worker_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("workers.worker_id"),
        nullable=True,
    )
    external_worker_id: Mapped[str | None] = mapped_column(String, nullable=True)
    candidate_name_snapshot: Mapped[str | None] = mapped_column(String, nullable=True)
    week_start: Mapped[date | None] = mapped_column(Date, nullable=True)
    week_end: Mapped[date | None] = mapped_column(Date, nullable=True)
    hours_billed: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    pay_rate: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    line_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    match_status: Mapped[MatchStatus] = mapped_column(
        sa.Enum(MatchStatus, name="match_status", create_type=False),
        nullable=False,
        server_default=text("'MATCHED'"),
    )
    match_reason_code: Mapped[str | None] = mapped_column(String, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    invoice: Mapped["VendorInvoice"] = relationship(back_populates="lines")
    po_line: Mapped["QuickbooksPurchaseOrderLine | None"] = relationship(
        back_populates="invoice_lines"
    )
    worker: Mapped["Worker | None"] = relationship(back_populates="invoice_lines")
