"""REST endpoints for books. Handlers only translate HTTP to service calls."""

import uuid

from fastapi import APIRouter, Body, Depends, Query, Response, status

from app.api.deps import get_book_service
from app.schemas.book import BookList, BookRead, BookWrite, ReadingStatus, ReadingStatusUpdate
from app.schemas.notebook import NotebookDeletionConfirm
from app.services.book_service import BookService

router = APIRouter(prefix="/books", tags=["books"])


@router.get("", response_model=BookList)
def list_books(
    status_filter: ReadingStatus | None = Query(default=None, alias="status"),
    service: BookService = Depends(get_book_service),
) -> BookList:
    books = service.list_books(status_filter)
    return BookList(items=[BookRead.model_validate(book) for book in books], total=len(books))


@router.post("", response_model=BookRead, status_code=status.HTTP_201_CREATED)
def create_book(payload: BookWrite, service: BookService = Depends(get_book_service)) -> BookRead:
    return BookRead.model_validate(service.create_book(payload))


@router.get("/search", response_model=BookList)
def search_books(
    q: str = Query(default=""),
    limit: int = Query(default=12, ge=1, le=30),
    service: BookService = Depends(get_book_service),
) -> BookList:
    books = service.search_books(q, limit)
    return BookList(items=[BookRead.model_validate(book) for book in books], total=len(books))


@router.get("/{book_id}", response_model=BookRead)
def get_book(book_id: uuid.UUID, service: BookService = Depends(get_book_service)) -> BookRead:
    return BookRead.model_validate(service.get_book(book_id))


@router.put("/{book_id}", response_model=BookRead)
def update_book(
    book_id: uuid.UUID, payload: BookWrite, service: BookService = Depends(get_book_service)
) -> BookRead:
    return BookRead.model_validate(service.update_book(book_id, payload))


@router.patch("/{book_id}/status", response_model=BookRead)
def change_reading_status(
    book_id: uuid.UUID, payload: ReadingStatusUpdate, service: BookService = Depends(get_book_service)
) -> BookRead:
    return BookRead.model_validate(service.change_status(book_id, payload.reading_status))


@router.delete("/{book_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_book(
    book_id: uuid.UUID,
    payload: NotebookDeletionConfirm | None = Body(default=None),
    confirm_notebook_deletion: bool = Query(default=False),
    service: BookService = Depends(get_book_service),
) -> Response:
    confirmed = confirm_notebook_deletion or (payload is not None and payload.confirm_notebook_deletion)
    service.delete_book(book_id, confirm_notebook_deletion=confirmed)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
