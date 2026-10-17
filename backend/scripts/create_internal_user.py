"""Create an internal (Axiom) portal user.

Reusable admin helper for seeding internal users — e.g. giving someone access
to the Axiom workspace. Idempotent: if an internal user already exists for the
email it reports and exits without clobbering (use --reset-password to set a
new password on an existing row).

Note on collisions: the unified /login tries the internal user first and falls
through to a vendor user only when internal auth fails (wrong password or no
internal row). So a person who is BOTH an internal and a vendor user reaches
each side by using that side's password — as long as the two passwords differ.

Usage:
    python scripts/create_internal_user.py shiv.barua@axiomglobal.com \\
        --full-name "Shiv Barua" --role SUPER_ADMIN [--password ...] [--dry-run]
"""

from __future__ import annotations

import argparse
import os
import secrets
from pathlib import Path
import sys

BACKEND_ROOT = Path(__file__).resolve().parents[1]
os.chdir(BACKEND_ROOT)
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import func

from app.core.security import get_password_hash
from app.db.session import SessionLocal
from app.models.enums import InternalUserRole
from app.models.internal_user import InternalUser


def _generate_password() -> str:
    # ~16 chars, URL-safe; strong enough for a temporary credential.
    return secrets.token_urlsafe(12)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Create an internal (Axiom) portal user.")
    parser.add_argument("email", help="Email address (case-insensitive, must be unique).")
    parser.add_argument("--full-name", default=None, help="Display name. Defaults to the email local-part.")
    parser.add_argument(
        "--role",
        choices=[role.value for role in InternalUserRole],
        default=InternalUserRole.SUPER_ADMIN.value,
        help="Internal role. Default: SUPER_ADMIN.",
    )
    parser.add_argument(
        "--password",
        default=None,
        help="Password to set. If omitted, a strong one is generated and printed.",
    )
    parser.add_argument(
        "--inactive",
        action="store_true",
        help="Create the user as inactive (default is active).",
    )
    parser.add_argument(
        "--reset-password",
        action="store_true",
        help="If the user already exists, set a new password instead of exiting.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Report the intended change without committing.",
    )
    return parser


def main() -> int:
    args = build_parser().parse_args()

    email = args.email.strip()
    normalized = email.lower()
    full_name = args.full_name or email.split("@", 1)[0]
    password = args.password or _generate_password()
    generated = args.password is None

    db = SessionLocal()
    try:
        existing = (
            db.query(InternalUser)
            .filter(func.lower(InternalUser.email) == normalized)
            .first()
        )

        if existing is not None:
            if not args.reset_password:
                print(
                    f"[exists] internal user {existing.email} "
                    f"({existing.internal_user_id}, role={existing.role.value}). "
                    "Nothing changed. Use --reset-password to set a new password.",
                    file=sys.stderr,
                )
                return 1
            if args.dry_run:
                print(f"[would_reset_password] internal user {existing.email}")
                return 0
            existing.password_hash = get_password_hash(password)
            db.commit()
            print(f"[password_reset] internal user {existing.email} ({existing.internal_user_id})")
            if generated:
                print(f"  temporary password: {password}")
            return 0

        if args.dry_run:
            print(
                f"[would_create] internal user {email} "
                f"(role={args.role}, active={not args.inactive})"
            )
            return 0

        user = InternalUser(
            email=email,
            full_name=full_name,
            role=InternalUserRole(args.role),
            password_hash=get_password_hash(password),
            is_active=not args.inactive,
        )
        db.add(user)
        db.commit()
        db.refresh(user)

        print(f"[created] internal user {user.email} ({user.internal_user_id}, role={user.role.value})")
        if generated:
            print(f"  temporary password: {password}")
            print("  (share securely; ask the user to change it via Forgot password.)")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
