# The Little Library — Version 7 (Final)

A personal digital library that looks and behaves like an old walnut bookcase. Books stand on the
shelves spine-out, sorted by reading status; picking one up slides it off the shelf, shows its cover,
lets you turn it around to read the back, and lets you move it to another shelf.

**Version 7 completes the project.** It adds an optional AI-assisted librarian with strict safety
boundaries, unified search across the whole collection and all notebooks, personal reading assistance,
and personalization — while preserving all V1–V6 features. Basic book management remains completely
rule-based and works without AI, without an API key, and offline.

## What's inside

| Version | Feature |
| --- | --- |
| V1 | Walnut bookcase, spine-out shelves, 3D book detail, hand-entered books |
| V2 | **Miss Beatrice Wren**, pixel-art librarian; Google Books / Open Library edition search, disambiguation, explicit confirmation, duplicate prevention, cover + provenance |
| V3 | Per-book personal notebook: rich notes, quotes, ideas, syntax-highlighted code (never executed), image/TXT attachments, local drafts, deletion guard |
| V4 | Reading management: four manual-only statuses, wax stamps (including favourites), progress, history, statistics, shared categories and tags |
| V5 | Atmosphere and immersion: four atmospheric themes, optional Web Audio accents (off by default), reduced-motion and mobile guards |
| V6 | Installable PWA, offline IndexedDB cache + idempotent outbox, optimistic-concurrency sync, validated ZIP backup/restore, optional single-owner authentication |
| **V7** | **Optional AI providers, safe read-only tool proposals, unified search (`pg_trgm`), real-collection recommendations, personalization** |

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
PostgreSQL tables, including all V1–V7 endpoints, so the UI does not know which one it is talking to.
The cost is that the API exists twice. Decide which one you are keeping later:

- **Leaving the platform:** delete `src/`, `tests/api`, `tests/integration`, `drizzle.config.json`,
  `next.config.ts` and the Next/Drizzle packages. What remains is the stack as specified.
- **Staying on the platform:** `backend/` and `frontend/vite.config.mts` cannot run in the hosted
  preview and can be deleted; the UI in `frontend/src/` stays.

Full guides: [`docs/INSTALLATION.md`](docs/INSTALLATION.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md),
[`docs/API.md`](docs/API.md), [`docs/DATABASE.md`](docs/DATABASE.md),
[`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md), [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md),
[`docs/BACKUP_RESTORE.md`](docs/BACKUP_RESTORE.md), [`docs/TESTING.md`](docs/TESTING.md),
[`docs/LIMITATIONS.md`](docs/LIMITATIONS.md), and version completion notes
[`V3`](docs/V3_COMPLETION.md), [`V4`](docs/V4_COMPLETION.md), [`V5`](docs/V5_COMPLETION.md),
[`V6`](docs/V6_COMPLETION.md), [`V7`](docs/V7_COMPLETION.md).

## Prerequisites (Windows)

- Node.js 22 LTS
- Python 3.11 or newer (only for the FastAPI stack; tested on 3.12)
- Docker Desktop (for PostgreSQL 16)

All commands below are for **PowerShell**, run from the repository root unless stated otherwise.

## 1. Environment and database

```powershell
Copy-Item .env.example .env
docker compose up -d
npm install
cd backend
python -m alembic upgrade head
cd ..
```

`docker compose up -d` starts PostgreSQL 16 on port 5432 with a `little_library` database.
`alembic upgrade head` applies migrations `0001`–`0007`, including the Version 7 `pg_trgm` GIN
indexes for unified search. **Use one schema tool per database** (`alembic upgrade head` *or*
`npx drizzle-kit push`), never both on the same database. Optional demo data:
`python -m scripts.seed` (FastAPI) or `npx tsx scripts/seed.ts` (Next.js).

## 2a. Run the requested stack (FastAPI + Vite)

Backend — first terminal:

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

Frontend — second terminal, repository root:

```powershell
npx vite --config frontend/vite.config.mts
```

Open <http://localhost:5173>. The Vite dev server forwards `/api` to FastAPI on port 8000.
Interactive API documentation is at <http://localhost:8000/api/docs>.
Production frontend build: `npx vite build --config frontend/vite.config.mts` → `frontend/dist`.

## 2b. Run the hosted-preview stack (Next.js)

```powershell
npm run dev
```

Open <http://localhost:3000>. Production: `npm run build` then `npm run start`.

## 3. Tests

```powershell
npm run typecheck
npx vitest run
cd backend; python -m pytest -q; cd ..
```

- `pytest` rebuilds a separate `little_library_test` database from Alembic migrations on every run
  and refuses to run against a database whose name does not end in `_test`.
- `npx vitest run` covers the UI (jsdom), librarian safety and tool isolation, offline search,
  Next.js API V1–V7, V6 sync/security/backup, and UI → API → PostgreSQL integration.
- Details and the production smoke check are in [`docs/TESTING.md`](docs/TESTING.md).

## Talking to the librarian

Click **Talk to the Librarian** in the header. Miss Beatrice Wren stays inside the library alongside
the shelves, with quick actions, a conversation log and assistant chips. Try:

- `I want to add a book.` → `Find The Picture of Dorian Gray` (or give a title directly)
- `Show me a book I already have.` / `What am I currently reading?`
- `Find books about memory.` / `Help me organize my collection.`
- `Find notes I wrote about time.` / `Find quotes about rain.` / `Recommend something for me.`
- `I want to delete a book.` → `Jane Eyre` (or `Delete Dracula`)
- `Cancel` (or `Cancel the current operation.`) at any point

**Safety invariants:** she never adds or removes a book without your explicit choice and
confirmation. If several editions match, she shows their covers and facts and asks which one you
meant; if a similar or already-shelved edition exists, she asks which entry or offers to open it.
Missing provider information stays blank rather than being invented. Deleting a book with a notebook
warns with entry/attachment counts and requires explicit confirmation.

### Optional AI assistant (Version 7)

The built-in librarian is deterministic and works offline with no key. To connect a model:

1. Set `AI_OPENAI_API_KEY` (with optional `AI_OPENAI_BASE_URL` / `AI_OPENAI_MODELS`) or
   `AI_ANTHROPIC_API_KEY` (with optional `AI_ANTHROPIC_MODELS`) in the **server environment** only,
   and restart the API host.
2. In the app, open **Personalize → Optional AI assistant** (or the librarian desk's provider panel),
   choose the provider/model and enable AI interpretation.
3. The provider only interprets wording into a whitelisted **read-only** tool proposal
   (`find_book`, `find_local_books`, `show_reading`, `search_notes`, `recommend`, `related`,
   `suggest_categories`, `organize`, `delete_book_request`). Conversation and tool execution are
   separate modules; all real reads and writes go through the validated backend services. If the
   provider fails, the app falls back to the built-in interpreter with an honest notice.
   Secrets are never written to the database or sent to the browser.

### Unified search and personalization (Version 7)

- **Search everything** searches books, authors, descriptions, categories, tags, notebook notes,
  quotes, code snippets and attachment filenames via PostgreSQL `ILIKE` + `pg_trgm` GIN indexes
  (no vector database). Every result links to its real book and notebook entry; offline uses a
  local IndexedDB snapshot.
- **Personalize** offers ★ Favourites (canonical wax stamps), custom shelf order, saved atmosphere
  scenes, annual reading goal / default shelf, a custom librarian greeting, and AI provider settings.
- **Recommendations** are computed only from real collection records and are always labelled
  *“Suggestion based on your collection — not a catalogue record.”*

## Keeping a notebook

Open any book and choose **Open notebook**. Each book has its own vintage-paper journal with a
sidebar for filtering by type (All notes, Notes, Quotes, Ideas, Code, Images, Other attachments),
category, tag or search text, and a writing pane on the right (stacked on small screens).

- **Notes / quotes / ideas** use a TipTap rich-text editor; stored HTML is sanitized on both server
  and client.
- **Code snippets** have a language picker, syntax highlighting and verbatim copy-to-clipboard;
  saved code is rendered as inert highlighted text and is **never executed**.
- **Attachments**: PNG, JPEG, WebP or TXT originals up to 10 MB, validated from their bytes, with
  preview, open original, download and remove controls.
- **Unsaved writing** is protected by a per-book `localStorage` draft with explicit discard/save
  prompts. Deleting an entry states that the book stays; deleting a book with a notebook requires
  explicit confirmation.

## Offline, backup and authentication (Version 6+)

Install the app (**Install app** in the header; on iOS **Share → Add to Home Screen**). The service
worker caches the app shell and offline reads while never caching auth, backup, catalogue, health or
sync endpoints or mutations. Writes made offline are queued in IndexedDB with a stable
`clientMutationId` → `Idempotency-Key`, and replay with `X-Base-Revision` conflict detection
(`409 { code: "sync_conflict" }`). **Backup & restore** exports/imports a validated ZIP (database +
original covers and attachments); restore is destructive and requires explicit confirmation.
Optional single-owner auth is enabled with `AUTH_ENABLED=true`, `AUTH_PASSWORD_HASH` and
`SESSION_SECRET` (see [`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md)).

## Project structure

```
.
├─ frontend/                    framework-agnostic React + TypeScript + CSS + Framer Motion
│  └─ src/
│     ├─ pages/                 LibraryPage (composition and shelf placement)
│     ├─ components/            library, librarian, book, notebook, search, personalization,
│     │                         atmosphere, auth, backup, sync, ui
│     ├─ features/              pure logic: books, librarian (+ toolProposals/toolExecutor),
│     │                         notebook, personalization
│     ├─ hooks/                 useBooks, useLibrarian, useOfflineSync, usePersonalization,
│     │                         usePwaInstall, useDialogBehavior
│     ├─ services/              config, httpClient, booksApi, catalogApi, librarianApi,
│     │                         notebookApi, searchApi, assistantApi
│     ├─ styles/                tokens, base, library, bookshelf, book-detail, forms,
│     │                         librarian, notebook, atmosphere, v7
│     └─ types/                 book, catalog, notebook, reading, shelves, collection, search, ai
├─ backend/                     FastAPI + SQLAlchemy + Pydantic + Alembic
│  ├─ app/                      api/routes, core, database, models, repositories, schemas,
│  │                             services (incl. ai_provider, assistant, search,
│  │                             personalization, backup), storage
│  ├─ alembic/versions/         0001–0007 (0007 adds pg_trgm GIN search indexes)
│  └─ tests/                    pytest suite
├─ src/                         Next.js host: app/page, app/api/**, db/, server/**
├─ public/                      service worker, PWA manifest + icons, textures, hall image
├─ tests/                       Vitest: api/, v6/, v7/, integration/, helpers/
├─ docs/                        final documentation set and V3–V7 completion notes
├─ data/                        sample-books.json, notebook-uploads/
├─ scripts/                     seed.ts, api-smoke.mjs, generate-pwa-icons.mjs
├─ docker-compose.yml           PostgreSQL
└─ .env.example
```

There is one `package.json`, at the root, used by both the Vite and the Next.js host; `frontend/`
has no `node_modules` of its own. That keeps a single copy of React in the Next.js build.

## API summary

Both implementations serve the same REST contract under `/api`. See [`docs/API.md`](docs/API.md)
for every route, header, error shape and the V7 read-only tool whitelist; key groups are:

- **Catalogue & librarian:** `/api/health`, `/api/books`, `/api/books/search`, `/api/catalog/search`,
  `/api/catalog/import`, `/api/uploads/covers`
- **Notebooks:** `/api/books/{id}/notebook`, `.../summary`, `.../{entryId}`, `.../attachments`,
  `/api/uploads/notebook/{attachmentId}`
- **Reading management:** `/api/books/{id}/status`, `.../progress`, `.../stamps`, `/api/categories`,
  `/api/tags`, `/api/history`, `/api/stats`
- **Offline & backup:** `/api/sync/state`, `/api/backup/export`, `/api/backup/restore`,
  `/api/auth/session|login|logout`, `/api/preferences`
- **Version 7:** `/api/search`, `/api/ai/providers`, `/api/ai/interpret`,
  `/api/assistant/recommendations`, `/api/assistant/suggest-categories`, `/api/assistant/organize`,
  `/api/personalization`

Errors have the shape `{ "detail": "...", "errors": [{ "field": "title", "message": "..." }] }`
(`errors` only for 422 validation failures; 409 adds `duplicate`, `notebook_summary`,
`sync_conflict` or `confirmation_required`).

## Known limitations

See [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) for the complete list. In brief: the two API
implementations must be kept in sync; auth is optional and single-owner only; attachments are local
to one volume; `/api/sync/state` is a full snapshot (1000-book limit); external AI is opt-in,
subject to provider availability and only produces read-only proposals; unified search uses trigram
substring matching rather than embeddings; the native PWA install prompt and physical airplane mode
are not fully automatable in tests.
