# The Little Library — Version 6

A personal digital library that looks and behaves like an old walnut bookcase. Books stand on the
shelves spine-out, sorted by reading status; picking one up slides it off the shelf, shows its cover,
lets you turn it around to read the back, and lets you move it to another shelf.

Version 2 adds **Miss Beatrice Wren**, a pixel-art librarian at her desk inside the library, and a
complete automated book-management workflow built on Google Books and Open Library. She finds
matching editions, shows their covers and catalogue details, asks which one you mean and for
explicit confirmation before shelving or deleting, stores the chosen cover and provenance, prevents
duplicates, and animates the new volume onto the Unread shelf. Everything is rule-based: **no AI
model or paid API is required**, and all database operations go through the validated REST API.

Version 3 adds a **persistent personal notebook for every book**, opened from the book detail view.
It looks like a vintage journal on both desktop and mobile: rich text notes (TipTap), quotes, ideas,
syntax-highlighted code snippets that are never executed, image previews, and original PNG, JPEG,
WebP or TXT attachments. Entries carry categories and tags and can be filtered and searched within
that book. Unsaved writing is protected with a local draft and explicit discard/save prompts, and
deleting a book never silently destroys its notebook.

## Read this first: there are two ways to run it

The project was specified as **React + Vite** on the frontend and **FastAPI + SQLAlchemy + Alembic**
on the backend. It was built on a hosting platform that can only build and serve a **Next.js**
application, so the repository contains both:

| | Requested stack | Hosted-preview stack |
| --- | --- | --- |
| Frontend host | Vite (`frontend/`) | Next.js App Router (`src/app/`) |
| UI code | `frontend/src/` | the same `frontend/src/` |
| API | FastAPI (`backend/app/`) | Next.js route handlers (`src/app/api/`, `src/server/`) |
| ORM / migrations | SQLAlchemy / Alembic | Drizzle / `drizzle-kit push` |
| Tests | pytest (`backend/tests/`) | Vitest (`tests/`) |

Both stacks render the **same React application** and expose the **same REST contract** on the same
PostgreSQL tables, including all Version 2 catalogue and Version 3 notebook endpoints, so the UI
does not know which one it is talking to. The cost is that the API exists twice. Decide which one you are keeping later:

- **Leaving the platform:** delete `src/`, `tests/api`, `tests/integration`, `drizzle.config.json`,
  `next.config.ts` and the Next/Drizzle packages. What remains is the stack as specified.
- **Staying on the platform:** `backend/` and `frontend/vite.config.mts` cannot run in the hosted
  preview and can be deleted; the UI in `frontend/src/` stays.

## Prerequisites (Windows)

- Node.js 22 LTS (built and tested on 22; Vite 8 needs at least 20.19)
- Python 3.11 or newer (only for the FastAPI stack; tested on 3.11)
- Docker Desktop (for PostgreSQL)

All commands below are for **PowerShell**, run from the repository root unless stated otherwise.

## 1. Environment and database

```powershell
Copy-Item .env.example .env
docker compose up -d
npm install
```

`docker compose up -d` starts PostgreSQL 16 on port 5432 with a `little_library` database. The
defaults in `.env.example` match `docker-compose.yml`; see the comments in that file for every variable.
Version 2 adds an optional `GOOGLE_BOOKS_API_KEY` for higher Google Books rate limits; Open Library
needs no key. Version 3 adds an optional `NOTEBOOK_STORAGE_DIR` for the directory holding original
notebook attachments (default `data/notebook-uploads`).

## 2a. Run the requested stack (FastAPI + Vite)

Backend — first terminal:

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
alembic upgrade head
python -m scripts.seed
uvicorn app.main:app --reload --port 8000
```

If PowerShell refuses to run the activation script, run
`Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` first. `python -m scripts.seed` is
optional: it adds 27 sample books when the library is empty.

Frontend — second terminal, repository root:

```powershell
npx vite --config frontend/vite.config.mts
```

Open <http://localhost:5173>. The Vite dev server forwards `/api` to FastAPI on port 8000.
Interactive API documentation is at <http://localhost:8000/api/docs>.

Production build of the frontend: `npx vite build --config frontend/vite.config.mts` (output in
`frontend/dist`).

## 2b. Run the hosted-preview stack (Next.js)

```powershell
npx drizzle-kit push --dialect=postgresql --schema=./src/db/schema.ts --url=postgresql://postgres:postgres@localhost:5432/little_library
npx tsx scripts/seed.ts
npm run dev
```

Open <http://localhost:3000>. Skip the `drizzle-kit push` line if you already ran
`alembic upgrade head` on the same database: **use one schema tool per database**, since both create
the same tables. (`drizzle.config.json` is the hosting platform's own configuration and points at its
database, which is why the URL is passed explicitly here.)

## 3. Tests

```powershell
# Backend (FastAPI): pytest against a real PostgreSQL database
cd backend
.\.venv\Scripts\Activate.ps1
pytest
cd ..

# Frontend and Next.js API: Vitest
npm run typecheck
npx vitest run
```

- `pytest` creates and uses a separate database named after yours with `_test` appended
  (`little_library_test`), rebuilt from the Alembic migrations on every run. It refuses to run against
  a database whose name does not end in `_test`.
- `npx vitest run` covers the UI (jsdom), librarian intents, the Next.js API and a UI → API →
  PostgreSQL integration test. The database-backed suites use the database in `DATABASE_URL`, which
  must already have the tables (from either schema tool). They only create and delete their own
  uniquely named rows.
- `node scripts/api-smoke.mjs http://localhost:8000` (or `:3000`) checks the core book REST contract
  of a running server over HTTP.

## Talking to the librarian

Click **Talk to the Librarian** in the header. Miss Beatrice Wren stays inside the library alongside
the shelves; her desk shows her animated pixel-art sprite (idle, greeting, thinking, searching,
happy, confirming), a dialogue bubble, quick actions, a conversation log with loading states, and a
message box. Try:

- `I want to add a book.` → `Find The Picture of Dorian Gray` (or give a title directly)
- `Show me a book I already have.`
- `I want to delete a book.` → `Jane Eyre` (or `Delete Dracula`)
- `Cancel` (or `Cancel the current operation.`) at any point

She never adds or removes a book without your explicit choice and confirmation. If several editions
match, she shows their covers and facts (publisher, date, ISBN, language, categories, description
when available) and asks which one you meant; if a similar title or an already-shelved edition is
found, she asks which entry or offers to open the existing one. Missing provider information stays
blank rather than being invented. If a book has a notebook, she warns before deleting it and sends
you to the book detail view rather than destroying notes silently.

## Keeping a notebook

Open any book and choose **Open notebook**. Each book has its own journal, with a sidebar for
filtering by type (All notes, Notes, Quotes, Ideas, Code, Images, Other attachments), category, tag
or search text, and a reading/writing pane on the right (stacked on small screens).

- **Notes / quotes / ideas** use a TipTap rich-text editor with headings, bold, italic, bulleted and
  numbered lists, quotations and code blocks. Stored HTML is sanitized on both the server and the
  client; **Copy content** copies the plain text.
- **Code snippets** have a language picker, live syntax highlighting and verbatim copy-to-clipboard.
  Saved code is displayed as inert highlighted text and is never executed.
- **Attachments**: save an entry first, then attach PNG, JPEG, WebP or TXT originals up to 10 MB.
  File types are checked from their bytes; images show a preview and every file has **Open original**
  and **Download** links plus **Remove**.
- **Categories and tags** are free text with autocomplete/filter options built from the book's
  existing entries.
- **Unsaved writing** is kept in the browser's `localStorage` per book and can be restored after a
  reload. Closing or switching away from an unsaved entry asks whether to discard, save & continue,
  or keep writing.
- **Deletion protection**: deleting an entry states that the book itself stays in the library.
  Deleting a book that has a notebook first shows the number of entries and files that would be
  lost; the API refuses with HTTP 409 unless explicit confirmation is sent, then removes the book,
  entries, attachment rows and stored files in one transaction (file cleanup after commit).

See `docs/V3_COMPLETION.md` for the schema, storage architecture, endpoint list and test results.

## Project structure

```
.
├─ frontend/                    React + TypeScript + CSS + Framer Motion (framework-agnostic)
│  ├─ index.html                Vite entry
│  ├─ vite.config.mts
│  └─ src/
│     ├─ main.tsx               Vite mount point
│     ├─ pages/                 LibraryPage — composes the library screen and desk-to-shelf flight
│     ├─ components/
│     │  ├─ library/            LibraryLayout, LibraryHeader, BookcaseFrame, Bookshelf, ShelfSection, BookSpine
│     │  ├─ librarian/          LibrarianSprite, LibrarianDesk (character, dialogue, conversation)
│     │  ├─ book/               BookDetail, BookCover, BookBackCover, AddBookForm, DeleteConfirmation
│     │  ├─ notebook/           BookNotebook (journal UI, TipTap editor, code, uploads) (+ tests)
│     │  └─ ui/                 Modal, LoadingState, ErrorState, StatusSticker, StatusPicker, Ornaments
│     ├─ features/
│     │  ├─ books/              validation, shelf grouping, spine appearance, formatting (+ tests)
│     │  ├─ librarian/          intents, conversation helpers, pixel-art sprite sheet (+ tests)
│     │  └─ notebook/           shared validation, limits and attachment byte sniffing
│     ├─ hooks/                 useBooks (+ adoptBook), useLibrarian, useDialogBehavior
│     ├─ services/              config, httpClient, booksApi, catalogApi, librarianApi, notebookApi
│     ├─ styles/                tokens, base, library, bookshelf, book-detail, forms, librarian, notebook
│     └─ types/                 Book, CatalogEdition, NotebookEntry and API contract types
├─ backend/                     FastAPI + SQLAlchemy + Pydantic + Alembic
│  ├─ app/
│  │  ├─ api/                   routes (books, catalog, covers, notebook, uploads, health), router, deps
│  │  ├─ core/                  settings, error contract, normalization and notebook validation
│  │  ├─ database/              engine, session, declarative base
│  │  ├─ models/                Book, CoverImage, NotebookEntry, NotebookAttachment
│  │  ├─ repositories/          database operations
│  │  ├─ schemas/               Pydantic request/response models (book, catalog, notebook)
│  │  ├─ services/              book, cover, catalog_providers, catalog_service, notebook_service
│  │  └─ storage/               AttachmentStorage abstraction + LocalAttachmentStorage
│  ├─ alembic/                  migration environment and versions (0001, 0002, 0003)
│  ├─ scripts/seed.py           optional demo data
│  ├─ tests/                    pytest suite (including test_catalog.py, test_notebook.py)
│  └─ requirements.txt
├─ src/                         Next.js host for the hosted preview
│  ├─ app/                      layout, page (renders frontend/src), api/ route handlers
│  ├─ db/                       Drizzle schema and client
│  └─ server/                   books, covers, catalog, notebook, storage and http helpers
├─ tests/                       Vitest: api/, integration/, helpers/
├─ data/
│  ├─ sample-books.json         demo data shared by both seed scripts
│  └─ notebook-uploads/         original notebook attachments (override with NOTEBOOK_STORAGE_DIR)
├─ scripts/                     seed.ts (Next.js host), api-smoke.mjs (HTTP contract check)
├─ public/                      textures, hall image, favicon (served by both hosts)
├─ docs/ARCHITECTURE.md
├─ docker-compose.yml           PostgreSQL
└─ .env.example
```

There is one `package.json`, at the root, used by both the Vite and the Next.js host; `frontend/` has
no `node_modules` of its own. That keeps a single copy of React in the Next.js build.

## API

Both implementations serve the same contract under `/api`:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness and database connectivity |
| GET | `/api/books?status=` | List books, optionally by `unread`, `reading` or `read` → `{ items, total }` |
| POST | `/api/books` | Create a book → 201 |
| GET | `/api/books/search?q=` | Find local books by title, author or ISBN → `{ items, total }` |
| GET | `/api/books/{id}` | One book |
| PUT | `/api/books/{id}` | Replace a book's details |
| PATCH | `/api/books/{id}/status` | Change the reading status `{ "reading_status": "read" }` |
| DELETE | `/api/books/{id}` | Remove a book → 204; with notebook content returns 409 `{ detail, notebook_summary }` unless `confirm_notebook_deletion` is explicitly sent |
| GET | `/api/catalog/search?q=&provider=all\|google_books\|open_library&limit=12` | Search and normalise external catalogues → `{ query, editions, providers, warnings }` |
| POST | `/api/catalog/import` | Import a chosen `{ edition }` with metadata and cover → 201, or 409 with `duplicate` |
| POST | `/api/uploads/covers` | Upload a cover image (multipart `file`) → `{ url }` |
| GET | `/api/uploads/covers/{id}` | Serve an uploaded cover |
| GET | `/api/books/{id}/notebook?entry_type=&category=&tag=&q=` | List one book's notebook entries → `{ items, total }` |
| GET | `/api/books/{id}/notebook/summary` | Count entries and attachments → `{ entries, attachments }` |
| POST | `/api/books/{id}/notebook` | Create an entry → 201 |
| GET | `/api/books/{id}/notebook/{entryId}` | One entry with its attachments |
| PUT | `/api/books/{id}/notebook/{entryId}` | Replace an entry |
| DELETE | `/api/books/{id}/notebook/{entryId}` | Delete an entry (and its attachments) → 204; the book stays |
| POST | `/api/books/{id}/notebook/{entryId}/attachments` | Upload PNG, JPEG, WebP or TXT (multipart `file`) → 201 attachment |
| DELETE | `/api/books/{id}/notebook/{entryId}/attachments/{attachmentId}` | Remove an attachment → 204 |
| GET | `/api/uploads/notebook/{attachmentId}` | Serve an original attachment; `?download=true` forces a download |

Errors always have the shape `{ "detail": "...", "errors": [{ "field": "title", "message": "..." }] }`
(`errors` only for validation failures, status 422; 409 adds `duplicate` for catalogue imports or
`notebook_summary` for guarded book deletion; 413 / 415 for oversized or unsupported attachments).
Provider failures are reported with status 502 when no editions can be returned, or as `warnings`
when one provider succeeds and the other fails. Details are in `docs/ARCHITECTURE.md`.

## Known limitations

- The API is implemented twice (see the top of this file).
- Authentication is optional and off by default (`AUTH_ENABLED=false`). Enable it with
  `AUTH_PASSWORD_HASH` and `SESSION_SECRET` before exposing the library beyond localhost.
- Uploaded covers are stored in PostgreSQL (2 MB limit); notebook attachments are stored as original
  files under `data/notebook-uploads` (10 MB limit) behind the `AttachmentStorage` interface. Both
  are local to this machine and are not synchronised between devices.
- The librarian understands a fixed set of intents and phrases (rule-based, deterministic), not free-form
  language. A future AI model can be added without changing the structured operations.
- Google Books' shared unauthenticated quota can return HTTP 429; set `GOOGLE_BOOKS_API_KEY` to raise
  it. Open Library occasionally responds slowly; both providers time out after 15 seconds with an
  honest message and a retry button rather than inventing data.
- Provider descriptions are stored as received (HTML stripped), and may contain source-site markup or
  encoding artefacts. Missing fields stay empty; nothing is fabricated.
- Search, filtering and sorting are supported in the collection toolbar (Version 4); there is no
  server-side pagination beyond the 500-event history and 1000-book sync snapshot limits.
- Cover images given as web addresses are loaded from the remote site. If one cannot be loaded the
  cloth-bound cover is shown instead. Nine of the sample books point at covers.openlibrary.org.
- Notebook categories and tags are free-text fields on each entry, not normalized tables; filtering
  and search run inside one book's notebook only. Code snippets support a fixed set of languages
  (plain text, Python, JavaScript, TypeScript, SQL, HTML, CSS, JSON, Bash, Java, C#, C++, Go, Rust,
  Ruby, PHP, Markdown) with a client-side highlighter and are never executed.
- Unsaved notebook writing is protected by a browser `localStorage` draft for the current book.
  Saved notebooks sync across devices through the Version 6 offline engine.
- The test tools are listed under `dependencies` rather than `devDependencies` in `package.json`,
  because of how the hosting platform installs packages.

## Versions 4, 5 and 6

- **Version 4 — Reading management:** four manual-only reading statuses (`unread`, `reading`, `read`,
  `abandoned`), real-record history and statistics, optional progress, custom wax stamps, categories
  and tags as shared vocabulary. See `docs/V4_COMPLETION.md`.
- **Version 5 — Atmosphere and immersion:** four atmospheric themes scoped to `--atm-*` variables,
  optional Web Audio accents (off by default), reduced-motion and mobile guards. See
  `docs/V5_COMPLETION.md`.
- **Version 6 — Installable, offline-capable library:** PWA manifest and service worker, IndexedDB
  snapshot/notebook/blob cache with an idempotent outbox, optimistic-concurrency conflict resolution,
  validated ZIP backup/restore, optional single-owner authentication, and responsive/touch polish.
  See `docs/V6_COMPLETION.md` for installation, sync architecture, backup steps and test results.

## Reserved for later versions

Free-form AI librarian features (the current librarian is rule-based and deterministic).
`docs/ARCHITECTURE.md` describes the foundations and contracts.
