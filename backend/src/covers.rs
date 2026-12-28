// Cover + blurb lookup.
//
// The provider is Open Library (no API key, generous limits): search gives
// title / authors / year / pages / subjects / first sentence, the work record
// gives the blurb, and covers.openlibrary.org gives real cover artwork.
// Google Books is used as a secondary source when GOOGLE_BOOKS_KEY is set.
//
// Covers are downloaded and stored locally (data/covers/<id>.<ext>) and served
// from our own origin, so the browser can read their pixels on a canvas and
// sample the dominant colour without tainting it.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    /// provider work id, e.g. "/works/OL893414W"
    pub provider_id: String,
    pub title: String,
    pub subtitle: String,
    pub author: String,
    pub year: String,
    pub pages: String,
    pub genres: Vec<String>,
    pub opening: String,
    /// remote cover url (not yet downloaded)
    pub cover_url: String,
    pub provider: String,
}

fn get_json(url: &str) -> Result<Value, String> {
    match ureq::get(url)
        .set("User-Agent", "bookreel/0.2 (personal library app)")
        .timeout(std::time::Duration::from_secs(20))
        .call()
    {
        Ok(r) => r.into_json::<Value>().map_err(|e| e.to_string()),
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            Err(format!("{code}: {}", body.chars().take(160).collect::<String>()))
        }
        Err(e) => Err(format!("request failed: {e}")),
    }
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn str_of(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn first_of(v: &Value, k: &str) -> String {
    v.get(k)
        .and_then(|x| x.as_array())
        .and_then(|a| a.iter().find_map(|i| i.as_str().map(|s| s.trim().to_string())))
        .unwrap_or_default()
}

/// Clean Open Library subjects into something that reads like genres.
/// Loose title key: drops subtitles after ":" or ";", punctuation and a leading "the",
/// so "Frankenstein; or, The Modern Prometheus" still matches "Frankenstein".
fn title_key(t: &str) -> String {
    let base = t.split([';', ':']).next().unwrap_or(t);
    let mut out = String::with_capacity(base.len());
    let mut prev_space = true;
    for ch in base.chars() {
        let c = ch.to_ascii_lowercase();
        if c.is_alphanumeric() {
            out.push(c);
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    let trimmed = out.trim().trim_start_matches("the ").trim().to_string();
    trimmed
}

fn tidy_genres(subjects: &Value, max: usize) -> Vec<String> {
    // Generic subject headings Open Library attaches to nearly everything.
    const GENERIC: [&str; 20] = [
        "fiction", "general", "literature", "juvenile fiction", "english fiction",
        "american fiction", "fantasy fiction", "large type books", "new york times reviewed",
        "accessible book", "novela", "translations", "open library staff picks",
        "protected daisy", "in library", "reading level", "new york times bestseller",
        "bestseller", "gift books", "books and reading",
    ];
    let mut out: Vec<String> = Vec::new();
    if let Some(arr) = subjects.as_array() {
        for s in arr {
            let raw = match s.as_str() {
                Some(x) => x.trim(),
                None => continue,
            };
            // non-ASCII subjects are translations of the same heading; keep it readable
            if raw.len() < 3 || raw.len() > 40 || raw.contains('(') || !raw.is_ascii() {
                continue;
            }
            let mut low = raw.to_lowercase().replace('-', " ").replace('_', " ");
            // drop Open Library's faceted noise: "nyt:mass market monthly=2021 11 07"
            if low.contains('=') || low.starts_with("nyt:") || low.contains(" in literature") {
                continue;
            }
            // "genre:fantasy" / "form:novel" carry a useful word after the prefix
            if let Some(rest) = low.split(':').nth(1) {
                low = rest.trim().to_string();
            }
            // "fiction, science fiction, general" -> "science fiction"
            let mut parts: Vec<String> = low
                .split(',')
                .map(|p| p.trim().to_string())
                .filter(|p| !p.is_empty() && !GENERIC.contains(&p.as_str()))
                .collect();
            if parts.is_empty() {
                continue;
            }
            let genre = parts.remove(parts.len() - 1);
            if genre.len() < 3 || genre.len() > 34 {
                continue;
            }
            if !out.iter().any(|g| g.eq_ignore_ascii_case(&genre)) {
                out.push(genre);
            }
            if out.len() >= max {
                break;
            }
        }
    }
    out
}

pub fn cover_url_for_id(cover_id: u64) -> String {
    format!("https://covers.openlibrary.org/b/id/{cover_id}-L.jpg")
}

/// Bigger artwork when Open Library only has a small scan.
fn upgrade_cover(url: &str) -> String {
    url.replace("-S.jpg", "-L.jpg").replace("-M.jpg", "-L.jpg")
}

fn parse_docs(json: &Value) -> Vec<Candidate> {
    let docs = json.get("docs").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let mut out: Vec<Candidate> = Vec::new();
    for d in docs {
        let title = str_of(&d, "title");
        if title.is_empty() {
            continue;
        }
        let cover_id = d.get("cover_i").and_then(|v| v.as_u64());
        let authors = d
            .get("author_name")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| x.as_str())
                    .take(2)
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_default();
        out.push(Candidate {
            provider_id: str_of(&d, "key"),
            title,
            subtitle: str_of(&d, "subtitle"),
            author: authors,
            year: d.get("first_publish_year").map(|v| v.to_string()).unwrap_or_default(),
            pages: d.get("number_of_pages_median").map(|v| v.to_string()).unwrap_or_default(),
            genres: tidy_genres(d.get("subject").unwrap_or(&Value::Null), 4),
            opening: first_of(&d, "first_sentence"),
            cover_url: cover_id.map(cover_url_for_id).unwrap_or_default(),
            provider: "openlibrary".into(),
        });
    }
    out
}

const FIELDS: &str = "key,title,subtitle,author_name,first_publish_year,cover_i,number_of_pages_median,subject,first_sentence";

pub fn search(query: &str) -> Result<Vec<Candidate>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Err("type a book name first".into());
    }
    let url = format!("https://openlibrary.org/search.json?q={}&limit=9&fields={}", urlencode(q), FIELDS);
    let json = get_json(&url).map_err(|e| format!("Open Library search failed: {e}"))?;
    let mut out = parse_docs(&json);
    if out.is_empty() {
        return Err(format!("no books matched “{q}”"));
    }
    out.sort_by_key(|c| (c.cover_url.is_empty(), c.year.is_empty(), c.author.is_empty()));
    Ok(out)
}

/// Fielded search: far more reliable than Solr syntax for multi-word titles.
pub fn search_title_author(title: &str, author: &str) -> Result<Vec<Candidate>, String> {
    let t = title.trim();
    if t.is_empty() {
        return Err("no title to look up".into());
    }
    let mut url = format!(
        "https://openlibrary.org/search.json?title={}&limit=20&fields={}",
        urlencode(t),
        FIELDS
    );
    let a = author.trim();
    if !a.is_empty() {
        // last name only is usually enough and much more forgiving
        let last = a.split_whitespace().last().unwrap_or(a);
        url.push_str(&format!("&author={}", urlencode(last)));
    }
    let json = get_json(&url).map_err(|e| format!("Open Library search failed: {e}"))?;
    let mut out = parse_docs(&json);
    if out.is_empty() {
        return Err(format!("nothing found for “{t}”"));
    }
    // exact title first, then entries that actually have artwork
    let want = title_key(t);
    // Open Library's own relevance order is good; only demote the clear misses and
    // pull the earliest realistic year forward within the exact-title group.
    let mut exact_with_art: Vec<i32> = out
        .iter()
        .filter(|c| title_key(&c.title) == want && !c.cover_url.is_empty())
        .filter_map(|c| c.year.parse::<i32>().ok())
        .filter(|y| *y > 1400)
        .take(3)
        .collect();
    let early = if exact_with_art.is_empty() { None } else { exact_with_art.sort(); exact_with_art.first().copied() };
    out.sort_by_key(|c| {
        let ct = title_key(&c.title);
        let exact = if ct == want { 0 } else if ct.starts_with(&want) || want.starts_with(&ct) { 1 } else { 2 };
        let art = if c.cover_url.is_empty() { 1 } else { 0 };
        // an exact match carrying the earliest year wins the top slot
        let early_bonus = match early {
            Some(y) if c.year.parse::<i32>().ok() == Some(y) && exact == 0 => 0,
            _ => 1,
        };
        (exact, art, early_bonus, c.year.is_empty())
    });
    Ok(out)
}

/// Blurb + subjects for one work.
pub fn work_details(work_key: &str) -> (String, Vec<String>) {
    if work_key.is_empty() {
        return (String::new(), Vec::new());
    }
    let url = format!("https://openlibrary.org{}.json", work_key);
    let json = match get_json(&url) {
        Ok(v) => v,
        Err(_) => return (String::new(), Vec::new()),
    };
    let description = match json.get("description") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Object(o)) => o.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        _ => String::new(),
    };
    let genres = tidy_genres(json.get("subjects").unwrap_or(&Value::Null), 5);
    // Open Library descriptions sometimes carry markdown-ish noise.
    let description = description
        .replace(['\r'], "")
        .split("\n\n")
        .map(|s| s.trim())
        .collect::<Vec<_>>()
        .join("\n\n");
    (description.chars().take(1400).collect(), genres)
}

/// Download an image, returning bytes and a file extension.
pub fn download(url: &str) -> Result<(Vec<u8>, String), String> {
    let url = upgrade_cover(url);
    let resp = match ureq::get(&url)
        .set("User-Agent", "bookreel/0.2 (personal library app)")
        .timeout(std::time::Duration::from_secs(30))
        .call()
    {
        Ok(r) => r,
        Err(ureq::Error::Status(code, _)) => return Err(format!("cover download failed ({code})")),
        Err(e) => return Err(format!("cover download failed: {e}")),
    };
    let mime = resp.content_type().to_string();
    let mut bytes: Vec<u8> = Vec::new();
    resp.into_reader()
        .read_to_end(&mut bytes)
        .map_err(|e| format!("cover read failed: {e}"))?;
    if bytes.len() < 1200 {
        return Err("cover image looked empty".into());
    }
    if bytes.len() > 6_000_000 {
        return Err("cover image too large".into());
    }
    let ext = match mime.as_str() {
        m if m.contains("png") => "png",
        m if m.contains("webp") => "webp",
        m if m.contains("gif") => "gif",
        _ => {
            // sniff the JPEG magic anyway
            if bytes.starts_with(&[0xFF, 0xD8]) { "jpg" } else { "jpg" }
        }
    };
    Ok((bytes, ext.to_string()))
}

/// Persist cover bytes next to the other data and return the public URL path.
pub fn save_cover(data_dir: &Path, book_id: &str, bytes: &[u8], ext: &str) -> Result<String, String> {
    let dir = data_dir.join("covers");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let safe: String = book_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let name = format!("{}.{}", if safe.is_empty() { "book" } else { &safe }, ext);
    std::fs::write(dir.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(format!("/api/covers/{}", name))
}

/// Best-effort cover lookup for a book that has none: returns (cover path, best match).
pub fn attach_cover_by_name(
    data_dir: &Path,
    book_id: &str,
    title: &str,
    author: &str,
) -> Result<(String, Option<Candidate>), String> {
    let mut results = search_title_author(title, author).unwrap_or_default();
    if results.is_empty() {
        let plain = if author.is_empty() { title.to_string() } else { format!("{title} {author}") };
        results = search(&plain).unwrap_or_default();
    }
    let mut best = results
        .into_iter()
        .find(|c| !c.cover_url.is_empty())
        .ok_or_else(|| format!("no cover artwork found for “{title}”"))?;
    if best.genres.is_empty() && !best.provider_id.is_empty() {
        let (_blurb, subjects) = work_details(&best.provider_id);
        if !subjects.is_empty() {
            best.genres = tidy_genres(&serde_json::json!(subjects), 5);
        }
    }
    let (bytes, ext) = download(&best.cover_url)?;
    let path = save_cover(data_dir, book_id, &bytes, &ext)?;
    Ok((path, Some(best)))
}
