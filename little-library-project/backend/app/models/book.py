"""The Book model.

Design notes:
- UUID keys so notebooks, tags, stamps and reading history reference books.
- ``reading_status`` is text plus a CHECK constraint (not a PostgreSQL enum) so
  adding a status only needs a constraint change.
- ``publication_date`` is a partial ISO date ("1890", "1890-07", "1890-07-01"),
  which is what bibliographic sources such as Open Library actually return.
- Reading progress fields are all optional: books without conventional pages
  can still carry a reading percentage or none at all.
"""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class Book(Base):
    __tablename__ = "books"
    __table_args__ = (
        CheckConstraint(
            "reading_status IN ('unread', 'reading', 'read', 'abandoned')", name="reading_status_valid"
        ),
        CheckConstraint("char_length(btrim(title)) > 0", name="title_not_blank"),
        CheckConstraint("char_length(btrim(author)) > 0", name="author_not_blank"),
        CheckConstraint("current_page IS NULL OR current_page >= 0", name="current_page_valid"),
        CheckConstraint("total_pages IS NULL OR total_pages > 0", name="total_pages_valid"),
        CheckConstraint(
            "reading_percentage IS NULL OR (reading_percentage >= 0 AND reading_percentage <= 100)",
            name="reading_percentage_valid",
        ),
        Index("ix_books_reading_status", "reading_status"),
        Index("ix_books_title_trgm", "title", postgresql_using="gin", postgresql_ops={"title": "gin_trgm_ops"}),
        Index("ix_books_author_trgm", "author", postgresql_using="gin", postgresql_ops={"author": "gin_trgm_ops"}),
        Index("ix_books_description_trgm", "description", postgresql_using="gin", postgresql_ops={"description": "gin_trgm_ops"}),
        Index(
            "uq_books_source_identity",
            "source_provider",
            "source_id",
            unique=True,
            postgresql_where=text("source_provider IS NOT NULL AND source_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    subtitle: Mapped[str | None] = mapped_column(String(300))
    author: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    cover_image_url: Mapped[str | None] = mapped_column(String(2048))
    isbn: Mapped[str | None] = mapped_column(String(13))
    publisher: Mapped[str | None] = mapped_column(String(200))
    publication_date: Mapped[str | None] = mapped_column(String(10))
    language: Mapped[str | None] = mapped_column(String(64))
    genre: Mapped[str | None] = mapped_column(String(120))
    reading_status: Mapped[str] = mapped_column(String(16), nullable=False, default="unread", server_default="unread")
    # Provenance of an edition imported through the librarian (Version 2).
    source_provider: Mapped[str | None] = mapped_column(String(32))
    source_id: Mapped[str | None] = mapped_column(String(120))
    source_url: Mapped[str | None] = mapped_column(String(2048))
    # Multiple editable categories (preset or custom), seeded from provider categories on import.
    categories: Mapped[list[str] | None] = mapped_column(JSONB)
    # Optional reading progress (Version 4); dates are only recorded when explicitly set.
    current_page: Mapped[int | None] = mapped_column(Integer)
    total_pages: Mapped[int | None] = mapped_column(Integer)
    reading_percentage: Mapped[int | None] = mapped_column(Integer)
    reading_start_date: Mapped[str | None] = mapped_column(String(10))
    last_reading_date: Mapped[str | None] = mapped_column(String(10))
    completion_date: Mapped[str | None] = mapped_column(String(10))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default=text("1"))
