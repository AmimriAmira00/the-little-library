"""Endpoints for uploaded cover images."""

import uuid

from fastapi import APIRouter, Depends, File, Response, UploadFile, status

from app.api.deps import get_cover_service
from app.core.config import get_settings
from app.schemas.book import CoverUploadRead
from app.services.cover_service import CoverService

router = APIRouter(prefix="/uploads/covers", tags=["covers"])


@router.post("", response_model=CoverUploadRead, status_code=status.HTTP_201_CREATED)
def upload_cover(
    file: UploadFile = File(...), service: CoverService = Depends(get_cover_service)
) -> CoverUploadRead:
    # Read one byte past the limit so oversized files are detected without loading them fully.
    data = file.file.read(get_settings().max_cover_bytes + 1)
    return CoverUploadRead(url=service.store(data))


@router.get("/{cover_id}")
def read_cover(cover_id: uuid.UUID, service: CoverService = Depends(get_cover_service)) -> Response:
    cover = service.get(cover_id)
    return Response(
        content=bytes(cover.data),
        media_type=cover.content_type,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )
