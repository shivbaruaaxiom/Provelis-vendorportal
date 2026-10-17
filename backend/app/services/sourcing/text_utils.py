"""Text helpers for sourcing — JD HTML cleanup.

JobDiva job descriptions come as raw HTML (``<div><span style=...>``). We strip
tags/entities before displaying, matching, or emailing so neither recruiters nor
the matcher see markup noise.
"""

from __future__ import annotations

import html
import re

_BR_RE = re.compile(r"(?i)<\s*br\s*/?>")
_BLOCK_END_RE = re.compile(r"(?i)</\s*(p|div|li|tr|h[1-6]|ul|ol)\s*>")
_TAG_RE = re.compile(r"<[^>]+>")
_INLINE_WS_RE = re.compile(r"[ \t ]+")
_MULTI_NL_RE = re.compile(r"\n\s*\n+")


def strip_html(text: str | None) -> str:
    """Convert HTML to readable plain text (preserving line breaks)."""
    if not text:
        return ""
    if "<" not in text and "&" not in text:
        return text.strip()
    t = _BR_RE.sub("\n", text)
    t = _BLOCK_END_RE.sub("\n", t)
    t = _TAG_RE.sub(" ", t)
    t = html.unescape(t)
    # Repair common mojibake: U+FFFD usually replaced a dash/bullet in source.
    t = t.replace("�", "-")
    t = _INLINE_WS_RE.sub(" ", t)
    t = _MULTI_NL_RE.sub("\n\n", t)
    # tidy spaces around newlines
    t = "\n".join(line.strip() for line in t.splitlines())
    return t.strip()


def excerpt(text: str | None, limit: int = 600) -> str:
    """Clean + truncate to a readable excerpt on a word boundary."""
    clean = strip_html(text)
    if len(clean) <= limit:
        return clean
    cut = clean[:limit].rsplit(" ", 1)[0]
    return cut + "…"
