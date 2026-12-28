# Version 4 — Reading Management: Completion Report

Version 4 adds four reading statuses with manual control, optional reading progress, editable categories
and reusable tags, truthful reading history and statistics, and decorative stamps. All Version 1–3
features (shelves, 3D book detail, cover uploads, catalogue search/import, librarian conversation, and
the per-book notebook with its attachments) remain intact. Both API implementations (Next.js + Drizzle
and FastAPI + SQLAlchemy/Alembic) were extended over the same PostgreSQL database; nothing was rebuilt.

## 1. Database changes

Migration `backend/alembic/versions/0004_reading_management.py` (revision `0004`, revises `0003`) mirrors
`src/db/schema.ts`. Apply with one schema tool per database: `alembic upgrade head` (FastAPI) or
`npx drizzle-kit push` (Next.js).

**Altered `books`** — the `reading_status` check now allows `unread`, `reading`, `read`, `abandoned`;
nullable optional columns `current_page`, `total_pages`, `reading_percentage`, `reading_start_date`,
`last_reading_date`, `completion_date` with non-negative / 0–100 checks. `reading_status` defaults to
`unread`; `categories` remains JSONB of category names on the book.

**New `categories`** — reusable preset/custom vocabulary (`id`, `name`, unique `slug`, `is_preset`,
`created_at`). On upgrade, the 10 preset categories plus any custom category names already used on
books are seeded idempotently.

**New `tags` and `book_tags`** — reusable tag vocabulary (`id`, `name`, unique `slug`, `created_at`)
and a many-to-many join with cascade deletes and an index on `tag_id`.

**New `book_stamps`** — decorative stamps (`book_id`, `stamp_type`, `label`, optional `stamp_date`,
`style` in `wax`/`ink`/`ribbon`, `created_at`), unique per `(book_id, stamp_type)`.

**New `reading_events`** — append-only log of real events (`event_type`, `from_status`, `to_status`,
`detail`, `event_date`, `created_at`) with indexes on `book_id` and `event_date`.

All `notebook_entries`, `notebook_attachments`, `cover_images`, and Version 1–3 columns are untouched.

## 2. API interfaces

**Next.js (`src/app/api/`)** — new endpoints alongside the extended `books` routes:

| Endpoint | Purpose |
| --- | --- |
| `GET/POST /api/categories`, `PATCH/DELETE /api/categories/[id]` | List/create, rename (updates book JSONB arrays), delete (detaches from books) |
| `GET/POST /api/tags`, `PATCH/DELETE /api/tags/[id]` | List/create, rename, delete (removes `book_tags` links) |
| `PATCH /api/books/[id]/status` | Manual status change; writes one `status_changed` event dated today |
| `PUT /api/books/[id]/progress` | Optional progress update (`current_page`, `total_pages`, `reading_percentage`, `reading_start_date`, `last_reading_date`, `completion_date`); writes `progress_updated` using `last_reading_date` when supplied, else today |
| `GET/POST /api/books/[id]/stamps`, `DELETE /api/books/[id]/stamps/[stampId]` | Decorative stamps and dates |
| `GET /api/history` | Real reading events only, newest first |
| `GET /api/stats` | Totals by status, completed over time, genre distribution, recently added, derived from DB records |

`GET /api/books` additionally supports `q` (title, author, ISBN, genre, categories, tags), `category`,
`tag`, `status`, and `sort`/`direction` (title, author, `created_at`, publication date, status,
`updated_at`) with whitelisted SQL column names.

**FastAPI (`backend/app/`)** — matching schema, validation, repository, service, and route modules
(`reading.py` models/schemas/validation, `reading_repository.py`, `book_service.py`, and routers for
`categories`, `tags`, `history`, `stats`, `stamps`, plus `/books/{id}/status` and `/books/{id}/progress`).
Constraint names use `op.f(...)` to match SQLAlchemy's naming convention.

## 3. Frontend interfaces

Shared contracts and rules live in `frontend/src/types/book.ts`, `frontend/src/types/reading.ts`,
`frontend/src/features/books/bookValidation.ts`, `frontend/src/features/books/shelves.ts`, and
`frontend/src/features/books/collection.ts`; both API stacks mirror their validation rules and messages.

- `booksApi.ts` / `useBooks.ts`: status, progress, stamp, category, tag, history, and stats calls.
- `LibraryHeader.tsx`: search, status/category/tag filters, sorting controls, four shelf counts.
- `AddBookForm.tsx`: multiple preset/custom categories and reusable tags.
- `BookDetail.tsx` + `ReadingProgressPanel.tsx` + `BookStamps.tsx`: manual status and optional
  progress editing (pages are never required), decorative stamps with optional dates and styles.
- `LibraryLedger.tsx` + `reading.css`: reading history and DB-consistent statistics;
  base.css/tokens.css gained `--sticker-abandoned` and `.sticker--abandoned`.

## 4. Data integrity invariants

- Status changes record **real events only**; they never fabricate `reading_start_date`,
  `completion_date`, `progress_updated`, or page numbers. Status-change events use today's date.
- Progress updates write `progress_updated` using `last_reading_date` when provided, otherwise today.
- A book's notebook entries and attachments are never modified by status, progress, category, tag,
  or stamp operations. Deletion still requires explicit notebook-deletion confirmation.
- History and statistics read only stored rows; no inferred completion dates or synthetic activity.
- Stamps are decorative: their optional dates and styles never drive status or statistics.

## 5. Test results

- `npx vitest run` — **11 files, 106 tests passed**, including:
  - `tests/api/reading.api.test.ts` (10 Next.js API tests against PostgreSQL),
  - `frontend/src/features/books/books.test.ts` (validation/status/progress/collections),
  - `frontend/src/pages/LibraryPage.test.tsx` (24 UI interaction tests, including V4 status/progress/
    categories/tags and notebook survival across status changes),
  - `tests/integration/library.real-api.test.tsx` and notebook/intents suites.
- `cd backend; python -m pytest -q` — **89 tests passed**, including `backend/tests/test_reading_api.py`
  covering FastAPI parity and notebook survival across all four statuses.
- `npm run typecheck` and `npm run build` — passed.

### Notebook survival verification

Both API test suites change a book through all four statuses (`unread` → `reading` → `read` →
`abandoned` → `read`) while a notebook entry with an attachment exists, then assert that the entry
body, metadata and attachment bytes remain readable and unchanged, and that no reading dates or page
counts were invented by the status transitions.

## 6. Known limitations

- Optional progress is intentionally permissive: a reader may set only percentage, only a date, or
  nothing at all; no page count is required to change status.
- Category renames update the book JSONB arrays plus the vocabulary row; tags are shared vocabulary,
  so renaming a tag affects every book using it.
- Both backends point at the same database but run as separate servers; choose one schema tool
  (`alembic upgrade head` **or** `npx drizzle-kit push`) for a given database.
- Reading history begins when Version 4 is adopted; earlier Version 1–3 activity is not backfilled.
