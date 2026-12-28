"""Creating, retrieving, updating, moving and deleting books through the API."""

import uuid
from datetime import datetime

UNKNOWN_ID = "00000000-0000-4000-8000-000000000000"


def _timestamp(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def test_create_book_with_defaults(client):
    response = client.post("/api/books", json={"title": "Dracula", "author": "Bram Stoker"})
    assert response.status_code == 201
    book = response.json()
    assert uuid.UUID(book["id"])
    assert book["title"] == "Dracula"
    assert book["author"] == "Bram Stoker"
    assert book["reading_status"] == "unread"
    assert book["subtitle"] is None and book["cover_image_url"] is None and book["isbn"] is None
    assert _timestamp(book["created_at"]) == _timestamp(book["updated_at"])


def test_create_book_stores_every_field_and_normalises_input(client):
    response = client.post(
        "/api/books",
        json={
            "title": "  Frankenstein  ",
            "subtitle": "Or, the Modern Prometheus",
            "author": " Mary Shelley ",
            "description": "Line one.\n\nLine two.",
            "cover_image_url": "https://example.org/cover.jpg",
            "isbn": "978-0-14-143947-1",
            "publisher": "Penguin Books",
            "publication_date": "1818-01",
            "language": "English",
            "genre": "   ",
            "reading_status": "reading",
            "unknown_field": "ignored",
        },
    )
    assert response.status_code == 201
    book = response.json()
    assert book["title"] == "Frankenstein"
    assert book["author"] == "Mary Shelley"
    assert book["subtitle"] == "Or, the Modern Prometheus"
    assert book["description"] == "Line one.\n\nLine two."
    assert book["isbn"] == "9780141439471"
    assert book["publication_date"] == "1818-01"
    assert book["genre"] is None
    assert book["reading_status"] == "reading"
    assert "unknown_field" not in book


def test_get_book(client, make_book):
    created = make_book(title="Jane Eyre", author="Charlotte Brontë")
    response = client.get(f"/api/books/{created['id']}")
    assert response.status_code == 200
    assert response.json() == created


def test_get_unknown_book_returns_404(client):
    response = client.get(f"/api/books/{UNKNOWN_ID}")
    assert response.status_code == 404
    assert response.json() == {"detail": "That book is not in the library."}


def test_list_books_in_the_order_they_were_added(client, make_book):
    first = make_book(title="First")
    second = make_book(title="Second")
    third = make_book(title="Third")

    # Version 4 defaults to newest first; ascending sort gives addition order.
    response = client.get("/api/books", params={"sort": "created_at", "direction": "asc"})
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 3
    assert [book["id"] for book in body["items"]] == [first["id"], second["id"], third["id"]]

    newest_first = client.get("/api/books").json()
    assert [book["id"] for book in newest_first["items"]] == [third["id"], second["id"], first["id"]]


def test_list_books_filtered_by_reading_status(client, make_book):
    unread = make_book(title="Unread", reading_status="unread")
    reading = make_book(title="Reading", reading_status="reading")
    read = make_book(title="Read", reading_status="read")

    for status, expected in (("unread", unread), ("reading", reading), ("read", read)):
        body = client.get("/api/books", params={"status": status}).json()
        assert [book["id"] for book in body["items"]] == [expected["id"]]
        assert body["total"] == 1


def test_update_book_replaces_details_and_keeps_its_shelf(client, make_book):
    created = make_book(title="Old Title", publisher="Old Press", reading_status="reading")

    response = client.put(
        f"/api/books/{created['id']}",
        json={"title": "New Title", "author": "B. Editor", "genre": "Essays"},
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["id"] == created["id"]
    assert updated["title"] == "New Title"
    assert updated["author"] == "B. Editor"
    assert updated["genre"] == "Essays"
    assert updated["publisher"] is None
    assert updated["reading_status"] == "reading"
    assert updated["created_at"] == created["created_at"]
    assert _timestamp(updated["updated_at"]) > _timestamp(created["updated_at"])

    assert client.get(f"/api/books/{created['id']}").json() == updated


def test_update_unknown_book_returns_404(client):
    response = client.put(f"/api/books/{UNKNOWN_ID}", json={"title": "x", "author": "y"})
    assert response.status_code == 404


def test_changing_reading_status_moves_the_book_between_shelves(client, make_book):
    created = make_book(reading_status="unread")

    response = client.patch(f"/api/books/{created['id']}/status", json={"reading_status": "read"})
    assert response.status_code == 200
    assert response.json()["reading_status"] == "read"

    unread = client.get("/api/books", params={"status": "unread"}).json()
    read = client.get("/api/books", params={"status": "read"}).json()
    assert unread["items"] == []
    assert [book["id"] for book in read["items"]] == [created["id"]]


def test_changing_status_of_unknown_book_returns_404(client):
    response = client.patch(f"/api/books/{UNKNOWN_ID}/status", json={"reading_status": "read"})
    assert response.status_code == 404


def test_delete_book(client, make_book):
    created = make_book()

    response = client.delete(f"/api/books/{created['id']}")
    assert response.status_code == 204
    assert response.content == b""

    assert client.get(f"/api/books/{created['id']}").status_code == 404
    assert client.delete(f"/api/books/{created['id']}").status_code == 404
    assert client.get("/api/books").json() == {"items": [], "total": 0}
