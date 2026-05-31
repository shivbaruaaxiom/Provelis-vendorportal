from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import PurePosixPath
from uuid import UUID, uuid4

from sqlalchemy import func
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
from app.services.storage import AzureBlobStorageService, StoredFile, StorageServiceError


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

    def _get_or_create_document(
        self,
        *,
        vendor_id: UUID,
        document_type: str,
        label: str | None,
        description: str | None,
        created_by_user_id: UUID,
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
