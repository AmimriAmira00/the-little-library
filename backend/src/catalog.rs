// The catalogue layer that sits on top of the scanned stock.
//
//   manual     books added by name in the UI (they have no file, only metadata)
//   overrides  edits applied to any book, scanned or manual: retitle it, write
//              a blurb, attach a cover, set the spine colour, or hide it
//
// Stored in data/catalog.json. Everything the UI can create/read/update/delete
// ends up here, so a rescan never loses your edits.

use crate::sources::Book;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Patch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pages: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genres: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spine: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hidden: Option<bool>,
}

impl Patch {
    pub fn is_empty(&self) -> bool {
        self.title.is_none()
            && self.author.is_none()
            && self.subtitle.is_none()
            && self.description.is_none()
            && self.year.is_none()
            && self.pages.is_none()
            && self.genres.is_none()
            && self.cover.is_none()
            && self.spine.is_none()
            && self.hidden.is_none()
    }
}

fn apply(book: &mut Book, p: &Patch) {
    if let Some(v) = &p.title { book.title = v.clone(); }
    if let Some(v) = &p.author { book.author = v.clone(); }
    if let Some(v) = &p.subtitle { book.subtitle = v.clone(); }
    if let Some(v) = &p.description { book.description = v.clone(); }
    if let Some(v) = &p.year { book.year = v.clone(); }
    if let Some(v) = &p.pages { book.pages = v.clone(); }
    if let Some(v) = &p.genres { book.genres = v.clone(); }
    if let Some(v) = &p.cover { book.cover = if v.is_empty() { None } else { Some(v.clone()) }; }
    if let Some(v) = &p.spine { book.spine = if v.is_empty() { None } else { Some(v.clone()) }; }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    #[serde(default)]
    pub manual: Vec<Book>,
    #[serde(default)]
    pub overrides: BTreeMap<String, Patch>,
}

impl Catalog {
    pub fn load(data: &PathBuf) -> Self {
        let path = data.join("catalog.json");
        match std::fs::read_to_string(&path) {
            Ok(t) => serde_json::from_str(&t).unwrap_or_else(|e| {
                eprintln!("[catalog] unreadable catalog.json ({e}), starting fresh");
                Catalog::default()
            }),
            Err(_) => Catalog::default(),
        }
    }

    pub fn save(&self, data: &PathBuf) -> Result<(), String> {
        std::fs::create_dir_all(data).map_err(|e| e.to_string())?;
        let txt = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        let tmp = data.join("catalog.json.tmp");
        std::fs::write(&tmp, txt).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, data.join("catalog.json")).map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Merge edits + manual books into the scanned list. Hidden books vanish.
    pub fn apply(&self, books: &mut Vec<Book>) {
        for b in books.iter_mut() {
            if let Some(p) = self.overrides.get(&b.id) {
                apply(b, p);
            }
        }
        let hidden = |id: &str| self.overrides.get(id).and_then(|p| p.hidden).unwrap_or(false);
        books.retain(|b| !hidden(&b.id));
        for m in &self.manual {
            if hidden(&m.id) {
                continue;
            }
            let mut copy = m.clone();
            if let Some(p) = self.overrides.get(&m.id) {
                apply(&mut copy, p);
            }
            books.push(copy);
        }
        books.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    }

    pub fn upsert(&mut self, id: &str, patch: Patch) {
        let e = self.overrides.entry(id.to_string()).or_default();
        // merge field by field so partial patches don't wipe earlier edits
        if patch.title.is_some() { e.title = patch.title; }
        if patch.author.is_some() { e.author = patch.author; }
        if patch.subtitle.is_some() { e.subtitle = patch.subtitle; }
        if patch.description.is_some() { e.description = patch.description; }
        if patch.year.is_some() { e.year = patch.year; }
        if patch.pages.is_some() { e.pages = patch.pages; }
        if patch.genres.is_some() { e.genres = patch.genres; }
        if patch.cover.is_some() { e.cover = patch.cover; }
        if patch.spine.is_some() { e.spine = patch.spine; }
        if patch.hidden.is_some() { e.hidden = patch.hidden; }
    }

    pub fn add_manual(&mut self, book: Book) {
        self.manual.push(book);
    }

    /// Hard-delete a manual book; returns true when one was removed.
    pub fn remove_manual(&mut self, id: &str) -> bool {
        let before = self.manual.len();
        self.manual.retain(|b| b.id != id);
        self.overrides.remove(id);
        self.manual.len() != before
    }

    /// Books the user has taken off the shelf without deleting the file.
    pub fn hidden_count(&self) -> usize {
        self.overrides.values().filter(|p| p.hidden == Some(true)).count()
    }

    /// Put every hidden book back on the shelf. Returns how many came back.
    pub fn unhide_all(&mut self) -> usize {
        let mut n = 0;
        for p in self.overrides.values_mut() {
            if p.hidden == Some(true) {
                p.hidden = None;
                n += 1;
            }
        }
        self.overrides.retain(|_, p| p.hidden != None || p.title.is_some() || p.cover.is_some() || p.spine.is_some());
        n
    }

    pub fn manual_by_id(&self, id: &str) -> Option<&Book> {
        self.manual.iter().find(|b| b.id == id)
    }

    pub fn is_manual(&self, id: &str) -> bool {
        self.manual_by_id(id).is_some()
    }
}
