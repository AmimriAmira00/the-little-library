# Architecture — The Little Library, Version 1

## Overview

```
Browser
  └─ React application (frontend/src)            pages → components → hooks → services
        │  fetch("/api/…")                         only services/ talks to the network
        ▼
REST API  (one contract, two implementations)
  ├─ FastAPI            backend/app      routes → services → repositories → SQLAlchemy
  └─ Next.js handlers   src/app/api      routes → services → repositories → Drizzle
        ▼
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
| Services | `app/services/*.py` | `src/server/**/**.service.ts` | Business rules: defaults, not-found, keeping the shelf on update, cover clean-up |
| Repositories | `app/repositories/*.py` | `src/server/**/**.repository.ts` | Queries only |
| Schemas | `app/schemas/book.py` (Pydantic) | `frontend/src/features/books/bookValidation.ts` | Validation and normalisation |
| Errors | `app/core/errors.py` | `src/server/http/` | One error contract |

Validation rules and messages are identical on both sides: the TypeScript module is shared by the
form and the Next.js API, and the Pydantic schema mirrors it. `scripts/api-smoke.mjs` runs the same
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
| 413 / 415 | Cover too large / not a JPEG, PNG, WebP or GIF (decided from the file's bytes) |
| 422 | Validation failure, malformed JSON, malformed id or unknown status filter |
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
| `genre` | `varchar(120)` | |
| `reading_status` | `varchar(16)` not null, default `unread` | CHECK: `unread`, `reading`, `read`; indexed |
| `created_at`, `updated_at` | `timestamptz` not null | |

`cover_images`: `id uuid`, `content_type`, `byte_size`, `data bytea`, `created_at`. A cover is deleted
when the last book pointing at it is deleted or given another cover.

### Decisions made with later versions in mind

- **UUID keys.** Notebook entries, attachments, tags and reading history will reference books; ids can
  be generated on a device while offline and synchronised later without collisions.
- **`reading_status` is text with a CHECK constraint**, not a PostgreSQL enum, so adding a status is a
  one-line migration.
- **`publication_date` is a partial ISO date string.** Many books are only known by year, and Google
  Books and Open Library return exactly these three forms. It still sorts correctly as text.
- **The list endpoint returns `{ items, total }`** so pagination and search can be added without
  breaking clients.
- **No `user_id` yet.** Ownership will be a nullable foreign key added by migration, back-filled, then
  made mandatory; nothing in Version 1 assumes a single owner except the absence of the column.
- **Genre is free text for now.** Categories and tags will be separate tables with a join table;
  the `genre` column can seed them.
- **Covers are addressed by URL.** Moving them from PostgreSQL to object storage only changes
  `CoverService`; books keep storing an address.

Planned tables (not created): `notebook_entries (book_id → books)`, `attachments (entry_id →
notebook_entries)`, `tags` + `book_tags`, `reading_sessions (book_id → books)`, `users`, `library_settings`.

## Frontend

- **`pages/LibraryPage`** owns screen state: which book is off the shelf, which dialog is open, the
  passing notice. It contains no markup beyond composition.
- **`hooks/useBooks`** owns the collection. It always loads from the API and only ever stores what the
  server returned; there is no client-side persistence and no optimistic state.
- **`services/`** is the only place `fetch` is called. Swapping in a query cache or an offline queue
  later touches this folder and `useBooks`, not the components.
- **`features/books/`** holds pure logic: validation, which shelf a book belongs on, and how a spine looks.
- **`components/`** are presentational and receive data and callbacks through props.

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

## Adding the Version 2 features

| Feature | Where it plugs in |
| --- | --- |
| Librarian character and chat | Replace `LibrarianNotice`; the header entry point and `onAddBook` flow stay |
| Metadata search (Google Books, Open Library) | New backend service + route; results feed `BookInput`, which already matches their fields |
| Notebooks, quotes, snippets, attachments | New tables keyed by `book_id`; a new section in `BookDetail` |
| Categories and tags | New tables; a filter in `useBooks` and the list endpoint |
| Reading statistics | `reading_sessions` table; status changes already go through one service method |
| Themes | `styles/tokens.css` holds every colour, texture and measurement as custom properties |
| PWA, offline, sync | `services/` and `useBooks` are the seam; UUID keys make offline creation safe |
