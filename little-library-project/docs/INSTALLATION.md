# Installation (Final — Version 7)

## Prerequisites

- Node.js 22 LTS
- Python 3.11+ (only for the FastAPI stack; tested on 3.12)
- Docker Desktop (PostgreSQL 16)

## 1. Environment and database

```powershell
Copy-Item .env.example .env
docker compose up -d
npm install
cd backend
python -m alembic upgrade head
cd ..
```

`alembic upgrade head` applies migrations `0001`–`0007`, including `pg_trgm` and the Version 7 GIN search indexes. If you choose the Next.js/Drizzle stack instead, run `npx drizzle-kit push --dialect=postgresql --schema=./src/db/schema.ts --url=postgresql://postgres:postgres@localhost:5432/little_library` and also run `CREATE EXTENSION IF NOT EXISTS pg_trgm;` plus the six `0007` GIN indexes once. **Use one schema tool per database.** Optional demo data: `python -m scripts.seed` (FastAPI) or `npx tsx scripts/seed.ts` (Next.js).

## 2a. Requested stack: FastAPI + Vite

Terminal 1:

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

Terminal 2 (repository root):

```powershell
npx vite --config frontend/vite.config.mts
```

Open `http://localhost:5173` (API docs at `http://localhost:8000/api/docs`). Production frontend build: `npx vite build --config frontend/vite.config.mts` → `frontend/dist`.

## 2b. Hosted-preview stack: Next.js

```powershell
npm run dev
```

Open `http://localhost:3000`. Production: `npm run build` then `npm run start`.

## 3. Optional AI setup (Version 7)

Nothing is required: the deterministic built-in librarian works offline with no API key. To connect an external model:

1. Set `AI_OPENAI_API_KEY` (and optionally `AI_OPENAI_BASE_URL` / `AI_OPENAI_MODELS`) or `AI_ANTHROPIC_API_KEY` (and optionally `AI_ANTHROPIC_MODELS`) in the server environment and restart the API host.
2. In the app, open **Personalize → Optional AI assistant** (or the librarian desk's settings), choose the provider/model and enable AI interpretation.
3. AI only interprets wording into a whitelisted read-only tool proposal; all reads and writes still go through the validated backend services.

## 4. Verify the installation

```powershell
npm run typecheck
npx vitest run
cd backend; python -m pytest -q; cd ..
```

See `docs/TESTING.md` for details and `docs/DATABASE.md` for the schema.
