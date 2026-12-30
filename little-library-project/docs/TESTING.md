# Testing (Final — Version 7)

## Commands

From the repository root (PowerShell):

```powershell
# Start PostgreSQL if needed
docker start little-library-db

# Apply all migrations including V7 trigram indexes
cd backend; python -m alembic upgrade head; cd ..

# TypeScript + React + Next.js API tests
npm run typecheck
npx vitest run

# FastAPI tests (rebuilds little_library_test from Alembic head each run)
cd backend; python -m pytest -q; cd ..

# Production build
npm run build

# Production browser smoke (port 3005 to avoid conflicts with other local projects)
npx next start -p 3005
```

Optional live HTTP contract check against a running server: `node scripts/api-smoke.mjs http://localhost:8000` (or `:3005`).

## What each suite covers

| Suite | Coverage |
| --- | --- |
| `frontend/src/**/*.test.ts(x)` | Validation, shelf grouping, librarian intents, conversation, V7 tool-execution safety (`toolExecutor.test.ts`), offline unified search (`searchApi.test.ts`), UI components and `LibraryPage` |
| `tests/api/` | Next.js API against real PostgreSQL: books, catalogue import/provenance, notebooks/attachments, reading status/progress/stamps/categories/tags/history/stats |
| `tests/v6/` | Security guards, auth, CSRF/origin, idempotency, revision conflicts, offline sync engine, backup/restore ZIP validation |
| `tests/v7/search_assistant.test.ts` | Unified search across 9 result kinds, provider discovery without secrets, read-only interpretation, labelled real-collection recommendations, personalization validation |
| `tests/integration/` | UI → real API → PostgreSQL flows |
| `backend/tests/` | FastAPI equivalents (`pytest`, 97 tests including `test_v7_assistant_search.py`) against a `_test` database rebuilt from `alembic upgrade head` |

## Test safety

- `pytest` refuses to run unless the configured database name ends in `_test`; it drops and recreates `public` from Alembic migrations on every run and truncates all tables between tests.
- `npx vitest run` database-backed suites use `DATABASE_URL` and create/delete their own uniquely marked rows; keep the local dev database schema up to date with `0007` before running them.
- `tests/setup.ts` disables Framer Motion animation timing and redirects notebook test uploads to `data/.test-notebook-uploads`.

## Known warning

`pytest` emits one Starlette/AnyIO `DeprecationWarning` about `anyio.abc.BlockingPortal` from the installed Starlette TestClient; it does not affect results.
