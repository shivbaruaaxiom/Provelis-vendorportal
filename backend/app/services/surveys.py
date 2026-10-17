"""Vendor availability survey.

Axiom blasts a short survey to all active vendors; vendors answer via a
tokenized public link; answers enrich ``vendor_sourcing_profiles`` so the
JD->vendor matcher gains real signal.

Reuses the portal's existing email_delivery client (same path as outreach).
"""

from __future__ import annotations

import hashlib
import html
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.models.enums import VendorStatus
from app.models.vendor import Vendor
from app.models.vendor_sourcing_profile import VendorSourcingProfile
from app.models.vendor_survey_invite import VendorSurveyInvite
from app.models.vendor_survey_response import VendorSurveyResponse
from app.models.vendor_user import VendorUser
from app.schemas.surveys import (
    SurveyContextResponse,
    SurveyPreviewResponse,
    SurveyQuestion,
    SurveyRecipientItem,
    SurveyRecipientPreview,
    SurveySendResponse,
    SurveyStatusResponse,
)
from app.services.email_delivery import (
    EmailDeliveryError,
    OutboundEmailMessage,
    build_email_delivery_client,
)
from app.services.sourcing.vendor_profiles import build_profile_text

logger = logging.getLogger(__name__)

_INVITE_TTL_DAYS = 60

# Fixed MVP question set. The public form renders straight from this list, so
# adding/removing a question here is the only change needed (answers are JSONB).
SURVEY_QUESTIONS: list[SurveyQuestion] = [
    SurveyQuestion(
        id="skills",
        label="What skills / technologies do you currently staff?",
        type="tags",
        required=True,
        placeholder="e.g. React, Java, SAP, QA Automation",
        help_text="Separate with commas.",
    ),
    SurveyQuestion(
        id="roles",
        label="What roles do you typically provide?",
        type="tags",
        placeholder="e.g. Developer, Business Analyst, Project Manager",
        help_text="Separate with commas.",
    ),
    SurveyQuestion(
        id="seniority",
        label="Seniority levels you have available",
        type="multiselect",
        options=["Junior", "Mid", "Senior", "Lead / Architect"],
    ),
    SurveyQuestion(
        id="candidates_available",
        label="Approx. candidates available now",
        type="number",
        placeholder="0",
    ),
    SurveyQuestion(
        id="availability",
        label="Typical availability / lead time",
        type="select",
        options=["Immediate", "Within 2 weeks", "Within 30 days", "Varies"],
    ),
    SurveyQuestion(
        id="locations",
        label="Locations / regions you can staff",
        type="tags",
        placeholder="e.g. Toronto, Remote (US), Bengaluru",
        help_text="Separate with commas.",
    ),
    SurveyQuestion(
        id="work_authorization",
        label="Work authorization types you can provide",
        type="multiselect",
        options=["US Citizen", "Green Card", "H1B", "OPT / CPT", "TN", "Other"],
    ),
    SurveyQuestion(
        id="notes",
        label="Anything else we should know?",
        type="textarea",
        placeholder="Notable specializations, industries, or constraints.",
    ),
]


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _as_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        items = [str(v).strip() for v in value]
    else:
        items = [part.strip() for part in str(value).split(",")]
    out: list[str] = []
    for item in items:
        if item and item.lower() not in {x.lower() for x in out}:
            out.append(item)
    return out


class VendorSurveyService:
    def __init__(self, *, db: Session, settings: Settings | None = None) -> None:
        self._db = db
        self._settings = settings or get_settings()

    # ---- vendor email resolution (qb email, else active vendor user) ----------

    def _vendor_user_emails(self) -> dict[UUID, str]:
        rows = self._db.execute(
            select(VendorUser.vendor_id, VendorUser.email).where(
                VendorUser.is_active.is_(True)
            )
        ).all()
        out: dict[UUID, str] = {}
        for vid, email in rows:
            if email and vid not in out:
                out[vid] = email
        return out

    def _active_recipients(self) -> list[tuple[Vendor, str | None]]:
        """All active vendors paired with their best email (qb, else user)."""
        user_emails = self._vendor_user_emails()
        vendors = (
            self._db.execute(
                select(Vendor)
                .where(Vendor.status == VendorStatus.ACTIVE)
                .order_by(Vendor.vendor_name.asc())
            )
            .scalars()
            .all()
        )
        return [
            (v, v.qb_primary_email or user_emails.get(v.vendor_id)) for v in vendors
        ]

    # ---- Axiom: preview (no send — the human-in-the-loop review) ---------------

    def preview(self, *, survey_base_url: str | None = None) -> SurveyPreviewResponse:
        recipients_raw = self._active_recipients()
        sample_name = next(
            (v.vendor_name for v, email in recipients_raw if email),
            "Vendor",
        )
        base = (survey_base_url or "").rstrip("/")
        sample_link = f"{base}/survey?token=…"
        text_body, html_body = self._build_email(sample_name, sample_link)

        recipients = [
            SurveyRecipientPreview(
                vendor_id=str(v.vendor_id),
                vendor_name=v.vendor_name,
                email=email,
                will_send=bool(email),
            )
            for v, email in recipients_raw
        ]
        send_count = sum(1 for r in recipients if r.will_send)
        return SurveyPreviewResponse(
            subject="Tell us what talent you have available",
            text_body=text_body,
            html_body=html_body,
            questions=SURVEY_QUESTIONS,
            recipients=recipients,
            total=len(recipients),
            send_count=send_count,
            skip_count=len(recipients) - send_count,
        )

    # ---- Axiom: send to all active vendors ------------------------------------

    def send_to_all_active(
        self,
        *,
        survey_base_url: str,
        vendor_ids: list[str] | None = None,
        internal_user_id: UUID | None = None,
    ) -> SurveySendResponse:
        client = build_email_delivery_client(settings=self._settings)
        now = datetime.now(timezone.utc)
        base = survey_base_url.rstrip("/")

        recipients_raw = self._active_recipients()
        if vendor_ids is not None:
            wanted = {str(v) for v in vendor_ids}
            recipients_raw = [
                (v, e) for (v, e) in recipients_raw if str(v.vendor_id) in wanted
            ]
        existing = {
            inv.vendor_id: inv
            for inv in self._db.execute(select(VendorSurveyInvite)).scalars().all()
        }

        total = len(recipients_raw)
        sent = failed = skipped = 0

        for vendor, email in recipients_raw:
            if not email:
                skipped += 1
                continue

            token = secrets.token_urlsafe(32)
            invite = existing.get(vendor.vendor_id)
            if invite is None:
                invite = VendorSurveyInvite(vendor_id=vendor.vendor_id)
                self._db.add(invite)
            invite.email = email
            invite.token_hash = _hash_token(token)
            invite.expires_at = now + timedelta(days=_INVITE_TTL_DAYS)
            invite.sent_by_internal_user_id = internal_user_id
            invite.error_message = None

            link = f"{base}/survey?token={token}"
            text_body, html_body = self._build_email(vendor.vendor_name, link)
            try:
                client.send_email(
                    OutboundEmailMessage(
                        recipient_email=email,
                        recipient_name=vendor.vendor_name,
                        subject="Tell us what talent you have available",
                        html_body=html_body,
                        text_body=text_body,
                        from_address=self._settings.password_reset_email_from_address,
                        from_name=self._settings.password_reset_email_from_name,
                    )
                )
                invite.status = "SENT"
                invite.sent_at = now
                sent += 1
            except EmailDeliveryError as exc:  # pragma: no cover - delivery dependent
                invite.status = "FAILED"
                invite.error_message = str(exc)
                failed += 1

        self._db.commit()
        return SurveySendResponse(total=total, sent=sent, failed=failed, skipped=skipped)

    def _build_email(self, vendor_name: str, link: str) -> tuple[str, str]:
        support = self._settings.vendor_portal_support_email.strip()
        text_body = (
            f"Hello {vendor_name},\n\n"
            "To help us match you to the right roles faster, please tell us what "
            "candidates and skills you currently have (or expect to have) available. "
            "It takes about two minutes and means we'll reach out to you first when a "
            "matching role opens.\n\n"
            f"Complete the short survey: {link}\n\n"
            "Thank you for partnering with us.\n\n"
            "Best regards,\n"
            "Axiom Talent Acquisition\n"
            + (f"{support}\n" if support else "")
        )
        safe_link = html.escape(link, quote=True)
        html_body = (
            f"<p>Hello {html.escape(vendor_name)},</p>"
            "<p>To help us match you to the right roles faster, please tell us what "
            "candidates and skills you currently have (or expect to have) available. "
            "It takes about two minutes and means we&rsquo;ll reach out to you first "
            "when a matching role opens.</p>"
            f"<p style=\"margin:18px 0;\"><a href=\"{safe_link}\" "
            "style=\"display:inline-block;padding:10px 18px;background:#742775;color:#ffffff;"
            "text-decoration:none;font-weight:600;\">Complete the survey</a></p>"
            "<p>Thank you for partnering with us.</p>"
            "<p>Best regards,<br>Axiom Talent Acquisition</p>"
            + (
                f"<p style=\"font-size:12px;color:#6b7280;\">Questions? "
                f"<a href=\"mailto:{html.escape(support)}\">{html.escape(support)}</a></p>"
                if support
                else ""
            )
        )
        return text_body, html_body

    # ---- Public: validate token + return survey context -----------------------

    def _get_invite(self, token: str) -> VendorSurveyInvite:
        invite = self._db.execute(
            select(VendorSurveyInvite).where(
                VendorSurveyInvite.token_hash == _hash_token(token)
            )
        ).scalar_one_or_none()
        if invite is None:
            raise SurveyError("This survey link is invalid.", status_code=404)
        if invite.expires_at <= datetime.now(invite.expires_at.tzinfo):
            raise SurveyError("This survey link has expired.", status_code=400)
        return invite

    def get_context(self, token: str) -> SurveyContextResponse:
        invite = self._get_invite(token)
        vendor = self._db.get(Vendor, invite.vendor_id)
        vendor_name = vendor.vendor_name if vendor else "your company"

        if invite.opened_at is None:
            invite.opened_at = datetime.now(timezone.utc)
            self._db.commit()

        response = self._db.execute(
            select(VendorSurveyResponse).where(
                VendorSurveyResponse.invite_id == invite.invite_id
            )
        ).scalar_one_or_none()

        return SurveyContextResponse(
            vendor_name=vendor_name,
            already_responded=response is not None,
            questions=SURVEY_QUESTIONS,
            answers=dict(response.answers) if response else None,
        )

    def submit(self, token: str, answers: dict[str, Any]) -> str:
        invite = self._get_invite(token)
        vendor = self._db.get(Vendor, invite.vendor_id)
        if vendor is None:
            raise SurveyError("Vendor not found.", status_code=404)

        now = datetime.now(timezone.utc)
        response = self._db.execute(
            select(VendorSurveyResponse).where(
                VendorSurveyResponse.invite_id == invite.invite_id
            )
        ).scalar_one_or_none()
        if response is None:
            response = VendorSurveyResponse(
                invite_id=invite.invite_id, vendor_id=invite.vendor_id
            )
            self._db.add(response)
        response.answers = answers
        response.submitted_at = now
        invite.responded_at = now

        self._enrich_profile(vendor, answers)
        self._db.commit()
        return vendor.vendor_name

    def _enrich_profile(self, vendor: Vendor, answers: dict[str, Any]) -> None:
        """Merge survey answers into the vendor's sourcing profile so the
        JD->vendor matcher picks them up. Never destructive — unions tags."""
        prof = self._db.execute(
            select(VendorSourcingProfile).where(
                VendorSourcingProfile.vendor_id == vendor.vendor_id
            )
        ).scalar_one_or_none()
        if prof is None:
            prof = VendorSourcingProfile(vendor_id=vendor.vendor_id)
            self._db.add(prof)

        skills = _as_list(answers.get("skills"))
        roles = _as_list(answers.get("roles"))
        locations = _as_list(answers.get("locations"))

        prof.specializations = _as_list(
            list(prof.specializations or []) + skills + roles
        )
        prof.locations = _as_list(list(prof.locations or []) + locations)

        raw_count = answers.get("candidates_available")
        try:
            if raw_count not in (None, ""):
                prof.candidate_count = max(0, int(float(str(raw_count))))
        except (TypeError, ValueError):
            pass

        # Fold the qualitative answers into the description blob the matcher reads.
        bits: list[str] = []
        seniority = _as_list(answers.get("seniority"))
        if seniority:
            bits.append("Seniority: " + ", ".join(seniority))
        availability = str(answers.get("availability") or "").strip()
        if availability:
            bits.append("Availability: " + availability)
        work_auth = _as_list(answers.get("work_authorization"))
        if work_auth:
            bits.append("Work authorization: " + ", ".join(work_auth))
        notes = str(answers.get("notes") or "").strip()
        if notes:
            bits.append(notes)
        if bits:
            prof.description = " | ".join(bits)

        prof.profile_text = build_profile_text(
            vendor.vendor_name,
            vendor.qb_company_name,
            list(prof.specializations or []),
            list(prof.industries or []),
            prof.description,
        )

    # ---- Axiom: status + responses --------------------------------------------

    def status(self) -> SurveyStatusResponse:
        active_vendor_count = self._db.execute(
            select(func.count())
            .select_from(Vendor)
            .where(Vendor.status == VendorStatus.ACTIVE)
        ).scalar_one()

        rows = self._db.execute(
            select(VendorSurveyInvite, Vendor.vendor_name)
            .join(Vendor, Vendor.vendor_id == VendorSurveyInvite.vendor_id, isouter=True)
            .order_by(
                VendorSurveyInvite.responded_at.desc().nullslast(),
                VendorSurveyInvite.sent_at.desc().nullslast(),
            )
        ).all()

        responses = {
            r.invite_id: r
            for r in self._db.execute(select(VendorSurveyResponse)).scalars().all()
        }

        recipients: list[SurveyRecipientItem] = []
        sent = failed = opened = responded = 0
        for inv, vendor_name in rows:
            if inv.status == "SENT":
                sent += 1
            elif inv.status == "FAILED":
                failed += 1
            if inv.opened_at is not None:
                opened += 1
            if inv.responded_at is not None:
                responded += 1
            resp = responses.get(inv.invite_id)
            recipients.append(
                SurveyRecipientItem(
                    vendor_id=str(inv.vendor_id),
                    vendor_name=vendor_name or "(unknown vendor)",
                    email=inv.email,
                    status=inv.status,
                    error_message=inv.error_message,
                    sent_at=inv.sent_at,
                    opened_at=inv.opened_at,
                    responded_at=inv.responded_at,
                    answers=dict(resp.answers) if resp else None,
                )
            )

        return SurveyStatusResponse(
            questions=SURVEY_QUESTIONS,
            recipients=recipients,
            active_vendor_count=active_vendor_count,
            sent=sent,
            failed=failed,
            opened=opened,
            responded=responded,
        )


class SurveyError(Exception):
    def __init__(self, detail: str, *, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code
