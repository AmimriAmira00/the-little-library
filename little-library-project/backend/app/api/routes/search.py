"""Version 7 unified search endpoint."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_book_service
from app.database.session import get_db
from app.services.book_service import BookService
from app.services.search_service import search_library

router = APIRouter(prefix="/search", tags=["search"])


@router.get("")
def unified_search(
    q: str = Query(default="", max_length=200),
    types: str | None = Query(default=None, description="Comma-separated result kinds"),
    limit: int = Query(default=50, ge=1, le=50),
    db: Session = Depends(get_db),
    service: BookService = Depends(get_book_service),
) -> dict[str, object]:
    selected = [value.strip() for value in types.split(",") if value.strip()] if types else None
    return search_library(db, service, q, selected, limit)
