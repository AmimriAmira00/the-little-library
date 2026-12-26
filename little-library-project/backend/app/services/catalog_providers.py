"""Pure normalisation of Google Books and Open Library payloads.

Nothing here calls the network or writes to the database: provider responses
are mapped to CatalogEdition dictionaries, missing fields stay None, and
results from both catalogues are deduplicated into one ranked list.
"""

from collections.abc import Iterable
from typing import Any

from app.core.normalize import (
    clean_text,
    identity_key,
    normalize_cover_url,
    normalize_isbn,
    normalize_language,
    normalize_publication_date,
)
from app.schemas.catalog import CatalogEdition


def _first_text(values: Iterable[object], max_length: int) -> str | None:
    for value in values:
        text = clean_text(value, max_length)
        if text:
            return text
    return None


def normalize_google_volume(item: dict[str, Any]) -> CatalogEdition | None:
    """Map one Google Books volume to a normalised edition, or None if unusable."""
    volume_id = str(item.get("id") or "").strip()
    info = item.get("volumeInfo")
    if not volume_id or not isinstance(info, dict):
        return None
    title = clean_text(info.get("title"), 300)
    authors = info.get("authors")
    author = _first_text(authors, 200) if isinstance(authors, list) else None
    if not title or not author:
        return None

    identifiers = info.get("industryIdentifiers")
    isbn: str | None = None
    if isinstance(identifiers, list):
        candidates = [
            normalize_isbn(entry.get("identifier"))
            for entry in identifiers
            if isinstance(entry, dict) and entry.get("type") in ("ISBN_13", "ISBN_10", "OTHER")
        ]
        isbn = next((value for value in candidates if value and len(value) == 13), None) or next(
            (value for value in candidates if value), None
        )

    links = info.get("imageLinks") if isinstance(info.get("imageLinks"), dict) else {}
    cover = normalize_cover_url(links.get("large") or links.get("medium") or links.get("thumbnail") or links.get("smallThumbnail"))
    categories = (
        [clean_text(subject, 120) for subject in info.get("categories", [])]
        if isinstance(info.get("categories"), list)
        else []
    )

    return CatalogEdition(
        provider="google_books",
        external_id=volume_id[:120],
        title=title,
        subtitle=clean_text(info.get("subtitle"), 300),
        author=author,
        description=clean_text(info.get("description"), 5000),
        cover_image_url=cover,
        isbn=isbn,
        publisher=clean_text(info.get("publisher"), 200),
        publication_date=normalize_publication_date(info.get("publishedDate")),
        language=normalize_language(info.get("language")),
        categories=[text for text in categories if text],
        source_url=normalize_cover_url(item.get("infoLink") or info.get("previewLink")),
    )


def normalize_open_library_doc(doc: dict[str, Any]) -> CatalogEdition | None:
    """Map one Open Library search document to a normalised edition."""
    key = str(doc.get("key") or "").strip()
    title = clean_text(doc.get("title"), 300)
    authors = doc.get("author_name")
    author = _first_text(authors, 200) if isinstance(authors, list) else None
    if not key or not title or not author:
        return None

    isbns = [normalize_isbn(value) for value in doc.get("isbn", [])] if isinstance(doc.get("isbn"), list) else []
    isbn = next((value for value in isbns if value and len(value) == 13), None) or next(
        (value for value in isbns if value), None
    )

    cover_id = doc.get("cover_i")
    cover = (
        normalize_cover_url(f"https://covers.openlibrary.org/b/id/{int(cover_id)}-L.jpg")
        if isinstance(cover_id, int) or (isinstance(cover_id, str) and cover_id.isdigit())
        else None
    )

    publish_dates = doc.get("publish_date") if isinstance(doc.get("publish_date"), list) else []
    publication_date = normalize_publication_date(
        _first_text(publish_dates, 60) or doc.get("first_publish_year")
    )
    publishers = doc.get("publisher") if isinstance(doc.get("publisher"), list) else []
    languages = doc.get("language") if isinstance(doc.get("language"), list) else []
    subjects = doc.get("subject") if isinstance(doc.get("subject"), list) else []

    return CatalogEdition(
        provider="open_library",
        external_id=key[:120],
        title=title,
        subtitle=clean_text(doc.get("subtitle"), 300),
        author=author,
        description=None,  # The search endpoint does not return descriptions; /works/{id} does.
        cover_image_url=cover,
        isbn=isbn,
        publisher=_first_text(publishers, 200),
        publication_date=publication_date,
        language=normalize_language(_first_text(languages, 32)),
        categories=[text for text in (clean_text(subject, 120) for subject in subjects[:12]) if text],
        source_url=normalize_cover_url(f"https://openlibrary.org{key}"),
    )


def enrich_open_library_work(work: dict[str, Any], edition: CatalogEdition) -> CatalogEdition:
    """Merge details from GET /works/{id}.json without overwriting known values."""
    description = work.get("description")
    if isinstance(description, dict):
        description = description.get("value")
    data = edition.model_dump()
    data["description"] = edition.description or clean_text(description, 5000)
    data["subtitle"] = edition.subtitle or clean_text(work.get("subtitle"), 300)
    return CatalogEdition(**data)


def _edition_identity(edition: CatalogEdition) -> tuple[str, ...]:
    title = identity_key(edition.title)
    author = identity_key(edition.author)
    year = (edition.publication_date or "")[:4]
    if edition.isbn:
        return (f"isbn:{edition.isbn}", title, author)
    return (f"work:{title}|{author}|{year}",)


def _completeness(edition: CatalogEdition) -> int:
    return sum(
        1
        for value in (
            edition.cover_image_url,
            edition.description,
            edition.isbn,
            edition.publisher,
            edition.publication_date,
            edition.language,
        )
        if value
    ) + len(edition.categories)


def dedupe_editions(editions: Iterable[CatalogEdition]) -> list[CatalogEdition]:
    """Collapse identical results across providers while keeping distinct editions.

    Two entries are considered the same when they share an ISBN, or when they
    share a normalised title, author and publication year. The richer record
    wins; distinct editions (different ISBNs, years or publishers) stay listed
    so the reader can pick the right one.
    """
    best: dict[str, CatalogEdition] = {}
    order: list[str] = []
    for edition in editions:
        key = _edition_identity(edition)
        # Match an existing ISBN key against a keyless record with the same work.
        work_key = key[0].startswith("isbn:")
        match = None
        if work_key:
            title_author = f"work:{identity_key(edition.title)}|{identity_key(edition.author)}"
            for existing_key, existing in best.items():
                if existing_key.startswith("work:") and existing_key.startswith(title_author):
                    match = existing_key
                    break
        candidate_key = match or key[0]
        current = best.get(candidate_key)
        if current is None:
            best[candidate_key] = edition
            order.append(candidate_key)
        elif _completeness(edition) > _completeness(current):
            best[candidate_key] = edition
    return [best[key] for key in order]


def provider_failure_message(provider: str, error: Exception) -> str:
    """A friendly, honest message for a failed catalogue request."""
    name = "Google Books" if provider == "google_books" else "Open Library"
    response = getattr(error, "response", None)
    status = getattr(error, "status_code", None) or getattr(response, "status_code", None)
    if status == 429:
        return f"{name} is limiting requests right now. Please try again shortly."
    if status and 500 <= int(status) < 600:
        return f"{name} is having trouble answering right now."
    if "timeout" in type(error).__name__.casefold() or "timed out" in str(error).casefold():
        return f"{name} took too long to answer."
    return f"{name} could not be reached."
