"""Seed a vendor org + a vendor admin login for local/testing.

Idempotent: reuses an existing vendor by name, and skips the vendor user if a
row already exists for that email. Usage:

    python scripts/seed_test_vendor_user.py \
        --vendor-name "Test Industries" \
        --email shiv.barua@yahooo.com \
        --full-name "Shiv Barua" \
        --password "Vendor@Test2026"
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

BACKEND_ROOT = Path(__file__).resolve().parents[1]
os.chdir(BACKEND_ROOT)
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import func

from app.core.security import get_password_hash
from app.db.session import SessionLocal
from app.models.enums import VendorStatus, VendorUserRole
from app.models.vendor import Vendor
from app.models.vendor_user import VendorUser


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--vendor-name", required=True)
    parser.add_argument("--email", required=True)
    parser.add_argument("--full-name", required=True)
    parser.add_argument("--password", required=True)
    parser.add_argument("--role", default=VendorUserRole.VENDOR_ADMIN.value,
                        choices=[r.value for r in VendorUserRole])
    args = parser.parse_args()

    db = SessionLocal()
    try:
        vendor = (
            db.query(Vendor)
            .filter(func.lower(Vendor.vendor_name) == args.vendor_name.lower())
            .first()
        )
        if vendor is None:
            vendor = Vendor(vendor_name=args.vendor_name, status=VendorStatus.ACTIVE)
            db.add(vendor)
            db.flush()
            print(f"[created] vendor {vendor.vendor_name} ({vendor.vendor_id})")
        else:
            print(f"[exists] vendor {vendor.vendor_name} ({vendor.vendor_id})")

        existing_user = (
            db.query(VendorUser)
            .filter(func.lower(VendorUser.email) == args.email.lower())
            .first()
        )
        if existing_user is not None:
            existing_user.password_hash = get_password_hash(args.password)
            existing_user.is_active = True
            existing_user.vendor_id = vendor.vendor_id
            existing_user.role = VendorUserRole(args.role)
            db.commit()
            print(f"[password_reset] vendor user {existing_user.email} ({existing_user.user_id})")
            return 0

        user = VendorUser(
            vendor_id=vendor.vendor_id,
            email=args.email,
            full_name=args.full_name,
            password_hash=get_password_hash(args.password),
            role=VendorUserRole(args.role),
            is_active=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        print(f"[created] vendor user {user.email} ({user.user_id}, role={user.role.value})")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
