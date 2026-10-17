"""READ-ONLY probe of the JobDiva API — captures real response shapes.

Authenticates for a region and dumps raw JSON samples from the Tier-1 read
endpoints so we can finalise the mirror-table columns against actual data.

    python scripts/probe_jobdiva.py [--region USA|INDIA] [--out DIR]
                                    [--activity-days 7] [--detail-sample 1]

DOES NOT write to the database and DOES NOT modify anything in JobDiva — it only
issues GET requests and writes JSON files locally (default: backend/.jobdiva_probe/).
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path

# Make the backend root importable when run directly (python scripts/...).
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.jobdiva import JobDivaClient, configured_regions  # noqa: E402
from app.services.jobdiva.client import JobDivaError

_OUT_DEFAULT = Path(__file__).resolve().parents[1] / ".jobdiva_probe"


def _parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Read-only JobDiva API probe.")
    parser.add_argument("--region", default=None, help="USA or INDIA (default: first configured).")
    parser.add_argument("--out", default=str(_OUT_DEFAULT), help="Output directory for JSON dumps.")
    parser.add_argument("--activity-days", type=int, default=7, help="Activity look-back window in days.")
    parser.add_argument("--detail-sample", type=int, default=1, help="How many jobs to fetch JobDetail for.")
    return parser.parse_args(argv)


def _dump(out_dir: Path, name: str, payload: object) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / name
    path.write_text(json.dumps(payload, indent=2, default=str), encoding="utf-8")
    print(f"  wrote {path}")


def _keys_preview(records: list[dict]) -> list[str]:
    return sorted(records[0].keys()) if records else []


def main(argv: list[str]) -> int:
    args = _parse_args(argv)

    region = args.region
    if region is None:
        available = configured_regions()
        if not available:
            print("No JobDiva regions configured. Check JOB_DIVA_* in .env.")
            return 1
        region = available[0].value

    out_dir = Path(args.out)
    print(f"Probing JobDiva region={region} (read-only) -> {out_dir}")

    try:
        with JobDivaClient(region) as client:
            client.authenticate()
            print("  authenticated OK")

            # 1) Open jobs
            jobs = client.fetch_open_jobs()
            _dump(out_dir, f"open_jobs_{region}.json", jobs)
            print(f"  open jobs: {len(jobs)} records; field keys: {_keys_preview(jobs)}")

            # 2) Job detail (sample)
            for raw in jobs[: max(0, args.detail_sample)]:
                job_id = raw.get("JOBID") or raw.get("jobid") or raw.get("ID")
                if not job_id:
                    continue
                detail = client.fetch_job_detail(str(job_id))
                _dump(out_dir, f"job_detail_{region}_{job_id}.json", detail)
                if detail:
                    print(f"  job detail {job_id} field keys: {sorted(detail.keys())}")

            # 3) Pipeline activity (small window)
            to_dt = datetime.now()
            from_dt = to_dt - timedelta(days=args.activity_days)
            fmt = "%m/%d/%Y %H:%M:%S"
            activities = client.fetch_submittal_interview_hire_activity(
                from_dt.strftime(fmt), to_dt.strftime(fmt)
            )
            _dump(out_dir, f"activities_{region}.json", activities)
            print(
                f"  activities ({args.activity_days}d): {len(activities)} records; "
                f"field keys: {_keys_preview(activities)}"
            )
    except JobDivaError as exc:
        print(f"  JobDiva error: {exc}")
        return 1

    print("Done. Review the JSON dumps to confirm exact column mappings.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
