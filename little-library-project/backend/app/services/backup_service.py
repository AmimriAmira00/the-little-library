"""Version 6 backup and restore, compatible with the Next.js host.

ZIP layout:
  backup.json       structured JSON (format, version, exported_at, data)
  covers/<id>       original cover bytes
  files/<id>        original notebook attachment bytes
"""

import io
import json
import re
import uuid
import zipfile
from datetime import datetime
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.book import Book
from app.models.cover_image import CoverImage
from app.models.notebook_attachment import NotebookAttachment
from app.models.notebook_entry import NotebookEntry
from app.models.reading import BookStamp, BookTag, Category, ReadingEvent, Tag
from app.models.sync import UserPreference
from app.storage.local import AttachmentStorage

BACKUP_FORMAT = "little-library-backup"
BACKUP_VERSION = 6
MAX_ENTRY_BYTES = 60 * 1024 * 1024
MAX_TOTAL_BYTES = 120 * 1024 * 1024
MAX_ENTRIES = 4000
DATA_ARRAYS = (
    "books", "categories", "tags", "book_tags", "book_stamps", "reading_events",
    "cover_images", "notebook_entries", "notebook_attachments",
)
FILE_NAME = re.compile(r"^(covers|files)/[0-9a-f-]{36}$", re.IGNORECASE)


def _iso(value: Any) -> datetime:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return datetime.now()


def _jsonable(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, bytes):
        return value.hex()
    return value


def export_backup(session: Session, storage: AttachmentStorage) -> bytes:
    tables = {
        "books": Book,
        "categories": Category,
        "tags": Tag,
        "book_tags": BookTag,
        "book_stamps": BookStamp,
        "reading_events": ReadingEvent,
        "cover_images": CoverImage,
        "notebook_entries": NotebookEntry,
        "notebook_attachments": NotebookAttachment,
    }
    rows = {key: session.scalars(select(model)).all() for key, model in tables.items()}
    preferences = session.scalars(select(UserPreference)).all()
    files: dict[str, bytes] = {}
    data: dict[str, Any] = {}

    for key, items in rows.items():
        data[key] = [
            {column.name: _jsonable(getattr(item, column.name)) for column in tables[key].__table__.columns}
            for item in items
        ]

    data["cover_images"] = []
    for cover in rows["cover_images"]:
        path = f"covers/{cover.id}"
        files[path] = bytes(cover.data)
        data["cover_images"].append({
            "id": str(cover.id), "content_type": cover.content_type,
            "byte_size": cover.byte_size, "created_at": cover.created_at.isoformat(), "path": path,
        })
    data["notebook_attachments"] = []
    for attachment in rows["notebook_attachments"]:
        path = f"files/{attachment.id}"
        try:
            content = storage.read(attachment.storage_key)
        except OSError:
            content = b""
        files[path] = content
        data["notebook_attachments"].append({
            "id": str(attachment.id), "entry_id": str(attachment.entry_id), "book_id": str(attachment.book_id),
            "filename": attachment.filename, "content_type": attachment.content_type,
            "byte_size": len(content), "created_at": attachment.created_at.isoformat(), "path": path,
        })
    data["preferences"] = {item.key: item.value for item in preferences}

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path, content in files.items():
            archive.writestr(path, content)
        archive.writestr("backup.json", json.dumps({
            "format": BACKUP_FORMAT, "version": BACKUP_VERSION,
            "exported_at": datetime.now().isoformat(), "data": data,
        }, indent=2))
    return buffer.getvalue()


def parse_backup(raw: bytes) -> tuple[dict[str, Any], dict[str, bytes], dict[str, int]]:
    if len(raw) > MAX_TOTAL_BYTES:
        raise AppError("That backup file is larger than the maximum supported size.", 413)
    try:
        with zipfile.ZipFile(io.BytesIO(raw), "r") as archive:
            infos = archive.infolist()
            if len(infos) > MAX_ENTRIES or sum(info.file_size for info in infos) > MAX_TOTAL_BYTES:
                raise AppError("That backup archive is too large.", 413)
            for info in infos:
                if info.file_size > MAX_ENTRY_BYTES:
                    raise AppError("That backup archive contains a file that is too large.", 413)
                name = info.filename
                if name.startswith("/") or "\\" in name or ".." in name.split("/"):
                    raise AppError("That backup archive contains an unsafe file path.", 422)
            manifest = json.loads(archive.read("backup.json"))
            files = {info.filename: archive.read(info.filename) for info in infos if info.filename != "backup.json"}
    except (zipfile.BadZipFile, KeyError, RuntimeError):
        raise AppError("That file is not a valid Little Library ZIP backup.", 422)
    except json.JSONDecodeError:
        raise AppError("The backup manifest is not valid JSON.", 422)

    if not isinstance(manifest, dict) or manifest.get("format") != BACKUP_FORMAT or manifest.get("version") != BACKUP_VERSION:
        raise AppError("This file is not a The Little Library Version 6 backup.", 422)
    data = manifest.get("data")
    if not isinstance(data, dict):
        raise AppError("The backup manifest is missing its data section.", 422)
    for key in DATA_ARRAYS:
        if not isinstance(data.get(key), list):
            raise AppError(f"The backup is missing the \"{key}\" section.", 422)
    for name in files:
        if not FILE_NAME.match(name):
            raise AppError("The backup contains an unexpected file.", 422)
    for meta in data["cover_images"] + data["notebook_attachments"]:
        if not meta.get("path") or meta["path"] not in files:
            raise AppError("A file referenced by the backup is missing from the archive.", 422)

    summary = {
        "books": len(data["books"]),
        "categories": len(data["categories"]),
        "tags": len(data["tags"]),
        "stamps": len(data["book_stamps"]),
        "history_events": len(data["reading_events"]),
        "notebook_entries": len(data["notebook_entries"]),
        "notebook_attachments": len(data["notebook_attachments"]),
        "cover_images": len(data["cover_images"]),
        "preferences": len(data.get("preferences") or {}),
    }
    return data, files, summary


def restore_backup(session: Session, storage: AttachmentStorage, data: dict[str, Any], files: dict[str, bytes]) -> dict[str, int]:
    old_keys = list(session.scalars(select(NotebookAttachment.storage_key)).all())
    session.execute(text(
        "truncate table user_preferences, notebook_attachments, notebook_entries, reading_events, "
        "book_stamps, book_tags, books, cover_images, categories, tags cascade"
    ))
    session.add_all([Category(id=uuid.UUID(str(r["id"])), name=r["name"], slug=r["slug"], is_preset=bool(r["is_preset"]), created_at=_iso(r["created_at"])) for r in data["categories"]])
    session.add_all([Tag(id=uuid.UUID(str(r["id"])), name=r["name"], slug=r["slug"], created_at=_iso(r["created_at"])) for r in data["tags"]])
    session.add_all([
        Book(
            id=uuid.UUID(str(r["id"])), title=r["title"], subtitle=r.get("subtitle"), author=r["author"],
            description=r.get("description"), cover_image_url=r.get("cover_image_url"), isbn=r.get("isbn"),
            publisher=r.get("publisher"), publication_date=r.get("publication_date"),
            language=r.get("language"), genre=r.get("genre"), reading_status=r.get("reading_status", "unread"),
            source_provider=r.get("source_provider"), source_id=r.get("source_id"), source_url=r.get("source_url"),
            categories=r.get("categories"), current_page=r.get("current_page"), total_pages=r.get("total_pages"),
            reading_percentage=r.get("reading_percentage"), reading_start_date=r.get("reading_start_date"),
            last_reading_date=r.get("last_reading_date"), completion_date=r.get("completion_date"),
            revision=int(r.get("revision", 1)), created_at=_iso(r["created_at"]), updated_at=_iso(r["updated_at"]),
        )
        for r in data["books"]
    ])
    session.flush()
    session.add_all([
        CoverImage(id=uuid.UUID(str(r["id"])), content_type=r.get("content_type", "image/jpeg"),
                   byte_size=len(files[r["path"]]), data=files[r["path"]], created_at=_iso(r["created_at"]))
        for r in data["cover_images"]
    ])
    session.add_all([BookTag(book_id=uuid.UUID(str(r["book_id"])), tag_id=uuid.UUID(str(r["tag_id"]))) for r in data["book_tags"]])
    session.add_all([
        BookStamp(id=uuid.UUID(str(r["id"])), book_id=uuid.UUID(str(r["book_id"])), stamp_type=r["stamp_type"],
                  label=r["label"], stamp_date=r["stamp_date"], style=r.get("style", "wax"), created_at=_iso(r["created_at"]))
        for r in data["book_stamps"]
    ])
    session.add_all([
        ReadingEvent(id=uuid.UUID(str(r["id"])), book_id=uuid.UUID(str(r["book_id"])), event_type=r["event_type"],
                     from_status=r.get("from_status"), to_status=r.get("to_status"), detail=r.get("detail"),
                     event_date=r["event_date"], created_at=_iso(r["created_at"]))
        for r in data["reading_events"]
    ])
    session.add_all([
        NotebookEntry(id=uuid.UUID(str(r["id"])), book_id=uuid.UUID(str(r["book_id"])), title=r["title"],
                      content=r.get("content"), entry_type=r.get("entry_type", "note"), language=r.get("language"),
                      category=r.get("category"), tags=r.get("tags") or [], revision=int(r.get("revision", 1)),
                      created_at=_iso(r["created_at"]), updated_at=_iso(r["updated_at"]))
        for r in data["notebook_entries"]
    ])
    session.flush()
    session.add_all([
        NotebookAttachment(id=uuid.UUID(str(r["id"])), entry_id=uuid.UUID(str(r["entry_id"])),
                           book_id=uuid.UUID(str(r["book_id"])), filename=r["filename"],
                           content_type=r["content_type"], byte_size=len(files[r["path"]]),
                           storage_key=f"restored/{r['id']}", created_at=_iso(r["created_at"]))
        for r in data["notebook_attachments"]
    ])
    for key, value in (data.get("preferences") or {}).items():
        session.add(UserPreference(key=key, value=value, updated_at=datetime.now()))
    session.commit()

    for r in data["notebook_attachments"]:
        storage.save_at(f"restored/{r['id']}", files[r["path"]])
    for key in old_keys:
        try:
            storage.delete(key)
        except OSError:
            pass
    return {"books": len(data["books"]), "notebook_entries": len(data["notebook_entries"])}
