"""Read + sync orchestration for the JobDiva requirements screen (Axiom side).

Reads the synced ``jobdiva_jobs`` mirror (joined to pipeline counts from
``jobdiva_activities``) into the shape the Requirements page renders, and drives
on-demand region syncs from the page's "Sync" button.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.jobdiva_activity import JobDivaActivity
from app.models.jobdiva_job import JobDivaJob
from app.models.vendor_outreach import VendorOutreach
from app.schemas.jobdiva import (
    ActivityListItem,
    ActivityListResponse,
    ActivitySyncResponse,
    JobRequirementDetail,
    JobRequirementItem,
    JobRequirementListResponse,
    JobRequirementSummary,
    JobRequirementSyncRegionResult,
    JobRequirementSyncResponse,
    PipelineActivity,
    PipelineStageCount,
    SourcingQueueItem,
    SourcingQueueResponse,
    SourcingQueueSummary,
)

# Pipeline stages in funnel order (used for ordering the stage-count display).
PIPELINE_STAGE_ORDER = [
    "SOURCED",
    "SUBMITTED",
    "INTERVIEW",
    "HIRED",
    "PLACED",
    "ENDED",
    "REJECTED",
]
from app.services.jobdiva.client import JobDivaError
from app.services.jobdiva.regions import Region, configured_regions
from app.services.jobdiva.sync import JobDivaSyncService
from app.services.sourcing.text_utils import strip_html

_SKILL_SPLIT = re.compile(r"[;,\n]+")


def _derive_status(job_status: str | None, openings: int | None, fills: int | None, submitted: int) -> str:
    js = (job_status or "").strip().upper()
    if "CANCEL" in js:
        return "CLOSED"
    if js == "CLOSED":
        return "CLOSED"
    if openings is not None and fills is not None and openings > 0 and fills >= openings:
        return "FILLED"
    if openings and (fills or 0) < openings:
        return "SOURCING" if submitted > 0 else "UNDERFILLED"
    return "OPEN"


def _format_location(city: str | None, state: str | None, country: str | None) -> str | None:
    parts = [p for p in (city, state) if p]
    loc = ", ".join(parts)
    if not loc and country:
        return country
    return loc or None


def _format_bill_rate(job: JobDivaJob) -> str | None:
    lo, hi = job.bill_rate_min, job.bill_rate_max
    if lo is None and hi is None:
        return None
    cur = (job.currency or "").strip()
    freq = (job.bill_frequency or "").strip()
    if lo is not None and hi is not None:
        body = f"{lo:g}–{hi:g}"
    else:
        body = f"{(lo if lo is not None else hi):g}"
    suffix = f"/{freq}" if freq else ""
    return f"{cur} {body}{suffix}".strip()


def _split_skills(skills: str | None, limit: int = 6) -> list[str]:
    if not skills:
        return []
    tokens = [t.strip() for t in _SKILL_SPLIT.split(skills) if t.strip()]
    return tokens[:limit]


def _activity_stage(a: JobDivaActivity) -> str:
    """Derive the candidate's current pipeline stage from activity flags/dates."""
    if a.reject_flag or a.reject_reason or a.internal_reject_date or a.external_reject_date:
        return "REJECTED"
    if a.termination_date:
        return "ENDED"
    if a.placement_date or a.start_date or a.start_status:
        return "PLACED"
    if a.hire_flag:
        return "HIRED"
    if a.interview_flag or a.interview_date:
        return "INTERVIEW"
    if a.submittal_date or a.internal_submittal_flag or a.external_submittal_flag:
        return "SUBMITTED"
    return "SOURCED"


def _float(value: Decimal | None) -> float | None:
    return float(value) if value is not None else None


def _full_name(first: str | None, last: str | None) -> str | None:
    name = " ".join(p for p in (first, last) if p)
    return name or None


def _age_days(issue_date: datetime | None) -> int | None:
    if issue_date is None:
        return None
    now = datetime.now(timezone.utc)
    ref = issue_date if issue_date.tzinfo else issue_date.replace(tzinfo=timezone.utc)
    return max(0, (now - ref).days)


class JobDivaRequirementService:
    def __init__(self, *, db: Session, settings: Settings | None = None) -> None:
        self._db = db
        self._settings = settings

    # -- read ---------------------------------------------------------------

    def _pipeline_counts(self) -> dict[tuple[str, str], tuple[int, int]]:
        """Map (region, job_id) -> (submitted, interviewing) from activities."""
        rows = self._db.execute(
            select(
                JobDivaActivity.region,
                JobDivaActivity.job_id,
                func.count()
                .filter(JobDivaActivity.submittal_date.isnot(None))
                .label("submitted"),
                func.count()
                .filter(JobDivaActivity.interview_flag.is_(True))
                .label("interviewing"),
            )
            .where(JobDivaActivity.job_id.isnot(None))
            .group_by(JobDivaActivity.region, JobDivaActivity.job_id)
        ).all()
        return {(r.region, r.job_id): (r.submitted, r.interviewing) for r in rows}

    def list_requirements(self) -> JobRequirementListResponse:
        counts = self._pipeline_counts()
        jobs = (
            self._db.execute(
                select(JobDivaJob).order_by(
                    JobDivaJob.region.asc(), JobDivaJob.issue_date.desc().nullslast()
                )
            )
            .scalars()
            .all()
        )

        items: list[JobRequirementItem] = []
        total_openings = total_fills = underfilled = 0

        for job in jobs:
            submitted, interviewing = counts.get((job.region, job.job_id), (0, 0))
            status = _derive_status(job.job_status, job.openings, job.fills, submitted)
            openings = job.openings or 0
            fills = job.fills or 0
            total_openings += openings
            total_fills += fills
            if status == "UNDERFILLED":
                underfilled += 1

            items.append(
                JobRequirementItem(
                    requirement_id=str(job.jobdiva_job_id),
                    job_id=job.job_id,
                    region=job.region,
                    jobdiva_no=job.jobdiva_no,
                    title=job.title,
                    client=job.company_name,
                    division=job.division_name,
                    location=_format_location(job.city, job.state, job.country),
                    openings=job.openings,
                    fills=job.fills,
                    submitted=submitted,
                    interviewing=interviewing,
                    status=status,
                    age_days=_age_days(job.issue_date),
                    bill_rate=_format_bill_rate(job),
                    skills=_split_skills(job.skills),
                )
            )

        summary = JobRequirementSummary(
            total=len(items),
            total_openings=total_openings,
            total_fills=total_fills,
            underfilled=underfilled,
        )
        return JobRequirementListResponse(requirements=items, summary=summary)

    # -- sourcing queue -----------------------------------------------------

    def _outreach_counts(self) -> dict[str, tuple[int, datetime | None]]:
        """Map requirement_id -> (outreach_count, last_sent_at)."""
        rows = self._db.execute(
            select(
                VendorOutreach.requirement_id,
                func.count(),
                func.max(VendorOutreach.sent_at),
            )
            .where(VendorOutreach.requirement_id.isnot(None))
            .group_by(VendorOutreach.requirement_id)
        ).all()
        return {str(rid): (cnt, last) for rid, cnt, last in rows}

    def list_queue(self) -> SourcingQueueResponse:
        """Underfilled roles (fills < openings) that may need vendor sourcing."""
        counts = self._pipeline_counts()
        outreach = self._outreach_counts()

        jobs = (
            self._db.execute(
                select(JobDivaJob)
                .where(
                    JobDivaJob.openings.isnot(None),
                    JobDivaJob.fills.isnot(None),
                    JobDivaJob.fills < JobDivaJob.openings,
                )
                .order_by(JobDivaJob.issue_date.desc().nullslast())
            )
            .scalars()
            .all()
        )

        items: list[SourcingQueueItem] = []
        awaiting = sent = 0
        for job in jobs:
            submitted, interviewing = counts.get((job.region, job.job_id), (0, 0))
            status = _derive_status(job.job_status, job.openings, job.fills, submitted)
            o_count, o_last = outreach.get(str(job.jobdiva_job_id), (0, None))
            if o_count > 0:
                sent += 1
            else:
                awaiting += 1

            reason_bits = [f"{job.fills or 0} of {job.openings or 0} filled"]
            reason_bits.append(
                "no candidates submitted" if submitted == 0 else f"{submitted} submitted"
            )
            age = _age_days(job.issue_date)
            if age is not None:
                reason_bits.append(f"open {age}d")

            items.append(
                SourcingQueueItem(
                    requirement_id=str(job.jobdiva_job_id),
                    job_id=job.job_id,
                    region=job.region,
                    title=job.title,
                    client=job.company_name,
                    location=_format_location(job.city, job.state, job.country),
                    openings=job.openings,
                    fills=job.fills,
                    submitted=submitted,
                    interviewing=interviewing,
                    status=status,
                    reason=" · ".join(reason_bits),
                    outreach_count=o_count,
                    last_outreach_at=o_last,
                )
            )

        # Awaiting-outreach first, then biggest gap, then most pipeline-starved.
        items.sort(
            key=lambda it: (
                it.outreach_count > 0,
                -((it.openings or 0) - (it.fills or 0)),
                it.submitted,
            )
        )
        return SourcingQueueResponse(
            items=items,
            summary=SourcingQueueSummary(
                total=len(items), awaiting_outreach=awaiting, outreach_sent=sent
            ),
        )

    # -- detail -------------------------------------------------------------

    def get_requirement_detail(self, requirement_id: str) -> JobRequirementDetail | None:
        """Load one job requirement plus its full sourcing pipeline."""
        try:
            pk = UUID(requirement_id)
        except (ValueError, TypeError):
            return None

        job = self._db.get(JobDivaJob, pk)
        if job is None:
            return None

        activities = (
            self._db.execute(
                select(JobDivaActivity)
                .where(
                    JobDivaActivity.region == job.region,
                    JobDivaActivity.job_id == job.job_id,
                )
                .order_by(
                    JobDivaActivity.submittal_date.desc().nullslast(),
                    JobDivaActivity.date_updated.desc().nullslast(),
                )
            )
            .scalars()
            .all()
        )

        pipeline: list[PipelineActivity] = []
        stage_tally: dict[str, int] = {}
        submitted_count = 0

        for a in activities:
            stage = _activity_stage(a)
            stage_tally[stage] = stage_tally.get(stage, 0) + 1
            if stage in {"SUBMITTED", "INTERVIEW", "HIRED", "PLACED", "ENDED"}:
                submitted_count += 1

            pipeline.append(
                PipelineActivity(
                    activity_id=a.activity_id,
                    candidate_id=a.candidate_id,
                    candidate_name=a.candidate_name or _full_name(a.candidate_first_name, a.candidate_last_name),
                    candidate_email=a.candidate_email,
                    stage=stage,
                    submittal_date=a.submittal_date,
                    internal_submittal_flag=a.internal_submittal_flag,
                    external_submittal_flag=a.external_submittal_flag,
                    interview_flag=a.interview_flag,
                    interview_date=a.interview_date,
                    interview_schedule_date=a.interview_schedule_date,
                    interview_type=a.interview_type,
                    interview_timezone_id=a.interview_timezone_id,
                    hire_flag=a.hire_flag,
                    hire_history=a.hire_history,
                    start_status=a.start_status,
                    start_date=a.start_date,
                    end_date=a.end_date,
                    placement_date=a.placement_date,
                    reject_flag=a.reject_flag,
                    reject_reason=a.reject_reason,
                    termination_date=a.termination_date,
                    termination_reason=a.termination_reason,
                    recruiter_name=a.primary_recruiter_name,
                    sales_name=_full_name(a.primary_sales_first_name, a.primary_sales_last_name),
                    agreed_bill_rate=_float(a.agreed_bill_rate),
                    agreed_pay_rate=_float(a.agreed_pay_rate),
                    bill_frequency=a.bill_frequency,
                    currency=a.currency or a.bill_rate_currency,
                    vms_status=a.vms_status,
                    performance_code=a.performance_code,
                    date_updated=a.date_updated,
                )
            )

        stage_counts = [
            PipelineStageCount(stage=s, count=stage_tally[s])
            for s in PIPELINE_STAGE_ORDER
            if s in stage_tally
        ]

        return JobRequirementDetail(
            requirement_id=str(job.jobdiva_job_id),
            job_id=job.job_id,
            region=job.region,
            jobdiva_no=job.jobdiva_no,
            title=job.title,
            client=job.company_name,
            division=job.division_name,
            location=_format_location(job.city, job.state, job.country),
            openings=job.openings,
            fills=job.fills,
            status=_derive_status(job.job_status, job.openings, job.fills, submitted_count),
            age_days=_age_days(job.issue_date),
            bill_rate=_format_bill_rate(job),
            skills=_split_skills(job.skills),
            job_status=job.job_status,
            issue_date=job.issue_date,
            job_description=strip_html(job.job_description) or None,
            remarks=strip_html(job.remarks) or None,
            submittal_instruction=strip_html(job.submittal_instruction) or None,
            pipeline_total=len(pipeline),
            stage_counts=stage_counts,
            activities=pipeline,
        )

    # -- activities feed ----------------------------------------------------

    def list_activities(self, *, limit: int = 2000) -> ActivityListResponse:
        """Global recruitment-activity feed across all jobs (most recent first).

        Each activity is joined to its job (when synced) so the row can link to
        the job detail page. Capped at ``limit`` rows; ordered by most recently
        updated/submitted.
        """
        rows = self._db.execute(
            select(JobDivaActivity, JobDivaJob.jobdiva_job_id, JobDivaJob.title)
            .join(
                JobDivaJob,
                and_(
                    JobDivaActivity.region == JobDivaJob.region,
                    JobDivaActivity.job_id == JobDivaJob.job_id,
                ),
                isouter=True,
            )
            .order_by(
                JobDivaActivity.date_updated.desc().nullslast(),
                JobDivaActivity.submittal_date.desc().nullslast(),
            )
            .limit(limit)
        ).all()

        items: list[ActivityListItem] = []
        stage_tally: dict[str, int] = {}

        for a, jobdiva_job_id, job_title in rows:
            stage = _activity_stage(a)
            stage_tally[stage] = stage_tally.get(stage, 0) + 1
            items.append(
                ActivityListItem(
                    activity_id=a.activity_id,
                    requirement_id=str(jobdiva_job_id) if jobdiva_job_id else None,
                    region=a.region,
                    job_id=a.job_id,
                    job_title=a.job_title or job_title,
                    job_reference_number=a.job_reference_number,
                    candidate_name=a.candidate_name or _full_name(a.candidate_first_name, a.candidate_last_name),
                    candidate_email=a.candidate_email,
                    company_name=a.company_name,
                    stage=stage,
                    submittal_date=a.submittal_date,
                    interview_date=a.interview_date,
                    start_date=a.start_date or a.placement_date,
                    recruiter_name=a.primary_recruiter_name,
                    date_updated=a.date_updated,
                )
            )

        total = self._db.execute(
            select(func.count()).select_from(JobDivaActivity)
        ).scalar_one()

        stage_counts = [
            PipelineStageCount(stage=s, count=stage_tally[s])
            for s in PIPELINE_STAGE_ORDER
            if s in stage_tally
        ]

        return ActivityListResponse(activities=items, total=total, stage_counts=stage_counts)

    # -- sync ---------------------------------------------------------------

    def run_sync(self, region: str) -> JobRequirementSyncResponse:
        """Sync open jobs for the requested region (USA | INDIA | ALL)."""
        requested = (region or "ALL").strip().upper()
        available = configured_regions(self._settings)

        if requested == "ALL":
            targets = available
        else:
            parsed = Region.parse(requested)
            targets = [parsed] if parsed in available else []

        results: list[JobRequirementSyncRegionResult] = []
        for target in targets:
            service = JobDivaSyncService(self._db, target, settings=self._settings)
            try:
                summary = service.sync_open_jobs()
                results.append(
                    JobRequirementSyncRegionResult(
                        region=target.value,
                        fetched=summary.fetched,
                        upserted=summary.upserted,
                        failed=summary.failed,
                    )
                )
            except JobDivaError as exc:
                results.append(
                    JobRequirementSyncRegionResult(
                        region=target.value, fetched=0, upserted=0, failed=0, error=str(exc)
                    )
                )
            finally:
                service.close()

        return JobRequirementSyncResponse(results=results)

    def run_activities_sync(self, region: str, days: int | None = None) -> ActivitySyncResponse:
        """Sync JobDiva pipeline activities for a region (USA | INDIA | ALL).

        Bounded look-back (defaults to the configured value) so the on-demand
        button does an incremental refresh, not a full backfill. The sync itself
        bulk-upserts in batches.
        """
        from app.core.config import get_settings

        settings = self._settings or get_settings()
        lookback = days if (days and days > 0) else settings.sourcing_activities_sync_lookback_days
        lookback = max(1, min(lookback, 90))  # hard cap to keep it bounded

        requested = (region or "ALL").strip().upper()
        available = configured_regions(self._settings)
        if requested == "ALL":
            targets = available
        else:
            parsed = Region.parse(requested)
            targets = [parsed] if parsed in available else []

        to_dt = datetime.now(timezone.utc)
        from_dt = to_dt - timedelta(days=lookback)

        results: list[JobRequirementSyncRegionResult] = []
        for target in targets:
            service = JobDivaSyncService(self._db, target, settings=self._settings)
            try:
                summary = service.sync_activities(from_dt, to_dt)
                results.append(
                    JobRequirementSyncRegionResult(
                        region=target.value,
                        fetched=summary.fetched,
                        upserted=summary.upserted,
                        failed=summary.failed,
                    )
                )
            except JobDivaError as exc:
                results.append(
                    JobRequirementSyncRegionResult(
                        region=target.value, fetched=0, upserted=0, failed=0, error=str(exc)
                    )
                )
            finally:
                service.close()

        return ActivitySyncResponse(results=results, window_days=lookback)
