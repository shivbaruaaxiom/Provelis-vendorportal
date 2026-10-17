"""Bulk-migrate existing portal users into the shared Clerk instance.

For each selected user this:
  1. Creates a Clerk user from their email + existing bcrypt password hash
     (password_hasher="bcrypt"), so the user keeps their current password —
     no reset, no re-registration. If a Clerk user already exists for the
     email, it is reused instead of duplicated.
  2. Writes sso_provider/sso_subject on our row (the same link the seam needs).

SAFE BY DEFAULT: runs as a dry-run and prints a plan. Pass --apply to actually
create Clerk users and write links. Idempotent — already-linked users are
skipped, and users without a password are skipped (they need an invite flow,
not a hash import).

Usage:
    # preview everything
    python scripts/migrate_users_to_clerk.py --user-type all
    # migrate a single user for real
    python scripts/migrate_users_to_clerk.py --email a@b.com --apply
"""

from __future__ import annotations

import argparse
import os
from dataclasses import dataclass
from pathlib import Path
import sys

BACKEND_ROOT = Path(__file__).resolve().parents[1]
os.chdir(BACKEND_ROOT)
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import httpx
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models.internal_user import InternalUser
from app.models.vendor_user import VendorUser

CLERK_SSO_PROVIDER = "clerk"
CLERK_API_BASE = "https://api.clerk.com/v1"

# Decision outcomes for a candidate row.
MIGRATE = "migrate"
SKIP_LINKED = "skip_linked"
SKIP_NO_PASSWORD = "skip_no_password"


def classify_user(*, sso_subject: str | None, has_password: bool) -> str:
    """Pure decision: should this user be migrated, and if not, why?"""
    if sso_subject:
        return SKIP_LINKED
    if not has_password:
        return SKIP_NO_PASSWORD
    return MIGRATE


@dataclass
class UserRow:
    obj: object  # InternalUser | VendorUser
    user_type: str  # internal | vendor

    @property
    def email(self) -> str:
        return self.obj.email

    @property
    def sso_subject(self) -> str | None:
        return self.obj.sso_subject

    @property
    def has_password(self) -> bool:
        return bool(self.obj.password_hash)


class ClerkAdminClient:
    """Thin wrapper over the Clerk Backend API for user import."""

    def __init__(self, secret_key: str) -> None:
        if not secret_key:
            raise RuntimeError("CLERK_SECRET_KEY is not configured.")
        self._client = httpx.Client(
            base_url=CLERK_API_BASE,
            headers={"Authorization": f"Bearer {secret_key}"},
            timeout=20.0,
        )

    def close(self) -> None:
        self._client.close()

    def find_user_id_by_email(self, email: str) -> str | None:
        resp = self._client.get("/users", params={"email_address": [email]})
        resp.raise_for_status()
        users = resp.json()
        if isinstance(users, list) and users:
            return users[0].get("id")
        return None

    def create_user_with_bcrypt(self, email: str, password_digest: str) -> str:
        resp = self._client.post(
            "/users",
            json={
                "email_address": [email],
                "password_digest": password_digest,
                "password_hasher": "bcrypt",
            },
        )
        if resp.status_code in (200, 201):
            return resp.json()["id"]
        # 422 typically means the email already exists — reuse it.
        if resp.status_code == 422:
            existing = self.find_user_id_by_email(email)
            if existing:
                return existing
        raise RuntimeError(
            f"Clerk create failed for {email}: HTTP {resp.status_code} {resp.text[:200]}"
        )


def _load_rows(db: Session, *, user_type: str, email: str | None, limit: int | None) -> list[UserRow]:
    rows: list[UserRow] = []
    if user_type in ("all", "internal"):
        q = db.query(InternalUser)
        if email:
            q = q.filter(func.lower(InternalUser.email) == email.lower())
        rows += [UserRow(u, "internal") for u in q.all()]
    if user_type in ("all", "vendor"):
        q = db.query(VendorUser)
        if email:
            q = q.filter(func.lower(VendorUser.email) == email.lower())
        rows += [UserRow(u, "vendor") for u in q.all()]
    if limit is not None:
        rows = rows[:limit]
    return rows


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Bulk-migrate portal users into Clerk (bcrypt import + link)."
    )
    parser.add_argument(
        "--user-type",
        choices=("all", "internal", "vendor"),
        default="all",
        help="Which user table(s) to migrate. Default: all.",
    )
    parser.add_argument("--email", default=None, help="Migrate only this email.")
    parser.add_argument("--limit", type=int, default=None, help="Cap the number of users.")
    parser.add_argument(
        "--provider",
        default=CLERK_SSO_PROVIDER,
        help=f"Value written to sso_provider. Default: {CLERK_SSO_PROVIDER}.",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Actually create Clerk users and write links. Without this, dry-run.",
    )
    return parser


def main() -> int:
    args = build_parser().parse_args()
    settings = get_settings()

    db = SessionLocal()
    rows = _load_rows(db, user_type=args.user_type, email=args.email, limit=args.limit)

    plan = [(row, classify_user(sso_subject=row.sso_subject, has_password=row.has_password)) for row in rows]
    to_migrate = [row for row, status in plan if status == MIGRATE]

    print(f"Candidates: {len(rows)} | to migrate: {len(to_migrate)} | "
          f"skipped(linked): {sum(1 for _, s in plan if s == SKIP_LINKED)} | "
          f"skipped(no password): {sum(1 for _, s in plan if s == SKIP_NO_PASSWORD)}")
    for row, status in plan:
        if status != MIGRATE:
            print(f"  - {status}: {row.user_type} {row.email}")

    if not args.apply:
        for row in to_migrate:
            print(f"  [would_migrate] {row.user_type} {row.email}")
        print("\n(dry run — pass --apply to create Clerk users and write links.)")
        db.close()
        return 0

    clerk = ClerkAdminClient(settings.clerk_secret_key)
    migrated = 0
    try:
        for row in to_migrate:
            try:
                clerk_id = clerk.create_user_with_bcrypt(row.email, row.obj.password_hash)
                row.obj.sso_provider = args.provider
                row.obj.sso_subject = clerk_id
                db.commit()
                migrated += 1
                print(f"  [migrated] {row.user_type} {row.email} -> {clerk_id}")
            except Exception as exc:  # noqa: BLE001 - report and continue with the next user
                db.rollback()
                print(f"  [error] {row.user_type} {row.email}: {exc}", file=sys.stderr)
    finally:
        clerk.close()
        db.close()

    print(f"\nDone. Migrated {migrated}/{len(to_migrate)}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
