# API Reference (Final — Version 7)

Both hosts implement the same REST contract under `/api`: **Next.js App Router** (`src/app/api/*`, `src/server/*`) and **FastAPI** (`backend/app/*`). All data lives in the same PostgreSQL tables. Errors use `{ "detail": "...", "errors": [{ "field", "message" }] }` with `422` for validation failures; protected operations may also return `401`, `403`, `409`, `413`, `415`, `422` or `502`.

## Common headers (Version 6+)

| Header | When | Purpose |
| --- | --- | --- |
| `X-Little-Library: 1` | Mutating requests when optional auth is enabled and using cookie auth | CSRF guard (bearer tokens are accepted for non-browser clients) |
| `Idempotency-Key: <uuid>` | Offline outbox mutations | Replays stored response for the same key (`sync_mutations`) |
| `X-Base-Revision: <n>` | Book/notebook-entry updates | Optimistic concurrency; mismatch returns `409 { code: "sync_conflict", resource, server }` |
| `Origin` | Cookie-authenticated requests | Checked against `CORS_ORIGINS` and self-origin; wildcard `*` is rejected |

## Core catalogue and librarian

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness and database connectivity |
| GET | `/api/books?q=&status=&category=&tag=&sort=&direction=` | List/filter/sort books → `{ items, total }` |
| POST | `/api/books` | Create a validated book → 201 |
| GET | `/api/books/search?q=&limit=` | Local book lookup for librarian showing/disambiguation |
| GET | `/api/books/{id}` | Book with stamps, history metadata and revision |
| PUT | `/api/books/{id}` | Replace book details |
| PATCH | `/api/books/{id}/status` | `{ "reading_status": "unread" \| "reading" \| "read" \| "abandoned" }` |
| PATCH | `/api/books/{id}/progress` | Optional reading progress |
| DELETE | `/api/books/{id}` | Remove a book → 204; returns `409 { detail, notebook_summary }` unless `confirm_notebook_deletion` is explicitly sent |
| GET | `/api/catalog/search?q=&provider=all\|google_books\|open_library&limit=12` | Search external catalogues → `{ query, editions, providers, warnings }` |
| POST | `/api/catalog/import` | Import chosen `{ edition }` with provenance/cover → 201 or `409 { duplicate }` |
| POST | `/api/uploads/covers` | Upload cover (multipart `file`, 2 MB) → `{ url }` |
| GET | `/api/uploads/covers/{id}` | Serve uploaded cover |

## Notebooks and attachments

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/books/{id}/notebook?entry_type=&category=&tag=&q=` | List entries → `{ items, total }` |
| GET | `/api/books/{id}/notebook/summary` | `{ entries, attachments }` |
| POST | `/api/books/{id}/notebook` | Create note/quote/idea/code entry → 201 |
| GET | `/api/books/{id}/notebook/{entryId}` | Entry with attachments |
| PUT | `/api/books/{id}/notebook/{entryId}` | Replace entry |
| DELETE | `/api/books/{id}/notebook/{entryId}` | Delete entry (book remains) → 204 |
| POST | `/api/books/{id}/notebook/{entryId}/attachments` | Upload PNG/JPEG/WebP/TXT (10 MB) → 201 |
| DELETE | `/api/books/{id}/notebook/{entryId}/attachments/{attachmentId}` | Remove attachment → 204 |
| GET | `/api/uploads/notebook/{attachmentId}?download=true` | Serve original attachment |

## Reading management (Version 4+)

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/books/{id}/stamps` | Add wax stamp (`stamp_type`, `style`, `label`), including `favourite` |
| DELETE | `/api/books/{id}/stamps/{stampId}` | Remove stamp |
| GET/POST | `/api/categories`, `/api/categories/{id}` | Manage shared category vocabulary |
| GET/POST | `/api/tags`, `/api/tags/{id}` | Manage shared tag vocabulary |
| GET | `/api/history` | Real reading-status events (up to 500) |
| GET | `/api/stats` | Counts by status, categories, tags and recent activity |

## Offline sync, backup and auth (Version 6+)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/sync/state` | Consolidated snapshot (books, categories, tags, history, stats, notebooks, preferences) for IndexedDB hydration |
| GET | `/api/backup/export` | Download validated ZIP (`backup.json` + original covers and attachments) |
| POST | `/api/backup/restore?confirm=true` | Validate and restore a ZIP; without `confirm=true` returns `409 { confirmation_required: true, summary }` |
| GET | `/api/auth/session` | `{ enabled, authenticated }` |
| POST | `/api/auth/login` | `{ "password": "..." }` → sets HttpOnly SameSite=Lax session cookie |
| POST | `/api/auth/logout` | Clears session cookie |
| GET/PUT | `/api/preferences` | Generic key/value preferences (V6 compatibility) |

## Version 7 — unified search, optional AI, assistance and personalization

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/search?q=&types=book,author,description,category,tag,note,quote,code,attachment&limit=50` | Unified search with snippets and links to real books/notebook entries; `q <= 200`, `1 <= limit <= 50` (422 otherwise) |
| GET | `/api/ai/providers` | Provider descriptors (no secrets), selected provider/model and `ai_enabled` |
| POST | `/api/ai/interpret` | `{ "message": "..." }` → `{ reply, source, provider, model, tool }`, where `tool` is `null` or a whitelisted read-only proposal |
| GET | `/api/assistant/recommendations?book_id=` | Real-collection recommendations with `is_recommendation: true` and explicit label |
| GET | `/api/assistant/suggest-categories?q=` | Existing category suggestions with the same recommendation label |
| GET | `/api/assistant/organize` | Concrete organisation opportunities from real records |
| GET/PUT | `/api/personalization` | Normalized `PersonalPreferences` (favourites derived from stamps; only validated non-secret keys accepted) |

### Whitelisted read-only AI tools

`find_book`, `find_local_books`, `show_reading`, `search_notes`, `recommend`, `related`, `suggest_categories`, `organize`, `delete_book_request`. `delete_book_request` only identifies candidate books for the existing explicit confirmation flow; it never deletes data.

Interactive FastAPI documentation is available at `http://localhost:8000/api/docs` when running the requested stack.
