from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin


class PasswordResetRequest(TimestampMixin, Base):
    __tablename__ = "password_reset_requests"
    __table_args__ = (
        CheckConstraint(
            "user_type IN ('internal', 'vendor')",
            name="password_reset_requests_user_type_check",
        ),
        CheckConstraint(
            "(internal_user_id IS NOT NULL AND vendor_user_id IS NULL) "
            "OR (internal_user_id IS NULL AND vendor_user_id IS NOT NULL)",
            name="password_reset_requests_target_check",
        ),
        CheckConstraint(
            "verification_attempt_count >= 0",
            name="password_reset_requests_attempt_count_check",
        ),
        CheckConstraint(
            "(reset_token_hash IS NULL AND reset_token_expires_at IS NULL) "
            "OR (reset_token_hash IS NOT NULL AND reset_token_expires_at IS NOT NULL)",
            name="password_reset_requests_reset_token_pair_check",
        ),
        Index("idx_password_reset_requests_email", "email"),
        Index("idx_password_reset_requests_reset_token_hash", "reset_token_hash"),
    )

    request_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    user_type: Mapped[str] = mapped_column(String(20), nullable=False)
    internal_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("internal_users.internal_user_id"),
        nullable=True,
    )
    vendor_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_users.user_id"),
        nullable=True,
    )
    email: Mapped[str] = mapped_column(String, nullable=False)
    otp_code_hash: Mapped[str] = mapped_column(String, nullable=False)
    otp_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    otp_sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    otp_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    reset_token_hash: Mapped[str | None] = mapped_column(String, nullable=True)
    reset_token_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    verification_attempt_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("0"),
    )
    invalidated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
