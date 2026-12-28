"""Version 4 reading management tables: vocabulary, tags, stamps and history.

All tables reference ``books.id`` with ON DELETE CASCADE so deleting a book
cleans up its tags, stamps and recorded events without touching its notebook
(which has its own cascade).
"""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, String, Text, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base

PRESET_CATEGORIES = (
    "Fiction",
    "Fantasy",
    "Mystery",
    "History",
    "Science",
    "Programming",
    "Artificial Intelligence",
    "Mathematics",
    "Philosophy",
    "Other",
)


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (
        CheckConstraint("char_length(btrim(name)) > 0", name="name_not_blank"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    is_preset: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class Tag(Base):
    __tablename__ = "tags"
    __table_args__ = (
        CheckConstraint("char_length(btrim(name)) > 0", name="name_not_blank"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    slug: Mapped[str] = mapped_column(String(60), nullable=False, unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class BookTag(Base):
    __tablename__ = "book_tags"
    __table_args__ = (Index("ix_book_tags_tag_id", "tag_id"),)

    book_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("books.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True
    )


class BookStamp(Base):
    __tablename__ = "book_stamps"
    __table_args__ = (
        UniqueConstraint("book_id", "stamp_type", name="uq_book_stamps_book_type"),
        CheckConstraint(
            "stamp_type IN ('added', 'finished', 'favourite', 'important', 'abandoned', 'custom')",
            name="type",
        ),
        CheckConstraint("style IN ('wax', 'ink', 'ribbon')", name="style"),
        Index("ix_book_stamps_book_id", "book_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    book_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("books.id", ondelete="CASCADE"), nullable=False
    )
    stamp_type: Mapped[str] = mapped_column(String(24), nullable=False)
    label: Mapped[str] = mapped_column(String(80), nullable=False)
    stamp_date: Mapped[str | None] = mapped_column(String(10))
    style: Mapped[str] = mapped_column(String(16), nullable=False, default="wax", server_default="wax")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class ReadingEvent(Base):
    __tablename__ = "reading_events"
    __table_args__ = (
        CheckConstraint(
            "event_type IN ('added', 'status_changed', 'reading_started', 'progress_updated', "
            "'completed', 'abandoned', 'stamp_added')",
            name="type",
        ),
        Index("ix_reading_events_book_id", "book_id"),
        Index("ix_reading_events_event_date", "event_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    book_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("books.id", ondelete="CASCADE"), nullable=False
    )
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str | None] = mapped_column(String(16))
    detail: Mapped[str | None] = mapped_column(Text)
    event_date: Mapped[str] = mapped_column(String(10), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
