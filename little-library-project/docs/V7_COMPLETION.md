# Version 7 Completion — Final Release

Version 7 completes The Little Library. It adds an **optional AI-assisted librarian** with strict safety boundaries, **unified search** across the catalogue and notebooks, **personal reading assistance**, and **personalization**, while preserving every V1–V6 feature (catalogue import, librarian confirmations, notebooks/attachments, reading management, atmosphere, PWA/offline sync, backup/restore and optional auth).

## What Version 7 Adds

### 1. Optional AI provider abstraction (decoupled from DB and UI)

- Server-only provider modules: `src/server/ai/providers.ts` (Next.js) and `backend/app/services/ai_provider.py` (FastAPI).
- Providers: `builtin` (deterministic, offline, default), `openai_compatible` (OpenAI, Ollama, LM Studio, OpenRouter), `anthropic` (Claude Messages).
- API keys come **only** from environment variables (`AI_OPENAI_API_KEY`, `AI_ANTHROPIC_API_KEY`, optional `AI_OPENAI_BASE_URL`, `AI_OPENAI_MODELS`, `AI_ANTHROPIC_MODELS`). Non-secret provider/model/enablement settings are stored in `user_preferences` and editable in **Personalize → Optional AI assistant** and in the librarian desk.
- Providers receive only a short sanitized prompt and a read-only text context (titles, authors, statuses and custom greeting). They never touch the database, storage, or user secrets, and any provider/network/JSON failure degrades to the deterministic `builtin` interpretation with an honest reply.
- `POST /api/ai/interpret` returns `{ reply, source, provider, model, tool }`, where `tool` is either `null` or a whitelisted **read-only** proposal `{ name, args: { query } }` from:
  `find_book`, `find_local_books`, `show_reading`, `search_notes`, `recommend`, `related`, `suggest_categories`, `organize`, `delete_book_request`.

### 2. Separate conversation and tool-execution layers

- `frontend/src/features/librarian/toolProposals.ts` maps V1–V6 intents and deterministic AI fallback rules onto the same whitelisted tool names.
- `frontend/src/features/librarian/toolExecutor.ts` resolves proposals using **injected read-only services only**. It never writes, updates or deletes records; even `delete_book_request` merely identifies candidate books and leads to the existing explicit confirmation flow (`confirm_delete` → `handleDeleteBook` → validated backend service).
- `useLibrarian.ts` and `LibrarianDesk.tsx` add natural assistant requests, an “AI-assisted interpretation” label when an external model replied, and reading-assistance quick actions — without weakening any V1–V6 selection/confirmation/duplicate/cancel behaviour.
- AI cannot invent book records: catalogue editions still come from the validated Google Books/Open Library services, and notes/recommendations come only from real database rows.

### 3. Unified search (no vector database)

- `src/server/search/search.service.ts` and `backend/app/services/search_service.py` search across nine real result kinds: `book`, `author`, `description`, `category`, `tag`, `note`, `quote`, `code`, `attachment`.
- Implemented with PostgreSQL `ILIKE` and `pg_trgm` GIN indexes (migration `0007_v7_search_indexes.py`; matching SQLAlchemy index declarations), plus snippets and links to the owning book and notebook entry.
- `GET /api/search?q=&types=book,note&limit=50` validates `q <= 200` and `1 <= limit <= 50` (HTTP 422 otherwise).
- UI: **Search everything** panel (`frontend/src/components/search/UnifiedSearchPanel.tsx`) with grouped results and type filters; offline fallback `searchSnapshot()` in `frontend/src/services/searchApi.ts` searches the IndexedDB snapshot/notebook cache.

### 4. Personal reading assistance

- `src/server/ai/assistant.service.ts` and `backend/app/services/assistant_service.py` provide:
  - `GET /api/assistant/recommendations?book_id=` — related books scored only from the reader's own collection (favourites, read/reading books, shared categories/authors/genres).
  - `GET /api/assistant/suggest-categories?q=` — existing categories that fit.
  - `GET /api/assistant/organize` — concrete organisation opportunities in real records (uncategorised books, uncategorised notebook entries).
- Every recommendation carries `is_recommendation: true`, `source: "collection"` and an explicit label: *“Suggestion based on your collection — not a catalogue record.”* The UI displays this label above suggestion cards.

Supported natural requests include: find/add/check a book, show currently reading books, find books about a subject, help organize the collection, find notes/quotes/code snippets previously written about a topic, recommend a related book, and remove a book (with explicit confirmation).

### 5. Personalization

- `GET/PUT /api/personalization` exposes a normalized `PersonalPreferences` object derived from `user_preferences` plus `favourite_book_ids` from `book_stamps.stamp_type = 'favourite'`. Only validated non-secret keys are accepted (`shelf_order`, `saved_atmospheres`, `librarian_greeting`, `reading_preferences`, `ai_provider`, `ai_model`, `ai_enabled`); secret-looking keys are ignored and never written.
- UI: **Personalize** dialog (`PersonalizationDialog.tsx`), **★ Favourites** header filter and book-detail favourite toggle, custom shelf order (`Bookshelf.shelfOrder`), saved atmosphere scenes, annual reading goal/default shelf, custom librarian greeting, and AI provider/model selection. Personal preferences are included in backup/restore (they live in `user_preferences`).

## Safety Invariants

1. Basic book management works completely offline with no AI model or API key.
2. All data-modifying requests go through the same validated backend services and guards; AI never calls them directly.
3. Destructive operations always identify the intended resource, show its details, ask for confirmation, and only execute after explicit approval (V6/V7 unchanged).
4. Conversation interpretation and tool execution are separate modules with a fixed tool whitelist; unknown or mutating tool names are rejected.
5. Recommendations are derived only from real collection rows and are always visibly labelled as suggestions.
6. Secrets are environment-only and never returned by any API or saved in `user_preferences`.

## Verification (final)

- `npm run typecheck` — clean
- `npx vitest run` — 18 test files, 138 tests passing (UI, librarian safety, offline search, Next.js API V1–V7, V6 sync/security/backup, UI → API → PostgreSQL integration)
- `cd backend; python -m pytest -q` — 97 tests passing against a database rebuilt from Alembic `0007`
- `npm run build` — production Next.js build succeeds
- Production browser smoke on `npx next start -p 3005` — shelves, librarian desk, unified search and personalization reachable

See `docs/API.md`, `docs/DATABASE.md`, `docs/ENVIRONMENT.md`, `docs/DEPLOYMENT.md`, `docs/BACKUP_RESTORE.md`, `docs/TESTING.md` and `docs/LIMITATIONS.md` for the complete final documentation set.
