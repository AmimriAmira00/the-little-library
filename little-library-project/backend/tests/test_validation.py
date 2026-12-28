"""Invalid requests are rejected with field-level messages."""

import pytest


def _errors(response) -> dict[str, str]:
    body = response.json()
    assert body["detail"] == "Some of the details provided are not valid."
    return {error["field"]: error["message"] for error in body["errors"]}


def test_title_and_author_are_required(client):
    response = client.post("/api/books", json={"subtitle": "Only a subtitle"})
    assert response.status_code == 422
    assert _errors(response) == {"title": "A title is required.", "author": "An author is required."}


def test_blank_title_and_author_are_rejected(client):
    response = client.post("/api/books", json={"title": "   ", "author": None})
    assert response.status_code == 422
    assert _errors(response) == {"title": "A title is required.", "author": "An author is required."}


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        ("title", "x" * 301, "The title must be 300 characters or fewer."),
        ("title", 42, "The title must be text."),
        ("isbn", "12345", "An ISBN has 10 or 13 digits (hyphens and spaces are fine)."),
        ("publication_date", "1890-13", "Use a year (1890), a year and month (1890-07) or a full date (1890-07-01)."),
        ("publication_date", "1890-02-30", "Use a year (1890), a year and month (1890-07) or a full date (1890-07-01)."),
        (
            "cover_image_url",
            "ftp://example.org/cover.jpg",
            "Enter a web address starting with http:// or https://, or upload an image instead.",
        ),
        ("reading_status", "lost", "Choose unread, reading, read or abandoned."),
    ],
)
def test_invalid_field_values_are_rejected(client, field, value, message):
    payload = {"title": "A Title", "author": "An Author", field: value}
    response = client.post("/api/books", json=payload)
    assert response.status_code == 422
    assert _errors(response) == {field: message}
    assert client.get("/api/books").json()["total"] == 0


@pytest.mark.parametrize("date", ["1890", "1890-07", "1890-07-01", "2024-02-29"])
def test_partial_publication_dates_are_accepted(client, date):
    response = client.post("/api/books", json={"title": "A Title", "author": "An Author", "publication_date": date})
    assert response.status_code == 201
    assert response.json()["publication_date"] == date


def test_malformed_json_is_rejected(client):
    response = client.post("/api/books", content='{"title": ', headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    assert _errors(response) == {"body": "The request body must be valid JSON."}


def test_non_object_body_is_rejected(client):
    response = client.post("/api/books", json=["a", "b"])
    assert response.status_code == 422
    assert "body" in _errors(response)


def test_malformed_book_id_is_rejected(client):
    response = client.get("/api/books/not-a-uuid")
    assert response.status_code == 422
    assert _errors(response) == {"book_id": "The book identifier is not valid."}


def test_unknown_status_filter_is_rejected(client):
    response = client.get("/api/books", params={"status": "lost"})
    assert response.status_code == 422
    assert _errors(response) == {"status": "Choose unread, reading, read or abandoned."}


@pytest.mark.parametrize("body", [{}, {"reading_status": "lost"}, {"reading_status": None}])
def test_invalid_status_changes_are_rejected(client, make_book, body):
    created = make_book(reading_status="reading")
    response = client.patch(f"/api/books/{created['id']}/status", json=body)
    assert response.status_code == 422
    assert _errors(response) == {"reading_status": "Choose unread, reading, read or abandoned."}
    assert client.get(f"/api/books/{created['id']}").json()["reading_status"] == "reading"


def test_invalid_update_leaves_the_book_unchanged(client, make_book):
    created = make_book(title="Untouched")
    response = client.put(f"/api/books/{created['id']}", json={"title": "", "author": "Someone"})
    assert response.status_code == 422
    assert client.get(f"/api/books/{created['id']}").json() == created
