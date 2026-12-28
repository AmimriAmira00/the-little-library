"""Add reading statuses, progress, categories/tags vocabulary, stamps and history.

Revision ID: 0004
Revises: 0003
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004"
down_revision: Union[str, None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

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


def upgrade() -> None:
    op.drop_constraint(op.f("ck_books_reading_status_valid"), "books", type_="check")
    op.create_check_constraint(
        op.f("ck_books_reading_status_valid"),
        "books",
        "reading_status IN ('unread', 'reading', 'read', 'abandoned')",
    )

    for name, column_type in (
        ("current_page", sa.Integer()),
        ("total_pages", sa.Integer()),
        ("reading_percentage", sa.Integer()),
        ("reading_start_date", sa.String(length=10)),
        ("last_reading_date", sa.String(length=10)),
        ("completion_date", sa.String(length=10)),
    ):
        op.add_column("books", sa.Column(name, column_type, nullable=True))

    op.create_check_constraint(op.f("ck_books_current_page_valid"), "books", "current_page IS NULL OR current_page >= 0")
    op.create_check_constraint(op.f("ck_books_total_pages_valid"), "books", "total_pages IS NULL OR total_pages > 0")
    op.create_check_constraint(
        op.f("ck_books_reading_percentage_valid"),
        "books",
        "reading_percentage IS NULL OR (reading_percentage >= 0 AND reading_percentage <= 100)",
    )

    op.create_table(
        "categories",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False, server_default=sa.text("gen_random_uuid()")),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("slug", sa.String(length=80), nullable=False, unique=True),
        sa.Column("is_preset", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("char_length(btrim(name)) > 0", name=op.f("ck_categories_name_not_blank")),
    )
    op.create_table(
        "tags",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False, server_default=sa.text("gen_random_uuid()")),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("slug", sa.String(length=60), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("char_length(btrim(name)) > 0", name=op.f("ck_tags_name_not_blank")),
    )
    op.create_table(
        "book_tags",
        sa.Column("book_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("books.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("tag_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True),
    )
    op.create_index("ix_book_tags_tag_id", "book_tags", ["tag_id"])
    op.create_table(
        "book_stamps",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False, server_default=sa.text("gen_random_uuid()")),
        sa.Column("book_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("books.id", ondelete="CASCADE"), nullable=False),
        sa.Column("stamp_type", sa.String(length=24), nullable=False),
        sa.Column("label", sa.String(length=80), nullable=False),
        sa.Column("stamp_date", sa.String(length=10), nullable=True),
        sa.Column("style", sa.String(length=16), nullable=False, server_default="wax"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("book_id", "stamp_type", name=op.f("uq_book_stamps_book_type")),
        sa.CheckConstraint(
            "stamp_type IN ('added', 'finished', 'favourite', 'important', 'abandoned', 'custom')",
            name=op.f("ck_book_stamps_type"),
        ),
        sa.CheckConstraint("style IN ('wax', 'ink', 'ribbon')", name=op.f("ck_book_stamps_style")),
    )
    op.create_index("ix_book_stamps_book_id", "book_stamps", ["book_id"])
    op.create_table(
        "reading_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False, server_default=sa.text("gen_random_uuid()")),
        sa.Column("book_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("books.id", ondelete="CASCADE"), nullable=False),
        sa.Column("event_type", sa.String(length=32), nullable=False),
        sa.Column("from_status", sa.String(length=16), nullable=True),
        sa.Column("to_status", sa.String(length=16), nullable=True),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column("event_date", sa.String(length=10), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(
            "event_type IN ('added', 'status_changed', 'reading_started', 'progress_updated', "
            "'completed', 'abandoned', 'stamp_added')",
            name=op.f("ck_reading_events_type"),
        ),
    )
    op.create_index("ix_reading_events_book_id", "reading_events", ["book_id"])
    op.create_index("ix_reading_events_event_date", "reading_events", ["event_date"])

    # Seed the preset category vocabulary, plus any custom categories already on books.
    for name in PRESET_CATEGORIES:
        slug = name.strip().lower()
        op.execute(
            sa.text(
                "INSERT INTO categories (name, slug, is_preset) "
                "SELECT :name, :slug, true WHERE NOT EXISTS "
                "(SELECT 1 FROM categories WHERE slug = :slug)"
            ).bindparams(name=name, slug=slug)
        )
    op.execute(
        sa.text(
            "INSERT INTO categories (name, slug, is_preset) "
            "SELECT DISTINCT btrim(value), lower(btrim(value)), false "
            "FROM books, jsonb_array_elements_text(categories) AS value "
            "WHERE jsonb_typeof(categories) = 'array' AND btrim(value) <> '' "
            "AND NOT EXISTS (SELECT 1 FROM categories c WHERE c.slug = lower(btrim(value)))"
        )
    )
    # Existing books really were added at created_at; record that real event and stamp.
    op.execute(
        sa.text(
            "INSERT INTO reading_events (book_id, event_type, to_status, detail, event_date) "
            "SELECT id, 'added', reading_status, 'Added to the collection', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') "
            "FROM books"
        )
    )
    op.execute(
        sa.text(
            "INSERT INTO book_stamps (book_id, stamp_type, label, stamp_date, style) "
            "SELECT id, 'added', 'Added to the collection', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'ink' "
            "FROM books"
        )
    )


def downgrade() -> None:
    op.drop_table("reading_events")
    op.drop_table("book_stamps")
    op.drop_table("book_tags")
    op.drop_table("tags")
    op.drop_table("categories")
    for name in (
        "ck_books_reading_percentage_valid",
        "ck_books_total_pages_valid",
        "ck_books_current_page_valid",
    ):
        op.drop_constraint(op.f(name), "books", type_="check")
    for name in (
        "completion_date",
        "last_reading_date",
        "reading_start_date",
        "reading_percentage",
        "total_pages",
        "current_page",
    ):
        op.drop_column("books", name)
    op.drop_constraint(op.f("ck_books_reading_status_valid"), "books", type_="check")
    op.create_check_constraint(
        op.f("ck_books_reading_status_valid"), "books", "reading_status IN ('unread', 'reading', 'read')"
    )
