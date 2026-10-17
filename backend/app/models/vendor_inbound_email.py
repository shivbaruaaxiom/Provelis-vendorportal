from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import BOOLEAN, DateTime, ForeignKey, String, Text, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin


class VendorInboundEmail(TimestampMixin, Base):
    """A scanned inbound email (vendor reply) from the MS Graph mailbox."""

    __tablename__ = "vendor_inbound_emails"

    inbound_email_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )

    graph_message_id: Mapped[str] = mapped_column(String, nullable=False)
    graph_conversation_id: Mapped[str | None] = mapped_column(String, nullable=True)
    mailbox_upn: Mapped[str | None] = mapped_column(String, nullable=True)

    sender_address: Mapped[str | None] = mapped_column(String, nullable=True)
    sender_name: Mapped[str | None] = mapped_column(String, nullable=True)
    subject: Mapped[str | None] = mapped_column(Text, nullable=True)
    body_preview: Mapped[str | None] = mapped_column(Text, nullable=True)
    has_attachments: Mapped[bool] = mapped_column(
        BOOLEAN, nullable=False, server_default=text("false")
    )
    received_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    thread_token: Mapped[str | None] = mapped_column(String, nullable=True)
    matched_outreach_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_outreach.outreach_id", ondelete="SET NULL"),
        nullable=True,
    )
    created_submission_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), nullable=True
    )

    decision: Mapped[str] = mapped_column(String, nullable=False, server_default=text("'PENDING'"))
    decision_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    processed: Mapped[bool] = mapped_column(
        BOOLEAN, nullable=False, server_default=text("false")
    )
