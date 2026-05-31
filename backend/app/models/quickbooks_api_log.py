from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import Boolean, DateTime, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class QuickbooksApiLog(Base):
    __tablename__ = "qb_api_logs"
    __table_args__ = (
        Index("ix_qb_api_logs_intuit_tid", "intuit_tid"),
        Index("ix_qb_api_logs_realm_created_at", "realm_id", "created_at"),
        Index("ix_qb_api_logs_status_created_at", "status_code", "created_at"),
    )

    log_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    realm_id: Mapped[str | None] = mapped_column(String, nullable=True)
    environment: Mapped[str | None] = mapped_column(String(32), nullable=True)
    api_area: Mapped[str] = mapped_column(String(32), nullable=False)
    operation: Mapped[str | None] = mapped_column(String(120), nullable=True)
    method: Mapped[str] = mapped_column(String(12), nullable=False)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    path: Mapped[str | None] = mapped_column(Text, nullable=True)
    query_string: Mapped[str | None] = mapped_column(Text, nullable=True)
    qbo_entity: Mapped[str | None] = mapped_column(String(80), nullable=True)
    status_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    intuit_tid: Mapped[str | None] = mapped_column(String(255), nullable=True)
    success: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    error_type: Mapped[str] = mapped_column(String(120), nullable=False)
    error_message: Mapped[str] = mapped_column(Text, nullable=False)
    error_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    request_body_json: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    response_body_json: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    response_body_text: Mapped[str | None] = mapped_column(Text, nullable=True)
