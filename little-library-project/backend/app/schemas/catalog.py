"""Schemas for external catalogue search and librarian-driven import."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.normalize import clean_text, normalize_cover_url, normalize_isbn, normalize_publication_date
from app.schemas.book import BookRead

ProviderName = Literal["google_books", "open_library"]
PROVIDER_NAMES = ("google_books", "open_library")


class CatalogEdition(BaseModel):
    """One normalised edition from a provider. Missing fields stay None."""

    model_config = ConfigDict(extra="ignore")

    provider: ProviderName
    external_id: str
    title: str
    subtitle: str | None = None
    author: str
    description: str | None = None
    cover_image_url: str | None = None
    isbn: str | None = None
    publisher: str | None = None
    publication_date: str | None = None
    language: str | None = None
    categories: list[str] = Field(default_factory=list)
    source_url: str | None = None
    # Filled by the search response when the book is already on the user's shelf.
    already_in_library: bool = False
    existing_book_id: str | None = None

    @field_validator("provider", "external_id", "title", "author", mode="before")
    @classmethod
    def _required_text(cls, value: Any, info: Any) -> Any:
        if not isinstance(value, str) or not value.strip():
            raise ValueError("A provider, identifier, title and author are required for an edition.")
        if str(info.field_name) in ("title", "author"):
            return clean_text(value, 300 if info.field_name == "title" else 200)
        return value.strip()[:120]

    @field_validator("subtitle", "description", "publisher", "language", mode="before")
    @classmethod
    def _optional_text(cls, value: Any, info: Any) -> str | None:
        limits = {"subtitle": 300, "description": 5000, "publisher": 200, "language": 64}
        return clean_text(value, limits[str(info.field_name)])

    @field_validator("cover_image_url", "source_url", mode="before")
    @classmethod
    def _url(cls, value: Any) -> str | None:
        return normalize_cover_url(value)

    @field_validator("isbn", mode="before")
    @classmethod
    def _isbn(cls, value: Any) -> str | None:
        return normalize_isbn(value)

    @field_validator("publication_date", mode="before")
    @classmethod
    def _date(cls, value: Any) -> str | None:
        return normalize_publication_date(value)

    @field_validator("categories", mode="before")
    @classmethod
    def _categories(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        result: list[str] = []
        for item in value:
            text = clean_text(item, 120)
            if text and text not in result and len(result) < 12:
                result.append(text)
        return result


class ProviderStatus(BaseModel):
    provider: ProviderName
    ok: bool
    count: int = 0
    message: str | None = None


class CatalogSearchResponse(BaseModel):
    query: str
    editions: list[CatalogEdition]
    providers: list[ProviderStatus]
    warnings: list[str] = Field(default_factory=list)


class CatalogImportRequest(BaseModel):
    edition: CatalogEdition


class DuplicateBookErrorDetail(BaseModel):
    detail: str
    duplicate: BookRead
