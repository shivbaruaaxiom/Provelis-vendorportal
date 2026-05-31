from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class VendorUserInvite(Base):
    __tablename__ = "vendor_user_invites"
    __table_args__ = (
        CheckConstraint(
            "expires_at > created_at",
            name="vendor_user_invites_expiry_check",
        ),
        CheckConstraint(
            "used_at IS NULL OR used_at >= created_at",
            name="vendor_user_invites_used_at_check",
        ),
        CheckConstraint(
            "revoked_at IS NULL OR revoked_at >= created_at",
            name="vendor_user_invites_revoked_at_check",
        ),
        CheckConstraint(
            "last_sent_at >= created_at",
            name="vendor_user_invites_last_sent_at_check",
        ),
        UniqueConstraint("token_hash", name="vendor_user_invites_token_hash_key"),
        Index("idx_vendor_user_invites_user_id", "user_id"),
        Index("idx_vendor_user_invites_vendor_id", "vendor_id"),
        Index("idx_vendor_user_invites_email", "email"),
        Index("idx_vendor_user_invites_expires_at", "expires_at"),
    )

    invite_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_users.user_id"),
        nullable=False,
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id"),
        nullable=False,
    )
    email: Mapped[str] = mapped_column(String, nullable=False)
    token_hash: Mapped[str] = mapped_column(String, nullable=False)
    invited_by_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("internal_users.internal_user_id"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_sent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    user: Mapped["VendorUser"] = relationship(
        back_populates="invites",
        foreign_keys=[user_id],
    )
    vendor: Mapped["Vendor"] = relationship(back_populates="invites")
    invited_by_user: Mapped["InternalUser | None"] = relationship(
        back_populates="sent_invites",
        foreign_keys=[invited_by_user_id],
    )
