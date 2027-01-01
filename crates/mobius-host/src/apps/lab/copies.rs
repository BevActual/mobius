//! Smaller copies of a model: the same model keeping fewer bits of each number, so it takes less memory and answers sooner,
//! and may get more wrong. From a full (16-bit or larger) model one is made here, by the llama-quantize that comes with
//! llama.cpp; from one that is small already, what its makers offer is listed, since making small twice over loses more.
use super::{failed, lock};
use mobius_apps::Emit;
use mobius_runtime::{download::free_space, gguf::parse_quant, hub::{HubClient, RepoFile, RepoSummary, candidates_from}, server::{Tied, end}};
use serde_json::{Value, json};
use std::{io::{BufRead, BufReader}, path::{Path, PathBuf}, process::{Command, Stdio}, sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}}};

/// The copies offered: how many bits, how llama.cpp calls it, and how many bits a number takes in all.
const KINDS: [(u32, &str, f64); 5] = [(8, "Q8_0", 8.5), (6, "Q6_K", 6.6), (5, "Q5_K_M", 5.7), (4, "Q4_K_M", 4.9), (3, "Q3_K_M", 4.0)];
/// Where copies made here are kept, in the folder of models.
pub const FOLDER: &str = "Made in Lab";

/// A model a copy can be made of, as the models on this computer are listed.
#[derive(Clone, Debug)]
pub struct Source { pub id: String, pub repo: Option<String>, pub file: String, pub path: PathBuf, pub size: u64 }

/// How many bits a copy keeps of each number, from its name: Q4_K_M keeps 4, BF16 16.
fn bits(file: &str) -> Option<u32> {
    let quant = parse_quant(file)?;
    let digits: String = quant.trim_start_matches("UD-").chars().skip_while(|c| !c.is_ascii_digit()).take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}
fn made_name(file: &str, kind: &str) -> String {
    let stem = file.strip_suffix(".gguf").unwrap_or(file);
    let stem = parse_quant(file).and_then(|q| { let at = stem.to_ascii_uppercase().rfind(&q)?; Some(stem[..at].trim_end_matches(['-', '.', '_']).to_owned()) }).unwrap_or_else(|| stem.to_owned());
    format!("{stem}-{kind}.gguf")
}
/// Whether smaller ones can be made of it here: from a full model in one file, where the program for it is.
fn can_make(source: &Source, program: Option<&Path>) -> bool { bits(&source.file).is_some_and(|b| b >= 16) && !source.file.contains("-of-") && program.is_some() }

/// The program that makes copies, beside the one that runs models.
pub fn program(server: &Path) -> Option<PathBuf> {
    let found = server.with_file_name(format!("llama-quantize{}", std::env::consts::EXE_SUFFIX));
    found.is_file().then_some(found)
}

#[derive(Clone)]
struct Now { id: String, bits: u32, done: f64 }

pub struct Copies { emit: Emit, hub: String, folder: PathBuf, now: Arc<Mutex<Option<Now>>>, failed: Arc<Mutex<Option<String>>>, stop: Arc<AtomicBool> }

impl Copies {
    pub fn new(emit: Emit, models: &Path) -> Copies {
        let hub = std::env::var("MOBIUS_TEST_HUB").unwrap_or_else(|_| "https://huggingface.co".into());
        Copies { emit, hub, folder: models.join(FOLDER), now: Arc::default(), failed: Arc::default(), stop: Arc::default() }
    }

    /// The smaller copies of a model there could be, the largest first. `here` are the files on this computer.
    pub fn offer(&self, source: &Source, server: Option<&Path>, here: &[String]) -> Value {
        let most = bits(&source.file).unwrap_or(16);
        if can_make(source, server.and_then(program).as_deref()) {
            let full = f64::from(most);
            return json!({ "ok": true, "copies": KINDS.iter().filter(|(b, kind, _)| *b < most && !here.contains(&made_name(&source.file, kind))).map(|(b, _, takes)| json!({ "bits": b, "size": (source.size as f64 * takes / full) as u64, "file": null })).collect::<Vec<_>>() });
        }
        let Some(repo) = &source.repo else { return json!({ "ok": true, "copies": [] }) };
        match HubClient::new(&self.hub).and_then(|client| client.files(repo)) {
            Ok(files) => json!({ "ok": true, "copies": offered(repo, &files, most, source, here) }),
            Err(_) => failed("Hugging Face could not be reached."),
        }
    }

    pub fn status(&self) -> Value {
        if let Some(n) = lock(&self.now).as_ref() { return json!({ "id": n.id, "bits": n.bits, "done": n.done }) }
        lock(&self.failed).as_ref().map_or(Value::Null, |why| json!({ "message": why }))
    }

    pub fn stop(&self) -> Value { self.stop.store(true, Ordering::SeqCst); json!({ "ok": true }) }

    pub fn make(&self, source: &Source, server: Option<&Path>, wanted: u32) -> Value {
        let Some(program) = server.and_then(program).filter(|p| can_make(source, Some(p))) else { return failed("A copy of this model can’t be made here.") };
        let Some((_, kind, takes)) = KINDS.iter().find(|k| k.0 == wanted) else { return failed("There is no such copy.") };
        if let Err(why) = std::fs::create_dir_all(&self.folder) { return failed(format!("The copy could not be made: {why}")) }
        let size = (source.size as f64 * takes / 16.0) as u64;
        if free_space(&self.folder).is_some_and(|free| free < size + size / 10) { return failed(format!("It needs {:.1} GB of free space on the drive.", size as f64 * 1.1 / 1e9)) }
        let (to, part) = (self.folder.join(made_name(&source.file, kind)), self.folder.join(format!("{}.part", made_name(&source.file, kind))));
        if to.exists() { return failed("That copy is already here.") }
        {
            let mut now = lock(&self.now);
            if now.is_some() { return failed("Another copy is being made.") }
            *now = Some(Now { id: source.id.clone(), bits: wanted, done: 0.0 });
            *lock(&self.failed) = None;
            self.stop.store(false, Ordering::SeqCst);
        }
        let (emit, now, failed, stop) = (self.emit.clone(), self.now.clone(), self.failed.clone(), self.stop.clone());
        let mut command = Command::new(program);
        command.arg(&source.path).arg(&part).arg(kind).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
        std::thread::spawn(move || {
            let made = run(command, &stop, &|done| { if let Some(n) = lock(&now).as_mut() { n.done = done } emit("mobius:lab-test", json!({})); })
                .and_then(|whole| if whole { std::fs::rename(&part, &to).map_err(|e| e.to_string()) } else { Ok(()) });
            let _ = std::fs::remove_file(&part);
            *lock(&failed) = made.err().map(|why| format!("The copy could not be made: {why}"));
            *lock(&now) = None;
            emit("mobius:lab-test", json!({}));
        });
        json!({ "ok": true })
    }
}

/// Runs the program to its end, telling how far it is. False when the person stopped it.
fn run(mut command: Command, stop: &Arc<AtomicBool>, tell: &dyn Fn(f64)) -> Result<bool, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window
    }
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    let _tied = Tied::to_us(&child);
    let said = child.stderr.take();
    let (lines, heard) = std::sync::mpsc::channel();
    std::thread::spawn(move || { for line in said.into_iter().flat_map(|s| BufReader::new(s).lines()).map_while(Result::ok) { if lines.send(line).is_err() { break } } });
    let mut last = String::new();
    loop {
        if stop.load(Ordering::SeqCst) { end(&mut child); return Ok(false) }
        match heard.recv_timeout(std::time::Duration::from_millis(200)) {
            Ok(line) => { if let Some(done) = progress(&line) { tell(done) } else if !line.trim().is_empty() { last = line } }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    let ended = child.wait().map_err(|e| e.to_string())?;
    if ended.success() { Ok(true) } else { Err(last.chars().take(200).collect()) }
}

/// `[  12/ 310]  blk.0.attn_q.weight …`: how far that is, 0 to 1.
fn progress(line: &str) -> Option<f64> {
    let (at, of) = line.trim_start().strip_prefix('[')?.split_once(']')?.0.split_once('/')?;
    let (at, of): (f64, f64) = (at.trim().parse().ok()?, of.trim().parse().ok()?);
    (of > 0.0).then(|| (at / of).min(1.0))
}

/// One file for each number of bits under the one here, in the same make as it where there is one.
fn offered(repo: &str, files: &[RepoFile], most: u32, source: &Source, here: &[String]) -> Vec<Value> {
    let all = candidates_from(&RepoSummary { id: repo.to_owned(), downloads: 0, likes: 0, pipeline_tag: None, gated: false }, files);
    let name = |path: &str| path.rsplit('/').next().unwrap_or(path).to_owned();
    let dynamic = parse_quant(&source.file).is_some_and(|q| q.starts_with("UD-"));
    KINDS.iter().filter(|k| k.0 < most).filter_map(|(b, kind, _)| {
        let of: Vec<_> = all.iter().filter(|c| bits(&name(&c.file)) == Some(*b)).collect();
        let best = of.iter().find(|c| dynamic && c.quant.starts_with("UD-")).or_else(|| of.iter().find(|c| c.quant == *kind)).or_else(|| of.first())?;
        (!here.contains(&name(&best.file))).then(|| json!({ "bits": b, "size": best.size, "file": best.file }))
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(file: &str) -> Source { Source { id: file.into(), repo: Some("a/M-GGUF".into()), file: file.into(), path: file.into(), size: 16_000_000_000 } }
    fn file(path: &str, size: u64) -> RepoFile { RepoFile { path: path.into(), size, sha256: None } }

    #[test]
    fn names_a_copy_after_its_model() {
        assert_eq!(made_name("Qwen3.5-9B-BF16.gguf", "Q4_K_M"), "Qwen3.5-9B-Q4_K_M.gguf");
        assert_eq!(made_name("mine.gguf", "Q8_0"), "mine-Q8_0.gguf");
        assert_eq!((bits("M-UD-Q4_K_XL.gguf"), bits("M-BF16.gguf"), bits("M-IQ3_XXS.gguf"), bits("mine.gguf")), (Some(4), Some(16), Some(3), None));
    }

    #[test]
    fn is_made_only_from_a_full_model() {
        let program = Path::new("/llama-quantize");
        assert!(can_make(&source("M-BF16.gguf"), Some(program)));
        assert!(!can_make(&source("M-Q8_0.gguf"), Some(program)) && !can_make(&source("M-BF16.gguf"), None) && !can_make(&source("M-BF16-00001-of-00002.gguf"), Some(program)));
    }

    #[test]
    fn offers_one_of_each_size_below_the_one_here() {
        let files = [file("M-Q8_0.gguf", 9), file("M-Q5_K_S.gguf", 6), file("M-Q5_K_M.gguf", 7), file("M-UD-Q5_K_XL.gguf", 8), file("M-Q4_K_M.gguf", 5), file("M-UD-IQ3_XXS.gguf", 3), file("README.md", 1)];
        let got = |s: &str, here: &[String]| offered("a/M-GGUF", &files, bits(s).unwrap_or(16), &source(s), here).iter().map(|c| c["file"].as_str().unwrap_or("").to_owned()).collect::<Vec<_>>();
        assert_eq!(got("M-Q8_0.gguf", &[]), ["M-Q5_K_M.gguf", "M-Q4_K_M.gguf", "M-UD-IQ3_XXS.gguf"]);
        assert_eq!(got("M-UD-Q6_K_XL.gguf", &["M-Q4_K_M.gguf".into()]), ["M-UD-Q5_K_XL.gguf", "M-UD-IQ3_XXS.gguf"]);
    }

    #[test]
    fn reads_how_far_it_is() {
        assert_eq!(progress("[  31/ 310]   blk.2.attn_q.weight - [ 4096]"), Some(0.1));
        assert_eq!(progress("llama_model_loader: loaded meta data"), None);
    }
}
