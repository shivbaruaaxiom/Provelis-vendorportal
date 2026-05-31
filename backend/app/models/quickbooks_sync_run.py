from __future__ import annotations

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import QuickbooksSyncStatus, QuickbooksSyncTriggerSource


class QuickbooksSyncRun(Base):
    __tablename__ = "qb_sync_runs"

    sync_run_id: Mapped[UUID] = mapped_column(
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
    trigger_source: Mapped[QuickbooksSyncTriggerSource] = mapped_column(
        sa.Enum(
            QuickbooksSyncTriggerSource,
            name="quickbooks_sync_trigger_source",
            create_type=False,
        ),
        nullable=False,
    )
    status: Mapped[QuickbooksSyncStatus] = mapped_column(
        sa.Enum(QuickbooksSyncStatus, name="quickbooks_sync_status", create_type=False),
        nullable=False,
        server_default=text("'RUNNING'"),
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    finished_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    records_fetched: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("0"),
    )
    records_upserted: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("0"),
    )
    records_deleted: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("0"),
    )
    error: Mapped[str | None] = mapped_column(Text, nullable=True)

    connection: Mapped["QuickbooksConnection"] = relationship()
