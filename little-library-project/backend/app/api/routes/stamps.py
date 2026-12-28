"""REST endpoints for decorative personal book stamps."""

import uuid

from fastapi import APIRouter, Depends, Response, status

from app.api.deps import get_book_service
from app.schemas.book import BookStampRead
from app.schemas.reading import StampList, StampWrite
from app.services.book_service import BookService

router = APIRouter(prefix="/books/{book_id}/stamps", tags=["stamps"])


@router.get("", response_model=StampList)
def list_stamps(book_id: uuid.UUID, service: BookService = Depends(get_book_service)) -> StampList:
    return service.list_stamps(book_id)


@router.post("", response_model=BookStampRead, status_code=201)
def add_stamp(
    book_id: uuid.UUID, payload: StampWrite, service: BookService = Depends(get_book_service)
) -> BookStampRead:
    return service.add_stamp(book_id, payload)


@router.delete("/{stamp_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_stamp(
    book_id: uuid.UUID, stamp_id: uuid.UUID, service: BookService = Depends(get_book_service)
) -> Response:
    service.remove_stamp(book_id, stamp_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
