from __future__ import annotations

from datetime import datetime
from enum import Enum
from uuid import UUID

from sqlalchemy import BigInteger, DateTime, Enum as SAEnum, ForeignKey, String, Text, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class AttachmentUploaderType(str, Enum):
    VENDOR = "VENDOR"
    AXIOM = "AXIOM"


class TicketAttachment(Base):
    __tablename__ = "ticket_attachments"

    attachment_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    ticket_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("tickets.ticket_id", ondelete="CASCADE"),
        nullable=False,
    )
    message_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    uploaded_by_type: Mapped[AttachmentUploaderType] = mapped_column(
        SAEnum(
            AttachmentUploaderType,
            name="user_type_enum",
            create_type=False,
            native_enum=True,
        ),
        nullable=False,
    )
    uploaded_by_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        nullable=True,
    )
    file_name: Mapped[str] = mapped_column(String, nullable=False)
    content_type: Mapped[str | None] = mapped_column(String, nullable=True)
    storage_url: Mapped[str] = mapped_column(Text, nullable=False)
    uploaded_by_user_type: Mapped[str | None] = mapped_column(String, nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    storage_provider: Mapped[str | None] = mapped_column(
        String,
        nullable=True,
        server_default=text("'AZURE_BLOB'"),
    )
    bucket_name: Mapped[str | None] = mapped_column(String, nullable=True)
    storage_path: Mapped[str | None] = mapped_column(String, nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )

    ticket: Mapped["Ticket"] = relationship(back_populates="attachments")

    @property
    def file_size(self) -> int:
        return int(self.file_size_bytes or 0)
