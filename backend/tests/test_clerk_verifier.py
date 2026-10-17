"""Unit tests for the Clerk token verifier (app/core/clerk.py).

These run fully offline: we generate an RSA keypair, mint Clerk-style RS256
tokens with it, and stub the JWKS fetch so no network call happens.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from app.core import clerk as clerk_module
from app.core.clerk import ClerkAuthError, verify_clerk_token
from app.core.config import Settings

ISSUER = "https://clerk.example.com"


@pytest.fixture(scope="module")
def keypair() -> tuple[str, object]:
    """Return (private_key_pem, public_key_object)."""
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode()
    return private_pem, private_key.public_key()


@pytest.fixture(autouse=True)
def stub_jwks(monkeypatch: pytest.MonkeyPatch, keypair: tuple[str, object]) -> None:
    """Return our public key for any token, bypassing the network fetch."""
    _, public_key = keypair

    class _StubKey:
        key = public_key

    class _StubClient:
        def get_signing_key_from_jwt(self, _token: str) -> _StubKey:
            return _StubKey()

    monkeypatch.setattr(clerk_module, "_get_jwks_client", lambda _url: _StubClient())


def _settings(**overrides: object) -> Settings:
    base: dict[str, object] = {
        "CLERK_ENABLED": "true",
        "CLERK_ISSUER": ISSUER,
    }
    base.update(overrides)
    return Settings(**base)


def _mint(
    private_pem: str,
    *,
    issuer: str = ISSUER,
    azp: str | None = None,
    sub: str | None = "user_2abcXYZ",
    expires_in: int = 60,
    issued_at: datetime | None = None,
    omit: tuple[str, ...] = (),
) -> str:
    now = issued_at or datetime.now(UTC)
    payload: dict[str, object] = {
        "iss": issuer,
        "sub": sub,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=expires_in)).timestamp()),
        "sid": "sess_123",
    }
    if azp is not None:
        payload["azp"] = azp
    if sub is None:
        payload.pop("sub", None)
    for claim in omit:
        payload.pop(claim, None)
    return jwt.encode(payload, private_pem, algorithm="RS256")


def test_verifies_valid_token(keypair: tuple[str, object]) -> None:
    private_pem, _ = keypair
    claims = verify_clerk_token(_mint(private_pem), settings=_settings())
    assert claims["sub"] == "user_2abcXYZ"
    assert claims["iss"] == ISSUER


def test_rejects_when_clerk_disabled(keypair: tuple[str, object]) -> None:
    private_pem, _ = keypair
    with pytest.raises(ClerkAuthError, match="disabled"):
        verify_clerk_token(_mint(private_pem), settings=_settings(CLERK_ENABLED="false"))


def test_rejects_when_jwks_url_missing(keypair: tuple[str, object]) -> None:
    private_pem, _ = keypair
    settings = _settings(CLERK_ISSUER="")  # no issuer + no explicit jwks url
    with pytest.raises(ClerkAuthError, match="JWKS"):
        verify_clerk_token(_mint(private_pem), settings=settings)


def test_rejects_expired_token(keypair: tuple[str, object]) -> None:
    private_pem, _ = keypair
    stale = datetime.now(UTC) - timedelta(minutes=10)
    token = _mint(private_pem, issued_at=stale, expires_in=60)
    with pytest.raises(ClerkAuthError, match="expired"):
        verify_clerk_token(token, settings=_settings())


def test_rejects_wrong_issuer(keypair: tuple[str, object]) -> None:
    private_pem, _ = keypair
    token = _mint(private_pem, issuer="https://evil.example.com")
    with pytest.raises(ClerkAuthError, match="Invalid"):
        verify_clerk_token(token, settings=_settings())


def test_rejects_missing_subject(keypair: tuple[str, object]) -> None:
    private_pem, _ = keypair
    token = _mint(private_pem, sub=None)
    with pytest.raises(ClerkAuthError):
        verify_clerk_token(token, settings=_settings())


def test_enforces_authorized_party_when_configured(keypair: tuple[str, object]) -> None:
    private_pem, _ = keypair
    settings = _settings(CLERK_AUTHORIZED_PARTIES="https://portal.axiomglobal.com")

    ok = _mint(private_pem, azp="https://portal.axiomglobal.com")
    assert verify_clerk_token(ok, settings=settings)["sub"] == "user_2abcXYZ"

    bad = _mint(private_pem, azp="https://attacker.example.com")
    with pytest.raises(ClerkAuthError, match="azp"):
        verify_clerk_token(bad, settings=settings)


def test_allows_token_without_azp_when_no_allowlist(keypair: tuple[str, object]) -> None:
    private_pem, _ = keypair
    token = _mint(private_pem, azp=None)
    assert verify_clerk_token(token, settings=_settings())["sub"] == "user_2abcXYZ"
