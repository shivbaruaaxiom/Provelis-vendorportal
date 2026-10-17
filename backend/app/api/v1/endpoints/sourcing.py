"""Axiom-side candidate-sourcing endpoints: vendor profiles, match, outreach."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_internal_user
from app.db.session import get_db_session
from app.models.internal_user import InternalUser
from app.schemas.sourcing import (
    InboundPollResponse,
    OutreachLogResponse,
    OutreachPreviewResponse,
    OutreachSendRequest,
    OutreachSendResponse,
    SubmissionCreateRequest,
    SubmissionItem,
    SubmissionListResponse,
    SubmissionStatusUpdateRequest,
    VendorMatchRequest,
    VendorMatchResponse,
    VendorProfileItem,
    VendorProfileListResponse,
    VendorProfileUpdateRequest,
)
from app.services.sourcing.inbound import InboundIngestionService
from app.services.sourcing.jobdiva_push import JobDivaPushError, JobDivaPushService
from app.services.sourcing.matching import VendorMatchService
from app.services.sourcing.outreach import OutreachService
from app.services.sourcing.submissions import SubmissionService
from app.services.sourcing.vendor_profiles import VendorProfileService

router = APIRouter()


@router.get("/axiom/sourcing/vendor-profiles", response_model=VendorProfileListResponse)
def list_vendor_profiles(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> VendorProfileListResponse:
    return VendorProfileService(db=db).list_profiles()


@router.patch(
    "/axiom/sourcing/vendor-profiles/{vendor_id}",
    response_model=VendorProfileItem,
)
def update_vendor_profile(
    vendor_id: str,
    payload: VendorProfileUpdateRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> VendorProfileItem:
    try:
        vid = UUID(vendor_id)
    except (ValueError, TypeError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor not found.")

    service = VendorProfileService(db=db)
    try:
        service.update_profile(
            vid,
            specializations=payload.specializations,
            industries=payload.industries,
            locations=payload.locations,
            description=payload.description,
            internal_user_id=current_internal_user.internal_user_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))

    # Return the refreshed item from the list view shape.
    for item in service.list_profiles().profiles:
        if item.vendor_id == vendor_id:
            return item
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor not found.")


@router.post("/axiom/sourcing/match-vendors", response_model=VendorMatchResponse)
def match_vendors(
    payload: VendorMatchRequest,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> VendorMatchResponse:
    if not payload.requirement_id and not (payload.jd_text and payload.jd_text.strip()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide a requirement_id or jd_text to match against.",
        )
    return VendorMatchService(db=db).match(
        requirement_id=payload.requirement_id,
        jd_text=payload.jd_text,
    )


@router.get("/axiom/sourcing/outreach", response_model=OutreachLogResponse)
def list_vendor_outreach(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> OutreachLogResponse:
    return OutreachService(db=db).list_log()


@router.post("/axiom/sourcing/outreach/preview", response_model=OutreachPreviewResponse)
def preview_vendor_outreach(
    payload: OutreachSendRequest,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> OutreachPreviewResponse:
    if not payload.vendor_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select at least one vendor to preview.",
        )
    return OutreachService(db=db).build_preview(
        vendor_ids=payload.vendor_ids,
        requirement_id=payload.requirement_id,
        jd_text=payload.jd_text,
        subject=payload.subject,
        message=payload.message,
    )


@router.post("/axiom/sourcing/outreach/send", response_model=OutreachSendResponse)
def send_vendor_outreach(
    payload: OutreachSendRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> OutreachSendResponse:
    if not payload.vendor_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select at least one vendor to email.",
        )
    return OutreachService(db=db).send_batch(
        vendor_ids=payload.vendor_ids,
        requirement_id=payload.requirement_id,
        jd_text=payload.jd_text,
        subject=payload.subject,
        message=payload.message,
        internal_user_id=current_internal_user.internal_user_id,
    )


@router.post("/axiom/sourcing/inbound/poll", response_model=InboundPollResponse)
def poll_vendor_replies(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> InboundPollResponse:
    """Manually poll the mailbox for vendor replies and ingest them."""
    service = InboundIngestionService(db=db)
    summary = service.ingest_once()
    service.close()
    return InboundPollResponse(**summary.as_dict())


@router.get("/axiom/sourcing/submissions", response_model=SubmissionListResponse)
def list_submissions(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> SubmissionListResponse:
    return SubmissionService(db=db).list_submissions()


@router.post("/axiom/sourcing/submissions", response_model=SubmissionItem)
def create_submission(
    payload: SubmissionCreateRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> SubmissionItem:
    try:
        return SubmissionService(db=db).create(
            payload, internal_user_id=current_internal_user.internal_user_id
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.post(
    "/axiom/sourcing/submissions/{submission_id}/push-to-jobdiva",
    response_model=SubmissionItem,
)
def push_submission_to_jobdiva(
    submission_id: str,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> SubmissionItem:
    """Manually create the candidate + submittal in JobDiva for this submission."""
    try:
        return JobDivaPushService(db=db).push_submission(submission_id)
    except JobDivaPushError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.patch(
    "/axiom/sourcing/submissions/{submission_id}/status",
    response_model=SubmissionItem,
)
def update_submission_status(
    submission_id: str,
    payload: SubmissionStatusUpdateRequest,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> SubmissionItem:
    try:
        return SubmissionService(db=db).update_status(submission_id, payload.status)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
