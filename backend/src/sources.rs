// "Stock": where the books come from.
//   folder -> a local document folder scanned with walkdir
//   github -> a GitHub repo tree read over the REST API
//   drive  -> a Google Drive folder read over the Drive REST API
//   manual -> books added by name in the UI (see catalog.rs)
//
// Every connector produces the same `Book` shape, so the UI does not care
// where a spine came from or whether it arrived with real cover artwork.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

pub const BOOK_EXTS: &[&str] = &[
    "pdf", "epub", "mobi", "azw3", "txt", "md", "markdown", "docx", "doc", "rtf", "djvu", "fb2",
    "cbz", "cbr", "odt", "html",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SourceCfg {
    Folder { path: String },
    Github { repo: String, #[serde(rename = "ref")] git_ref: String, subpath: String },
    Drive { folder_id: String },
}

impl Default for SourceCfg {
    fn default() -> Self {
        SourceCfg::Folder { path: String::new() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: String,
    pub title: String,
    pub author: String,
    pub subtitle: String,
    /// short blurb from the catalogue provider (or typed by hand)
    pub description: String,
    pub year: String,
    pub pages: String,
    pub genres: Vec<String>,
    /// "/api/covers/<file>" once a cover has been attached
    pub cover: Option<String>,
    /// dominant colour sampled from the cover, "#rrggbb"
    pub spine: Option<String>,
    pub file_name: String,
    pub rel_path: String,
    pub format: String,
    pub size: u64,
    /// stable 0..12 palette slot derived from the id (fallback when no cover)
    pub color: usize,
    pub link: String,
    pub folder: String,
    /// "folder" | "github" | "drive" | "manual"
    pub source: String,
    pub manual: bool,
    pub added_at: u64,
}

impl Book {
    pub fn new(id: String) -> Self {
        Book {
            color: color_for(&id),
            id,
            title: String::new(),
            author: String::new(),
            subtitle: String::new(),
            description: String::new(),
            year: String::new(),
            pages: String::new(),
            genres: Vec::new(),
            cover: None,
            spine: None,
            file_name: String::new(),
            rel_path: String::new(),
            format: String::new(),
            size: 0,
            link: String::new(),
            folder: String::new(),
            source: "folder".into(),
            manual: false,
            added_at: crate::store::now_ms(),
        }
    }
}

pub fn fnv(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn color_for(id: &str) -> usize {
    (fnv(id) % 12) as usize
}

fn ext_of(name: &str) -> String {
    Path::new(name)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn is_book_file(name: &str) -> bool {
    BOOK_EXTS.contains(&ext_of(name).as_str())
}

/// "Mary Shelley - Frankenstein.md" -> ("Mary Shelley", "Frankenstein")
/// "Frankenstein.md"              -> ("", "Frankenstein")
/// "Frankenstein (Mary Shelley)"  -> ("Mary Shelley", "Frankenstein")
pub fn parse_name(file_name: &str) -> (String, String) {
    let stem = Path::new(file_name)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| file_name.to_string());
    let stem = stem.replace('_', " ").trim().to_string();

    if let Some((left, right)) = stem.split_once(" - ") {
        let (a, b) = (left.trim(), right.trim());
        if !a.is_empty() && !b.is_empty() {
            return (title_case(a), title_case(b));
        }
    }
    if let Some(open) = stem.rfind('(') {
        if stem.ends_with(')') {
            let author = stem[open + 1..stem.len() - 1].trim();
            let title = stem[..open].trim();
            if !author.is_empty() && !title.is_empty() {
                return (title_case(author), title_case(title));
            }
        }
    }
    (String::new(), title_case(&stem))
}

fn title_case(s: &str) -> String {
    let small = ["a", "an", "and", "of", "the", "in", "on", "to", "for", "at", "by", "or", "de"];
    let mut out: Vec<String> = Vec::new();
    for (i, word) in s.split_whitespace().enumerate() {
        let lower = word.to_lowercase();
        if i > 0 && small.contains(&lower.as_str()) {
            out.push(lower);
        } else if word.chars().all(|c| c.is_uppercase() || !c.is_alphabetic()) && word.len() > 1 {
            out.push(word.to_string());
        } else {
            let mut cs = word.chars();
            match cs.next() {
                Some(f) => out.push(f.to_uppercase().collect::<String>() + cs.as_str()),
                None => {}
            }
        }
    }
    let joined = out.join(" ");
    if joined.len() > 3 && joined == joined.to_uppercase() && joined.chars().any(|c| c.is_lowercase()) {
        joined.to_lowercase()
    } else {
        joined
    }
}

// ---------------------------------------------------------------- folder

pub fn scan_folder(root: &Path) -> Result<Vec<Book>, String> {
    if !root.exists() {
        return Err(format!("folder not found: {}", root.display()));
    }
    if !root.is_dir() {
        return Err(format!("not a folder: {}", root.display()));
    }
    let mut books = Vec::new();
    for entry in WalkDir::new(root)
        .follow_links(false)
        .max_depth(6)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || !is_book_file(&name) {
            continue;
        }
        let rel = path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/");
        let (author, title) = parse_name(&name);
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        let folder = Path::new(&rel)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();
        let author = if author.is_empty() && !folder.is_empty() { title_case(&folder) } else { author };
        let id = format!("f{:x}", fnv(&rel));
        let mut b = Book::new(id);
        b.title = title;
        b.author = author;
        b.file_name = name;
        b.rel_path = rel;
        b.format = ext_of(&b.file_name);
        b.size = size;
        b.link = path.to_string_lossy().to_string();
        b.folder = folder;
        b.source = "folder".into();
        books.push(b);
        if books.len() >= 4000 {
            break;
        }
    }
    books.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(books)
}

/// Read a short excerpt for text-ish formats lying in the local folder.
pub fn excerpt(root: &Path, rel_path: &str, limit: usize) -> Option<String> {
    let full = root.join(rel_path);
    let canon_root = root.canonicalize().ok()?;
    let canon = full.canonicalize().ok()?;
    if !canon.starts_with(&canon_root) {
        return None;
    }
    let ext = ext_of(rel_path);
    if !matches!(ext.as_str(), "txt" | "md" | "markdown" | "html" | "rtf" | "fb2") {
        return None;
    }
    let raw = std::fs::read(&canon).ok()?;
    let text = String::from_utf8_lossy(&raw[..raw.len().min(limit * 4)]);
    let cleaned: String = text
        .lines()
        .filter(|l| !l.trim_start().starts_with('#'))
        .collect::<Vec<_>>()
        .join("\n");
    let trimmed: String = cleaned.chars().take(limit).collect();
    if trimmed.trim().is_empty() { None } else { Some(trimmed.trim().to_string()) }
}

// ---------------------------------------------------------------- github

fn http_get_json(url: &str, token: Option<&str>) -> Result<serde_json::Value, String> {
    let mut req = ureq::get(url)
        .set("User-Agent", "bookreel/0.2")
        .set("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(20));
    if let Some(t) = token {
        req = req.set("Authorization", &format!("Bearer {t}"));
    }
    match req.call() {
        Ok(r) => r.into_json::<serde_json::Value>().map_err(|e| e.to_string()),
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            Err(format!("GitHub API {code}: {}", body.chars().take(200).collect::<String>()))
        }
        Err(e) => Err(format!("GitHub request failed: {e}")),
    }
}

pub fn scan_github(repo: &str, git_ref: &str, subpath: &str, token: Option<&str>) -> Result<Vec<Book>, String> {
    let repo = repo.trim().trim_matches('/').to_string();
    if !repo.contains('/') {
        return Err("repo must look like owner/name".into());
    }
    let default_branch = if git_ref.trim().is_empty() {
        let meta = http_get_json(&format!("https://api.github.com/repos/{repo}"), token)?;
        meta.get("default_branch").and_then(|v| v.as_str()).unwrap_or("main").to_string()
    } else {
        git_ref.trim().to_string()
    };

    let tree = http_get_json(
        &format!("https://api.github.com/repos/{repo}/git/trees/{default_branch}?recursive=1"),
        token,
    )?;
    let arr = tree
        .get("tree")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "unexpected GitHub tree response".to_string())?;

    let mut books = Vec::new();
    for node in arr {
        if node.get("type").and_then(|v| v.as_str()) != Some("blob") {
            continue;
        }
        let path = match node.get("path").and_then(|v| v.as_str()) {
            Some(p) => p.to_string(),
            None => continue,
        };
        let name = path.rsplit('/').next().unwrap_or(&path).to_string();
        if name.starts_with('.') || !is_book_file(&name) {
            continue;
        }
        if !subpath.trim_matches('/').is_empty() && !path.starts_with(subpath.trim_matches('/')) {
            continue;
        }
        let size = node.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        let (author, title) = parse_name(&name);
        let folder = Path::new(&path).parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
        let id = format!("g{:x}", fnv(&format!("{repo}:{path}")));
        let mut b = Book::new(id);
        b.title = title;
        b.author = if author.is_empty() && !folder.is_empty() { title_case(&folder) } else { author };
        b.file_name = name;
        b.rel_path = path.clone();
        b.format = ext_of(&path);
        b.size = size;
        b.link = format!("https://github.com/{repo}/blob/{default_branch}/{path}");
        b.folder = folder;
        b.source = "github".into();
        books.push(b);
        if books.len() >= 4000 {
            break;
        }
    }
    books.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(books)
}

// ---------------------------------------------------------------- drive

pub fn scan_drive(folder_id: &str, token: Option<&str>, api_key: Option<&str>) -> Result<Vec<Book>, String> {
    let folder_id = folder_id.trim();
    if folder_id.is_empty() {
        return Err("folder id required".into());
    }
    let q = format!("'{}' in parents and trashed = false", folder_id);
    let mut url = format!(
        "https://www.googleapis.com/drive/v3/files?q={}&fields=files(id,name,mimeType,size,webViewLink,parents)&pageSize=1000",
        urlencode(&q)
    );
    if let Some(k) = api_key {
        url.push_str(&format!("&key={}", urlencode(k)));
    }
    let mut req = ureq::get(&url)
        .set("User-Agent", "bookreel/0.2")
        .timeout(std::time::Duration::from_secs(20));
    if let Some(t) = token {
        req = req.set("Authorization", &format!("Bearer {t}"));
    }
    let json: serde_json::Value = match req.call() {
        Ok(r) => r.into_json().map_err(|e| e.to_string())?,
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            return Err(format!(
                "Drive API {code}: {} — Google Drive needs OAuth (GOOGLE_ACCESS_TOKEN) or a GOOGLE_API_KEY for public folders",
                body.chars().take(200).collect::<String>()
            ));
        }
        Err(e) => return Err(format!("Drive request failed: {e}")),
    };
    let files = json.get("files").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let mut books = Vec::new();
    for f in files {
        let name = f.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let mime = f.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
        if mime == "application/vnd.google-apps.folder" || name.starts_with('.') {
            continue;
        }
        let looks_like_book = is_book_file(&name)
            || matches!(
                mime,
                "application/pdf" | "application/epub+zip" | "application/vnd.google-apps.document"
            );
        if !looks_like_book {
            continue;
        }
        let (author, title) = parse_name(&name);
        let id = format!("d{:x}", fnv(&format!("{folder_id}:{name}")));
        let mut b = Book::new(id);
        b.title = title;
        b.author = author;
        b.file_name = name.clone();
        b.rel_path = name;
        b.format = if ext_of(&b.rel_path).is_empty() { "gdoc".into() } else { ext_of(&b.rel_path) };
        b.size = f.get("size").and_then(|v| v.as_str()).and_then(|s| s.parse().ok()).unwrap_or(0);
        b.link = f.get("webViewLink").and_then(|v| v.as_str()).unwrap_or("").to_string();
        b.source = "drive".into();
        books.push(b);
    }
    books.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(books)
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

#[allow(dead_code)]
pub fn pathbuf(p: &str) -> PathBuf {
    PathBuf::from(p)
}
