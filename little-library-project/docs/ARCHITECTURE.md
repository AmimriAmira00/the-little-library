# Architecture — The Little Library, Version 2

## Overview

```
Browser
  └─ React application (frontend/src)            pages → components → hooks → services
        │  fetch("/api/…")                         only services/ talks to the network
        ▼
REST API  (one contract, two implementations)
  ├─ FastAPI            backend/app      routes → services → repositories → SQLAlchemy
  └─ Next.js handlers   src/app/api      routes → services → repositories → Drizzle
        ▼                                       ↕  Google Books / Open Library (HTTPS)
PostgreSQL            tables: books, cover_images
```

The React application is plain client-side React with no framework imports. Two thin hosts mount it:
`frontend/src/main.tsx` (Vite) and `src/app/page.tsx` (Next.js). The API base address is the only
host-specific value and is resolved in `frontend/src/services/config.ts`.

Why two API implementations exist, and which to delete, is explained at the top of `README.md`.

## Backend layering

Both implementations follow the same three layers, and neither puts logic in route handlers.

| Layer | FastAPI | Next.js | Responsibility |
| --- | --- | --- | --- |
| Routes | `app/api/routes/*.py` | `src/app/api/**/route.ts` | Translate HTTP to a service call; choose status codes |
| Services | `app/services/*.py` | `src/server/**/**.service.ts` | Business rules: defaults, not-found, shelf on update, cover clean-up, catalogue search/import |
| Repositories | `app/repositories/*.py` | `src/server/**/**.repository.ts` | Queries only |
| Schemas | `app/schemas/book.py`, `app/schemas/catalog.py` (Pydantic) | `frontend/src/features/books/bookValidation.ts`, `catalogNormalization.ts` | Validation and normalisation |
| Errors | `app/core/errors.py` | `src/server/http/` | One error contract |

Validation rules and messages are identical on both sides: the TypeScript modules are shared by the
form and the Next.js API, and the Pydantic schemas mirror them. `scripts/api-smoke.mjs` runs the same
HTTP checks against either server.

### Error contract

```json
{ "detail": "Some of the details provided are not valid.",
  "errors": [{ "field": "title", "message": "A title is required." }] }
```

| Status | When |
| --- | --- |
| 201 / 200 / 204 | Created / read or updated / deleted |
| 404 | Unknown book or cover |
| 409 | Import would duplicate an existing book; response adds `duplicate` with the full book |
| 413 / 415 | Cover too large / not a JPEG, PNG, WebP or GIF (decided from the file's bytes) |
| 422 | Validation failure, malformed JSON, malformed id, unknown status filter or invalid provider |
| 502 | Every external catalogue failed; `detail` names the rate limit, timeout or outage |
| 500 | Unexpected error (logged; a generic message is returned) |

## Data model

`books`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` PK, `gen_random_uuid()` | |
| `title` | `varchar(300)` not null | CHECK: not blank |
| `subtitle` | `varchar(300)` | |
| `author` | `varchar(200)` not null | CHECK: not blank |
| `description` | `text` | up to 5,000 characters (validated) |
| `cover_image_url` | `varchar(2048)` | http(s) address, or `/api/uploads/covers/{id}` |
| `isbn` | `varchar(13)` | stored without hyphens; 10 or 13 digits |
| `publisher` | `varchar(200)` | |
| `publication_date` | `varchar(10)` | partial ISO date: `1890`, `1890-07` or `1890-07-01` |
| `language` | `varchar(64)` | |
| `genre` | `varchar(120)` | first catalogue category when imported |
| `categories` | `jsonb` (nullable) | up to 12 short category labels from the provider |
| `source_provider` | `varchar(32)` | `google_books` or `open_library` |
| `source_id` | `varchar(120)` | provider volume or work id |
| `source_url` | `varchar(2048)` | link to the catalogue entry |
| `reading_status` | `varchar(16)` not null, default `unread` | CHECK: `unread`, `reading`, `read`; indexed |
| `created_at`, `updated_at` | `timestamptz` not null | |

A partial unique index `uq_books_source_identity (source_provider, source_id) WHERE source_provider IS NOT NULL AND source_id IS NOT NULL` prevents importing the same catalogue identity twice. `cover_images`: `id uuid`, `content_type`, `byte_size`, `data bytea`, `created_at`. A cover is deleted when the last book pointing at it is deleted or given another cover.

Schema migrations: `backend/alembic/versions/0001_initial_schema.py` then
`0002_catalogue_metadata.py` for FastAPI; `src/db/schema.ts` pushed with `npx drizzle-kit push` for
Next.js. **Use one schema tool per database**, never both.

### Decisions made with later versions in mind

- **UUID keys.** Notebook entries, attachments, tags and reading history will reference books; ids can
  be generated on a device while offline and synchronised later without collisions.
- **`reading_status` is text with a CHECK constraint**, not a PostgreSQL enum, so adding a status is a
  one-line migration.
- **`publication_date` is a partial ISO date string.** Many books are only known by year, and Google
  Books and Open Library return exactly these three forms. It still sorts correctly as text.
- **The list endpoint returns `{ items, total }`** so pagination and search can be added without
  breaking clients. Version 2 added `/api/books/search` for local lookups without changing the list contract.
- **Provenance columns are nullable.** Hand-entered books remain untouched; imported books record
  provider, external id and source URL without coupling the book to a provider account.
- **No `user_id` yet.** Ownership will be a nullable foreign key added by migration, back-filled, then
  made mandatory; nothing in Version 2 assumes a single owner except the absence of the column.
- **Genre is free text and `categories` is a JSON array for now.** Categories and tags will become
  separate tables with a join table; these columns can seed them.
- **Covers are addressed by URL.** Moving them from PostgreSQL to object storage only changes
  `CoverService`; books keep storing an address.

Planned tables (not created): `notebook_entries (book_id → books)`, `attachments (entry_id →
notebook_entries)`, `tags` + `book_tags`, `reading_sessions (book_id → books)`, `users`, `library_settings`.

## Catalogue integration (Version 2)

`GET /api/catalog/search?q=...&provider=all|google_books|open_library&limit=12`

1. Both providers are queried concurrently (`googleapis.com/books/v1/volumes`,
   `openlibrary.org/search.json`). An optional `GOOGLE_BOOKS_API_KEY` is sent when configured.
2. Pure normalisers (`app/core/normalize.py` + `catalog_providers.py` in FastAPI;
   `catalogNormalization.ts` in Next.js) map each payload to one `CatalogEdition`: title, subtitle,
   author, description, cover URL, ISBN (10 or 13 compact digits), publisher, partial publication
   date, language name, categories, provider, external id and source URL. Missing values stay `null`;
   records without a title and author are skipped and counted in `warnings`.
3. Results are deduplicated by provider identity, ISBN or normalised title+author, then annotated
   with `already_in_library` / `existing_book_id` against the local `books` table.
4. Provider failures (429 rate limits, timeouts, 5xx, broken JSON) produce a `ProviderStatus` message.
   If at least one provider succeeds, editions come back with honest `warnings`; if all fail, the API
   returns 502 with the combined explanation. No data is invented and no first result is auto-added.

`POST /api/catalog/import` with `{ "edition": CatalogEdition }`

1. Enriches the chosen edition from the provider's detail endpoint (Google volume JSON, or Open
   Library work + editions JSON) and merges only values that are actually present.
2. Checks for duplicates by provider identity, ISBN, and — only when neither record has an ISBN —
   normalised title+author with a publication-year guard so distinct editions of a work can still be
   shelved. A match returns 409 with the existing book. The unique index guards concurrent imports.
3. Downloads and stores the cover in `cover_images` when possible; if the image fails, the remote
   URL is kept and the UI falls back to a cloth-bound cover.
4. Inserts a validated book on the `unread` shelf, always through `BookRepository`/`bookRepository`,
   never from the conversational layer.

`GET /api/books/search?q=...` searches the local collection by title, author or ISBN and powers
"show me a book I already have" and disambiguation before deletion.

## Frontend

- **`pages/LibraryPage`** owns screen state: which book is off the shelf, which dialog is open, the
  librarian desk, the flying-book placement and the passing notice. It contains no markup beyond composition.
- **`hooks/useBooks`** owns the collection. It always loads from the API and only ever stores what the
  server returned; there is no client-side persistence and no optimistic state. `adoptBook` adds an
  imported book returned by `/api/catalog/import`.
- **`services/`** is the only place `fetch` is called. Swapping in a query cache or an offline queue
  later touches this folder and `useBooks`, not the components.
- **`features/books/`** holds pure logic: validation, which shelf a book belongs on, and how a spine looks.
- **`features/librarian/`** holds the deterministic intent parser, conversation helpers and the inline
  SVG pixel-art sprite sheet. `hooks/useLibrarian` is a finite-state conversation controller
  (`idle`, `awaiting_add_query`, `awaiting_delete_query`, `searching`, `editions`, `confirm_add`,
  `confirm_delete`, `choosing_delete_match`, `error`) with a generation counter that cancels stale
  in-flight operations.
- **`components/librarian/`** renders Miss Beatrice Wren at her desk, her dialogue bubble and the
  conversation log with edition cards, book cards, confirmation prompts, loading state, error alerts
  and retry/cancel controls. Failed or cancelled operations never call a write endpoint.
- **`components/`** are presentational and receive data and callbacks through props.

### The librarian character and conversation

- **No AI model and no paid API.** `parseIntent` maps basic phrases ("I want to add a book", "Find
  <title>", "I want to delete a book", "Show me a book I already have", "Cancel", confirmations and
  greetings) to a small set of safe, predefined operations. The controller only calls the structured
  endpoints above; the AI can be added later as another intent layer in front of the same operations.
- **One reusable sprite sheet.** `spriteSheet.ts` builds a single inline SVG with six 4-frame rows
  (idle, greeting, thinking, searching, happy, confirming) depicting an elderly librarian with round
  glasses, a bun, a vintage cardigan and a book/ledger behind her desk. `LibrarianSprite` selects the
  row and frame count through CSS custom properties; `librarian.css` animates `background-position-x`
  with `steps(var(--sprite-frames), end)` so the same component works at any scale or mood.
- **Physical placement.** After confirmation, `/api/catalog/import` saves the book, the desk closes
  and `LibraryPage` animates a small cloth-bound volume from the desk's bounding box to the new
  spine (`[data-book-id="<id>"]`), then reveals and highlights the spine. With
  `prefers-reduced-motion` the flight is skipped.

### How the shelves work

- A spine's colour, height, width and tooling are derived from a hash of the book's id
  (`spineStyle.ts`), so a book always looks the same and nothing is random at render time.
- Titles are fitted for the smallest shelf: one line if it fits, otherwise a thicker book with two
  lines, otherwise the main title (before a colon) or a cut at a word with an ellipsis. The full title
  is always in the accessible name and on a hover/focus tag.
- Books wrap onto as many shelf boards as they need; the boards are a CSS background repeating at the
  row height (`bookshelf.css`), so the same markup works at every width. Below 720px spines are at
  least 40px wide so they can be tapped, the name plate scrolls away while the shelf tabs stay pinned,
  and the actions move to a bar at the bottom of the screen.
- Reading status is shown by a sticker that differs in shape as well as colour (plain red, ringed
  amber, ticked green), and a paper bookmark on books being read.

### Picking up a book

`BookDetail` measures where the 3D book will rest, mounts it at the position of the spine that was
clicked with its spine towards the viewer, and animates it to rest face-on (Framer Motion). Turning it
rotates it 180°. Closing finds the spine again — it may be on another shelf by then — scrolls it into
view if needed and flies the book back. With `prefers-reduced-motion` the flights and springs are skipped.

Dialogs share `useDialogBehavior`: focus moves in and is trapped, Escape closes the innermost dialog,
page scroll is locked and focus returns to where it was.

## Adding the remaining features

| Feature | Where it plugs in |
| --- | --- |
| AI conversation | Replace `parseIntent` behind `useLibrarian`; keep the same structured REST operations |
| Notebooks, quotes, snippets, attachments | New tables keyed by `book_id`; a new section in `BookDetail` |
| Categories and tags | New tables; `books.categories` can seed them; a filter in `useBooks` and the list endpoint |
| Reading statistics | `reading_sessions` table; status changes already go through one service method |
| Themes | `styles/tokens.css` holds every colour, texture and measurement as custom properties |
| PWA, offline, sync | `services/` and `useBooks` are the seam; UUID keys make offline creation safe |
