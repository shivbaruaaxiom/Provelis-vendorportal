from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import BigInteger, Boolean, Date, DateTime, ForeignKey, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import (
    ComplianceDocumentActorType,
    ComplianceDocumentEventType,
    ComplianceDocumentStatus,
    ComplianceDocumentVersionStatus,
)
from app.models.mixins import TimestampMixin


class VendorComplianceDocument(TimestampMixin, Base):
    __tablename__ = "vendor_compliance_documents"

    document_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id", ondelete="CASCADE"),
        nullable=False,
    )
    document_type: Mapped[str] = mapped_column(String, nullable=False)
    label: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_custom: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("false"),
    )
    is_required: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("true"),
    )
    status: Mapped[ComplianceDocumentStatus] = mapped_column(
        sa.Enum(
            ComplianceDocumentStatus,
            name="compliance_document_status",
            create_type=False,
        ),
        nullable=False,
        server_default=text("'MISSING'"),
    )
    active_version_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey(
            "vendor_compliance_document_versions.version_id",
            ondelete="SET NULL",
            use_alter=True,
        ),
        nullable=True,
    )
    pending_version_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey(
            "vendor_compliance_document_versions.version_id",
            ondelete="SET NULL",
            use_alter=True,
        ),
        nullable=True,
    )
    expires_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    expiry_reminder_stage: Mapped[int | None] = mapped_column(Integer, nullable=True)
    expiry_reminder_for_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_users.user_id"),
        nullable=True,
    )
    updated_by_internal_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("internal_users.internal_user_id"),
        nullable=True,
    )

    vendor: Mapped["Vendor"] = relationship(back_populates="compliance_documents")
    versions: Mapped[list["VendorComplianceDocumentVersion"]] = relationship(
        back_populates="document",
        foreign_keys="VendorComplianceDocumentVersion.document_id",
        cascade="all, delete-orphan",
        order_by="VendorComplianceDocumentVersion.version_no.desc()",
    )
    active_version: Mapped["VendorComplianceDocumentVersion | None"] = relationship(
        foreign_keys=[active_version_id],
        post_update=True,
    )
    pending_version: Mapped["VendorComplianceDocumentVersion | None"] = relationship(
        foreign_keys=[pending_version_id],
        post_update=True,
    )
    events: Mapped[list["VendorComplianceDocumentEvent"]] = relationship(
        back_populates="document",
        cascade="all, delete-orphan",
        order_by="VendorComplianceDocumentEvent.created_at.desc()",
    )


class VendorComplianceDocumentVersion(Base):
    __tablename__ = "vendor_compliance_document_versions"

    version_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    document_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_compliance_documents.document_id", ondelete="CASCADE"),
        nullable=False,
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id", ondelete="CASCADE"),
        nullable=False,
    )
    version_no: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("1"),
    )
    status: Mapped[ComplianceDocumentVersionStatus] = mapped_column(
        sa.Enum(
            ComplianceDocumentVersionStatus,
            name="compliance_document_version_status",
            create_type=False,
        ),
        nullable=False,
        server_default=text("'PENDING_REVIEW'"),
    )
    file_name: Mapped[str] = mapped_column(String, nullable=False)
    content_type: Mapped[str | None] = mapped_column(String, nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    checksum_sha256: Mapped[str | None] = mapped_column(String, nullable=True)
    storage_provider: Mapped[str] = mapped_column(
        String,
        nullable=False,
        server_default=text("'AZURE_BLOB'"),
    )
    bucket_name: Mapped[str] = mapped_column(
        String,
        nullable=False,
        server_default=text("'vendor-compliance-documents'"),
    )
    storage_path: Mapped[str] = mapped_column(String, nullable=False)
    storage_url: Mapped[str] = mapped_column(Text, nullable=False)
    submitted_by_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_users.user_id"),
        nullable=True,
    )
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    reviewed_by_internal_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("internal_users.internal_user_id"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    expires_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
        onupdate=text("now()"),
    )

    document: Mapped[VendorComplianceDocument] = relationship(
        back_populates="versions",
        foreign_keys=[document_id],
    )
    vendor: Mapped["Vendor"] = relationship(back_populates="compliance_document_versions")
    submitted_by_user: Mapped["VendorUser | None"] = relationship(
        back_populates="submitted_compliance_document_versions",
        foreign_keys=[submitted_by_user_id],
    )
    reviewed_by_internal_user: Mapped["InternalUser | None"] = relationship(
        back_populates="reviewed_compliance_document_versions",
        foreign_keys=[reviewed_by_internal_user_id],
    )
    events: Mapped[list["VendorComplianceDocumentEvent"]] = relationship(
        back_populates="version",
        order_by="VendorComplianceDocumentEvent.created_at.desc()",
    )


class VendorComplianceDocumentEvent(Base):
    __tablename__ = "vendor_compliance_document_events"

    event_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    document_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_compliance_documents.document_id", ondelete="CASCADE"),
        nullable=False,
    )
    version_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_compliance_document_versions.version_id", ondelete="SET NULL"),
        nullable=True,
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id", ondelete="CASCADE"),
        nullable=False,
    )
    event_type: Mapped[ComplianceDocumentEventType] = mapped_column(
        sa.Enum(
            ComplianceDocumentEventType,
            name="compliance_document_event_type",
            create_type=False,
        ),
        nullable=False,
    )
    actor_type: Mapped[ComplianceDocumentActorType] = mapped_column(
        sa.Enum(
            ComplianceDocumentActorType,
            name="compliance_document_actor_type",
            create_type=False,
        ),
        nullable=False,
    )
    actor_vendor_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_users.user_id"),
        nullable=True,
    )
    actor_internal_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("internal_users.internal_user_id"),
        nullable=True,
    )
    previous_status: Mapped[str | None] = mapped_column(String, nullable=True)
    new_status: Mapped[str | None] = mapped_column(String, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    event_metadata: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )

    document: Mapped[VendorComplianceDocument] = relationship(back_populates="events")
    version: Mapped[VendorComplianceDocumentVersion | None] = relationship(
        back_populates="events",
        foreign_keys=[version_id],
    )
    vendor: Mapped["Vendor"] = relationship(back_populates="compliance_document_events")
