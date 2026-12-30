# Deployment (Final — Version 7)

This is a **single-owner personal library**. Deploy it on a private host you control, behind HTTPS, with a persistent PostgreSQL database and a persistent notebook-attachment volume.

## Choose a host

- **Requested stack:** FastAPI (`uvicorn app.main:app --host 0.0.0.0 --port 8000`) behind a reverse proxy + Vite-built static frontend (`frontend/dist`).
- **Hosted-preview stack:** `npm run build` then `npm run start` (Next.js serves the same React UI and the `/api` handlers on one origin).

Do not run both API hosts against the same database at once unless you know why; keep one as the production host.

## Production checklist

1. **HTTPS + reverse proxy** (Caddy/Nginx/Traefik). The PWA manifest and service worker require a secure context for installation on non-localhost devices.
2. **Database:** managed PostgreSQL 16 or the Docker container with a persistent volume. Run `alembic upgrade head` (or `drizzle-kit push` plus the `0007` trigram indexes) on release.
3. **Attachments:** mount a persistent volume at `NOTEBOOK_STORAGE_DIR`; include it in filesystem backups alongside the database.
4. **Environment:** set `ENVIRONMENT=production`, explicit `CORS_ORIGINS` (never `*`), `DATABASE_URL`, and leave `VITE_API_BASE_URL` / `NEXT_PUBLIC_API_BASE_URL` empty for same-origin `/api`.
5. **Enable optional auth:** `AUTH_ENABLED=true`, `AUTH_PASSWORD_HASH=<scrypt hash>`, `SESSION_SECRET=<long random string>`. Both API hosts reject startup if auth is enabled without both secrets. Cookie-authenticated mutations require `X-Little-Library: 1` and a permitted `Origin`.
6. **Optional AI secrets:** set `AI_OPENAI_API_KEY` and/or `AI_ANTHROPIC_API_KEY` only in the server environment; never in client bundles or the database. Enable in the UI under Personalize.
7. **PWA:** `public/manifest.webmanifest`, `public/sw.js` and PNG icons are served from the root on both hosts. The service worker never caches auth, backup, catalogue, health or sync endpoints, or any mutation.
8. **Backups:** schedule `GET /api/backup/export` (or an authenticated equivalent) plus a PostgreSQL dump and attachment-volume snapshot. See `docs/BACKUP_RESTORE.md`.
9. **Health check:** `GET /api/health` verifies database connectivity.

## Known operational limits

- Single-owner auth only (one password hash and one shared session secret); there are no user accounts or per-user permissions.
- Uploaded covers live in PostgreSQL (2 MB max); notebook attachments live on local disk (10 MB max) and are not automatically synchronised across hosts.
- `/api/sync/state` returns a full snapshot (bounded by the 1000-book sync/backup limits); there is no cursor-based incremental sync.
