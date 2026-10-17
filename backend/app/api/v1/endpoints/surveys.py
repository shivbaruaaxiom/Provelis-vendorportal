"""Vendor availability survey endpoints — public (token) + axiom (internal)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_internal_user
from app.db.session import get_db_session
from app.models.internal_user import InternalUser
from app.schemas.surveys import (
    SurveyContextResponse,
    SurveyPreviewRequest,
    SurveyPreviewResponse,
    SurveySendRequest,
    SurveySendResponse,
    SurveyStatusResponse,
    SurveySubmitRequest,
    SurveySubmitResponse,
)
from app.services.surveys import SurveyError, VendorSurveyService

router = APIRouter()


# ---- Public (vendor-facing, tokenized — no auth) -------------------------------


@router.get("/survey", response_model=SurveyContextResponse)
def get_survey_context(
    token: str,
    db: Session = Depends(get_db_session),
) -> SurveyContextResponse:
    try:
        return VendorSurveyService(db=db).get_context(token)
    except SurveyError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post("/survey/submit", response_model=SurveySubmitResponse)
def submit_survey(
    payload: SurveySubmitRequest,
    db: Session = Depends(get_db_session),
) -> SurveySubmitResponse:
    try:
        vendor_name = VendorSurveyService(db=db).submit(payload.token, payload.answers)
    except SurveyError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return SurveySubmitResponse(ok=True, vendor_name=vendor_name)


# ---- Axiom (internal) ----------------------------------------------------------


@router.get("/axiom/sourcing/survey", response_model=SurveyStatusResponse)
def get_survey_status(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> SurveyStatusResponse:
    return VendorSurveyService(db=db).status()


@router.post("/axiom/sourcing/survey/preview", response_model=SurveyPreviewResponse)
def preview_survey(
    payload: SurveyPreviewRequest,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> SurveyPreviewResponse:
    return VendorSurveyService(db=db).preview(survey_base_url=payload.survey_base_url)


@router.post("/axiom/sourcing/survey/send", response_model=SurveySendResponse)
def send_survey(
    payload: SurveySendRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> SurveySendResponse:
    base = (payload.survey_base_url or "").strip()
    if not base:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A survey base URL is required.",
        )
    return VendorSurveyService(db=db).send_to_all_active(
        survey_base_url=base,
        vendor_ids=payload.vendor_ids,
        internal_user_id=current_internal_user.internal_user_id,
    )
