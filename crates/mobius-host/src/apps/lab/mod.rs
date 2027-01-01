//! Lab: the model it looks inside, fetched only when the person asks for it, and the engine that reads it
//! (`crates/mobius-lab`), a program of its own that runs while Lab is used. A model is never changed: what a page in Lab
//! changes is a recipe in its file.
pub mod copies;
mod engine;
pub mod job;
pub mod test;

use engine::Engine;
use mobius_apps::Emit;
use mobius_runtime::{download::{DownloadError, Options, Progress, download}, hub::{HubClient, RepoFile}};
use serde_json::{Value, json};
use std::{path::{Path, PathBuf}, sync::{Arc, Mutex, MutexGuard, PoisonError, atomic::{AtomicBool, Ordering}}, time::Duration};

/// A model Lab knows how to open: where its files are, which version of them, and what each must be.
struct Known { repo: &'static str, revision: &'static str, files: &'static [(&'static str, u64, &'static str)] }

/// Qwen3 0.6B, under the Apache 2.0 license.
const MODEL: Known = Known {
    repo: "Qwen/Qwen3-0.6B",
    revision: "c1899de289a04d12100db370d81485cdf75e47ca",
    files: &[
        ("config.json", 726, "660db3b73d788119c04535e48cf9be5f55bc3100841a718637ae695b442f27dd"),
        ("tokenizer.json", 11_422_654, "aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4"),
        ("model.safetensors", 1_503_300_328, "f47f71177f32bcd101b7573ec9171e6a57f4f4d31148d38e382306f42996874b"),
    ],
};

/// What happens while a model is fetched, and why the last try ended.
#[derive(Default)]
struct Getting { now: Option<(Arc<Progress>, Arc<AtomicBool>)>, failed: Option<String> }

pub struct Lab { models: PathBuf, hub: String, emit: Emit, engine: Engine, getting: Arc<Mutex<Getting>> }

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> { m.lock().unwrap_or_else(PoisonError::into_inner) }
fn failed(message: impl Into<String>) -> Value { json!({ "ok": false, "message": message.into() }) }

impl Lab {
    pub fn new(models: PathBuf, emit: Emit) -> Lab {
        // Tests answer for Hugging Face themselves, as for the models that run on this computer.
        let hub = std::env::var("MOBIUS_LAB_HUB").unwrap_or_else(|_| "https://huggingface.co".into());
        Lab { models, hub, emit, engine: Engine::default(), getting: Arc::default() }
    }

    /// Where the model is: one a test names, or the one fetched here.
    fn folder(&self) -> PathBuf {
        std::env::var_os("MOBIUS_LAB_MODEL").map_or_else(|| self.models.join(format!("models--{}", MODEL.repo.replace('/', "--"))).join("snapshots").join(MODEL.revision), PathBuf::from)
    }
    fn here(folder: &Path) -> bool {
        let stand_in = std::env::var_os("MOBIUS_LAB_MODEL").is_some();
        MODEL.files.iter().all(|(name, size, _)| std::fs::metadata(folder.join(name)).is_ok_and(|m| stand_in || m.len() == *size))
    }

    /// What the window asks. None for what it asks of any app's files.
    pub fn call(&self, method: &str, args: &[Value]) -> Option<Value> {
        Some(match method {
            "model" => self.model(),
            "getModel" => self.get(),
            "stopGetting" => { if let Some((_, stop)) = &lock(&self.getting).now { stop.store(true, Ordering::SeqCst); } json!({ "ok": true }) }
            "removeModel" => self.remove(),
            "ask" => self.ask(args.first().unwrap_or(&Value::Null)),
            _ => return None,
        })
    }

    fn model(&self) -> Value {
        let getting = lock(&self.getting);
        let size: u64 = MODEL.files.iter().map(|f| f.1).sum();
        let mut said = json!({ "name": "Qwen3 0.6B", "size": size, "state": if Self::here(&self.folder()) { "ready" } else if getting.now.is_some() { "getting" } else { "missing" } });
        if let Some((progress, _)) = &getting.now { said["done"] = json!(progress.done()); }
        if let Some(why) = &getting.failed { said["message"] = json!(why); }
        said
    }

    fn get(&self) -> Value {
        let (progress, stop) = (Arc::new(Progress::default()), Arc::new(AtomicBool::new(false)));
        {
            let mut getting = lock(&self.getting);
            if getting.now.is_some() || Self::here(&self.folder()) { return json!({ "ok": true }) }
            *getting = Getting { now: Some((progress.clone(), stop.clone())), failed: None };
        }
        let (hub, models, emit, getting) = (self.hub.clone(), self.models.clone(), self.emit.clone(), self.getting.clone());
        std::thread::spawn(move || {
            let (ended, telling) = (Arc::new(AtomicBool::new(false)), emit.clone());
            let watch = { let ended = ended.clone(); std::thread::spawn(move || while !ended.load(Ordering::SeqCst) { telling("mobius:lab-model", json!({})); std::thread::sleep(Duration::from_millis(500)); }) };
            let files: Vec<RepoFile> = MODEL.files.iter().map(|(path, size, sha)| RepoFile { path: (*path).to_owned(), size: *size, sha256: Some((*sha).to_owned()) }).collect();
            let got = HubClient::new(&hub).map_err(|e| DownloadError::Network(e.to_string()))
                .and_then(|client| download(&client, MODEL.repo, &files, &models, &progress, &stop, &Options { revision: Some(MODEL.revision.into()), ..Options::default() }));
            ended.store(true, Ordering::SeqCst);
            let _ = watch.join();
            *lock(&getting) = Getting { now: None, failed: got.err().and_then(|why| why_not(&why)) };
            emit("mobius:lab-model", json!({}));
        });
        json!({ "ok": true })
    }

    fn remove(&self) -> Value {
        if lock(&self.getting).now.is_some() { return failed("The model is being fetched. Stop that first.") }
        self.engine.end();
        // Only what was fetched here, never a folder a test named.
        let folder = self.models.join(format!("models--{}", MODEL.repo.replace('/', "--")));
        if folder.exists() && let Err(why) = std::fs::remove_dir_all(&folder) { return failed(format!("The model could not be removed: {why}")) }
        (self.emit)("mobius:lab-model", json!({}));
        json!({ "ok": true })
    }

    fn ask(&self, question: &Value) -> Value {
        if !matches!(question["ask"].as_str(), Some("about" | "see" | "matter" | "heads" | "numbers")) { return failed("Lab can’t look for that.") }
        let folder = self.folder();
        if !Self::here(&folder) { return failed("The model isn’t on this computer yet.") }
        self.engine.ask(&folder, question).unwrap_or_else(failed)
    }
}

/// Why fetching ended, in words; nothing when the person stopped it.
fn why_not(why: &DownloadError) -> Option<String> {
    let gb = |bytes: u64| format!("{:.1} GB", bytes as f64 / 1e9);
    Some(match why {
        DownloadError::Cancelled => return None,
        DownloadError::NoSpace { needed, available } => format!("It needs {} of free space, and there is {}.", gb(*needed), gb(*available)),
        DownloadError::Network(_) | DownloadError::Status(_) => "Hugging Face could not be reached. What was fetched so far is kept.".into(),
        DownloadError::Corrupt(_) => "What arrived was not the whole model, so it was thrown away. Try again.".into(),
        other => format!("The model could not be fetched: {other}."),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_why_a_model_did_not_come() {
        assert_eq!(why_not(&DownloadError::Cancelled), None);
        assert_eq!(why_not(&DownloadError::NoSpace { needed: 1_514_723_708, available: 400_000_000 }).as_deref(), Some("It needs 1.5 GB of free space, and there is 0.4 GB."));
        assert!(why_not(&DownloadError::Status(503)).is_some_and(|w| w.contains("could not be reached")));
    }

    #[test]
    fn without_the_model_it_says_so_and_runs_nothing() {
        let dir = std::env::temp_dir().join(format!("mobius-lab-none-{}", std::process::id()));
        let lab = Lab::new(dir, Arc::new(|_, _| ()));
        assert_eq!(lab.call("model", &[]).map(|m| m["state"].clone()), Some(json!("missing")));
        assert_eq!(lab.call("ask", &[json!({ "ask": "see", "text": "The sky is" })]).map(|m| m["ok"].clone()), Some(json!(false)));
        assert_eq!(lab.call("ask", &[json!({ "ask": "open", "folder": "/" })]).map(|m| m["message"].clone()), Some(json!("Lab can’t look for that.")));
        assert!(lab.call("list", &[]).is_none());
    }
}
