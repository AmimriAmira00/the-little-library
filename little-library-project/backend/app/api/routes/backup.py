"""Backup export and validated, explicitly confirmed restore."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from fastapi.responses import Response

from app.api.deps import get_attachment_storage
from app.core.errors import AppError
from app.database.session import get_db
from app.services.backup_service import export_backup, parse_backup, restore_backup
from app.storage.local import AttachmentStorage
from sqlalchemy.orm import Session

router = APIRouter(prefix="/backup", tags=["backup"])
MAX_BACKUP_BYTES = 100 * 1024 * 1024


@router.get("/export")
def download_backup(
    db: Session = Depends(get_db),
    storage: AttachmentStorage = Depends(get_attachment_storage),
) -> Response:
    data = export_backup(db, storage)
    date = datetime.now(timezone.utc).date().isoformat()
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="little-library-backup-{date}.zip"'},
    )


@router.post("/restore")
async def upload_restore(
    request: Request,
    file: UploadFile = File(...),
    confirm: bool = Form(default=False),
    db: Session = Depends(get_db),
    storage: AttachmentStorage = Depends(get_attachment_storage),
) -> dict[str, object]:
    raw = await file.read(MAX_BACKUP_BYTES + 1)
    if len(raw) > MAX_BACKUP_BYTES:
        raise AppError("That backup file is larger than the 100 MB limit.", 413)
    data, files, summary = parse_backup(raw)
    confirmed = confirm or request.query_params.get("confirm") == "true"
    if not confirmed:
        return {
            "detail": (
                f"Valid backup: {summary['books']} books, {summary['notebook_entries']} notes, "
                f"{summary['notebook_attachments']} attachments. Confirm replacement to restore."
            ),
            "confirmation_required": True,
            "summary": summary,
        }
    restored = restore_backup(db, storage, data, files)
    return {"ok": True, "restored": restored}
