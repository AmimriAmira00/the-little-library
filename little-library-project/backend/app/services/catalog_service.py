"""Backend search and import service for Google Books and Open Library.

All database writes go through BookRepository / CoverService with validated
models. The conversational layer never touches these operations directly.
"""

import asyncio
from typing import Any

import httpx
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.normalize import clean_text, identity_key, normalize_cover_url
from app.models.book import Book
from app.repositories.book_repository import BookRepository
from app.schemas.catalog import (
    PROVIDER_NAMES,
    CatalogEdition,
    CatalogSearchResponse,
    ProviderStatus,
)
from app.services.catalog_providers import (
    dedupe_editions,
    enrich_open_library_work,
    normalize_google_volume,
    normalize_open_library_doc,
    provider_failure_message,
)
from app.services.book_service import BookService
from app.services.cover_service import CoverService

GOOGLE_BOOKS_URL = "https://www.googleapis.com/books/v1/volumes"
OPEN_LIBRARY_URL = "https://openlibrary.org/search.json"
USER_AGENT = "TheLittleLibrary/2.0 (personal book catalogue)"
DEFAULT_TIMEOUT = 15.0
MAX_COVER_BYTES = 2 * 1024 * 1024

OPEN_LIBRARY_FIELDS = ",".join(
    [
        "key",
        "title",
        "subtitle",
        "author_name",
        "first_publish_year",
        "publisher",
        "publish_date",
        "isbn",
        "cover_i",
        "subject",
        "language",
    ]
)


class DuplicateBookError(AppError):
    """Raised when an edition is already on the reader's shelf."""

    def __init__(self, book: Book) -> None:
        super().__init__("That book is already in your library.", 409)
        self.book = book


def _client(timeout: float = DEFAULT_TIMEOUT) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout, follow_redirects=True, headers={"User-Agent": USER_AGENT})


class CatalogService:
    def __init__(
        self, books: BookRepository, covers: CoverService, book_service: BookService | None = None
    ) -> None:
        self.books = books
        self.covers = covers
        self.book_service = book_service
        self.client_factory = _client

    async def search(self, query: str, provider: str = "all", limit: int = 12) -> CatalogSearchResponse:
        text = clean_text(query, 200)
        if not text:
            raise AppError("Give me a title, or a title and author, to look for.", 422)
        if provider not in ("all", *PROVIDER_NAMES):
            raise AppError("Search all catalogues, Google Books, or Open Library.", 422)
        targets = PROVIDER_NAMES if provider == "all" else (provider,)
        count = max(1, min(limit, 30))

        async with self.client_factory() as client:
            results = await asyncio.gather(
                *(self._search_provider(client, target, text, count) for target in targets)
            )

        editions: list[CatalogEdition] = []
        statuses: list[ProviderStatus] = []
        warnings: list[str] = []
        for status, found in results:
            statuses.append(status)
            editions.extend(found)
            if status.message:
                warnings.append(status.message)

        deduped = self._annotate_duplicates(dedupe_editions(editions))
        if not deduped and warnings:
            # Keep the error message explicit when nothing came back at all.
            raise AppError(" ".join(warnings), 502)
        return CatalogSearchResponse(query=text, editions=deduped, providers=statuses, warnings=warnings)

    async def _search_provider(
        self, client: httpx.AsyncClient, provider: str, query: str, limit: int
    ) -> tuple[ProviderStatus, list[CatalogEdition]]:
        url = GOOGLE_BOOKS_URL if provider == "google_books" else OPEN_LIBRARY_URL
        params: dict[str, Any] = (
            {"q": query, "maxResults": limit, "printType": "books"}
            if provider == "google_books"
            else {"q": query, "limit": limit, "fields": OPEN_LIBRARY_FIELDS}
        )
        api_key = get_settings().google_books_api_key
        if provider == "google_books" and api_key:
            params["key"] = api_key
        try:
            response = await client.get(url, params=params)
            response.raise_for_status()
            payload = response.json()
        except Exception as error:  # noqa: BLE001 - network, HTTP status and JSON failures are expected
            message = provider_failure_message(provider, error)
            return ProviderStatus(provider=provider, ok=False, count=0, message=message), []

        if not isinstance(payload, dict):
            return ProviderStatus(provider=provider, ok=False, message=f"The {provider} response was unreadable."), []

        if provider == "google_books":
            items = payload.get("items") or []
            editions = [normalized for item in items if isinstance(item, dict) for normalized in [normalize_google_volume(item)] if normalized]
        else:
            docs = payload.get("docs") or []
            editions = [normalized for doc in docs if isinstance(doc, dict) for normalized in [normalize_open_library_doc(doc)] if normalized]

        skipped = (len(payload.get("items") or []) if provider == "google_books" else len(payload.get("docs") or [])) - len(editions)
        message = None
        if skipped > 0:
            message = "Some catalogue records were skipped because they had no title or author."
        return ProviderStatus(provider=provider, ok=True, count=len(editions), message=message), editions

    @staticmethod
    def _is_duplicate(book: Book, edition: CatalogEdition) -> bool:
        """Match the same volume without hiding genuinely different editions.

        Provider identity and ISBN are authoritative. Title+author alone is used
        only when neither record carries an ISBN, so a reader may still choose a
        different edition of a work they already own.
        """
        if book.source_provider == edition.provider and book.source_id == edition.external_id:
            return True
        if book.isbn and edition.isbn:
            return book.isbn == edition.isbn
        if book.isbn or edition.isbn:
            return False
        if identity_key(book.title) != identity_key(edition.title) or identity_key(book.author) != identity_key(edition.author):
            return False
        book_year = (book.publication_date or "")[:4]
        edition_year = (edition.publication_date or "")[:4]
        return not (book_year and edition_year and book_year != edition_year)

    def _annotate_duplicates(self, editions: list[CatalogEdition]) -> list[CatalogEdition]:
        existing = self.books.find_all()
        for edition in editions:
            match = next((book for book in existing if self._is_duplicate(book, edition)), None)
            if match:
                edition.already_in_library = True
                edition.existing_book_id = str(match.id)
        return editions

    def find_duplicate(self, edition: CatalogEdition) -> Book | None:
        """Check external id, ISBN and (when ISBNs are absent) title+author."""
        return next((book for book in self.books.find_all() if self._is_duplicate(book, edition)), None)

    async def import_edition(self, edition: CatalogEdition) -> Book:
        """Retrieve full metadata, save the cover and shelve the chosen edition."""
        async with self.client_factory() as client:
            fetched = await self._fetch_details(client, edition)
        merged = self._merge(edition, fetched)

        duplicate = self.find_duplicate(merged)
        if duplicate is not None:
            raise DuplicateBookError(duplicate)

        cover_url = merged.cover_image_url
        if cover_url and cover_url.startswith(("http://", "https://")):
            async with self.client_factory(timeout=DEFAULT_TIMEOUT) as client:
                try:
                    data = await self._download_cover(client, cover_url)
                    if data:
                        cover_url = self.covers.store(data)
                except (AppError, httpx.HTTPError, OSError):
                    # A cover that cannot be fetched stays as its remote address,
                    # rather than inventing or dropping bibliographic data.
                    pass

        values = {
            "title": merged.title,
            "subtitle": merged.subtitle,
            "author": merged.author,
            "description": merged.description,
            "cover_image_url": cover_url,
            "isbn": merged.isbn,
            "publisher": merged.publisher,
            "publication_date": merged.publication_date,
            "language": merged.language,
            "genre": merged.categories[0] if merged.categories else None,
            "reading_status": "unread",
            "source_provider": merged.provider,
            "source_id": merged.external_id,
            "source_url": merged.source_url,
            "categories": merged.categories or None,
        }
        try:
            book = self.books.add(Book(**values))
            if self.book_service is not None:
                self.book_service.record_added(book)
            return book
        except IntegrityError:
            # A concurrent import may have won the unique (provider, source_id) race.
            existing = self.find_duplicate(merged)
            if existing is not None:
                raise DuplicateBookError(existing) from None
            raise

    async def _fetch_details(self, client: httpx.AsyncClient, edition: CatalogEdition) -> CatalogEdition | None:
        """Fetch authoritative metadata for an edition; failures are not fatal."""
        external_id = edition.external_id.strip()
        try:
            if edition.provider == "google_books" and external_id.isalnum():
                api_key = get_settings().google_books_api_key
                response = await client.get(
                    f"{GOOGLE_BOOKS_URL}/{external_id}",
                    params={"key": api_key} if api_key else None,
                )
                response.raise_for_status()
                data = response.json()
                if isinstance(data, dict) and isinstance(data.get("volumeInfo"), dict):
                    return normalize_google_volume({"id": data.get("id", external_id), "volumeInfo": data["volumeInfo"]})
            elif edition.provider == "open_library" and external_id.startswith("/works/"):
                response = await client.get(f"https://openlibrary.org{external_id}.json")
                response.raise_for_status()
                work = response.json()
                if isinstance(work, dict):
                    enriched = enrich_open_library_work(work, edition)
                    editions_response = await client.get(f"https://openlibrary.org{external_id}/editions.json", params={"limit": 5})
                    editions_response.raise_for_status()
                    docs = editions_response.json().get("entries") or []
                    if isinstance(docs, list) and docs:
                        detail = normalize_open_library_doc(
                            {
                                "key": external_id,
                                "title": docs[0].get("title") or enriched.title,
                                "author_name": [enriched.author],
                                "subtitle": docs[0].get("subtitle"),
                                "publish_date": docs[0].get("publish_date"),
                                "publisher": docs[0].get("publishers"),
                                "isbn": (docs[0].get("isbn_13") or []) + (docs[0].get("isbn_10") or []),
                                "cover_i": (docs[0].get("covers") or [None])[0],
                                "language": docs[0].get("languages"),
                                "subject": enriched.categories,
                            }
                        )
                        if detail:
                            merged = enriched.model_dump()
                            for field in ("isbn", "publisher", "publication_date", "cover_image_url", "subtitle"):
                                if not merged.get(field) and getattr(detail, field):
                                    merged[field] = getattr(detail, field)
                            enriched = CatalogEdition(**merged)
                    return enriched
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            return None
        return None

    @staticmethod
    def _merge(chosen: CatalogEdition, fetched: CatalogEdition | None) -> CatalogEdition:
        """Prefer freshly retrieved details; keep the chosen edition's values otherwise."""
        if fetched is None:
            return chosen
        data = chosen.model_dump()
        for field in (
            "title", "subtitle", "author", "description", "cover_image_url",
            "isbn", "publisher", "publication_date", "language", "categories", "source_url",
        ):
            value = getattr(fetched, field)
            if value:
                data[field] = value
        return CatalogEdition(**data)

    @staticmethod
    async def _download_cover(client: httpx.AsyncClient, url: str) -> bytes | None:
        async with client.stream("GET", normalize_cover_url(url) or url) as response:
            response.raise_for_status()
            chunks: list[bytes] = []
            total = 0
            async for chunk in response.aiter_bytes(16384):
                total += len(chunk)
                if total > MAX_COVER_BYTES:
                    return None
                chunks.append(chunk)
            return b"".join(chunks) or None
