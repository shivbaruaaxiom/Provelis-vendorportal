from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import BOOLEAN, CHAR, DateTime, ForeignKey, Integer, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin


class Worker(TimestampMixin, Base):
    __tablename__ = "workers"

    worker_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id", ondelete="CASCADE"),
        nullable=True,
    )
    external_worker_id: Mapped[str | None] = mapped_column(
        String,
        nullable=True,
    )
    first_name: Mapped[str | None] = mapped_column(String, nullable=True)
    last_name: Mapped[str | None] = mapped_column(String, nullable=True)
    display_name: Mapped[str] = mapped_column(String, nullable=False)
    default_pay_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    default_bill_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    currency_code: Mapped[str] = mapped_column(
        CHAR(3),
        ForeignKey("currencies.currency_code"),
        nullable=False,
        server_default=text("'USD'"),
    )
    qb_item_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_realm_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_item_name: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_fully_qualified_name: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_sub_item: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    qb_parent_item_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_parent_item_name: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_level: Mapped[int | None] = mapped_column(Integer, nullable=True)
    qb_expense_account_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_income_account_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_tax_code_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_sales_tax_code_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_sales_tax_included: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    qb_purchase_tax_included: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    qb_sync_token: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_environment: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_active: Mapped[bool] = mapped_column(
        BOOLEAN,
        nullable=False,
        server_default=text("true"),
    )
    qb_created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    qb_last_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    vendor: Mapped["Vendor"] = relationship(back_populates="workers")
    po_lines: Mapped[list["QuickbooksPurchaseOrderLine"]] = relationship(
        back_populates="worker"
    )
    invoice_lines: Mapped[list["VendorInvoiceLine"]] = relationship(
        back_populates="worker"
    )
