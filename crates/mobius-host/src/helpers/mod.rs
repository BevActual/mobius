//! The small helpers on this computer (docs/design/small-helpers.md): models of some tens of megabytes that do one narrow
//! thing each without asking a language model. Each is fetched and used only once the person turned on what needs it.
pub mod fetched;

use fetched::{Fetched, Known};
use mobius_apps::Emit;
use mobius_meaning::{Row, sorter::{self, Learned}, words::Words};
use serde_json::Value;
use std::{path::{Path, PathBuf}, sync::{Arc, Mutex, MutexGuard, PoisonError}, time::{Duration, Instant}};

/// bge-small-en-v1.5 by BAAI, under the MIT license; the copy with its numbers in eight bits, made by Xenova.
const WORDS: Known = Known {
    repo: "Xenova/bge-small-en-v1.5",
    revision: "ea104dacec62c0de699686887e3f920caeb4f3e3",
    files: &[
        ("tokenizer.json", 711_396, "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66"),
        ("onnx/model_quantized.onnx", 34_014_426, "6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4"),
    ],
};

/// A model nobody has used for this long is put away, and its memory given back.
const RESTS_AFTER: Duration = Duration::from_secs(3 * 60);

pub const EVENT: &str = "mobius:helpers";

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> { m.lock().unwrap_or_else(PoisonError::into_inner) }

pub struct Helpers { pub words: Fetched, open: Mutex<Option<(Arc<Words>, Instant)>>, learned: Mutex<Learned>, learned_at: PathBuf }

impl Helpers {
    pub fn new(data_dir: &Path, emit: Emit) -> Helpers {
        let learned_at = data_dir.join("mail").join("learned.json");
        let words = Fetched::new(&WORDS, data_dir.join("helpers"), emit, EVENT).hub(std::env::var("MOBIUS_HELPERS_HUB").ok()).stand_in(std::env::var_os("MOBIUS_HELPERS_WORDS").map(PathBuf::from));
        Helpers { words, open: Mutex::default(), learned: Mutex::new(mobius_save::read_json(&learned_at).unwrap_or_default()), learned_at }
    }

    /// The model that reads words, opened when it is needed.
    fn reader(&self) -> Result<Arc<Words>, String> {
        let mut open = lock(&self.open);
        if let Some((words, used)) = open.as_mut() { *used = Instant::now(); return Ok(words.clone()) }
        if !self.words.here() { return Err("What sorts and finds by meaning isn’t on this computer yet.".into()) }
        let folder = self.words.folder();
        let words = Arc::new(Words::open(&folder.join(WORDS.files[1].0), &folder.join(WORDS.files[0].0))?);
        *open = Some((words.clone(), Instant::now()));
        Ok(words)
    }

    /// Puts away what has not been used for a while. Called now and then.
    pub fn rest(&self) {
        let mut open = lock(&self.open);
        if open.as_ref().is_some_and(|(_, used)| used.elapsed() >= RESTS_AFTER) { *open = None }
    }

    /// Where an email seems to belong, and whether that is sure. Where the person put one like it from the same sender
    /// comes first, if they said Mobius may learn from that.
    pub fn sort(&self, from: &str, prompt: &str, learns: bool) -> Result<Option<(String, bool)>, String> {
        let row = self.reader()?.of(prompt)?;
        if learns && let Some(group) = lock(&self.learned).group(from, &row) { return Ok(Some((group.to_owned(), true))) }
        Ok(sorter::sort(&row).map(|(group, sure)| (group.to_owned(), sure)))
    }

    pub fn learn(&self, from: &str, prompt: &str, group: &str) -> Result<(), String> {
        let row: Row = self.reader()?.of(prompt)?;
        let mut learned = lock(&self.learned);
        learned.add(from, row, group);
        mobius_save::json(&self.learned_at, &*learned).map_err(|e| format!("What was learned could not be kept: {e}"))
    }
    pub fn learned(&self) -> usize { lock(&self.learned).len() }
    pub fn forget(&self) -> Result<(), String> {
        *lock(&self.learned) = Learned::default();
        if self.learned_at.exists() { std::fs::remove_file(&self.learned_at).map_err(|e| format!("What was learned could not be cleared: {e}"))? }
        Ok(())
    }

    pub fn state(&self) -> Value { self.words.state() }
}
