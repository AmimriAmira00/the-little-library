# The Little Library — Version 1

A personal digital library that looks and behaves like an old walnut bookcase. Books stand on the
shelves spine-out, sorted by reading status; picking one up slides it off the shelf, shows its cover,
lets you turn it around to read the back, and lets you move it to another shelf.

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
two PostgreSQL tables, so the UI does not know which one it is talking to. The cost is that the API
exists twice. Decide which one you are keeping before Version 2:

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
npx vitest run
```

- `pytest` creates and uses a separate database named after yours with `_test` appended
  (`little_library_test`), rebuilt from the Alembic migrations on every run. It refuses to run against
  a database whose name does not end in `_test`.
- `npx vitest run` covers the UI (jsdom), the Next.js API and a UI → API → PostgreSQL integration
  test. The database-backed suites use the database in `DATABASE_URL`, which must already have the
  tables (from either schema tool). They only create and delete their own uniquely named rows.
- `node scripts/api-smoke.mjs http://localhost:8000` (or `:3000`) checks the REST contract of a
  running server over HTTP.

## Project structure

```
.
├─ frontend/                    React + TypeScript + CSS + Framer Motion (framework-agnostic)
│  ├─ index.html                Vite entry
│  ├─ vite.config.mts
│  └─ src/
│     ├─ main.tsx               Vite mount point
│     ├─ pages/                 LibraryPage — composes the one screen of Version 1
│     ├─ components/
│     │  ├─ library/            LibraryLayout, LibraryHeader, BookcaseFrame, Bookshelf,
│     │  │                      ShelfSection, BookSpine, LibrarianNotice
│     │  ├─ book/               BookDetail, BookCover, BookBackCover, AddBookForm, DeleteConfirmation
│     │  └─ ui/                 Modal, LoadingState, ErrorState, StatusSticker, StatusPicker, Ornaments
│     ├─ features/books/        validation, shelf grouping, spine appearance, formatting (+ tests)
│     ├─ hooks/                 useBooks, useDialogBehavior
│     ├─ services/              config, httpClient, booksApi — the only code that calls fetch
│     ├─ styles/                tokens, base, library, bookshelf, book-detail, forms
│     └─ types/                 Book and the API contract types
├─ backend/                     FastAPI + SQLAlchemy + Pydantic + Alembic
│  ├─ app/
│  │  ├─ api/                   routes (books, covers, health), router, dependencies
│  │  ├─ core/                  settings, error contract
│  │  ├─ database/              engine, session, declarative base
│  │  ├─ models/                Book, CoverImage
│  │  ├─ repositories/          database operations
│  │  ├─ schemas/               Pydantic request/response models
│  │  └─ services/              business logic
│  ├─ alembic/                  migration environment and versions
│  ├─ scripts/seed.py           optional demo data
│  ├─ tests/                    pytest suite
│  └─ requirements.txt
├─ src/                         Next.js host for the hosted preview
│  ├─ app/                      layout, page (renders frontend/src), api/ route handlers
│  ├─ db/                       Drizzle schema and client
│  └─ server/                   services, repositories and HTTP helpers for the route handlers
├─ tests/                       Vitest: api/, integration/, helpers/
├─ data/sample-books.json       demo data shared by both seed scripts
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
| GET | `/api/books/{id}` | One book |
| PUT | `/api/books/{id}` | Replace a book's details |
| PATCH | `/api/books/{id}/status` | Change the reading status `{ "reading_status": "read" }` |
| DELETE | `/api/books/{id}` | Remove a book → 204 |
| POST | `/api/uploads/covers` | Upload a cover image (multipart `file`) → `{ url }` |
| GET | `/api/uploads/covers/{id}` | Serve an uploaded cover |

Errors always have the shape `{ "detail": "...", "errors": [{ "field": "title", "message": "..." }] }`
(`errors` only for validation failures, status 422). Details are in `docs/ARCHITECTURE.md`.

## Known limitations

- The API is implemented twice (see the top of this file).
- No accounts: the library has a single, unauthenticated owner. Do not expose it to the internet as is.
- Uploaded covers are stored in PostgreSQL (2 MB limit). That keeps everything in one place for now;
  object storage is the better home once notebook attachments arrive.
- Books are listed in the order they were added; there is no search, sorting or pagination yet.
- Cover images given as web addresses are loaded from the remote site. If one cannot be loaded the
  cloth-bound cover is shown instead. Nine of the sample books point at covers.openlibrary.org.
- The test tools are listed under `dependencies` rather than `devDependencies` in `package.json`,
  because of how the hosting platform installs packages.

## Reserved for Version 2 and later

The librarian character and conversation, automatic book search and metadata retrieval (Google Books,
Open Library), notebooks, quotes, code snippets and attachments, categories and tags, reading
statistics, environmental themes, PWA installation, offline use, cross-device sync and AI features.
None of these are implemented; `docs/ARCHITECTURE.md` describes what Version 1 does to leave room for them.
