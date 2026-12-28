# Bookreel

A **3D Letterboxd for books.** Your documents folder becomes one room of wooden
shelves; every book is a spine you can pull out, rate, review, log and list —
and an AI clerk tells you about **only the books you actually have**.

You can also **add a book by its name alone**: Bookreel looks the title up on
Open Library, brings back the cover, the first publication year, the page count
and a short blurb, and **colours the spine with the dominant colour of the cover
art**. Everything on the shelf is fully editable and deletable.

```
frontend/   HTML + CSS + vanilla JS (no build step, no dependencies)
backend/    Rust (axum + tokio) — API, scanner, cover pipeline, LLM proxy, store
library/    the "stock": your document folder (seeded with 13 classics)
data/       store.json (shelf/diary/lists), catalog.json (added books + edits),
            covers/ (downloaded artwork), source.json, book_facts.json
```

![The shelf](docs/01-shelf.png)

---

## Run it

```bash
cd bookreel
.\run.bat           # Windows: builds and serves on http://127.0.0.1:8080
```

or manually:

```bash
cargo run --manifest-path backend/Cargo.toml
```

Requires Rust 1.85+. The Rust server serves the frontend too, so there is
nothing else to start.

---

## The room

| | |
|---|---|
| ![A book pulled out of the shelf](docs/02-hover.png) | ![Add a book by name](docs/03-add.png) |
| Hover a spine and it slides out, cover first | Type a name: covers, year, pages, blurb, genres |
| ![The book sheet](docs/04-book.png) | ![On a phone](docs/05-mobile.png) |
| Every field is editable, twice-click to delete | The same shelf on a phone, two rows deep |

The whole app *is* the shelf. There is one screen: a wooden bookcase filling the
window, with a single bar at the top for search, filters, **+ Add book** and the
drawers (diary, lists, stats, settings). Nothing else competes with the books.

* Every book is a real `preserve-3d` cuboid: **spine** (the face you see),
  **front cover**, **page block** and **top edge**, each positioned with
  `rotateY/rotateX + translateZ`. Books sit *back* from the plank's front edge,
  the way real books do, so the shelf board stays visible under them.
* The shelf fills itself from the measured width of the case: book height comes
  from the viewport, spine thickness from how many books are on show, and the
  wide-screen room shows one long plank (more rows when the window is short).
* Hover pulls a book forward out of the shelf and swings its cover into view;
  clicking opens the detail sheet and leaves the spine standing out.
* The whole room tilts on a `perspective: 1500px` stage. Drag horizontally to
  look along the shelves, move the mouse to parallax; **3D** in the toolbar
  flattens it into a cover grid (and that is the default on phones).
* Filtering, sorting and search rebuild the shelf live.

---

## Covers and spine colours

`POST /api/books` with just `{title, author}` runs the whole pipeline:

1. **Open Library fielded search** — `search.json?title=…&author=<last name>`.
   Fielded parameters are used instead of Solr's `intitle:`/`inauthor:` syntax,
   which silently returns zero results for multi-word titles. Candidates are
   ranked by exact title match, then by **earliest publication year** (so
   *Frankenstein* reads 1818, not a 2017 reissue), then by having artwork.
2. **Metadata back-fill** — year, page count, subjects → genres, subtitle and a
   short description from the work record (falling back to the first sentence).
   Nothing you typed is overwritten by the lookup.
3. **Artwork** — `covers.openlibrary.org/b/id/<cover_i>-L.jpg` downloaded into
   `data/covers/<bookid>.jpg` and served from `/api/covers/…`, so the shelf never
   hot-links a third party.
4. **Thumbnails** — the add dialog's previews come from the same cache via
   `/api/thumb/:id`, so the browser never hot-links a third party either.
5. **Spine colour** — the browser draws the cover onto a canvas, samples it
   (`getImageData`), averages the dominant 4-bit colour buckets, lifts near-black
   art and calms near-white art, then saves the hex with
   `POST /api/books/:id/spine`. The spine gradient, its two foil bands and the
   ink colour of the lettering are all derived from that one value.

Already have a shelf of files? **Settings → Fetch missing covers** runs the same
lookup for every scanned book, and **Rescan** never overwrites your edits.

---

## Editing (full CRUD)

| Action | Where |
|---|---|
| **Create** | `+ Add book` → search Open Library by name, pick a result, or "add offline" and type it in yourself |
| **Read** | click any spine → cover, blurb, genres, excerpt/opening line, diary entry, clerk card |
| **Update** | the pencil in the book sheet: title, author, subtitle, year, pages, genres, description, cover URL, spine colour, refetch from Open Library |
| **Delete** | the bin in the book sheet (click twice to arm). Books added by hand are removed for good; a scanned book is only hidden and its file is untouched — Settings offers "Put N back" |

---

## The Letterboxd features (for books)

| Letterboxd | Here |
|---|---|
| Film posters / diary | Book spines / **Diary** with date, rating, review |
| ½-star ratings | **0.5–5 stars**, half-star click areas, click again to clear |
| ♥ like | **♡ like**, with orange state |
| Watched / watchlist | **Read / Reading / To read** shelf states |
| Rerewatching | **Reread** flag on diary entries |
| Lists | **Lists** ("shelves within the shelf"), add/remove books |
| Activity feed | **Recent activity** panel on the shelf page |
| Stats | **Stats** page: owned, read %, average rating, rating histogram, most-read authors |

Persistence is a single pretty-printed `data/store.json` on the server, written
atomically on every change, so your shelf survives restarts.

---

## The stock: three ways to connect your books

Open **Sources** in the top bar.

1. **Folder (default).** Any server-side path. Recursively scanned
   (`pdf, epub, mobi, azw3, txt, md, docx, rtf, djvu, fb2, cbz, odt, html`).
   Files named `Author - Title.ext` produce the best spines; `Title (Author).ext`
   also works, and a subfolder name is used as the author if the file has none.
   Set `BOOKREEL_LIBRARY=/path/to/books` instead of using the UI if you prefer.
2. **GitHub.** `owner/repo` (+ optional branch and subfolder). Public repos work
   with no setup via the GitHub REST API; private repos need a token in the form
   or `GITHUB_TOKEN` in the environment. Each spine links back to the blob.
3. **Google Drive.** Folder ID + OAuth access token (`GOOGLE_ACCESS_TOKEN`, or
   pasted into the form). A `GOOGLE_API_KEY` is enough for public folders. Drive
   needs OAuth — there is no anonymous listing.

The chosen source is remembered in `data/source.json`; **Rescan** re-reads it.

---

## The AI part: a clerk with one narrow job

`POST /api/ai/book { bookId }`

It answers **only** about books on your shelf, and nothing else. Two
independent guards:

1. **The server refuses the request unless `bookId` is a file that really is in
   the scanned library** — an unknown id returns `403` with
   *"Bookreel's clerk only answers about books on your shelf."* There is no free
   prompt field to smuggle anything else through.
2. **The prompt is a narrow contract**: describe this one book, return one fixed
   JSON object (title, author, year, pages, genres, summary, themes, tone, three
   read-alikes, famous opening line, one publication fact, confidence). Anything
   outside that shape is discarded, and the reply is parsed leniently but never
   trusted for fields it did not return.

Fallback chain, always labelled in the UI:

| source badge | when |
|---|---|
| `llm · <model>` | a real call to your endpoint succeeded |
| `local cache` | no key, or the call failed → `data/book_facts.json` (13 classics, hand-checked) |
| `not connected` | neither → an honest stub that says it does not know |

It never silently invents facts.

### Configure the LLM

Open **Settings → AI clerk** to select NVIDIA, OpenAI, Groq, OpenRouter,
offline mode or the server environment. Each hosted provider keeps its own
model and key. Changes apply to the next description request.

Keys are stored in plaintext in `data/clerk.private` (excluded from Git).
Keep this file private and outside the frontend and library folders.
Choose **Server environment** for custom OpenAI-compatible endpoints.

Any OpenAI-compatible chat-completions endpoint:

```bash
export LLM_API_KEY="sk-..."                  # required to leave cache mode
export LLM_BASE_URL="https://api.openai.com/v1"  # default
export LLM_MODEL="gpt-4o-mini"               # default
```

Works equally with OpenRouter, Groq, Together, vLLM, LM Studio or Ollama
(`http://localhost:11434/v1`, model `llama3.1`). The key never reaches the
browser — only the Rust server talks to the provider.

---

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | liveness |
| GET | `/api/config` | source, counts, LLM status, token presence |
| GET | `/api/library` | every scanned book |
| POST | `/api/rescan` | re-read the current source |
| POST | `/api/sources/folder` | `{path}` |
| POST | `/api/sources/github` | `{repo, ref?, subpath?, token?}` |
| POST | `/api/sources/drive` | `{folderId, token?}` |
| GET | `/api/state` | profile, shelf, diary, lists |
| POST | `/api/diary` | `{bookId, rating 0-10, review, liked, reread, readOn}` |
| DELETE | `/api/diary/:id` | remove an entry |
| POST | `/api/shelf` | `{bookId, status: read\|reading\|tbr\|none, liked?, rating?}` |
| POST | `/api/lists` | `{name, description?, bookIds?}` |
| POST | `/api/lists/:id/books` | `{bookId}` |
| DELETE | `/api/lists/:id/books/:bookId` | remove book from list |
| DELETE | `/api/lists/:id` | delete list |
| GET | `/api/books/search?q=` | Open Library lookup by name (no library write) |
| POST | `/api/books` | `{title, author?, …}` → new book, cover + metadata attached |
| PATCH | `/api/books/:id` | edit any field, `refetch:true` re-runs the lookup |
| DELETE | `/api/books/:id` | remove a manual book / hide a scanned one |
| POST | `/api/books/:id/cover` | re-fetch just the artwork |
| POST | `/api/books/:id/spine` | `{color:"#rrggbb"}` |
| POST | `/api/books/auto-covers` | `{limit?}` → fetch covers for missing spines |
| POST | `/api/books/unhide-all` | put every hidden book back on the shelf |
| GET | `/api/covers/:file` | artwork bytes from `data/covers/` |
| GET | `/api/thumb/:id` | cached Open Library thumbnail for the add dialog |
| GET | `/api/books/:id/excerpt` | first ~2400 chars of a local text file |
| GET | `/api/ai/status` | is the clerk connected |
| POST | `/api/ai/book` | `{bookId}` → description card |

---

## Demo data

`data/store.json` ships with a small starter diary (3 entries, 2 lists, a few
shelf states) so the room is not empty on first open. Reset it at any time:

```bash
python3 scripts/seed_demo.py     # restore the demo diary
rm data/store.json               # or start with a completely clean shelf
```

The 13 spines in `library/` are public-domain classics stored as small `.md`
files — handy for testing the scanner, the excerpt reader and the clerk. Point
the folder source at your own documents to replace them.

## Notes & limits

* Ratings are stored as `0..10` half-star units (Letterboxd's own scheme).
* Excerpts only work for local text formats; for GitHub/Drive the "Open file"
  button links to the original.
* Drive scans one folder level (no recursion).
* Covers come from Open Library (no key, no quota on this endpoint — Google Books'
  anonymous quota is already exhausted, so it is not used).
* Everything is local-first: plain JSON files, no accounts, no telemetry.
