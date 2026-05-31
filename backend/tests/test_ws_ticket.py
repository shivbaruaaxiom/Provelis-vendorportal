from __future__ import annotations

import time
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.core.security import (
    JWTError,
    WS_TICKET_AUDIENCE,
    WS_TICKET_EXPIRE_SECONDS,
    create_access_token,
    create_ws_ticket,
    decode_access_token,
    decode_ws_ticket,
)


def test_create_ws_ticket_round_trips() -> None:
    jti = str(uuid4())
    user_id = str(uuid4())
    ticket, expires_in = create_ws_ticket(
        session_jti=jti,
        user_id=user_id,
        user_type="vendor",
    )

    assert expires_in == WS_TICKET_EXPIRE_SECONDS
    payload = decode_ws_ticket(ticket)
    assert payload["jti"] == jti
    assert payload["user_id"] == user_id
    assert payload["user_type"] == "vendor"
    assert payload["aud"] == WS_TICKET_AUDIENCE


def test_decode_ws_ticket_rejects_expired() -> None:
    issued_at = datetime.now(UTC) - timedelta(seconds=WS_TICKET_EXPIRE_SECONDS + 5)
    ticket, _ = create_ws_ticket(
        session_jti=str(uuid4()),
        user_id=str(uuid4()),
        user_type="internal",
        issued_at=issued_at,
    )
    with pytest.raises(JWTError):
        decode_ws_ticket(ticket)


def test_decode_ws_ticket_rejects_access_token() -> None:
    """Access tokens (no `aud` claim) must NOT be accepted as WS tickets."""
    access_token = create_access_token(
        {
            "jti": str(uuid4()),
            "user_id": str(uuid4()),
            "user_type": "vendor",
        }
    )
    with pytest.raises(JWTError):
        decode_ws_ticket(access_token)


def test_decode_access_token_rejects_ws_ticket() -> None:
    """Symmetric defense: WS tickets must not be usable as access tokens.

    PyJWT rejects tokens that carry an ``aud`` claim when the decoder did not
    supply an expected audience, so the ticket can't be impersonated as a
    long-lived session token through ``decode_access_token``.
    """
    ticket, _ = create_ws_ticket(
        session_jti=str(uuid4()),
        user_id=str(uuid4()),
        user_type="vendor",
    )
    with pytest.raises(JWTError):
        decode_access_token(ticket)
