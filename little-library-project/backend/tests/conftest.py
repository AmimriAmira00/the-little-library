"""Test setup: a real PostgreSQL database, created from the Alembic migrations.

The tests never use SQLite or mocks. They run against a dedicated database
whose name ends in ``_test`` (by default the configured database name plus
``_test``; override with TEST_DATABASE_URL), which is rebuilt from the
migrations at the start of every run.
"""

import os
import shutil
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL, make_url

from app.core.config import Settings, normalise_database_url

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _resolve_test_url() -> URL:
    explicit = os.environ.get("TEST_DATABASE_URL")
    if explicit:
        return make_url(normalise_database_url(explicit))
    configured = make_url(os.environ.get("DATABASE_URL") or Settings().database_url)
    if (configured.database or "").endswith("_test"):
        return configured
    return configured.set(database=f"{configured.database}_test")


TEST_URL = _resolve_test_url()

# Must be set before the application (and its engine) is imported anywhere.
os.environ["DATABASE_URL"] = TEST_URL.render_as_string(hide_password=False)
TEST_STORAGE = BACKEND_DIR / ".test-notebook-uploads"
os.environ["NOTEBOOK_STORAGE_DIR"] = str(TEST_STORAGE)


@pytest.fixture(scope="session", autouse=True)
def _database() -> Iterator[None]:
    name = TEST_URL.database or ""
    if not name.endswith("_test"):
        pytest.exit(f'Refusing to run: the test database must have a name ending in "_test" (got "{name}").')

    admin = create_engine(TEST_URL.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as connection:
        exists = connection.scalar(text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": name})
        if not exists:
            connection.execute(text(f'CREATE DATABASE "{name}"'))
    admin.dispose()

    # Start from nothing so the run also proves the migrations build the schema.
    scratch = create_engine(TEST_URL)
    with scratch.begin() as connection:
        connection.execute(text("DROP SCHEMA IF EXISTS public CASCADE"))
        connection.execute(text("CREATE SCHEMA public"))
    scratch.dispose()

    from alembic import command
    from alembic.config import Config

    command.upgrade(Config(str(BACKEND_DIR / "alembic.ini")), "head")
    yield


@pytest.fixture(autouse=True)
def _empty_tables(_database: None) -> None:
    from app.database.session import engine

    with engine.begin() as connection:
        connection.execute(
            text(
                "TRUNCATE TABLE books, cover_images, notebook_entries, notebook_attachments, "
                "categories, tags, book_tags, book_stamps, reading_events, sync_mutations, user_preferences"
            )
        )
    shutil.rmtree(TEST_STORAGE, ignore_errors=True)


@pytest.fixture()
def client() -> Iterator[Any]:
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def make_book(client: Any) -> Callable[..., dict[str, Any]]:
    """Create a book through the API and return its JSON."""

    def _make(**overrides: Any) -> dict[str, Any]:
        payload = {"title": "The Test Volume", "author": "A. Tester", **overrides}
        response = client.post("/api/books", json=payload)
        assert response.status_code == 201, response.text
        return response.json()

    return _make
