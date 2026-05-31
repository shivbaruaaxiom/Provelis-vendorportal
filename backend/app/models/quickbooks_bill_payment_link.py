from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Numeric, String, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class QuickbooksBillPaymentLink(Base):
    __tablename__ = "qb_bill_payment_links"
    __table_args__ = (
        UniqueConstraint(
            "qb_bill_payment_id",
            "linked_txn_id",
            "linked_txn_type",
            name="uq_qb_bill_payment_links_payment_txn",
        ),
    )

    link_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    qb_bill_payment_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("qb_bill_payments.qb_bill_payment_id"),
        nullable=False,
    )
    qb_bill_id: Mapped[str | None] = mapped_column(String, nullable=True)
    linked_txn_id: Mapped[str] = mapped_column(String, nullable=False)
    linked_txn_type: Mapped[str | None] = mapped_column(String, nullable=True)
    linked_txn_line_id: Mapped[str | None] = mapped_column(String, nullable=True)
    linked_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    qb_environment: Mapped[str | None] = mapped_column(String, nullable=True)
    detail_json: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )

    bill_payment: Mapped["QuickbooksBillPayment"] = relationship(back_populates="links")
