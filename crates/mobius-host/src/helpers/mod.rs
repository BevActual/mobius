//! The small helpers on this computer (docs/design/small-helpers.md): models of some tens of megabytes that do one narrow
//! thing each without asking a language model. Each is fetched and used only once the person turned on what needs it.
pub mod fetched;

use fetched::{Fetched, Known};
use mobius_apps::Emit;
use mobius_meaning::{Row, photos::{Asked, Look}, sorter::{self, Learned}, words::Words};
use mobius_workspace::meaning::{Kind, Meaning, Piece};
use serde_json::{Value, json};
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

/// CLIP ViT-B/32 by OpenAI, under the MIT license; the copy with its numbers in eight bits, made by Xenova.
const PHOTOS: Known = Known {
    repo: "Xenova/clip-vit-base-patch32",
    revision: "6b7c523703ae26e39be4b03774966f8571c7f523",
    files: &[
        ("tokenizer.json", 2_224_119, "f7f3b7af117d467b58374797691a6438d3e6b9e9cef800dfd5dced7f697a90cd"),
        ("onnx/text_model_quantized.onnx", 64_504_507, "73baab855d406190da9faa498cfedf65f15cf309f4cc7385b7b032e6d08e5c3a"),
        ("onnx/vision_model_quantized.onnx", 89_117_001, "583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299"),
    ],
};

/// What counts as close, as tried with questions in other words (docs/design/small-helpers.md): at least so near, and
/// hardly further off than the best. Few are shown, since something is always the nearest.
const DOCUMENTS: (f32, f32, usize) = (0.565, 0.06, 3);
const PICTURES: (f32, f32, usize) = (0.27, 0.025, 4);

/// A model nobody has used for this long is put away, and its memory given back.
const RESTS_AFTER: Duration = Duration::from_secs(3 * 60);

pub const EVENT: &str = "mobius:helpers";

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> { m.lock().unwrap_or_else(PoisonError::into_inner) }

type Held<T> = Mutex<Option<(Arc<T>, Instant)>>;

pub struct Helpers { pub words: Fetched, pub photos: Fetched, meaning: Meaning, open: Held<Words>, look: Held<Look>, asked: Held<Asked>, learned: Mutex<Learned>, learned_at: PathBuf }

impl Helpers {
    /// `workspace` is where what is found lies.
    pub fn new(data_dir: &Path, workspace: &Path, emit: Emit) -> Helpers {
        let learned_at = data_dir.join("mail").join("learned.json");
        let fetched = |known, stand_in: &str| Fetched::new(known, data_dir.join("helpers"), emit.clone(), EVENT).hub(std::env::var("MOBIUS_HELPERS_HUB").ok()).stand_in(std::env::var_os(stand_in).map(PathBuf::from));
        let (words, photos) = (fetched(&WORDS, "MOBIUS_HELPERS_WORDS"), fetched(&PHOTOS, "MOBIUS_HELPERS_PHOTOS"));
        Helpers { words, photos, meaning: Meaning::new(workspace, data_dir.join("helpers").join("found.sqlite")), open: Mutex::default(), look: Mutex::default(), asked: Mutex::default(), learned: Mutex::new(mobius_save::read_json(&learned_at).unwrap_or_default()), learned_at }
    }

    /// The model that reads words, opened when it is needed.
    fn reader(&self) -> Result<Arc<Words>, String> {
        let at = self.words.folder();
        held(&self.open, &self.words, || Words::open(&at.join(WORDS.files[1].0), &at.join(WORDS.files[0].0)))
    }

    /// Puts away what has not been used for a while. Called now and then.
    pub fn rest(&self) {
        fn put_away<T>(held: &Held<T>) {
            let mut held = lock(held);
            if held.as_ref().is_some_and(|(_, used)| used.elapsed() >= RESTS_AFTER) { *held = None }
        }
        put_away(&self.open);
        put_away(&self.look);
        put_away(&self.asked);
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

    /// What a kind of finding reads with.
    fn fetched(&self, kind: Kind) -> &Fetched { match kind { Kind::Words => &self.words, Kind::Photos => &self.photos } }

    /// Reads what is new among the documents or the photos, as long as `go_on` says so. Answers whether all is read.
    pub fn read(&self, kind: Kind, go_on: &mut dyn FnMut(usize, usize) -> bool) -> Result<bool, String> {
        if !self.fetched(kind).here() { return Ok(false) }
        self.meaning.read(kind, &|piece| match piece {
            // What one line or photo makes the model fail on is passed over; only a model that cannot be used ends the round.
            Piece::Line { title, text } => Ok(self.reader()?.of(&format!("{title}. {text}")).ok()),
            Piece::Photo { rgb, wide, high } => Ok(held(&self.look, &self.photos, || Look::open(&self.photos.folder().join(PHOTOS.files[2].0)))?.of(rgb, *wide, *high).ok()),
        }, go_on)
    }

    /// What is close in meaning to what was asked for: documents with the line that fits, and photos.
    pub fn find(&self, asked: &str, documents: bool, photos: bool) -> Result<Value, String> {
        let near = |kind, row: &Row, (least, within, most): (f32, f32, usize)| self.meaning.near(kind, row, least, within, most);
        let mut found = json!({ "documents": [], "photos": [] });
        if documents && self.words.here() {
            found["documents"] = near(Kind::Words, &self.reader()?.of_question(asked)?, DOCUMENTS)?.into_iter().map(|n| json!({ "path": n.path, "title": n.title, "line": n.line, "text": n.text })).collect();
        }
        if photos && self.photos.here() {
            let at = self.photos.folder();
            let row = held(&self.asked, &self.photos, || Asked::open(&at.join(PHOTOS.files[1].0), &at.join(PHOTOS.files[0].0)))?.of(asked)?;
            found["photos"] = near(Kind::Photos, &row, PICTURES)?.into_iter().map(|n| json!({ "path": n.path, "title": n.title })).collect();
        }
        Ok(found)
    }

    /// Throws away what was read of the documents or the photos.
    pub fn forget_read(&self, kind: Kind) -> Result<(), String> { self.meaning.forget(kind) }

    /// Nothing uses a model any more: it is not fetched on, and its room on the disk is given back.
    pub fn let_go(&self, kind: Kind) {
        let fetched = self.fetched(kind);
        fetched.stop();
        match kind { Kind::Words => *lock(&self.open) = None, Kind::Photos => { *lock(&self.look) = None; *lock(&self.asked) = None } }
        fetched.remove();
    }
}

/// A model, opened when it is needed and kept while it is used.
fn held<T>(held: &Held<T>, fetched: &Fetched, open: impl FnOnce() -> Result<T, String>) -> Result<Arc<T>, String> {
    let mut held = lock(held);
    if let Some((model, used)) = held.as_mut() { *used = Instant::now(); return Ok(model.clone()) }
    if !fetched.here() { return Err("What this needs isn’t on this computer yet.".into()) }
    let model = Arc::new(open()?);
    *held = Some((model.clone(), Instant::now()));
    Ok(model)
}
