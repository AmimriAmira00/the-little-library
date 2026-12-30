# Known Limitations (Final — Version 7)

## Architecture

- The API is implemented twice (Next.js/Drizzle and FastAPI/SQLAlchemy+Alembic) over the same PostgreSQL tables. Both are maintained and tested, but this means every API change must be mirrored on both hosts.
- Authentication is optional and single-owner only (one `AUTH_PASSWORD_HASH` and one `SESSION_SECRET`). There are no multi-user accounts, roles or per-user permissions. Enable auth and HTTPS before exposing the library outside localhost.
- Uploaded covers are stored in PostgreSQL (2 MB limit); notebook attachments are stored as original files under `NOTEBOOK_STORAGE_DIR` (10 MB limit) and are bound to one machine/volume unless you mount shared storage.
- `/api/sync/state` returns a full snapshot (up to 1000 books in sync/backup); there is no cursor-based incremental sync. Personalization preferences are written via validated REST when online (with cached offline fallback) rather than through the outbox, so a personalization edit made strictly offline is not queued for replay.

## Offline / PWA

- The native install prompt cannot be fully automated: the in-app **Install app** button appears only when the browser fires `beforeinstallprompt`; on iOS use **Share → Add to Home Screen**. HTTPS (or localhost) is required.
- Physical airplane-mode on a real device was not tested; offline behaviour was verified via IndexedDB cache, service worker and API failure simulation.
- A first online load/sync is required before the library can be opened offline.

## Librarian and optional AI

- Basic book management and all V1–V6 confirmation flows work completely without AI. The `builtin` provider is deterministic and rule-based, not free-form language understanding.
- External AI providers only interpret wording into one of nine whitelisted **read-only** tool proposals; they never write, update or delete records, and cannot invent book titles, authors or notes. All destructive actions still require explicit human confirmation in the UI.
- External providers require an API key in server environment variables, incur provider costs/rate limits, and may be slow or unavailable. On any failure the app falls back to `builtin` with an honest note.
- AI-generated human replies are labelled “AI-assisted interpretation” in the conversation; recommendations/category suggestions are computed from real collection rows and always carry the label *“Suggestion based on your collection — not a catalogue record.”*

## Search and personalization

- Unified search uses `ILIKE` with `pg_trgm` GIN indexes — no vector database, embeddings or semantic similarity. Very short or partial words still depend on substring matching.
- Custom shelf order arranges books within their existing reading-status shelves; it does not create arbitrary user-defined shelf hierarchies.
- Saved atmospheres and reading preferences are personal conveniences and do not alter book validation or catalogue facts.

## Data sources and storage

- Google Books' shared unauthenticated quota can return HTTP 429; set `GOOGLE_BOOKS_API_KEY`. Open Library can be slow; both providers time out after 15 seconds with a retry rather than fabricated data.
- Provider descriptions are stored as received (HTML stripped) and can contain source-site markup or encoding artefacts. Missing fields stay blank.
- Cover URLs are loaded directly from remote sites; if one fails, the cloth-bound cover is shown.
- Notebook code snippets support a fixed set of languages with client-side syntax highlighting and are **never executed**.
- Notebook categories/tags are free text on entries, not normalized tables; notebook filtering and search operate within one book, while Version 7 unified search covers all notebooks.
- Colors, animations and Web Audio accents respect reduced-motion settings; sound is off by default.

## Tooling

- Test packages are listed under `dependencies` rather than `devDependencies` in `package.json` because of how the hosting platform installs packages.
- `pytest` emits one upstream Starlette/AnyIO `DeprecationWarning` (`anyio.abc.BlockingPortal`).
