from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import PurePosixPath
from uuid import UUID, uuid4

from sqlalchemy import func, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, joinedload

from app.models.enums import (
    ComplianceDocumentActorType,
    ComplianceDocumentEventType,
    ComplianceDocumentStatus,
    ComplianceDocumentVersionStatus,
)
from app.models.internal_user import InternalUser
from app.models.vendor_compliance_document import (
    VendorComplianceDocument,
    VendorComplianceDocumentEvent,
    VendorComplianceDocumentVersion,
)
from app.models.vendor_user import VendorUser
from app.services.email_delivery import (
    ComplianceExpiryEmailMessage,
    ComplianceExpiryEmailSender,
)
from app.services.storage import AzureBlobStorageService, StoredFile, StorageServiceError


logger = logging.getLogger(__name__)


MAX_COMPLIANCE_DOCUMENT_BYTES = 10 * 1024 * 1024
ALLOWED_COMPLIANCE_EXTENSIONS = {
    ".pdf",
    ".doc",
    ".docx",
    ".png",
    ".jpg",
    ".jpeg",
    ".xlsx",
    ".csv",
}

DEFAULT_REQUIRED_DOCUMENTS: tuple[dict[str, str], ...] = (
    {
        "document_type": "W9",
        "label": "W-9 Form",
        "description": "IRS Request for Taxpayer Identification Number and Certification.",
    },
    {
        "document_type": "BANK_DETAILS",
        "label": "Bank Details / ACH Authorization",
        "description": "Voided check or bank letter with ACH routing and account numbers.",
    },
    {
        "document_type": "INSURANCE",
        "label": "Certificate of Insurance",
        "description": "General liability insurance certificate.",
    },
    {
        "document_type": "WORKERS_COMP",
        "label": "Workers' Compensation Insurance",
        "description": "Proof of workers' compensation coverage.",
    },
    {
        "document_type": "NDA",
        "label": "Non-Disclosure Agreement",
        "description": "Signed NDA protecting confidential information.",
    },
    {
        "document_type": "SSA",
        "label": "Supplier Services Agreement",
        "description": "Signed Supplier Services Agreement (SSA) with Axiom. "
        "Sign it from the Agreements page; a signed copy satisfies this requirement automatically.",
    },
)


class VendorComplianceDocumentServiceError(Exception):
    def __init__(self, detail: str, *, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


@dataclass(slots=True)
class ComplianceDocumentFileCreate:
    file_name: str
    content_type: str
    file_size: int
    file_data: bytes


@dataclass(slots=True)
class ComplianceEligibilityBlocker:
    document_id: UUID
    document_type: str
    label: str
    status: str
    reason: str


@dataclass(slots=True)
class ComplianceEligibilityResult:
    vendor_id: UUID
    can_submit_invoice: bool
    approved_required_count: int
    required_count: int
    pending_review_count: int
    blockers: list[ComplianceEligibilityBlocker]


class VendorComplianceDocumentService:
    def __init__(
        self,
        *,
        db: Session,
        storage_service: AzureBlobStorageService | None = None,
    ) -> None:
        self._db = db
        self._storage_service = storage_service

    def ensure_default_required_documents(self, *, vendor_id: UUID) -> None:
        existing_types = {
            row[0]
            for row in (
                self._db.query(VendorComplianceDocument.document_type)
                .filter(
                    VendorComplianceDocument.vendor_id == vendor_id,
                    VendorComplianceDocument.is_custom.is_(False),
                )
                .all()
            )
        }

        for definition in DEFAULT_REQUIRED_DOCUMENTS:
            document_type = definition["document_type"]
            if document_type in existing_types:
                continue
            self._db.add(
                VendorComplianceDocument(
                    vendor_id=vendor_id,
                    document_type=document_type,
                    label=definition["label"],
                    description=definition["description"],
                    is_custom=False,
                    is_required=True,
                    status=ComplianceDocumentStatus.MISSING,
                )
            )
        self._db.commit()

    def list_vendor_documents(self, *, vendor_id: UUID) -> list[VendorComplianceDocument]:
        self.ensure_default_required_documents(vendor_id=vendor_id)
        return (
            self._db.query(VendorComplianceDocument)
            .options(
                joinedload(VendorComplianceDocument.active_version),
                joinedload(VendorComplianceDocument.pending_version),
                joinedload(VendorComplianceDocument.versions),
            )
            .filter(VendorComplianceDocument.vendor_id == vendor_id)
            .order_by(
                VendorComplianceDocument.is_required.desc(),
                VendorComplianceDocument.document_type,
            )
            .all()
        )

    def upload_vendor_document(
        self,
        *,
        current_vendor_user: VendorUser,
        document_type: str,
        label: str | None,
        description: str | None,
        expires_at,
        file: ComplianceDocumentFileCreate,
    ) -> VendorComplianceDocument:
        if self._storage_service is None or not self._storage_service.has_vendor_compliance_storage:
            raise VendorComplianceDocumentServiceError(
                "Vendor compliance document storage is not configured.",
                status_code=503,
            )

        validated_file = self._validate_file(file)
        normalized_type = self._normalize_document_type(document_type)
        uploaded_file: StoredFile | None = None

        try:
            document = self._get_or_create_document(
                vendor_id=current_vendor_user.vendor_id,
                document_type=normalized_type,
                label=label,
                description=description,
                created_by_user_id=current_vendor_user.user_id,
            )

            if document.pending_version_id is not None:
                raise VendorComplianceDocumentServiceError(
                    "This document already has a pending version awaiting review.",
                    status_code=409,
                )

            version_id = uuid4()
            version_no = self._next_version_no(document_id=document.document_id)
            checksum = hashlib.sha256(validated_file.file_data).hexdigest()
            uploaded_file = self._storage_service.upload_vendor_compliance_document(
                vendor_id=current_vendor_user.vendor_id,
                document_id=document.document_id,
                version_id=version_id,
                document_type=normalized_type,
                file_name=validated_file.file_name,
                content_type=validated_file.content_type,
                file_data=validated_file.file_data,
            )
            version = VendorComplianceDocumentVersion(
                version_id=version_id,
                document_id=document.document_id,
                vendor_id=current_vendor_user.vendor_id,
                version_no=version_no,
                status=ComplianceDocumentVersionStatus.PENDING_REVIEW,
                file_name=validated_file.file_name,
                content_type=uploaded_file.content_type,
                file_size_bytes=validated_file.file_size,
                checksum_sha256=checksum,
                storage_provider=uploaded_file.storage_provider,
                bucket_name=uploaded_file.bucket_name,
                storage_path=uploaded_file.storage_path,
                storage_url=uploaded_file.storage_url,
                submitted_by_user_id=current_vendor_user.user_id,
                expires_at=expires_at,
            )
            previous_status = self._status_value(document.status)
            self._db.add(version)
            self._db.flush()

            document.pending_version_id = version_id
            document.status = (
                ComplianceDocumentStatus.PENDING_REPLACEMENT_REVIEW
                if document.active_version_id is not None
                else ComplianceDocumentStatus.PENDING_REVIEW
            )
            document.expires_at = expires_at
            if description is not None:
                document.description = description

            self._db.add(
                self._build_event(
                    document=document,
                    version_id=version_id,
                    event_type=(
                        ComplianceDocumentEventType.REPLACEMENT_UPLOADED
                        if previous_status == ComplianceDocumentStatus.APPROVED.value
                        else ComplianceDocumentEventType.UPLOADED
                    ),
                    actor_type=ComplianceDocumentActorType.VENDOR,
                    actor_vendor_user_id=current_vendor_user.user_id,
                    previous_status=previous_status,
                    new_status=self._status_value(document.status),
                    note="Vendor submitted a compliance document for review.",
                )
            )
            self._db.commit()
            self._db.refresh(document)
            return document
        except StorageServiceError as exc:
            self._db.rollback()
            raise VendorComplianceDocumentServiceError(exc.detail, status_code=502) from exc
        except SQLAlchemyError as exc:
            self._db.rollback()
            if uploaded_file is not None:
                self._cleanup_uploaded_file(uploaded_file)
            raise VendorComplianceDocumentServiceError(
                "Failed to save compliance document.",
                status_code=500,
            ) from exc

    def approve_pending_version(
        self,
        *,
        document_id: UUID,
        current_internal_user: InternalUser,
        review_note: str | None = None,
        expires_at=None,
    ) -> VendorComplianceDocument:
        document = self._get_document_for_internal_review(document_id=document_id)
        if document.pending_version is None:
            raise VendorComplianceDocumentServiceError(
                "No pending version is available for approval.",
                status_code=409,
            )

        previous_status = self._status_value(document.status)
        pending_version = document.pending_version
        previous_active_version = document.active_version

        if previous_active_version is not None:
            previous_active_version.status = ComplianceDocumentVersionStatus.SUPERSEDED

        pending_version.status = ComplianceDocumentVersionStatus.APPROVED
        pending_version.reviewed_by_internal_user_id = current_internal_user.internal_user_id
        pending_version.review_note = review_note
        pending_version.reviewed_at = datetime.now(UTC)
        if expires_at is not None:
            pending_version.expires_at = expires_at

        document.active_version_id = pending_version.version_id
        document.pending_version_id = None
        document.status = ComplianceDocumentStatus.APPROVED
        document.expires_at = pending_version.expires_at
        document.updated_by_internal_user_id = current_internal_user.internal_user_id

        self._db.add(
            self._build_event(
                document=document,
                version_id=pending_version.version_id,
                event_type=ComplianceDocumentEventType.APPROVED,
                actor_type=ComplianceDocumentActorType.AXIOM,
                actor_internal_user_id=current_internal_user.internal_user_id,
                previous_status=previous_status,
                new_status=self._status_value(document.status),
                note=review_note,
            )
        )
        self._db.commit()
        self._db.refresh(document)
        return document

    def ingest_signed_agreement_as_approved(
        self,
        *,
        vendor_id: UUID,
        document_type: str,
        file: ComplianceDocumentFileCreate,
        agreement_number: str | None = None,
        signed_at: datetime | None = None,
        source_submission_id: int | None = None,
        expires_at=None,
    ) -> VendorComplianceDocument:
        """SYSTEM-actor ingest of an externally-signed agreement (ACA e-signature)
        as a directly-APPROVED compliance-document version. Mirrors the
        upload→approve path but with no live VendorUser / InternalUser (the signer
        is attributed via ACA's own audit chain). Idempotent on the file checksum:
        re-posting the same signed bytes returns the existing document unchanged.
        """
        if self._storage_service is None or not self._storage_service.has_vendor_compliance_storage:
            raise VendorComplianceDocumentServiceError(
                "Vendor compliance document storage is not configured.",
                status_code=503,
            )

        validated_file = self._validate_file(file)
        normalized_type = self._normalize_document_type(document_type)
        checksum = hashlib.sha256(validated_file.file_data).hexdigest()

        document = self._get_or_create_document(
            vendor_id=vendor_id,
            document_type=normalized_type,
            label=None,
            description=None,
            created_by_user_id=None,
        )

        # Idempotency: a version with this exact checksum already ingested → no-op.
        existing = (
            self._db.query(VendorComplianceDocumentVersion)
            .filter(
                VendorComplianceDocumentVersion.document_id == document.document_id,
                VendorComplianceDocumentVersion.checksum_sha256 == checksum,
            )
            .first()
        )
        if existing is not None:
            self._db.refresh(document)
            return document

        uploaded_file: StoredFile | None = None
        try:
            version_id = uuid4()
            version_no = self._next_version_no(document_id=document.document_id)
            uploaded_file = self._storage_service.upload_vendor_compliance_document(
                vendor_id=vendor_id,
                document_id=document.document_id,
                version_id=version_id,
                document_type=normalized_type,
                file_name=validated_file.file_name,
                content_type=validated_file.content_type,
                file_data=validated_file.file_data,
            )
            note = "Signed via ACA e-signature."
            details = [d for d in (
                f"agreement {agreement_number}" if agreement_number else None,
                f"submission {source_submission_id}" if source_submission_id is not None else None,
            ) if d]
            if details:
                note = f"{note} ({', '.join(details)})"

            version = VendorComplianceDocumentVersion(
                version_id=version_id,
                document_id=document.document_id,
                vendor_id=vendor_id,
                version_no=version_no,
                status=ComplianceDocumentVersionStatus.APPROVED,
                file_name=validated_file.file_name,
                content_type=uploaded_file.content_type,
                file_size_bytes=validated_file.file_size,
                checksum_sha256=checksum,
                storage_provider=uploaded_file.storage_provider,
                bucket_name=uploaded_file.bucket_name,
                storage_path=uploaded_file.storage_path,
                storage_url=uploaded_file.storage_url,
                submitted_by_user_id=None,
                reviewed_by_internal_user_id=None,
                reviewed_at=signed_at or datetime.now(UTC),
                review_note=note,
                expires_at=expires_at,
            )
            previous_status = self._status_value(document.status)
            if document.active_version is not None:
                document.active_version.status = ComplianceDocumentVersionStatus.SUPERSEDED
            self._db.add(version)
            self._db.flush()

            document.active_version_id = version_id
            document.pending_version_id = None
            document.status = ComplianceDocumentStatus.APPROVED
            document.expires_at = expires_at

            self._db.add(
                self._build_event(
                    document=document,
                    version_id=version_id,
                    event_type=ComplianceDocumentEventType.APPROVED,
                    actor_type=ComplianceDocumentActorType.SYSTEM,
                    previous_status=previous_status,
                    new_status=self._status_value(document.status),
                    note=note,
                )
            )
            self._db.commit()
            self._db.refresh(document)
            return document
        except StorageServiceError as exc:
            self._db.rollback()
            raise VendorComplianceDocumentServiceError(exc.detail, status_code=502) from exc
        except SQLAlchemyError as exc:
            self._db.rollback()
            if uploaded_file is not None:
                self._cleanup_uploaded_file(uploaded_file)
            raise VendorComplianceDocumentServiceError(
                "Failed to ingest signed agreement.",
                status_code=500,
            ) from exc

    def reject_pending_version(
        self,
        *,
        document_id: UUID,
        current_internal_user: InternalUser,
        rejection_reason: str,
    ) -> VendorComplianceDocument:
        document = self._get_document_for_internal_review(document_id=document_id)
        if document.pending_version is None:
            raise VendorComplianceDocumentServiceError(
                "No pending version is available for rejection.",
                status_code=409,
            )

        previous_status = self._status_value(document.status)
        pending_version = document.pending_version
        pending_version.status = ComplianceDocumentVersionStatus.REJECTED
        pending_version.reviewed_by_internal_user_id = current_internal_user.internal_user_id
        pending_version.rejection_reason = rejection_reason
        pending_version.reviewed_at = datetime.now(UTC)

        document.pending_version_id = None
        document.status = (
            ComplianceDocumentStatus.APPROVED
            if document.active_version_id is not None
            else ComplianceDocumentStatus.REJECTED
        )
        document.updated_by_internal_user_id = current_internal_user.internal_user_id

        self._db.add(
            self._build_event(
                document=document,
                version_id=pending_version.version_id,
                event_type=ComplianceDocumentEventType.REJECTED,
                actor_type=ComplianceDocumentActorType.AXIOM,
                actor_internal_user_id=current_internal_user.internal_user_id,
                previous_status=previous_status,
                new_status=self._status_value(document.status),
                note=rejection_reason,
            )
        )
        self._db.commit()
        self._db.refresh(document)
        return document

    def get_version_for_vendor(
        self,
        *,
        vendor_id: UUID,
        document_id: UUID,
        version_id: UUID,
    ) -> VendorComplianceDocumentVersion:
        version = (
            self._db.query(VendorComplianceDocumentVersion)
            .filter(
                VendorComplianceDocumentVersion.vendor_id == vendor_id,
                VendorComplianceDocumentVersion.document_id == document_id,
                VendorComplianceDocumentVersion.version_id == version_id,
            )
            .first()
        )
        if version is None:
            raise VendorComplianceDocumentServiceError("Document version not found.", status_code=404)
        return version

    def get_version_for_axiom(
        self,
        *,
        document_id: UUID,
        version_id: UUID,
    ) -> VendorComplianceDocumentVersion:
        version = (
            self._db.query(VendorComplianceDocumentVersion)
            .filter(
                VendorComplianceDocumentVersion.document_id == document_id,
                VendorComplianceDocumentVersion.version_id == version_id,
            )
            .first()
        )
        if version is None:
            raise VendorComplianceDocumentServiceError("Document version not found.", status_code=404)
        return version

    def read_version_bytes(self, *, version: VendorComplianceDocumentVersion) -> bytes:
        if self._storage_service is None:
            raise VendorComplianceDocumentServiceError("File storage is not configured.", status_code=503)
        try:
            return self._storage_service.download_attachment(
                bucket_name=version.bucket_name,
                storage_path=version.storage_path,
            )
        except StorageServiceError as exc:
            raise VendorComplianceDocumentServiceError(exc.detail, status_code=502) from exc

    def compute_invoice_eligibility(self, *, vendor_id: UUID) -> ComplianceEligibilityResult:
        documents = self.list_vendor_documents(vendor_id=vendor_id)
        required_documents = [document for document in documents if document.is_required]
        blockers = [
            self._build_blocker(document)
            for document in required_documents
            if self._document_blocks_invoice(document)
        ]
        approved_required_count = len(required_documents) - len(blockers)
        pending_review_count = sum(
            1
            for document in documents
            if self._status_value(document.status)
            in {
                ComplianceDocumentStatus.PENDING_REVIEW.value,
                ComplianceDocumentStatus.PENDING_REPLACEMENT_REVIEW.value,
            }
        )
        return ComplianceEligibilityResult(
            vendor_id=vendor_id,
            can_submit_invoice=len(blockers) == 0,
            approved_required_count=approved_required_count,
            required_count=len(required_documents),
            pending_review_count=pending_review_count,
            blockers=blockers,
        )

    def process_compliance_expiry_alerts(
        self,
        *,
        now: datetime,
        thresholds_days: list[int],
        email_sender: ComplianceExpiryEmailSender | None = None,
        from_address: str = "",
        from_name: str = "",
    ) -> dict[str, int]:
        """Notify vendors about approved compliance documents that are approaching or
        past their expiry date, and transition lapsed documents to EXPIRED.

        Reminders are de-duplicated per document via ``expiry_reminder_stage`` so a vendor
        is alerted once per crossed threshold (e.g. 30, 14, 7, 1 days) and once on expiry.
        The ledger resets automatically when a newly approved version sets a new expiry.
        """
        today = now.date()
        documents = (
            self._db.query(VendorComplianceDocument)
            .options(joinedload(VendorComplianceDocument.active_version))
            .filter(
                VendorComplianceDocument.status == ComplianceDocumentStatus.APPROVED,
                VendorComplianceDocument.expires_at.isnot(None),
            )
            .all()
        )

        expiring_count = 0
        expired_count = 0
        for document in documents:
            expires_on: date = document.expires_at  # type: ignore[assignment]

            # Reset the reminder ledger when the expiry date changes (new approved version).
            if document.expiry_reminder_for_date != expires_on:
                document.expiry_reminder_stage = None
                document.expiry_reminder_for_date = expires_on

            days_until_expiry = (expires_on - today).days
            action, target_stage = self._decide_expiry_alert(
                days_until_expiry=days_until_expiry,
                thresholds_days=thresholds_days,
                current_stage=document.expiry_reminder_stage,
            )
            if action == "none":
                continue

            if action == "expired":
                if self._dispatch_expiry_alert(
                    document=document,
                    notification_kind="EXPIRED",
                    days_until_expiry=days_until_expiry,
                    expires_on=expires_on,
                    email_sender=email_sender,
                    from_address=from_address,
                    from_name=from_name,
                ):
                    expired_count += 1
                continue

            # action == "expiring"
            if self._dispatch_expiry_alert(
                document=document,
                notification_kind="EXPIRING",
                days_until_expiry=days_until_expiry,
                expires_on=expires_on,
                email_sender=email_sender,
                from_address=from_address,
                from_name=from_name,
            ):
                document.expiry_reminder_stage = target_stage
                self._db.add(document)
                try:
                    self._db.commit()
                except SQLAlchemyError:
                    logger.exception(
                        "Failed to persist expiry reminder stage for document %s.",
                        document.document_id,
                    )
                    self._db.rollback()
                    continue
                expiring_count += 1

        return {"expiring_count": expiring_count, "expired_count": expired_count}

    @staticmethod
    def _decide_expiry_alert(
        *,
        days_until_expiry: int,
        thresholds_days: list[int],
        current_stage: int | None,
    ) -> tuple[str, int | None]:
        """Decide whether a document needs an expiry alert this run.

        Returns ``("expired", None)`` once the date has passed, ``("expiring", stage)``
        when the document has crossed into a nearer (smaller) reminder threshold than the
        one last sent, or ``("none", None)`` when no alert is due. ``stage`` is the
        threshold the caller should record so the same bucket is not re-notified."""
        if days_until_expiry < 0:
            return ("expired", None)

        applicable = [t for t in thresholds_days if days_until_expiry <= t]
        if not applicable:
            return ("none", None)

        target_stage = min(applicable)
        if current_stage is not None and target_stage >= current_stage:
            return ("none", None)
        return ("expiring", target_stage)

    def _dispatch_expiry_alert(
        self,
        *,
        document: VendorComplianceDocument,
        notification_kind: str,
        days_until_expiry: int,
        expires_on: date,
        email_sender: ComplianceExpiryEmailSender | None,
        from_address: str,
        from_name: str,
    ) -> bool:
        """Record the EXPIRED transition (if any) plus an in-app notification in one
        transaction, then email the vendor's active users. Returns ``True`` when the
        database side committed successfully so the caller can count/advance the ledger."""
        notification_type = (
            "COMPLIANCE_DOCUMENT_EXPIRED"
            if notification_kind == "EXPIRED"
            else "COMPLIANCE_DOCUMENT_EXPIRING"
        )

        if notification_kind == "EXPIRED":
            previous_status = self._status_value(document.status)
            document.status = ComplianceDocumentStatus.EXPIRED
            if document.active_version is not None:
                document.active_version.status = ComplianceDocumentVersionStatus.EXPIRED
            document.expiry_reminder_stage = None
            self._db.add(
                self._build_event(
                    document=document,
                    version_id=document.active_version_id,
                    event_type=ComplianceDocumentEventType.EXPIRED,
                    actor_type=ComplianceDocumentActorType.SYSTEM,
                    previous_status=previous_status,
                    new_status=self._status_value(document.status),
                    note="Document expired and requires a current version.",
                )
            )

        try:
            self._db.execute(
                text(
                    """
                    INSERT INTO notifications
                        (notification_type, entity_type, entity_id, user_type, user_id, is_read)
                    SELECT
                        :notification_type, 'compliance_document', :entity_id, 'VENDOR',
                        user_id, false
                    FROM vendor_users
                    WHERE vendor_id = :vendor_id
                      AND is_active = true
                    """
                ),
                {
                    "notification_type": notification_type,
                    "entity_id": str(document.document_id),
                    "vendor_id": str(document.vendor_id),
                },
            )
            self._db.commit()
        except Exception:
            logger.exception(
                "Failed to record compliance expiry alert for document %s. "
                "Check that the notification_type enum includes '%s'.",
                document.document_id,
                notification_type,
            )
            self._db.rollback()
            return False

        self._send_expiry_emails(
            document=document,
            notification_kind=notification_kind,
            days_until_expiry=days_until_expiry,
            expires_on=expires_on,
            email_sender=email_sender,
            from_address=from_address,
            from_name=from_name,
        )
        return True

    def _send_expiry_emails(
        self,
        *,
        document: VendorComplianceDocument,
        notification_kind: str,
        days_until_expiry: int,
        expires_on: date,
        email_sender: ComplianceExpiryEmailSender | None,
        from_address: str,
        from_name: str,
    ) -> None:
        if email_sender is None:
            return
        recipients = (
            self._db.query(VendorUser.email, VendorUser.full_name)
            .filter(
                VendorUser.vendor_id == document.vendor_id,
                VendorUser.is_active.is_(True),
            )
            .all()
        )
        for email_address, full_name in recipients:
            if not email_address:
                continue
            try:
                email_sender.send_compliance_expiry_email(
                    ComplianceExpiryEmailMessage(
                        recipient_email=email_address,
                        recipient_name=full_name or "there",
                        document_label=document.label,
                        days_until_expiry=max(days_until_expiry, 0),
                        expires_on=f"{expires_on:%B} {expires_on.day}, {expires_on.year}",
                        notification_kind=notification_kind,
                        from_address=from_address,
                        from_name=from_name,
                    )
                )
            except Exception:
                logger.exception(
                    "Failed to send compliance expiry email to %s for document %s.",
                    email_address,
                    document.document_id,
                )

    def _get_or_create_document(
        self,
        *,
        vendor_id: UUID,
        document_type: str,
        label: str | None,
        description: str | None,
        created_by_user_id: UUID | None,
    ) -> VendorComplianceDocument:
        document = (
            self._db.query(VendorComplianceDocument)
            .filter(
                VendorComplianceDocument.vendor_id == vendor_id,
                func.lower(VendorComplianceDocument.document_type) == document_type.lower(),
                VendorComplianceDocument.is_custom.is_(False),
            )
            .first()
        )
        if document is not None:
            return document

        document = VendorComplianceDocument(
            document_id=uuid4(),
            vendor_id=vendor_id,
            document_type=document_type,
            label=label or document_type.replace("_", " ").title(),
            description=description,
            is_custom=False,
            is_required=True,
            status=ComplianceDocumentStatus.MISSING,
            created_by_user_id=created_by_user_id,
        )
        self._db.add(document)
        self._db.flush()
        return document

    def _get_document_for_internal_review(self, *, document_id: UUID) -> VendorComplianceDocument:
        document = (
            self._db.query(VendorComplianceDocument)
            .options(
                joinedload(VendorComplianceDocument.active_version),
                joinedload(VendorComplianceDocument.pending_version),
            )
            .filter(VendorComplianceDocument.document_id == document_id)
            .first()
        )
        if document is None:
            raise VendorComplianceDocumentServiceError("Document not found.", status_code=404)
        return document

    def _next_version_no(self, *, document_id: UUID) -> int:
        current_max = (
            self._db.query(func.max(VendorComplianceDocumentVersion.version_no))
            .filter(VendorComplianceDocumentVersion.document_id == document_id)
            .scalar()
        )
        return int(current_max or 0) + 1

    def _validate_file(self, file: ComplianceDocumentFileCreate) -> ComplianceDocumentFileCreate:
        if file.file_size <= 0:
            raise VendorComplianceDocumentServiceError("Uploaded file is empty.", status_code=400)
        if file.file_size > MAX_COMPLIANCE_DOCUMENT_BYTES:
            raise VendorComplianceDocumentServiceError(
                "Compliance documents cannot exceed 10 MB.",
                status_code=400,
            )

        safe_name = PurePosixPath(file.file_name).name
        extension = PurePosixPath(safe_name).suffix.lower()
        if extension not in ALLOWED_COMPLIANCE_EXTENSIONS:
            raise VendorComplianceDocumentServiceError(
                "Unsupported compliance document file type.",
                status_code=400,
            )

        return ComplianceDocumentFileCreate(
            file_name=safe_name,
            content_type=file.content_type or "application/octet-stream",
            file_size=file.file_size,
            file_data=file.file_data,
        )

    @staticmethod
    def _normalize_document_type(document_type: str) -> str:
        return document_type.strip().upper().replace(" ", "_")

    @staticmethod
    def _status_value(status: object) -> str:
        return str(status.value if hasattr(status, "value") else status)

    def _document_blocks_invoice(self, document: VendorComplianceDocument) -> bool:
        if not document.is_required:
            return False
        if (
            self._status_value(document.status)
            == ComplianceDocumentStatus.PENDING_REPLACEMENT_REVIEW.value
            and document.active_version is not None
            and self._status_value(document.active_version.status)
            == ComplianceDocumentVersionStatus.APPROVED.value
        ):
            return False
        return self._status_value(document.status) != ComplianceDocumentStatus.APPROVED.value

    def _build_blocker(self, document: VendorComplianceDocument) -> ComplianceEligibilityBlocker:
        status = self._status_value(document.status)
        reason_map = {
            ComplianceDocumentStatus.MISSING.value: "Required document has not been uploaded.",
            ComplianceDocumentStatus.PENDING_REVIEW.value: "Required document is awaiting Axiom review.",
            ComplianceDocumentStatus.PENDING_REPLACEMENT_REVIEW.value: "Required replacement is awaiting Axiom review.",
            ComplianceDocumentStatus.REJECTED.value: "Required document was rejected.",
            ComplianceDocumentStatus.EXPIRED.value: "Required document is expired.",
        }
        return ComplianceEligibilityBlocker(
            document_id=document.document_id,
            document_type=document.document_type,
            label=document.label,
            status=status,
            reason=reason_map.get(status, "Required document is not approved."),
        )

    def _build_event(
        self,
        *,
        document: VendorComplianceDocument,
        version_id: UUID | None,
        event_type: ComplianceDocumentEventType,
        actor_type: ComplianceDocumentActorType,
        previous_status: str | None,
        new_status: str | None,
        note: str | None = None,
        actor_vendor_user_id: UUID | None = None,
        actor_internal_user_id: UUID | None = None,
    ) -> VendorComplianceDocumentEvent:
        return VendorComplianceDocumentEvent(
            document_id=document.document_id,
            version_id=version_id,
            vendor_id=document.vendor_id,
            event_type=event_type,
            actor_type=actor_type,
            actor_vendor_user_id=actor_vendor_user_id,
            actor_internal_user_id=actor_internal_user_id,
            previous_status=previous_status,
            new_status=new_status,
            note=note,
        )

    def _cleanup_uploaded_file(self, stored_file: StoredFile) -> None:
        if self._storage_service is None:
            return
        self._storage_service.delete_attachment(
            bucket_name=stored_file.bucket_name,
            storage_path=stored_file.storage_path,
        )
