from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from jwt import ExpiredSignatureError, InvalidTokenError
from passlib.context import CryptContext

from app.core.config import get_settings

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


class JWTError(Exception):
    pass


def verify_password(plain_password: str, hashed_password: str | None) -> bool:
    if not hashed_password:
        return False
    return pwd_context.verify(plain_password, hashed_password)


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def create_access_token(
    subject: dict[str, Any],
    *,
    issued_at: datetime | None = None,
    expires_at: datetime | None = None,
) -> str:
    settings = get_settings()
    now = issued_at or datetime.now(UTC)
    resolved_expires_at = expires_at or (
        now + timedelta(minutes=settings.jwt_access_token_expire_minutes)
    )
    payload = {
        **subject,
        "iat": int(now.timestamp()),
        "exp": int(resolved_expires_at.timestamp()),
    }
    token = jwt.encode(
        payload,
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
        headers={"typ": "JWT"},
    )
    return str(token)


def decode_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
    except ExpiredSignatureError as exc:
        raise JWTError("Token has expired.") from exc
    except InvalidTokenError as exc:
        raise JWTError("Invalid token format.") from exc
    return dict(payload)


# WebSocket handshake tickets are short-lived, audience-scoped JWTs that the
# frontend can hand to the browser. They cannot be used against REST endpoints
# (audience check would fail) and they expire in ~30s, so an XSS bug only has
# a narrow window to abuse them and only against the notifications channel.
WS_TICKET_AUDIENCE = "ws-notifications"
WS_TICKET_EXPIRE_SECONDS = 30


def create_ws_ticket(
    *,
    session_jti: str,
    user_id: str,
    user_type: str | None,
    issued_at: datetime | None = None,
) -> tuple[str, int]:
    """Mint a short-lived audience-scoped ticket for the WebSocket handshake.

    Returns ``(ticket, expires_in_seconds)``. The ticket carries the parent
    session's ``jti`` so revocation of the access token also invalidates the
    ticket (the WS handler re-checks the session against ``auth_sessions``).
    """
    settings = get_settings()
    now = issued_at or datetime.now(UTC)
    expires_at = now + timedelta(seconds=WS_TICKET_EXPIRE_SECONDS)
    payload: dict[str, Any] = {
        "aud": WS_TICKET_AUDIENCE,
        "jti": session_jti,
        "user_id": user_id,
        "user_type": user_type,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    token = jwt.encode(
        payload,
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
        headers={"typ": "JWT"},
    )
    return str(token), WS_TICKET_EXPIRE_SECONDS


def decode_ws_ticket(ticket: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        payload = jwt.decode(
            ticket,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            audience=WS_TICKET_AUDIENCE,
        )
    except ExpiredSignatureError as exc:
        raise JWTError("WebSocket ticket has expired.") from exc
    except InvalidTokenError as exc:
        raise JWTError("Invalid WebSocket ticket.") from exc
    return dict(payload)
