"""REST endpoints for books. Handlers only translate HTTP to service calls."""

import uuid

from fastapi import APIRouter, Body, Depends, Query, Request, Response, status
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError as PydanticValidationError

from app.api.deps import get_book_service
from app.schemas.book import BookList, BookQuery, BookRead, BookWrite, ReadingStatusUpdate
from app.schemas.notebook import NotebookDeletionConfirm
from app.schemas.reading import ProgressWrite
from app.core.sync_guard import assert_revision, base_revision
from app.services.book_service import BookService

router = APIRouter(prefix="/books", tags=["books"])


def parse_book_query(request: Request) -> BookQuery:
    """Validate the collection query string with the shared V4 rules."""
    try:
        return BookQuery.model_validate(dict(request.query_params))
    except PydanticValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc


@router.get("", response_model=BookList)
def list_books(
    query: BookQuery = Depends(parse_book_query),
    service: BookService = Depends(get_book_service),
) -> BookList:
    return service.list_books(query)


@router.post("", response_model=BookRead, status_code=status.HTTP_201_CREATED)
def create_book(payload: BookWrite, service: BookService = Depends(get_book_service)) -> BookRead:
    return service.create_book(payload)


@router.get("/search", response_model=BookList)
def search_books(
    q: str = Query(default=""),
    limit: int = Query(default=12, ge=1, le=30),
    service: BookService = Depends(get_book_service),
) -> BookList:
    books = service.search_books(q, limit)
    return BookList(items=service.attach(books), total=len(books))


@router.get("/{book_id}", response_model=BookRead)
def get_book(book_id: uuid.UUID, service: BookService = Depends(get_book_service)) -> BookRead:
    return service.get_book_read(book_id)


def _check_book_revision(request: Request, book_id: uuid.UUID, service: BookService) -> None:
    expected = base_revision(request)
    if expected is not None:
        current = service.get_book_read(book_id)
        assert_revision(request, expected, current.revision, "book", current.model_dump(mode="json"))


@router.put("/{book_id}", response_model=BookRead)
def update_book(
    book_id: uuid.UUID, request: Request, payload: BookWrite, service: BookService = Depends(get_book_service)
) -> BookRead:
    _check_book_revision(request, book_id, service)
    return service.update_book(book_id, payload)


@router.patch("/{book_id}/status", response_model=BookRead)
def change_reading_status(
    book_id: uuid.UUID, request: Request, payload: ReadingStatusUpdate, service: BookService = Depends(get_book_service)
) -> BookRead:
    _check_book_revision(request, book_id, service)
    return service.change_status(book_id, payload.reading_status)


@router.patch("/{book_id}/progress", response_model=BookRead)
def update_reading_progress(
    book_id: uuid.UUID, request: Request, payload: ProgressWrite, service: BookService = Depends(get_book_service)
) -> BookRead:
    _check_book_revision(request, book_id, service)
    return service.update_progress(book_id, payload)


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
