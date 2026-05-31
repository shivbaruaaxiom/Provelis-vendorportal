from __future__ import annotations

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import DateTime, ForeignKey, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import QuickbooksSyncStatus


class QuickbooksSyncState(Base):
    __tablename__ = "qb_sync_state"
    __table_args__ = (
        UniqueConstraint("realm_id", "entity_name", name="uq_qb_sync_state_realm_entity"),
    )

    sync_state_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    realm_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("quickbooks_connections.realm_id"),
        nullable=False,
    )
    entity_name: Mapped[str] = mapped_column(String, nullable=False)
    qb_environment: Mapped[str | None] = mapped_column(String, nullable=True)
    last_successful_sync_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_cdc_synced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_status: Mapped[QuickbooksSyncStatus] = mapped_column(
        sa.Enum(QuickbooksSyncStatus, name="quickbooks_sync_status", create_type=False),
        nullable=False,
        server_default=text("'IDLE'"),
    )
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_run_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )

    connection: Mapped["QuickbooksConnection"] = relationship()
