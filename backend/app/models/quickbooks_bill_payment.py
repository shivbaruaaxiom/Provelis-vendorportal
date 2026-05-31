from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import CHAR, Date, DateTime, ForeignKey, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin


class QuickbooksBillPayment(TimestampMixin, Base):
    __tablename__ = "qb_bill_payments"

    qb_bill_payment_id: Mapped[str] = mapped_column(String, primary_key=True)
    vendor_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id"),
        nullable=True,
    )
    qb_vendor_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    txn_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    currency_code: Mapped[str] = mapped_column(
        CHAR(3),
        ForeignKey("currencies.currency_code"),
        nullable=False,
        default="USD",
    )
    total_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    private_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    pay_type: Mapped[str | None] = mapped_column(String, nullable=True)
    check_num: Mapped[str | None] = mapped_column(String, nullable=True)
    payment_ref_num: Mapped[str | None] = mapped_column(String, nullable=True)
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
    links: Mapped[list["QuickbooksBillPaymentLink"]] = relationship(
        back_populates="bill_payment",
        cascade="all, delete-orphan",
    )
