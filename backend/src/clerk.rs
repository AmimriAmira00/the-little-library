use crate::ai::LlmConfig;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, fs, path::Path};

// Keys belong to fixed endpoints. Only the server environment can add a custom URL.
const PROVIDERS: &[(&str, &str, &str)] = &[
    ("NVIDIA", "https://integrate.api.nvidia.com/v1", "meta/llama-3.3-70b-instruct"),
    ("OpenAI", "https://api.openai.com/v1", "gpt-4o-mini"),
    ("Groq", "https://api.groq.com/openai/v1", "llama-3.3-70b-versatile"),
    ("OpenRouter", "https://openrouter.ai/api/v1", "openai/gpt-4o-mini"),
];

#[derive(Clone, Serialize, Deserialize)]
struct Profile {
    model: String,
    key: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Settings {
    active: String,
    profiles: HashMap<String, Profile>,
}

#[derive(Deserialize)]
pub struct Update {
    provider: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    key: String,
    #[serde(default)]
    forget: bool,
}

impl Settings {
    pub fn load(data: &Path) -> Self {
        match fs::read(data.join("clerk.private")) {
            Ok(bytes) => serde_json::from_slice(&bytes).expect("Invalid clerk.private settings"),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Self {
                active: "Server".into(),
                profiles: HashMap::new(),
            },
            Err(e) => panic!("Cannot read clerk settings: {e}"),
        }
    }

    pub fn client(&self, data: &Path) -> LlmConfig {
        let mut client = LlmConfig::from_env(data.join("book_facts.json"));
        if self.active == "Server" {
            return client;
        }
        client.api_key = None;
        client.base_url.clear();
        client.model.clear();
        if let Some((_, url, _)) = PROVIDERS.iter().find(|p| p.0 == self.active) {
            if let Some(profile) = self.profiles.get(&self.active) {
                client.api_key = Some(profile.key.clone());
                client.base_url = url.to_string();
                client.model = profile.model.clone();
            }
        }
        client
    }

    pub fn status(&self, data: &Path) -> Value {
        let client = self.client(data);
        let mut options: Vec<_> = PROVIDERS.iter().map(|&(name, _, default)| {
            let saved = self.profiles.get(name);
            json!({
                "name": name, "saved": saved.is_some(),
                "model": saved.map(|p| p.model.as_str()).unwrap_or(default)
            })
        }).collect();
        options.push(json!({"name":"Server", "label":"Server environment"}));
        options.push(json!({"name":"Offline", "label":"Offline · local cache"}));
        json!({
            "provider": self.active, "options": options,
            "configured": client.configured(), "model": client.model,
            "baseUrl": client.base_url, "scope": "library books only"
        })
    }

    pub fn update(&mut self, data: &Path, input: Update) -> Result<Value, &'static str> {
        let mut next = self.clone();
        let name = input.provider;
        if PROVIDERS.iter().any(|p| p.0 == name) {
            if input.forget {
                next.profiles.remove(&name);
                if next.active == name {
                    next.active = "Offline".into();
                }
            } else {
                let model = input.model.trim();
                if model.is_empty() || model.len() > 200 || model.contains(char::is_whitespace) {
                    return Err("Enter a model ID without spaces.");
                }
                let key = match input.key.trim() {
                    "" => &next.profiles.get(&name).ok_or("Enter an API key.")?.key[..],
                    key => key,
                };
                if key.len() > 4096 || !key.bytes().all(|b| b.is_ascii_graphic()) {
                    return Err("Invalid API key format.");
                }
                if key.starts_with("nvapi-") && name != "NVIDIA" {
                    return Err("Select NVIDIA to use this key.");
                }
                let profile = Profile { model: model.into(), key: key.into() };
                next.profiles.insert(name.clone(), profile);
                next.active = name;
            }
        } else if matches!(name.as_str(), "Server" | "Offline") {
            next.active = name;
        } else {
            return Err("Unknown provider.");
        }
        let tmp = data.join("clerk.private.tmp");
        let bytes = serde_json::to_vec_pretty(&next).map_err(|_| "Invalid settings.")?;
        fs::create_dir_all(data)
            .and_then(|_| fs::write(&tmp, bytes))
            .and_then(|_| fs::rename(tmp, data.join("clerk.private")))
            .map_err(|_| "Cannot save settings. Check the data folder permissions.")?;
        *self = next;
        Ok(self.status(data))
    }
}
