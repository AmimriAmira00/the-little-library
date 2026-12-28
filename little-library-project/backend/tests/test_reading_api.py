"""Version 4 reading management: statuses, progress, vocabulary, history, stats and stamps."""

import base64
import uuid

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def _book_id(response):
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_all_four_statuses_move_books_between_shelves_without_inferred_dates(client, make_book):
    book = make_book(reading_status="unread")
    for status in ("reading", "read", "abandoned", "unread"):
        response = client.patch(f"/api/books/{book['id']}/status", json={"reading_status": status})
        assert response.status_code == 200, response.text
        assert response.json()["reading_status"] == status
        shelf = client.get("/api/books", params={"status": status}).json()
        assert book["id"] in [item["id"] for item in shelf["items"]]

    assert response.json()["reading_start_date"] is None
    assert response.json()["completion_date"] is None
    assert response.json()["reading_percentage"] is None
    assert client.patch(f"/api/books/{book['id']}/status", json={"reading_status": "lost"}).status_code == 422


def test_progress_is_optional_and_validated(client, make_book):
    book = make_book(reading_status="reading")
    response = client.patch(
        f"/api/books/{book['id']}/progress",
        json={
            "current_page": 50,
            "total_pages": 200,
            "reading_start_date": "2026-01-10",
            "last_reading_date": "2026-01-12",
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["reading_percentage"] == 25
    assert response.json()["reading_start_date"] == "2026-01-10"

    # Books without conventional pages can carry an explicit percentage instead.
    no_pages = client.patch(
        f"/api/books/{book['id']}/progress",
        json={"current_page": None, "total_pages": None, "reading_percentage": 60},
    )
    assert no_pages.status_code == 200
    assert no_pages.json()["current_page"] is None
    assert no_pages.json()["reading_percentage"] == 60

    for payload, field in (
        ({"current_page": 30, "total_pages": 20}, "current_page"),
        ({"reading_percentage": 120}, "reading_percentage"),
        ({"reading_start_date": "2026-02-30"}, "reading_start_date"),
    ):
        invalid = client.patch(f"/api/books/{book['id']}/progress", json=payload)
        assert invalid.status_code == 422
        assert field in [error["field"] for error in invalid.json()["errors"]]


def test_categories_are_preseeded_and_editable(client, make_book):
    initial = client.get("/api/categories").json()
    assert {"Fiction", "Fantasy", "Mystery", "History", "Science", "Programming", "Other"} <= {
        item["name"] for item in initial["items"]
    }
    assert all(item["is_preset"] for item in initial["items"])

    created = client.post("/api/categories", json={"name": "Local Study"})
    assert created.status_code == 201, created.text
    category = created.json()
    assert category["is_preset"] is False

    renamed = client.put(f"/api/categories/{category['id']}", json={"name": "Field Study"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Field Study"

    book = make_book(categories=["Fiction", "Field Study"])
    assert book["categories"] == ["Fiction", "Field Study"]
    assert book["id"] in [
        item["id"] for item in client.get("/api/books", params={"category": "Field Study"}).json()["items"]
    ]

    # Renaming keeps book category arrays in step.
    assert client.put(f"/api/categories/{category['id']}", json={"name": "Archived Study"}).status_code == 200
    assert client.get(f"/api/books/{book['id']}").json()["categories"] == ["Fiction", "Archived Study"]

    assert client.delete(f"/api/categories/{category['id']}").status_code == 200
    assert client.delete(f"/api/categories/{initial['items'][0]['id']}").status_code == 404


def test_tags_are_created_linked_and_filtered(client, make_book):
    created = client.post("/api/tags", json={"name": "ToStudy"})
    assert created.status_code == 201
    tag = created.json()

    book = make_book(tags=["Important", "ToStudy"])
    assert sorted(book["tags"]) == ["Important", "ToStudy"]
    filtered = client.get("/api/books", params={"tag": "ToStudy"}).json()
    assert [item["id"] for item in filtered["items"]] == [book["id"]]

    assert client.put(f"/api/tags/{tag['id']}", json={"name": "Studied"}).status_code == 200
    assert sorted(client.get(f"/api/books/{book['id']}").json()["tags"]) == ["Important", "Studied"]
    assert client.delete(f"/api/tags/{tag['id']}").status_code == 200


def test_search_and_sort_cover_all_fields(client, make_book):
    alpha = make_book(
        title="Alpha Volume",
        author="Zoe Writer",
        isbn="9780141439846",
        genre="Gothic",
        categories=["Fiction"],
        tags=["To study"],
        publication_date="1897",
    )
    beta = make_book(
        title="Beta Volume",
        author="Anna Author",
        genre="Science",
        categories=["Science"],
        tags=["Research"],
        publication_date="2001",
    )

    for needle in ("Alpha Volume", "Zoe Writer", "9780141439846", "Gothic", "Fiction", "To study"):
        result = client.get("/api/books", params={"q": needle}).json()
        assert [item["id"] for item in result["items"]] == [alpha["id"]], needle

    assert [item["id"] for item in client.get("/api/books", params={"q": "Volume", "sort": "title"}).json()["items"]] == [
        alpha["id"],
        beta["id"],
    ]
    assert [
        item["id"]
        for item in client.get("/api/books", params={"q": "Volume", "sort": "author"}).json()["items"]
    ] == [beta["id"], alpha["id"]]
    assert [
        item["id"]
        for item in client.get(
            "/api/books", params={"q": "Volume", "sort": "publication_date", "direction": "desc"}
        ).json()["items"]
    ] == [beta["id"], alpha["id"]]
    assert client.get("/api/books", params={"sort": "unknown"}).status_code == 422
    assert client.get("/api/books", params={"direction": "sideways"}).status_code == 422


def test_history_and_stats_derive_only_from_recorded_records(client, make_book):
    book = make_book(title="History Volume", genre="History", categories=["History"], tags=["Research"])
    client.patch(f"/api/books/{book['id']}/status", json={"reading_status": "reading"})
    client.patch(
        f"/api/books/{book['id']}/progress",
        json={"completion_date": "2026-03-15", "reading_percentage": 100},
    )
    client.patch(f"/api/books/{book['id']}/status", json={"reading_status": "read"})
    abandoned = make_book(title="Set Aside Volume", reading_status="abandoned")

    history = client.get("/api/history").json()
    events = [event for event in history["items"] if event["book_id"] == book["id"]]
    assert {"added", "status_changed", "reading_started", "progress_updated", "completed"} <= {
        event["event_type"] for event in events
    }
    assert history["summary"]["books_added"] >= 2
    assert history["summary"]["abandoned_events"] >= 1

    stats = client.get("/api/stats").json()
    assert stats["total_books"] == 2
    assert stats["read_books"] == 1
    assert stats["abandoned_books"] == 1
    assert {"name": "History", "count": 1} in stats["genre_distribution"]
    assert {"name": "History", "count": 1} in stats["category_distribution"]
    assert {"name": "Research", "count": 1} in stats["tag_distribution"]
    assert {"month": "2026-03", "count": 1} in stats["completed_over_time"]
    assert stats["books_with_completion_date"] == 1
    assert client.get(f"/api/books/{abandoned['id']}").json()["completion_date"] is None


def test_stamps_carry_dates_and_styles_and_can_be_removed(client, make_book):
    book = make_book()
    initial = client.get(f"/api/books/{book['id']}/stamps").json()
    assert any(stamp["stamp_type"] == "added" for stamp in initial["items"])

    created = client.post(
        f"/api/books/{book['id']}/stamps",
        json={
            "stamp_type": "favourite",
            "label": "A treasured volume",
            "stamp_date": "2026-04-01",
            "style": "ribbon",
        },
    )
    assert created.status_code == 201, created.text
    stamp = created.json()
    assert stamp["label"] == "A treasured volume"
    assert stamp["style"] == "ribbon"
    assert stamp["stamp_date"] == "2026-04-01"
    assert stamp["id"] in [item["id"] for item in client.get(f"/api/books/{book['id']}").json()["stamps"]]

    assert client.delete(f"/api/books/{book['id']}/stamps/{stamp['id']}").status_code == 204
    assert client.get(f"/api/books/{book['id']}/stamps").json()["total"] == initial["total"]
    assert (
        client.post(
            f"/api/books/{book['id']}/stamps", json={"stamp_type": "unknown", "style": "gold"}
        ).status_code
        == 422
    )


def test_notebook_entries_and_attachments_survive_every_status_change(client, make_book):
    book = make_book()
    entry = client.post(
        f"/api/books/{book['id']}/notebook",
        json={"title": "Margin notes", "content": "<p>Keep this safe.</p>", "tags": ["important"]},
    )
    assert entry.status_code == 201
    entry_id = entry.json()["id"]
    upload = client.post(
        f"/api/books/{book['id']}/notebook/{entry_id}/attachments",
        files={"file": ("diagram.png", PNG, "image/png")},
    )
    assert upload.status_code == 201, upload.text
    attachment = upload.json()

    for status in ("reading", "read", "abandoned", "unread", "reading"):
        assert client.patch(f"/api/books/{book['id']}/status", json={"reading_status": status}).status_code == 200

    notebook = client.get(f"/api/books/{book['id']}/notebook").json()
    assert notebook["total"] == 1
    assert notebook["items"][0]["title"] == "Margin notes"
    assert notebook["items"][0]["tags"] == ["important"]
    assert [item["id"] for item in notebook["items"][0]["attachments"]] == [attachment["id"]]
    downloaded = client.get(attachment["url"])
    assert downloaded.status_code == 200
    assert downloaded.content == PNG


def test_deleting_a_book_cascades_tags_stamps_and_events(client, make_book):
    book = make_book(tags=["Temporary"], categories=["Science"])
    client.patch(f"/api/books/{book['id']}/status", json={"reading_status": "read"})
    client.post(f"/api/books/{book['id']}/stamps", json={"stamp_type": "favourite"})

    assert client.delete(f"/api/books/{book['id']}").status_code == 204
    assert client.get(f"/api/books/{book['id']}").status_code == 404
    assert all(event["book_id"] != uuid.UUID(book["id"]) for event in client.get("/api/history").json()["items"])
    assert client.get("/api/stats").json()["total_books"] == 0
