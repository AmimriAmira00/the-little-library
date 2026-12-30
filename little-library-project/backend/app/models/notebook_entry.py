"""Personal notebook entries belonging to one book."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base

ENTRY_TYPES = ("note", "quote", "idea", "code", "image", "attachment")


class NotebookEntry(Base):
    __tablename__ = "notebook_entries"
    __table_args__ = (
        CheckConstraint("entry_type IN ('note', 'quote', 'idea', 'code', 'image', 'attachment')", name="ck_notebook_entry_type"),
        CheckConstraint("char_length(btrim(title)) > 0", name="ck_notebook_entry_title_not_blank"),
        Index("ix_notebook_entries_book_id", "book_id"),
        Index("ix_notebook_entries_book_type", "book_id", "entry_type"),
        Index(
            "ix_notebook_entries_title_trgm",
            "title",
            postgresql_using="gin",
            postgresql_ops={"title": "gin_trgm_ops"},
        ),
        Index(
            "ix_notebook_entries_content_trgm",
            "content",
            postgresql_using="gin",
            postgresql_ops={"content": "gin_trgm_ops"},
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    book_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("books.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    content: Mapped[str | None] = mapped_column(Text)
    entry_type: Mapped[str] = mapped_column(String(24), nullable=False, default="note")
    language: Mapped[str | None] = mapped_column(String(64))
    category: Mapped[str | None] = mapped_column(String(80))
    tags: Mapped[list[str] | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default=text("1"))
