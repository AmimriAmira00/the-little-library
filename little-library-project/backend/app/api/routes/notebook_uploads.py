"""Serve original notebook attachments for preview and download."""

import urllib.parse
import uuid

from fastapi import APIRouter, Depends, Query, Response

from app.api.deps import get_notebook_service
from app.services.notebook_service import NotebookService

router = APIRouter(prefix="/uploads/notebook", tags=["notebook"])


@router.get("/{attachment_id}")
def get_attachment_file(
    attachment_id: uuid.UUID,
    download: bool = Query(default=False),
    service: NotebookService = Depends(get_notebook_service),
) -> Response:
    attachment = service.get_attachment(attachment_id)
    data = service.read_attachment(attachment)
    # Text files are offered as downloads; images can be shown inline or downloaded.
    disposition = "attachment" if download or attachment.content_type == "text/plain" else "inline"
    fallback = attachment.filename.encode("ascii", "replace").decode("ascii").replace('"', "")
    encoded = urllib.parse.quote(attachment.filename)
    headers = {
        "Content-Disposition": f'{disposition}; filename="{fallback}"; filename*=UTF-8\'\'{encoded}',
        "X-Content-Type-Options": "nosniff",
        "Content-Length": str(len(data)),
        "Cache-Control": "private, no-store",
    }
    if attachment.content_type == "text/plain":
        headers["Content-Security-Policy"] = "sandbox"
    return Response(content=data, media_type=attachment.content_type, headers=headers)
