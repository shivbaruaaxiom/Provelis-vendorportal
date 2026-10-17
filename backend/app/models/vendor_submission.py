from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, String, Text, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin


class VendorSubmission(TimestampMixin, Base):
    """A candidate a vendor submitted for a role (manually captured for now)."""

    __tablename__ = "vendor_submissions"

    submission_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id", ondelete="CASCADE"),
        nullable=False,
    )
    requirement_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("jobdiva_jobs.jobdiva_job_id", ondelete="SET NULL"),
        nullable=True,
    )
    job_title: Mapped[str | None] = mapped_column(String, nullable=True)
    outreach_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_outreach.outreach_id", ondelete="SET NULL"),
        nullable=True,
    )

    candidate_name: Mapped[str] = mapped_column(String, nullable=False)
    candidate_email: Mapped[str | None] = mapped_column(String, nullable=True)
    candidate_phone: Mapped[str | None] = mapped_column(String, nullable=True)
    current_location: Mapped[str | None] = mapped_column(String, nullable=True)
    availability: Mapped[str | None] = mapped_column(String, nullable=True)
    pay_rate: Mapped[str | None] = mapped_column(String, nullable=True)
    resume_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[str] = mapped_column(String, nullable=False, server_default=text("'NEW'"))

    # MANUAL (logged by Axiom) | EMAIL (auto-ingested vendor reply)
    source: Mapped[str] = mapped_column(String, nullable=False, server_default=text("'MANUAL'"))
    inbound_email_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_inbound_emails.inbound_email_id", ondelete="SET NULL"),
        nullable=True,
    )
    resume_file_name: Mapped[str | None] = mapped_column(String, nullable=True)
    resume_bucket: Mapped[str | None] = mapped_column(String, nullable=True)
    resume_storage_path: Mapped[str | None] = mapped_column(String, nullable=True)
    resume_storage_url: Mapped[str | None] = mapped_column(String, nullable=True)
    resume_content_type: Mapped[str | None] = mapped_column(String, nullable=True)

    # JobDiva push traceability (set when manually pushed by an Axiom user).
    jobdiva_candidate_id: Mapped[str | None] = mapped_column(String, nullable=True)
    jobdiva_submittal_id: Mapped[str | None] = mapped_column(String, nullable=True)
    pushed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    push_error: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_by_internal_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("internal_users.internal_user_id"),
        nullable=True,
    )
