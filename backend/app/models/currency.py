from __future__ import annotations

from sqlalchemy import BOOLEAN, CHAR, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Currency(Base):
    __tablename__ = "currencies"

    currency_code: Mapped[str] = mapped_column(CHAR(3), primary_key=True)
    currency_name: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    currency_symbol: Mapped[str | None] = mapped_column(String(8), nullable=True)
    locale_hint: Mapped[str | None] = mapped_column(String(16), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(
        BOOLEAN,
        nullable=False,
        server_default=text("true"),
    )
