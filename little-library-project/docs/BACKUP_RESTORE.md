# Backup and Restore (Final — Version 7)

## Export

1. Open **Backup & restore** in the library header.
2. Click **Export backup ZIP** (`GET /api/backup/export`).
3. Save `little-library-backup-YYYY-MM-DD.zip` somewhere safe.

The ZIP contains:

- `backup.json` — format `little-library-backup`, version `6`, with all tables including `user_preferences` (Version 7 personalization: favourites via `book_stamps`, shelf order, saved atmospheres, reading preferences, greeting and non-secret AI provider choice).
- `covers/<id>` — original uploaded cover bytes.
- `files/<id>` — original notebook attachment bytes.

AI API keys are **not** included; they live only in the server environment.

## Restore

1. Open **Backup & restore** and choose a backup ZIP. The app validates the archive and shows a summary (books, notes, attachments, covers, etc.).
2. Click **Restore this backup** for explicit confirmation (`confirm=true`).
3. Without confirmation, `POST /api/backup/restore` returns `409 { confirmation_required: true, summary }` and changes nothing.
4. On confirmation, restore runs in one transaction (Next.js: `TRUNCATE` + insert; FastAPI: ORM replace) and writes cover/attachment files to storage.

## Safety notes

- **Restore is destructive to current server data by design** — export first.
- Validation rejects wrong format/version, missing manifest, unsafe paths (`..`, absolute/drive paths), duplicate/conflicting entries, declared size/CRC mismatches and missing referenced cover/attachment files before any database change.
- For disaster recovery of a deployed instance, also back up PostgreSQL directly and the `NOTEBOOK_STORAGE_DIR` volume, because attachments are stored as original files outside the database.
