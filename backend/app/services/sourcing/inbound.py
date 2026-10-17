"""Inbound vendor-reply ingestion.

Polls the MS Graph mailbox, correlates each reply to an outreach via the
[VP-<token>] subject tag, parses candidate details (regex) + stores the resume
attachment, and creates an EMAIL-sourced vendor_submission. Deduped by Graph
message id; every step is fail-soft and recorded on vendor_inbound_emails.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.models.vendor_inbound_email import VendorInboundEmail
from app.models.vendor_outreach import VendorOutreach
from app.models.vendor_submission import VendorSubmission
from app.services.sourcing.graph_inbox import (
    GraphAttachment,
    GraphInboxClient,
    GraphInboxError,
    GraphMessage,
)
from app.services.sourcing.inbound_parsing import parse_candidate
from app.services.sourcing.storage_helpers import store_resume_safely
from app.services.sourcing.thread_tokens import parse_thread_token

logger = logging.getLogger(__name__)

_RESUME_EXT = (".pdf", ".docx", ".doc", ".txt", ".rtf")


@dataclass
class InboundSummary:
    scanned: int = 0
    new: int = 0
    matched_created: int = 0
    no_token: int = 0
    no_match: int = 0
    duplicates: int = 0
    errors: int = 0
    notes: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, object]:
        return {
            "scanned": self.scanned,
            "new": self.new,
            "matched_created": self.matched_created,
            "no_token": self.no_token,
            "no_match": self.no_match,
            "duplicates": self.duplicates,
            "errors": self.errors,
            "notes": self.notes,
        }


def _pick_resume(attachments: list[GraphAttachment]) -> GraphAttachment | None:
    for ext in _RESUME_EXT:
        for a in attachments:
            if (a.name or "").lower().endswith(ext) and a.content_bytes:
                return a
    return None


class InboundIngestionService:
    def __init__(
        self,
        db: Session,
        *,
        settings: Settings | None = None,
        client: GraphInboxClient | None = None,
    ) -> None:
        self._db = db
        self._settings = settings or get_settings()
        self._client = client or GraphInboxClient(self._settings)

    def close(self) -> None:
        self._client.close()

    def ingest_once(self) -> InboundSummary:
        summary = InboundSummary()
        if not self._client.is_configured:
            summary.notes.append("Graph inbox not configured (AZURE_* / inbox UPN).")
            return summary

        mailbox = self._settings.resolved_sourcing_reply_inbox_upn
        since = datetime.now(timezone.utc) - timedelta(
            hours=max(1, self._settings.sourcing_inbound_lookback_hours)
        )

        try:
            messages = self._client.list_inbox_messages(mailbox, since=since)
        except GraphInboxError as exc:
            summary.errors += 1
            summary.notes.append(f"list failed: {exc}")
            return summary

        summary.scanned = len(messages)
        for msg in messages:
            try:
                self._ingest_one(mailbox, msg, summary)
            except Exception as exc:  # noqa: BLE001 - per-message isolation
                summary.errors += 1
                summary.notes.append(str(exc)[:200])
                logger.exception("inbound: failed on message %s", msg.id)
                self._db.rollback()

        return summary

    def _ingest_one(self, mailbox: str, msg: GraphMessage, summary: InboundSummary) -> None:
        # Dedup by Graph message id.
        exists = self._db.execute(
            select(VendorInboundEmail.inbound_email_id).where(
                VendorInboundEmail.graph_message_id == msg.id
            )
        ).scalar_one_or_none()
        if exists is not None:
            summary.duplicates += 1
            return

        summary.new += 1
        token = parse_thread_token(msg.subject)
        record = VendorInboundEmail(
            graph_message_id=msg.id,
            graph_conversation_id=msg.conversation_id,
            mailbox_upn=mailbox,
            sender_address=msg.from_address,
            sender_name=msg.from_name,
            subject=msg.subject,
            body_preview=(msg.body_text or "")[:1000],
            has_attachments=msg.has_attachments,
            received_at=msg.received_at,
            thread_token=token,
            processed=True,
        )

        if not token:
            record.decision = "NO_TOKEN"
            record.decision_reason = "No [VP-…] token in subject; not a tracked reply."
            summary.no_token += 1
            self._db.add(record)
            self._db.commit()
            return

        outreach = self._db.execute(
            select(VendorOutreach).where(VendorOutreach.thread_token == token)
        ).scalar_one_or_none()
        if outreach is None:
            record.decision = "NO_MATCH"
            record.decision_reason = f"Token {token} matched no outreach."
            summary.no_match += 1
            self._db.add(record)
            self._db.commit()
            return

        record.matched_outreach_id = outreach.outreach_id

        # Persist the inbound row first so the submission can reference it.
        self._db.add(record)
        self._db.flush()

        parsed = parse_candidate(msg.body_text, sender_email=msg.from_address)
        candidate_name = parsed.name or (msg.from_name or "Candidate") + " (via email)"

        submission = VendorSubmission(
            vendor_id=outreach.vendor_id,
            requirement_id=outreach.requirement_id,
            job_title=outreach.job_title,
            outreach_id=outreach.outreach_id,
            inbound_email_id=record.inbound_email_id,
            source="EMAIL",
            candidate_name=candidate_name,
            candidate_email=parsed.email,
            candidate_phone=parsed.phone,
            current_location=parsed.location,
            availability=parsed.availability,
            pay_rate=parsed.pay_rate,
            notes=(msg.body_text or "")[:2000],
            status="NEW",
        )
        # Flush first so the DB assigns submission_id (used in the storage path).
        self._db.add(submission)
        self._db.flush()

        # Resume attachment (fail-soft).
        if msg.has_attachments:
            try:
                attachments = self._client.get_attachments(mailbox, msg.id)
                resume = _pick_resume(attachments)
                if resume is not None:
                    submission.resume_file_name = resume.name
                    submission.resume_content_type = resume.content_type
                    stored = store_resume_safely(
                        self._settings,
                        submission_id=submission.submission_id,
                        file_name=resume.name,
                        content_type=resume.content_type,
                        data=resume.content_bytes,
                    )
                    if stored is not None:
                        submission.resume_bucket = stored.bucket_name
                        submission.resume_storage_path = stored.storage_path
                        submission.resume_storage_url = stored.storage_url
            except Exception as exc:  # noqa: BLE001 - resume is best-effort
                logger.warning("inbound: resume handling failed for %s: %s", msg.id, exc)

        record.created_submission_id = submission.submission_id
        record.decision = "MATCHED_CREATED"
        record.decision_reason = f"Created submission for {candidate_name}."
        outreach.replied_at = datetime.now(timezone.utc)

        self._db.commit()
        summary.matched_created += 1
