"""Business logic for the catalogue. Routes call this; it calls the repositories."""

import uuid

from app.core.errors import NotFoundError
from app.models.book import Book
from app.repositories.book_repository import BookRepository
from app.schemas.book import BookWrite, ReadingStatus
from app.services.cover_service import CoverService


class BookService:
    def __init__(self, books: BookRepository, covers: CoverService) -> None:
        self.books = books
        self.covers = covers

    def list_books(self, status: ReadingStatus | None = None) -> list[Book]:
        return self.books.find_all(status.value if status else None)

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

    def delete_book(self, book_id: uuid.UUID) -> None:
        book = self.get_book(book_id)
        cover_url = book.cover_image_url
        self.books.delete(book)
        self.covers.remove_if_unused(cover_url)
