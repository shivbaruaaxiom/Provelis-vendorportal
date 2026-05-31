from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin


class AuthRateLimit(TimestampMixin, Base):
    __tablename__ = "auth_rate_limits"
    __table_args__ = (
        CheckConstraint(
            "attempt_count >= 0",
            name="auth_rate_limits_attempt_count_check",
        ),
        CheckConstraint(
            "blocked_until IS NULL OR blocked_until >= window_started_at",
            name="auth_rate_limits_blocked_until_check",
        ),
        UniqueConstraint(
            "action",
            "scope_type",
            "scope_value",
            name="auth_rate_limits_action_scope_key",
        ),
        Index("idx_auth_rate_limits_blocked_until", "blocked_until"),
    )

    rate_limit_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    action: Mapped[str] = mapped_column(String(50), nullable=False)
    scope_type: Mapped[str] = mapped_column(String(20), nullable=False)
    scope_value: Mapped[str] = mapped_column(String(255), nullable=False)
    attempt_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("0"),
    )
    window_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    blocked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
