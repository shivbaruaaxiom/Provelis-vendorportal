"""Unit tests for the Clerk migration decision logic (offline)."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

_MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "migrate_users_to_clerk.py"
_spec = importlib.util.spec_from_file_location("migrate_users_to_clerk", _MODULE_PATH)
assert _spec and _spec.loader
mig = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = mig  # so @dataclass can resolve __module__
_spec.loader.exec_module(mig)


def test_migrates_user_with_password_and_no_link() -> None:
    assert mig.classify_user(sso_subject=None, has_password=True) == mig.MIGRATE


def test_skips_already_linked() -> None:
    assert mig.classify_user(sso_subject="user_abc", has_password=True) == mig.SKIP_LINKED


def test_skips_user_without_password() -> None:
    assert mig.classify_user(sso_subject=None, has_password=False) == mig.SKIP_NO_PASSWORD


def test_linked_takes_precedence_over_missing_password() -> None:
    # An already-linked user is skipped as linked even if it has no password.
    assert mig.classify_user(sso_subject="user_abc", has_password=False) == mig.SKIP_LINKED
