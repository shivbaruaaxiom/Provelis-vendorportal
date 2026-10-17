"""Rough JD -> vendor matching.

Deliberately simple and deterministic (no LLM): extract significant keywords
from the JD, then score each vendor by how many of those keywords appear in its
profile (specialization/industry tags weighted higher than free text). The goal
is Shiv's bar — "subtract away clearly-irrelevant vendors", not precision.
"""

from __future__ import annotations

import re
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.jobdiva_job import JobDivaJob
from app.models.vendor import Vendor
from app.models.vendor_sourcing_profile import VendorSourcingProfile
from app.models.vendor_user import VendorUser
from app.schemas.sourcing import VendorMatchItem, VendorMatchResponse
from app.services.sourcing.text_utils import strip_html

_TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9+#.]*")

# Common English + JD boilerplate words that carry no targeting signal.
_STOPWORDS: set[str] = {
    "the", "and", "for", "with", "you", "your", "are", "our", "will", "this", "that",
    "have", "has", "from", "all", "any", "but", "not", "can", "must", "should", "able",
    "who", "what", "when", "where", "how", "why", "which", "into", "out", "over", "per",
    "experience", "experienced", "years", "year", "work", "working", "team", "teams",
    "required", "requirement", "requirements", "responsibilities", "responsibility",
    "candidate", "candidates", "job", "jobs", "role", "roles", "position", "positions",
    "skills", "skill", "ability", "knowledge", "strong", "good", "excellent", "etc",
    "including", "include", "includes", "preferred", "plus", "looking", "seeking",
    "ideal", "must-have", "nice", "day", "days", "week", "month", "client", "clients",
    "company", "business", "support", "develop", "development", "design", "build",
    "new", "using", "use", "used", "across", "within", "they", "their", "them", "its",
    "min", "max", "high", "low", "full", "time", "part", "remote", "onsite", "hybrid",
    "rate", "bill", "pay", "usd", "inr", "hour", "hourly", "contract", "fulltime",
    # leftover HTML tokens (in case a JD slips through un-stripped)
    "div", "span", "font", "style", "br", "nbsp", "verdana", "arial", "px",
    # generic company-name words — must NOT drive a match (e.g. "Services Inc")
    "inc", "llc", "ltd", "pvt", "limited", "corp", "corporation", "co",
    "technologies", "technology", "tech", "consulting", "consultants", "consultant",
    "services", "solutions", "solution", "global", "systems", "system", "group",
    "staffing", "resources", "resource", "software", "labs", "enterprises",
    "enterprise", "associates", "partners", "international",
}


def extract_keywords(text: str | None, limit: int = 40) -> list[str]:
    """Return significant lowercase keywords from JD text (most frequent first)."""
    if not text:
        return []
    counts: dict[str, int] = {}
    for tok in _TOKEN_RE.findall(text.lower()):
        if len(tok) < 3 or tok in _STOPWORDS or not any(c.isalpha() for c in tok):
            continue
        counts[tok] = counts.get(tok, 0) + 1
    ordered = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
    return [tok for tok, _ in ordered[:limit]]


def _tokens(text: str | None) -> set[str]:
    if not text:
        return set()
    return {
        t
        for t in _TOKEN_RE.findall(text.lower())
        if len(t) >= 3 and t not in _STOPWORDS and any(c.isalpha() for c in t)
    }


class VendorMatchService:
    def __init__(self, *, db: Session) -> None:
        self._db = db

    # -- JD resolution ------------------------------------------------------

    def _jd_from_requirement(self, requirement_id: str) -> str | None:
        try:
            pk = UUID(requirement_id)
        except (ValueError, TypeError):
            return None
        job = self._db.get(JobDivaJob, pk)
        if job is None:
            return None
        # Strip HTML so markup tokens never become keywords.
        parts = [job.title, strip_html(job.skills), strip_html(job.job_description)]
        return " ".join(p for p in parts if p)

    # -- vendor email resolution -------------------------------------------

    def _vendor_user_emails(self) -> dict[UUID, str]:
        rows = self._db.execute(
            select(VendorUser.vendor_id, func.min(VendorUser.email))
            .where(VendorUser.is_active.is_(True))
            .group_by(VendorUser.vendor_id)
        ).all()
        return {vid: email for vid, email in rows if email}

    # -- match --------------------------------------------------------------

    def match(
        self,
        *,
        requirement_id: str | None = None,
        jd_text: str | None = None,
        min_score: int = 2,
        limit: int = 100,
    ) -> VendorMatchResponse:
        if requirement_id:
            source = "requirement"
            text = self._jd_from_requirement(requirement_id) or ""
        else:
            source = "jd_text"
            text = strip_html(jd_text or "")

        keywords = extract_keywords(text)
        kw_set = set(keywords)

        rows = self._db.execute(
            select(VendorSourcingProfile, Vendor)
            .join(Vendor, Vendor.vendor_id == VendorSourcingProfile.vendor_id)
        ).all()
        user_emails = self._vendor_user_emails()

        matches: list[VendorMatchItem] = []
        for prof, vendor in rows:
            spec_tokens = _tokens(
                " ".join((prof.specializations or []) + (prof.industries or []))
            )
            profile_tokens = _tokens(prof.profile_text)

            matched = kw_set & profile_tokens
            matched_spec = kw_set & spec_tokens
            if not matched and not matched_spec:
                continue

            # Specialization/industry hits weighted higher than free-text hits.
            score = len(matched) + 2 * len(matched_spec)
            if score < min_score:
                continue

            email = vendor.qb_primary_email or user_emails.get(vendor.vendor_id)
            matches.append(
                VendorMatchItem(
                    vendor_id=str(vendor.vendor_id),
                    vendor_name=vendor.vendor_name,
                    email=email,
                    has_email=bool(email),
                    score=score,
                    matched_terms=sorted(matched | matched_spec),
                    specializations=list(prof.specializations or []),
                    candidate_count=prof.candidate_count,
                )
            )

        matches.sort(key=lambda m: (-m.score, m.vendor_name.lower()))
        total_vendors = self._db.execute(
            select(func.count()).select_from(VendorSourcingProfile)
        ).scalar_one()

        return VendorMatchResponse(
            jd_keywords=keywords,
            matches=matches[:limit],
            total_vendors=total_vendors,
            source=source,
        )
