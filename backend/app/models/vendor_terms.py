from __future__ import annotations

from datetime import date
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import BOOLEAN, CHAR, Date, Integer, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import PayoutPolicy
from app.models.enums import VendorBillingFrequency
from app.models.enums import VendorPartialReleaseMinUnit
from app.models.enums import VendorPaymentReleaseBasis
from app.models.enums import VendorTermsSource
from app.models.mixins import TimestampMixin


class VendorTerms(TimestampMixin, Base):
    __tablename__ = "vendor_terms"

    vendor_terms_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        sa.ForeignKey("vendors.vendor_id", ondelete="CASCADE"),
        nullable=False,
    )
    agreement_reference: Mapped[str | None] = mapped_column(Text, nullable=True)
    sow_reference: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[VendorTermsSource] = mapped_column(
        sa.Enum(VendorTermsSource, name="vendor_terms_source", create_type=False),
        nullable=False,
        server_default=text("'ADMIN'"),
    )
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    effective_to: Mapped[date | None] = mapped_column(Date, nullable=True)
    billing_frequency: Mapped[VendorBillingFrequency | None] = mapped_column(
        sa.Enum(VendorBillingFrequency, name="vendor_billing_frequency", create_type=False),
        nullable=True,
    )
    invoice_calendar_rule: Mapped[str | None] = mapped_column(Text, nullable=True)
    work_week_start_day: Mapped[int | None] = mapped_column(Integer, nullable=True)
    work_week_end_day: Mapped[int | None] = mapped_column(Integer, nullable=True)
    payment_terms_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    payment_terms_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    payment_release_basis: Mapped[VendorPaymentReleaseBasis | None] = mapped_column(
        sa.Enum(
            VendorPaymentReleaseBasis,
            name="vendor_payment_release_basis",
            create_type=False,
        ),
        nullable=True,
    )
    contingent_on_client_payment: Mapped[bool | None] = mapped_column(
        BOOLEAN,
        nullable=True,
    )
    payout_policy: Mapped[PayoutPolicy | None] = mapped_column(
        sa.Enum(PayoutPolicy, name="payout_policy", create_type=False),
        nullable=True,
    )
    partial_release_min_unit: Mapped[VendorPartialReleaseMinUnit | None] = mapped_column(
        sa.Enum(
            VendorPartialReleaseMinUnit,
            name="vendor_partial_release_min_unit",
            create_type=False,
        ),
        nullable=True,
    )
    partial_release_min_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2),
        nullable=True,
    )
    currency_code: Mapped[str | None] = mapped_column(
        CHAR(3),
        sa.ForeignKey("currencies.currency_code"),
        nullable=True,
    )
    payment_method: Mapped[str | None] = mapped_column(Text, nullable=True)
    payment_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_default: Mapped[bool] = mapped_column(
        BOOLEAN,
        nullable=False,
        server_default=text("false"),
    )
    is_active: Mapped[bool] = mapped_column(
        BOOLEAN,
        nullable=False,
        server_default=text("true"),
    )
    created_by: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    updated_by: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)

    vendor: Mapped["Vendor"] = relationship(back_populates="terms")
