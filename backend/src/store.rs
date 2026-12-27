// Persistent user state: shelf, diary, lists, profile.
// Stored as a single JSON document in <data_dir>/store.json, written atomically.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShelfEntry {
    /// "read" | "reading" | "tbr"
    pub status: String,
    pub liked: bool,
    /// 0..10, in half-star units (Letterboxd style)
    pub rating: u8,
}

impl Default for ShelfEntry {
    fn default() -> Self {
        ShelfEntry { status: "read".into(), liked: false, rating: 0 }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiaryEntry {
    pub id: String,
    pub book_id: String,
    pub title: String,
    pub author: String,
    pub rating: u8,
    pub review: String,
    pub liked: bool,
    pub reread: bool,
    /// YYYY-MM-DD
    pub read_on: String,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct List {
    pub id: String,
    pub name: String,
    pub description: String,
    pub book_ids: Vec<String>,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub name: String,
    pub bio: String,
    pub joined: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Store {
    pub profile: Profile,
    pub shelf: BTreeMap<String, ShelfEntry>,
    pub diary: Vec<DiaryEntry>,
    pub lists: Vec<List>,
}

impl Default for Profile {
    fn default() -> Self {
        Profile {
            name: "reader".into(),
            bio: "Collecting spines, not dust.".into(),
            joined: now_ms(),
        }
    }
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn load(data_dir: &PathBuf) -> Store {
    let path = data_dir.join("store.json");
    match std::fs::read_to_string(&path) {
        Ok(txt) => serde_json::from_str(&txt).unwrap_or_else(|e| {
            eprintln!("[store] unreadable store.json ({e}), starting fresh");
            Store { profile: Profile::default(), ..Default::default() }
        }),
        Err(_) => Store { profile: Profile::default(), ..Default::default() },
    }
}

pub fn save(data_dir: &PathBuf, store: &Store) -> Result<(), String> {
    std::fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let path = data_dir.join("store.json");
    let tmp = data_dir.join("store.json.tmp");
    let txt = serde_json::to_string_pretty(store).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, txt).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}
