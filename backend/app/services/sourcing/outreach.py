"""Batch vendor outreach — email matched vendors requesting candidates.

Reuses the portal's existing email_delivery client. Each send is recorded in
vendor_outreach (SENT / FAILED / SKIPPED) for the Vendor Outreach screen.
"""

from __future__ import annotations

import html
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.models.jobdiva_job import JobDivaJob
from app.models.vendor import Vendor
from app.models.vendor_outreach import VendorOutreach
from app.models.vendor_user import VendorUser
from app.schemas.sourcing import (
    OutreachLogItem,
    OutreachLogResponse,
    OutreachPreviewResponse,
    OutreachRecipient,
    OutreachSendResponse,
    OutreachSendResultItem,
)
from app.services.email_delivery import (
    EmailDeliveryError,
    OutboundEmailMessage,
    build_email_delivery_client,
)
from app.services.sourcing.matching import VendorMatchService, extract_keywords
from app.services.sourcing.text_utils import excerpt as clean_excerpt, strip_html
from app.services.sourcing.thread_tokens import make_thread_token, tag_subject

logger = logging.getLogger(__name__)

_MAX_EXCERPT = 700


def _job_location(job: JobDivaJob | None) -> str | None:
    if job is None:
        return None
    parts = [p for p in (job.city, job.state, job.country) if p]
    return ", ".join(parts) or None


def _is_placeholder(text: str) -> bool:
    low = text.lower()
    return (
        len(text) < 3
        or "to be assigned" in low
        or "to be decided" in low
        or low.strip("() ") in {"tbd", "tba", "n/a", "na", "skills"}
    )


def _job_skills_line(job: JobDivaJob | None, jd_text: str | None) -> str | None:
    """Best available 'key skills' line for the email."""
    if job and job.skills:
        skills = strip_html(job.skills)
        if skills and not _is_placeholder(skills):
            return skills[:240]
    combined = strip_html(
        " ".join(p for p in (job.title, job.skills, job.job_description) if p)
        if job
        else (jd_text or "")
    )
    kws = extract_keywords(combined, limit=10)
    return ", ".join(kws) if kws else None


@dataclass(slots=True)
class _OutreachContext:
    job: JobDivaJob | None
    job_title: str
    location: str | None
    ref: str | None
    skills_line: str | None
    jd_excerpt: str | None
    subject: str


class OutreachService:
    def __init__(self, *, db: Session, settings: Settings | None = None) -> None:
        self._db = db
        self._settings = settings or get_settings()
        self._client = build_email_delivery_client(settings=self._settings)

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

    def _resolve_context(
        self, requirement_id: str | None, jd_text: str | None, subject: str | None
    ) -> "_OutreachContext":
        job: JobDivaJob | None = None
        if requirement_id:
            try:
                job = self._db.get(JobDivaJob, UUID(requirement_id))
            except (ValueError, TypeError):
                job = None
        job_title = job.title if job else "an open role"
        jd_excerpt = (
            clean_excerpt(job.job_description, _MAX_EXCERPT)
            if job
            else clean_excerpt(jd_text, _MAX_EXCERPT)
        ) or None
        location = _job_location(job)
        ref = job.jobdiva_no if job else None
        skills_line = _job_skills_line(job, jd_text)

        default_subject = f"Candidate request: {job_title}"
        if location:
            default_subject += f" ({location})"
        resolved_subject = (subject or "").strip() or default_subject

        return _OutreachContext(
            job=job,
            job_title=job_title,
            location=location,
            ref=ref,
            skills_line=skills_line,
            jd_excerpt=jd_excerpt,
            subject=resolved_subject,
        )

    def _resolve_recipients(self, vendor_ids: list[str]) -> list[tuple[Vendor, str | None]]:
        user_emails = self._vendor_user_emails()
        out: list[tuple[Vendor, str | None]] = []
        for vid in vendor_ids:
            try:
                vendor = self._db.get(Vendor, UUID(vid))
            except (ValueError, TypeError):
                vendor = None
            if vendor is None:
                continue
            email = vendor.qb_primary_email or user_emails.get(vendor.vendor_id)
            out.append((vendor, email))
        return out

    def list_log(self, *, limit: int = 500) -> OutreachLogResponse:
        """Sent-outreach history for the Vendor Outreach screen."""
        rows = self._db.execute(
            select(VendorOutreach, Vendor.vendor_name)
            .join(Vendor, Vendor.vendor_id == VendorOutreach.vendor_id, isouter=True)
            .order_by(
                VendorOutreach.sent_at.desc().nullslast(),
                VendorOutreach.created_at.desc(),
            )
            .limit(limit)
        ).all()

        items: list[OutreachLogItem] = []
        for o, vendor_name in rows:
            items.append(
                OutreachLogItem(
                    outreach_id=str(o.outreach_id),
                    vendor_id=str(o.vendor_id),
                    vendor_name=vendor_name or "(unknown vendor)",
                    requirement_id=str(o.requirement_id) if o.requirement_id else None,
                    job_title=o.job_title,
                    region=o.region,
                    recipient_email=o.recipient_email,
                    subject=o.subject,
                    status=o.status,
                    error_message=o.error_message,
                    match_score=o.match_score,
                    matched_terms=list(o.matched_terms) if o.matched_terms else None,
                    jd_excerpt=o.jd_excerpt,
                    sent_at=o.sent_at,
                    replied_at=o.replied_at,
                    created_at=o.created_at,
                )
            )

        def _count(status: str) -> int:
            return self._db.execute(
                select(func.count()).select_from(VendorOutreach).where(
                    VendorOutreach.status == status
                )
            ).scalar_one()

        total = self._db.execute(
            select(func.count()).select_from(VendorOutreach)
        ).scalar_one()
        vendors_contacted = self._db.execute(
            select(func.count(func.distinct(VendorOutreach.vendor_id))).where(
                VendorOutreach.status == "SENT"
            )
        ).scalar_one()

        return OutreachLogResponse(
            items=items,
            total=total,
            sent=_count("SENT"),
            failed=_count("FAILED"),
            skipped=_count("SKIPPED"),
            vendors_contacted=vendors_contacted,
        )

    def build_preview(
        self,
        *,
        vendor_ids: list[str],
        requirement_id: str | None = None,
        jd_text: str | None = None,
        subject: str | None = None,
        message: str | None = None,
    ) -> OutreachPreviewResponse:
        """Render exactly what would be sent — subject, body, and recipients —
        without sending anything."""
        ctx = self._resolve_context(requirement_id, jd_text, subject)
        recipients_raw = self._resolve_recipients(vendor_ids)

        # Render the body once, greeting the first recipient (or a placeholder).
        sample_name = recipients_raw[0][0].vendor_name if recipients_raw else "Vendor"
        text_body, html_body = self._build_body(
            vendor_name=sample_name,
            job_title=ctx.job_title,
            location=ctx.location,
            ref=ctx.ref,
            skills_line=ctx.skills_line,
            jd_excerpt=ctx.jd_excerpt,
            message=message,
        )

        recipients = [
            OutreachRecipient(
                vendor_id=str(v.vendor_id),
                vendor_name=v.vendor_name,
                email=email,
                will_send=bool(email),
            )
            for v, email in recipients_raw
        ]
        send_count = sum(1 for r in recipients if r.will_send)
        return OutreachPreviewResponse(
            subject=ctx.subject,
            text_body=text_body,
            html_body=html_body,
            recipients=recipients,
            send_count=send_count,
            skip_count=len(recipients) - send_count,
        )

    def send_batch(
        self,
        *,
        vendor_ids: list[str],
        requirement_id: str | None = None,
        jd_text: str | None = None,
        subject: str | None = None,
        message: str | None = None,
        internal_user_id: UUID | None = None,
    ) -> OutreachSendResponse:
        # Resolve the JD source / job context (shared with preview).
        ctx = self._resolve_context(requirement_id, jd_text, subject)
        job = ctx.job
        job_title = ctx.job_title
        jd_excerpt = ctx.jd_excerpt
        location = ctx.location
        ref = ctx.ref
        skills_line = ctx.skills_line

        # Match context (score + terms) for the selected vendors.
        score_map: dict[str, tuple[int, list[str]]] = {}
        try:
            match = VendorMatchService(db=self._db).match(
                requirement_id=requirement_id, jd_text=jd_text
            )
            score_map = {m.vendor_id: (m.score, m.matched_terms) for m in match.matches}
        except Exception:  # noqa: BLE001 - scoring is best-effort context
            score_map = {}

        user_emails = self._vendor_user_emails()
        now = datetime.now(timezone.utc)
        results: list[OutreachSendResultItem] = []
        sent = failed = skipped = 0

        resolved_subject = ctx.subject

        for vid in vendor_ids:
            try:
                vendor = self._db.get(Vendor, UUID(vid))
            except (ValueError, TypeError):
                vendor = None
            if vendor is None:
                failed += 1
                results.append(
                    OutreachSendResultItem(
                        vendor_id=vid, vendor_name="(unknown)", status="FAILED",
                        error="Vendor not found.",
                    )
                )
                continue

            email = vendor.qb_primary_email or user_emails.get(vendor.vendor_id)
            score, terms = score_map.get(vid, (None, None))

            # Per-vendor thread token so a reply maps back to this exact outreach.
            token = make_thread_token()
            tagged_subject = tag_subject(resolved_subject, token)

            record = VendorOutreach(
                vendor_id=vendor.vendor_id,
                requirement_id=(job.jobdiva_job_id if job else None),
                job_id=(job.job_id if job else None),
                region=(job.region if job else None),
                job_title=(job.title if job else None),
                jd_excerpt=jd_excerpt,
                recipient_email=email,
                subject=resolved_subject,
                thread_token=token,
                match_score=score,
                matched_terms=terms,
                sent_by_internal_user_id=internal_user_id,
            )

            if not email:
                record.status = "SKIPPED"
                record.error_message = "No email on file for vendor."
                skipped += 1
                self._db.add(record)
                results.append(
                    OutreachSendResultItem(
                        vendor_id=vid, vendor_name=vendor.vendor_name, email=None,
                        status="SKIPPED", error="No email on file.",
                    )
                )
                continue

            text_body, html_body = self._build_body(
                vendor_name=vendor.vendor_name,
                job_title=job_title,
                location=location,
                ref=ref,
                skills_line=skills_line,
                jd_excerpt=jd_excerpt,
                message=message,
            )
            try:
                self._client.send_email(
                    OutboundEmailMessage(
                        recipient_email=email,
                        recipient_name=vendor.vendor_name,
                        subject=tagged_subject,
                        html_body=html_body,
                        text_body=text_body,
                        from_address=self._settings.password_reset_email_from_address,
                        from_name=self._settings.password_reset_email_from_name,
                    )
                )
                record.status = "SENT"
                record.sent_at = now
                sent += 1
                results.append(
                    OutreachSendResultItem(
                        vendor_id=vid, vendor_name=vendor.vendor_name, email=email,
                        status="SENT",
                    )
                )
            except EmailDeliveryError as exc:
                record.status = "FAILED"
                record.error_message = str(exc)
                failed += 1
                results.append(
                    OutreachSendResultItem(
                        vendor_id=vid, vendor_name=vendor.vendor_name, email=email,
                        status="FAILED", error=str(exc),
                    )
                )
            self._db.add(record)

        self._db.commit()
        return OutreachSendResponse(results=results, sent=sent, failed=failed, skipped=skipped)

    def _build_body(
        self,
        *,
        vendor_name: str,
        job_title: str,
        location: str | None,
        ref: str | None,
        skills_line: str | None,
        jd_excerpt: str | None,
        message: str | None,
    ) -> tuple[str, str]:
        support = self._settings.vendor_portal_support_email.strip()

        # Fully custom message overrides the template (but we keep the role block).
        if message and message.strip():
            text_body = message.strip()
            html_body = f"<p>{html.escape(text_body).replace(chr(10), '<br>')}</p>"
            return text_body, html_body

        # ---- plain text ----
        detail_lines = [f"Role: {job_title}"]
        if location:
            detail_lines.append(f"Location: {location}")
        if skills_line:
            detail_lines.append(f"Key skills: {skills_line}")
        if ref:
            detail_lines.append(f"Reference: {ref}")
        details = "\n".join(detail_lines)
        excerpt = (jd_excerpt or "").strip()

        text_body = (
            f"Hello {vendor_name},\n\n"
            "We're currently sourcing candidates for an open role with one of our clients "
            "and would value your help. Based on your areas of focus, this may be a good "
            "fit for your bench.\n\n"
            f"{details}\n"
            + (f"\nRole summary:\n{excerpt}\n" if excerpt else "")
            + "\nIf you have suitable, available candidates, simply reply to this email with "
            "their profiles (resume, current location, availability, and rate). We'll review "
            "and follow up promptly.\n\n"
            "Thank you for partnering with us.\n\n"
            "Best regards,\n"
            "Axiom Talent Acquisition\n"
            + (f"{support}\n" if support else "")
        )

        # ---- html ----
        rows = [("Role", job_title)]
        if location:
            rows.append(("Location", location))
        if skills_line:
            rows.append(("Key skills", skills_line))
        if ref:
            rows.append(("Reference", ref))
        detail_html = "".join(
            f"<tr><td style=\"padding:2px 12px 2px 0;color:#6b7280;font-size:13px;"
            f"vertical-align:top;\">{html.escape(label)}</td>"
            f"<td style=\"padding:2px 0;color:#111827;font-size:13px;\">"
            f"{html.escape(value)}</td></tr>"
            for label, value in rows
        )
        excerpt_html = (
            "<p style=\"margin:14px 0 4px;font-weight:600;color:#374151;\">Role summary</p>"
            f"<div style=\"padding:12px;border:1px solid #e5e7eb;background:#f9fafb;"
            f"border-radius:8px;white-space:pre-wrap;font-size:13px;color:#374151;\">"
            f"{html.escape(excerpt)}</div>"
            if excerpt
            else ""
        )
        html_body = (
            f"<p>Hello {html.escape(vendor_name)},</p>"
            "<p>We're currently sourcing candidates for an open role with one of our clients "
            "and would value your help. Based on your areas of focus, this may be a good fit "
            "for your bench.</p>"
            f"<table style=\"border-collapse:collapse;margin:8px 0;\">{detail_html}</table>"
            f"{excerpt_html}"
            "<p>If you have suitable, available candidates, simply reply to this email with "
            "their profiles (resume, current location, availability, and rate). We'll review "
            "and follow up promptly.</p>"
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
