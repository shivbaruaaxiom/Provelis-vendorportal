"""Manual 'Push to JobDiva' — create the candidate + submittal in JobDiva.

Triggered explicitly by an Axiom user from the Submissions page (never
automatic). Creates the candidate in JobDiva, then submits them to the linked
job order, and records the resulting JobDiva ids on the submission.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.models.jobdiva_job import JobDivaJob
from app.models.vendor import Vendor
from app.models.vendor_submission import VendorSubmission
from app.schemas.sourcing import SubmissionItem
from app.services.jobdiva.client import JobDivaClient, JobDivaError
from app.services.sourcing.submissions import SubmissionService

logger = logging.getLogger(__name__)


def _candidate_id(body: dict) -> str | None:
    for key in ("id", "candidateId", "CandidateID", "candidateid"):
        val = body.get(key)
        if val not in (None, ""):
            return str(val)
    # Some responses nest under data.
    data = body.get("data")
    if isinstance(data, dict):
        return _candidate_id(data)
    return None


def _submittal_id(body: dict) -> str | None:
    for key in ("submittalId", "submittalid", "id", "activityId", "ActivityID", "ACTIVITYID"):
        val = body.get(key)
        if val not in (None, ""):
            return str(val)
    data = body.get("data")
    if isinstance(data, dict):
        return _submittal_id(data)
    return None


class JobDivaPushError(Exception):
    pass


class JobDivaPushService:
    def __init__(self, *, db: Session, settings: Settings | None = None) -> None:
        self._db = db
        self._settings = settings or get_settings()

    def push_submission(self, submission_id: str) -> SubmissionItem:
        try:
            sid = UUID(submission_id)
        except (ValueError, TypeError):
            raise JobDivaPushError("Submission not found.")

        sub = self._db.get(VendorSubmission, sid)
        if sub is None:
            raise JobDivaPushError("Submission not found.")

        vendor = self._db.get(Vendor, sub.vendor_id)
        vendor_name = vendor.vendor_name if vendor else None

        # Idempotent: already pushed.
        if sub.status == "PUSHED_TO_JOBDIVA" and sub.jobdiva_submittal_id:
            return SubmissionService(db=self._db)._to_item(sub, vendor_name)

        # Need a linked JobDiva job (region + job_id) to submit against.
        if sub.requirement_id is None:
            raise JobDivaPushError(
                "This submission has no linked JobDiva job, so it can't be submitted."
            )
        job = self._db.get(JobDivaJob, sub.requirement_id)
        if job is None or not job.job_id:
            raise JobDivaPushError("The linked JobDiva job could not be found.")

        try:
            result = self._do_push(sub, job)
        except (JobDivaError, JobDivaPushError) as exc:
            sub.push_error = str(exc)
            self._db.commit()
            raise JobDivaPushError(str(exc)) from exc

        sub.jobdiva_candidate_id = result["candidate_id"]
        sub.jobdiva_submittal_id = result["submittal_id"]
        sub.status = "PUSHED_TO_JOBDIVA"
        sub.pushed_at = datetime.now(timezone.utc)
        sub.push_error = None
        self._db.commit()
        self._db.refresh(sub)
        return SubmissionService(db=self._db)._to_item(sub, vendor_name)

    def _do_push(self, sub: VendorSubmission, job: JobDivaJob) -> dict[str, str]:
        first, _, last = (sub.candidate_name or "").strip().partition(" ")
        candidate_payload = {
            k: v
            for k, v in {
                "firstName": first or sub.candidate_name,
                "lastName": last or "",
                "email": sub.candidate_email,
                "phone": sub.candidate_phone,
                "city": sub.current_location,
                "externalId": str(sub.submission_id),
                "source": "vendor-portal",
            }.items()
            if v not in (None, "")
        }

        client = JobDivaClient(job.region, self._settings)
        try:
            # 1) Create candidate in JobDiva.
            cand_resp = client.create_candidate(candidate_payload)
            cand_id = _candidate_id(cand_resp)
            if not cand_id:
                raise JobDivaPushError(
                    f"JobDiva did not return a candidate id (response: {str(cand_resp)[:300]})."
                )

            # 2) CUSTOMERID for the job (required as submit2id).
            customer_id = client.fetch_job_customer_id(job.job_id)
            if not customer_id:
                raise JobDivaPushError(
                    f"Could not read CUSTOMERID for job {job.job_id}."
                )

            # 3) Create the submittal (attach candidate to the job order).
            now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000")
            submittal_payload = {
                "candidateid": cand_id,
                "jobid": job.job_id,
                "submit2id": customer_id,
                "submittaldate": now,
            }
            sub_resp = client.create_submittal(submittal_payload)
            submittal_id = _submittal_id(sub_resp) or ""

            return {"candidate_id": cand_id, "submittal_id": submittal_id}
        finally:
            client.close()
