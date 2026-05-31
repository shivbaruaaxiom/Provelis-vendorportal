from __future__ import annotations

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import Boolean, DateTime, String, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import InternalUserRole
from app.models.mixins import TimestampMixin

class InternalUser(TimestampMixin, Base):
    __tablename__ = "internal_users"

    internal_user_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    email: Mapped[str] = mapped_column(String, nullable=False)
    full_name: Mapped[str] = mapped_column(String, nullable=False)
    role: Mapped[InternalUserRole] = mapped_column(
        sa.Enum(InternalUserRole, name="internal_user_role", create_type=False),
        nullable=False,
    )
    password_hash: Mapped[str | None] = mapped_column(
        String,
        nullable=True,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("true"),
    )
    sso_provider: Mapped[str | None] = mapped_column(String, nullable=True)
    sso_subject: Mapped[str | None] = mapped_column(String, nullable=True)
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    __table_args__ = (
        sa.Index(
            "uq_internal_users_email_lower",
            sa.func.lower(email),
            unique=True,
        ),
    )

    sent_invites: Mapped[list["VendorUserInvite"]] = relationship(
        back_populates="invited_by_user",
        foreign_keys="VendorUserInvite.invited_by_user_id",
    )
    quickbooks_connections: Mapped[list["QuickbooksConnection"]] = relationship(
        back_populates="connected_by_user",
        foreign_keys="QuickbooksConnection.connected_by_user_id",
    )
    reviewed_compliance_document_versions: Mapped[list["VendorComplianceDocumentVersion"]] = relationship(
        back_populates="reviewed_by_internal_user",
        foreign_keys="VendorComplianceDocumentVersion.reviewed_by_internal_user_id",
    )
