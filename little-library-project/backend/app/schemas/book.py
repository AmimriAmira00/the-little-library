"""Request and response schemas for books (Pydantic).

The rules and messages mirror ``frontend/src/features/books/bookValidation.ts``
so the form, this API and the Next.js API accept and reject the same input.
"""

import re
import uuid
from datetime import datetime
from enum import Enum
from typing import Any
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, ValidationInfo, field_validator


class ReadingStatus(str, Enum):
    UNREAD = "unread"
    READING = "reading"
    READ = "read"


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
DATE_MESSAGE = "Use a year (1890), a year and month (1890-07) or a full date (1890-07-01)."
STATUS_MESSAGE = "Choose unread, reading or read."
SOURCE_PROVIDERS = frozenset({"google_books", "open_library"})
CATEGORIES_MESSAGE = "Categories must be a list of short text labels (at most 12)."

_ISBN = re.compile(r"([0-9]{9}[0-9X]|[0-9]{13})")
_PARTIAL_DATE = re.compile(r"([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?")


def _is_blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and value.strip() == "")


def _clean_text(value: Any, field: str) -> str | None:
    """Trim text, turn blank optional fields into None and enforce length limits."""
    if _is_blank(value):
        if field in REQUIRED:
            raise ValueError(REQUIRED[field])
        return None
    if not isinstance(value, str):
        raise ValueError(f"The {LABELS[field]} must be text.")
    text = value.strip()
    if len(text) > LIMITS[field]:
        raise ValueError(f"The {LABELS[field]} must be {LIMITS[field]} characters or fewer.")
    return text


def is_valid_publication_date(value: str) -> bool:
    """Accept "YYYY", "YYYY-MM" or a real calendar date "YYYY-MM-DD"."""
    match = _PARTIAL_DATE.fullmatch(value)
    if not match:
        return False
    year, month, day = match.groups()
    if month is None:
        return True
    if not 1 <= int(month) <= 12:
        return False
    if day is None:
        return True
    is_leap_year = (int(year) % 4 == 0 and int(year) % 100 != 0) or int(year) % 400 == 0
    days_in_month = [31, 29 if is_leap_year else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][int(month) - 1]
    return 1 <= int(day) <= days_in_month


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
    # None means "unread" when creating and "leave as it is" when updating.
    reading_status: ReadingStatus | None = None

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
            # Site-relative paths are used by uploaded covers.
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
        if _is_blank(value):
            return None
        if not isinstance(value, list) or len(value) > 12:
            raise ValueError(CATEGORIES_MESSAGE)
        result: list[str] = []
        for item in value:
            if not isinstance(item, str):
                raise ValueError(CATEGORIES_MESSAGE)
            cleaned = item.strip()
            if not cleaned or len(cleaned) > 120:
                raise ValueError(CATEGORIES_MESSAGE)
            if cleaned not in result:
                result.append(cleaned)
        return result or None

    @field_validator("isbn", mode="before")
    @classmethod
    def _normalise_isbn(cls, value: Any) -> str | None:
        if _is_blank(value):
            return None
        compact = re.sub(r"[\s-]+", "", value).upper() if isinstance(value, str) else ""
        if not _ISBN.fullmatch(compact):
            raise ValueError(ISBN_MESSAGE)
        return compact

    @field_validator("publication_date", mode="before")
    @classmethod
    def _check_publication_date(cls, value: Any) -> str | None:
        if _is_blank(value):
            return None
        text = value.strip() if isinstance(value, str) else ""
        if not is_valid_publication_date(text):
            raise ValueError(DATE_MESSAGE)
        return text

    @field_validator("reading_status", mode="before")
    @classmethod
    def _check_reading_status(cls, value: Any) -> Any:
        if _is_blank(value):
            return None
        if not isinstance(value, str) or value not in VALID_STATUSES:
            raise ValueError(STATUS_MESSAGE)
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
    reading_status: ReadingStatus
    created_at: datetime
    updated_at: datetime


class BookList(BaseModel):
    """Envelope for GET /books, ready for pagination in a later version."""

    items: list[BookRead]
    total: int


class CoverUploadRead(BaseModel):
    url: str
