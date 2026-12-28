"""REST endpoints for the editable category vocabulary."""

import uuid

from fastapi import APIRouter, Depends

from app.api.deps import get_book_service
from app.schemas.reading import CategoryList, CategoryRead, CategoryWrite, OkResponse
from app.services.book_service import BookService

router = APIRouter(prefix="/categories", tags=["categories"])


@router.get("", response_model=CategoryList)
def list_categories(service: BookService = Depends(get_book_service)) -> CategoryList:
    return service.list_categories()


@router.post("", response_model=CategoryRead, status_code=201)
def create_category(payload: CategoryWrite, service: BookService = Depends(get_book_service)) -> CategoryRead:
    return service.create_category(payload)


@router.put("/{category_id}", response_model=CategoryRead)
def rename_category(
    category_id: uuid.UUID, payload: CategoryWrite, service: BookService = Depends(get_book_service)
) -> CategoryRead:
    return service.rename_category(category_id, payload)


@router.delete("/{category_id}", response_model=OkResponse)
def remove_category(category_id: uuid.UUID, service: BookService = Depends(get_book_service)) -> OkResponse:
    return service.remove_category(category_id)
