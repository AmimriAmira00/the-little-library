"""REST endpoints for one book's personal notebook."""

import uuid

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile, status

from app.api.deps import get_notebook_service
from app.core.sync_guard import assert_revision, base_revision
from app.core.notebook_validation import ENTRY_TYPES, NotebookEntryWrite
from app.schemas.notebook import (
    NotebookAttachmentRead,
    NotebookEntryRead,
    NotebookList,
    NotebookSummary,
)
from app.services.notebook_service import NotebookService

router = APIRouter(prefix="/books/{book_id}/notebook", tags=["notebook"])


@router.get("", response_model=NotebookList)
def list_entries(
    book_id: uuid.UUID,
    entry_type: str | None = Query(default=None),
    category: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    q: str | None = Query(default=None),
    service: NotebookService = Depends(get_notebook_service),
) -> NotebookList:
    if entry_type is not None and entry_type not in ENTRY_TYPES:
        from app.core.errors import AppError

        raise AppError("Choose one of the notebook entry types.", 422)
    return service.list_entries(book_id, entry_type, category, tag, q)


@router.get("/summary", response_model=NotebookSummary)
def notebook_summary(
    book_id: uuid.UUID, service: NotebookService = Depends(get_notebook_service)
) -> NotebookSummary:
    return service.summary(book_id)


@router.post("", response_model=NotebookEntryRead, status_code=status.HTTP_201_CREATED)
def create_entry(
    book_id: uuid.UUID,
    payload: NotebookEntryWrite,
    service: NotebookService = Depends(get_notebook_service),
) -> NotebookEntryRead:
    return service.create_entry(book_id, payload)


@router.get("/{entry_id}", response_model=NotebookEntryRead)
def get_entry(
    book_id: uuid.UUID,
    entry_id: uuid.UUID,
    service: NotebookService = Depends(get_notebook_service),
) -> NotebookEntryRead:
    return service.get_entry(book_id, entry_id)


def _check_entry_revision(request: Request, book_id: uuid.UUID, entry_id: uuid.UUID, service: NotebookService) -> None:
    expected = base_revision(request)
    if expected is not None:
        current = service.get_entry(book_id, entry_id)
        assert_revision(request, expected, current.revision, "notebook_entry", current.model_dump(mode="json"))


@router.put("/{entry_id}", response_model=NotebookEntryRead)
def update_entry(
    book_id: uuid.UUID,
    entry_id: uuid.UUID,
    request: Request,
    payload: NotebookEntryWrite,
    service: NotebookService = Depends(get_notebook_service),
) -> NotebookEntryRead:
    _check_entry_revision(request, book_id, entry_id, service)
    return service.update_entry(book_id, entry_id, payload)


@router.delete("/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(
    book_id: uuid.UUID,
    entry_id: uuid.UUID,
    request: Request,
    service: NotebookService = Depends(get_notebook_service),
) -> None:
    _check_entry_revision(request, book_id, entry_id, service)
    service.delete_entry(book_id, entry_id)


@router.post("/{entry_id}/attachments", response_model=NotebookAttachmentRead, status_code=status.HTTP_201_CREATED)
async def upload_attachment(
    book_id: uuid.UUID,
    entry_id: uuid.UUID,
    file: UploadFile = File(...),
    service: NotebookService = Depends(get_notebook_service),
) -> NotebookAttachmentRead:
    from app.core.config import get_settings

    limit = get_settings().max_attachment_bytes
    data = await file.read(limit + 1)
    return service.add_attachment(book_id, entry_id, file.filename or "attachment.txt", data)


@router.delete(
    "/{entry_id}/attachments/{attachment_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_attachment(
    book_id: uuid.UUID,
    entry_id: uuid.UUID,
    attachment_id: uuid.UUID,
    service: NotebookService = Depends(get_notebook_service),
) -> None:
    service.delete_attachment(book_id, entry_id, attachment_id)
