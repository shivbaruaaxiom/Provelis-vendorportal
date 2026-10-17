"""Vendor submissions — candidates a vendor sent for a role.

Manual capture for now (no inbound-email parsing). List / create / status-update.
"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.jobdiva_job import JobDivaJob
from app.models.vendor import Vendor
from app.models.vendor_submission import VendorSubmission
from app.schemas.sourcing import (
    SubmissionCreateRequest,
    SubmissionItem,
    SubmissionListResponse,
)

_VALID_STATUSES = {"NEW", "IN_REVIEW", "PUSHED_TO_JOBDIVA", "REJECTED"}


class SubmissionService:
    def __init__(self, *, db: Session) -> None:
        self._db = db

    def _to_item(self, s: VendorSubmission, vendor_name: str | None) -> SubmissionItem:
        return SubmissionItem(
            submission_id=str(s.submission_id),
            vendor_id=str(s.vendor_id),
            vendor_name=vendor_name or "(unknown vendor)",
            requirement_id=str(s.requirement_id) if s.requirement_id else None,
            job_title=s.job_title,
            candidate_name=s.candidate_name,
            candidate_email=s.candidate_email,
            candidate_phone=s.candidate_phone,
            current_location=s.current_location,
            availability=s.availability,
            pay_rate=s.pay_rate,
            resume_url=s.resume_url,
            resume_file_name=s.resume_file_name,
            resume_storage_url=s.resume_storage_url,
            source=s.source,
            notes=s.notes,
            status=s.status,
            jobdiva_candidate_id=s.jobdiva_candidate_id,
            jobdiva_submittal_id=s.jobdiva_submittal_id,
            pushed_at=s.pushed_at,
            push_error=s.push_error,
            created_at=s.created_at,
        )

    def list_submissions(self) -> SubmissionListResponse:
        rows = self._db.execute(
            select(VendorSubmission, Vendor.vendor_name)
            .join(Vendor, Vendor.vendor_id == VendorSubmission.vendor_id, isouter=True)
            .order_by(VendorSubmission.created_at.desc())
        ).all()
        items = [self._to_item(s, name) for s, name in rows]

        def _count(status: str) -> int:
            return sum(1 for it in items if it.status == status)

        return SubmissionListResponse(
            items=items,
            total=len(items),
            new_count=_count("NEW"),
            in_review_count=_count("IN_REVIEW"),
            pushed_count=_count("PUSHED_TO_JOBDIVA"),
            rejected_count=_count("REJECTED"),
        )

    def create(
        self, payload: SubmissionCreateRequest, internal_user_id: UUID | None = None
    ) -> SubmissionItem:
        try:
            vendor_uuid = UUID(payload.vendor_id)
        except (ValueError, TypeError):
            raise ValueError("Invalid vendor.")
        vendor = self._db.get(Vendor, vendor_uuid)
        if vendor is None:
            raise ValueError("Vendor not found.")
        if not payload.candidate_name.strip():
            raise ValueError("Candidate name is required.")

        requirement_uuid: UUID | None = None
        job_title = (payload.job_title or "").strip() or None
        if payload.requirement_id:
            try:
                requirement_uuid = UUID(payload.requirement_id)
                job = self._db.get(JobDivaJob, requirement_uuid)
                if job is not None and not job_title:
                    job_title = job.title
            except (ValueError, TypeError):
                requirement_uuid = None

        submission = VendorSubmission(
            vendor_id=vendor_uuid,
            requirement_id=requirement_uuid,
            job_title=job_title,
            candidate_name=payload.candidate_name.strip(),
            candidate_email=(payload.candidate_email or "").strip() or None,
            candidate_phone=(payload.candidate_phone or "").strip() or None,
            current_location=(payload.current_location or "").strip() or None,
            availability=(payload.availability or "").strip() or None,
            pay_rate=(payload.pay_rate or "").strip() or None,
            resume_url=(payload.resume_url or "").strip() or None,
            notes=(payload.notes or "").strip() or None,
            status="NEW",
            created_by_internal_user_id=internal_user_id,
        )
        self._db.add(submission)
        self._db.commit()
        self._db.refresh(submission)
        return self._to_item(submission, vendor.vendor_name)

    def update_status(self, submission_id: str, status: str) -> SubmissionItem:
        normalized = (status or "").strip().upper()
        if normalized not in _VALID_STATUSES:
            raise ValueError(f"Invalid status: {status}")
        try:
            sid = UUID(submission_id)
        except (ValueError, TypeError):
            raise ValueError("Submission not found.")
        submission = self._db.get(VendorSubmission, sid)
        if submission is None:
            raise ValueError("Submission not found.")
        submission.status = normalized
        self._db.commit()
        self._db.refresh(submission)
        vendor = self._db.get(Vendor, submission.vendor_id)
        return self._to_item(submission, vendor.vendor_name if vendor else None)
