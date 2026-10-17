"""Synchronization processes for JobDiva data.

Pulls records via :class:`JobDivaClient`, maps them with ``mappers``, and
upserts them into the region-scoped mirror tables. Each method is bound to a
single region so USA and INDIA never bleed into one another.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.jobdiva_activity import JobDivaActivity
from app.models.jobdiva_job import JobDivaJob
from app.services.jobdiva import mappers
from app.services.jobdiva.client import JobDivaClient, JobDivaError
from app.services.jobdiva.regions import Region

logger = logging.getLogger(__name__)

# JobDiva BI date format, and the max window the activity endpoint accepts in a
# single call. Wider requests return an error envelope, so we walk the range in
# chunks no larger than this.
_JD_DATE_FMT = "%m/%d/%Y %H:%M:%S"
_MAX_WINDOW_DAYS = 14


@dataclass
class SyncSummary:
    region: str
    entity: str
    fetched: int = 0
    upserted: int = 0
    failed: int = 0
    errors: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, object]:
        return {
            "region": self.region,
            "entity": self.entity,
            "fetched": self.fetched,
            "upserted": self.upserted,
            "failed": self.failed,
            "errors": self.errors,
        }


class JobDivaSyncService:
    """Sync JobDiva entities into the vendor-portal Postgres mirror tables."""

    def __init__(
        self,
        session: Session,
        region: "str | Region",
        *,
        settings: Settings | None = None,
        client: JobDivaClient | None = None,
    ) -> None:
        self.session = session
        self.region = Region.parse(region)
        self._client = client or JobDivaClient(self.region, settings)

    # -- open jobs ----------------------------------------------------------

    def sync_open_jobs(
        self,
        *,
        enrich_detail: bool = False,
        detail_limit: int | None = None,
    ) -> SyncSummary:
        """Pull /bi/OpenJobsList for this region and upsert into jobdiva_jobs.

        When ``enrich_detail`` is True, each job is additionally enriched from
        /bi/JobDetail (description + skills), optionally capped by
        ``detail_limit`` to keep the call count bounded.
        """
        summary = SyncSummary(region=self.region.value, entity="open_jobs")
        records = self._client.fetch_open_jobs()
        summary.fetched = len(records)
        logger.info("JobDiva[%s]: fetched %d open jobs", self.region.value, len(records))

        enriched = 0
        for raw in records:
            try:
                values = mappers.map_open_job(raw, self.region)
                if not values.get("job_id"):
                    summary.failed += 1
                    summary.errors.append("record missing JOBID; skipped")
                    continue

                if enrich_detail and (detail_limit is None or enriched < detail_limit):
                    detail = self._safe_fetch_detail(values["job_id"])
                    if detail:
                        values.update(mappers.map_job_detail(detail))
                        enriched += 1

                self._upsert_job(values)
                summary.upserted += 1
            except Exception as exc:  # noqa: BLE001 - per-record isolation
                summary.failed += 1
                summary.errors.append(str(exc))
                logger.exception("JobDiva[%s]: failed to upsert job", self.region.value)

        self.session.commit()
        return summary

    def _safe_fetch_detail(self, job_id: str) -> dict | None:
        try:
            return self._client.fetch_job_detail(job_id)
        except JobDivaError as exc:
            logger.warning(
                "JobDiva[%s]: JobDetail failed for %s: %s",
                self.region.value,
                job_id,
                exc,
            )
            return None

    def _upsert_job(self, values: dict) -> None:
        update_cols = {
            key: values[key]
            for key in values
            if key not in {"job_id", "region"}
        }
        update_cols["updated_at"] = func.now()
        stmt = (
            pg_insert(JobDivaJob)
            .values(**values)
            .on_conflict_do_update(
                index_elements=["job_id", "region"],
                set_=update_cols,
            )
        )
        self.session.execute(stmt)

    # -- pipeline activities ------------------------------------------------

    def sync_activities(
        self,
        from_dt: datetime,
        to_dt: datetime,
        *,
        window_days: int = _MAX_WINDOW_DAYS,
    ) -> SyncSummary:
        """Pull submittal/interview/hire activity over a date range and upsert.

        The range is walked in chunks no larger than JobDiva's per-call window
        cap (``window_days``), since a single over-wide request returns an error
        envelope rather than records.
        """
        summary = SyncSummary(region=self.region.value, entity="activities")
        step = timedelta(days=max(1, min(window_days, _MAX_WINDOW_DAYS)))

        chunk_start = from_dt
        while chunk_start < to_dt:
            chunk_end = min(chunk_start + step, to_dt)
            from_str = chunk_start.strftime(_JD_DATE_FMT)
            to_str = chunk_end.strftime(_JD_DATE_FMT)
            try:
                records = self._client.fetch_submittal_interview_hire_activity(
                    from_str, to_str
                )
            except Exception as exc:  # noqa: BLE001 - per-chunk isolation
                summary.failed += 1
                summary.errors.append(f"{from_str}..{to_str}: {exc}")
                logger.exception(
                    "JobDiva[%s]: activity chunk failed", self.region.value
                )
                chunk_start = chunk_end
                continue

            summary.fetched += len(records)
            logger.info(
                "JobDiva[%s]: %s..%s fetched %d activity records",
                self.region.value,
                from_str,
                to_str,
                len(records),
            )
            try:
                mapped = [mappers.map_activity(raw, self.region) for raw in records]
                summary.upserted += self._bulk_upsert_activities(mapped)
                self.session.commit()
            except Exception as exc:  # noqa: BLE001 - per-chunk isolation
                self.session.rollback()
                summary.failed += len(records)
                summary.errors.append(f"{from_str}..{to_str}: {exc}")
                logger.exception(
                    "JobDiva[%s]: activity chunk upsert failed", self.region.value
                )

            chunk_start = chunk_end

        return summary

    def _bulk_upsert_activities(self, rows: list[dict], batch_size: int = 500) -> int:
        """Batched bulk upsert — one statement per batch instead of per row.

        Rows with an ``activity_id`` upsert on the (region, activity_id) partial
        unique index; rows without one can only be inserted. Within a batch we
        keep the last occurrence of any (region, activity_id) so a single insert
        never affects the same conflict target twice.
        """
        if not rows:
            return 0

        with_id: dict[tuple[str, str], dict] = {}
        without_id: list[dict] = []
        for r in rows:
            aid = r.get("activity_id")
            if aid:
                with_id[(r["region"], aid)] = r  # de-dupe within payload
            else:
                without_id.append(r)

        affected = 0
        # Columns to refresh on conflict (everything except the conflict keys).
        update_cols = [
            c.name
            for c in JobDivaActivity.__table__.columns
            if c.name not in {"jobdiva_activity_id", "region", "activity_id", "created_at"}
        ]

        deduped = list(with_id.values())
        for i in range(0, len(deduped), batch_size):
            batch = deduped[i : i + batch_size]
            stmt = pg_insert(JobDivaActivity).values(batch)
            set_ = {col: stmt.excluded[col] for col in update_cols}
            set_["updated_at"] = func.now()
            stmt = stmt.on_conflict_do_update(
                index_elements=["region", "activity_id"],
                index_where=JobDivaActivity.activity_id.isnot(None),
                set_=set_,
            )
            self.session.execute(stmt)
            affected += len(batch)

        for i in range(0, len(without_id), batch_size):
            batch = without_id[i : i + batch_size]
            self.session.execute(pg_insert(JobDivaActivity).values(batch))
            affected += len(batch)

        return affected

    # -- lifecycle ----------------------------------------------------------

    def close(self) -> None:
        self._client.close()
