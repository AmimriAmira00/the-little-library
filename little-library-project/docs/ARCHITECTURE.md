# Architecture — The Little Library, Version 7 (Final)

## Overview

```
Browser
  └─ React application (frontend/src)            pages → components → hooks → services
        │  fetch("/api/…")                         only services/ talks to the network
        │  IndexedDB "little-library-v6"          offline cache + idempotent outbox
        │  service worker (public/sw.js)          network-first / stale-while-revalidate
        ▼
REST API  (one contract, two implementations)
  ├─ FastAPI            backend/app      routes → services → repositories → SQLAlchemy
  └─ Next.js handlers   src/app/api      routes → services → repositories → Drizzle
        ▼                                       ↕  Google Books / Open Library (HTTPS)
PostgreSQL            tables: see docs/DATABASE.md (including pg_trgm GIN search indexes)
   └─ AttachmentStorage (LocalAttachmentStorage) ──► data/notebook-uploads (original files)

Optional AI (server-side only):
  env API keys → ai/providers.ts | ai_provider.py → { reply, read-only tool proposal }
                                                    ↓ validated whitelist
                                    services/ + repositories/ (never called by AI directly)
```

The React application is client-side React with no framework imports. Two thin hosts mount it:
`frontend/src/main.tsx` (Vite) and `src/app/page.tsx` (Next.js). The API base address is the only
host-specific value and is resolved in `frontend/src/services/config.ts`.

Why two API implementations exist, and which to delete, is explained at the top of `README.md`.

## Backend layering

Both implementations follow the same layering, and neither puts business logic in route handlers.

| Layer | FastAPI | Next.js | Responsibility |
| --- | --- | --- | --- |
| Routes | `app/api/routes/*.py`, `api/router.py` | `src/app/api/**/route.ts` | Translate HTTP to a service call; auth/CSRF/guard checks; choose status codes |
| Services | `app/services/*.py` | `src/server/**/**.service.ts` | Business rules: validation, defaults, shelf on update, cover clean-up, catalogue search/import, notebooks, attachments, reading history/stats, unified search, AI interpretation, recommendations, personalization, backup/restore |
| Repositories | `app/repositories/*.py` | `src/server/**/**.repository.ts` | Queries only |
| Schemas / validation | `app/schemas/*.py`, `app/core/*_validation.py` | `frontend/src/features/**/*Validation.ts`, `frontend/src/types/*`, `frontend/src/features/personalization/preferences.ts` | Validation and normalisation; TypeScript modules shared by UI and Next.js API, mirrored by Pydantic |
| Storage | `app/storage/local.py` (`AttachmentStorage`) | `src/server/storage/storage.ts` | Original attachment bytes under opaque keys (no client filenames in paths) |
| Errors / guards | `app/core/errors.py`, `auth.py`, `sync_guard.py`, `middleware.py` | `src/server/http/`, `src/server/security/auth.ts` | One error contract, optional single-owner auth, CSRF/origin checks, idempotency and revision guards |

Validation rules and messages are identical on both sides: the TypeScript modules are shared by the
form/UI and the Next.js API, and the Pydantic schemas mirror them. `scripts/api-smoke.mjs` runs the
same HTTP checks against either server.

### Error contract

```json
{ "detail": "Some of the details provided are not valid.",
  "errors": [{ "field": "title", "message": "A title is required." }] }
```

| Status | When |
| --- | --- |
| 201 / 200 / 204 | Created / read or updated / deleted |
| 401 / 403 | Auth enabled and session missing/expired, invalid password, or disallowed Origin/CSRF header |
| 404 | Unknown book, cover, notebook entry or attachment |
| 409 | Duplicate catalogue identity (`duplicate`); deleting a book with a notebook without explicit confirmation (`notebook_summary`); stale `X-Base-Revision` (`code: "sync_conflict"`); restore without `confirm=true` (`confirmation_required`) |
| 413 / 415 | Cover > 2 MB or notebook attachment > 10 MB / unsupported type decided from file bytes |
| 422 | Validation failure, malformed JSON/id, unknown status filter/provider, invalid search query/limit, disallowed personalization key |
| 502 | Every external catalogue failed; `detail` names the rate limit, timeout or outage |
| 500 | Unexpected error (logged; a generic message is returned) |

## Data model and migrations

PostgreSQL is the single source of truth. See [`docs/DATABASE.md`](DATABASE.md) for the full table
and index list. Summary:

- `books` — title, subtitle, author, description, ISBN, publisher, partial ISO publication date,
  language, genre, `categories` (`jsonb`), `tags`, cover URL, reading status + optional progress,
  catalogue provenance, `revision`, timestamps. Partial unique index
  `uq_books_source_identity (source_provider, source_id)` prevents duplicate imports.
- `cover_images` — uploaded cover bytes (≤ 2 MB), garbage-collected when no book references them.
- `notebook_entries` / `notebook_attachments` — per-book journal with sanitized HTML, verbatim code,
  free-text category/tags, `revision`, and original attachment metadata (`storage_key`).
- `book_stamps`, `book_tags`, `categories`, `tags`, `reading_events` — Version 4 reading management.
  `book_stamps.stamp_type = 'favourite'` is the canonical source of favourites.
- `sync_mutations`, `user_preferences` — Version 6 idempotency ledger and JSONB preference store
  (also holds Version 7 personalization keys; never secrets).
- `pg_trgm` GIN indexes on books (title, author, description), notebook entries (title, content) and
  attachment filenames from migration `0007_v7_search_indexes.py` + matching SQLAlchemy declarations.

Alembic versions: `0001_create_books_and_cover_images.py`, `0002_catalogue_metadata.py`,
`0003_notebooks.py`, `0004_reading_management.py`, `0005_sync_and_preferences.py`,
`0007_v7_search_indexes.py`. Next.js uses `src/db/schema.ts` with `npx drizzle-kit push`.
**Use one schema tool per database**, never both.

### Notebook storage and safety

- `AttachmentStorage` (`save`, `read`, `delete`) is the seam between DB rows and bytes.
  `LocalAttachmentStorage` writes originals under `NOTEBOOK_STORAGE_DIR` (default
  `data/notebook-uploads`) at `YYYY/MM/<uuid><ext>` and rejects keys escaping that root.
- Upload checks size first, then sniffs type from bytes (PNG/JPEG/WebP magic bytes; strict UTF-8 +
  `.txt` name for TXT). The file is written before the DB row commits; if commit fails it is removed.
- Deleting an entry deletes its attachment rows in one transaction and files after commit; the book
  stays. Deleting a book with a notebook returns 409 with `notebook_summary` unless
  `confirm_notebook_deletion` is explicitly passed; on confirmation, book + entries + attachment rows
  are removed in one transaction followed by post-commit file cleanup.
- Stored note HTML is sanitized with `bleach` (FastAPI) and `sanitize-html` (Next.js/browser). Code
  entries are stored verbatim and rendered as inert highlighted text — never evaluated or executed.

## Catalogue integration (Version 2, unchanged in V7)

1. `GET /api/catalog/search?q=&provider=all|google_books|open_library&limit=12` queries both
   providers concurrently (`googleapis.com/books/v1/volumes`, `openlibrary.org/search.json`), with an
   optional `GOOGLE_BOOKS_API_KEY`.
2. Pure normalisers (`app/core/normalize.py` + `catalog_providers.py`; `catalogNormalization.ts`)
   map payloads to `CatalogEdition`, leaving missing values `null` and counting skipped records in
   `warnings`.
3. Results are deduplicated by provider identity, ISBN or normalised title+author and annotated with
   `already_in_library` / `existing_book_id`.
4. `POST /api/catalog/import` enriches the chosen edition from the detail endpoint, checks duplicates
   (provider identity, ISBN, or normalised title+author with publication-year guard), stores the cover
   in `cover_images` when possible (falling back to the remote URL), and inserts via the validated
   book service. Provider failures are honest 502s or `warnings`, never fabricated data.

## Reading management, atmosphere, offline and backup (V4–V6)

- **V4:** manual-only statuses (`unread`, `reading`, `read`, `abandoned`); status changes append
  `reading_events` and refresh `/api/stats`; progress, wax stamps, shared categories/tags.
- **V5:** four atmospheric themes scoped to `--atm-*` CSS variables; optional Web Audio accents off
  by default; reduced-motion and mobile guards.
- **V6:** PWA (`public/manifest.webmanifest`, `public/sw.js`, PNG icons); IndexedDB `little-library-v6`
  snapshot/notebook/blob caches and an outbox with stable `clientMutationId` → `Idempotency-Key`;
  `revision` + `X-Base-Revision` optimistic concurrency (`409 { code: "sync_conflict" }`);
  validated ZIP backup/restore (explicit `confirm=true` required); optional single-owner auth
  (`AUTH_ENABLED`, `AUTH_PASSWORD_HASH`, `SESSION_SECRET`, `X-Little-Library: 1` CSRF header,
  strict `CORS_ORIGINS`); `GET /api/sync/state` full snapshot.

## Version 7 — AI abstraction, conversation/tool separation, search, assistance, personalization

### 1. Optional AI provider abstraction (decoupled from DB and UI)

- `src/server/ai/providers.ts` and `backend/app/services/ai_provider.py` define a `Provider` protocol:
  `complete(message, context) -> AiCompletion { reply, tool, source, provider, model }`.
- `builtin` (deterministic, offline, default), `openai_compatible` (OpenAI/Ollama/LM Studio/OpenRouter
  via `/chat/completions`) and `anthropic` (Messages API). Keys come only from
  `AI_OPENAI_API_KEY` / `AI_ANTHROPIC_API_KEY` with optional base URL / model-list env vars.
- Providers receive only a sanitized prompt plus a read-only text context (titles, authors, statuses,
  custom greeting). They never access the database, storage or user secrets. JSON/tool validation
  strips anything outside the nine whitelisted read-only names and `{ query }` args; any
  provider/network/parse error falls back to deterministic `builtinInterpret` with an honest reply.
- Non-secret settings (`ai_provider`, `ai_model`, `ai_enabled`) live in `user_preferences` and are
  editable from **Personalize → Optional AI assistant** and the librarian desk.
- `POST /api/ai/interpret` is the only AI interpretation endpoint. It returns `{ reply, source,
  provider, model, tool }`; `tool` is `null` or one of:
  `find_book`, `find_local_books`, `show_reading`, `search_notes`, `recommend`, `related`,
  `suggest_categories`, `organize`, `delete_book_request`.

### 2. Conversation and tool execution are separate modules

```
user message
  ├─ parseIntent() [V1–V6 deterministic]      ─┐
  └─ assistantApi.interpret() [V7 optional AI] ─┴─► AiToolProposal (whitelisted, read-only)
                                                        │
                                   toolProposals.ts (intentToProposal / builtinInterpret)
                                                        ▼
                                   toolExecutor.ts (injected read-only ToolServices)
                                                        ▼
                                   ToolOutcome → useLibrarian → LibrarianDesk / existing confirmation UI
                                                        │
                              destructive action ───────┴──► identify → show details → explicit
                                                                 approval → validated REST service
```

- `frontend/src/features/librarian/intents.ts` parses V1–V6 intents and V7 reading-assistance
  intents (`currently_reading`, `notes`, `recommend`, `related`, `organize`, `categories`).
- `toolProposals.ts` defines `AI_TOOL_NAMES` and maps intents/fallback rules onto proposals.
- `toolExecutor.ts` accepts only `ToolServices` read methods (`listBooks`, `searchCatalogues`,
  `findLocalBooks`, `unifiedSearch`, `recommendations`, `suggestCategories`, `organize`). Unknown or
  mutating tool names return a safe message. `delete_book_request` only produces a
  `{ kind: 'local_books', action: 'delete' }` candidate list — never a delete call.
- `useLibrarian.ts` keeps the finite-state controller (generation counter cancelling stale work),
  personalized greeting, V7 outcome rendering and optional AI interpretation when `ai_enabled`.
  `LibrarianDesk.tsx` renders V7 cards, assistant chips, provider settings and the
  “AI-assisted interpretation” label when an external model replied.

### 3. Unified search (no vector database)

- `src/server/search/search.service.ts` and `backend/app/services/search_service.py` query real rows
  with `ILIKE` (escaped `%`/`_`) across nine kinds: `book`, `author`, `description`, `category`,
  `tag`, `note`, `quote`, `code`, `attachment`, backed by `pg_trgm` GIN indexes.
- Results include a snippet and a link to the owning book (and notebook entry where relevant),
  capped at 50 and deduplicated; `q <= 200` and `1 <= limit <= 50` else 422.
- `GET /api/search?q=&types=...&limit=50`; `UnifiedSearchPanel.tsx` renders grouped/filtered results
  and links back into the book/notebook UI. `searchApi.ts` falls back to `searchSnapshot()` over the
  IndexedDB snapshot/notebook cache when offline.

### 4. Personal reading assistance

- `src/server/ai/assistant.service.ts` and `backend/app/services/assistant_service.py` derive
  `recommendations`, `suggestCategories` and `organize` **only from real collection rows** (shared
  categories/authors/genres, favourites, reading status, uncategorised entries). They never invent
  titles or notes and return `is_recommendation: true`, `source: "collection"` and an explicit label:
  *“Suggestion based on your collection — not a catalogue record.”*
- `assistantApi.ts` provides cached offline fallbacks so assistant chips remain usable offline.

### 5. Personalization

- `frontend/src/features/personalization/preferences.ts` normalizes and validates the allowed keys:
  `shelf_order`, `saved_atmospheres`, `librarian_greeting`, `reading_preferences`,
  `ai_provider`, `ai_model`, `ai_enabled`. Secret-looking keys are ignored and never written.
- `src/server/preferences/personalization.service.ts` and `backend/app/services/personalization_service.py`
  read/write `user_preferences` and derive `favourite_book_ids` from `book_stamps` so favourites
  cannot drift from the canonical stamps.
- UI: `PersonalizationDialog.tsx`, `AiProviderSettings.tsx`, `usePersonalization.ts`,
  header ★ Favourites filter, book-detail favourite toggle, custom shelf order in `Bookshelf`,
  saved atmospheres, reading preferences/default status, and custom greeting.

## Frontend structure

- **`pages/LibraryPage`** owns screen state (open book, dialogs, librarian desk, flying-book
  placement, personalization) and composes the V7 search panel and personalization dialog.
- **`hooks/useBooks`** owns the collection from the API/IndexedDB snapshot; `useOfflineSync`
  replays outbox mutations; `usePersonalization` manages validated preferences.
- **`services/`** is the only place `fetch` is called (`booksApi`, `catalogApi`, `librarianApi`,
  `notebookApi`, `searchApi`, `assistantApi`, `httpClient`, `config`).
- **`features/`** holds pure logic: `books/` (validation, shelf grouping, spine style),
  `librarian/` (intents, conversation, `toolProposals`, `toolExecutor`, sprite sheet),
  `notebook/`, `personalization/`.
- **`components/`** are presentational and receive data/callbacks through props, including
  `search/UnifiedSearchPanel`, `personalization/*`, `librarian/LibrarianDesk`, `book/BookDetail`,
  `notebook/BookNotebook`, `atmosphere/*`, `sync/*`, `backup/*`, `auth/*`.
- **`styles/`** contains design tokens and per-feature CSS, including `v7.css`.

### Shelf and book-detail behaviour

- Spine colour, height, width and tooling are derived from a hash of the book id (`spineStyle.ts`),
  so a book always looks the same and nothing is random at render time. Books wrap onto as many
  shelf boards as needed; custom shelf order arranges books within their reading-status shelf.
- Status is shown by a shape-and-colour sticker (plain red, ringed amber, ticked green, crossed
  slate) plus a paper bookmark on books being read. Below 720px spines stay ≥ 40px wide, the name
  plate scrolls away while shelf tabs stay pinned, and actions move to a bottom bar.
- `BookDetail` animates the selected spine out into a 3D book (Framer Motion), rotates it 180° for
  the back cover, and flies it back to its current spine on close; `prefers-reduced-motion` skips
  flights and springs. Dialogs share `useDialogBehavior` (focus trap, Escape, scroll lock, restore).

## Key design decisions

- **UUID keys + `revision` + `clientMutationId`**: safe offline creation, idempotent mutation replay
  and optimistic-concurrency conflict detection.
- **Text `reading_status` with CHECK constraint**: adding a status is a one-line migration.
- **Partial ISO `publication_date`**: matches Google Books / Open Library (`1890`, `1890-07`,
  `1890-07-01`) and sorts correctly as text.
- **Nullable provenance columns**: hand-entered books remain untouched; imported books record
  provider, external id and source URL without coupling to a provider account.
- **URL-addressed covers + `AttachmentStorage`**: moving bytes to object storage changes only the
  service seam; tables and API contracts stay stable.
- **Trigram search, not embeddings**: no external embedding service or vector DB; every result is a
  real row with a link, matching the private single-owner scale.
- **AI behind a protocol + tool whitelist + separate executor**: models can be swapped from the app
  interface without touching DB repositories or frontend components, and cannot bypass validation,
  confirmation or the offline/online service boundary.
