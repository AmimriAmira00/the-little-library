"""Add trigram indexes for Version 7 unified search.

Revision ID: 0007
Revises: 0005
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0007"
down_revision: Union[str, None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

INDEXES = (
    ("ix_books_title_trgm", "books", "title"),
    ("ix_books_author_trgm", "books", "author"),
    ("ix_books_description_trgm", "books", "description"),
    ("ix_notebook_entries_title_trgm", "notebook_entries", "title"),
    ("ix_notebook_entries_content_trgm", "notebook_entries", "content"),
    ("ix_notebook_attachments_filename_trgm", "notebook_attachments", "filename"),
)


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    for name, table, column in INDEXES:
        op.execute(f"CREATE INDEX IF NOT EXISTS {name} ON {table} USING gin ({column} gin_trgm_ops)")


def downgrade() -> None:
    for name, _, _ in reversed(INDEXES):
        op.execute(f"DROP INDEX IF EXISTS {name}")
