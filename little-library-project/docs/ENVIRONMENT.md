# Environment Variables (Final — Version 7)

Copy `.env.example` to `.env` (`Copy-Item .env.example .env`). FastAPI reads `.env` from the repository root or `backend/.env`; Next.js/Vitest read it from the repository root.

## Database

| Variable | Default | Purpose |
| --- | --- | --- |
| `POSTGRES_USER` | `postgres` | Docker PostgreSQL user |
| `POSTGRES_PASSWORD` | `postgres` | Docker PostgreSQL password |
| `POSTGRES_PORT` | `5432` | Host port for PostgreSQL |
| `POSTGRES_DB` | `little_library` | Docker database name |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/little_library` | Shared connection URL (psycopg 3 driver added automatically by FastAPI) |
| `TEST_DATABASE_URL` | `<DATABASE_URL>_test` | Optional pytest database; **must end in `_test`** |

## Runtime and security

| Variable | Default | Purpose |
| --- | --- | --- |
| `ENVIRONMENT` | `development` | `development` omits `; Secure` on session cookies; use `production` behind HTTPS |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000` | Comma-separated browser origins allowed to call the API; `*` is rejected |
| `AUTH_ENABLED` | `false` | Optional single-owner authentication; enable before exposing beyond localhost |
| `AUTH_PASSWORD_HASH` | empty | Required when auth is enabled: `scrypt$<salt_hex>$<digest_hex>` |
| `SESSION_SECRET` | empty | Required when auth is enabled: random secret for HMAC-signed session tokens |

Generate an `AUTH_PASSWORD_HASH`:

```powershell
node -e "const c=require('crypto'),s=c.randomBytes(16);console.log('scrypt$'+s.toString('hex')+'$'+c.scryptSync(process.argv[1],s,32,{N:16384,r:8,p:1}).toString('hex'))" "your-password"
```

## Frontend / hosts

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_PROXY_TARGET` | `http://localhost:8000` | Vite dev server `/api` proxy target (FastAPI) |
| `VITE_API_BASE_URL` | empty | Leave empty for same-origin `/api`; set e.g. `http://localhost:8000/api` for cross-origin Vite dev |
| `NEXT_PUBLIC_API_BASE_URL` | empty | Leave empty for same-origin `/api` on Next.js |
| `NOTEBOOK_STORAGE_DIR` | `data/notebook-uploads` | Folder for original notebook attachments (put on a persistent volume) |

## External catalogues

| Variable | Default | Purpose |
| --- | --- | --- |
| `GOOGLE_BOOKS_API_KEY` | empty | Optional key to raise Google Books rate limits; Open Library needs none |

## Optional AI providers (Version 7, server-only secrets)

Basic book management and the built-in deterministic librarian work with none of these set. Keys are **never** stored in `user_preferences`, returned by `/api/ai/providers`, or sent to the browser.

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_OPENAI_API_KEY` | empty | Enables `openai_compatible` provider when set |
| `AI_OPENAI_BASE_URL` | `https://api.openai.com/v1` | Compatible endpoint (OpenAI, Ollama, LM Studio, OpenRouter) |
| `AI_OPENAI_MODELS` | `gpt-4o-mini,gpt-4o` | Comma-separated selectable model IDs |
| `AI_ANTHROPIC_API_KEY` | empty | Enables `anthropic` Messages provider when set |
| `AI_ANTHROPIC_MODELS` | `claude-3-5-haiku-latest` | Comma-separated selectable model IDs |

Select the provider/models and enable AI interpretation inside the app (**Personalize → Optional AI assistant** or the librarian desk's “Assistant provider & greeting” section). If a provider fails or times out, the app falls back to the deterministic `builtin` tool interpreter with an honest notice.
