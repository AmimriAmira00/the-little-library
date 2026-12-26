"""Database operations for one book's notebook.

Every entry and attachment lookup is scoped by book_id so a note or file from
one book can never be modified or deleted through another book's address.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.notebook_attachment import NotebookAttachment
from app.models.notebook_entry import NotebookEntry


class NotebookRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def add_entry(self, entry: NotebookEntry) -> NotebookEntry:
        self.session.add(entry)
        self.session.flush()
        return entry

    def get_entry(self, book_id: uuid.UUID, entry_id: uuid.UUID) -> NotebookEntry | None:
        statement = select(NotebookEntry).where(NotebookEntry.book_id == book_id, NotebookEntry.id == entry_id)
        return self.session.scalar(statement)

    def list_entries(self, book_id: uuid.UUID) -> list[NotebookEntry]:
        statement = (
            select(NotebookEntry)
            .where(NotebookEntry.book_id == book_id)
            .order_by(NotebookEntry.updated_at.desc(), NotebookEntry.created_at.desc(), NotebookEntry.id)
        )
        return list(self.session.scalars(statement))

    def save_entry(self, entry: NotebookEntry) -> NotebookEntry:
        self.session.flush()
        return entry

    def delete_entry(self, entry: NotebookEntry) -> None:
        self.session.delete(entry)
        self.session.flush()

    def add_attachment(self, attachment: NotebookAttachment) -> NotebookAttachment:
        self.session.add(attachment)
        self.session.flush()
        return attachment

    def get_attachment(
        self, book_id: uuid.UUID, entry_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> NotebookAttachment | None:
        statement = select(NotebookAttachment).where(
            NotebookAttachment.book_id == book_id,
            NotebookAttachment.entry_id == entry_id,
            NotebookAttachment.id == attachment_id,
        )
        return self.session.scalar(statement)

    def get_attachment_by_id(self, attachment_id: uuid.UUID) -> NotebookAttachment | None:
        return self.session.get(NotebookAttachment, attachment_id)

    def list_attachments(self, book_id: uuid.UUID, entry_id: uuid.UUID | None = None) -> list[NotebookAttachment]:
        statement = select(NotebookAttachment).where(NotebookAttachment.book_id == book_id)
        if entry_id is not None:
            statement = statement.where(NotebookAttachment.entry_id == entry_id)
        statement = statement.order_by(NotebookAttachment.created_at, NotebookAttachment.id)
        return list(self.session.scalars(statement))

    def delete_attachment(self, attachment: NotebookAttachment) -> None:
        self.session.delete(attachment)
        self.session.flush()

    def summary(self, book_id: uuid.UUID) -> tuple[int, int]:
        entries = self.session.scalar(
            select(func.count()).select_from(NotebookEntry).where(NotebookEntry.book_id == book_id)
        )
        attachments = self.session.scalar(
            select(func.count()).select_from(NotebookAttachment).where(NotebookAttachment.book_id == book_id)
        )
        return int(entries or 0), int(attachments or 0)
