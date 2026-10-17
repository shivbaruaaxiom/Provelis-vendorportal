from __future__ import annotations

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import DateTime, ForeignKey, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import VendorChangeRequestStatus, VendorChangeRequestType
from app.models.mixins import TimestampMixin


class VendorChangeRequest(TimestampMixin, Base):
    __tablename__ = "vendor_change_requests"

    change_request_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    vendor_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendors.vendor_id", ondelete="CASCADE"),
        nullable=False,
    )
    request_type: Mapped[VendorChangeRequestType] = mapped_column(
        sa.Enum(
            VendorChangeRequestType,
            name="vendor_change_request_type",
            create_type=False,
        ),
        nullable=False,
    )
    status: Mapped[VendorChangeRequestStatus] = mapped_column(
        sa.Enum(
            VendorChangeRequestStatus,
            name="vendor_change_request_status",
            create_type=False,
        ),
        nullable=False,
        server_default=text("'PENDING_REVIEW'"),
    )
    current_value: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    proposed_value: Mapped[dict] = mapped_column(JSONB, nullable=False)
    requested_by_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vendor_users.user_id"),
        nullable=True,
    )
    reviewed_by_internal_user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("internal_users.internal_user_id"),
        nullable=True,
    )
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    vendor: Mapped["Vendor"] = relationship(back_populates="change_requests")
    requested_by_user: Mapped["VendorUser | None"] = relationship(
        foreign_keys=[requested_by_user_id],
    )
    reviewed_by_internal_user: Mapped["InternalUser | None"] = relationship(
        foreign_keys=[reviewed_by_internal_user_id],
    )
