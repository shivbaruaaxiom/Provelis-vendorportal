from __future__ import annotations

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import Boolean, DateTime, ForeignKey, String, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import VendorUserRole
from app.models.mixins import TimestampMixin

class VendorUser(TimestampMixin, Base):
    __tablename__ = "vendor_users"

    user_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id"),
        nullable=False,
    )
    email: Mapped[str] = mapped_column(String, nullable=False)
    full_name: Mapped[str] = mapped_column(String, nullable=False)
    password_hash: Mapped[str | None] = mapped_column(String, nullable=True)
    sso_provider: Mapped[str | None] = mapped_column(String, nullable=True)
    sso_subject: Mapped[str | None] = mapped_column(String, nullable=True)
    role: Mapped[VendorUserRole] = mapped_column(
        sa.Enum(VendorUserRole, name="vendor_user_role", create_type=False),
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("false"),
    )
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    onboarding_dismissed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    __table_args__ = (
        sa.Index(
            "uq_vendor_users_email_lower",
            sa.func.lower(email),
            unique=True,
        ),
    )

    vendor: Mapped["Vendor"] = relationship(back_populates="users")
    submitted_invoices: Mapped[list["VendorInvoice"]] = relationship(
        back_populates="submitted_by_user",
        foreign_keys="VendorInvoice.submitted_by_user_id",
    )
    uploaded_invoice_files: Mapped[list["VendorInvoiceFile"]] = relationship(
        back_populates="uploaded_by_user",
        foreign_keys="VendorInvoiceFile.uploaded_by_user_id",
    )
    submitted_compliance_document_versions: Mapped[list["VendorComplianceDocumentVersion"]] = relationship(
        back_populates="submitted_by_user",
        foreign_keys="VendorComplianceDocumentVersion.submitted_by_user_id",
    )
    invites: Mapped[list["VendorUserInvite"]] = relationship(
        back_populates="user",
        foreign_keys="VendorUserInvite.user_id",
    )
