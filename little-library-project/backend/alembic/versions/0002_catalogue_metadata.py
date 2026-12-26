"""Add catalogue provenance fields to books.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-26 00:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("books", sa.Column("source_provider", sa.String(length=32), nullable=True))
    op.add_column("books", sa.Column("source_id", sa.String(length=120), nullable=True))
    op.add_column("books", sa.Column("source_url", sa.String(length=2048), nullable=True))
    op.add_column("books", sa.Column("categories", postgresql.JSONB(), nullable=True))
    op.create_index(
        "uq_books_source_identity",
        "books",
        ["source_provider", "source_id"],
        unique=True,
        postgresql_where=sa.text("source_provider IS NOT NULL AND source_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_books_source_identity", table_name="books")
    op.drop_column("books", "categories")
    op.drop_column("books", "source_url")
    op.drop_column("books", "source_id")
    op.drop_column("books", "source_provider")
