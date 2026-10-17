from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import BOOLEAN, DateTime, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin


class JobDivaActivity(TimestampMixin, Base):
    """Mirror of a JobDiva pipeline activity record.

    Source: /bi/NewUpdatedSubmittalInterviewHireActivityRecords. Each row is a
    candidate's record against a job order and carries the full recruitment
    lifecycle — submittal, interview (schedule/type/timezone), hire, start,
    placement, rejection, termination — plus the people, rates and timestamps
    JobDiva tracks. Counted per (region, job_id) to size a job's pipeline.
    """

    __tablename__ = "jobdiva_activities"

    jobdiva_activity_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )

    # Identity / region / job link
    activity_id: Mapped[str | None] = mapped_column(String, nullable=True)
    region: Mapped[str] = mapped_column(String, nullable=False)
    candidate_id: Mapped[str | None] = mapped_column(String, nullable=True)
    job_id: Mapped[str | None] = mapped_column(String, nullable=True)
    job_reference_number: Mapped[str | None] = mapped_column(String, nullable=True)
    job_title: Mapped[str | None] = mapped_column(String, nullable=True)

    # Candidate
    candidate_first_name: Mapped[str | None] = mapped_column(String, nullable=True)
    candidate_last_name: Mapped[str | None] = mapped_column(String, nullable=True)
    candidate_email: Mapped[str | None] = mapped_column(String, nullable=True)
    candidate_name: Mapped[str | None] = mapped_column(String, nullable=True)

    # Company / contact / division
    company_id: Mapped[str | None] = mapped_column(String, nullable=True)
    company_name: Mapped[str | None] = mapped_column(String, nullable=True)
    contact_id: Mapped[str | None] = mapped_column(String, nullable=True)
    contact_first_name: Mapped[str | None] = mapped_column(String, nullable=True)
    contact_last_name: Mapped[str | None] = mapped_column(String, nullable=True)
    division: Mapped[str | None] = mapped_column(String, nullable=True)

    # People — recruiter / sales / acting user
    primary_recruiter_id: Mapped[str | None] = mapped_column(String, nullable=True)
    primary_recruiter_name: Mapped[str | None] = mapped_column(String, nullable=True)
    primary_sales_id: Mapped[str | None] = mapped_column(String, nullable=True)
    primary_sales_first_name: Mapped[str | None] = mapped_column(String, nullable=True)
    primary_sales_last_name: Mapped[str | None] = mapped_column(String, nullable=True)
    user_id: Mapped[str | None] = mapped_column(String, nullable=True)
    user_first_name: Mapped[str | None] = mapped_column(String, nullable=True)
    user_last_name: Mapped[str | None] = mapped_column(String, nullable=True)
    updated_by_user_id: Mapped[str | None] = mapped_column(String, nullable=True)

    # Stage: submittal
    submittal_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    internal_submittal_flag: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    external_submittal_flag: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)

    # Stage: reject
    reject_flag: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    reject_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    internal_reject_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    external_reject_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Stage: interview
    interview_flag: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    interview_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    interview_schedule_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    interview_timezone_id: Mapped[str | None] = mapped_column(String, nullable=True)
    interview_type: Mapped[str | None] = mapped_column(String, nullable=True)

    # Stage: hire / start / placement
    hire_flag: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    hire_history: Mapped[str | None] = mapped_column(String, nullable=True)
    placement_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    start_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    end_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    start_status: Mapped[str | None] = mapped_column(String, nullable=True)

    # Stage: termination
    termination_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    termination_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    termination_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Status / performance
    vms_status: Mapped[str | None] = mapped_column(String, nullable=True)
    performance_code: Mapped[str | None] = mapped_column(String, nullable=True)

    # Financial
    quoted_bill_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    agreed_bill_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    agreed_pay_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    agreed_on: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    bill_frequency: Mapped[str | None] = mapped_column(String, nullable=True)
    pay_frequency: Mapped[str | None] = mapped_column(String, nullable=True)
    bill_rate_currency: Mapped[str | None] = mapped_column(String, nullable=True)
    currency: Mapped[str | None] = mapped_column(String, nullable=True)
    corp_to_corp: Mapped[bool | None] = mapped_column(BOOLEAN, nullable=True)
    fee: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    fee_percent: Mapped[Decimal | None] = mapped_column(Numeric(9, 4), nullable=True)
    fee_type: Mapped[str | None] = mapped_column(String, nullable=True)

    # JobDiva-side timestamps
    date_created: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    date_updated: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    date_user_field_updated: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Raw + sync bookkeeping
    raw_payload_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
