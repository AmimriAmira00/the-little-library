# Database Schema and Migrations (Final — Version 7)

PostgreSQL is the single source of truth for both API hosts. FastAPI uses SQLAlchemy + Alembic; Next.js uses Drizzle over the same tables. **Use one schema tool per database** (`alembic upgrade head` or `npx drizzle-kit push`), never both on the same database.

## Tables

| Table | Purpose |
| --- | --- |
| `books` | Title, subtitle, author, description, ISBN, publisher, date, language, genre, cover URL, reading status, optional progress, categories (`jsonb`), tags, catalogue provenance (`source_provider`, `source_id`, `source_url`), `revision`, timestamps |
| `cover_images` | Original uploaded cover bytes (up to 2 MB) served via `/api/uploads/covers/{id}` |
| `book_tags` | Shared tag vocabulary joined to books |
| `book_stamps` | Wax stamps including canonical `favourite` (`stamp_type = 'favourite'`) |
| `categories`, `tags` | Shared vocabulary options |
| `reading_events` | Real status-change history (up to 500 returned) |
| `notebook_entries` | Per-book notes/quotes/ideas/code, sanitized HTML or verbatim code, category, tags, `revision`, timestamps |
| `notebook_attachments` | Original PNG/JPEG/WebP/TXT attachment metadata and storage key |
| `sync_mutations` | V6 idempotency ledger (`clientMutationId` → status + JSON body) |
| `user_preferences` | Generic key/value JSONB preferences (V6) and V7 normalized personalization keys |

Files beyond the 2 MB cover limit live on disk under `NOTEBOOK_STORAGE_DIR` (default `data/notebook-uploads`), with original bytes included in backup ZIPs.

## Migrations (Alembic)

Run from `backend/`: `python -m alembic upgrade head`

| Version | Adds |
| --- | --- |
| `0001` | Core books, covers, notebooks and attachments |
| `0002` | Reading management: statuses, stamps, progress, categories, tags, reading events |
| `0003` | Atmosphere/preferences foundations |
| `0004` | Reading history/stats refinements |
| `0005` | V6 `revision` columns, `sync_mutations`, `user_preferences` |
| `0007_v7_search_indexes.py` | `CREATE EXTENSION IF NOT EXISTS pg_trgm` and GIN trigram indexes: `ix_books_title_trgm`, `ix_books_author_trgm`, `ix_books_description_trgm`, `ix_notebook_entries_title_trgm`, `ix_notebook_entries_content_trgm`, `ix_notebook_attachments_filename_trgm` |

SQLAlchemy models declare matching `Index(..., postgresql_using="gin", postgresql_ops=...)` so Alembic autogenerate and pytest's clean `alembic upgrade head` stay consistent with migration `0007`.

## Why `pg_trgm` instead of a vector database

Unified search covers names, descriptions, categories, tags, notebook text, quotes, code snippets and attachment filenames. Trigram GIN indexes accelerate case-insensitive substring/`ILIKE` matching for this single-owner catalogue with no embedding pipeline, no external service and no invented results. Every search result is generated from a real database row and carries a link to its owning book (and notebook entry where applicable).

## Personalization storage

- Favourites are **canonical** in `book_stamps` (`stamp_type = 'favourite'`); `GET /api/personalization` derives `favourite_book_ids` from them so stamps and the Favourites filter never drift.
- `user_preferences.value` (JSONB) stores only validated non-secret keys: `shelf_order`, `saved_atmospheres`, `librarian_greeting`, `reading_preferences`, `ai_provider`, `ai_model`, `ai_enabled`.
- AI API keys (`AI_OPENAI_API_KEY`, `AI_ANTHROPIC_API_KEY`) are **never** stored in the database or sent to the browser; they exist only in server environment variables.
