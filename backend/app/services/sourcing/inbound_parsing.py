"""Regex-based parsing of vendor reply emails into candidate fields.

No LLM/embeddings — conservative labelled-field extraction with sensible
fallbacks, mirroring the proven Nexus-PULSE approach. Operates on plain text
(HTML is stripped upstream by the Graph client / text_utils).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# Strip a leading reply/quote marker line so we parse the vendor's new text.
_QUOTE_SPLIT = re.compile(
    r"\n\s*(?:on .+ wrote:|from:\s|-----original message-----|________________)",
    re.IGNORECASE,
)

_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE_RE = re.compile(r"(?:\+?\d{1,3}[\s.\-]?)?\(?(\d{3})\)?[\s.\-]?(\d{3})[\s.\-]?(\d{4})")
_YEARS_RE = re.compile(r"(\d{1,2})\s*(?:\+\s*)?(?:years?|yrs?)", re.IGNORECASE)
_RATE_RE = re.compile(
    r"(?:[$₹]\s*\d[\d,]*(?:\.\d+)?\s*(?:/\s*(?:hr|hour|year|yr|annum|month))?"
    r"|\d[\d,]*\s*(?:lpa|per\s*hour|/hr|/hour|usd|inr))",
    re.IGNORECASE,
)

# field -> ordered label alternatives
_LABELS: dict[str, list[str]] = {
    "name": [
        r"candidate\s*name", r"consultant\s*name", r"resource\s*name",
        r"profile\s*name", r"full\s*name", r"name",
    ],
    "title": [r"job\s*title", r"designation", r"position", r"role", r"title"],
    "email": [r"email\s*id", r"email\s*address", r"e-?mail", r"contact\s*email"],
    "phone": [r"contact\s*number", r"mobile", r"cell", r"phone", r"direct\s*number"],
    "location": [r"current\s*location", r"location", r"based\s*in", r"city"],
    "availability": [r"notice\s*period", r"availability", r"available\s*from", r"joining"],
    "pay_rate": [r"pay\s*rate", r"bill\s*rate", r"rate", r"expected\s*rate", r"ctc", r"salary"],
}


@dataclass(slots=True)
class ParsedCandidate:
    name: str | None = None
    title: str | None = None
    email: str | None = None
    phone: str | None = None
    location: str | None = None
    availability: str | None = None
    pay_rate: str | None = None


def _new_text(body: str) -> str:
    """Keep only the vendor's new reply text (drop quoted original)."""
    if not body:
        return ""
    return _QUOTE_SPLIT.split(body, maxsplit=1)[0]


def _labelled(body: str, labels: list[str]) -> str | None:
    for label in labels:
        pattern = re.compile(
            rf"^\s*[*>\-\s]*{label}\s*[:\-]\s*(.+?)\s*$",
            re.IGNORECASE | re.MULTILINE,
        )
        m = pattern.search(body)
        if m:
            value = m.group(1).strip().strip("*").strip().rstrip(".;,")
            if value:
                return value
    return None


def _looks_like_name(value: str | None) -> bool:
    if not value:
        return False
    v = value.strip()
    if "@" in v or any(ch.isdigit() for ch in v):
        return False
    parts = v.split()
    if not (1 <= len(parts) <= 4):
        return False
    return all(p[:1].isalpha() for p in parts) and len(v) <= 60


def parse_candidate(body_text: str, *, sender_email: str | None = None) -> ParsedCandidate:
    text = _new_text(body_text or "")
    result = ParsedCandidate()

    # Labelled fields first.
    result.name = _labelled(text, _LABELS["name"])
    result.title = _labelled(text, _LABELS["title"])
    result.email = _labelled(text, _LABELS["email"])
    result.phone = _labelled(text, _LABELS["phone"])
    result.location = _labelled(text, _LABELS["location"])
    result.availability = _labelled(text, _LABELS["availability"])
    result.pay_rate = _labelled(text, _LABELS["pay_rate"])

    # Email fallback: first address that isn't the sender.
    if not result.email or not _EMAIL_RE.fullmatch(result.email):
        for m in _EMAIL_RE.finditer(text):
            addr = m.group(0)
            if sender_email and addr.lower() == sender_email.lower():
                continue
            result.email = addr
            break

    # Phone fallback.
    if not result.phone:
        m = _PHONE_RE.search(text)
        if m:
            result.phone = m.group(0).strip()

    # Pay-rate fallback.
    if not result.pay_rate:
        m = _RATE_RE.search(text)
        if m:
            result.pay_rate = m.group(0).strip()

    # Name fallback: a plausible name from an early line if the label missed.
    if not _looks_like_name(result.name):
        result.name = None
        for line in (ln.strip(" *>-\t") for ln in text.splitlines()):
            if _looks_like_name(line) and line.lower() not in {"hi", "hello", "team"}:
                result.name = line.strip()
                break

    return result
