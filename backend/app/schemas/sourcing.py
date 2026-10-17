"""Schemas for the candidate-sourcing domain (vendor profiles, match, outreach)."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


# --- Vendor profiles -----------------------------------------------------


class VendorProfileItem(BaseModel):
    vendor_id: str
    vendor_name: str
    email: str | None = None
    has_email: bool = False
    specializations: list[str] = []
    industries: list[str] = []
    locations: list[str] = []
    description: str | None = None
    candidate_count: int = 0
    updated_at: datetime | None = None


class VendorProfileListResponse(BaseModel):
    profiles: list[VendorProfileItem]


class VendorProfileUpdateRequest(BaseModel):
    specializations: list[str] | None = None
    industries: list[str] | None = None
    locations: list[str] | None = None
    description: str | None = None


# --- Matching ------------------------------------------------------------


class VendorMatchItem(BaseModel):
    vendor_id: str
    vendor_name: str
    email: str | None = None
    has_email: bool = False
    score: int
    matched_terms: list[str] = []
    specializations: list[str] = []
    candidate_count: int = 0


class VendorMatchRequest(BaseModel):
    requirement_id: str | None = None  # synced job -> use its JD
    jd_text: str | None = None  # ad-hoc pasted/uploaded JD


class VendorMatchResponse(BaseModel):
    jd_keywords: list[str]
    matches: list[VendorMatchItem]
    total_vendors: int
    source: str  # "requirement" | "jd_text"


# --- Outreach ------------------------------------------------------------


class OutreachSendRequest(BaseModel):
    requirement_id: str | None = None
    jd_text: str | None = None
    subject: str | None = None
    message: str | None = None
    vendor_ids: list[str]


class OutreachRecipient(BaseModel):
    vendor_id: str
    vendor_name: str
    email: str | None = None
    will_send: bool = False  # false when no email on file


class OutreachPreviewResponse(BaseModel):
    subject: str
    text_body: str
    html_body: str
    recipients: list[OutreachRecipient]
    send_count: int  # recipients that will actually receive it
    skip_count: int  # recipients without an email


class OutreachSendResultItem(BaseModel):
    vendor_id: str
    vendor_name: str
    email: str | None = None
    status: str  # SENT | SKIPPED | FAILED
    error: str | None = None


class OutreachSendResponse(BaseModel):
    results: list[OutreachSendResultItem]
    sent: int
    failed: int
    skipped: int


# --- Outreach log (sent history) ----------------------------------------


class OutreachLogItem(BaseModel):
    outreach_id: str
    vendor_id: str
    vendor_name: str
    requirement_id: str | None = None
    job_title: str | None = None
    region: str | None = None
    recipient_email: str | None = None
    subject: str | None = None
    status: str
    error_message: str | None = None
    match_score: int | None = None
    matched_terms: list[str] | None = None
    jd_excerpt: str | None = None
    sent_at: datetime | None = None
    replied_at: datetime | None = None
    created_at: datetime | None = None


class OutreachLogResponse(BaseModel):
    items: list[OutreachLogItem]
    total: int
    sent: int
    failed: int
    skipped: int
    vendors_contacted: int


# --- Vendor submissions (candidates received) ---------------------------


class SubmissionItem(BaseModel):
    submission_id: str
    vendor_id: str
    vendor_name: str
    requirement_id: str | None = None
    job_title: str | None = None
    candidate_name: str
    candidate_email: str | None = None
    candidate_phone: str | None = None
    current_location: str | None = None
    availability: str | None = None
    pay_rate: str | None = None
    resume_url: str | None = None
    resume_file_name: str | None = None
    resume_storage_url: str | None = None
    source: str = "MANUAL"
    notes: str | None = None
    status: str
    jobdiva_candidate_id: str | None = None
    jobdiva_submittal_id: str | None = None
    pushed_at: datetime | None = None
    push_error: str | None = None
    created_at: datetime | None = None


class SubmissionListResponse(BaseModel):
    items: list[SubmissionItem]
    total: int
    new_count: int
    in_review_count: int
    pushed_count: int
    rejected_count: int


class SubmissionCreateRequest(BaseModel):
    vendor_id: str
    candidate_name: str
    requirement_id: str | None = None
    job_title: str | None = None
    candidate_email: str | None = None
    candidate_phone: str | None = None
    current_location: str | None = None
    availability: str | None = None
    pay_rate: str | None = None
    resume_url: str | None = None
    notes: str | None = None


class SubmissionStatusUpdateRequest(BaseModel):
    status: str  # NEW | IN_REVIEW | PUSHED_TO_JOBDIVA | REJECTED


# --- Inbound reply ingestion --------------------------------------------


class InboundPollResponse(BaseModel):
    scanned: int
    new: int
    matched_created: int
    no_token: int
    no_match: int
    duplicates: int
    errors: int
    notes: list[str] = []
