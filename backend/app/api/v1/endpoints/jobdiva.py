"""Axiom-side JobDiva candidate-sourcing endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_internal_user
from app.db.session import get_db_session
from app.models.internal_user import InternalUser
from app.schemas.jobdiva import (
    ActivityListResponse,
    ActivitySyncRequest,
    ActivitySyncResponse,
    JobRequirementDetail,
    JobRequirementListResponse,
    JobRequirementSyncRequest,
    JobRequirementSyncResponse,
    SourcingQueueResponse,
)
from app.services.jobdiva.requirements import JobDivaRequirementService

router = APIRouter()


@router.get(
    "/axiom/sourcing/requirements",
    response_model=JobRequirementListResponse,
)
def list_job_requirements(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> JobRequirementListResponse:
    """List synced JobDiva job requirements with openings/fills + pipeline."""
    service = JobDivaRequirementService(db=db)
    return service.list_requirements()


@router.get(
    "/axiom/sourcing/queue",
    response_model=SourcingQueueResponse,
)
def list_sourcing_queue(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> SourcingQueueResponse:
    """Underfilled roles that may need vendor sourcing."""
    return JobDivaRequirementService(db=db).list_queue()


@router.post(
    "/axiom/sourcing/activities/sync",
    response_model=ActivitySyncResponse,
)
def sync_sourcing_activities(
    payload: ActivitySyncRequest,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> ActivitySyncResponse:
    """Incrementally sync JobDiva pipeline activities (bounded look-back)."""
    return JobDivaRequirementService(db=db).run_activities_sync(payload.region, payload.days)


@router.get(
    "/axiom/sourcing/activities",
    response_model=ActivityListResponse,
)
def list_sourcing_activities(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> ActivityListResponse:
    """Global recruitment-activity feed across all synced JobDiva jobs."""
    service = JobDivaRequirementService(db=db)
    return service.list_activities()


@router.get(
    "/axiom/sourcing/requirements/{requirement_id}",
    response_model=JobRequirementDetail,
)
def get_job_requirement_detail(
    requirement_id: str,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> JobRequirementDetail:
    """One job requirement plus its full candidate sourcing pipeline."""
    service = JobDivaRequirementService(db=db)
    detail = service.get_requirement_detail(requirement_id)
    if detail is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Job requirement not found.",
        )
    return detail


@router.post(
    "/axiom/sourcing/requirements/sync",
    response_model=JobRequirementSyncResponse,
)
def sync_job_requirements(
    payload: JobRequirementSyncRequest,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> JobRequirementSyncResponse:
    """Pull open jobs from JobDiva for a region (USA | INDIA | ALL)."""
    service = JobDivaRequirementService(db=db)
    return service.run_sync(payload.region)
