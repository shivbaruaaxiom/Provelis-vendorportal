"""Sync JobDiva pipeline activities into the vendor-portal mirror table.

Pulls submittal/interview/hire activity records for a look-back window and
upserts them into jobdiva_activities (region captured per row).

Usage:
    python scripts/sync_jobdiva_activities.py [--region USA|INDIA|ALL] [--days 30]

Examples:
    python scripts/sync_jobdiva_activities.py --region ALL --days 30
    python scripts/sync_jobdiva_activities.py --region USA --days 7

Writes ONLY to jobdiva_activities. Does not touch any existing table.
"""

from __future__ import annotations

import argparse
import logging
import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.session import SessionLocal  # noqa: E402
from app.services.jobdiva import JobDivaSyncService, Region, configured_regions  # noqa: E402
from app.services.jobdiva.client import JobDivaError  # noqa: E402


def _parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Sync JobDiva pipeline activities.")
    parser.add_argument("--region", default="ALL", help="USA, INDIA, or ALL (default: ALL).")
    parser.add_argument("--days", type=int, default=30, help="Look-back window in days (default: 30).")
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

    to_dt = datetime.now()
    from_dt = to_dt - timedelta(days=max(1, args.days))

    exit_code = 0
    for region in regions:
        print(f"\n=== Syncing activities :: {region.value} ({args.days}d, 14d chunks) ===")
        session = SessionLocal()
        try:
            service = JobDivaSyncService(session, region)
            summary = service.sync_activities(from_dt, to_dt)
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
