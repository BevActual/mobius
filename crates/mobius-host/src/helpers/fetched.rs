//! A model Mobius knows by its name, version and contents, fetched from Hugging Face when the person asks for what needs it
//! and removed again when they say so. Lab's model and the small helpers' are fetched so.
use mobius_apps::Emit;
use mobius_runtime::{download::{DownloadError, Options, Progress, download}, hub::{HubClient, RepoFile}};
use serde_json::{Value, json};
use std::{path::{Path, PathBuf}, sync::{Arc, Mutex, MutexGuard, PoisonError, atomic::{AtomicBool, Ordering}}, time::Duration};

/// Where a model's files are, which version of them, and what each must be: its name, size and SHA-256.
pub struct Known { pub repo: &'static str, pub revision: &'static str, pub files: &'static [(&'static str, u64, &'static str)] }

impl Known {
    #[must_use]
    pub fn size(&self) -> u64 { self.files.iter().map(|f| f.1).sum() }
}

/// What happens while a model is fetched, and why the last try ended.
#[derive(Default)]
struct Getting { now: Option<(Arc<Progress>, Arc<AtomicBool>)>, failed: Option<String> }

pub struct Fetched { known: &'static Known, models: PathBuf, hub: String, stand_in: Option<PathBuf>, emit: Emit, event: &'static str, getting: Arc<Mutex<Getting>> }

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> { m.lock().unwrap_or_else(PoisonError::into_inner) }
fn failed(message: impl Into<String>) -> Value { json!({ "ok": false, "message": message.into() }) }

impl Fetched {
    /// `event` is sent each time there is something new to say about it.
    pub fn new(known: &'static Known, models: PathBuf, emit: Emit, event: &'static str) -> Fetched {
        Fetched { known, models, hub: "https://huggingface.co".into(), stand_in: None, emit, event, getting: Arc::default() }
    }
    /// Tests answer for Hugging Face themselves.
    #[must_use]
    pub fn hub(mut self, hub: Option<String>) -> Fetched { if let Some(hub) = hub { self.hub = hub } self }
    /// Tests name a folder with a model they made, which is never removed.
    #[must_use]
    pub fn stand_in(mut self, folder: Option<PathBuf>) -> Fetched { self.stand_in = folder; self }

    fn kept(&self) -> PathBuf { self.models.join(format!("models--{}", self.known.repo.replace('/', "--"))) }

    #[must_use]
    pub fn folder(&self) -> PathBuf {
        self.stand_in.clone().unwrap_or_else(|| self.kept().join("snapshots").join(self.known.revision))
    }

    #[must_use]
    pub fn here(&self) -> bool { self.whole(&self.folder()) }
    fn whole(&self, folder: &Path) -> bool {
        self.known.files.iter().all(|(name, size, _)| std::fs::metadata(folder.join(name)).is_ok_and(|m| self.stand_in.is_some() || m.len() == *size))
    }

    /// Whether it is here, on its way or missing, its size, how much has come, and why the last try ended.
    pub fn state(&self) -> Value {
        let getting = lock(&self.getting);
        let mut said = json!({ "size": self.known.size(), "state": if self.here() { "ready" } else if getting.now.is_some() { "getting" } else { "missing" } });
        if let Some((progress, _)) = &getting.now { said["done"] = json!(progress.done()); }
        if let Some(why) = &getting.failed { said["message"] = json!(why); }
        said
    }

    /// Fetches it, unless it is here or on its way; `then` runs once it is here.
    pub fn get(&self, then: impl FnOnce() + Send + 'static) -> Value {
        if self.here() { then(); return json!({ "ok": true }) }
        let (progress, stop) = (Arc::new(Progress::default()), Arc::new(AtomicBool::new(false)));
        {
            let mut getting = lock(&self.getting);
            if getting.now.is_some() { return json!({ "ok": true }) }
            *getting = Getting { now: Some((progress.clone(), stop.clone())), failed: None };
        }
        let (known, hub, models, emit, event, getting) = (self.known, self.hub.clone(), self.models.clone(), self.emit.clone(), self.event, self.getting.clone());
        std::thread::spawn(move || {
            let (ended, telling) = (Arc::new(AtomicBool::new(false)), emit.clone());
            let watch = { let ended = ended.clone(); std::thread::spawn(move || while !ended.load(Ordering::SeqCst) { telling(event, json!({})); std::thread::sleep(Duration::from_millis(500)); }) };
            let files: Vec<RepoFile> = known.files.iter().map(|(path, size, sha)| RepoFile { path: (*path).to_owned(), size: *size, sha256: Some((*sha).to_owned()) }).collect();
            let got = HubClient::new(&hub).map_err(|e| DownloadError::Network(e.to_string()))
                .and_then(|client| download(&client, known.repo, &files, &models, &progress, &stop, &Options { revision: Some(known.revision.into()), ..Options::default() }));
            ended.store(true, Ordering::SeqCst);
            let _ = watch.join();
            let came = got.is_ok();
            *lock(&getting) = Getting { now: None, failed: got.err().and_then(|why| why_not(&why)) };
            emit(event, json!({}));
            if came { then() }
        });
        json!({ "ok": true })
    }

    pub fn stop(&self) -> Value {
        if let Some((_, stop)) = &lock(&self.getting).now { stop.store(true, Ordering::SeqCst); }
        json!({ "ok": true })
    }

    /// Only what was fetched here is removed, never a folder a test named.
    pub fn remove(&self) -> Value {
        if lock(&self.getting).now.is_some() { return failed("The model is being fetched. Stop that first.") }
        let folder = self.kept();
        if folder.exists() && let Err(why) = std::fs::remove_dir_all(&folder) { return failed(format!("The model could not be removed: {why}")) }
        (self.emit)(self.event, json!({}));
        json!({ "ok": true })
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
}
