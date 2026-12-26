"""Create the books and cover_images tables.

Revision ID: 0001
Revises:
Create Date: 2025-01-01 00:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "books",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("title", sa.String(length=300), nullable=False),
        sa.Column("subtitle", sa.String(length=300), nullable=True),
        sa.Column("author", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("cover_image_url", sa.String(length=2048), nullable=True),
        sa.Column("isbn", sa.String(length=13), nullable=True),
        sa.Column("publisher", sa.String(length=200), nullable=True),
        sa.Column("publication_date", sa.String(length=10), nullable=True),
        sa.Column("language", sa.String(length=64), nullable=True),
        sa.Column("genre", sa.String(length=120), nullable=True),
        sa.Column("reading_status", sa.String(length=16), server_default="unread", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_books")),
        sa.CheckConstraint(
            "reading_status IN ('unread', 'reading', 'read')", name=op.f("ck_books_reading_status_valid")
        ),
        sa.CheckConstraint("char_length(btrim(title)) > 0", name=op.f("ck_books_title_not_blank")),
        sa.CheckConstraint("char_length(btrim(author)) > 0", name=op.f("ck_books_author_not_blank")),
    )
    op.create_index("ix_books_reading_status", "books", ["reading_status"], unique=False)

    op.create_table(
        "cover_images",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("content_type", sa.String(length=64), nullable=False),
        sa.Column("byte_size", sa.Integer(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cover_images")),
    )


def downgrade() -> None:
    op.drop_table("cover_images")
    op.drop_index("ix_books_reading_status", table_name="books")
    op.drop_table("books")
