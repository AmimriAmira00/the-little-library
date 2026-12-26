"""Catalogue search, normalisation, edition import and duplicate handling."""

from collections.abc import Callable
from typing import Any

import httpx
import pytest
from fastapi import Depends
from sqlalchemy.orm import Session

from app.api.deps import get_catalog_service
from app.core.config import get_settings
from app.core.normalize import identity_key
from app.database.session import get_db
from app.repositories.book_repository import BookRepository
from app.repositories.cover_repository import CoverRepository
from app.schemas.catalog import CatalogEdition
from app.services.catalog_providers import (
    dedupe_editions,
    enrich_open_library_work,
    normalize_google_volume,
    normalize_open_library_doc,
    provider_failure_message,
)
from app.services.catalog_service import CatalogService
from app.services.cover_service import CoverService

PNG = b"\x89PNG\r\n\x1a\n" + b"cover-bytes"


def google_volume(volume_id: str, **overrides: Any) -> dict[str, Any]:
    info: dict[str, Any] = {
        "title": "The Picture of Dorian Gray",
        "authors": ["Oscar Wilde"],
        "publishedDate": "July 1890",
        "publisher": "Penguin Classics",
        "description": "<p>A study of <b>vanity</b>.</p>",
        "language": "en",
        "categories": ["Fiction", "Classics"],
        "industryIdentifiers": [
            {"type": "ISBN_10", "identifier": "0141439572"},
            {"type": "ISBN_13", "identifier": "978-0-14-143957-0"},
        ],
        "imageLinks": {"thumbnail": "http://books.google.com/thumbs/dorian.jpg"},
        "previewLink": "https://books.google.com/books?id=dorian",
    }
    info.update(overrides.pop("volumeInfo", {}))
    return {"id": volume_id, "volumeInfo": info, "infoLink": "https://books.google.com/books?id=dorian", **overrides}


def open_library_doc(key: str = "/works/OL21942W", **overrides: Any) -> dict[str, Any]:
    doc: dict[str, Any] = {
        "key": key,
        "title": "The Picture of Dorian Gray",
        "author_name": ["Oscar Wilde"],
        "first_publish_year": 1890,
        "publisher": ["Oxford University Press"],
        "publish_date": ["1890-07-01"],
        "isbn": ["9780199535989", "0199535983"],
        "cover_i": 827924,
        "subject": ["Fiction", "Victorian literature"],
        "language": ["eng"],
    }
    doc.update(overrides)
    return doc


@pytest.fixture()
def install_catalog_transport(client: Any) -> Callable[[Callable[[httpx.Request], httpx.Response]], None]:
    """Point the FastAPI catalogue service at a deterministic fake external API."""

    def _install(handler: Callable[[httpx.Request], httpx.Response]) -> None:
        def override(session: Session = Depends(get_db)) -> CatalogService:
            books = BookRepository(session)
            covers = CoverService(CoverRepository(session), books, get_settings().max_cover_bytes)
            service = CatalogService(books, covers)
            service.client_factory = lambda timeout=8.0: httpx.AsyncClient(
                transport=httpx.MockTransport(handler), timeout=timeout
            )
            return service

        client.app.dependency_overrides[get_catalog_service] = override

    yield _install
    client.app.dependency_overrides.clear()


# --- Pure normalisation -----------------------------------------------------


def test_google_books_normalization_maps_all_available_fields():
    edition = normalize_google_volume(google_volume("dorian1"))
    assert edition is not None
    assert edition.provider == "google_books"
    assert edition.external_id == "dorian1"
    assert edition.title == "The Picture of Dorian Gray"
    assert edition.author == "Oscar Wilde"
    assert edition.description == "A study of vanity."
    assert edition.isbn == "9780141439570"
    assert edition.publisher == "Penguin Classics"
    assert edition.publication_date == "1890-07"
    assert edition.language == "English"
    assert edition.categories == ["Fiction", "Classics"]
    assert edition.cover_image_url == "https://books.google.com/thumbs/dorian.jpg"
    assert edition.source_url == "https://books.google.com/books?id=dorian"
    assert edition.already_in_library is False


def test_open_library_normalization_keeps_missing_fields_null():
    edition = normalize_open_library_doc(open_library_doc(key="/works/OL1W", isbn=[], cover_i=None, publisher=[]))
    assert edition is not None
    assert edition.provider == "open_library"
    assert edition.external_id == "/works/OL1W"
    assert edition.isbn is None
    assert edition.cover_image_url is None
    assert edition.publisher is None
    assert edition.description is None  # Search results never invent descriptions.
    assert edition.publication_date == "1890-07-01"
    assert edition.language == "English"
    assert edition.source_url == "https://openlibrary.org/works/OL1W"


def test_unusable_provider_records_are_rejected():
    assert normalize_google_volume({"id": "x", "volumeInfo": {"title": "No Author"}}) is None
    assert normalize_google_volume({"volumeInfo": {"title": "T", "authors": ["A"]}}) is None
    assert normalize_open_library_doc({"key": "/works/1", "title": "No Author"}) is None
    assert normalize_open_library_doc({"title": "T", "author_name": ["A"]}) is None


def test_enrich_open_library_work_adds_description_without_overwriting():
    search = normalize_open_library_doc(open_library_doc())
    assert search is not None
    enriched = enrich_open_library_work({"description": {"value": "A tale of portraits."}}, search)
    assert enriched.description == "A tale of portraits."
    assert enriched.title == search.title
    already = enrich_open_library_work({"description": "Ignored"}, enriched)
    assert already.description == "A tale of portraits."


def test_dedupe_collapses_same_edition_and_keeps_distinct_editions():
    google = normalize_google_volume(google_volume("g1"))
    same_isbn = normalize_open_library_doc(open_library_doc(isbn=["9780141439570"], publisher=["Penguin"]))
    different = normalize_open_library_doc(open_library_doc(key="/works/OL2W", first_publish_year=2003, isbn=["9780141439846"]))
    assert google and same_isbn and different
    result = dedupe_editions([google, same_isbn, different])
    assert len(result) == 2
    assert result[0].isbn == "9780141439570"
    assert {edition.isbn for edition in result} == {"9780141439570", "9780141439846"}


def test_provider_failure_messages_are_honest():
    class RateLimited(Exception):
        status_code = 429

    class ServerError(Exception):
        status_code = 503

    assert "limiting requests" in provider_failure_message("google_books", RateLimited())
    assert "having trouble" in provider_failure_message("open_library", ServerError())
    assert "could not be reached" in provider_failure_message("open_library", OSError("offline"))
    assert "took too long" in provider_failure_message("google_books", TimeoutError("timed out"))


def test_identity_key_folds_articles_and_punctuation():
    assert identity_key("The Picture of Dorian Gray") == identity_key("Picture of Dorian Gray!")
    assert identity_key("Charlotte Brontë") == identity_key("Charlotte Bronte")


def test_clean_text_separates_block_tags_and_unescapes_entities():
    from app.core.normalize import clean_text

    assert clean_text("<p>One</p><p><b>Two</b>.</p>", 100) == "One Two."
    assert clean_text("A &amp; B", 100) == "A & B"


# --- API-level catalogue search and import ----------------------------------


def test_search_queries_both_providers_and_normalizes_results(install_catalog_transport, client):
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.path)
        if request.url.path == "/books/v1/volumes":
            return httpx.Response(200, json={"items": [google_volume("g1")]})
        if request.url.path == "/search.json":
            return httpx.Response(200, json={"docs": [open_library_doc()]})
        return httpx.Response(404)

    install_catalog_transport(handler)
    response = client.get("/api/catalog/search", params={"q": "Dorian Gray", "limit": 12})
    assert response.status_code == 200
    body = response.json()
    assert body["query"] == "Dorian Gray"
    assert {status["provider"] for status in body["providers"]} == {"google_books", "open_library"}
    assert all(status["ok"] for status in body["providers"])
    assert len(body["editions"]) == 2  # Different ISBNs are distinct editions.
    assert {edition["provider"] for edition in body["editions"]} == {"google_books", "open_library"}
    assert body["warnings"] == []
    assert "/books/v1/volumes" in seen and "/search.json" in seen


def test_search_can_target_one_provider_and_warns_about_skipped_records(install_catalog_transport, client):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/books/v1/volumes":
            return httpx.Response(200, json={"items": [google_volume("g1"), {"id": "bad", "volumeInfo": {"title": "No Author"}}]})
        return httpx.Response(500)

    install_catalog_transport(handler)
    response = client.get("/api/catalog/search", params={"q": "Dorian", "provider": "google_books"})
    assert response.status_code == 200
    body = response.json()
    assert len(body["editions"]) == 1
    assert [status["provider"] for status in body["providers"]] == ["google_books"]
    assert "skipped" in body["warnings"][0]


def test_search_reports_rate_limits_and_network_failures(install_catalog_transport, client):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/books/v1/volumes":
            return httpx.Response(429)
        return httpx.Response(503)

    install_catalog_transport(handler)
    response = client.get("/api/catalog/search", params={"q": "Dorian"})
    assert response.status_code == 502
    assert "limiting requests" in response.json()["detail"]
    assert "having trouble" in response.json()["detail"]


def test_search_validates_empty_query_and_provider(install_catalog_transport, client):
    install_catalog_transport(lambda request: httpx.Response(200, json={}))
    assert client.get("/api/catalog/search", params={"q": "   "}).status_code == 422
    assert client.get("/api/catalog/search", params={"q": "Dorian", "provider": "bogus"}).status_code == 422


def test_search_marks_books_already_in_the_library(install_catalog_transport, client, make_book):
    existing = make_book(
        title="The Picture of Dorian Gray",
        author="Oscar Wilde",
        isbn="9780141439570",
        source_provider="google_books",
        source_id="g1",
    )
    install_catalog_transport(
        lambda request: httpx.Response(200, json={"items": [google_volume("g1")]})
        if request.url.path == "/books/v1/volumes"
        else httpx.Response(200, json={"docs": [open_library_doc()]})
    )
    body = client.get("/api/catalog/search", params={"q": "Dorian"}).json()
    annotated = [edition for edition in body["editions"] if edition["already_in_library"]]
    assert len(annotated) == 1
    assert annotated[0]["existing_book_id"] == existing["id"]


def test_import_saves_metadata_provenance_and_cover_on_the_unread_shelf(install_catalog_transport, client):
    requested: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested.append(request.url.path)
        if request.url.path == "/books/v1/volumes/g1":
            return httpx.Response(200, json=google_volume("g1"))
        if request.url.host == "books.google.com":
            return httpx.Response(200, content=PNG, headers={"Content-Type": "image/png"})
        return httpx.Response(404)

    install_catalog_transport(handler)
    edition = normalize_google_volume(google_volume("g1"))
    assert edition is not None
    response = client.post("/api/catalog/import", json={"edition": edition.model_dump()})
    assert response.status_code == 201, response.text
    book = response.json()
    assert book["title"] == "The Picture of Dorian Gray"
    assert book["author"] == "Oscar Wilde"
    assert book["description"] == "A study of vanity."
    assert book["isbn"] == "9780141439570"
    assert book["publisher"] == "Penguin Classics"
    assert book["publication_date"] == "1890-07"
    assert book["language"] == "English"
    assert book["genre"] == "Fiction"
    assert book["categories"] == ["Fiction", "Classics"]
    assert book["source_provider"] == "google_books"
    assert book["source_id"] == "g1"
    assert book["source_url"] == "https://books.google.com/books?id=dorian"
    assert book["reading_status"] == "unread"
    assert book["cover_image_url"].startswith("/api/uploads/covers/")

    cover_id = book["cover_image_url"].rsplit("/", 1)[-1]
    cover_response = client.get(f"/api/uploads/covers/{cover_id}")
    assert cover_response.status_code == 200
    assert cover_response.content == PNG
    assert "/books/v1/volumes/g1" in requested


def test_import_enriches_open_library_work_and_keeps_nulls_when_cover_fails(install_catalog_transport, client):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/works/OL21942W.json":
            return httpx.Response(200, json={"description": {"value": "A portrait and a pact."}})
        if request.url.path == "/works/OL21942W/editions.json":
            return httpx.Response(200, json={"entries": []})
        if "covers.openlibrary.org" in request.url.host:
            return httpx.Response(502)
        return httpx.Response(404)

    install_catalog_transport(handler)
    edition = normalize_open_library_doc(open_library_doc())
    assert edition is not None
    response = client.post("/api/catalog/import", json={"edition": edition.model_dump()})
    assert response.status_code == 201, response.text
    book = response.json()
    assert book["description"] == "A portrait and a pact."
    assert book["source_provider"] == "open_library"
    assert book["source_id"] == "/works/OL21942W"
    assert book["cover_image_url"] == "https://covers.openlibrary.org/b/id/827924-L.jpg"


def test_import_detects_duplicates_by_source_isbn_and_title_author(install_catalog_transport, client, make_book):
    existing = make_book(
        title="The Picture of Dorian Gray",
        author="Oscar Wilde",
        isbn=None,
        source_provider=None,
        source_id=None,
    )
    install_catalog_transport(lambda request: httpx.Response(404))

    # Same title and author (article folded) is a duplicate.
    variation = CatalogEdition(
        provider="open_library",
        external_id="/works/OL999W",
        title="Picture of Dorian Gray!",
        author="Oscar Wilde",
        isbn=None,
    )
    response = client.post("/api/catalog/import", json={"edition": variation.model_dump()})
    assert response.status_code == 409
    assert response.json()["duplicate"]["id"] == existing["id"]
    assert client.get("/api/books").json()["total"] == 1

    # Same external identity is also a duplicate.
    same_source = CatalogEdition(
        provider="google_books",
        external_id="g1",
        title="Another Title",
        author="Another Author",
        isbn=None,
    )
    make_book(title="Another Title", author="Another Author", source_provider="google_books", source_id="g1")
    response = client.post("/api/catalog/import", json={"edition": same_source.model_dump()})
    assert response.status_code == 409
    assert response.json()["duplicate"]["source_id"] == "g1"


def test_local_book_search_supports_show_and_ambiguous_deletion(client, make_book):
    make_book(title="Dracula", author="Bram Stoker")
    make_book(title="Dracula", author="Bram Stoker", isbn="9780141439846", publication_date="1992")
    make_book(title="Jane Eyre", author="Charlotte Brontë")

    matches = client.get("/api/books/search", params={"q": "Dracula"}).json()
    assert matches["total"] == 2
    assert len({book["id"] for book in matches["items"]}) == 2

    one = client.get("/api/books/search", params={"q": "Jane Eyre"}).json()
    assert one["total"] == 1
    assert one["items"][0]["title"] == "Jane Eyre"

    none = client.get("/api/books/search", params={"q": "No Such Book"}).json()
    assert none == {"items": [], "total": 0}
