"""Tests for personal book notebooks, attachments and safe deletion."""

import io
import uuid
from pathlib import Path
from typing import Any

import pytest

from app.core.config import get_settings

PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c6360000002000100ffff03000006000557bfabd40000000049454e44ae426082"
)
WEBP = b"RIFF" + (20).to_bytes(4, "little") + b"WEBPVP8 " + (12).to_bytes(4, "little") + b"\x00" * 12


def notebook_path(client: Any, book_id: str) -> str:
    return f"/api/books/{book_id}/notebook"


def post_entry(client: Any, book_id: str, **overrides: Any) -> dict[str, Any]:
    payload = {"title": "A quiet note", "content": "<p>Some thoughts.</p>", "entry_type": "note", **overrides}
    response = client.post(notebook_path(client, book_id), json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def upload(client: Any, book_id: str, entry_id: str, filename: str, data: bytes, content_type: str = "application/octet-stream") -> Any:
    return client.post(
        f"{notebook_path(client, book_id)}/{entry_id}/attachments",
        files={"file": (filename, io.BytesIO(data), content_type)},
    )


def test_create_edit_delete_a_note_without_touching_its_book(client: Any, make_book: Any) -> None:
    book = make_book(title="Jane Eyre")
    other = make_book(title="Dracula")
    entry = post_entry(
        client,
        book["id"],
        title="Chapter one",
        content="<p><strong>Gothic</strong> opening.</p>",
        category="Reading journal",
        tags=["gothic", "OpenClassics", "gothic"],
    )
    assert entry["book_id"] == book["id"]
    assert entry["entry_type"] == "note"
    assert entry["tags"] == ["gothic", "OpenClassics"]
    assert entry["category"] == "Reading journal"
    assert entry["created_at"] and entry["updated_at"]
    assert entry["attachments"] == []

    # A note on another book is not visible in this notebook.
    assert client.get(notebook_path(client, other["id"])).json()["total"] == 0
    assert client.get(f"{notebook_path(client, other['id'])}/{entry['id']}").status_code == 404

    edited = client.put(
        f"{notebook_path(client, book['id'])}/{entry['id']}",
        json={"title": "Chapter two", "content": "<h2>Revised</h2><ul><li>Item</li></ul>", "tags": ["revised"]},
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["title"] == "Chapter two"
    assert edited.json()["tags"] == ["revised"]
    assert edited.json()["entry_type"] == "note"

    removed = client.delete(f"{notebook_path(client, book['id'])}/{entry['id']}")
    assert removed.status_code == 204
    assert client.get(notebook_path(client, book["id"])).json()["total"] == 0
    # Deleting a note never removes the book.
    assert client.get(f"/api/books/{book['id']}").status_code == 200


def test_html_is_sanitised_and_code_is_stored_verbatim(client: Any, make_book: Any) -> None:
    book = make_book()
    note = post_entry(
        client,
        book["id"],
        content='<p>Hello <a href="https://example.org">link</a></p><script>alert(1)</script><img src=x onerror=alert(1)>',
    )
    assert "<script>" not in note["content"]
    assert "onerror" not in note["content"]
    assert '<a href="https://example.org">link</a>' in note["content"]

    code = post_entry(
        client,
        book["id"],
        title="Parser",
        entry_type="code",
        language="python",
        content="print('<script>not html</script>')\n",
    )
    assert code["entry_type"] == "code"
    assert code["language"] == "python"
    assert code["content"] == "print('<script>not html</script>')"

    bad = client.post(notebook_path(client, book["id"]), json={"title": "Oops", "entry_type": "code", "language": "csharp; DROP"})
    assert bad.status_code == 422
    assert bad.json()["errors"][0]["field"] == "language"


def test_image_and_txt_uploads_download_and_removal(client: Any, make_book: Any) -> None:
    book = make_book(title="The Picture of Dorian Gray")
    entry = post_entry(client, book["id"], title="Illustrations", entry_type="image")
    upload_response = upload(client, book["id"], entry["id"], "cover plate.png", PNG, "image/png")
    assert upload_response.status_code == 201, upload_response.text
    image = upload_response.json()
    assert image["content_type"] == "image/png"
    assert image["byte_size"] == len(PNG)
    assert image["url"] == f"/api/uploads/notebook/{image['id']}"

    served = client.get(image["url"])
    assert served.status_code == 200
    assert served.content == PNG
    assert served.headers["content-type"].startswith("image/png")
    assert "inline" in served.headers["content-disposition"]
    downloaded = client.get(image["url"], params={"download": "true"})
    assert "attachment" in downloaded.headers["content-disposition"]

    stored_files = list(Path(get_settings().notebook_storage_dir).rglob("*.*"))
    assert len(stored_files) == 1

    txt_entry = post_entry(client, book["id"], title="Reading list", entry_type="attachment")
    text_data = "Chapter notes\nLine two — café\n".encode("utf-8")
    text_upload = upload(client, book["id"], txt_entry["id"], "notes.txt", text_data, "text/plain")
    assert text_upload.status_code == 201, text_upload.text
    attachment = text_upload.json()
    assert attachment["content_type"] == "text/plain"
    served_text = client.get(attachment["url"])
    assert served_text.content == text_data
    assert "attachment" in served_text.headers["content-disposition"]
    assert served_text.headers["content-type"].startswith("text/plain")

    # The entry carries both original files.
    listed = client.get(notebook_path(client, book["id"])).json()["items"]
    by_id = {item["id"]: item for item in listed}
    assert len(by_id[entry["id"]]["attachments"]) == 1
    assert len(by_id[txt_entry["id"]]["attachments"]) == 1

    removed = client.delete(f"{notebook_path(client, book['id'])}/{entry['id']}/attachments/{image['id']}")
    assert removed.status_code == 204
    assert client.get(image["url"]).status_code == 404
    assert len(list(Path(get_settings().notebook_storage_dir).rglob("*.*"))) == 1

    # Deleting the entry removes any remaining files too.
    assert client.delete(f"{notebook_path(client, book['id'])}/{txt_entry['id']}").status_code == 204
    assert client.get(attachment["url"]).status_code == 404
    assert list(Path(get_settings().notebook_storage_dir).rglob("*.*")) == []


@pytest.mark.parametrize(
    "filename,data",
    [
        ("malware.exe", b"MZ\x90\x00"),
        ("report.pdf", b"%PDF-1.4\n"),
        ("binary.txt", b"hello\x00world"),
        ("latin1.txt", b"caf\xe9"),
        ("empty.txt", b""),
    ],
)
def test_invalid_attachments_are_rejected(client: Any, make_book: Any, filename: str, data: bytes) -> None:
    book = make_book()
    entry = post_entry(client, book["id"], title="Files")
    response = upload(client, book["id"], entry["id"], filename, data)
    assert response.status_code in (415, 422)
    assert client.get(notebook_path(client, book["id"])).json()["items"][0]["attachments"] == []


def test_oversized_attachment_is_rejected(client: Any, make_book: Any) -> None:
    book = make_book()
    entry = post_entry(client, book["id"], title="Too large")
    response = upload(client, book["id"], entry["id"], "huge.txt", b"a" * (10 * 1024 * 1024 + 1))
    assert response.status_code == 413


def test_filtering_and_search_within_one_book(client: Any, make_book: Any) -> None:
    book = make_book()
    other = make_book()
    post_entry(client, book["id"], title="Opening lines", entry_type="quote", category="Style", tags=["quotes"])
    post_entry(client, book["id"], title="A solver in SQL", entry_type="code", language="sql", category="Technical", tags=["code"])
    idea = post_entry(client, book["id"], title="Ending idea", entry_type="idea", content="<p>A twist</p>")
    upload(client, book["id"], idea["id"], "diagram.webp", WEBP)
    post_entry(client, other["id"], title="Different book", entry_type="quote")

    path = notebook_path(client, book["id"])
    assert client.get(path, params={"entry_type": "quote"}).json()["total"] == 1
    assert client.get(path, params={"category": "Technical"}).json()["items"][0]["entry_type"] == "code"
    assert client.get(path, params={"tag": "quotes"}).json()["items"][0]["title"] == "Opening lines"
    assert client.get(path, params={"q": "solver"}).json()["total"] == 1
    assert client.get(path, params={"q": "diagram.webp"}).json()["items"][0]["id"] == idea["id"]
    assert client.get(path).json()["total"] == 3
    assert client.get(path, params={"entry_type": "unknown"}).status_code == 422


def test_deleting_a_book_requires_explicit_confirmation_of_notebook_loss(client: Any, make_book: Any) -> None:
    book = make_book(title="Annotated volumes")
    plain = make_book(title="Plain volume")
    entry = post_entry(client, book["id"], title="Margin notes", content="<p>Keep me?</p>")
    upload(client, book["id"], entry["id"], "plate.png", PNG)
    stored = list(Path(get_settings().notebook_storage_dir).rglob("*.*"))
    assert len(stored) == 1

    blocked = client.delete(f"/api/books/{book['id']}")
    assert blocked.status_code == 409
    assert blocked.json()["notebook_summary"] == {"entries": 1, "attachments": 1}
    assert client.get(f"/api/books/{book['id']}").status_code == 200

    # A book with no notebook keeps the original V1 DELETE contract.
    assert client.delete(f"/api/books/{plain['id']}").status_code == 204

    confirmed = client.request("DELETE", f"/api/books/{book['id']}", json={"confirm_notebook_deletion": True})
    assert confirmed.status_code == 204
    assert client.get(f"/api/books/{book['id']}").status_code == 404
    assert stored[0].exists() is False
    assert client.get("/api/books").json()["total"] == 0


def test_notebook_entries_and_files_survive_a_backend_restart(client: Any, make_book: Any) -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    book = make_book(title="Persistent journal")
    entry = post_entry(client, book["id"], title="First entry", content="<p>Saved on disk</p>")
    upload_response = upload(client, book["id"], entry["id"], "kept.txt", b"original bytes\n")
    assert upload_response.status_code == 201
    url = upload_response.json()["url"]

    with TestClient(app) as restarted:
        items = restarted.get(notebook_path(client, book["id"])).json()["items"]
        assert len(items) == 1
        assert items[0]["title"] == "First entry"
        assert items[0]["attachments"][0]["filename"] == "kept.txt"
        assert restarted.get(url).content == b"original bytes\n"


def test_malformed_identifiers_are_rejected(client: Any, make_book: Any) -> None:
    book = make_book()
    bad_book = client.get("/api/books/not-a-uuid/notebook")
    assert bad_book.status_code == 422
    bad_entry = client.get(f"{notebook_path(client, book['id'])}/{uuid.uuid4()}")
    assert bad_entry.status_code == 404
