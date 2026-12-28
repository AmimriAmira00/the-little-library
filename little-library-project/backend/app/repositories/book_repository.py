"""Database operations for books. No business rules live here."""

import uuid

from sqlalchemy import Select, Text, and_, asc, desc, exists, or_, select, text
from sqlalchemy.orm import Session

from app.models.book import Book
from app.models.reading import BookTag, Tag
from app.schemas.book import BookQuery


class BookRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def find_all(self, query: BookQuery | None = None) -> list[Book]:
        statement: Select = select(Book)
        if query is not None:
            conditions = []
            if query.status is not None:
                conditions.append(Book.reading_status == query.status.value)
            if query.q:
                like = f"%{query.q}%"
                conditions.append(
                    or_(
                        Book.title.ilike(like),
                        Book.subtitle.ilike(like),
                        Book.author.ilike(like),
                        Book.isbn.ilike(like),
                        Book.genre.ilike(like),
                        Book.categories.cast(Text).ilike(like),
                        exists(
                            select(1)
                            .select_from(BookTag)
                            .join(Tag, Tag.id == BookTag.tag_id)
                            .where(BookTag.book_id == Book.id, Tag.name.ilike(like))
                        ),
                    )
                )
            if query.category:
                conditions.append(
                    text(
                        "EXISTS (SELECT 1 FROM jsonb_array_elements_text("
                        "coalesce(books.categories, '[]'::jsonb)) AS c WHERE lower(c) = lower(:category))"
                    ).bindparams(category=query.category)
                )
            if query.tag:
                conditions.append(
                    exists(
                        select(1)
                        .select_from(BookTag)
                        .join(Tag, Tag.id == BookTag.tag_id)
                        .where(BookTag.book_id == Book.id, Tag.name.ilike(query.tag))
                    )
                )
            if conditions:
                statement = statement.where(and_(*conditions))
            column = {
                "title": Book.title,
                "author": Book.author,
                "publication_date": Book.publication_date,
                "reading_status": Book.reading_status,
                "updated_at": Book.updated_at,
            }.get(query.sort, Book.created_at)
            order = asc if query.direction == "asc" else desc
            statement = statement.order_by(order(column), asc(Book.id))
        else:
            statement = statement.order_by(asc(Book.created_at), asc(Book.id))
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
