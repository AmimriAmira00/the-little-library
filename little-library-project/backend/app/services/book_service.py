"""Business logic for the catalogue. Routes call this; it calls the repositories."""

import logging
import uuid

from app.core.errors import NotFoundError, NotebookDeletionRequiredError
from app.core.normalize import identity_key
from app.models.book import Book
from app.repositories.book_repository import BookRepository
from app.repositories.notebook_repository import NotebookRepository
from app.schemas.book import BookWrite, ReadingStatus
from app.services.cover_service import CoverService
from app.storage.local import AttachmentStorage

logger = logging.getLogger("little_library")


class BookService:
    def __init__(
        self,
        books: BookRepository,
        covers: CoverService,
        notebook: NotebookRepository | None = None,
        storage: AttachmentStorage | None = None,
    ) -> None:
        self.books = books
        self.covers = covers
        self.notebook = notebook
        self.storage = storage

    def list_books(self, status: ReadingStatus | None = None) -> list[Book]:
        return self.books.find_all(status.value if status else None)

    def search_books(self, query: str, limit: int = 12) -> list[Book]:
        """Rank local books by title/author/category matches for the librarian."""
        needle = identity_key(query)
        if not needle:
            return []
        scored: list[tuple[int, Book]] = []
        for book in self.books.find_all():
            title = identity_key(book.title)
            author = identity_key(book.author)
            score = 0
            if needle in title:
                score += 3
            if title.startswith(needle):
                score += 2
            if needle in author:
                score += 1
            if any(needle in identity_key(category) for category in (book.categories or [])):
                score += 1
            if score:
                scored.append((score, book))
        scored.sort(key=lambda item: (-item[0], item[1].title.casefold()))
        return [book for _, book in scored[: max(1, min(limit, 30))]]

    def get_book(self, book_id: uuid.UUID) -> Book:
        book = self.books.get(book_id)
        if book is None:
            raise NotFoundError()
        return book

    def create_book(self, payload: BookWrite) -> Book:
        values = payload.model_dump(exclude={"reading_status"})
        status = payload.reading_status or ReadingStatus.UNREAD
        return self.books.add(Book(**values, reading_status=status.value))

    def update_book(self, book_id: uuid.UUID, payload: BookWrite) -> Book:
        """Full update. A missing reading status keeps the book on its current shelf."""
        book = self.get_book(book_id)
        previous_cover = book.cover_image_url
        for field, value in payload.model_dump(exclude={"reading_status"}).items():
            setattr(book, field, value)
        if payload.reading_status is not None:
            book.reading_status = payload.reading_status.value
        book = self.books.save(book)
        if previous_cover != book.cover_image_url:
            self.covers.remove_if_unused(previous_cover)
        return book

    def change_status(self, book_id: uuid.UUID, status: ReadingStatus) -> Book:
        book = self.get_book(book_id)
        book.reading_status = status.value
        return self.books.save(book)

    def delete_book(self, book_id: uuid.UUID, confirm_notebook_deletion: bool = False) -> None:
        book = self.get_book(book_id)
        cover_url = book.cover_image_url
        storage_keys: list[str] = []
        if self.notebook is not None:
            entry_count, attachment_count = self.notebook.summary(book_id)
            if entry_count > 0 and not confirm_notebook_deletion:
                raise NotebookDeletionRequiredError(entry_count, attachment_count)
            # Collect storage keys before the DB transaction cascades the rows.
            storage_keys = [item.storage_key for item in self.notebook.list_attachments(book_id)]
        self.books.delete(book)
        self.covers.remove_if_unused(cover_url)
        if self.storage is not None:
            for key in storage_keys:
                try:
                    self.storage.delete(key)
                except Exception:
                    logger.warning("Could not remove notebook attachment file %s", key, exc_info=True)
