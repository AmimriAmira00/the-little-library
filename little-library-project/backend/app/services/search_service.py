"""Version 7 unified search across books, notes, quotes, code and attachments.

Uses ILIKE (backed by pg_trgm GIN indexes from migration 0007) rather than a
vector database: a personal library is small enough for exact substring and
word matching, and every result links to a real database record.
"""

import re
from typing import Any

from sqlalchemy import String, cast, or_, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.book import Book
from app.models.notebook_attachment import NotebookAttachment
from app.models.notebook_entry import NotebookEntry
from app.services.book_service import BookService

MAX_QUERY = 200
MAX_RESULTS = 50
SNIPPET = 160


def escape_like(value: str) -> str:
    """Escape ILIKE wildcards so punctuation in a query is matched literally."""
    return re.sub(r"([\\%_])", r"\\\1", value)


def make_snippet(text: str | None, needle: str, length: int = SNIPPET) -> str:
    clean = " ".join((text or "").split())
    if not clean:
        return ""
    position = clean.casefold().find(needle.casefold())
    if position < 0:
        return clean[:length] + ("…" if len(clean) > length else "")
    start = max(0, position - 55)
    excerpt = clean[start : start + length]
    return ("…" if start > 0 else "") + excerpt + ("…" if start + length < len(clean) else "")


def search_library(
    db: Session,
    service: BookService,
    query: str,
    types: list[str] | None = None,
    limit: int = MAX_RESULTS,
) -> dict[str, Any]:
    text = " ".join(query.split())[:MAX_QUERY]
    if not text:
        return {"query": "", "total": 0, "results": [], "types": []}
    pattern = f"%{escape_like(text)}%"
    wanted = set(types) if types else None
    count = max(1, min(limit, MAX_RESULTS))
    books_by_id = {b.id: b for b in db.scalars(select(Book)).all()}
    results: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str | None, str | None, str]] = set()

    def allowed(kind: str) -> bool:
        return wanted is None or kind in wanted

    def add(kind: str, title: str, snippet: str, book: Book, entry_id: str | None = None, attachment_id: str | None = None) -> None:
        if not allowed(kind):
            return
        fingerprint = (kind, str(book.id), entry_id, attachment_id, title)
        if fingerprint in seen:
            return
        seen.add(fingerprint)
        link = f"/books/{book.id}"
        if entry_id:
            link += f"/notebook/{entry_id}"
        results.append(
            {
                "id": f"{kind}:{entry_id or attachment_id or book.id}",
                "kind": kind,
                "title": title,
                "snippet": snippet,
                "book_id": str(book.id),
                "book_title": book.title,
                "book_author": book.author,
                "entry_id": entry_id,
                "attachment_id": attachment_id,
                "link": link,
            }
        )

    # Books: title, subtitle, author, description, ISBN, publisher, genre, categories, tags.
    book_rows = db.scalars(
        select(Book).where(
            or_(
                Book.title.ilike(pattern),
                Book.subtitle.ilike(pattern),
                Book.author.ilike(pattern),
                Book.description.ilike(pattern),
                Book.isbn.ilike(pattern),
                Book.publisher.ilike(pattern),
                Book.genre.ilike(pattern),
                cast(Book.categories, String).ilike(pattern),
            )
        ).order_by(Book.title)
    ).all()
    for row in book_rows:
        book = service.attach([row])[0]
        fields: list[tuple[str, str | None]] = [
            ("book", row.title),
            ("author", row.author),
            ("description", row.description),
        ]
        for category in book.categories or []:
            if text.casefold() in category.casefold():
                fields.append(("category", category))
        for tag in book.tags:
            if text.casefold() in tag.casefold():
                fields.append(("tag", tag))
        for kind, value in fields:
            if not value:
                continue
            if kind == "book" and text.casefold() not in (value or "").casefold():
                continue
            if kind == "author" and text.casefold() not in (value or "").casefold():
                continue
            add(kind, value[:200], make_snippet(row.description or value, text), row)

    # Notebook entries: notes, quotes, code snippets, ideas.
    entry_rows = db.scalars(
        select(NotebookEntry).where(
            or_(
                NotebookEntry.title.ilike(pattern),
                NotebookEntry.content.ilike(pattern),
                NotebookEntry.category.ilike(pattern),
                NotebookEntry.language.ilike(pattern),
                cast(NotebookEntry.tags, String).ilike(pattern),
            )
        ).order_by(NotebookEntry.updated_at.desc())
    ).all()
    for entry in entry_rows:
        book = books_by_id.get(entry.book_id)
        if book is None:
            continue
        kind = entry.entry_type if entry.entry_type in ("quote", "code") else "note"
        title = entry.title if text.casefold() in entry.title.casefold() else f"{entry.title} — {book.title}"
        add(kind, title, make_snippet(entry.content or entry.title, text), book, entry_id=str(entry.id))

    # Attachment filenames.
    attachment_rows = db.scalars(
        select(NotebookAttachment).where(NotebookAttachment.filename.ilike(pattern))
    ).all()
    for attachment in attachment_rows:
        book = books_by_id.get(attachment.book_id)
        if book is None:
            continue
        add(
            "attachment",
            attachment.filename,
            f"Attached file in {book.title}",
            book,
            entry_id=str(attachment.entry_id),
            attachment_id=str(attachment.id),
        )

    return {"query": text, "total": len(results), "results": results[:count], "types": sorted({r["kind"] for r in results})}
