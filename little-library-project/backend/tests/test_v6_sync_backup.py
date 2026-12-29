"""Version 6 sync state, backup/restore and security tests for the FastAPI host."""

import io
import json
import zipfile

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.core.auth import create_session_token, hash_password, verify_password, verify_session_token
from app.core.config import Settings
from app.core.sync_guard import CSRF_HEADER, IDEMPOTENCY_HEADER
from app.services.backup_service import BACKUP_FORMAT, BACKUP_VERSION, export_backup, parse_backup, restore_backup


def test_consolidated_sync_state_and_preferences(client):
    book = client.post("/api/books", json={"title": "Sync Volume", "author": "A. Writer"}).json()
    client.post(
        f"/api/books/{book['id']}/notebook",
        json={"title": "Synced note", "content": "<p>Offline copy</p>", "entry_type": "note"},
    )
    client.put("/api/preferences", json={"atmosphere:camera": "warm"})

    assert client.get("/api/preferences").json() == {"atmosphere:camera": "warm"}

    state = client.get("/api/sync/state").json()
    assert state["books"][0]["id"] == book["id"]
    assert state["books"][0]["revision"] >= 1
    assert state["notebooks"][0]["bookId"] == book["id"]
    assert state["notebooks"][0]["entries"][0]["title"] == "Synced note"
    assert state["history"]["items"]
    assert state["stats"]["total_books"] == 1
    assert state["preferences"]["atmosphere:camera"] == "warm"


def test_backup_export_restore_and_validation(client, make_book):
    book = make_book(title="Backup Volume")
    entry = client.post(
        f"/api/books/{book['id']}/notebook",
        json={"title": "Attached note", "content": "<p>Keep this</p>", "entry_type": "note"},
    ).json()
    upload = client.post(
        f"/api/books/{book['id']}/notebook/{entry['id']}/attachments",
        files={"file": ("note.txt", b"original attachment bytes", "text/plain")},
    )
    assert upload.status_code == 201

    archive = client.get("/api/backup/export")
    assert archive.status_code == 200
    assert archive.headers["content-type"] == "application/zip"
    data, files, summary = parse_backup(archive.content)
    assert summary["books"] == 1
    assert summary["notebook_entries"] == 1
    assert summary["notebook_attachments"] == 1
    assert any(name.startswith("files/") for name in files)
    manifest = json.loads(zipfile.ZipFile(io.BytesIO(archive.content)).read("backup.json"))
    assert manifest["format"] == BACKUP_FORMAT
    assert manifest["version"] == BACKUP_VERSION

    # Invalid and incomplete files are rejected before anything is changed.
    assert client.post("/api/backup/restore", files={"file": ("bad.zip", b"not a zip", "application/zip")}).status_code == 422
    manifest["version"] = 5
    bad_version = io.BytesIO()
    with zipfile.ZipFile(bad_version, "w") as target:
        target.writestr("backup.json", json.dumps(manifest))
    assert client.post("/api/backup/restore", files={"file": ("old.zip", bad_version.getvalue(), "application/zip")}).status_code == 422

    # Validation succeeds, but replacement requires explicit confirmation.
    unconfirmed = client.post("/api/backup/restore", files={"file": ("backup.zip", archive.content, "application/zip")})
    assert unconfirmed.status_code == 200
    assert unconfirmed.json()["confirmation_required"] is True
    assert client.get(f"/api/books/{book['id']}").status_code == 200

    # After a change, confirmed restore brings the exact collection back.
    deleted = client.delete(f"/api/books/{book['id']}?confirm_notebook_deletion=true")
    assert deleted.status_code == 204
    assert client.get("/api/books").json()["total"] == 0
    confirmed = client.post(
        "/api/backup/restore",
        files={"file": ("backup.zip", archive.content, "application/zip")},
        data={"confirm": "true"},
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["ok"] is True
    assert client.get(f"/api/books/{book['id']}").status_code == 200
    assert client.get(f"/api/uploads/notebook/{data['notebook_attachments'][0]['id']}").status_code == 200


def test_password_hashing_and_settings_guard():
    stored = hash_password("shelf-secret")
    assert verify_password("shelf-secret", stored)
    assert not verify_password("another", stored)
    token, _ = create_session_token("secret", 120)
    assert verify_session_token("secret", token)
    assert not verify_session_token("wrong", token)
    with pytest.raises(PydanticValidationError):
        Settings(cors_origins="*")
    with pytest.raises(PydanticValidationError):
        Settings(auth_enabled=True, auth_password_hash="", session_secret="")


def test_auth_guard_idempotency_and_revision_conflict(client, make_book, monkeypatch):
    from app.core import config
    from app.main import app

    book = make_book(title="Guarded Volume")
    stale_revision = book["revision"]
    conflict = client.patch(
        f"/api/books/{book['id']}/status",
        json={"reading_status": "read"},
        headers={"X-Base-Revision": str(stale_revision + 5)},
    )
    assert conflict.status_code == 409
    assert conflict.json()["code"] == "sync_conflict"

    key = "fastapi-idem-test-key"
    first = client.post(
        "/api/books",
        json={"title": "Idempotent Volume", "author": "A."},
        headers={IDEMPOTENCY_HEADER: key},
    )
    assert first.status_code == 201
    replay = client.post(
        "/api/books",
        json={"title": "Idempotent Volume", "author": "A."},
        headers={IDEMPOTENCY_HEADER: key},
    )
    assert replay.status_code == 201
    assert replay.json()["id"] == first.json()["id"]

    # Turn on authentication via a fresh Settings instance and exercise the guard.
    monkeypatch.setenv("AUTH_ENABLED", "true")
    monkeypatch.setenv("AUTH_PASSWORD_HASH", hash_password("shelf-secret"))
    monkeypatch.setenv("SESSION_SECRET", "fastapi-test-secret")
    config.get_settings.cache_clear()
    try:
        assert client.get("/api/books").status_code == 401
        login = client.post("/api/auth/login", json={"password": "shelf-secret"})
        assert login.status_code == 200
        token = client.cookies.get("little_library_session")
        assert token and verify_session_token("fastapi-test-secret", token)
        assert client.get("/api/books").status_code == 200
        forbidden = client.post("/api/books", json={"title": "Blocked", "author": "A."})
        assert forbidden.status_code == 403
        allowed = client.post(
            "/api/books",
            json={"title": "Allowed", "author": "A."},
            headers={CSRF_HEADER: "1", "Origin": "http://testserver"},
        )
        assert allowed.status_code == 201
        assert client.post("/api/auth/logout", headers={CSRF_HEADER: "1"}).status_code == 200
        assert client.get("/api/books").status_code == 401
    finally:
        monkeypatch.delenv("AUTH_ENABLED")
        monkeypatch.delenv("AUTH_PASSWORD_HASH")
        monkeypatch.delenv("SESSION_SECRET")
        config.get_settings.cache_clear()
    assert app is not None
