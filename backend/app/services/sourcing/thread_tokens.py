"""Thread tokens for correlating vendor replies back to an outreach.

We embed ``[VP-<token>]`` in the outreach email subject. A reply keeps the
subject (``RE: ... [VP-<token>]``), so parsing the token off an inbound message
identifies the exact outreach it answers.
"""

from __future__ import annotations

import re
import secrets

_MARKER = "VP-"
_TOKEN_RE = re.compile(r"\[VP-([A-Za-z0-9_\-]{6,32})\]")


def make_thread_token() -> str:
    """A short URL-safe token (~12 chars)."""
    return secrets.token_urlsafe(9)


def tag_subject(subject: str, token: str) -> str:
    """Append the thread token marker to a subject (idempotent)."""
    if f"[{_MARKER}{token}]" in subject:
        return subject
    return f"{subject} [{_MARKER}{token}]"


def parse_thread_token(subject: str | None) -> str | None:
    """Extract the token from a (reply) subject, if present."""
    if not subject:
        return None
    match = _TOKEN_RE.search(subject)
    return match.group(1) if match else None
