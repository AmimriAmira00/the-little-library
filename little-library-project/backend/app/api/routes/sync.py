"""Consolidated synchronization state and personal preferences."""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_book_service, get_notebook_service
from app.core.errors import AppError
from app.database.session import get_db
from app.models.sync import UserPreference
from app.schemas.book import BookQuery
from app.services.book_service import BookService
from app.services.notebook_service import NotebookService

router = APIRouter(prefix="/sync", tags=["sync"])


@router.get("/state")
def state(
    db: Session = Depends(get_db),
    books: BookService = Depends(get_book_service),
    notebooks: NotebookService = Depends(get_notebook_service),
) -> dict[str, object]:
    book_list = books.list_books(BookQuery())
    items = [item.model_dump(mode="json") for item in book_list.items]
    notebooks_by_book = []
    for item in items:
        entries = notebooks.list_entries(uuid.UUID(item["id"]))
        if entries.items:
            notebooks_by_book.append({
                "bookId": item["id"],
                "entries": [entry.model_dump(mode="json") for entry in entries.items],
            })
    preferences = {row.key: row.value for row in db.scalars(select(UserPreference)).all()}
    return {
        "books": items,
        "categories": [c.model_dump(mode="json") for c in books.list_categories().items],
        "tags": [t.model_dump(mode="json") for t in books.list_tags().items],
        "history": books.history().model_dump(mode="json"),
        "stats": books.stats().model_dump(mode="json"),
        "notebooks": notebooks_by_book,
        "preferences": preferences,
        "synced_at": datetime.now(timezone.utc).isoformat(),
    }


@router.put("/state")
def put_preferences(payload: dict[str, object], db: Session = Depends(get_db)) -> dict[str, bool]:
    for key, value in payload.items():
        if not key or len(key) > 100:
            raise AppError("A preference key is invalid.", 422)
        row = db.get(UserPreference, key)
        if row is None:
            db.add(UserPreference(key=key, value=value))
        else:
            row.value = value
    db.commit()
    return {"ok": True}
