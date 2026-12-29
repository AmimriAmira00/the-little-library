"""Database connectivity, migrations and constraints."""

import pytest
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

from app.database.session import engine


def test_connects_to_postgresql():
    with engine.connect() as connection:
        assert connection.scalar(text("SELECT 1")) == 1
        assert "PostgreSQL" in connection.scalar(text("SELECT version()"))


def test_health_endpoint_reports_the_database(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "database": "ok"}


def test_migrations_create_the_schema():
    inspector = inspect(engine)
    assert {
        "books", "cover_images", "categories", "tags", "book_tags", "book_stamps",
        "reading_events", "sync_mutations", "user_preferences", "alembic_version",
    } <= set(inspector.get_table_names())

    columns = {column["name"] for column in inspector.get_columns("books")}
    assert columns == {
        "id", "title", "subtitle", "author", "description", "cover_image_url", "isbn", "publisher",
        "publication_date", "language", "genre", "reading_status", "created_at", "updated_at",
        "source_provider", "source_id", "source_url", "categories", "current_page", "total_pages",
        "reading_percentage", "reading_start_date", "last_reading_date", "completion_date",
        "revision",
    }
    indexes = {index["name"] for index in inspector.get_indexes("books")}
    assert "ix_books_reading_status" in indexes
    assert "uq_books_source_identity" in indexes


def test_models_match_the_migrations():
    """Autogenerate finds nothing to do, so the models and the migration agree."""
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext

    from app import models  # noqa: F401
    from app.database.base import Base

    with engine.connect() as connection:
        differences = compare_metadata(MigrationContext.configure(connection), Base.metadata)
    assert differences == []


@pytest.mark.parametrize(
    "statement",
    [
        "INSERT INTO books (title, author, reading_status) VALUES ('A Title', 'An Author', 'lost')",
        "INSERT INTO books (title, author) VALUES ('   ', 'An Author')",
        "INSERT INTO books (title, author) VALUES ('A Title', '')",
        "INSERT INTO books (author) VALUES ('An Author')",
    ],
)
def test_the_database_itself_rejects_invalid_rows(statement):
    with pytest.raises(IntegrityError):
        with engine.begin() as connection:
            connection.execute(text(statement))
