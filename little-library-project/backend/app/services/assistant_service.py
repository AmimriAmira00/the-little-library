"""Personal reading assistance and safe AI intent interpretation (Version 7).

Recommendations are derived only from real records in the collection and are
always labelled as suggestions, never as catalogue records or personal notes.
"""

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.book import Book
from app.models.notebook_entry import NotebookEntry
from app.models.sync import UserPreference
from app.services.ai_provider import describe_providers, provider_registry

RECOMMENDATION_LABEL = "Suggestion based on your collection — not a catalogue record."


def _preferences(db: Session) -> dict[str, Any]:
    return {row.key: row.value for row in db.scalars(select(UserPreference)).all()}


def _tokens(text: str | None) -> set[str]:
    return {word for word in (text or "").casefold().replace("_", " ").split() if len(word) > 3}


def _book_tokens(book: Book) -> set[str]:
    return (
        _tokens(book.title)
        | _tokens(book.author)
        | _tokens(book.description)
        | _tokens(book.genre)
        | _tokens(" ".join(book.categories or []))
    )


def _score(candidate: Book, liked: list[Book]) -> tuple[float, str]:
    tokens = _book_tokens(candidate)
    score = 0.0
    reasons: list[str] = []
    for other in liked:
        theirs = _book_tokens(other)
        overlap = tokens & theirs
        for category in (candidate.categories or []):
            if category.casefold() in [c.casefold() for c in (other.categories or [])]:
                score += 3
                if "shared category" not in reasons:
                    reasons.append(f"shares the {category} category with {other.title}")
        if candidate.author.casefold() == other.author.casefold():
            score += 3
            reasons.append(f"also by {other.author}")
        if candidate.genre and candidate.genre.casefold() == (other.genre or "").casefold():
            score += 2
            if "same genre" not in reasons:
                reasons.append(f"matches the genre of {other.title}")
        score += min(len(overlap), 8) * 0.25
    return score, "; ".join(reasons[:2]) or "a related read from your own shelves"


def recommendations(db: Session, book_id: str | None = None) -> dict[str, Any]:
    """Suggest real books from the reader's own collection, never invented ones."""
    books = list(db.scalars(select(Book)).all())
    if book_id:
        focus = next((book for book in books if str(book.id) == book_id), None)
        liked = [focus] if focus else []
        exclude = {str(focus.id)} if focus else set()
    else:
        from app.models.reading import BookStamp

        favourites = {
            row.book_id
            for row in db.scalars(select(BookStamp).where(BookStamp.stamp_type == "favourite")).all()
        }
        liked = [
            book
            for book in books
            if book.reading_status in ("read", "reading") or book.id in favourites
        ]
        exclude = set()
    if not liked:
        liked = books[:5]
    scored = [
        (_score(book, liked)[0], _score(book, liked)[1], book)
        for book in books
        if str(book.id) not in exclude
    ]
    scored.sort(key=lambda item: (-item[0], item[2].title.casefold()))
    items = [
        {
            "book_id": str(book.id),
            "book_title": book.title,
            "book_author": book.author,
            "reason": reason,
            "score": round(score, 2),
        }
        for score, reason, book in scored[:8]
        if score > 0
    ]
    return {
        "is_recommendation": True,
        "source": "collection",
        "label": RECOMMENDATION_LABEL,
        "items": items,
    }


def suggest_categories(db: Session, query: str) -> dict[str, Any]:
    """Suggest existing categories by overlap with the requested book text."""
    from app.repositories.reading_repository import CategoryRepository

    names = [category.name for category in CategoryRepository(db).list()]
    needle = _tokens(query)
    name_words = [_tokens(name) for name in names]
    matches = [
        name
        for name, words in zip(names, name_words)
        if (needle and (needle & words)) or name.casefold() in query.casefold()
    ]
    return {
        "is_recommendation": True,
        "source": "collection",
        "label": RECOMMENDATION_LABEL,
        "items": matches[:8],
    }


def organize(db: Session) -> dict[str, Any]:
    """Report concrete, real organisation opportunities in the collection."""
    books = list(db.scalars(select(Book)).all())
    suggestions: list[dict[str, str]] = []
    uncategorised = [book for book in books if not book.categories]
    if uncategorised:
        suggestions.append(
            {
                "kind": "catalogue",
                "text": f"{len(uncategorised)} book(s) have no categories yet: "
                + ", ".join(book.title for book in uncategorised[:4]),
            }
        )
    for book in books[:20]:
        if book.genre and not (book.categories or []):
            suggestions.append(
                {"kind": "category", "text": f"Consider the {book.genre} category for {book.title}.", "book_id": str(book.id)}
            )
    untagged_notes = list(
        db.scalars(select(NotebookEntry).where(NotebookEntry.category.is_(None))).all()
    )
    if untagged_notes:
        suggestions.append(
            {
                "kind": "note",
                "text": f"{len(untagged_notes)} notebook entry/entries have no category. "
                "Group quotes, code snippets and ideas by category in a book's notebook.",
            }
        )
    return {"suggestions": suggestions[:12]}


def interpret(db: Session, message: str) -> dict[str, Any]:
    """Return a validated read-only tool proposal using the configured provider."""
    settings = get_settings()
    prefs = _preferences(db)
    descriptors = describe_providers(settings, prefs)
    registry = provider_registry(settings)
    provider_id = str(descriptors["selected_provider"])
    provider = registry.get(provider_id, registry["builtin"])
    if not descriptors["ai_enabled"]:
        provider = registry["builtin"]
        model = registry["builtin"].models[0]
    else:
        model = str(descriptors["selected_model"])

    books = list(db.scalars(select(Book)).all())
    context = "\n".join(f"- {book.title} by {book.author} ({book.reading_status})" for book in books[:80])
    greeting = prefs.get("librarian_greeting")
    if isinstance(greeting, str) and greeting.strip():
        context += f"\nReader's greeting: {greeting.strip()[:200]}"
    completion = provider.complete(message, context, model)
    return {
        "reply": completion.reply,
        "source": completion.source,
        "provider": provider.id,
        "model": completion.model,
        "tool": completion.tool,
    }
