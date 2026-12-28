"""Version 4 request and response schemas for vocabulary, progress, stamps, history and stats."""

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, field_validator, model_validator

from app.core.reading_validation import (
    MESSAGES,
    STAMP_STYLES,
    STAMP_TYPES,
    is_blank,
    validate_optional_date,
    validate_optional_int,
)
from app.schemas.book import BookStampRead


class CategoryWrite(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str

    @field_validator("name", mode="before")
    @classmethod
    def _check_name(cls, value: Any) -> str:
        name = value.strip() if isinstance(value, str) else ""
        if not name or len(name) > 80:
            raise ValueError(MESSAGES["categoryName"])
        return name


class CategoryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    is_preset: bool
    created_at: datetime


class CategoryList(BaseModel):
    items: list[CategoryRead]
    total: int


class TagWrite(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str

    @field_validator("name", mode="before")
    @classmethod
    def _check_name(cls, value: Any) -> str:
        name = value.strip() if isinstance(value, str) else ""
        if not name or len(name) > 60:
            raise ValueError(MESSAGES["tagName"])
        return name


class TagRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    created_at: datetime


class TagList(BaseModel):
    items: list[TagRead]
    total: int


class ProgressWrite(BaseModel):
    """Body of PATCH /books/{id}/progress. All fields are optional."""

    model_config = ConfigDict(extra="ignore")

    total_pages: int | None = None
    current_page: int | None = None
    reading_percentage: int | None = None
    reading_start_date: str | None = None
    last_reading_date: str | None = None
    completion_date: str | None = None

    @field_validator("current_page", "total_pages", "reading_percentage", mode="before")
    @classmethod
    def _check_numbers(cls, value: Any, info: Any) -> int | None:
        field = info.field_name
        minimum = 1 if field == "total_pages" else 0
        maximum = 100 if field == "reading_percentage" else None
        return validate_optional_int(value, field, minimum, maximum)

    @field_validator("reading_start_date", "last_reading_date", "completion_date", mode="before")
    @classmethod
    def _check_dates(cls, value: Any) -> str | None:
        return validate_optional_date(value)

    @field_validator("current_page")
    @classmethod
    def _check_page_order(cls, value: int | None, info: Any) -> int | None:
        total_pages = info.data.get("total_pages")
        if value is not None and total_pages is not None and value > total_pages:
            raise ValueError(MESSAGES["pageOrder"])
        return value


class StampWrite(BaseModel):
    model_config = ConfigDict(extra="ignore")

    stamp_type: str
    label: str | None = None
    stamp_date: str | None = None
    style: str | None = None

    @field_validator("stamp_type", mode="before")
    @classmethod
    def _check_type(cls, value: Any) -> str:
        if not isinstance(value, str) or value not in STAMP_TYPES:
            raise ValueError(MESSAGES["stampType"])
        return value

    @field_validator("style", mode="before")
    @classmethod
    def _check_style(cls, value: Any) -> str:
        if is_blank(value):
            return "wax"
        if not isinstance(value, str) or value not in STAMP_STYLES:
            raise ValueError(MESSAGES["stampStyle"])
        return value

    @field_validator("label", mode="before")
    @classmethod
    def _check_label(cls, value: Any) -> str | None:
        if is_blank(value):
            return None
        if not isinstance(value, str) or len(value.strip()) > 80:
            raise ValueError(MESSAGES["stampLabel"])
        return value.strip()

    @field_validator("stamp_date", mode="before")
    @classmethod
    def _check_date(cls, value: Any) -> str | None:
        return validate_optional_date(value)


class StampList(BaseModel):
    items: list[BookStampRead]
    total: int


class ReadingEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    book_id: uuid.UUID
    book_title: str
    book_author: str
    event_type: str
    from_status: str | None
    to_status: str | None
    detail: str | None
    event_date: str
    created_at: datetime


class ReadingHistorySummary(BaseModel):
    books_added: int
    status_changes: int
    progress_updates: int
    completed_events: int
    abandoned_events: int


class ReadingHistory(BaseModel):
    items: list[ReadingEventRead]
    total: int
    summary: ReadingHistorySummary


class MonthBucket(BaseModel):
    month: str
    count: int


class NamedBucket(BaseModel):
    name: str
    count: int


class RecentBook(BaseModel):
    id: uuid.UUID
    title: str
    author: str
    reading_status: str
    created_at: datetime


class LibraryStats(BaseModel):
    total_books: int
    read_books: int
    unread_books: int
    reading_books: int
    abandoned_books: int
    completed_over_time: list[MonthBucket]
    activity_over_time: list[MonthBucket]
    added_over_time: list[MonthBucket]
    genre_distribution: list[NamedBucket]
    category_distribution: list[NamedBucket]
    tag_distribution: list[NamedBucket]
    recently_added: list[RecentBook]
    books_with_start_date: int
    books_with_completion_date: int
    reading_start_dates: list[dict[str, Any]]
    completion_dates: list[dict[str, Any]]


class OkResponse(BaseModel):
    ok: bool = True
