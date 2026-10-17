"""Unit tests for the dual-verify seam (resolve_authenticated_token).

These exercise the routing (Clerk RS256 vs legacy HS256) and the strict
Clerk-subject -> portal-user mapping, fully offline: the Clerk verifier and
the alg sniff are monkeypatched, and the DB is a tiny fake.
"""

from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.api import dependencies as deps
from app.api.dependencies import (
    CLERK_SSO_PROVIDER,
    _resolve_clerk_payload,
    resolve_authenticated_token,
)
from app.core.clerk import ClerkAuthError
from app.core.config import Settings
from app.core.security import JWTError, create_access_token
from app.models.enums import InternalUserRole, VendorUserRole
from app.models.internal_user import InternalUser
from app.models.vendor_user import VendorUser


class _FakeQuery:
    def __init__(self, result: object) -> None:
        self._result = result

    def filter(self, *_args: object, **_kwargs: object) -> "_FakeQuery":
        return self

    def first(self) -> object:
        return self._result


class _FakeDB:
    """Returns a preset row per model class, ignoring filter predicates."""

    def __init__(self, results: dict[type, object] | None = None) -> None:
        self._results = results or {}

    def query(self, model: type) -> _FakeQuery:
        return _FakeQuery(self._results.get(model))


def _internal_user() -> SimpleNamespace:
    return SimpleNamespace(
        internal_user_id=uuid4(),
        role=InternalUserRole.SUPER_ADMIN,
        email="admin@axiomglobal.com",
    )


def _vendor_user() -> SimpleNamespace:
    return SimpleNamespace(
        user_id=uuid4(),
        vendor_id=uuid4(),
        role=VendorUserRole.VENDOR_ADMIN,
        email="vendor@example.com",
    )


def _clerk_settings(**overrides: object) -> Settings:
    base: dict[str, object] = {"CLERK_ENABLED": "true", "CLERK_ISSUER": "https://clerk.example.com"}
    base.update(overrides)
    return Settings(**base)


# --- _resolve_clerk_payload (mapping) ---------------------------------------


def test_maps_internal_subject_to_internal_payload() -> None:
    user = _internal_user()
    db = _FakeDB({InternalUser: user})
    payload = _resolve_clerk_payload({"sub": "user_abc"}, db=db)
    assert payload["user_type"] == "internal"
    assert payload["user_id"] == str(user.internal_user_id)
    assert payload["role"] == "SUPER_ADMIN"
    assert payload["auth_provider"] == CLERK_SSO_PROVIDER
    assert "vendor_id" not in payload


def test_maps_vendor_subject_to_vendor_payload() -> None:
    user = _vendor_user()
    db = _FakeDB({VendorUser: user})
    payload = _resolve_clerk_payload({"sub": "user_xyz"}, db=db)
    assert payload["user_type"] == "vendor"
    assert payload["user_id"] == str(user.user_id)
    assert payload["vendor_id"] == str(user.vendor_id)
    assert payload["role"] == "VENDOR_ADMIN"


def test_rejects_unlinked_subject() -> None:
    with pytest.raises(JWTError, match="No portal user"):
        _resolve_clerk_payload({"sub": "user_nobody"}, db=_FakeDB())


def test_rejects_ambiguous_subject() -> None:
    db = _FakeDB({InternalUser: _internal_user(), VendorUser: _vendor_user()})
    with pytest.raises(JWTError, match="multiple users"):
        _resolve_clerk_payload({"sub": "user_dup"}, db=db)


def test_rejects_subject_missing_sub() -> None:
    with pytest.raises(JWTError, match="missing a subject"):
        _resolve_clerk_payload({}, db=_FakeDB())


# --- resolve_authenticated_token (routing) ----------------------------------


def test_routes_clerk_token_when_enabled(monkeypatch: pytest.MonkeyPatch) -> None:
    user = _internal_user()
    monkeypatch.setattr(deps, "_token_algorithm", lambda _t: "RS256")
    monkeypatch.setattr(deps, "verify_clerk_token", lambda _t, settings=None: {"sub": "user_abc"})

    payload = resolve_authenticated_token(
        "fake.rs256.token",
        auth_session_service=SimpleNamespace(),
        db=_FakeDB({InternalUser: user}),
        settings=_clerk_settings(),
    )
    assert payload["user_type"] == "internal"
    assert payload["auth_provider"] == CLERK_SSO_PROVIDER


def test_clerk_token_requires_db(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(deps, "_token_algorithm", lambda _t: "RS256")
    with pytest.raises(JWTError, match="not supported here"):
        resolve_authenticated_token(
            "fake.rs256.token",
            auth_session_service=SimpleNamespace(),
            db=None,
            settings=_clerk_settings(),
        )


def test_clerk_verify_failure_maps_to_jwterror(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(deps, "_token_algorithm", lambda _t: "RS256")

    def _boom(_t: str, settings: object = None) -> dict:
        raise ClerkAuthError("Clerk token has expired.")

    monkeypatch.setattr(deps, "verify_clerk_token", _boom)
    with pytest.raises(JWTError, match="expired"):
        resolve_authenticated_token(
            "fake.rs256.token",
            auth_session_service=SimpleNamespace(),
            db=_FakeDB(),
            settings=_clerk_settings(),
        )


def test_legacy_token_uses_session_path_when_clerk_disabled() -> None:
    validated: dict[str, object] = {}

    class _Svc:
        def validate_token_payload(self, payload: dict[str, object]) -> None:
            validated.update(payload)

    token = create_access_token(
        {"user_id": str(uuid4()), "user_type": "internal", "jti": str(uuid4())}
    )
    payload = resolve_authenticated_token(
        token,
        auth_session_service=_Svc(),
        db=_FakeDB(),
        settings=Settings(CLERK_ENABLED="false"),
    )
    assert payload["user_type"] == "internal"
    # The stateful session check ran for the legacy token.
    assert validated["user_type"] == "internal"


def test_clerk_disabled_does_not_route_rs256(monkeypatch: pytest.MonkeyPatch) -> None:
    """With the flag off, an RS256 token must NOT take the Clerk path; it
    falls through to the legacy decoder (which will reject it)."""
    monkeypatch.setattr(deps, "_token_algorithm", lambda _t: "RS256")
    called = {"clerk": False}

    def _should_not_run(_t: str, settings: object = None) -> dict:
        called["clerk"] = True
        return {}

    monkeypatch.setattr(deps, "verify_clerk_token", _should_not_run)
    with pytest.raises(JWTError):
        resolve_authenticated_token(
            "not-a-real-token",
            auth_session_service=SimpleNamespace(),
            db=_FakeDB(),
            settings=Settings(CLERK_ENABLED="false"),
        )
    assert called["clerk"] is False
