"""Schemas for the JobDiva candidate-sourcing endpoints (Axiom side)."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class JobRequirementItem(BaseModel):
    requirement_id: str
    job_id: str
    region: str
    jobdiva_no: str | None = None
    title: str | None = None
    client: str | None = None
    division: str | None = None
    location: str | None = None
    openings: int | None = None
    fills: int | None = None
    submitted: int = 0
    interviewing: int = 0
    status: str
    age_days: int | None = None
    bill_rate: str | None = None
    skills: list[str] = []


class JobRequirementSummary(BaseModel):
    total: int
    total_openings: int
    total_fills: int
    underfilled: int


class JobRequirementListResponse(BaseModel):
    requirements: list[JobRequirementItem]
    summary: JobRequirementSummary


class JobRequirementSyncRequest(BaseModel):
    # USA | INDIA | ALL
    region: str = "ALL"


class JobRequirementSyncRegionResult(BaseModel):
    region: str
    fetched: int
    upserted: int
    failed: int
    error: str | None = None


class JobRequirementSyncResponse(BaseModel):
    results: list[JobRequirementSyncRegionResult]


class ActivitySyncRequest(BaseModel):
    region: str = "ALL"  # USA | INDIA | ALL
    days: int | None = None  # look-back window; defaults to the configured value


class ActivitySyncResponse(BaseModel):
    results: list[JobRequirementSyncRegionResult]
    window_days: int


# --- Sourcing queue (underfilled roles) ---------------------------------


class SourcingQueueItem(BaseModel):
    requirement_id: str
    job_id: str
    region: str
    title: str | None = None
    client: str | None = None
    location: str | None = None
    openings: int | None = None
    fills: int | None = None
    submitted: int = 0
    interviewing: int = 0
    status: str
    reason: str
    outreach_count: int = 0
    last_outreach_at: datetime | None = None


class SourcingQueueSummary(BaseModel):
    total: int
    awaiting_outreach: int
    outreach_sent: int


class SourcingQueueResponse(BaseModel):
    items: list[SourcingQueueItem]
    summary: SourcingQueueSummary


# --- Job detail + sourcing pipeline -------------------------------------


class PipelineActivity(BaseModel):
    activity_id: str | None = None
    candidate_id: str | None = None
    candidate_name: str | None = None
    candidate_email: str | None = None
    stage: str
    submittal_date: datetime | None = None
    internal_submittal_flag: bool | None = None
    external_submittal_flag: bool | None = None
    interview_flag: bool | None = None
    interview_date: datetime | None = None
    interview_schedule_date: datetime | None = None
    interview_type: str | None = None
    interview_timezone_id: str | None = None
    hire_flag: bool | None = None
    hire_history: str | None = None
    start_status: str | None = None
    start_date: datetime | None = None
    end_date: datetime | None = None
    placement_date: datetime | None = None
    reject_flag: bool | None = None
    reject_reason: str | None = None
    termination_date: datetime | None = None
    termination_reason: str | None = None
    recruiter_name: str | None = None
    sales_name: str | None = None
    agreed_bill_rate: float | None = None
    agreed_pay_rate: float | None = None
    bill_frequency: str | None = None
    currency: str | None = None
    vms_status: str | None = None
    performance_code: str | None = None
    date_updated: datetime | None = None


class PipelineStageCount(BaseModel):
    stage: str
    count: int


class ActivityListItem(BaseModel):
    activity_id: str | None = None
    requirement_id: str | None = None  # jobdiva_job_id, for linking to the job
    region: str
    job_id: str | None = None
    job_title: str | None = None
    job_reference_number: str | None = None
    candidate_name: str | None = None
    candidate_email: str | None = None
    company_name: str | None = None
    stage: str
    submittal_date: datetime | None = None
    interview_date: datetime | None = None
    start_date: datetime | None = None
    recruiter_name: str | None = None
    date_updated: datetime | None = None


class ActivityListResponse(BaseModel):
    activities: list[ActivityListItem]
    total: int
    stage_counts: list[PipelineStageCount]


class JobRequirementDetail(BaseModel):
    # Job
    requirement_id: str
    job_id: str
    region: str
    jobdiva_no: str | None = None
    title: str | None = None
    client: str | None = None
    division: str | None = None
    location: str | None = None
    openings: int | None = None
    fills: int | None = None
    status: str
    age_days: int | None = None
    bill_rate: str | None = None
    skills: list[str] = []
    job_status: str | None = None
    issue_date: datetime | None = None
    job_description: str | None = None
    remarks: str | None = None
    submittal_instruction: str | None = None
    # Pipeline
    pipeline_total: int
    stage_counts: list[PipelineStageCount]
    activities: list[PipelineActivity]
