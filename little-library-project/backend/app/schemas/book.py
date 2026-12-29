"""Request and response schemas for books (Pydantic).

The rules and messages mirror ``frontend/src/features/books/bookValidation.ts``
so the form, both APIs and the Next.js API accept and reject the same input.
"""

import re
import uuid
from datetime import datetime
from enum import Enum
from typing import Any
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, ValidationInfo, field_validator, model_validator

from app.core.reading_validation import (
    MESSAGES,
    STATUS_MESSAGE,
    check_page_order,
    derive_reading_percentage,
    is_blank,
    is_valid_publication_date,
    validate_label_list,
    validate_optional_date,
    validate_optional_int,
)


class ReadingStatus(str, Enum):
    UNREAD = "unread"
    READING = "reading"
    READ = "read"
    ABANDONED = "abandoned"


VALID_STATUSES = frozenset(status.value for status in ReadingStatus)

LIMITS = {
    "title": 300,
    "subtitle": 300,
    "author": 200,
    "description": 5000,
    "cover_image_url": 2048,
    "publisher": 200,
    "language": 64,
    "genre": 120,
    "source_provider": 32,
    "source_id": 120,
    "source_url": 2048,
}
LABELS = {
    "title": "title",
    "subtitle": "subtitle",
    "author": "author",
    "description": "description",
    "cover_image_url": "cover image address",
    "publisher": "publisher",
    "language": "language",
    "genre": "genre",
    "source_provider": "source provider",
    "source_id": "source identifier",
    "source_url": "source address",
}
REQUIRED = {"title": "A title is required.", "author": "An author is required."}
COVER_URL_MESSAGE = "Enter a web address starting with http:// or https://, or upload an image instead."
ISBN_MESSAGE = "An ISBN has 10 or 13 digits (hyphens and spaces are fine)."
DATE_MESSAGE = MESSAGES["calendarDate"]
SOURCE_PROVIDERS = frozenset({"google_books", "open_library"})

_ISBN = re.compile(r"([0-9]{9}[0-9X]|[0-9]{13})")


def _clean_text(value: Any, field: str) -> str | None:
    """Trim text, turn blank optional fields into None and enforce length limits."""
    if is_blank(value):
        if field in REQUIRED:
            raise ValueError(REQUIRED[field])
        return None
    if not isinstance(value, str):
        raise ValueError(f"The {LABELS[field]} must be text.")
    text = value.strip()
    if len(text) > LIMITS[field]:
        raise ValueError(f"The {LABELS[field]} must be {LIMITS[field]} characters or fewer.")
    return text


class BookWrite(BaseModel):
    """Body of POST /books and PUT /books/{id}."""

    model_config = ConfigDict(extra="ignore")

    title: str
    author: str
    subtitle: str | None = None
    description: str | None = None
    cover_image_url: str | None = None
    isbn: str | None = None
    publisher: str | None = None
    publication_date: str | None = None
    language: str | None = None
    genre: str | None = None
    source_provider: str | None = None
    source_id: str | None = None
    source_url: str | None = None
    categories: list[str] | None = None
    tags: list[str] = []
    # None means "unread" when creating and "leave as it is" when updating.
    reading_status: ReadingStatus | None = None
    total_pages: int | None = None
    current_page: int | None = None
    reading_percentage: int | None = None
    reading_start_date: str | None = None
    last_reading_date: str | None = None
    completion_date: str | None = None

    @field_validator(
        "title", "author", "subtitle", "description", "cover_image_url", "publisher", "language", "genre",
        "source_provider", "source_id", "source_url",
        mode="before",
    )
    @classmethod
    def _clean_text_fields(cls, value: Any, info: ValidationInfo) -> str | None:
        return _clean_text(value, str(info.field_name))

    @field_validator("cover_image_url", "source_url")
    @classmethod
    def _check_cover_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value.startswith("/"):
            if value.startswith("//"):
                raise ValueError(COVER_URL_MESSAGE)
            return value
        parsed = urlparse(value)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError(COVER_URL_MESSAGE)
        return value

    @field_validator("source_provider")
    @classmethod
    def _check_source_provider(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value not in SOURCE_PROVIDERS:
            raise ValueError("Choose google_books or open_library as the source provider.")
        return value

    @field_validator("categories", mode="before")
    @classmethod
    def _check_categories(cls, value: Any) -> list[str] | None:
        return validate_label_list(value, "categories")

    @field_validator("tags", mode="before")
    @classmethod
    def _check_tags(cls, value: Any) -> list[str]:
        return validate_label_list(value, "tags") or []

    @field_validator("isbn", mode="before")
    @classmethod
    def _normalise_isbn(cls, value: Any) -> str | None:
        if is_blank(value):
            return None
        compact = re.sub(r"[\s-]+", "", value).upper() if isinstance(value, str) else ""
        if not _ISBN.fullmatch(compact):
            raise ValueError(ISBN_MESSAGE)
        return compact

    @field_validator("publication_date", mode="before")
    @classmethod
    def _check_publication_date(cls, value: Any) -> str | None:
        if is_blank(value):
            return None
        text = value.strip() if isinstance(value, str) else ""
        if not is_valid_publication_date(text):
            raise ValueError("Use a year (1890), a year and month (1890-07) or a full date (1890-07-01).")
        return text

    @field_validator("reading_status", mode="before")
    @classmethod
    def _check_reading_status(cls, value: Any) -> Any:
        if is_blank(value):
            return None
        if not isinstance(value, str) or value not in VALID_STATUSES:
            raise ValueError(STATUS_MESSAGE)
        return value

    @field_validator("current_page", "total_pages", "reading_percentage", mode="before")
    @classmethod
    def _check_progress_numbers(cls, value: Any, info: ValidationInfo) -> int | None:
        field = str(info.field_name)
        minimum = 1 if field == "total_pages" else 0
        maximum = 100 if field == "reading_percentage" else None
        return validate_optional_int(value, field, minimum, maximum)

    @field_validator("reading_start_date", "last_reading_date", "completion_date", mode="before")
    @classmethod
    def _check_progress_dates(cls, value: Any) -> str | None:
        return validate_optional_date(value)

    @field_validator("reading_percentage", mode="after")
    @classmethod
    def _derive_percentage(cls, value: int | None, info: ValidationInfo) -> int | None:
        return derive_reading_percentage(
            info.data.get("current_page"), info.data.get("total_pages"), value
        )

    @field_validator("current_page")
    @classmethod
    def _check_page_order(cls, value: int | None, info: ValidationInfo) -> int | None:
        check_page_order(value, info.data.get("total_pages"))
        return value


class ReadingStatusUpdate(BaseModel):
    """Body of PATCH /books/{id}/status."""

    reading_status: ReadingStatus

    @field_validator("reading_status", mode="before")
    @classmethod
    def _check_reading_status(cls, value: Any) -> Any:
        if not isinstance(value, str) or value not in VALID_STATUSES:
            raise ValueError(STATUS_MESSAGE)
        return value


class BookStampRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    book_id: uuid.UUID
    stamp_type: str
    label: str
    stamp_date: str | None
    style: str
    created_at: datetime


class BookRead(BaseModel):
    """A book as returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    subtitle: str | None
    author: str
    description: str | None
    cover_image_url: str | None
    isbn: str | None
    publisher: str | None
    publication_date: str | None
    language: str | None
    genre: str | None
    source_provider: str | None
    source_id: str | None
    source_url: str | None
    categories: list[str] | None
    tags: list[str] = []
    reading_status: ReadingStatus
    current_page: int | None = None
    total_pages: int | None = None
    reading_percentage: int | None = None
    reading_start_date: str | None = None
    last_reading_date: str | None = None
    completion_date: str | None = None
    stamps: list[BookStampRead] = []
    created_at: datetime
    updated_at: datetime
    revision: int = 1


class BookList(BaseModel):
    """Envelope for GET /books, ready for pagination in a later version."""

    items: list[BookRead]
    total: int


class CoverUploadRead(BaseModel):
    url: str


class BookQuery(BaseModel):
    """Validated query string for GET /books (Version 4 search, filter and sort)."""

    model_config = ConfigDict(extra="ignore")

    q: str = ""
    tag: str | None = None
    category: str | None = None
    status: ReadingStatus | None = None
    sort: str = "created_at"
    direction: str | None = None

    @field_validator("status", mode="before")
    @classmethod
    def _check_status(cls, value: Any) -> Any:
        if is_blank(value):
            return None
        if not isinstance(value, str) or value not in VALID_STATUSES:
            raise ValueError(STATUS_MESSAGE)
        return value

    @field_validator("sort", mode="before")
    @classmethod
    def _check_sort(cls, value: Any) -> str:
        if is_blank(value):
            return "created_at"
        if not isinstance(value, str) or value not in {
            "title", "author", "created_at", "publication_date", "reading_status", "updated_at"
        }:
            raise ValueError(MESSAGES["sort"])
        return str(value)

    @field_validator("direction", mode="before")
    @classmethod
    def _check_direction(cls, value: Any) -> str | None:
        if is_blank(value):
            return None
        if value not in ("asc", "desc"):
            raise ValueError(MESSAGES["direction"])
        return str(value)

    @model_validator(mode="after")
    def _default_direction(self) -> "BookQuery":
        if self.direction is None:
            self.direction = "asc" if self.sort in ("title", "author") else "desc"
        return self

    @field_validator("q", mode="before")
    @classmethod
    def _trim_query(cls, value: Any) -> str:
        return value.strip() if isinstance(value, str) else ""

    @field_validator("tag", "category", mode="before")
    @classmethod
    def _trim_optional(cls, value: Any) -> Any:
        if not isinstance(value, str):
            return value
        return value.strip() or None
