"""Sync JobDiva open jobs into the vendor-portal mirror tables.

Usage:
    python scripts/sync_jobdiva_open_jobs.py [--region USA|INDIA|ALL]
                                             [--enrich-detail] [--detail-limit N]

Examples:
    # Sync both configured regions (list only), no JobDetail enrichment
    python scripts/sync_jobdiva_open_jobs.py --region ALL

    # Sync USA and enrich the first 25 jobs with description + skills
    python scripts/sync_jobdiva_open_jobs.py --region USA --enrich-detail --detail-limit 25

Writes ONLY to jobdiva_jobs (region captured per row). Does not touch any
existing table.
"""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

# Make the backend root importable when run directly (python scripts/...).
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.session import SessionLocal  # noqa: E402
from app.services.jobdiva import (  # noqa: E402
    JobDivaSyncService,
    Region,
    configured_regions,
)
from app.services.jobdiva.client import JobDivaError  # noqa: E402


def _parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Sync JobDiva open jobs.")
    parser.add_argument(
        "--region",
        default="ALL",
        help="USA, INDIA, or ALL (default: ALL configured regions).",
    )
    parser.add_argument(
        "--enrich-detail",
        action="store_true",
        help="Also fetch /bi/JobDetail per job (description + skills).",
    )
    parser.add_argument(
        "--detail-limit",
        type=int,
        default=None,
        help="Cap the number of JobDetail enrichment calls per region.",
    )
    return parser.parse_args(argv)


def _regions_to_sync(requested: str) -> list[Region]:
    requested = requested.strip().upper()
    available = configured_regions()
    if not available:
        return []
    if requested == "ALL":
        return available
    region = Region.parse(requested)
    return [region] if region in available else []


def main(argv: list[str]) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    args = _parse_args(argv)

    regions = _regions_to_sync(args.region)
    if not regions:
        print(
            f"No configured JobDiva regions match '{args.region}'. "
            "Check JOB_DIVA_* credentials in .env."
        )
        return 1

    exit_code = 0
    for region in regions:
        print(f"\n=== Syncing open jobs :: {region.value} ===")
        session = SessionLocal()
        try:
            service = JobDivaSyncService(session, region)
            summary = service.sync_open_jobs(
                enrich_detail=args.enrich_detail,
                detail_limit=args.detail_limit,
            )
            service.close()
            print(
                f"  fetched={summary.fetched} upserted={summary.upserted} "
                f"failed={summary.failed}"
            )
            if summary.errors:
                print(f"  first errors: {summary.errors[:3]}")
        except JobDivaError as exc:
            exit_code = 1
            print(f"  JobDiva error: {exc}")
        except Exception as exc:  # noqa: BLE001
            exit_code = 1
            print(f"  Unexpected error: {exc}")
        finally:
            session.close()

    return exit_code


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
