"""Version 6 synchronization ledger and per-user preferences."""

from datetime import datetime

from sqlalchemy import DateTime, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class SyncMutation(Base):
    """Records a completed client mutation so retries are idempotent."""

    __tablename__ = "sync_mutations"

    client_mutation_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    status: Mapped[int] = mapped_column(nullable=False)
    body: Mapped[object] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class UserPreference(Base):
    """Personal settings synchronized across devices."""

    __tablename__ = "user_preferences"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[object] = mapped_column(JSONB, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
