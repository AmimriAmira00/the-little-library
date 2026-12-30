"""Version 7: unified search, optional AI abstraction, reading assistance and personalization."""

from typing import Any

from app.core.config import get_settings


def _book(client: Any, **overrides: Any) -> dict[str, Any]:
    payload = {"title": "The Memory Garden", "author": "Clara Vale", **overrides}
    response = client.post("/api/books", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def test_unified_search_covers_books_notes_quotes_code_and_attachments(client: Any, make_book: Any) -> None:
    book = make_book(
        title="The Memory Garden",
        author="Clara Vale",
        description="A quiet study of recollection.",
        categories=["Fiction"],
        tags=["memory"],
    )
    other = _book(client, title="Paper Lanterns", author="Clara Vale", description="A different story.")
    note = client.post(
        f"/api/books/{book['id']}/notebook",
        json={"title": "Notes on memory", "content": "The house smelled of rain.", "entry_type": "note"},
    )
    assert note.status_code == 201, note.text
    quote = client.post(
        f"/api/books/{book['id']}/notebook",
        json={"title": "A quote about memory", "content": "Time is a garden.", "entry_type": "quote"},
    )
    assert quote.status_code == 201, quote.text
    code = client.post(
        f"/api/books/{book['id']}/notebook",
        json={"title": "Memory snippet", "content": "print('remember')", "entry_type": "code"},
    )
    assert code.status_code == 201, code.text
    attachment = client.post(
        f"/api/books/{book['id']}/notebook/{note.json()['id']}/attachments",
        files={"file": ("memory-index.txt", b"memory index", "text/plain")},
    )
    assert attachment.status_code == 201, attachment.text

    response = client.get("/api/search", params={"q": "memory"})
    assert response.status_code == 200, response.text
    body = response.json()
    kinds = {item["kind"] for item in body["results"]}
    assert {"book", "tag", "note", "quote", "code", "attachment"}.issubset(kinds)
    assert all(item["book_id"] == book["id"] and item["link"] for item in body["results"])

    author = client.get("/api/search", params={"q": "Clara Vale", "types": "author"})
    assert author.status_code == 200
    assert {item["book_id"] for item in author.json()["results"]} == {book["id"], other["id"]}

    assert client.get("/api/search", params={"q": "x" * 201}).status_code == 422
    assert client.get("/api/search", params={"q": "memory", "limit": 99}).status_code == 422


def test_ai_providers_and_read_only_interpretation(client: Any, make_book: Any) -> None:
    make_book(title="Dracula", author="Bram Stoker", reading_status="reading")
    providers = client.get("/api/ai/providers")
    assert providers.status_code == 200
    body = providers.json()
    assert {item["id"] for item in body["providers"]} == {"builtin", "openai_compatible", "anthropic"}
    assert body["selected_provider"] == "builtin"
    assert body["ai_enabled"] is False
    assert all("api_key" not in item for item in body["providers"])

    interpret = client.post("/api/ai/interpret", json={"message": "What am I currently reading?"})
    assert interpret.status_code == 200
    result = interpret.json()
    assert result["source"] == "builtin"
    assert result["tool"]["name"] == "show_reading"
    assert set(result["tool"]) == {"name", "args"}

    notes = client.post("/api/ai/interpret", json={"message": "Find notes about memory"})
    assert notes.json()["tool"]["name"] == "search_notes"
    assert client.post("/api/ai/interpret", json={"message": "   "}).status_code == 200
    assert client.post("/api/ai/interpret", json={"message": "   "}).json()["tool"] is None


def test_assistance_uses_only_real_collection_records(client: Any, make_book: Any) -> None:
    first = make_book(title="Gothic Castle", author="Mira Stone", categories=["Gothic"], reading_status="read")
    second = make_book(title="Gothic Letters", author="Mira Stone", categories=["Gothic"], reading_status="unread")
    make_book(title="Sea Charts", author="Alan Roe", categories=["Travel"], reading_status="unread")

    recs = client.get("/api/assistant/recommendations", params={"book_id": first["id"]})
    assert recs.status_code == 200
    body = recs.json()
    assert body["is_recommendation"] is True
    assert body["source"] == "collection"
    assert "not a catalogue record" in body["label"]
    assert body["items"][0]["book_id"] == second["id"]

    categories = client.get("/api/assistant/suggest-categories", params={"q": "Gothic Castle"})
    assert categories.json()["is_recommendation"] is True
    assert "Gothic" in categories.json()["items"]

    organize = client.get("/api/assistant/organize")
    assert organize.status_code == 200
    assert isinstance(organize.json()["suggestions"], list)


def test_personalization_accepts_only_validated_non_secret_keys(client: Any, make_book: Any) -> None:
    book = make_book(title="Favourite Volume")
    stamp = client.post(
        f"/api/books/{book['id']}/stamps",
        json={"stamp_type": "favourite", "style": "wax", "label": "Favourite"},
    )
    assert stamp.status_code == 201

    put = client.put(
        "/api/personalization",
        json={
            "librarian_greeting": "Welcome back, reader.",
            "shelf_order": [book["id"], book["id"]],
            "reading_preferences": {"annual_goal": 24, "default_status": "reading"},
            "saved_atmospheres": [
                {"id": "atm-1", "name": "Rainy", "atmosphere": "rainy-afternoon", "intensity": 0.8, "soundEnabled": True, "volume": 0.2}
            ],
            "ai_provider": "builtin",
            "ai_model": "builtin-v1",
            "ai_enabled": False,
            "ai_openai_api_key": "must-be-ignored",
        },
    )
    assert put.status_code == 200, put.text
    saved = put.json()
    assert saved["favourite_book_ids"] == [book["id"]]
    assert saved["shelf_order"] == [book["id"]]
    assert saved["librarian_greeting"] == "Welcome back, reader."
    assert saved["reading_preferences"]["annual_goal"] == 24
    assert saved["reading_preferences"]["default_status"] == "reading"
    assert saved["saved_atmospheres"][0]["atmosphere"] == "rainy-afternoon"
    assert "ai_openai_api_key" not in saved

    from app.models.sync import UserPreference

    from app.database.session import SessionLocal

    with SessionLocal() as db:
        assert db.get(UserPreference, "ai_openai_api_key") is None

    assert client.get("/api/personalization").json() == saved
    assert client.put("/api/personalization", json="not-an-object").status_code == 422
    assert get_settings().app_name
