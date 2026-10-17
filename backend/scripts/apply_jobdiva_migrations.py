"""Apply the JobDiva candidate-sourcing migrations.

Runs the additive JobDiva mirror-table migrations in order against the database
resolved from settings (.env). Every script uses CREATE TABLE / INDEX IF NOT
EXISTS, so this is idempotent and safe to re-run. It creates ONLY new tables and
never alters or drops anything that already exists.

Usage:
    python scripts/apply_jobdiva_migrations.py            # apply
    python scripts/apply_jobdiva_migrations.py --dry-run  # print plan only
    python scripts/apply_jobdiva_migrations.py --verify   # check tables exist
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine, text  # noqa: E402

from app.core.config import get_settings  # noqa: E402

# Applied in this order (jobs first, though there is no hard FK between them).
MIGRATIONS: tuple[str, ...] = (
    "create_jobdiva_jobs.sql",
    "create_jobdiva_activities.sql",
    "alter_jobdiva_activities_add_full_fields.sql",
    "create_vendor_sourcing_profiles.sql",
    "create_vendor_outreach.sql",
    "create_vendor_submissions.sql",
    "alter_vendor_outreach_add_thread_token.sql",
    "create_vendor_inbound_emails.sql",
    "alter_vendor_submissions_add_source_resume.sql",
    "alter_vendor_submissions_add_jobdiva_push.sql",
)

TABLES: tuple[str, ...] = (
    "jobdiva_jobs",
    "jobdiva_activities",
    "vendor_sourcing_profiles",
    "vendor_outreach",
    "vendor_submissions",
    "vendor_inbound_emails",
)

_SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "db" / "scripts"


def _describe_target(url: str) -> str:
    p = urlparse(url)
    return f"{p.scheme}://{(p.username or '')[:3]}***@{p.hostname}:{p.port}/{(p.path or '').lstrip('/')}"


def _verify(engine) -> int:
    missing: list[str] = []
    with engine.connect() as conn:
        for table in TABLES:
            exists = conn.execute(
                text("SELECT to_regclass(:t)"), {"t": f"public.{table}"}
            ).scalar()
            status = "OK" if exists else "MISSING"
            print(f"  {table:<22} {status}")
            if not exists:
                missing.append(table)
    return 1 if missing else 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Apply JobDiva migrations.")
    parser.add_argument("--dry-run", action="store_true", help="Print the plan, do not execute.")
    parser.add_argument("--verify", action="store_true", help="Only check the tables exist.")
    args = parser.parse_args(argv)

    settings = get_settings()
    target = _describe_target(settings.resolved_database_url)
    print(f"Target database: {target}")

    engine = create_engine(settings.resolved_database_url, future=True)

    if args.verify:
        print("Verifying JobDiva tables:")
        return _verify(engine)

    print("Migrations to apply (additive, idempotent):")
    for name in MIGRATIONS:
        print(f"  - {name}")

    if args.dry_run:
        print("Dry run — nothing executed.")
        return 0

    for name in MIGRATIONS:
        path = _SCRIPTS_DIR / name
        if not path.exists():
            print(f"ERROR: migration not found: {path}")
            return 1
        sql_text = path.read_text(encoding="utf-8")
        with engine.begin() as conn:
            conn.exec_driver_sql(sql_text)
        print(f"  applied: {name}")

    print("Verifying:")
    return _verify(engine)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
