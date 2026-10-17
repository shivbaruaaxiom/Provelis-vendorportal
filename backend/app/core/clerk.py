"""Verification of Clerk-issued session JWTs.

This module is intentionally self-contained: it knows how to turn a Clerk
session token into a validated claims dict, and nothing else. It does NOT
touch the database, our user models, or the legacy auth path — mapping a
Clerk subject to a ``VendorUser``/``InternalUser`` happens in the request
layer in a later step.

Clerk signs session tokens with RS256 and publishes its public keys as a
JWKS document. We verify the signature against those keys, check the standard
time claims, and (when configured) the issuer and authorized party. The keys
are cached so we are not refetching the JWKS on every request.
"""

from __future__ import annotations

import threading
from typing import Any

import jwt
from jwt import ExpiredSignatureError, InvalidTokenError, PyJWKClient

from app.core.config import Settings, get_settings

# Clerk session tokens are short lived (~60s). Allow a little clock skew so we
# do not reject otherwise-valid tokens at the boundary.
CLERK_LEEWAY_SECONDS = 30


class ClerkAuthError(Exception):
    """Raised when a Clerk-issued token cannot be verified."""


# PyJWKClient fetches the JWKS once and caches the keys (default lifespan 300s).
# We keep one client per JWKS URL so signing keys are reused across requests.
_jwks_clients: dict[str, PyJWKClient] = {}
_jwks_lock = threading.Lock()


def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    client = _jwks_clients.get(jwks_url)
    if client is not None:
        return client
    with _jwks_lock:
        client = _jwks_clients.get(jwks_url)
        if client is None:
            client = PyJWKClient(jwks_url, cache_keys=True, lifespan=300)
            _jwks_clients[jwks_url] = client
    return client


def reset_jwks_cache() -> None:
    """Drop cached JWKS clients. Used by tests and on config reload."""
    with _jwks_lock:
        _jwks_clients.clear()


def verify_clerk_token(token: str, *, settings: Settings | None = None) -> dict[str, Any]:
    """Verify a Clerk session JWT and return its claims.

    Raises ``ClerkAuthError`` for any failure (disabled, misconfigured,
    bad signature, expired, wrong issuer/azp, missing subject) so callers
    have a single exception type to handle.
    """
    settings = settings or get_settings()

    if not settings.clerk_enabled:
        raise ClerkAuthError("Clerk auth is disabled.")

    jwks_url = settings.resolved_clerk_jwks_url
    if not jwks_url:
        raise ClerkAuthError("Clerk JWKS URL is not configured.")

    try:
        signing_key = _get_jwks_client(jwks_url).get_signing_key_from_jwt(token)
    except Exception as exc:  # noqa: BLE001 - PyJWK/network/format errors all map to one type
        raise ClerkAuthError("Unable to resolve Clerk signing key.") from exc

    decode_kwargs: dict[str, Any] = {
        "algorithms": ["RS256"],
        "leeway": CLERK_LEEWAY_SECONDS,
        "options": {"require": ["exp", "iat", "sub"]},
    }
    issuer = settings.clerk_issuer.strip().rstrip("/")
    if issuer:
        decode_kwargs["issuer"] = issuer

    try:
        claims: dict[str, Any] = jwt.decode(token, signing_key.key, **decode_kwargs)
    except ExpiredSignatureError as exc:
        raise ClerkAuthError("Clerk token has expired.") from exc
    except InvalidTokenError as exc:
        raise ClerkAuthError("Invalid Clerk token.") from exc

    # When an allowlist is configured, ensure the token was minted for one of
    # our frontends. Clerk sets ``azp`` to the requesting origin.
    authorized_parties = [
        party.strip() for party in settings.clerk_authorized_parties if party.strip()
    ]
    if authorized_parties:
        azp = claims.get("azp")
        if azp and azp not in authorized_parties:
            raise ClerkAuthError("Clerk token 'azp' is not an authorized party.")

    if not claims.get("sub"):
        raise ClerkAuthError("Clerk token is missing a subject.")

    return claims
