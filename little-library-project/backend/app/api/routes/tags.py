"""REST endpoints for the reusable tag vocabulary."""

import uuid

from fastapi import APIRouter, Depends

from app.api.deps import get_book_service
from app.schemas.reading import OkResponse, TagList, TagRead, TagWrite
from app.services.book_service import BookService

router = APIRouter(prefix="/tags", tags=["tags"])


@router.get("", response_model=TagList)
def list_tags(service: BookService = Depends(get_book_service)) -> TagList:
    return service.list_tags()


@router.post("", response_model=TagRead, status_code=201)
def create_tag(payload: TagWrite, service: BookService = Depends(get_book_service)) -> TagRead:
    return service.create_tag(payload)


@router.put("/{tag_id}", response_model=TagRead)
def rename_tag(
    tag_id: uuid.UUID, payload: TagWrite, service: BookService = Depends(get_book_service)
) -> TagRead:
    return service.rename_tag(tag_id, payload)


@router.delete("/{tag_id}", response_model=OkResponse)
def remove_tag(tag_id: uuid.UUID, service: BookService = Depends(get_book_service)) -> OkResponse:
    return service.remove_tag(tag_id)
