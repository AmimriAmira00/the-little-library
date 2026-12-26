"""Uploading, serving and cleaning up cover images."""

import base64

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def _upload(client, data: bytes = TINY_PNG, name: str = "cover.png"):
    return client.post("/api/uploads/covers", files={"file": (name, data, "image/png")})


def test_upload_and_serve_a_cover(client):
    response = _upload(client)
    assert response.status_code == 201
    url = response.json()["url"]
    assert url.startswith("/api/uploads/covers/")

    served = client.get(url)
    assert served.status_code == 200
    assert served.headers["content-type"] == "image/png"
    assert served.content == TINY_PNG


def test_files_that_are_not_images_are_rejected(client):
    response = _upload(client, b"just some text", "notes.png")
    assert response.status_code == 415
    assert response.json() == {"detail": "Cover images must be JPEG, PNG, WebP or GIF files."}


def test_oversized_covers_are_rejected(client):
    response = _upload(client, TINY_PNG + b"\0" * (2 * 1024 * 1024))
    assert response.status_code == 413


def test_a_missing_file_is_rejected(client):
    response = client.post("/api/uploads/covers")
    assert response.status_code == 422
    assert response.json()["errors"] == [{"field": "file", "message": "Choose an image file to upload."}]


def test_unknown_and_malformed_cover_ids(client):
    unknown = client.get("/api/uploads/covers/00000000-0000-4000-8000-000000000000")
    assert unknown.status_code == 404

    malformed = client.get("/api/uploads/covers/not-a-uuid")
    assert malformed.status_code == 422
    assert malformed.json()["errors"] == [{"field": "cover_id", "message": "The cover identifier is not valid."}]


def test_an_uploaded_cover_is_removed_with_its_book(client, make_book):
    url = _upload(client).json()["url"]
    book = make_book(cover_image_url=url)
    assert book["cover_image_url"] == url

    assert client.delete(f"/api/books/{book['id']}").status_code == 204
    assert client.get(url).status_code == 404


def test_replacing_a_cover_removes_the_old_upload(client, make_book):
    old_url = _upload(client).json()["url"]
    book = make_book(cover_image_url=old_url)

    response = client.put(
        f"/api/books/{book['id']}",
        json={"title": book["title"], "author": book["author"], "cover_image_url": "https://example.org/new.jpg"},
    )
    assert response.status_code == 200
    assert client.get(old_url).status_code == 404
