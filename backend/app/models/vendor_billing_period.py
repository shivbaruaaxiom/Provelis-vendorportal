from __future__ import annotations

from datetime import date
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import Boolean, Date, Integer, String, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.enums import VendorBillingFrequency
from app.models.mixins import TimestampMixin


class VendorBillingPeriod(TimestampMixin, Base):
    __tablename__ = "vendor_billing_periods"
    __table_args__ = (
        UniqueConstraint(
            "billing_frequency",
            "period_label",
            name="uq_vendor_billing_periods_frequency_label",
        ),
        UniqueConstraint(
            "billing_frequency",
            "period_year",
            "period_sequence",
            name="uq_vendor_billing_periods_frequency_year_sequence",
        ),
    )

    billing_period_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    billing_frequency: Mapped[VendorBillingFrequency] = mapped_column(
        sa.Enum(VendorBillingFrequency, name="vendor_billing_frequency", create_type=False),
        nullable=False,
    )
    period_label: Mapped[str] = mapped_column(String, nullable=False)
    period_year: Mapped[int] = mapped_column(Integer, nullable=False)
    period_sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    scheduled_pay_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("true"),
    )
