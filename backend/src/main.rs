// Bookreel — the library you own, as furniture.
// axum HTTP server: static frontend + JSON API (stock, catalogue CRUD, covers,
// scope-locked LLM clerk).

mod ai;
mod catalog;
mod clerk;
mod covers;
mod sources;
mod store;

use axum::{
    extract::{Path as AxPath, Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{delete, get, patch, post},
    Json, Router,
};
use catalog::{Catalog, Patch};
use serde::Deserialize;
use serde_json::json;
use sources::{Book, SourceCfg};
use std::path::PathBuf;
use std::sync::{Arc, RwLock};
use store::{DiaryEntry, List, ShelfEntry, Store};
use tower_http::services::{ServeDir, ServeFile};

struct Library {
    source: SourceCfg,
    books: Vec<Book>,
    scanned_at: u64,
    error: Option<String>,
}

struct Inner {
    library: RwLock<Library>,
    store: RwLock<Store>,
    catalog: RwLock<Catalog>,
    clerk: RwLock<clerk::Settings>,
    root: PathBuf,
    data: PathBuf,
}

type AppState = Arc<Inner>;

fn err(status: StatusCode, msg: impl Into<String>) -> axum::response::Response {
    (status, Json(json!({ "error": msg.into() }))).into_response()
}

fn load_source(data: &PathBuf) -> SourceCfg {
    let p = data.join("source.json");
    let default_path = std::env::var("BOOKREEL_LIBRARY").ok().unwrap_or_else(|| "library".to_string());
    match std::fs::read_to_string(&p).ok().and_then(|t| serde_json::from_str::<SourceCfg>(&t).ok()) {
        Some(SourceCfg::Folder { path }) if !path.is_empty() => SourceCfg::Folder { path },
        Some(other) => other,
        None => SourceCfg::Folder { path: default_path },
    }
}

fn save_source(data: &PathBuf, cfg: &SourceCfg) {
    let _ = std::fs::create_dir_all(data);
    if let Ok(txt) = serde_json::to_string_pretty(cfg) {
        let _ = std::fs::write(data.join("source.json"), txt);
    }
}

fn scan(cfg: &SourceCfg) -> Result<Vec<Book>, String> {
    match cfg {
        SourceCfg::Folder { path } => sources::scan_folder(&PathBuf::from(path)),
        SourceCfg::Github { repo, git_ref, subpath } => {
            let token = std::env::var("GITHUB_TOKEN").ok();
            sources::scan_github(repo, git_ref, subpath, token.as_deref())
        }
        SourceCfg::Drive { folder_id } => {
            let token = std::env::var("GOOGLE_ACCESS_TOKEN").ok();
            let key = std::env::var("GOOGLE_API_KEY").ok();
            sources::scan_drive(folder_id, token.as_deref(), key.as_deref())
        }
    }
}

/// Rescan the stock, then layer the catalogue (edits + manual books) on top.
fn rebuild(inner: &Inner) {
    let source = inner.library.read().unwrap().source.clone();
    let scanned = scan(&source);
    let catalog = inner.catalog.read().unwrap();
    let mut lib = inner.library.write().unwrap();
    match scanned {
        Ok(mut books) => {
            catalog.apply(&mut books);
            lib.books = books;
            lib.error = None;
        }
        Err(e) => {
            eprintln!("[scan] {e}");
            // keep manual books usable even when the folder is gone
            let mut only_manual = Vec::new();
            catalog.apply(&mut only_manual);
            lib.books = only_manual;
            lib.error = Some(e);
        }
    }
    lib.scanned_at = store::now_ms();
}

fn find_book(st: &AppState, book_id: &str) -> Option<Book> {
    let lib = st.library.read().unwrap();
    lib.books.iter().find(|b| b.id == book_id).cloned()
}

// ---------------------------------------------------------------- basics

async fn health() -> impl IntoResponse {
    Json(json!({"ok": true, "app": "bookreel"}))
}

async fn config(State(st): State<AppState>) -> impl IntoResponse {
    let lib = st.library.read().unwrap();
    let cat = st.catalog.read().unwrap();
    Json(json!({
        "source": lib.source,
        "libraryRoot": st.root.to_string_lossy(),
        "bookCount": lib.books.len(),
        "manualCount": cat.manual.len(),
        "withCovers": lib.books.iter().filter(|b| b.cover.is_some()).count(),
        "hiddenCount": cat.hidden_count(),
        "scanError": lib.error,
        "scannedAt": lib.scanned_at,
        "llm": st.clerk.read().unwrap().status(&st.data),
        "env": {
            "github": std::env::var("GITHUB_TOKEN").is_ok(),
            "drive": std::env::var("GOOGLE_ACCESS_TOKEN").is_ok(),
        }
    }))
}

async fn unhide_all(State(st): State<AppState>) -> impl IntoResponse {
    let restored = {
        let mut cat = st.catalog.write().unwrap();
        let n = cat.unhide_all();
        let _ = cat.save(&st.data);
        n
    };
    rebuild(&st);
    let count = st.library.read().unwrap().books.len();
    Json(json!({ "ok": true, "restored": restored, "count": count }))
}

async fn library(State(st): State<AppState>) -> impl IntoResponse {
    let lib = st.library.read().unwrap();
    Json(json!({
        "books": lib.books,
        "source": lib.source,
        "scannedAt": lib.scanned_at,
        "count": lib.books.len(),
        "error": lib.error,
    }))
}

async fn do_rescan(State(st): State<AppState>) -> impl IntoResponse {
    rebuild(&st);
    let lib = st.library.read().unwrap();
    Json(json!({"ok": true, "count": lib.books.len(), "error": lib.error}))
}

// ---------------------------------------------------------------- sources

#[derive(Deserialize)]
struct FolderReq {
    path: String,
}

async fn set_folder(State(st): State<AppState>, Json(req): Json<FolderReq>) -> impl IntoResponse {
    let path = req.path.trim().to_string();
    if path.is_empty() {
        return err(StatusCode::BAD_REQUEST, "path required");
    }
    match scan(&SourceCfg::Folder { path: path.clone() }) {
        Err(e) => err(StatusCode::BAD_REQUEST, e),
        Ok(_) => {
            let cfg = SourceCfg::Folder { path };
            save_source(&st.data, &cfg);
            st.library.write().unwrap().source = cfg;
            rebuild(&st);
            let lib = st.library.read().unwrap();
            Json(json!({"ok": true, "count": lib.books.len()})).into_response()
        }
    }
}

#[derive(Deserialize)]
struct GithubReq {
    repo: String,
    #[serde(rename = "ref", default)]
    git_ref: String,
    #[serde(default)]
    subpath: String,
    #[serde(default)]
    token: Option<String>,
}

async fn set_github(State(st): State<AppState>, Json(req): Json<GithubReq>) -> impl IntoResponse {
    let repo = req.repo.trim().to_string();
    let git_ref = req.git_ref.trim().to_string();
    let subpath = req.subpath.trim().to_string();
    let token = req.token.filter(|t| !t.trim().is_empty()).or_else(|| std::env::var("GITHUB_TOKEN").ok());
    match sources::scan_github(&repo, &git_ref, &subpath, token.as_deref()) {
        Err(e) => err(StatusCode::BAD_GATEWAY, e),
        Ok(_) => {
            let cfg = SourceCfg::Github { repo, git_ref, subpath };
            save_source(&st.data, &cfg);
            st.library.write().unwrap().source = cfg;
            rebuild(&st);
            let lib = st.library.read().unwrap();
            Json(json!({"ok": true, "count": lib.books.len()})).into_response()
        }
    }
}

#[derive(Deserialize)]
struct DriveReq {
    #[serde(rename = "folderId")]
    folder_id: String,
    #[serde(default)]
    token: Option<String>,
}

async fn set_drive(State(st): State<AppState>, Json(req): Json<DriveReq>) -> impl IntoResponse {
    let token = req.token.filter(|t| !t.trim().is_empty()).or_else(|| std::env::var("GOOGLE_ACCESS_TOKEN").ok());
    let key = std::env::var("GOOGLE_API_KEY").ok();
    match sources::scan_drive(&req.folder_id, token.as_deref(), key.as_deref()) {
        Err(e) => err(StatusCode::BAD_GATEWAY, e),
        Ok(_) => {
            let cfg = SourceCfg::Drive { folder_id: req.folder_id };
            save_source(&st.data, &cfg);
            st.library.write().unwrap().source = cfg;
            rebuild(&st);
            let lib = st.library.read().unwrap();
            Json(json!({"ok": true, "count": lib.books.len()})).into_response()
        }
    }
}

// ---------------------------------------------------------------- book CRUD

#[derive(Deserialize)]
struct SearchQ {
    #[serde(default)]
    q: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    author: String,
}

async fn search_books(Query(q): Query<SearchQ>) -> impl IntoResponse {
    // A title + author pair goes through the fielded lookup: it ranks the exact work
    // first instead of drowning it in study guides that merely mention the name.
    let res = if !q.title.trim().is_empty() {
        covers::search_title_author(&q.title, &q.author)
    } else {
        covers::search(&q.q)
    };
    match res {
        Ok(list) => Json(json!({ "results": list })).into_response(),
        Err(e) => err(StatusCode::BAD_GATEWAY, e),
    }
}

/// Thumbnails for the add dialog: same-origin, cached on disk, and only ever for
/// Open Library cover ids so the browser never has to reach a third party.
async fn serve_thumb(State(st): State<AppState>, AxPath(id): AxPath<String>) -> impl IntoResponse {
    if id.is_empty() || id.len() > 12 || !id.chars().all(|c| c.is_ascii_digit()) {
        return err(StatusCode::BAD_REQUEST, "bad cover id").into_response();
    }
    let dir = st.data.join("covers");
    let path = dir.join(format!("thumb_{id}.jpg"));
    if let Ok(bytes) = std::fs::read(&path) {
        return ([(header::CONTENT_TYPE, "image/jpeg"), (header::CACHE_CONTROL, "public, max-age=2592000")], bytes)
            .into_response();
    }
    let url = format!("https://covers.openlibrary.org/b/id/{id}-M.jpg");
    match covers::download(&url) {
        Ok((bytes, _ext)) => {
            let _ = std::fs::create_dir_all(&dir);
            let _ = std::fs::write(&path, &bytes);
            ([(header::CONTENT_TYPE, "image/jpeg"), (header::CACHE_CONTROL, "public, max-age=2592000")], bytes)
                .into_response()
        }
        Err(e) => err(StatusCode::NOT_FOUND, e),
    }
}

#[derive(Deserialize)]
struct NewBookReq {
    title: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    subtitle: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    year: String,
    #[serde(default)]
    pages: String,
    #[serde(default)]
    genres: Vec<String>,
    /// remote cover url from a search result
    #[serde(rename = "coverUrl", default)]
    cover_url: String,
    /// provider work key, used to fetch the blurb
    #[serde(rename = "providerId", default)]
    provider_id: String,
    #[serde(default)]
    spine: String,
    /// skip the automatic cover + metadata lookup
    #[serde(default)]
    offline: bool,
}

async fn create_book(State(st): State<AppState>, Json(req): Json<NewBookReq>) -> impl IntoResponse {
    let title = req.title.trim().to_string();
    if title.is_empty() {
        return err(StatusCode::BAD_REQUEST, "a book needs a name");
    }
    let st2 = st.clone();
    let created = tokio::task::spawn_blocking(move || -> Result<Book, String> {
        let mut book = Book::new(format!(
            "m{:x}",
            sources::fnv(&format!("{}|{}|{}", title, req.author, store::now_ms()))
        ));
        book.title = title.clone();
        book.author = req.author.trim().to_string();
        book.subtitle = req.subtitle.trim().to_string();
        book.description = req.description.trim().to_string();
        book.year = req.year.trim().to_string();
        book.pages = req.pages.trim().to_string();
        book.genres = req.genres.clone();
        book.source = "manual".into();
        book.manual = true;
        book.format = "manual".into();
        if !req.spine.trim().is_empty() {
            book.spine = Some(req.spine.trim().to_string());
        }

        // blurb from the provider when we only have a work key
        if book.description.is_empty() && !req.provider_id.is_empty() {
            let (desc, genres) = covers::work_details(&req.provider_id);
            book.description = desc;
            if book.genres.is_empty() {
                book.genres = genres;
            }
        }

        // cover: the chosen search result's artwork, or look one up by name
        let remote = req.cover_url.trim().to_string();
        if !remote.is_empty() {
            match covers::download(&remote) {
                Ok((bytes, ext)) => {
                    let path = covers::save_cover(&st2.data, &book.id, &bytes, &ext)?;
                    book.cover = Some(path);
                }
                Err(e) => eprintln!("[cover] {e}"),
            }
        } else if !req.offline {
            match covers::attach_cover_by_name(&st2.data, &book.id, &book.title, &book.author) {
                Ok((path, cand)) => {
                    book.cover = Some(path);
                    if let Some(c) = cand {
                        if book.author.is_empty() && !c.author.is_empty() { book.author = c.author; }
                        if book.year.is_empty() && !c.year.is_empty() { book.year = c.year; }
                        if book.pages.is_empty() && !c.pages.is_empty() { book.pages = c.pages; }
                        if book.genres.is_empty() && !c.genres.is_empty() { book.genres = c.genres.clone(); }
                        if book.subtitle.is_empty() && !c.subtitle.is_empty() { book.subtitle = c.subtitle; }
                        if book.description.is_empty() && !c.provider_id.is_empty() {
                            let (desc, genres) = covers::work_details(&c.provider_id);
                            book.description = desc;
                            if book.genres.is_empty() && !genres.is_empty() { book.genres = genres; }
                        }
                    }
                }
                Err(e) => eprintln!("[cover] {}: {e}", book.title),
            }
        }
        if book.description.chars().count() > 1200 {
            let cut: String = book.description.chars().take(1180).collect();
            book.description = format!("{}…", cut.trim_end());
        }
        let mut cat = st2.catalog.write().unwrap();
        cat.add_manual(book.clone());
        let _ = cat.save(&st2.data);
        Ok(book)
    })
    .await;

    match created {
        Ok(Ok(book)) => {
            rebuild(&st);
            let fresh = find_book(&st, &book.id).unwrap_or(book);
            Json(json!({"ok": true, "book": fresh})).into_response()
        }
        Ok(Err(e)) => err(StatusCode::BAD_GATEWAY, e),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Deserialize)]
struct PatchReq {
    #[serde(flatten)]
    patch: Patch,
    /// optional remote artwork to download and attach
    #[serde(rename = "coverUrl", default)]
    cover_url: String,
    /// re-run the provider lookup for this book (title/author/blurb/cover)
    #[serde(default)]
    refetch: bool,
}

async fn update_book(
    State(st): State<AppState>,
    AxPath(id): AxPath<String>,
    Json(mut req): Json<PatchReq>,
) -> impl IntoResponse {
    let book = match find_book(&st, &id) {
        Some(b) => b,
        None => return err(StatusCode::NOT_FOUND, "no such book on this shelf"),
    };
    let st2 = st.clone();
    let id2 = id.clone();
    let result = tokio::task::spawn_blocking(move || -> Result<(), String> {
        let mut patch = std::mem::take(&mut req.patch);

        if req.refetch {
            if let Ok((path, cand)) = covers::attach_cover_by_name(&st2.data, &id2, &book.title, &book.author) {
                patch.cover = Some(path);
                if let Some(c) = cand {
                    if book.description.is_empty() && !c.provider_id.is_empty() {
                        let (desc, genres) = covers::work_details(&c.provider_id);
                        if !desc.is_empty() {
                            patch.description = Some(desc);
                        }
                        if book.genres.is_empty() && !genres.is_empty() {
                            patch.genres = Some(genres);
                        }
                    }
                    if book.year.is_empty() && !c.year.is_empty() {
                        patch.year = Some(c.year);
                    }
                    if book.pages.is_empty() && !c.pages.is_empty() {
                        patch.pages = Some(c.pages);
                    }
                    if book.author.is_empty() && !c.author.is_empty() {
                        patch.author = Some(c.author);
                    }
                }
            } else if patch.cover.is_none() {
                return Err("could not find cover artwork for this book".into());
            }
        }

        if !req.cover_url.trim().is_empty() {
            let (bytes, ext) = covers::download(req.cover_url.trim())?;
            let path = covers::save_cover(&st2.data, &id2, &bytes, &ext)?;
            patch.cover = Some(path);
        }

        let mut cat = st2.catalog.write().unwrap();
        if cat.is_manual(&id2) {
            if let Some(m) = cat.manual.iter_mut().find(|b| b.id == id2) {
                if let Some(v) = &patch.title { m.title = v.clone(); }
                if let Some(v) = &patch.author { m.author = v.clone(); }
                if let Some(v) = &patch.subtitle { m.subtitle = v.clone(); }
                if let Some(v) = &patch.description { m.description = v.clone(); }
                if let Some(v) = &patch.year { m.year = v.clone(); }
                if let Some(v) = &patch.pages { m.pages = v.clone(); }
                if let Some(v) = &patch.genres { m.genres = v.clone(); }
                if let Some(v) = &patch.cover { m.cover = if v.is_empty() { None } else { Some(v.clone()) }; }
                if let Some(v) = &patch.spine { m.spine = if v.is_empty() { None } else { Some(v.clone()) }; }
            }
        } else if !patch.is_empty() {
            cat.upsert(&id2, patch);
        }
        let _ = cat.save(&st2.data);
        Ok(())
    })
    .await;

    match result {
        Ok(Ok(())) => {
            rebuild(&st);
            match find_book(&st, &id) {
                Some(b) => Json(json!({"ok": true, "book": b})).into_response(),
                None => err(StatusCode::INTERNAL_SERVER_ERROR, "book vanished"),
            }
        }
        Ok(Err(e)) => err(StatusCode::BAD_GATEWAY, e),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

async fn delete_book(State(st): State<AppState>, AxPath(id): AxPath<String>) -> impl IntoResponse {
    if find_book(&st, &id).is_none() {
        return err(StatusCode::NOT_FOUND, "no such book on this shelf").into_response();
    }
    let mut cat = st.catalog.write().unwrap();
    let was_manual = cat.remove_manual(&id);
    if !was_manual {
        // scanned books live on disk: hide them from the shelf, keep the file
        cat.upsert(&id, Patch { hidden: Some(true), ..Default::default() });
    }
    let _ = cat.save(&st.data);
    drop(cat);
    // tidy up artwork
    if let Ok(entries) = std::fs::read_dir(st.data.join("covers")) {
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with(&id) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    rebuild(&st);
    let lib = st.library.read().unwrap();
    Json(json!({
        "ok": true,
        "mode": if was_manual { "deleted" } else { "hidden" },
        "count": lib.books.len()
    }))
    .into_response()
}

#[derive(Deserialize)]
struct CoverReq {
    #[serde(default)]
    url: String,
}

async fn attach_cover(
    State(st): State<AppState>,
    AxPath(id): AxPath<String>,
    Json(req): Json<CoverReq>,
) -> impl IntoResponse {
    let book = match find_book(&st, &id) {
        Some(b) => b,
        None => return err(StatusCode::NOT_FOUND, "no such book on this shelf"),
    };
    let st2 = st.clone();
    let id2 = id.clone();
    let work = tokio::task::spawn_blocking(move || -> Result<Patch, String> {
        let mut patch = Patch::default();
        if !req.url.trim().is_empty() {
            let (bytes, ext) = covers::download(req.url.trim())?;
            patch.cover = Some(covers::save_cover(&st2.data, &id2, &bytes, &ext)?);
            return Ok(patch);
        }
        let (path, cand) = covers::attach_cover_by_name(&st2.data, &id2, &book.title, &book.author)?;
        patch.cover = Some(path);
        if let Some(c) = cand {
            if book.description.is_empty() && !c.provider_id.is_empty() {
                let (desc, genres) = covers::work_details(&c.provider_id);
                if !desc.is_empty() {
                    patch.description = Some(desc);
                }
                if book.genres.is_empty() && !genres.is_empty() {
                    patch.genres = Some(genres);
                }
            }
            if book.year.is_empty() && !c.year.is_empty() { patch.year = Some(c.year); }
            if book.pages.is_empty() && !c.pages.is_empty() { patch.pages = Some(c.pages); }
            if book.author.is_empty() && !c.author.is_empty() { patch.author = Some(c.author); }
        }
        Ok(patch)
    })
    .await;

    match work {
        Ok(Ok(patch)) => {
            let mut cat = st.catalog.write().unwrap();
            if cat.is_manual(&id) {
                if let Some(m) = cat.manual.iter_mut().find(|b| b.id == id) {
                    if let Some(c) = &patch.cover { m.cover = Some(c.clone()); }
                    if let Some(d) = &patch.description { m.description = d.clone(); }
                    if let Some(y) = &patch.year { m.year = y.clone(); }
                    if let Some(p) = &patch.pages { m.pages = p.clone(); }
                    if let Some(g) = &patch.genres { m.genres = g.clone(); }
                    if let Some(a) = &patch.author { m.author = a.clone(); }
                }
            } else {
                cat.upsert(&id, patch);
            }
            let _ = cat.save(&st.data);
            drop(cat);
            rebuild(&st);
            match find_book(&st, &id) {
                Some(b) => Json(json!({"ok": true, "book": b})).into_response(),
                None => err(StatusCode::INTERNAL_SERVER_ERROR, "book vanished"),
            }
        }
        Ok(Err(e)) => err(StatusCode::BAD_GATEWAY, e),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Deserialize)]
struct SpineReq {
    color: String,
}

fn is_hex(s: &str) -> bool {
    let t = s.trim();
    t.len() == 7 && t.starts_with('#') && t[1..].chars().all(|c| c.is_ascii_hexdigit())
}

async fn set_spine(
    State(st): State<AppState>,
    AxPath(id): AxPath<String>,
    Json(req): Json<SpineReq>,
) -> impl IntoResponse {
    if !is_hex(&req.color) {
        return err(StatusCode::BAD_REQUEST, "color must be #rrggbb").into_response();
    }
    if find_book(&st, &id).is_none() {
        return err(StatusCode::NOT_FOUND, "no such book on this shelf").into_response();
    }
    let mut cat = st.catalog.write().unwrap();
    let color = req.color.trim().to_lowercase();
    if let Some(m) = cat.manual.iter_mut().find(|b| b.id == id) {
        m.spine = Some(color.clone());
    } else {
        cat.upsert(&id, Patch { spine: Some(color), ..Default::default() });
    }
    let _ = cat.save(&st.data);
    Json(json!({"ok": true})).into_response()
}

#[derive(Deserialize)]
struct AutoCoverReq {
    #[serde(default = "default_limit")]
    limit: usize,
}

fn default_limit() -> usize {
    12
}

/// Fill in covers for books that have none (and their blurbs, when missing).
async fn auto_covers(State(st): State<AppState>, Json(req): Json<AutoCoverReq>) -> impl IntoResponse {
    let limit = req.limit.clamp(1, 40);
    let st2 = st.clone();
    let done = tokio::task::spawn_blocking(move || -> Result<Vec<Book>, String> {
        let targets: Vec<Book> = {
            let lib = st2.library.read().unwrap();
            lib.books.iter().filter(|b| b.cover.is_none()).take(limit).cloned().collect()
        };
        let mut updated: Vec<Book> = Vec::new();
        for book in targets {
            match covers::attach_cover_by_name(&st2.data, &book.id, &book.title, &book.author) {
                Ok((path, cand)) => {
                    let mut patch = Patch { cover: Some(path), ..Default::default() };
                    if let Some(c) = cand {
                        if book.description.is_empty() && !c.provider_id.is_empty() {
                            let (desc, genres) = covers::work_details(&c.provider_id);
                            if !desc.is_empty() {
                                patch.description = Some(desc);
                            }
                            if book.genres.is_empty() && !genres.is_empty() {
                                patch.genres = Some(genres);
                            }
                        }
                        if book.year.is_empty() && !c.year.is_empty() { patch.year = Some(c.year); }
                        if book.pages.is_empty() && !c.pages.is_empty() { patch.pages = Some(c.pages); }
                    }
                    let mut cat = st2.catalog.write().unwrap();
                    if cat.is_manual(&book.id) {
                        if let Some(m) = cat.manual.iter_mut().find(|b| b.id == book.id) {
                            if let Some(c) = &patch.cover { m.cover = Some(c.clone()); }
                            if let Some(d) = &patch.description { m.description = d.clone(); }
                            if let Some(y) = &patch.year { m.year = y.clone(); }
                            if let Some(p) = &patch.pages { m.pages = p.clone(); }
                        }
                    } else {
                        cat.upsert(&book.id, patch);
                    }
                    let _ = cat.save(&st2.data);
                    updated.push(book);
                }
                Err(e) => eprintln!("[auto-cover] {}: {e}", book.title),
            }
        }
        Ok(updated)
    })
    .await;

    match done {
        Ok(Ok(updated)) => {
            rebuild(&st);
            Json(json!({"ok": true, "updated": updated.len()})).into_response()
        }
        Ok(Err(e)) => err(StatusCode::BAD_GATEWAY, e),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

async fn serve_cover(State(st): State<AppState>, AxPath(file): AxPath<String>) -> impl IntoResponse {
    if file.contains('/') || file.contains("..") {
        return err(StatusCode::BAD_REQUEST, "bad cover name").into_response();
    }
    let path = st.data.join("covers").join(&file);
    match std::fs::read(&path) {
        Ok(bytes) => {
            let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
            let mime = match ext.as_str() {
                "png" => "image/png",
                "webp" => "image/webp",
                "gif" => "image/gif",
                _ => "image/jpeg",
            };
            ([(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "public, max-age=604800")], bytes)
                .into_response()
        }
        Err(_) => err(StatusCode::NOT_FOUND, "no such cover"),
    }
}

// ---------------------------------------------------------------- user state

async fn get_state(State(st): State<AppState>) -> impl IntoResponse {
    let s = st.store.read().unwrap();
    Json(json!({
        "profile": s.profile,
        "shelf": s.shelf,
        "diary": s.diary,
        "lists": s.lists,
    }))
}

#[derive(Deserialize)]
struct DiaryReq {
    #[serde(rename = "bookId")]
    book_id: String,
    #[serde(default)]
    rating: u8,
    #[serde(default)]
    review: String,
    #[serde(default)]
    liked: bool,
    #[serde(default)]
    reread: bool,
    #[serde(rename = "readOn", default)]
    read_on: String,
}

async fn add_diary(State(st): State<AppState>, Json(req): Json<DiaryReq>) -> impl IntoResponse {
    let book = match find_book(&st, &req.book_id) {
        Some(b) => b,
        None => return err(StatusCode::NOT_FOUND, "This shelf does not hold that book."),
    };
    let read_on = if req.read_on.trim().is_empty() {
        civil_from_days((store::now_ms() / 1000 / 86_400) as i64)
    } else {
        req.read_on.trim().to_string()
    };
    let entry = DiaryEntry {
        id: format!("e{:x}", store::now_ms() ^ sources::fnv(&req.book_id)),
        book_id: book.id.clone(),
        title: book.title.clone(),
        author: book.author.clone(),
        rating: req.rating.min(10),
        review: req.review.trim().to_string(),
        liked: req.liked,
        reread: req.reread,
        read_on,
        created_at: store::now_ms(),
    };
    let mut s = st.store.write().unwrap();
    s.diary.insert(0, entry.clone());
    s.shelf.insert(
        book.id.clone(),
        ShelfEntry { status: "read".into(), liked: req.liked, rating: req.rating.min(10) },
    );
    let _ = store::save(&st.data, &s);
    Json(json!({"ok": true, "entry": entry})).into_response()
}

async fn del_diary(State(st): State<AppState>, AxPath(id): AxPath<String>) -> impl IntoResponse {
    let mut s = st.store.write().unwrap();
    let before = s.diary.len();
    s.diary.retain(|e| e.id != id);
    let removed = s.diary.len() != before;
    let _ = store::save(&st.data, &s);
    Json(json!({"ok": removed}))
}

#[derive(Deserialize)]
struct ShelfReq {
    #[serde(rename = "bookId")]
    book_id: String,
    status: String,
    #[serde(default)]
    liked: Option<bool>,
    #[serde(default)]
    rating: Option<u8>,
}

async fn set_shelf(State(st): State<AppState>, Json(req): Json<ShelfReq>) -> impl IntoResponse {
    if find_book(&st, &req.book_id).is_none() {
        return err(StatusCode::NOT_FOUND, "This shelf does not hold that book.").into_response();
    }
    let mut s = st.store.write().unwrap();
    let status = req.status.to_lowercase();
    if status == "none" {
        s.shelf.remove(&req.book_id);
    } else {
        let e = s.shelf.entry(req.book_id.clone()).or_insert_with(ShelfEntry::default);
        e.status = if ["read", "reading", "tbr"].contains(&status.as_str()) { status } else { "read".into() };
        if let Some(l) = req.liked { e.liked = l; }
        if let Some(r) = req.rating { e.rating = r.min(10); }
    }
    let _ = store::save(&st.data, &s);
    Json(json!({"ok": true})).into_response()
}

#[derive(Deserialize)]
struct ListReq {
    name: String,
    #[serde(default)]
    description: String,
    #[serde(rename = "bookIds", default)]
    book_ids: Vec<String>,
}

async fn add_list(State(st): State<AppState>, Json(req): Json<ListReq>) -> impl IntoResponse {
    let name = req.name.trim().to_string();
    if name.is_empty() {
        return err(StatusCode::BAD_REQUEST, "name required");
    }
    let list = List {
        id: format!("l{:x}", store::now_ms()),
        name,
        description: req.description.trim().to_string(),
        book_ids: req.book_ids,
        created_at: store::now_ms(),
    };
    let mut s = st.store.write().unwrap();
    s.lists.push(list.clone());
    let _ = store::save(&st.data, &s);
    Json(json!({"ok": true, "list": list})).into_response()
}

#[derive(Deserialize)]
struct ListBookReq {
    #[serde(rename = "bookId")]
    book_id: String,
}

async fn add_to_list(
    State(st): State<AppState>,
    AxPath(id): AxPath<String>,
    Json(req): Json<ListBookReq>,
) -> impl IntoResponse {
    let mut s = st.store.write().unwrap();
    match s.lists.iter_mut().find(|l| l.id == id) {
        Some(l) => {
            if !l.book_ids.contains(&req.book_id) {
                l.book_ids.push(req.book_id);
            }
            let _ = store::save(&st.data, &s);
            Json(json!({"ok": true})).into_response()
        }
        None => err(StatusCode::NOT_FOUND, "no such list"),
    }
}

async fn del_list(State(st): State<AppState>, AxPath(id): AxPath<String>) -> impl IntoResponse {
    let mut s = st.store.write().unwrap();
    s.lists.retain(|l| l.id != id);
    let _ = store::save(&st.data, &s);
    Json(json!({"ok": true}))
}

async fn remove_from_list(
    State(st): State<AppState>,
    AxPath((id, book_id)): AxPath<(String, String)>,
) -> impl IntoResponse {
    let mut s = st.store.write().unwrap();
    if let Some(l) = s.lists.iter_mut().find(|l| l.id == id) {
        l.book_ids.retain(|b| b != &book_id);
    }
    let _ = store::save(&st.data, &s);
    Json(json!({"ok": true}))
}

async fn excerpt(State(st): State<AppState>, AxPath(id): AxPath<String>) -> impl IntoResponse {
    let book = match find_book(&st, &id) {
        Some(b) => b,
        None => return err(StatusCode::NOT_FOUND, "unknown book").into_response(),
    };
    let lib = st.library.read().unwrap();
    if let SourceCfg::Folder { .. } = lib.source {
        match sources::excerpt(&st.root, &book.rel_path, 2400) {
            Some(text) => Json(json!({"excerpt": text, "kind": "text"})).into_response(),
            None => Json(json!({"excerpt": "", "kind": "none", "link": book.link})).into_response(),
        }
    } else {
        Json(json!({"excerpt": "", "kind": "remote", "link": book.link})).into_response()
    }
}

async fn ai_status(State(st): State<AppState>) -> impl IntoResponse {
    Json(st.clerk.read().unwrap().status(&st.data))
}

async fn ai_settings(State(st): State<AppState>, Json(input): Json<clerk::Update>) -> impl IntoResponse {
    match st.clerk.write().unwrap().update(&st.data, input) {
        Ok(status) => Json(status).into_response(),
        Err(message) => err(StatusCode::BAD_REQUEST, message),
    }
}

#[derive(Deserialize)]
struct AiReq {
    #[serde(rename = "bookId")]
    book_id: String,
}

async fn ai_book(State(st): State<AppState>, Json(req): Json<AiReq>) -> impl IntoResponse {
    // Hard scope gate: the id must be a book that is physically on the shelf.
    let book = match find_book(&st, &req.book_id) {
        Some(b) => b,
        None => {
            return err(
                StatusCode::FORBIDDEN,
                "Bookreel's clerk only answers about books on your shelf. That book is not on your shelf.",
            )
        }
    };
    let llm = st.clerk.read().unwrap().client(&st.data);
    match tokio::task::spawn_blocking(move || llm.describe(&book)).await {
        Ok(answer) => Json(answer).into_response(),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, format!("ai task failed: {e}")),
    }
}

// ---------------------------------------------------------------- date helper

fn civil_from_days(z: i64) -> String {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}-{:02}", y, m, d)
}

// ---------------------------------------------------------------- main

#[tokio::main]
async fn main() {
    let root = PathBuf::from(std::env::var("BOOKREEL_LIBRARY").unwrap_or_else(|_| "library".into()));
    let data = PathBuf::from(std::env::var("BOOKREEL_DATA").unwrap_or_else(|_| "data".into()));
    let frontend = PathBuf::from(std::env::var("BOOKREEL_FRONTEND").unwrap_or_else(|_| "frontend".into()));
    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080);

    let source = load_source(&data);
    let catalog = Catalog::load(&data);
    let mut books = match scan(&source) {
        Ok(b) => b,
        Err(e) => {
            eprintln!("[scan] {e}");
            Vec::new()
        }
    };
    catalog.apply(&mut books);
    let store_doc = store::load(&data);
    let clerk = clerk::Settings::load(&data);
    println!(
        "[catalog] {} scanned + {} added by hand, {} with covers",
        books.len() - catalog.manual.len(),
        catalog.manual.len(),
        books.iter().filter(|b| b.cover.is_some()).count()
    );

    let inner = Arc::new(Inner {
        library: RwLock::new(Library {
            source,
            books,
            scanned_at: store::now_ms(),
            error: None,
        }),
        store: RwLock::new(store_doc),
        catalog: RwLock::new(catalog),
        clerk: RwLock::new(clerk),
        root,
        data,
    });

    let api = Router::new()
        .route("/health", get(health))
        .route("/config", get(config))
        .route("/books/unhide-all", post(unhide_all))
        .route("/library", get(library))
        .route("/rescan", post(do_rescan))
        .route("/sources/folder", post(set_folder))
        .route("/sources/github", post(set_github))
        .route("/sources/drive", post(set_drive))
        .route("/books/search", get(search_books))
        .route("/books", post(create_book))
        .route("/books/auto-covers", post(auto_covers))
        .route("/books/:id", patch(update_book).delete(delete_book))
        .route("/books/:id/cover", post(attach_cover))
        .route("/books/:id/spine", post(set_spine))
        .route("/books/:id/excerpt", get(excerpt))
        .route("/covers/:file", get(serve_cover))
        .route("/thumb/:id", get(serve_thumb))
        .route("/state", get(get_state))
        .route("/diary", post(add_diary))
        .route("/diary/:id", delete(del_diary))
        .route("/shelf", post(set_shelf))
        .route("/lists", post(add_list))
        .route("/lists/:id", delete(del_list))
        .route("/lists/:id/books", post(add_to_list))
        .route("/lists/:id/books/:book_id", delete(remove_from_list))
        .route("/ai/status", get(ai_status))
        .route("/ai/settings", post(ai_settings))
        .route("/ai/book", post(ai_book));

    let app = Router::new()
        .nest("/api", api)
        .fallback_service(
            ServeDir::new(&frontend).not_found_service(ServeFile::new(frontend.join("index.html"))),
        )
        .with_state(inner);

    let addr = format!("127.0.0.1:{port}");
    let listener = match tokio::net::TcpListener::bind(&addr).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("cannot bind {addr}: {e}");
            return;
        }
    };
    println!("bookreel listening on http://{addr}");
    if let Err(e) = axum::serve(listener, app).await {
        eprintln!("server error: {e}");
    }
}
