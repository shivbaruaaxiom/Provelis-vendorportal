"""Vendor sourcing profiles — the JD->vendor match signal.

A profile carries the descriptive fields the matcher scores against
(specialization tags, industries, free-text description). ``profile_text`` is a
denormalised lowercase blob kept in sync so the matcher reads one column.

History note: the QuickBooks data has no skills/industry, so profiles are NOT
derived from it — only ``candidate_count`` is seeded for context. The real match
signal is the tags/description Axiom enters.
"""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.vendor import Vendor
from app.models.vendor_sourcing_profile import VendorSourcingProfile
from app.models.vendor_user import VendorUser
from app.models.worker import Worker
from app.schemas.sourcing import VendorProfileItem, VendorProfileListResponse


def _clean_tags(values: list | None) -> list[str]:
    if not values:
        return []
    seen: list[str] = []
    for v in values:
        s = str(v).strip()
        if s and s.lower() not in {x.lower() for x in seen}:
            seen.append(s)
    return seen


def build_profile_text(
    vendor_name: str | None,
    company_name: str | None,
    specializations: list[str],
    industries: list[str],
    description: str | None,
) -> str:
    """Compose the lowercase searchable blob the matcher scores against."""
    parts: list[str] = []
    if vendor_name:
        parts.append(vendor_name)
    if company_name and company_name != vendor_name:
        parts.append(company_name)
    parts.extend(specializations)
    parts.extend(industries)
    if description:
        parts.append(description)
    return " ".join(parts).lower()


class VendorProfileService:
    def __init__(self, *, db: Session) -> None:
        self._db = db

    def _vendor_user_emails(self) -> dict[UUID, str]:
        rows = self._db.execute(
            select(VendorUser.vendor_id, func.min(VendorUser.email))
            .where(VendorUser.is_active.is_(True))
            .group_by(VendorUser.vendor_id)
        ).all()
        return {vid: email for vid, email in rows if email}

    def list_profiles(self) -> VendorProfileListResponse:
        """All vendors with their sourcing profile (auto-creating rows is not
        required — seed_all ensures they exist; vendors without a row still
        appear with empty fields)."""
        profiles = {
            p.vendor_id: p
            for p in self._db.execute(select(VendorSourcingProfile)).scalars().all()
        }
        vendors = self._db.execute(
            select(Vendor).order_by(Vendor.vendor_name.asc())
        ).scalars().all()
        user_emails = self._vendor_user_emails()

        items: list[VendorProfileItem] = []
        for v in vendors:
            p = profiles.get(v.vendor_id)
            email = v.qb_primary_email or user_emails.get(v.vendor_id)
            items.append(
                VendorProfileItem(
                    vendor_id=str(v.vendor_id),
                    vendor_name=v.vendor_name,
                    email=email,
                    has_email=bool(email),
                    specializations=list(p.specializations or []) if p else [],
                    industries=list(p.industries or []) if p else [],
                    locations=list(p.locations or []) if p else [],
                    description=p.description if p else None,
                    candidate_count=p.candidate_count if p else 0,
                    updated_at=p.updated_at if p else None,
                )
            )
        return VendorProfileListResponse(profiles=items)

    def _worker_counts(self) -> dict[UUID, int]:
        rows = self._db.execute(
            select(Worker.vendor_id, func.count())
            .where(Worker.vendor_id.isnot(None))
            .group_by(Worker.vendor_id)
        ).all()
        return {vid: cnt for vid, cnt in rows}

    def seed_all(self) -> dict[str, int]:
        """Ensure every vendor has a profile row; refresh candidate_count.

        Never overwrites manually-entered tags/industries/description.
        """
        counts = self._worker_counts()
        vendors = self._db.execute(select(Vendor)).scalars().all()
        existing = {
            p.vendor_id: p
            for p in self._db.execute(select(VendorSourcingProfile)).scalars().all()
        }

        created = 0
        updated = 0
        now = datetime.now(timezone.utc)
        for v in vendors:
            cnt = int(counts.get(v.vendor_id, 0))
            prof = existing.get(v.vendor_id)
            if prof is None:
                prof = VendorSourcingProfile(
                    vendor_id=v.vendor_id,
                    candidate_count=cnt,
                    seeded_at=now,
                    profile_text=build_profile_text(
                        v.vendor_name, v.qb_company_name, [], [], None
                    ),
                )
                self._db.add(prof)
                created += 1
            else:
                prof.candidate_count = cnt
                prof.seeded_at = now
                prof.profile_text = build_profile_text(
                    v.vendor_name,
                    v.qb_company_name,
                    _clean_tags(prof.specializations),
                    _clean_tags(prof.industries),
                    prof.description,
                )
                updated += 1

        self._db.commit()
        return {"vendors": len(vendors), "created": created, "updated": updated}

    def update_profile(
        self,
        vendor_id: UUID,
        *,
        specializations: list[str] | None = None,
        industries: list[str] | None = None,
        description: str | None = None,
        locations: list[str] | None = None,
        internal_user_id: UUID | None = None,
    ) -> VendorSourcingProfile:
        vendor = self._db.get(Vendor, vendor_id)
        if vendor is None:
            raise ValueError("Vendor not found.")

        prof = self._db.execute(
            select(VendorSourcingProfile).where(
                VendorSourcingProfile.vendor_id == vendor_id
            )
        ).scalar_one_or_none()
        if prof is None:
            prof = VendorSourcingProfile(vendor_id=vendor_id)
            self._db.add(prof)

        if specializations is not None:
            prof.specializations = _clean_tags(specializations)
        if industries is not None:
            prof.industries = _clean_tags(industries)
        if locations is not None:
            prof.locations = _clean_tags(locations)
        if description is not None:
            prof.description = description.strip() or None
        if internal_user_id is not None:
            prof.updated_by_internal_user_id = internal_user_id

        prof.profile_text = build_profile_text(
            vendor.vendor_name,
            vendor.qb_company_name,
            _clean_tags(prof.specializations),
            _clean_tags(prof.industries),
            prof.description,
        )
        self._db.commit()
        self._db.refresh(prof)
        return prof
