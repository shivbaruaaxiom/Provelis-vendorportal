from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import (
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import PurchaseOrderLineStatus
from app.models.mixins import TimestampMixin


class QuickbooksPurchaseOrderLine(TimestampMixin, Base):
    __tablename__ = "qb_po_lines"
    __table_args__ = (
        UniqueConstraint("qb_po_id", "qb_line_num", name="uq_qb_po_lines_po_id_line_num"),
    )

    qb_po_line_id: Mapped[str] = mapped_column(String, primary_key=True)
    qb_po_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("qb_purchase_orders.qb_po_id"),
        nullable=False,
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id"),
        nullable=False,
    )
    assignment_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    worker_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("workers.worker_id"),
        nullable=True,
    )
    client_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    external_worker_id: Mapped[str | None] = mapped_column(String, nullable=True)
    work_order_id: Mapped[str | None] = mapped_column(String, nullable=True)
    candidate_name_snapshot: Mapped[str | None] = mapped_column(String, nullable=True)
    week_start: Mapped[date | None] = mapped_column(Date, nullable=True)
    week_end: Mapped[date | None] = mapped_column(Date, nullable=True)
    hours_authorized: Mapped[Decimal | None] = mapped_column(
        Numeric(10, 2),
        nullable=True,
    )
    pay_rate: Mapped[Decimal | None] = mapped_column(Numeric(12, 4), nullable=True)
    expected_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2),
        nullable=True,
    )
    billed_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        nullable=False,
        server_default=text("0"),
    )
    remaining_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2),
        nullable=True,
    )
    line_status: Mapped[PurchaseOrderLineStatus] = mapped_column(
        sa.Enum(PurchaseOrderLineStatus, name="po_line_status", create_type=False),
        nullable=False,
        server_default=text("'OPEN'"),
    )
    qb_customer_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_class_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_line_num: Mapped[int | None] = mapped_column(Integer, nullable=True)
    qb_line_object_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_line_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2),
        nullable=True,
    )
    qb_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    qb_detail_type: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_item_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_tax_code_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_environment: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_realm_id: Mapped[str | None] = mapped_column(String, nullable=True)
    synced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    purchase_order: Mapped["QuickbooksPurchaseOrder"] = relationship(
        back_populates="lines"
    )
    vendor: Mapped["Vendor"] = relationship()
    worker: Mapped["Worker | None"] = relationship(back_populates="po_lines")
    invoice_lines: Mapped[list["VendorInvoiceLine"]] = relationship(
        back_populates="po_line"
    )
