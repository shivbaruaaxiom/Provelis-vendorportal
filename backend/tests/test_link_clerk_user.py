"""Unit tests for the Clerk identity linker decision logic.

The DB finder helpers are monkeypatched so these run fully offline; we only
exercise the idempotency / conflict / disambiguation rules.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from uuid import uuid4

import pytest

from app.models.enums import InternalUserRole, VendorUserRole
from app.models.internal_user import InternalUser
from app.models.vendor_user import VendorUser

_MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "link_clerk_user.py"
_spec = importlib.util.spec_from_file_location("link_clerk_user", _MODULE_PATH)
assert _spec and _spec.loader
linker = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = linker  # required so @dataclass can resolve __module__
_spec.loader.exec_module(linker)


class _FakeDB:
    def __init__(self) -> None:
        self.committed = False

    def commit(self) -> None:
        self.committed = True


def _internal(email: str = "admin@axiomglobal.com") -> InternalUser:
    u = InternalUser()
    u.internal_user_id = uuid4()
    u.email = email
    u.role = InternalUserRole.SUPER_ADMIN
    u.sso_provider = None
    u.sso_subject = None
    return u


def _vendor(email: str = "vendor@example.com") -> VendorUser:
    u = VendorUser()
    u.user_id = uuid4()
    u.vendor_id = uuid4()
    u.email = email
    u.role = VendorUserRole.VENDOR_ADMIN
    u.sso_provider = None
    u.sso_subject = None
    return u


@pytest.fixture
def patch_finders(monkeypatch: pytest.MonkeyPatch):
    def _apply(*, by_email, by_clerk=(None, None)):
        monkeypatch.setattr(linker, "_find_users_by_email", lambda _db, _e: by_email)
        monkeypatch.setattr(
            linker, "_find_users_by_clerk_id", lambda _db, _c, provider: by_clerk
        )

    return _apply


def test_links_internal_user(patch_finders) -> None:
    user = _internal()
    patch_finders(by_email=(user, None))
    db = _FakeDB()

    result = linker.link_clerk_identity(
        db, email="admin@axiomglobal.com", clerk_user_id="user_abc"
    )

    assert result.status == "linked"
    assert result.user_type == "internal"
    assert user.sso_provider == "clerk"
    assert user.sso_subject == "user_abc"
    assert db.committed is True


def test_links_vendor_user(patch_finders) -> None:
    user = _vendor()
    patch_finders(by_email=(None, user))
    db = _FakeDB()

    result = linker.link_clerk_identity(
        db, email="vendor@example.com", clerk_user_id="user_xyz"
    )
    assert result.status == "linked"
    assert result.user_type == "vendor"
    assert user.sso_subject == "user_xyz"


def test_already_linked_is_noop(patch_finders) -> None:
    user = _internal()
    user.sso_provider = "clerk"
    user.sso_subject = "user_abc"
    patch_finders(by_email=(user, None))
    db = _FakeDB()

    result = linker.link_clerk_identity(
        db, email="admin@axiomglobal.com", clerk_user_id="user_abc"
    )
    assert result.status == "already_linked"
    assert db.committed is False


def test_refuses_relink_without_force(patch_finders) -> None:
    user = _internal()
    user.sso_provider = "clerk"
    user.sso_subject = "user_OLD"
    patch_finders(by_email=(user, None))

    with pytest.raises(linker.LinkError, match="already linked"):
        linker.link_clerk_identity(
            _FakeDB(), email="admin@axiomglobal.com", clerk_user_id="user_NEW"
        )


def test_relink_with_force(patch_finders) -> None:
    user = _internal()
    user.sso_provider = "clerk"
    user.sso_subject = "user_OLD"
    patch_finders(by_email=(user, None))
    db = _FakeDB()

    result = linker.link_clerk_identity(
        db,
        email="admin@axiomglobal.com",
        clerk_user_id="user_NEW",
        force=True,
    )
    assert result.status == "relinked"
    assert user.sso_subject == "user_NEW"
    assert db.committed is True


def test_refuses_clerk_id_already_used_by_another_user(patch_finders) -> None:
    target = _internal("admin@axiomglobal.com")
    other = _vendor("someone@example.com")
    other.sso_provider = "clerk"
    other.sso_subject = "user_shared"
    # target found by email; the clerk id already belongs to `other` (vendor).
    patch_finders(by_email=(target, None), by_clerk=(None, other))

    with pytest.raises(linker.LinkError, match="exactly one user"):
        linker.link_clerk_identity(
            _FakeDB(), email="admin@axiomglobal.com", clerk_user_id="user_shared"
        )


def test_ambiguous_email_requires_user_type(patch_finders) -> None:
    patch_finders(by_email=(_internal("dup@x.com"), _vendor("dup@x.com")))

    with pytest.raises(linker.LinkError, match="disambiguate"):
        linker.link_clerk_identity(
            _FakeDB(), email="dup@x.com", clerk_user_id="user_abc"
        )


def test_user_type_disambiguates(patch_finders) -> None:
    internal = _internal("dup@x.com")
    vendor = _vendor("dup@x.com")
    patch_finders(by_email=(internal, vendor))
    db = _FakeDB()

    result = linker.link_clerk_identity(
        db, email="dup@x.com", clerk_user_id="user_abc", user_type="vendor"
    )
    assert result.status == "linked"
    assert result.user_type == "vendor"
    assert vendor.sso_subject == "user_abc"
    assert internal.sso_subject is None


def test_no_user_found(patch_finders) -> None:
    patch_finders(by_email=(None, None))
    with pytest.raises(linker.LinkError, match="No portal user"):
        linker.link_clerk_identity(
            _FakeDB(), email="ghost@x.com", clerk_user_id="user_abc"
        )


def test_dry_run_does_not_commit(patch_finders) -> None:
    user = _internal()
    patch_finders(by_email=(user, None))
    db = _FakeDB()

    result = linker.link_clerk_identity(
        db, email="admin@axiomglobal.com", clerk_user_id="user_abc", dry_run=True
    )
    assert result.status == "would_link"
    assert db.committed is False
    assert user.sso_subject is None  # unchanged
