"""Seed a sourcing profile row for every vendor.

Creates missing vendor_sourcing_profiles and refreshes candidate_count. Never
overwrites manually-entered tags/industries/description. Safe to re-run.

Usage:
    python scripts/seed_vendor_sourcing_profiles.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.session import SessionLocal  # noqa: E402
from app.services.sourcing.vendor_profiles import VendorProfileService  # noqa: E402


def main() -> int:
    session = SessionLocal()
    try:
        result = VendorProfileService(db=session).seed_all()
        print(
            f"Seeded vendor profiles: vendors={result['vendors']} "
            f"created={result['created']} updated={result['updated']}"
        )
        return 0
    finally:
        session.close()


if __name__ == "__main__":
    raise SystemExit(main())
