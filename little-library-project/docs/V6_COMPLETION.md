# Version 6 Completion

Version 6 makes The Little Library installable, offline-capable, safely synchronized, backup/restoreable, and hardened for a single-owner private deployment. All V1–V5 behavior remains in place (catalogue, librarian, notebook/attachments, reading management/history/stats, atmosphere/animation).

## What Version 6 Adds

- **PWA / installable app**
  - `public/manifest.webmanifest` (`display: standalone`, theme/background `#150d07`, `/` scope/start URL).
  - PNG icons generated from the original SVG artwork: `public/icon-192.png`, `public/icon-512.png`, `public/icon-maskable-512.png`, `public/apple-touch-icon.png` (`scripts/generate-pwa-icons.mjs`, `npm run icons:pwa`).
  - Root service worker `public/sw.js` (network-first app shell/navigation, stale-while-revalidate static assets, network-first JSON API reads with cache fallback, cache-first covers/attachments, explicit `CACHE_URLS` support, never caches auth/backup/catalog/health/sync endpoints or mutations).
  - Install prompt hook/UI (`frontend/src/hooks/usePwaInstall.ts`, header “Install app” button when `beforeinstallprompt` is available; iOS hint “Share → Add to Home Screen”).

- **Offline data + sync**
  - IndexedDB cache (`little-library-v6`) stores the last library snapshot, notebook entries, original attachment blobs, pending outbox mutations, conflicts, and settings (`frontend/src/features/sync/offlineDb.ts`).
  - Sync engine (`frontend/src/features/sync/syncEngine.ts`) queues mutations with a stable `clientMutationId` (sent as `Idempotency-Key`), applies optimistic local updates, retries on reconnect/periodic timer, and surfaces conflicts instead of silently overwriting.
  - Startup hydrates from local cache before network (`startOfflineRuntime` / `hydrateOfflineCache`), so the library can open offline after a prior sync.
  - Consolidated snapshot endpoint `GET /api/sync/state` (books, categories, tags, history, stats, notebooks, preferences) for efficient offline capture.

- **Conflict-safe writes**
  - Records carry a `revision` (books, notebook entries). Mutating routes accept `X-Base-Revision`; mismatches return `409` with `{ code: "sync_conflict", resource, server }`.
  - The UI keeps both versions and lets the reader choose **Keep this device** (rebased resend) or **Keep server version** (`frontend/src/components/sync/ConflictDialog.tsx`).

- **Backup / restore**
  - Export: `GET /api/backup/export` downloads `little-library-backup-YYYY-MM-DD.zip`.
  - ZIP contents: `backup.json` (format `little-library-backup`, version `6`) + `covers/<id>` original cover bytes + `files/<id>` original notebook attachment bytes.
  - Restore: `POST /api/backup/restore` validates structure/version/manifest/entry names/CRC/sizes/referenced files before DB changes; without confirmation returns `409 { confirmation_required: true, summary }`; with `confirm=true` restores in one transaction (Next.js: TRUNCATE+insert; FastAPI: ORM replace) and writes files to storage.
  - UI: header “Backup & restore” dialog with export, file validation, summary, explicit confirmation (`frontend/src/components/backup/BackupDialog.tsx`).

- **Security hardening**
  - Optional single-owner auth (disabled by default): `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session`.
  - Passwords verified against `AUTH_PASSWORD_HASH` (`scrypt$<salt_hex>$<digest_hex>`, N=16384/r=8/p=1). Session is an HMAC-SHA256 signed token in HttpOnly SameSite=Lax cookie `little_library_session` (7-day TTL), shared format across Next.js/FastAPI.
  - When auth is enabled, cookie-authenticated mutating API requests require `X-Little-Library: 1` and same-origin/allowed Origin; bearer/session token accepted for non-browser clients.
  - Security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`), CORS allow-list from `CORS_ORIGINS` (wildcard `*` rejected).
  - File access remains restricted to stored IDs/extensions; backup ZIP paths are validated against traversal/unsafe names.

- **Responsive / mobile polish**
  - Added V6 UI styles for sync bar, auth gate, backup/conflict dialogs (`frontend/src/styles/v6.css`).
  - Touch devices get >=44px control targets; sync bar scrolls horizontally on small screens; existing mobile bottom action bar/safe-area handling preserved.

## Install on PC (desktop browser)

1. Start the app (see “Run locally”) and open it in Chrome/Edge.
2. Confirm the site is served from a secure context (`localhost` is fine for local install testing).
3. Use the browser’s install icon in the address bar, or the header **Install app** button when shown.
4. The installed app opens in standalone mode and uses the cached shell/assets for offline launch after first load.

## Install on Android

1. Serve the app over HTTPS on a reachable origin (or use Chrome’s localhost/port-forwarding for development). Add that origin to `CORS_ORIGINS` if needed.
2. Open the URL in Chrome on Android.
3. Tap **Install app** in the header when available, or Chrome menu → **Install app / Add to Home screen**.
4. Launch from the home screen icon. After first sync, previously opened books/notes/cached covers/attachments are available offline; changes queue locally and sync when online.

*Note:* The native install prompt depends on browser/platform installability criteria (manifest, service worker, HTTPS, engagement). The in-app button appears only when the browser fires `beforeinstallprompt`; otherwise the manifest/SW are still installed.

## Sync Architecture

- **Source of truth:** PostgreSQL schema (shared by both hosts) with V6 `revision` columns on `books`/`notebook_entries`, `sync_mutations` idempotency ledger, and `user_preferences`.
- **API hosts (kept consistent):** Next.js App Router (`src/app/api/*`) and FastAPI (`backend/app/*`), both over the same DB/storage rules.
- **Client flow:** UI → `booksApi`/`notebookApi` → `syncEngine.runMutation()`.
  - Online success: apply server response to IndexedDB snapshot/notebook cache, update revision map.
  - Network failure (`status 0`): optimistic local update + append mutation to IndexedDB outbox; return optimistic value.
  - 409 conflict: store conflict record (local mutation + server copy), surface in UI for user choice.
  - 4xx/5xx: surface actionable error; 5xx/network drops remain retryable.
- **Retry:** `flushOutbox()` runs on startup (after hydrate), on `online` event, on manual “Sync now”, and every 30s when there is pending work/error. Mutations replay in creation order.
- **Idempotency:** every mutation carries a UUID `clientMutationId`/`Idempotency-Key`. Server stores successful mutation responses in `sync_mutations` and replays the same response for repeated keys (prevents duplicates after dropped connections/timeouts/retries).
- **Concurrency:** client sends `X-Base-Revision`; server compares to current row revision and increments revision on successful write. Conflict response contains current server record.
- **Attachments offline:** file blob is stored in IndexedDB; upload is queued as a FormData mutation. On success the temporary local attachment is replaced with the server attachment metadata.

## Backup / Restore Instructions

### Export
1. Open the header **Backup & restore**.
2. Click **Export backup ZIP**.
3. Keep the downloaded `little-library-backup-YYYY-MM-DD.zip` safe; it contains your library data and original attachment/cover files.

### Restore
1. Open **Backup & restore**.
2. Choose a Version 6 backup ZIP. The app validates it and shows a summary (books, notes, attachments, covers, etc.).
3. Click **Restore this backup** (explicit confirmation required). Restore replaces the current collection with the backup contents.
4. Invalid/incomplete/unsafe ZIPs are rejected before any data is changed.

### Safety notes
- Restore is destructive to current server data by design; export first.
- Validation rejects wrong format/version, missing manifest, unsafe paths (`..`, absolute/drive paths), duplicate/conflicting entries, declared size/CRC mismatches, and missing referenced cover/attachment files.

## Run / Verify Locally

```powershell
# Postgres (Docker)
docker start little-library-db

# Env
Copy-Item .env.example .env   # if needed
# DATABASE_URL=postgresql://postgres:postgres@localhost:5432/little_library

# Migrations
cd backend
python -m alembic upgrade head
cd ..

# Next.js host
npm install
npm run dev

# FastAPI host (optional, for Vite/proxy workflow)
cd backend
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Quality checks:

```powershell
npm run typecheck
npx vitest run
cd backend; python -m pytest -q
npm run build
```

## Test Results (this run)

- `npm run typecheck` — **PASS**.
- `npx vitest run` — **PASS** (15 files, 127 tests). Includes V6 suites:
  - `tests/v6/pwa.test.ts` — manifest/icons/SW installability checks, service-worker registration, install prompt hook.
  - `tests/v6/offline.sync.test.ts` — IndexedDB hydration, offline reads, offline note/status create+sync, dropped-connection idempotency (no duplicate events), conflict detection/resolution (keep local/server), attachment upload offline without note corruption, transient 503 retry, cross-device snapshot consistency.
  - `tests/v6/backup.test.ts` — ZIP export contains manifest/covers/files/preferences; FastAPI parser reads Next-produced ZIP; invalid/incomplete/unsafe/wrong-version/missing-file backups rejected; restore requires confirmation and restores data.
  - `tests/v6/security.test.ts` — password hashing, session token sign/verify, wildcard CORS rejection, auth-required reads/mutations, CSRF/origin checks, idempotent replay, revision conflict payload.
- `cd backend; python -m pytest -q` — **PASS** (93 passed, 1 deprecation warning from Starlette TestClient/AnyIO on Python 3.12).
- `npm run build` — **PASS** (Next.js production build; V6 routes present: `/api/auth/*`, `/api/backup/*`, `/api/sync/state`, `/api/preferences`).
- Browser smoke (Next.js production server, local): home page loaded; manifest/SW/icon endpoints returned 200; service worker registered; IndexedDB `little-library-v6` created; sync bar rendered; Backup & restore dialog opened.

## Known Limitations / Notes

- **Native install prompt** cannot be fully automated in this environment; manifest/SW/icons and install-hook behavior are covered by tests/smoke. Real Android/Desktop “Install app” UX should be sanity-checked on target browsers.
- **Network-interruption realism** is covered by automated tests (dropped reply after server commit, transient 503, reconnect flush, conflict paths). OS-level airplane-mode/device testing is still recommended before release.
- **Snapshot size:** `/api/sync/state` returns the full current library snapshot (reasonable for a personal library). Very large collections would need pagination/incremental sync.
- **Auth mode is single-owner** (one password hash). There are no multi-user accounts/permissions; enable auth before exposing beyond localhost.
- **Service worker scope:** root-scoped (`/sw.js`) for whole-app offline support; it intentionally does not cache auth/backup/catalog/health/sync API responses.
- **Local dev port conflict observed during smoke:** `localhost:3000` was occupied by another local project on this machine; smoke used a production Next server on port 3005. V6 behavior was verified by production build + automated suites.
- **Starlette deprecation warning** appears in FastAPI tests (`BlockingPortal` alias) from dependency versions; not a V6 behavior regression.
- **Backup restore replaces current data** after explicit confirmation; this is intentional for integrity but means users should export before restoring.
