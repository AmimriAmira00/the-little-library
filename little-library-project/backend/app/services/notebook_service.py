"""Business rules for a book's personal notebook."""

import logging
import uuid

from app.core.errors import AppError, NotFoundError
from app.core.notebook_validation import NotebookEntryWrite, safe_filename, sniff_attachment_type
from app.core.config import get_settings
from app.models.notebook_attachment import NotebookAttachment
from app.models.notebook_entry import NotebookEntry
from app.repositories.book_repository import BookRepository
from app.repositories.notebook_repository import NotebookRepository
from app.schemas.notebook import NotebookAttachmentRead, NotebookEntryRead, NotebookList, NotebookSummary
from app.storage.local import AttachmentStorage

logger = logging.getLogger("little_library")


class NotebookService:
    def __init__(
        self,
        books: BookRepository,
        entries: NotebookRepository,
        storage: AttachmentStorage,
    ) -> None:
        self.books = books
        self.entries = entries
        self.storage = storage

    def _require_book(self, book_id: uuid.UUID) -> None:
        if self.books.get(book_id) is None:
            raise NotFoundError()

    def _read_entry(self, entry: NotebookEntry, attachments: list[NotebookAttachment]) -> NotebookEntryRead:
        return NotebookEntryRead(
            id=entry.id,
            book_id=entry.book_id,
            title=entry.title,
            content=entry.content,
            entry_type=entry.entry_type,
            language=entry.language,
            category=entry.category,
            tags=entry.tags or [],
            attachments=[NotebookAttachmentRead.from_model(item) for item in attachments],
            created_at=entry.created_at,
            updated_at=entry.updated_at,
            revision=entry.revision,
        )

    def list_entries(
        self,
        book_id: uuid.UUID,
        entry_type: str | None = None,
        category: str | None = None,
        tag: str | None = None,
        q: str | None = None,
    ) -> NotebookList:
        self._require_book(book_id)
        all_entries = self.entries.list_entries(book_id)
        by_entry: dict[uuid.UUID, list[NotebookAttachment]] = {}
        for attachment in self.entries.list_attachments(book_id):
            by_entry.setdefault(attachment.entry_id, []).append(attachment)

        needle = (q or "").strip().casefold()
        items: list[NotebookEntryRead] = []
        for entry in all_entries:
            if entry_type and entry.entry_type != entry_type:
                continue
            if category and (entry.category or "").casefold() != category.casefold():
                continue
            if tag and tag.casefold() not in {value.casefold() for value in (entry.tags or [])}:
                continue
            if needle:
                haystack = " ".join(
                    [
                        entry.title,
                        entry.content or "",
                        entry.entry_type,
                        entry.category or "",
                        " ".join(entry.tags or []),
                        " ".join(item.filename for item in by_entry.get(entry.id, [])),
                    ]
                ).casefold()
                if needle not in haystack:
                    continue
            items.append(self._read_entry(entry, by_entry.get(entry.id, [])))
        return NotebookList(items=items, total=len(items))

    def get_entry(self, book_id: uuid.UUID, entry_id: uuid.UUID) -> NotebookEntryRead:
        self._require_book(book_id)
        entry = self.entries.get_entry(book_id, entry_id)
        if entry is None:
            raise NotFoundError("That notebook entry does not exist.")
        return self._read_entry(entry, self.entries.list_attachments(book_id, entry_id))

    def create_entry(self, book_id: uuid.UUID, payload: NotebookEntryWrite) -> NotebookEntryRead:
        self._require_book(book_id)
        # A client creating an entry offline supplies its UUID so retries are idempotent.
        if payload.id is not None:
            existing = self.entries.get_entry(book_id, payload.id)
            if existing is not None:
                return self._read_entry(existing, self.entries.list_attachments(book_id, existing.id))
        entry = self.entries.add_entry(
            NotebookEntry(
                id=payload.id or uuid.uuid4(),
                book_id=book_id,
                title=payload.title,
                content=payload.content,
                entry_type=payload.entry_type,
                language=payload.language,
                category=payload.category,
                tags=payload.tags,
            )
        )
        self.entries.save_entry(entry)
        result = self._read_entry(entry, [])
        self.books.session.commit()
        return result

    def update_entry(self, book_id: uuid.UUID, entry_id: uuid.UUID, payload: NotebookEntryWrite) -> NotebookEntryRead:
        self._require_book(book_id)
        entry = self.entries.get_entry(book_id, entry_id)
        if entry is None:
            raise NotFoundError("That notebook entry does not exist.")
        entry.title = payload.title
        entry.content = payload.content
        entry.entry_type = payload.entry_type
        entry.language = payload.language
        entry.category = payload.category
        entry.tags = payload.tags
        entry.revision = (entry.revision or 1) + 1
        self.entries.save_entry(entry)
        result = self._read_entry(entry, self.entries.list_attachments(book_id, entry_id))
        self.books.session.commit()
        return result

    def delete_entry(self, book_id: uuid.UUID, entry_id: uuid.UUID) -> None:
        self._require_book(book_id)
        entry = self.entries.get_entry(book_id, entry_id)
        if entry is None:
            raise NotFoundError("That notebook entry does not exist.")
        keys = [item.storage_key for item in self.entries.list_attachments(book_id, entry_id)]
        self.entries.delete_entry(entry)
        self.books.session.commit()
        self._remove_files(keys)

    def add_attachment(
        self, book_id: uuid.UUID, entry_id: uuid.UUID, filename: str, data: bytes
    ) -> NotebookAttachmentRead:
        self._require_book(book_id)
        entry = self.entries.get_entry(book_id, entry_id)
        if entry is None:
            raise NotFoundError("That notebook entry does not exist.")
        if not data:
            raise AppError("Choose a file to upload.", 422)
        if len(data) > get_settings().max_attachment_bytes:
            raise AppError("Attachments must be 10 MB or smaller.", 413)
        content_type = sniff_attachment_type(data, filename)
        if content_type is None:
            raise AppError("Attachments must be PNG, JPEG, WebP or TXT files.", 415)
        key = self.storage.save(data, content_type)
        try:
            attachment = self.entries.add_attachment(
                NotebookAttachment(
                    entry_id=entry_id,
                    book_id=book_id,
                    filename=safe_filename(filename),
                    content_type=content_type,
                    byte_size=len(data),
                    storage_key=key,
                )
            )
            self.books.session.commit()
        except Exception:
            self.books.session.rollback()
            self._remove_files([key])
            raise
        return NotebookAttachmentRead.from_model(attachment)

    def get_attachment(self, attachment_id: uuid.UUID) -> NotebookAttachment:
        attachment = self.entries.get_attachment_by_id(attachment_id)
        if attachment is None:
            raise NotFoundError("That attachment does not exist.")
        return attachment

    def read_attachment(self, attachment: NotebookAttachment) -> bytes:
        try:
            return self.storage.read(attachment.storage_key)
        except FileNotFoundError:
            raise NotFoundError("That attachment's file is no longer available.") from None

    def delete_attachment(self, book_id: uuid.UUID, entry_id: uuid.UUID, attachment_id: uuid.UUID) -> None:
        self._require_book(book_id)
        attachment = self.entries.get_attachment(book_id, entry_id, attachment_id)
        if attachment is None:
            raise NotFoundError("That attachment does not exist.")
        key = attachment.storage_key
        self.entries.delete_attachment(attachment)
        self.books.session.commit()
        self._remove_files([key])

    def summary(self, book_id: uuid.UUID) -> NotebookSummary:
        self._require_book(book_id)
        count_entries, count_attachments = self.entries.summary(book_id)
        return NotebookSummary(entries=count_entries, attachments=count_attachments)

    def _remove_files(self, keys: list[str]) -> None:
        for key in keys:
            try:
                self.storage.delete(key)
            except Exception:
                logger.warning("Could not remove notebook attachment file %s", key, exc_info=True)
