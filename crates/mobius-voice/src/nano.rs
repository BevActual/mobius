//! Chatterbox Nano (Resemble AI, MIT): a 110M voice that speaks in the voice of a short recording and reads
//! expression tags ([laugh], [sigh], [whispering], [happy], …). It runs from ONNX graphs, as the community conversion
//! `owensong/chatterbox-nano-ONNX` exports them and `scripts/voice-nano-parts.py` makes them smaller and quicker,
//! through the onnxruntime sherpa-onnx already brings:
//!
//! - `speech_encoder`: a recording (24 kHz) into the voice's conditioning. Run once per voice; the result is saved
//!   beside it as `<voice>.nanovoice`, so a voice that has one never needs this graph, or its download.
//! - `embeddings`: a plain table, a row for each text and speech token, read from the disk a line at a time.
//! - `language`: a 12-layer GPT-2 that writes speech tokens (25 a second), with its cache in f16.
//! - `before`, `step`, `after`: the decoder, from speech tokens, in the voice, to 24 kHz sound. `step` runs twice.
//!
//! The text goes through GPT-2's byte-level BPE (`tokenizer.json`), done here, with its added tokens (the tags)
//! matched first. This mirrors the conversion's own `run_onnx.py`: same inputs, same sampling (top-k 1000, top-p
//! 0.95, repetition penalty 1.2), so the sound is the model's, not a guess at it. Two changes, both measured: a
//! calmer temperature (`TEMPERATURE`) and a shorter voice prompt (`PROMPT_SECONDS`).

use std::borrow::Cow;
use std::collections::HashMap;

use half::f16;
use ort::session::{OutputSelector, RunOptions, Session, SessionInputValue, SessionOutputs};
use ort::value::{DynValue, Tensor};

/// The sample rate Nano reads and writes.
pub const SAMPLE_RATE: i32 = 24_000;
const START_SPEECH: i64 = 6561;
const STOP_SPEECH: i64 = 6562;
const SILENCE: i64 = 4299;
const END_OF_TEXT: i64 = 50256;
const LAYERS: usize = 12;
const HEADS: usize = 12;
const HEAD_SIZE: usize = 64;
/// Drawing temperature. The conversion's 0.8 misread a word in 9 of 18 test lines (6 sentences, 3 seeds, Moonshine
/// writing them down); 0.5 in 3 of 18, with the same voice likeness and no flatter pitch (3.4 semitones of spread
/// against 3.7).
const TEMPERATURE: f64 = 0.5;
/// The voice's recording is cut to its last 5 s before it is described. The decoder carries the whole prompt in
/// every line, so a 9 s recording made each line about 25% slower, for the same likeness (3 s lost the words).
const PROMPT_SECONDS: usize = 5;
/// About 20 s of speech: a sentence or two, which is what Mobius sends.
const MAX_SPEECH_TOKENS: usize = 500;

/// Nano's files. `encoder` is needed only for a voice that has no `.nanovoice` yet.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct NanoFiles {
    pub embeddings: String,
    pub language: String,
    /// The decoder's start: speech tokens and the voice into a first draft and what guides it.
    pub before: String,
    /// Its middle: one move from the draft towards the sound, run twice.
    pub step: String,
    /// Its end: the finished picture of the sound, into sound.
    pub after: String,
    pub tokenizer: String,
    #[serde(default)]
    pub encoder: Option<String>,
}

/// A voice, as the speech encoder describes it.
#[derive(Debug, Clone, PartialEq)]
pub struct Conditioning {
    /// (1, frames, 768)
    pub features: (usize, Vec<f32>),
    /// The recording as speech tokens.
    pub tokens: Vec<i64>,
    /// (1, 192)
    pub speaker: Vec<f32>,
    /// (1, frames, 80)
    pub speaker_features: (usize, Vec<f32>),
}

const MAGIC: &[u8; 8] = b"NANOVOIC";

impl Conditioning {
    /// This voice with `amount` (0-1) of `other`'s timbre: the voice prints mixed (and kept at this one's length),
    /// the delivery prompt kept as this voice's.
    #[must_use]
    pub fn blended(&self, other: &Conditioning, amount: f32) -> Conditioning {
        let t = if amount.is_finite() { amount.clamp(0.0, 1.0) } else { 0.0 };
        let norm = |v: &[f32]| v.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
        let length = norm(&self.speaker);
        let mut speaker: Vec<f32> = self.speaker.iter().zip(&other.speaker).map(|(a, b)| a * (1.0 - t) + b * t).collect();
        let now = norm(&speaker);
        speaker.iter_mut().for_each(|x| *x *= length / now);
        Conditioning { speaker, ..self.clone() }
    }

    /// `NANOVOIC`, then u32 little-endian counts (feature frames, tokens, speaker-feature frames) and the values:
    /// features f32 x frames x 768, tokens i64, speaker f32 x 192, speaker features f32 x frames x 80.
    #[must_use]
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut out = MAGIC.to_vec();
        for n in [self.features.0, self.tokens.len(), self.speaker_features.0] {
            out.extend_from_slice(&u32::try_from(n).unwrap_or(u32::MAX).to_le_bytes());
        }
        self.features.1.iter().for_each(|v| out.extend_from_slice(&v.to_le_bytes()));
        self.tokens.iter().for_each(|v| out.extend_from_slice(&v.to_le_bytes()));
        self.speaker.iter().for_each(|v| out.extend_from_slice(&v.to_le_bytes()));
        self.speaker_features.1.iter().for_each(|v| out.extend_from_slice(&v.to_le_bytes()));
        out
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        let bad = || "The voice's saved description is damaged.".to_owned();
        if bytes.len() < 20 || &bytes[..8] != MAGIC {
            return Err(bad());
        }
        let count = |at: usize| bytes.get(at..at + 4).and_then(|b| b.try_into().ok()).map(u32::from_le_bytes).map(|n| n as usize).ok_or_else(bad);
        let (frames, tokens, speaker_frames) = (count(8)?, count(12)?, count(16)?);
        let want = 20 + frames * 768 * 4 + tokens * 8 + 192 * 4 + speaker_frames * 80 * 4;
        if bytes.len() != want || frames == 0 || tokens == 0 || speaker_frames == 0 {
            return Err(bad());
        }
        let mut at = 20;
        let mut floats = |n: usize| {
            let v: Vec<f32> = bytes[at..at + n * 4].as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect();
            at += n * 4;
            v
        };
        let features = floats(frames * 768);
        let start = 20 + frames * 768 * 4;
        let ids: Vec<i64> = bytes[start..start + tokens * 8].as_chunks::<8>().0.iter().map(|c| i64::from_le_bytes(*c)).collect();
        let rest = &bytes[start + tokens * 8..];
        let speaker: Vec<f32> = rest[..192 * 4].as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect();
        let speaker_features: Vec<f32> = rest[192 * 4..].as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect();
        Ok(Self { features: (frames, features), tokens: ids, speaker, speaker_features: (speaker_frames, speaker_features) })
    }
}

/// GPT-2's byte-level BPE, from a `tokenizer.json`, with its added tokens.
pub struct Bpe {
    vocab: HashMap<String, i64>,
    ranks: HashMap<(String, String), usize>,
    added: Vec<(String, i64)>,
    bytes: [char; 256],
    /// How many `<|endoftext|>` end the ids: two in owensong's conversion, one in exports matching the original.
    ends: usize,
    /// Splits the text before merging: GPT-2's way, or Qwen's.
    split: fn(&str) -> Vec<&str>,
}

impl Bpe {
    pub fn parse(json: &str) -> Result<Self, String> {
        let bad = || "The voice's word list could not be read.".to_owned();
        let v: serde_json::Value = serde_json::from_str(json).map_err(|_| bad())?;
        let vocab: HashMap<String, i64> = v["model"]["vocab"].as_object().ok_or_else(bad)?.iter().filter_map(|(k, id)| id.as_i64().map(|id| (k.clone(), id))).collect();
        let mut ranks = HashMap::new();
        for (rank, m) in v["model"]["merges"].as_array().ok_or_else(bad)?.iter().enumerate() {
            let pair = match m {
                serde_json::Value::Array(p) => p.first().and_then(|a| a.as_str()).zip(p.get(1).and_then(|b| b.as_str())).map(|(a, b)| (a.to_owned(), b.to_owned())),
                serde_json::Value::String(s) => s.split_once(' ').map(|(a, b)| (a.to_owned(), b.to_owned())),
                _ => None,
            };
            if let Some(pair) = pair {
                ranks.insert(pair, rank);
            }
        }
        let mut added: Vec<(String, i64)> = v["added_tokens"].as_array().ok_or_else(bad)?.iter().filter_map(|t| t["content"].as_str().zip(t["id"].as_i64()).map(|(c, id)| (c.to_owned(), id))).collect();
        // The longest first, so "[clear throat]" isn't read as something shorter.
        added.sort_by_key(|a| std::cmp::Reverse(a.0.len()));
        let ends = v["post_processor"]["single"].as_array().map_or(2, |s| s.iter().filter(|p| p.get("SpecialToken").is_some()).count());
        Ok(Self { vocab, ranks, added, bytes: byte_chars(), ends, split: if v["qwen"] == true { qwen_pieces } else { pieces } })
    }

    /// The ids for `text`, ending as the tokenizer's template does (`<|endoftext|>`, once or twice).
    #[must_use]
    pub fn encode(&self, text: &str) -> Vec<i64> {
        let mut ids = self.words(text);
        ids.extend(std::iter::repeat_n(END_OF_TEXT, self.ends));
        ids
    }

    /// The ids for `text` alone.
    #[must_use]
    pub fn words(&self, text: &str) -> Vec<i64> {
        let mut ids = Vec::new();
        let mut rest = text;
        while !rest.is_empty() {
            let next = self.added.iter().filter_map(|(t, id)| rest.find(t.as_str()).map(|at| (at, t.len(), *id))).min_by_key(|(at, len, _)| (*at, usize::MAX - len));
            match next {
                Some((at, len, id)) => {
                    self.plain(&rest[..at], &mut ids);
                    ids.push(id);
                    rest = &rest[at + len..];
                }
                None => {
                    self.plain(rest, &mut ids);
                    rest = "";
                }
            }
        }
        ids
    }

    fn plain(&self, text: &str, ids: &mut Vec<i64>) {
        for piece in (self.split)(text) {
            let mapped: Vec<String> = piece.bytes().map(|b| self.bytes[usize::from(b)].to_string()).collect();
            for word in self.merge(mapped) {
                if let Some(id) = self.vocab.get(&word) {
                    ids.push(*id);
                }
            }
        }
    }

    fn merge(&self, mut word: Vec<String>) -> Vec<String> {
        loop {
            let best = word.windows(2).enumerate().filter_map(|(i, w)| self.ranks.get(&(w[0].clone(), w[1].clone())).map(|r| (*r, i))).min();
            let Some((_, i)) = best else { return word };
            let joined = format!("{}{}", word[i], word[i + 1]);
            word.splice(i..i + 2, [joined]);
        }
    }
}

/// GPT-2's map from bytes to the characters its vocabulary is written in.
fn byte_chars() -> [char; 256] {
    let mut out = ['\0'; 256];
    let mut extra = 0u32;
    for b in 0..=255u8 {
        let printable = (b'!'..=b'~').contains(&b) || (0xA1..=0xAC).contains(&b) || (0xAE..=0xFF).contains(&b);
        out[usize::from(b)] = if printable {
            char::from(b)
        } else {
            extra += 1;
            char::from_u32(255 + extra).unwrap_or('?')
        };
    }
    out
}

/// GPT-2's pre-tokenizer: `'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+`.
#[must_use]
pub fn pieces(text: &str) -> Vec<&str> {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let end = |i: usize| chars.get(i).map_or(text.len(), |(at, _)| *at);
    let letter = |c: char| c.is_alphabetic();
    let digit = |c: char| c.is_numeric();
    let other = |c: char| !c.is_whitespace() && !c.is_alphabetic() && !c.is_numeric();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let start = chars[i].0;
        let c = chars[i].1;
        // Contractions.
        if c == '\'' {
            let rest = &text[start + 1..];
            if let Some(len) = ["s", "t", "re", "ve", "m", "ll", "d"].iter().find(|s| rest.starts_with(**s)).map(|s| s.len()) {
                out.push(&text[start..start + 1 + len]);
                i += 1 + len;
                continue;
            }
        }
        // An optional space, then a run of one class.
        let (lead, first) = if c == ' ' { (1, chars.get(i + 1).map(|p| p.1)) } else { (0, Some(c)) };
        if let Some(f) = first {
            for class in [&letter as &dyn Fn(char) -> bool, &digit, &other] {
                if class(f) {
                    let mut j = i + lead;
                    while j < chars.len() && class(chars[j].1) {
                        j += 1;
                    }
                    out.push(&text[start..end(j)]);
                    i = j;
                    break;
                }
            }
            if end(i) != start {
                continue;
            }
        }
        // Whitespace: all of it but the last before a word, which goes with the word.
        let mut j = i;
        while j < chars.len() && chars[j].1.is_whitespace() {
            j += 1;
        }
        if j < chars.len() && j - i > 1 {
            j -= 1;
        }
        out.push(&text[start..end(j.max(i + 1))]);
        i = j.max(i + 1);
    }
    out
}

/// Qwen's pre-tokenizer: `(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+`.
#[must_use]
pub fn qwen_pieces(text: &str) -> Vec<&str> {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let end = |i: usize| chars.get(i).map_or(text.len(), |(at, _)| *at);
    let at = |i: usize| chars.get(i).map(|p| p.1);
    let run = |from: usize, class: &dyn Fn(char) -> bool| from + chars[from.min(chars.len())..].iter().take_while(|p| class(p.1)).count();
    let line = |c: char| c == '\r' || c == '\n';
    let mark = |c: char| !c.is_whitespace() && !c.is_alphabetic() && !c.is_numeric();
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(c) = at(i) {
        let short = if c == '\'' { ["re", "ve", "ll", "s", "t", "m", "d"].iter().find(|s| text[end(i + 1)..].get(..s.len()).is_some_and(|r| r.eq_ignore_ascii_case(s))) } else { None };
        let word = if c.is_alphabetic() { i } else { i + 1 };
        let marks = if c == ' ' { i + 1 } else { i };
        let next = if let Some(s) = short {
            i + 1 + s.len()
        } else if !line(c) && !c.is_numeric() && at(word).is_some_and(char::is_alphabetic) {
            run(word, &char::is_alphabetic)
        } else if c.is_numeric() {
            i + 1
        } else if at(marks).is_some_and(mark) {
            run(run(marks, &mark), &line)
        } else {
            // Spaces: up to the last line break among them, else all but the one before a word.
            let all = run(i, &char::is_whitespace);
            match (i..all).rev().find(|n| at(*n).is_some_and(line)) {
                Some(n) => n + 1,
                None if all < chars.len() && all - i > 1 => all - 1,
                None => all,
            }
        };
        out.push(&text[end(i)..end(next)]);
        i = next;
    }
    out
}

/// A small, seeded random source (xorshift64*): the same seed reads the same way.
pub(crate) struct Rng(pub(crate) u64);

impl Rng {
    pub(crate) fn unit(&mut self) -> f64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        #[allow(clippy::cast_precision_loss)]
        let v = (self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11) as f64;
        v / (1u64 << 53) as f64
    }
}

/// The next speech token: repetition penalty, temperature, top-k, top-p, then a draw.
fn sample(logits: &[f32], seen: &[i64], rng: &mut Rng, temperature: f64) -> i64 {
    let temperature = temperature.clamp(0.05, 2.0);
    let mut scores: Vec<f64> = logits.iter().map(|v| f64::from(*v)).collect();
    let mut once = seen.to_vec();
    once.sort_unstable();
    once.dedup();
    for id in once {
        if let Some(s) = usize::try_from(id).ok().and_then(|i| scores.get_mut(i)) {
            *s = if *s < 0.0 { *s * 1.2 } else { *s / 1.2 };
        }
    }
    let mut order: Vec<usize> = (0..scores.len()).collect();
    order.sort_by(|a, b| scores[*b].total_cmp(&scores[*a]));
    order.truncate(1000);
    let top = scores[order[0]] / temperature;
    let mut probs: Vec<f64> = order.iter().map(|i| (scores[*i] / temperature - top).exp()).collect();
    let total: f64 = probs.iter().sum();
    probs.iter_mut().for_each(|p| *p /= total);
    let mut sum = 0.0;
    let keep = probs.iter().take_while(|p| {
        let before = sum;
        sum += **p;
        before < 0.95
    }).count().max(1);
    probs.truncate(keep);
    order.truncate(keep);
    let kept: f64 = probs.iter().sum();
    let mut draw = rng.unit() * kept;
    for (i, p) in probs.iter().enumerate() {
        draw -= p;
        if draw <= 0.0 {
            return i64::try_from(order[i]).unwrap_or(STOP_SPEECH);
        }
    }
    i64::try_from(order[keep - 1]).unwrap_or(STOP_SPEECH)
}

pub(crate) fn err(e: impl std::fmt::Display) -> String {
    format!("The voice could not read that ({e}).")
}

/// The one onnxruntime environment a process may have, made on first use.
pub(crate) fn environment() -> Result<&'static ort::environment::Environment, String> {
    static ENV: std::sync::OnceLock<Result<ort::environment::Environment, String>> = std::sync::OnceLock::new();
    ENV.get_or_init(|| ort::environment::init().with_name("mobius-voice").build().map_err(err)).as_ref().map_err(Clone::clone)
}

/// Nano, loaded.
pub struct Nano {
    files: NanoFiles,
    embeddings: Embeddings,
    lm: Session,
    decoder: Decoder,
    encoder: Option<Session>,
    bpe: Bpe,
    voices: HashMap<String, Conditioning>,
    /// The language model's cache after the last voice it read in, so the next line in that voice starts at its text.
    heard: Option<(Vec<f32>, Vec<DynValue>)>,
}

/// The embeddings: rows of 768 f16, the 50276 text tokens' and then the 6563 speech tokens'. A line needs a few rows, so
/// they are read as they are needed and the 87 MB never sit in memory.
struct Embeddings(std::fs::File);

const TEXT_ROWS: i64 = 50276;
const SPEECH_ROWS: i64 = 6563;
const WIDTH: usize = 768;

impl Embeddings {
    fn open(path: &str) -> Result<Self, String> {
        let file = std::fs::File::open(path).map_err(err)?;
        let rows = u64::try_from(TEXT_ROWS + SPEECH_ROWS).unwrap_or(0);
        if file.metadata().map_err(err)?.len() != rows * WIDTH as u64 * 2 {
            return Err(err("the embeddings are not whole"));
        }
        Ok(Self(file))
    }

    fn add(&mut self, row: i64, out: &mut Vec<f32>) -> Result<(), String> {
        use std::io::{Read, Seek, SeekFrom};
        let mut bytes = [0u8; WIDTH * 2];
        self.0.seek(SeekFrom::Start(u64::try_from(row).map_err(err)? * bytes.len() as u64)).map_err(err)?;
        self.0.read_exact(&mut bytes).map_err(err)?;
        out.extend(bytes.as_chunks::<2>().0.iter().map(|b| f16::from_le_bytes(*b).to_f32()));
        Ok(())
    }

    /// A line's text. The model was made to hear the end of the text as the start of speech, so those take that row.
    fn text(&mut self, ids: &[i64]) -> Result<Vec<f32>, String> {
        let words = ids.iter().rposition(|id| *id != END_OF_TEXT).map_or(0, |last| last + 1);
        let mut out = Vec::with_capacity(ids.len() * WIDTH);
        for (n, id) in ids.iter().enumerate() {
            if n < words {
                if !(0..TEXT_ROWS).contains(id) {
                    return Err(err("a word is not in the table"));
                }
                self.add(*id, &mut out)?;
            } else {
                self.add(TEXT_ROWS + START_SPEECH, &mut out)?;
            }
        }
        Ok(out)
    }

    fn speech(&mut self, token: i64) -> Result<Vec<f32>, String> {
        let mut out = Vec::with_capacity(WIDTH);
        self.add(TEXT_ROWS + token.clamp(0, SPEECH_ROWS - 1), &mut out)?;
        Ok(out)
    }
}

/// Speech tokens into sound. In three graphs, not one: onnxruntime's loading grows faster than a graph does, so three
/// load in a quarter of the time, and the step that runs twice is kept once.
struct Decoder {
    before: Session,
    step: Session,
    after: Session,
    /// The frames before a line are the voice's own five seconds, the same for every line: what the step saw of them in
    /// each move of the first one, so later lines start after them. That is about
    /// a third of a short line's time, for 15 MB kept.
    seen: Option<(Conditioning, Vec<Seen>)>,
}

/// What one move saw of the voice's own frames, by the name the step takes it under.
type Seen = Vec<(String, DynValue)>;

/// Both graphs of the step are read: `nano-step-quick.onnx`, which remembers, and `nano-step.onnx`, which has no `keep`.
fn remembers(step: &Session) -> bool {
    step.inputs().iter().any(|i| i.name() == "keep")
}

/// Nothing remembered yet.
fn nothing(step: &Session) -> Result<Seen, String> {
    let mut out = Vec::new();
    for input in step.inputs() {
        let name = input.name();
        if name.starts_with("seen_") {
            out.push((name.to_owned(), Tensor::from_array(([1usize, 0, STEP_WIDTH], Vec::<f16>::new())).map_err(err)?.into()));
        } else if name.starts_with("tail_") {
            let wide = input.dtype().tensor_shape().and_then(|s| s.get(1)).and_then(|w| usize::try_from(*w).ok()).ok_or_else(|| err(name))?;
            out.push((name.to_owned(), Tensor::from_array(([1usize, wide, 2], vec![0f32; wide * 2])).map_err(err)?.into()));
        }
    }
    Ok(out)
}

/// A copy with memory of its own: kept as it came, a small value holds on to the whole block of the run that made it.
fn copied(value: &DynValue) -> Result<DynValue, String> {
    if let Ok((shape, data)) = value.try_extract_tensor::<f16>() {
        return Ok(Tensor::from_array((shape.to_vec(), data.to_vec())).map_err(err)?.into());
    }
    let (shape, data) = value.try_extract_tensor::<f32>().map_err(err)?;
    Ok(Tensor::from_array((shape.to_vec(), data.to_vec())).map_err(err)?.into())
}

/// The frames of `value` ([1, rows, frames]) from `from` on.
fn frames_after(value: &DynValue, from: usize) -> Result<DynValue, String> {
    let (shape, data) = value.try_extract_tensor::<f32>().map_err(err)?;
    let (rows, frames) = match shape.as_ref() {
        [1, rows, frames] => (usize::try_from(*rows).map_err(err)?, usize::try_from(*frames).map_err(err)?),
        _ => return Err(err("frames")),
    };
    if from >= frames {
        return Err(err("frames"));
    }
    let kept: Vec<f32> = data.chunks_exact(frames).flat_map(|row| &row[from..]).copied().collect();
    Ok(Tensor::from_array(([1usize, rows, frames - from], kept)).map_err(err)?.into())
}

/// What the first part hands to every move, besides the draft itself.
const GUIDES: [&str; 6] = ["guide_0", "guide_1", "guide_2", "guide_3", "guide_4", "guide_5"];
/// The moves from the draft to the sound.
const MOVES: i64 = 2;
/// Numbers a frame has inside the step.
const STEP_WIDTH: usize = 256;

impl Decoder {
    fn run(&mut self, tokens: Vec<i64>, voice: &Conditioning) -> Result<Vec<f32>, String> {
        // Each graph hands its working memory back after its run, or the three would hold about 200 MB more at once.
        let tidy = tidy()?;
        let mut start = self
            .before
            .run_with_options(ort::inputs![
                "speech_tokens" => Tensor::from_array(([1usize, tokens.len()], tokens)).map_err(err)?,
                "speaker_embeddings" => Tensor::from_array(([1usize, 192], voice.speaker.clone())).map_err(err)?,
                "speaker_features" => Tensor::from_array(([1usize, voice.speaker_features.0, 80], voice.speaker_features.1.clone())).map_err(err)?,
            ], &tidy)
            .map_err(err)?;
        let mut draft = start.remove("draft").ok_or_else(|| err("draft"))?;
        let length: DynValue;
        if remembers(&self.step) {
            let (picture, own) = quick(&mut self.step, &mut self.seen, draft, &start, voice)?;
            (draft, length) = (picture, Tensor::from_array(((), vec![own])).map_err(err)?.into());
        } else {
            for which in 0..MOVES {
                let mut given: Vec<(Cow<'_, str>, SessionInputValue<'_>)> = vec![("draft".into(), draft.into()), ("move".into(), one(which)?.into())];
                for name in GUIDES {
                    given.push((name.into(), start.get(name).ok_or_else(|| err(name))?.into()));
                }
                draft = self.step.run_with_options(given, &tidy).map_err(err)?.remove("moved").ok_or_else(|| err("moved"))?;
            }
            length = start.remove("prompt_length").ok_or_else(|| err("prompt_length"))?;
        }
        drop(start);
        let out = self.after.run_with_options(ort::inputs!["picture" => draft, "prompt_length" => length], &tidy).map_err(err)?;
        Ok(out.get("waveform").ok_or_else(|| err("waveform"))?.try_extract_tensor::<f32>().map_err(err)?.1.to_vec())
    }
}

/// The moves, with the voice's own frames done once: the first line in a voice goes through whole, and what the step
/// saw of them is kept; a later one starts after them. Gives the picture, and how many of its frames are the voice's.
fn quick(step: &mut Session, memory: &mut Option<(Conditioning, Vec<Seen>)>, mut draft: DynValue, start: &SessionOutputs<'_>, voice: &Conditioning) -> Result<(DynValue, i64), String> {
    let own = *start.get("prompt_length").ok_or_else(|| err("prompt_length"))?.try_extract_tensor::<i64>().map_err(err)?.1.first().ok_or_else(|| err("prompt_length"))?;
    let after = usize::try_from(own).map_err(err)?;
    let known = memory.take().filter(|(of, _)| of == voice).map(|(_, seen)| seen);
    let first = known.is_none();
    let mut guides = Vec::new();
    for name in GUIDES.into_iter().filter(|n| step.inputs().iter().any(|i| i.name() == *n)) {
        guides.push((name, frames_after(start.get(name).ok_or_else(|| err(name))?, if first { 0 } else { after })?));
    }
    if !first {
        draft = frames_after(&draft, after)?;
    }
    let options = tidy()?.with_outputs(if first { OutputSelector::default() } else { OutputSelector::no_default().with("moved") });
    let nothing = if first { nothing(step)? } else { Vec::new() };
    let mut seen: Vec<Seen> = known.unwrap_or_default();
    for which in 0..MOVES {
        let before = if first { &nothing } else { seen.get(usize::try_from(which).map_err(err)?).ok_or_else(|| err("seen"))? };
        let mut given: Vec<(Cow<'_, str>, SessionInputValue<'_>)> = vec![("draft".into(), draft.into()), ("move".into(), one(which)?.into()), ("keep".into(), one(if first { own } else { 0 })?.into())];
        given.extend(guides.iter().map(|(name, v)| ((*name).into(), v.into())));
        given.extend(before.iter().map(|(name, v)| (name.as_str().into(), v.into())));
        let mut out = step.run_with_options(given, &options).map_err(err)?;
        draft = out.remove("moved").ok_or_else(|| err("moved"))?;
        if first {
            let saw = nothing.iter().map(|(name, _)| {
                let given_out = name.replace("seen_", "see_").replace("tail_", "left_");
                Ok((name.clone(), copied(out.get(&given_out).ok_or_else(|| err(&given_out))?)?))
            });
            seen.push(saw.collect::<Result<_, String>>()?);
        }
    }
    *memory = Some((voice.clone(), seen));
    Ok((draft, if first { own } else { 0 }))
}

/// What gives a graph's working memory back after its run.
const SHRINK: (&str, &str) = ("memory.enable_memory_arena_shrinkage", "cpu:0");

fn tidy() -> Result<RunOptions, String> {
    let mut options = RunOptions::new().map_err(err)?;
    options.set(SHRINK.0, SHRINK.1).map_err(err)?;
    Ok(options)
}

/// One whole number, as a graph takes it.
fn one(n: i64) -> Result<DynValue, String> {
    Tensor::from_array(([1usize], vec![n])).map(DynValue::from).map_err(err)
}

impl Nano {
    pub fn load(files: &NanoFiles, threads: usize) -> Result<Self, String> {
        let env = environment()?;
        let open = |path: &str| -> Result<Session, String> {
            let builder = Session::builder(env).map_err(err)?;
            let builder = builder.with_intra_threads(threads.max(1)).map_err(|e| err(e.to_string()))?;
            let builder = builder.with_optimization_level(ort::session::builder::GraphOptimizationLevel::Level3).map_err(|e| err(e.to_string()))?;
            // Memory is reused while a graph runs (asking Windows for it at every step costs about a third of the
            // speed) and the decoder gives it back after (`Decoder::run`). Plans for it are off: lines differ in length.
            let builder = builder.with_memory_pattern(false).map_err(|e| err(e.to_string()))?;
            let builder = builder.with_execution_providers([ort::ep::CPU::default().with_arena_allocator(true).build()]).map_err(|e| err(e.to_string()))?;
            // Each graph has its own threads, which otherwise keep turning after its run and slow the next graph's.
            let mut builder = builder.with_config_entry("session.force_spinning_stop", "1").map_err(|e| err(e.to_string()))?;
            builder.commit_from_file(path).map_err(err)
        };
        let words = std::fs::read_to_string(&files.tokenizer).map_err(|_| "The voice's word list could not be read.".to_owned())?;
        // The graphs open side by side: the person is waiting on the first word.
        let (lm, before, step, after) = std::thread::scope(|s| {
            let (lm, before, step) = (s.spawn(|| open(&files.language)), s.spawn(|| open(&files.before)), s.spawn(|| open(&files.step)));
            let after = open(&files.after);
            let done = |t: std::thread::ScopedJoinHandle<'_, Result<Session, String>>| t.join().unwrap_or_else(|_| Err(err("loading stopped")));
            (done(lm), done(before), done(step), after)
        });
        Ok(Self {
            files: files.clone(),
            embeddings: Embeddings::open(&files.embeddings)?,
            lm: lm?,
            decoder: Decoder { before: before?, step: step?, after: after?, seen: None },
            encoder: None,
            bpe: Bpe::parse(&words)?,
            voices: HashMap::new(),
            heard: None,
        })
    }

    #[must_use]
    pub fn files(&self) -> &NanoFiles {
        &self.files
    }

    /// The voice in `path`: a `.nanovoice`, or a recording, described once (with the speech encoder) and saved beside
    /// it as `<path>.nanovoice`.
    pub fn voice(&mut self, path: &str) -> Result<Conditioning, String> {
        if let Some(c) = self.voices.get(path) {
            return Ok(c.clone());
        }
        let saved = if path.ends_with(".nanovoice") { path.to_owned() } else { format!("{path}.nanovoice") };
        let made = match std::fs::read(&saved) {
            Ok(bytes) => Conditioning::from_bytes(&bytes)?,
            Err(_) if saved != path => {
                let c = self.describe(path)?;
                let _ = std::fs::write(&saved, c.to_bytes());
                c
            }
            Err(_) => return Err("The voice's saved description is missing.".to_owned()),
        };
        self.voices.insert(path.to_owned(), made.clone());
        Ok(made)
    }

    fn describe(&mut self, recording: &str) -> Result<Conditioning, String> {
        let Some(encoder_path) = self.files.encoder.clone() else {
            return Err("Speaking in a new voice needs the voice encoder, which isn't set up.".to_owned());
        };
        if self.encoder.is_none() {
            self.encoder = Some(Session::builder(environment()?).map_err(err)?.commit_from_file(&encoder_path).map_err(err)?);
        }
        let wave = sherpa_onnx::Wave::read(recording).ok_or("The voice's recording could not be read.")?;
        let samples = if wave.sample_rate() == SAMPLE_RATE {
            wave.samples().to_vec()
        } else {
            sherpa_onnx::LinearResampler::create(wave.sample_rate(), SAMPLE_RATE).map(|r| r.resample(wave.samples(), true)).ok_or("The voice's recording could not be read.")?
        };
        let keep = PROMPT_SECONDS * usize::try_from(SAMPLE_RATE).unwrap_or(24_000);
        let samples = samples[samples.len().saturating_sub(keep)..].to_vec();
        let encoder = self.encoder.as_mut().ok_or("The voice encoder could not be loaded.")?;
        let audio = Tensor::from_array(([1usize, samples.len()], samples)).map_err(err)?;
        let out = encoder.run(ort::inputs!["audio_values" => audio]).map_err(err)?;
        let floats = |name: &str| -> Result<(Vec<i64>, Vec<f32>), String> {
            let (shape, data) = out.get(name).ok_or_else(|| err(name))?.try_extract_tensor::<f32>().map_err(err)?;
            Ok((shape.to_vec(), data.to_vec()))
        };
        let (fs, features) = floats("audio_features")?;
        let (_, speaker) = floats("speaker_embeddings")?;
        let (ss, speaker_features) = floats("speaker_features")?;
        let (_, tokens) = out.get("audio_tokens").ok_or_else(|| err("audio_tokens"))?.try_extract_tensor::<i64>().map_err(err)?;
        let frames = |s: &[i64]| s.get(1).and_then(|n| usize::try_from(*n).ok()).unwrap_or(0);
        Ok(Conditioning { features: (frames(&fs), features), tokens: tokens.to_vec(), speaker, speaker_features: (frames(&ss), speaker_features) })
    }

    /// Reads a line with its tags (`tags.rs`) in `voice`, at `rate` (Mobius's speed, 0.5-2) on top of any
    /// `[slow]`/`[fast]`: the samples, at 24 kHz. Each stretch whose delivery differs is read on its own.
    pub fn read(&mut self, text: &str, voice: &str, seed: u64, rate: f32, tune: &crate::voicebox::Tune) -> Result<Vec<f32>, String> {
        let mut who = self.voice(voice)?;
        if let Some(mood) = &tune.mood {
            who = Conditioning { speaker: who.speaker.clone(), ..self.voice(mood)? };
        }
        if let Some(blend) = &tune.blend {
            who = who.blended(&self.voice(&blend.with)?, blend.amount);
        }
        let heat = tune.temperature();
        let mut out = Vec::new();
        for (n, piece) in crate::tags::plan(text).into_iter().enumerate() {
            match piece {
                crate::tags::Piece::Rest(seconds) => {
                    #[allow(clippy::cast_sign_loss, clippy::cast_possible_truncation, clippy::cast_precision_loss)]
                    out.extend(std::iter::repeat_n(0.0, (seconds / rate.max(0.5) * SAMPLE_RATE as f32) as usize));
                }
                crate::tags::Piece::Say(words, manner) => {
                    let said = self.speak_as(&words, &who, seed.wrapping_add(n as u64), heat)?;
                    let said = crate::tags::stretch(&said, manner.rate * rate, SAMPLE_RATE);
                    out.extend(crate::tags::loudness(&said, manner.gain));
                }
            }
        }
        if !out.iter().any(|s| *s != 0.0) {
            return Err("There is nothing to read.".to_owned());
        }
        Ok(tune.shape(&out, SAMPLE_RATE))
    }

    /// Reads `text` in `voice` (a path, see `voice`), drawing with `seed`: the samples, at 24 kHz.
    pub fn speak(&mut self, text: &str, voice: &str, seed: u64) -> Result<Vec<f32>, String> {
        let voice = self.voice(voice)?;
        self.speak_as(text, &voice, seed, TEMPERATURE)
    }

    /// Reads `text` in a voice already described, drawing at `temperature`.
    pub fn speak_as(&mut self, text: &str, voice: &Conditioning, seed: u64, temperature: f64) -> Result<Vec<f32>, String> {
        let ids = self.bpe.encode(text);
        let mut rng = Rng(seed.max(1));
        let mut generated: Vec<i64> = vec![START_SPEECH];
        if self.heard.as_ref().is_none_or(|(features, _)| *features != voice.features.1) {
            self.heard = None;
            let empty = (0..LAYERS * 2).map(|_| Tensor::from_array(([1usize, HEADS, 0, HEAD_SIZE], Vec::<f16>::new())).map(DynValue::from).map_err(err)).collect::<Result<Vec<_>, _>>()?;
            let (_, cache) = think(&mut self.lm, voice.features.1.clone(), voice.features.0, &empty)?;
            self.heard = Some((voice.features.1.clone(), cache));
        }
        // The first step reads the text after the voice; every later one reads the token just drawn.
        let mut embeds = self.embeddings.text(&ids)?;
        let first = voice.features.0 + ids.len();
        let mut cache: Option<Vec<DynValue>> = None;
        for length in (first..).take(MAX_SPEECH_TOKENS) {
            let before = cache.as_ref().or(self.heard.as_ref().map(|(_, c)| c)).ok_or_else(|| err("cache"))?;
            let (logits, after) = think(&mut self.lm, std::mem::take(&mut embeds), length, before)?;
            let next = sample(&logits, &generated, &mut rng, temperature);
            generated.push(next);
            if next == STOP_SPEECH {
                break;
            }
            cache = Some(after);
            embeds = self.embeddings.speech(next)?;
        }
        let spoken: Vec<i64> = generated.iter().skip(1).copied().filter(|t| *t != STOP_SPEECH).collect();
        if spoken.is_empty() {
            return Err("The voice could not read that.".to_owned());
        }
        let mut tokens = voice.tokens.clone();
        tokens.extend(&spoken);
        tokens.extend([SILENCE; 3]);
        self.decoder.run(tokens, voice)
    }
}

/// One run of the language model over `embeds`, the last of `length` positions, after `cache`: the scores for the next
/// token, and the cache with these positions in it.
fn think(lm: &mut Session, embeds: Vec<f32>, length: usize, cache: &[DynValue]) -> Result<(Vec<f32>, Vec<DynValue>), String> {
    let fed = embeds.len() / WIDTH;
    let positions: Vec<i64> = (length - fed..length).map(|p| i64::try_from(p).unwrap_or(0)).collect();
    let mut inputs: Vec<(Cow<'_, str>, SessionInputValue<'_>)> = vec![
        ("inputs_embeds".into(), Tensor::from_array(([1usize, fed, WIDTH], embeds)).map_err(err)?.into()),
        ("attention_mask".into(), Tensor::from_array(([1usize, length], vec![1i64; length])).map_err(err)?.into()),
        ("position_ids".into(), Tensor::from_array(([1usize, fed], positions)).map_err(err)?.into()),
    ];
    let part = |n: usize| format!("{}.{}", n / 2, if n.is_multiple_of(2) { "key" } else { "value" });
    for (n, value) in cache.iter().enumerate() {
        inputs.push((format!("past_key_values.{}", part(n)).into(), value.into()));
    }
    let mut out = lm.run(inputs).map_err(err)?;
    let (shape, logits) = out.get("logits").ok_or_else(|| err("logits"))?.try_extract_tensor::<f32>().map_err(err)?;
    let vocab = shape.last().and_then(|v| usize::try_from(*v).ok()).unwrap_or(0);
    let last = logits[logits.len().saturating_sub(vocab)..].to_vec();
    let cache = (0..LAYERS * 2)
        .map(|n| {
            let name = format!("present.{}", part(n));
            out.remove(&name).ok_or_else(|| err(&name))
        })
        .collect::<Result<_, _>>()?;
    Ok((last, cache))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_starts_after_the_voices_own_frames() -> Result<(), String> {
        let whole: DynValue = Tensor::from_array(([1usize, 2, 3], vec![1f32, 2.0, 3.0, 4.0, 5.0, 6.0])).map_err(err)?.into();
        let cut = |from: usize| frames_after(&whole, from).and_then(|v| Ok(v.try_extract_tensor::<f32>().map_err(err)?.1.to_vec()));
        assert_eq!(cut(0)?, [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
        assert_eq!(cut(1)?, [2.0, 3.0, 5.0, 6.0]);
        assert!(cut(3).is_err(), "a line has frames of its own");
        Ok(())
    }

    #[test]
    fn gpt2_splits_words_numbers_and_spaces_as_it_does() {
        assert_eq!(pieces("Hello  world\n  it's 3:30 — ok?"), ["Hello", " ", " world", "\n ", " it", "'s", " 3", ":", "30", " —", " ok", "?"]);
        assert_eq!(pieces("a  "), ["a", "  "]);
        assert_eq!(pieces(" "), [" "]);
    }

    #[test]
    fn a_voice_description_comes_back_as_it_was_saved_and_damage_is_caught() {
        let c = Conditioning { features: (2, vec![0.5; 2 * 768]), tokens: vec![1, 2, 3], speaker: vec![0.25; 192], speaker_features: (4, vec![-1.0; 4 * 80]) };
        let bytes = c.to_bytes();
        assert_eq!(Conditioning::from_bytes(&bytes), Ok(c));
        assert!(Conditioning::from_bytes(&bytes[..bytes.len() - 1]).is_err());
        assert!(Conditioning::from_bytes(b"NANOVOIC").is_err());
    }

    #[test]
    fn the_embeddings_are_read_a_row_at_a_time_and_the_end_of_the_text_starts_the_speech() -> Result<(), String> {
        use std::io::{Seek, SeekFrom, Write};
        let path = std::env::temp_dir().join(format!("mobius-embeddings-{}.f16", std::process::id()));
        let mut file = std::fs::File::create(&path).map_err(err)?;
        // Three rows that say who they are, the rest left empty.
        for (row, value) in [(3i64, 1.5f32), (TEXT_ROWS + START_SPEECH, 2.5), (TEXT_ROWS + 9, 3.5)] {
            let _ = file.seek(SeekFrom::Start(u64::try_from(row).unwrap_or(0) * WIDTH as u64 * 2));
            let _ = file.write_all(&f16::from_f32(value).to_le_bytes().repeat(WIDTH));
        }
        let whole = u64::try_from(TEXT_ROWS + SPEECH_ROWS).unwrap_or(0) * WIDTH as u64 * 2;
        let _ = file.set_len(whole);
        let at = path.to_string_lossy();
        let firsts = |rows: Result<Vec<f32>, String>| rows.map(|r| r.iter().step_by(WIDTH).copied().collect::<Vec<_>>());
        let mut table = Embeddings::open(&at)?;
        assert_eq!(firsts(table.text(&[3, 4, END_OF_TEXT, END_OF_TEXT])), Ok(vec![1.5, 0.0, 2.5, 2.5]));
        assert_eq!(firsts(table.speech(9)), Ok(vec![3.5]));
        assert!(table.text(&[TEXT_ROWS]).is_err(), "a word outside the table is not read as speech");
        let _ = file.set_len(whole - 2);
        assert!(Embeddings::open(&at).is_err(), "a table cut short is caught");
        let _ = std::fs::remove_file(&path);
        Ok(())
    }

    #[test]
    fn the_same_seed_draws_the_same_token_and_the_likeliest_wins_when_it_is_sure() {
        let mut logits = vec![0.0f32; 6563];
        logits[42] = 50.0;
        assert_eq!(sample(&logits, &[START_SPEECH], &mut Rng(7), TEMPERATURE), 42);
        let flat = vec![0.0f32; 6563];
        assert_eq!(sample(&flat, &[], &mut Rng(9), TEMPERATURE), sample(&flat, &[], &mut Rng(9), TEMPERATURE));
    }
}
