from __future__ import annotations

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import BIGINT, BOOLEAN, DateTime, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import AttachmentType


class VendorInvoiceFile(Base):
    __tablename__ = "vendor_invoice_files"

    invoice_file_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    invoice_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        sa.ForeignKey("vendor_invoices.invoice_id", ondelete="CASCADE"),
        nullable=False,
    )
    uploaded_by_user_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        sa.ForeignKey("vendor_users.user_id"),
        nullable=False,
    )
    attachment_type: Mapped[AttachmentType] = mapped_column(
        sa.Enum(AttachmentType, name="attachment_type", create_type=False),
        nullable=False,
        server_default=text("'INVOICE_PDF'"),
    )
    file_name: Mapped[str] = mapped_column(String, nullable=False)
    content_type: Mapped[str | None] = mapped_column(String, nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(BIGINT, nullable=True)
    checksum_sha256: Mapped[str | None] = mapped_column(String, nullable=True)
    storage_provider: Mapped[str] = mapped_column(
        String,
        nullable=False,
        server_default=text("'AZURE_BLOB'"),
    )
    bucket_name: Mapped[str] = mapped_column(
        String,
        nullable=False,
        server_default=text("'vendor-invoice'"),
    )
    storage_path: Mapped[str] = mapped_column(String, nullable=False)
    storage_url: Mapped[str] = mapped_column(Text, nullable=False)
    version_no: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("1"),
    )
    is_primary: Mapped[bool] = mapped_column(
        BOOLEAN,
        nullable=False,
        server_default=text("true"),
    )
    is_active: Mapped[bool] = mapped_column(
        BOOLEAN,
        nullable=False,
        server_default=text("true"),
    )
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
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
        onupdate=text("now()"),
    )

    invoice: Mapped["VendorInvoice"] = relationship(back_populates="files")
    uploaded_by_user: Mapped["VendorUser"] = relationship(
        back_populates="uploaded_invoice_files",
        foreign_keys=[uploaded_by_user_id],
    )
