"""Link an existing portal user to a Clerk identity (Phase 1 / Step 5).

Sets ``sso_provider='clerk'`` and ``sso_subject=<clerk user id>`` on the
matching ``InternalUser`` or ``VendorUser`` row so the dual-verify seam can
resolve that Clerk subject. This is the explicit, manual linking step used
during the pilot — there is no just-in-time linking in the request path.

The script is idempotent and guarded:
  * re-running with the same email + Clerk id is a no-op ("already linked"),
  * it refuses to overwrite a different existing link unless ``--force``,
  * it refuses to attach a Clerk id that is already linked to another user
    (in either table), mirroring the seam's "exactly one user per subject".

Usage:
    python scripts/link_clerk_user.py shiv.barua@axiomglobal.com \\
        --clerk-user-id user_2abcXYZ... [--user-type internal] [--dry-run]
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

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.internal_user import InternalUser
from app.models.vendor_user import VendorUser

CLERK_SSO_PROVIDER = "clerk"


class LinkError(Exception):
    """Raised when a link cannot be made safely."""


@dataclass
class LinkResult:
    status: str  # one of: linked, relinked, already_linked, would_link
    user_type: str  # internal | vendor
    user_id: str
    email: str
    clerk_user_id: str

    def describe(self) -> str:
        return (
            f"[{self.status}] {self.user_type} user {self.email} "
            f"({self.user_id}) -> Clerk {self.clerk_user_id}"
        )


def _user_label(user: object) -> tuple[str, str, str]:
    """Return (user_type, user_id, email) for an Internal/Vendor user row."""
    if isinstance(user, InternalUser):
        return "internal", str(user.internal_user_id), user.email
    if isinstance(user, VendorUser):
        return "vendor", str(user.user_id), user.email
    raise TypeError(f"Unsupported user type: {type(user)!r}")


def _find_users_by_email(
    db: Session, email: str
) -> tuple[InternalUser | None, VendorUser | None]:
    needle = email.strip().lower()
    internal = (
        db.query(InternalUser)
        .filter(func.lower(InternalUser.email) == needle)
        .first()
    )
    vendor = (
        db.query(VendorUser).filter(func.lower(VendorUser.email) == needle).first()
    )
    return internal, vendor


def _find_users_by_clerk_id(
    db: Session, clerk_user_id: str, *, provider: str
) -> tuple[InternalUser | None, VendorUser | None]:
    internal = (
        db.query(InternalUser)
        .filter(
            InternalUser.sso_provider == provider,
            InternalUser.sso_subject == clerk_user_id,
        )
        .first()
    )
    vendor = (
        db.query(VendorUser)
        .filter(
            VendorUser.sso_provider == provider,
            VendorUser.sso_subject == clerk_user_id,
        )
        .first()
    )
    return internal, vendor


def _resolve_target(
    db: Session, *, email: str, user_type: str
) -> InternalUser | VendorUser:
    internal, vendor = _find_users_by_email(db, email)

    if user_type == "internal":
        if internal is None:
            raise LinkError(f"No internal user found for {email!r}.")
        return internal
    if user_type == "vendor":
        if vendor is None:
            raise LinkError(f"No vendor user found for {email!r}.")
        return vendor

    # auto
    if internal is not None and vendor is not None:
        raise LinkError(
            f"{email!r} matches BOTH an internal and a vendor user; "
            "re-run with --user-type internal|vendor to disambiguate."
        )
    if internal is not None:
        return internal
    if vendor is not None:
        return vendor
    raise LinkError(f"No portal user found for {email!r}.")


def link_clerk_identity(
    db: Session,
    *,
    email: str,
    clerk_user_id: str,
    provider: str = CLERK_SSO_PROVIDER,
    user_type: str = "auto",
    force: bool = False,
    dry_run: bool = False,
) -> LinkResult:
    clerk_user_id = clerk_user_id.strip()
    if not clerk_user_id:
        raise LinkError("Clerk user id must not be empty.")

    target = _resolve_target(db, email=email, user_type=user_type)
    t_type, t_id, t_email = _user_label(target)

    # Already linked to exactly this identity -> no-op.
    if target.sso_provider == provider and target.sso_subject == clerk_user_id:
        return LinkResult("already_linked", t_type, t_id, t_email, clerk_user_id)

    # This Clerk id must not already belong to a different user (either table).
    other_internal, other_vendor = _find_users_by_clerk_id(
        db, clerk_user_id, provider=provider
    )
    for other in (other_internal, other_vendor):
        if other is None or other is target:
            continue
        o_type, o_id, o_email = _user_label(other)
        raise LinkError(
            f"Clerk id {clerk_user_id!r} is already linked to {o_type} user "
            f"{o_email} ({o_id}). A Clerk identity must map to exactly one user."
        )

    # Target already carries a different link.
    relink = False
    if target.sso_subject:
        if not force:
            raise LinkError(
                f"{t_type} user {t_email} is already linked to "
                f"sso_provider={target.sso_provider!r} sso_subject={target.sso_subject!r}. "
                "Re-run with --force to overwrite."
            )
        relink = True

    if dry_run:
        return LinkResult("would_link", t_type, t_id, t_email, clerk_user_id)

    target.sso_provider = provider
    target.sso_subject = clerk_user_id
    db.commit()
    return LinkResult(
        "relinked" if relink else "linked", t_type, t_id, t_email, clerk_user_id
    )


def unlink_clerk_identity(
    db: Session,
    *,
    email: str,
    user_type: str = "auto",
    dry_run: bool = False,
) -> LinkResult:
    """Clear sso_provider/sso_subject on the resolved user (remove the link)."""
    target = _resolve_target(db, email=email, user_type=user_type)
    t_type, t_id, t_email = _user_label(target)
    previous = target.sso_subject or ""

    if not target.sso_subject and not target.sso_provider:
        return LinkResult("already_unlinked", t_type, t_id, t_email, previous)

    if dry_run:
        return LinkResult("would_unlink", t_type, t_id, t_email, previous)

    target.sso_provider = None
    target.sso_subject = None
    db.commit()
    return LinkResult("unlinked", t_type, t_id, t_email, previous)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Link a portal user to a Clerk identity (sets sso_subject)."
    )
    parser.add_argument("email", help="Portal user email (case-insensitive).")
    parser.add_argument(
        "--clerk-user-id",
        required=False,
        help="Clerk user id (e.g. user_2abc...). This is the token 'sub'. "
        "Required unless --unlink.",
    )
    parser.add_argument(
        "--unlink",
        action="store_true",
        help="Remove the Clerk link (clear sso_provider/sso_subject) instead of setting it.",
    )
    parser.add_argument(
        "--user-type",
        choices=("auto", "internal", "vendor"),
        default="auto",
        help="Disambiguate when an email exists in both tables. Default: auto.",
    )
    parser.add_argument(
        "--provider",
        default=CLERK_SSO_PROVIDER,
        help=f"Value written to sso_provider. Default: {CLERK_SSO_PROVIDER}.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Overwrite an existing (different) link on the target user.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Report the intended change without committing.",
    )
    return parser


def main() -> int:
    args = build_parser().parse_args()

    if not args.unlink:
        if not args.clerk_user_id:
            print("error: --clerk-user-id is required unless --unlink is given.", file=sys.stderr)
            return 1
        if not args.clerk_user_id.strip().startswith("user_"):
            print(
                f"warning: Clerk user ids normally start with 'user_'; "
                f"got {args.clerk_user_id!r}",
                file=sys.stderr,
            )

    db = SessionLocal()
    try:
        if args.unlink:
            result = unlink_clerk_identity(
                db,
                email=args.email,
                user_type=args.user_type,
                dry_run=args.dry_run,
            )
        else:
            result = link_clerk_identity(
                db,
                email=args.email,
                clerk_user_id=args.clerk_user_id,
                provider=args.provider,
                user_type=args.user_type,
                force=args.force,
                dry_run=args.dry_run,
            )
    except LinkError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    finally:
        db.close()

    print(result.describe())
    if result.status.startswith("would_"):
        print("(dry run — no changes were committed)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
