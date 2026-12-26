"""Database operations for books. No business rules live here."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.book import Book


class BookRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def find_all(self, status: str | None = None) -> list[Book]:
        statement = select(Book).order_by(Book.created_at.asc(), Book.id.asc())
        if status is not None:
            statement = statement.where(Book.reading_status == status)
        return list(self.session.scalars(statement))

    def get(self, book_id: uuid.UUID) -> Book | None:
        return self.session.get(Book, book_id)

    def add(self, book: Book) -> Book:
        self.session.add(book)
        return self.save(book)

    def save(self, book: Book) -> Book:
        self.session.commit()
        self.session.refresh(book)
        return book

    def delete(self, book: Book) -> None:
        self.session.delete(book)
        self.session.commit()

    def is_cover_referenced(self, url: str) -> bool:
        statement = select(Book.id).where(Book.cover_image_url == url).limit(1)
        return self.session.scalar(statement) is not None
