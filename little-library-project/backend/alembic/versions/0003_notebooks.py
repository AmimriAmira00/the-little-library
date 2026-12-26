"""Add personal book notebooks, entries and original attachments.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-26 00:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "notebook_entries",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False, server_default=sa.text("gen_random_uuid()")),
        sa.Column("book_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("books.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("content", sa.Text(), nullable=True),
        sa.Column("entry_type", sa.String(length=24), nullable=False, server_default="note"),
        sa.Column("language", sa.String(length=64), nullable=True),
        sa.Column("category", sa.String(length=80), nullable=True),
        sa.Column("tags", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(
            "entry_type IN ('note', 'quote', 'idea', 'code', 'image', 'attachment')", name="ck_notebook_entry_type"
        ),
        sa.CheckConstraint("char_length(btrim(title)) > 0", name="ck_notebook_entry_title_not_blank"),
    )
    op.create_index("ix_notebook_entries_book_id", "notebook_entries", ["book_id"])
    op.create_index("ix_notebook_entries_book_type", "notebook_entries", ["book_id", "entry_type"])

    op.create_table(
        "notebook_attachments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False, server_default=sa.text("gen_random_uuid()")),
        sa.Column("entry_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("notebook_entries.id", ondelete="CASCADE"), nullable=False),
        sa.Column("book_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("books.id", ondelete="CASCADE"), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("content_type", sa.String(length=100), nullable=False),
        sa.Column("byte_size", sa.Integer(), nullable=False),
        sa.Column("storage_key", sa.String(length=512), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_notebook_attachments_entry_id", "notebook_attachments", ["entry_id"])
    op.create_index("ix_notebook_attachments_book_id", "notebook_attachments", ["book_id"])


def downgrade() -> None:
    op.drop_index("ix_notebook_attachments_book_id", table_name="notebook_attachments")
    op.drop_index("ix_notebook_attachments_entry_id", table_name="notebook_attachments")
    op.drop_table("notebook_attachments")
    op.drop_index("ix_notebook_entries_book_type", table_name="notebook_entries")
    op.drop_index("ix_notebook_entries_book_id", table_name="notebook_entries")
    op.drop_table("notebook_entries")
