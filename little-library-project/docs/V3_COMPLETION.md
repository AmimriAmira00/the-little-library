# Version 3 — Personal Book Notebook: Completion Report

Version 3 adds a persistent, per-book notebook to The Little Library while preserving every Version 1
and Version 2 feature (shelves, 3D book detail, cover uploads, catalogue search/import, and the
rule-based Miss Beatrice Wren librarian). Both existing API implementations were extended in step over
the same PostgreSQL tables; no architecture was rebuilt and no duplicate database was introduced.

## 1. Database changes

Migration `backend/alembic/versions/0003_notebooks.py` (revision `0003`, revises `0002`) mirrors the
two new tables in `src/db/schema.ts`. Use **one schema tool per database**: `alembic upgrade head`
for FastAPI or `npx drizzle-kit push` for Next.js.

**`notebook_entries`**

| Column | Type | Purpose |
| --- | --- | --- |
| `id` | `uuid` PK, `gen_random_uuid()` | Stable entry identity |
| `book_id` | `uuid` FK → `books.id` `ON DELETE CASCADE` | Book association (indexed, plus `(book_id, entry_type)`) |
| `title` | `varchar(200)` NOT NULL, non-blank CHECK | Entry title |
| `content` | `text` | Sanitized HTML (note/quote/idea), plain code (code), or NULL |
| `entry_type` | `varchar(24)` NOT NULL, CHECK | `note`, `quote`, `idea`, `code`, `image`, `attachment` |
| `language` | `varchar(64)` | Programming language for code entries |
| `category` | `varchar(80)` | Free-text category, scoped to the book's notebook |
| `tags` | `jsonb` | Up to 12 unique short labels |
| `created_at`, `updated_at` | `timestamptz` NOT NULL | Creation and last modification dates |

**`notebook_attachments`**

| Column | Type | Purpose |
| --- | --- | --- |
| `id` | `uuid` PK, `gen_random_uuid()` | Attachment identity |
| `entry_id` | `uuid` FK → `notebook_entries.id` `ON DELETE CASCADE` | Parent entry (indexed) |
| `book_id` | `uuid` FK → `books.id` `ON DELETE CASCADE` | Book association (indexed) |
| `filename` | `varchar(255)` NOT NULL | Sanitized display/download filename, never a storage path |
| `content_type` | `varchar(100)` NOT NULL | Byte-sniffed `image/png`, `image/jpeg`, `image/webp`, `text/plain` |
| `byte_size` | `integer` NOT NULL | Original size (≤ 10 MB) |
| `storage_key` | `varchar(512)` NOT NULL | Opaque key in the storage backend, e.g. `2026/12/<uuid>.png` |
| `created_at` | `timestamptz` NOT NULL | Upload date |

Existing `books` and `cover_images` tables and all Version 1/2 columns are unchanged. Covers remain
in PostgreSQL `cover_images`; notebook originals do not go into the database.

## 2. Storage architecture

- `AttachmentStorage` (`backend/app/storage/local.py`, mirrored by `src/server/storage/storage.ts`)
  exposes `save(bytes, content_type) -> key`, `read(key) -> bytes`, `delete(key)`.
- `LocalAttachmentStorage` writes the **unmodified original bytes** under `NOTEBOOK_STORAGE_DIR`
  (default `data/notebook-uploads`) at `YYYY/MM/<uuid><ext>`. Path resolution rejects any key that
  escapes the configured root, and client filenames never take part in filesystem paths.
- Replacing local disk with a volume or object storage later requires a new `AttachmentStorage`
  implementation only: the database stores `storage_key` and no API contract changes.
- Upload rules: max 10 MB; type decided from bytes (PNG/JPEG/WebP magic bytes; TXT must have a `.txt`
  name, decode as strict UTF-8, and contain no NUL or binary control bytes). Empty files are 422,
  oversized files 413, unsupported/disguised files 415.
- Commit order: write file → insert row → commit; on DB failure roll back and delete the file. Deleting
  an entry or attachment deletes DB rows in one transaction and removes files after commit (failures
  are logged, never abort the DB cleanup).
- HTML sanitization: `bleach` (FastAPI) and `sanitize-html` (Next.js/browser) strip scripts, event
  handlers, unsafe URLs and unsupported tags/attributes. Code snippets are stored verbatim and
  rendered as inert highlighted text with `highlight.js/lib/core` (explicit language registration);
  saved or uploaded code is never executed.

## 3. API endpoints

Implemented identically in `backend/app/api/routes/` (FastAPI) and `src/app/api/` (Next.js):

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/books/{id}/notebook?entry_type=&category=&tag=&q=` | List/filter/search one book's entries → `{ items, total }` |
| GET | `/api/books/{id}/notebook/summary` | Count entries and attachments → `{ entries, attachments }` |
| POST | `/api/books/{id}/notebook` | Create an entry → 201 |
| GET | `/api/books/{id}/notebook/{entryId}` | Read one entry with its attachments |
| PUT | `/api/books/{id}/notebook/{entryId}` | Update an entry |
| DELETE | `/api/books/{id}/notebook/{entryId}` | Delete an entry (and its attachments), leaving the book intact → 204 |
| POST | `/api/books/{id}/notebook/{entryId}/attachments` | Upload multipart `file` → 201 `NotebookAttachment` |
| DELETE | `/api/books/{id}/notebook/{entryId}/attachments/{attachmentId}` | Remove an attachment → 204 |
| GET | `/api/uploads/notebook/{attachmentId}` | Serve original bytes inline; `?download=true` sends `Content-Disposition: attachment` |
| DELETE | `/api/books/{id}` | Unchanged for books without notebooks → 204; with notebook content returns 409 `{ detail, notebook_summary }` unless `confirm_notebook_deletion` is sent (JSON body or query flag), then deletes book + notebook in one transaction |

All Version 1 and Version 2 endpoints (`/api/health`, `/api/books*`, `/api/catalog/*`,
`/api/uploads/covers*`) remain intact.

## 4. Test results

Executed on the final code:

| Command | Result |
| --- | --- |
| `pytest -q` (in `backend/`) | **72 passed** (includes 10 V3 tests in `backend/tests/test_notebook.py`) |
| `npm run typecheck` | clean |
| `npx vitest run --reporter=dot` | **8 files, 82 passed** (includes 7 V3 API tests in `tests/api/notebook.api.test.ts`, 5 V3 UI tests in `frontend/src/components/notebook/BookNotebook.test.tsx`, and a new notebook-loss warning test in `frontend/src/pages/LibraryPage.test.tsx`) |

Coverage includes create/edit/delete notes, book association and isolation, HTML sanitization,
verbatim code storage and syntax highlighting/copy, PNG/JPEG/WebP/TXT upload, preview, download and
removal, invalid and oversized file rejection, filtering/search, persistence after a service restart,
and both deletion behaviours (entry deletion keeps the book; guarded book deletion requires explicit
confirmation and cleans up stored files).

Manual browser verification against the live FastAPI (`:8000`) + Vite (`:5173`) stack confirmed:
rich text formatting and saving, SQL syntax highlighting and verbatim copy, PNG/TXT upload with
byte-identical download, notebook count on the book detail view, explicit deletion warning with entry
and file counts, and storage cleanup after confirmed book removal (no console errors).

## 5. Setup instructions

```powershell
Copy-Item .env.example .env
docker compose up -d
npm install
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

In a second terminal at the repository root:

```powershell
npx vite --config frontend/vite.config.mts
```

Open <http://localhost:5173>, pick up any book, and choose **Open notebook**. Optional: set
`NOTEBOOK_STORAGE_DIR` in `.env` to place original attachments elsewhere. For the Next.js host, use
`npx drizzle-kit push` on the same database instead of `alembic upgrade head`, then `npm run dev`.
Full details are in `README.md`.

## 6. Known limitations

- The API is still implemented twice (FastAPI and Next.js route handlers) over the same tables; this
  follows the hosting constraints documented in `README.md`.
- Notebook categories and tags are free text on each entry, not normalized tables; search and filters
  operate within a single book's notebook.
- Attachment storage is local to the machine and has no cross-device sync; only the unsaved draft for
  the open book is kept in `localStorage` as a recovery safety net.
- Code highlighting covers a fixed set of 17 languages registered in the browser bundle; unknown
  languages are shown as plain text. Code is never executed.
- No accounts or authentication: the library has a single unauthenticated owner.
- External catalogue caveats from Version 2 still apply (Google Books shared-key 429, Open Library
  latency), but do not affect offline notebook features.
