from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class InvoiceLifecycleEvent(Base):
    __tablename__ = "invoice_lifecycle_events"
    __table_args__ = (
        Index("ix_invoice_lifecycle_events_invoice_id_event_at", "invoice_id", "event_at"),
    )

    event_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    invoice_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_invoices.invoice_id", ondelete="CASCADE"),
        nullable=False,
    )
    event_type: Mapped[str] = mapped_column(String(80), nullable=False)
    actor_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    event_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    internal_title: Mapped[str] = mapped_column(String(255), nullable=False)
    internal_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    vendor_title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    vendor_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    metadata_json: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )

    invoice: Mapped["VendorInvoice"] = relationship(back_populates="lifecycle_events")
