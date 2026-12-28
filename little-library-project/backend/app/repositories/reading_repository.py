"""Database operations for Version 4 vocabulary, tags, stamps and reading events."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import and_, asc, delete, desc, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.book import Book
from app.models.reading import BookStamp, BookTag, Category, ReadingEvent, Tag

PRESET_CATEGORIES = (
    "Fiction",
    "Fantasy",
    "Mystery",
    "History",
    "Science",
    "Programming",
    "Artificial Intelligence",
    "Mathematics",
    "Philosophy",
    "Other",
)


class CategoryRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def ensure_presets(self) -> None:
        for name in PRESET_CATEGORIES:
            statement = (
                insert(Category)
                .values(name=name, slug=name.casefold(), is_preset=True)
                .on_conflict_do_nothing(index_elements=["slug"])
            )
            self.session.execute(statement)
        self.session.commit()

    def list(self) -> list[Category]:
        return list(
            self.session.scalars(select(Category).order_by(desc(Category.is_preset), asc(Category.name)))
        )

    def find_by_slug(self, slug: str) -> Category | None:
        return self.session.scalar(select(Category).where(Category.slug == slug).limit(1))

    def get(self, category_id: uuid.UUID) -> Category | None:
        return self.session.get(Category, category_id)

    def create(self, name: str, is_preset: bool = False) -> Category:
        slug = name.strip().casefold()
        statement = (
            insert(Category)
            .values(name=name.strip(), slug=slug, is_preset=is_preset)
            .on_conflict_do_nothing(index_elements=["slug"])
        )
        self.session.execute(statement)
        self.session.commit()
        return self.find_by_slug(slug)  # type: ignore[return-value]

    def ensure_names(self, names: list[str] | None) -> None:
        for name in names or []:
            if name.strip():
                self.create(name.strip())

    def rename(self, category_id: uuid.UUID, name: str) -> Category | None:
        row = self.get(category_id)
        if row is None:
            return None
        row.name = name.strip()
        row.slug = row.name.casefold()
        self.session.commit()
        self.session.refresh(row)
        return row

    def remove(self, category_id: uuid.UUID) -> Category | None:
        row = self.session.get(Category, category_id)
        if row is None or row.is_preset:
            return None
        self.session.delete(row)
        self.session.commit()
        return row


class TagRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def list(self) -> list[Tag]:
        return list(self.session.scalars(select(Tag).order_by(asc(Tag.name))))

    def get(self, tag_id: uuid.UUID) -> Tag | None:
        return self.session.get(Tag, tag_id)

    def create(self, name: str) -> Tag:
        slug = name.strip().casefold()
        statement = (
            insert(Tag)
            .values(name=name.strip(), slug=slug)
            .on_conflict_do_update(index_elements=["slug"], set_={"name": name.strip()})
        )
        self.session.execute(statement)
        self.session.commit()
        return self.find_by_slug(slug)  # type: ignore[return-value]

    def find_by_slug(self, slug: str) -> Tag | None:
        return self.session.scalar(select(Tag).where(Tag.slug == slug).limit(1))

    def rename(self, tag_id: uuid.UUID, name: str) -> Tag | None:
        row = self.get(tag_id)
        if row is None:
            return None
        row.name = name.strip()
        row.slug = row.name.casefold()
        self.session.commit()
        self.session.refresh(row)
        return row

    def remove(self, tag_id: uuid.UUID) -> Tag | None:
        row = self.session.get(Tag, tag_id)
        if row is None:
            return None
        self.session.delete(row)
        self.session.commit()
        return row

    def get_for_book(self, book_id: uuid.UUID) -> list[Tag]:
        statement = (
            select(Tag)
            .join(BookTag, BookTag.tag_id == Tag.id)
            .where(BookTag.book_id == book_id)
            .order_by(asc(Tag.name))
        )
        return list(self.session.scalars(statement))

    def get_for_books(self, book_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[str]]:
        if not book_ids:
            return {}
        statement = (
            select(BookTag.book_id, Tag.name)
            .join(Tag, Tag.id == BookTag.tag_id)
            .where(BookTag.book_id.in_(book_ids))
            .order_by(asc(Tag.name))
        )
        result: dict[uuid.UUID, list[str]] = {book_id: [] for book_id in book_ids}
        for book_id, name in self.session.execute(statement):
            result[book_id].append(name)
        return result

    def set_for_book(self, book_id: uuid.UUID, names: list[str]) -> None:
        self.session.execute(delete(BookTag).where(BookTag.book_id == book_id))
        self.session.commit()
        seen: set[str] = set()
        for name in names:
            cleaned = name.strip()
            key = cleaned.casefold()
            if not cleaned or key in seen:
                continue
            seen.add(key)
            tag = self.create(cleaned)
            self.session.execute(
                insert(BookTag).values(book_id=book_id, tag_id=tag.id).on_conflict_do_nothing()
            )
        self.session.commit()


class StampRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def list_for_book(self, book_id: uuid.UUID) -> list[BookStamp]:
        return list(
            self.session.scalars(
                select(BookStamp)
                .where(BookStamp.book_id == book_id)
                .order_by(desc(BookStamp.created_at))
            )
        )

    def list_for_books(self, book_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[BookStamp]]:
        if not book_ids:
            return {}
        rows = list(
            self.session.scalars(
                select(BookStamp)
                .where(BookStamp.book_id.in_(book_ids))
                .order_by(desc(BookStamp.created_at))
            )
        )
        result: dict[uuid.UUID, list[BookStamp]] = {book_id: [] for book_id in book_ids}
        for row in rows:
            result[row.book_id].append(row)
        return result

    def upsert(
        self, book_id: uuid.UUID, stamp_type: str, label: str, stamp_date: str | None, style: str
    ) -> BookStamp:
        statement = (
            insert(BookStamp)
            .values(
                book_id=book_id, stamp_type=stamp_type, label=label, stamp_date=stamp_date, style=style
            )
            .on_conflict_do_update(
                index_elements=["book_id", "stamp_type"],
                set_={"label": label, "stamp_date": stamp_date, "style": style},
            )
            .returning(BookStamp.id)
        )
        stamp_id = self.session.execute(statement).scalar_one()
        self.session.commit()
        return self.session.get(BookStamp, stamp_id)  # type: ignore[return-value]

    def remove(self, book_id: uuid.UUID, stamp_id: uuid.UUID) -> BookStamp | None:
        row = self.session.scalar(
            select(BookStamp).where(and_(BookStamp.book_id == book_id, BookStamp.id == stamp_id))
        )
        if row is None:
            return None
        self.session.delete(row)
        self.session.commit()
        return row


class EventRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def add(
        self,
        book_id: uuid.UUID,
        event_type: str,
        event_date: str,
        from_status: str | None = None,
        to_status: str | None = None,
        detail: str | None = None,
    ) -> ReadingEvent:
        row = ReadingEvent(
            book_id=book_id,
            event_type=event_type,
            event_date=event_date,
            from_status=from_status,
            to_status=to_status,
            detail=detail,
        )
        self.session.add(row)
        self.session.commit()
        self.session.refresh(row)
        return row

    def list(self, limit: int = 500) -> list[dict[str, Any]]:
        statement = (
            select(ReadingEvent, Book.title, Book.author)
            .join(Book, Book.id == ReadingEvent.book_id)
            .order_by(desc(ReadingEvent.event_date), desc(ReadingEvent.created_at))
            .limit(limit)
        )
        return [
            {
                "id": event.id,
                "book_id": event.book_id,
                "book_title": title,
                "book_author": author,
                "event_type": event.event_type,
                "from_status": event.from_status,
                "to_status": event.to_status,
                "detail": event.detail,
                "event_date": event.event_date,
                "created_at": event.created_at,
            }
            for event, title, author in self.session.execute(statement)
        ]
