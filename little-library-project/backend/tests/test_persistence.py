"""Books are stored in PostgreSQL, not in the application's memory."""

import psycopg
from fastapi.testclient import TestClient

from tests.conftest import TEST_URL


def test_books_survive_a_backend_restart(client, make_book):
    """Simulate a restart: drop every open connection and build a new application."""
    created = make_book(title="Kept Between Restarts", reading_status="reading")

    from app.database.session import engine
    from app.main import create_app

    engine.dispose()  # close every connection the running application holds

    with TestClient(create_app()) as restarted:
        response = restarted.get(f"/api/books/{created['id']}")
        listing = restarted.get("/api/books").json()

    assert response.status_code == 200
    assert response.json() == created
    assert [book["id"] for book in listing["items"]] == [created["id"]]


def test_books_are_visible_to_a_connection_outside_the_application(make_book):
    """A plain psycopg connection that shares nothing with SQLAlchemy sees the row."""
    created = make_book(title="Stored In PostgreSQL", author="P. Ersisted", reading_status="read")

    dsn = TEST_URL.set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(dsn) as connection:
        row = connection.execute(
            "SELECT title, author, reading_status FROM books WHERE id = %s", (created["id"],)
        ).fetchone()

    assert row == ("Stored In PostgreSQL", "P. Ersisted", "read")


def test_updates_and_deletions_are_persisted(client, make_book):
    kept = make_book(title="Kept")
    removed = make_book(title="Removed")
    client.patch(f"/api/books/{kept['id']}/status", json={"reading_status": "read"})
    client.delete(f"/api/books/{removed['id']}")

    dsn = TEST_URL.set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(dsn) as connection:
        rows = connection.execute("SELECT title, reading_status FROM books ORDER BY title").fetchall()

    assert rows == [("Kept", "read")]
