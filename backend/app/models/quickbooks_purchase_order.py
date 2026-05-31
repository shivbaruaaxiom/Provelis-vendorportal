from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import CHAR, Date, DateTime, ForeignKey, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import PurchaseOrderStatus
from app.models.mixins import TimestampMixin


class QuickbooksPurchaseOrder(TimestampMixin, Base):
    __tablename__ = "qb_purchase_orders"

    qb_po_id: Mapped[str] = mapped_column(String, primary_key=True)
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id"),
        nullable=False,
    )
    po_number: Mapped[str] = mapped_column(String, nullable=False)
    currency_code: Mapped[str] = mapped_column(
        CHAR(3),
        ForeignKey("currencies.currency_code"),
        nullable=False,
        server_default=text("'USD'"),
    )
    status: Mapped[PurchaseOrderStatus] = mapped_column(
        sa.Enum(PurchaseOrderStatus, name="po_status", create_type=False),
        nullable=False,
        server_default=text("'OPEN'"),
    )
    qb_doc_number: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_object_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_txn_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    qb_sync_token: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_environment: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_realm_id: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_total_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2),
        nullable=True,
    )
    qb_total_tax: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    qb_global_tax_calculation: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_po_status: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_email_status: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_po_email: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_expected_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    qb_private_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    qb_vendor_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_ap_account_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_ap_account_name: Mapped[str | None] = mapped_column(String, nullable=True)
    qb_vendor_addr_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    qb_ship_addr_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    qb_tax_detail_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    qb_created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    qb_last_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    synced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    vendor: Mapped["Vendor"] = relationship()
    lines: Mapped[list["QuickbooksPurchaseOrderLine"]] = relationship(
        back_populates="purchase_order"
    )
