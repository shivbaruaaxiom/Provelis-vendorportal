"""Shared parsing helpers for JobDiva responses.

JobDiva returns UPPERCASE field keys and almost everything as strings (numbers,
dates, booleans). Field names also vary slightly across endpoints/environments,
so extraction is deliberately defensive: case-insensitive, multi-key, and
tolerant of blank/garbage values (returns None rather than raising).
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Mapping

# Date formats observed across JobDiva BI endpoints.
_DATE_FORMATS = (
    "%Y-%m-%dT%H:%M:%S",
    "%Y-%m-%d %H:%M:%S",
    "%Y-%m-%d",
    "%m/%d/%Y %H:%M:%S",
    "%m/%d/%Y",
)

_TRUE_TOKENS = {"true", "t", "yes", "y", "1"}
_FALSE_TOKENS = {"false", "f", "no", "n", "0", ""}


def get_ci(row: Mapping[str, Any], *keys: str) -> Any:
    """Case-insensitive, multi-key lookup. Returns the first non-empty match.

    Tries the keys in order, matching JobDiva's UPPERCASE convention without
    forcing callers to know the exact casing.
    """

    if not row:
        return None
    lowered = {str(k).lower(): v for k, v in row.items()}
    for key in keys:
        value = lowered.get(key.lower())
        if value is not None and str(value).strip() != "":
            return value
    return None


def to_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def to_int(value: Any) -> int | None:
    text = to_str(value)
    if text is None:
        return None
    try:
        # Handles "3", "3.0", " 3 "
        return int(float(text))
    except (ValueError, TypeError):
        return None


def to_decimal(value: Any) -> Decimal | None:
    text = to_str(value)
    if text is None:
        return None
    # Strip common currency/format noise.
    cleaned = text.replace(",", "").replace("$", "").replace("₹", "").strip()
    try:
        return Decimal(cleaned)
    except (InvalidOperation, ValueError):
        return None


def to_bool(value: Any) -> bool | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    token = str(value).strip().lower()
    if token in _TRUE_TOKENS:
        return True
    if token in _FALSE_TOKENS:
        return None if token == "" else False
    return None


def to_datetime(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value
    text = str(value).strip()
    if not text or text.lower() in {"null", "none"}:
        return None
    # Trim fractional seconds / trailing Z that strptime can't take directly.
    candidate = text.replace("Z", "").split(".")[0].strip()
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(candidate, fmt)
        except ValueError:
            continue
    return None
