"""REST endpoint for recorded reading history."""

from fastapi import APIRouter, Depends

from app.api.deps import get_book_service
from app.schemas.reading import ReadingHistory
from app.services.book_service import BookService

router = APIRouter(prefix="/history", tags=["history"])


@router.get("", response_model=ReadingHistory)
def get_history(service: BookService = Depends(get_book_service)) -> ReadingHistory:
    return service.history()
