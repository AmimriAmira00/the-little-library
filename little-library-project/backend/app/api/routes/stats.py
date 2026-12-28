"""REST endpoint for library statistics derived from stored records."""

from fastapi import APIRouter, Depends

from app.api.deps import get_book_service
from app.schemas.reading import LibraryStats
from app.services.book_service import BookService

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("", response_model=LibraryStats)
def get_stats(service: BookService = Depends(get_book_service)) -> LibraryStats:
    return service.stats()
