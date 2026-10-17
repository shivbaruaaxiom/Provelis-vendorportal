"""Schemas for the vendor availability survey."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel

QuestionType = Literal["tags", "select", "multiselect", "number", "textarea"]


class SurveyQuestion(BaseModel):
    id: str
    label: str
    type: QuestionType
    options: list[str] | None = None
    required: bool = False
    placeholder: str | None = None
    help_text: str | None = None


# ---- Public (vendor-facing) ----------------------------------------------------


class SurveyContextResponse(BaseModel):
    vendor_name: str
    already_responded: bool
    questions: list[SurveyQuestion]
    answers: dict[str, Any] | None = None


class SurveySubmitRequest(BaseModel):
    token: str
    answers: dict[str, Any]


class SurveySubmitResponse(BaseModel):
    ok: bool
    vendor_name: str


# ---- Axiom (internal) ----------------------------------------------------------


class SurveySendRequest(BaseModel):
    # Frontend passes its origin so the emailed link points at the right host.
    survey_base_url: str
    # Optional explicit vendor selection. When omitted, every active vendor is
    # considered (legacy behaviour).
    vendor_ids: list[str] | None = None


class SurveySendResponse(BaseModel):
    total: int
    sent: int
    failed: int
    skipped: int


class SurveyPreviewRequest(BaseModel):
    survey_base_url: str | None = None


class SurveyRecipientPreview(BaseModel):
    vendor_id: str
    vendor_name: str
    email: str | None
    will_send: bool


class SurveyPreviewResponse(BaseModel):
    subject: str
    text_body: str
    html_body: str
    questions: list["SurveyQuestion"]
    recipients: list[SurveyRecipientPreview]
    total: int
    send_count: int
    skip_count: int


class SurveyRecipientItem(BaseModel):
    vendor_id: str
    vendor_name: str
    email: str | None
    status: str
    error_message: str | None = None
    sent_at: datetime | None = None
    opened_at: datetime | None = None
    responded_at: datetime | None = None
    answers: dict[str, Any] | None = None


class SurveyStatusResponse(BaseModel):
    questions: list[SurveyQuestion]
    recipients: list[SurveyRecipientItem]
    active_vendor_count: int
    sent: int
    failed: int
    opened: int
    responded: int
