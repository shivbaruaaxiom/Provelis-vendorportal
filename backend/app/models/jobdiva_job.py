from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import BOOLEAN, DateTime, Integer, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin


class JobDivaJob(TimestampMixin, Base):
    """Mirror of a JobDiva job order (from /bi/OpenJobsList + /bi/JobDetail).

    One row per (job_id, region). ``region`` (USA | INDIA) is always set so each
    job is attributable to its source JobDiva environment.
    """

    __tablename__ = "jobdiva_jobs"

    jobdiva_job_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )

    # Identity / region
    job_id: Mapped[str] = mapped_column(String, nullable=False)
    region: Mapped[str] = mapped_column(String, nullable=False)
    jobdiva_no: Mapped[str | None] = mapped_column(String, nullable=True)
    optional_reference_no: Mapped[str | None] = mapped_column(String, nullable=True)

    # Ownership / client
    division_id: Mapped[str | None] = mapped_column(String, nullable=True)
    division_name: Mapped[str | None] = mapped_column(String, nullable=True)
    company_id: Mapped[str | None] = mapped_column(String, nullable=True)
    company_name: Mapped[str | None] = mapped_column(String, nullable=True)
    primary_recruiter_id: Mapped[str | None] = mapped_column(String, nullable=True)
    primary_sales_id: Mapped[str | None] = mapped_column(String, nullable=True)
    primary_owner_id: Mapped[str | None] = mapped_column(String, nullable=True)
    contact_id: Mapped[str | None] = mapped_column(String, nullable=True)
    contact_name: Mapped[str | None] = mapped_column(String, nullable=True)

    # Dates
    issue_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    date_updated: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    start_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    end_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    submittal_due: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Demand / status
    position_type: Mapped[str | None] = mapped_column(String, nullable=True)
    job_status: Mapped[str | None] = mapped_column(String, nullable=True)
    title: Mapped[str | None] = mapped_column(Text, nullable=True)
    openings: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fills: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_allowed_submittals: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Location
    city: Mapped[str | None] = mapped_column(String, nullable=True)
    state: Mapped[str | None] = mapped_column(String, nullable=True)
    zipcode: Mapped[str | None] = mapped_column(String, nullable=True)
    country: Mapped[str | None] = mapped_column(String, nullable=True)
    onsite_flexibility: Mapped[str | None] = mapped_column(String, nullable=True)
    remote_percentage: Mapped[str | None] = mapped_column(String, nullable=True)

    # Rates
    bill_rate_min: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    bill_rate_max: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    bill_frequency: Mapped[str | None] = mapped_column(String, nullable=True)
    pay_rate_min: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    pay_rate_max: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    pay_frequency: Mapped[str | None] = mapped_column(String, nullable=True)
    currency: Mapped[str | None] = mapped_column(String, nullable=True)
    priority: Mapped[str | None] = mapped_column(String, nullable=True)

    # Detail (from /bi/JobDetail)
    job_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    skills: Mapped[str | None] = mapped_column(Text, nullable=True)
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    submittal_instruction: Mapped[str | None] = mapped_column(Text, nullable=True)
    detail_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Raw + sync bookkeeping
    raw_payload_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    sync_status: Mapped[str] = mapped_column(
        String,
        nullable=False,
        server_default=text("'pending'"),
    )
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
