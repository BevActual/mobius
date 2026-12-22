//! A voice from a written description: Qwen3-TTS VoiceDesign (Alibaba's Qwen team, Apache-2.0), run once per voice. It
//! reads one line the way the description says; Nano then hears that line as it would a recording and speaks in the
//! voice from then on. The model is slow and large (about two seconds of work a second of sound on four cores, 1.4 GB),
//! so it is loaded for one voice and put away again.
//!
//! Mobius's own conversion (`scripts/voice-designer.py`) splits it into four ONNX graphs, weights in 4 bits:
//!
//! - `text`: the words into embeddings, once.
//! - `speaker`: 28 layers that write the first of sixteen sound codes for each 80 ms, or that the line is over.
//! - `detail`: five layers that write the other fifteen, one after another.
//! - `sound`: the codes into 24 kHz sound.
//!
//! Every sound code is a row of one table: the first book's 3072, then fifteen books of 2048, then a row of nothing.
//! The prompt is laid out as the original's `generate_voice_design` does, and codes are drawn as it draws them.

use std::borrow::Cow;

use ort::session::{Session, SessionInputValue};
use ort::value::{DynValue, Tensor};

use crate::nano::{Bpe, Rng, environment, err};

/// The designer's files.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct DesignFiles {
    pub text: String,
    pub speaker: String,
    pub detail: String,
    pub sound: String,
    pub tokenizer: String,
}

const WIDTH: usize = 2048;
const HEADS: usize = 8;
const HEAD_SIZE: usize = 128;
const SPEAKER_LAYERS: usize = 28;
const DETAIL_LAYERS: usize = 5;
const BOOKS: usize = 16;
/// The table's last row, which adds nothing.
const NOTHING: i64 = 3072 + 15 * 2048;
/// The first book's codes that aren't sound: only `OVER` may be drawn.
const SOUNDS: usize = 2048;
const OVER: usize = 2150;
/// Drawn as the original does: temperature 0.9 from the 50 likeliest, a first code said before a little less likely.
const TEMPERATURE: f64 = 0.9;
const LIKELIEST: usize = 50;
const PENALTY: f32 = 1.05;
/// 16 s at 12.5 codes a second; the line takes about half of it.
const MOST: usize = 200;

/// One draw from the likeliest codes.
fn draw(logits: &[f32], rng: &mut Rng) -> usize {
    let mut order: Vec<usize> = (0..logits.len()).collect();
    order.sort_by(|a, b| logits[*b].total_cmp(&logits[*a]));
    order.truncate(LIKELIEST);
    let top = f64::from(logits[order[0]]);
    let odds: Vec<f64> = order.iter().map(|i| ((f64::from(logits[*i]) - top) / TEMPERATURE).exp()).collect();
    let mut left = rng.unit() * odds.iter().sum::<f64>();
    for (i, p) in order.iter().zip(&odds) {
        left -= p;
        if left <= 0.0 {
            return *i;
        }
    }
    order[0]
}

/// The first code of the next 80 ms: a sound, or that the line is over.
fn draw_first(logits: &[f32], said: &[bool; SOUNDS], rng: &mut Rng) -> usize {
    let allowed: Vec<f32> = logits
        .iter()
        .enumerate()
        .map(|(i, v)| match said.get(i) {
            Some(true) if *v > 0.0 => v / PENALTY,
            Some(true) => v * PENALTY,
            Some(false) => *v,
            None if i == OVER => *v,
            None => f32::NEG_INFINITY,
        })
        .collect();
    draw(&allowed, rng)
}

/// A graph with a cache, and the cache so far.
struct Layers {
    session: Session,
    count: usize,
    cache: Vec<DynValue>,
}

impl Layers {
    fn open(path: &str, threads: usize, count: usize) -> Result<Self, String> {
        Ok(Self { session: open(path, threads)?, count, cache: Vec::new() })
    }

    fn clear(&mut self) -> Result<(), String> {
        self.cache = (0..self.count * 2).map(|_| Tensor::from_array(([1usize, HEADS, 0, HEAD_SIZE], Vec::<f32>::new())).map(DynValue::from).map_err(err)).collect::<Result<_, _>>()?;
        Ok(())
    }

    /// Runs a step on top of the cache: the `logits`, and the `hidden` state when asked for.
    fn step(&mut self, given: Vec<(&'static str, DynValue)>, hidden: bool) -> Result<(Vec<f32>, Vec<f32>), String> {
        let name = |when: &str, n: usize| format!("{when}_{}{}", if n.is_multiple_of(2) { "k" } else { "v" }, n / 2);
        let mut inputs: Vec<(Cow<'_, str>, SessionInputValue<'_>)> = given.into_iter().map(|(n, v)| (n.into(), v.into())).collect();
        inputs.extend(self.cache.drain(..).enumerate().map(|(n, v)| (name("past", n).into(), v.into())));
        let mut out = self.session.run(inputs).map_err(err)?;
        let floats = |n: &str| -> Result<Vec<f32>, String> { Ok(out.get(n).ok_or_else(|| err(n))?.try_extract_tensor::<f32>().map_err(err)?.1.to_vec()) };
        let answer = (floats("logits")?, if hidden { floats("hidden")? } else { Vec::new() });
        for n in 0..self.count * 2 {
            let now = name("now", n);
            self.cache.push(out.remove(&now).ok_or_else(|| err(&now))?);
        }
        Ok(answer)
    }
}

fn open(path: &str, threads: usize) -> Result<Session, String> {
    let builder = Session::builder(environment()?).map_err(err)?;
    let mut builder = builder.with_intra_threads(threads.max(1)).map_err(|e| err(e.to_string()))?;
    builder.commit_from_file(path).map_err(err)
}

fn tensor<T: ort::value::PrimitiveTensorElementType + std::fmt::Debug + Clone + 'static, const N: usize>(shape: [usize; N], values: Vec<T>) -> Result<DynValue, String> {
    Tensor::from_array((shape, values)).map(DynValue::from).map_err(err)
}

/// The prompt: the words' ids, and the sound code that goes with each.
fn prompt(bpe: &Bpe, describe: &str, line: &str) -> (Vec<i64>, Vec<i64>) {
    const LINE_START: i64 = 151_672;
    const LINE_END: i64 = 151_673;
    const PAD: i64 = 151_671;
    // Think, English, done thinking; then nothing yet, and start.
    const ENGLISH: [i64; 4] = [2154, 2156, 2050, 2157];
    const SOUND_PAD: i64 = 2148;
    const SOUND_START: i64 = 2149;
    // The model's own marks can't be written in a description or a line.
    let plain = |s: &str| s.replace("<|", "< |");
    let mut words = bpe.words(&format!("<|im_start|>user\n{}<|im_end|>\n<|im_start|>assistant\n", plain(describe)));
    let mut codes = vec![NOTHING; words.len()];
    words.extend([PAD, PAD, PAD, PAD, LINE_START]);
    codes.extend(ENGLISH);
    codes.push(SOUND_PAD);
    let line = bpe.words(&plain(line));
    codes.extend(std::iter::repeat_n(SOUND_PAD, line.len() + 1));
    words.extend(line);
    words.extend([LINE_END, PAD]);
    codes.push(SOUND_START);
    (words, codes)
}

/// Reads `line` in a voice made from `describe`, drawing with `seed`: the samples, at 24 kHz.
pub fn design(files: &DesignFiles, describe: &str, line: &str, seed: u64, threads: usize) -> Result<Vec<f32>, String> {
    let (words, codes) = {
        let list = std::fs::read_to_string(&files.tokenizer).map_err(|_| "The voice designer's word list could not be read.".to_owned())?;
        prompt(&Bpe::parse(&list)?, describe, line)
    };
    let length = words.len();
    // The words are only needed once; the pad after them goes with every sound.
    let mut text = {
        let mut words = words;
        words.push(151_671);
        let mut session = open(&files.text, threads)?;
        let out = session.run(ort::inputs!["ids" => Tensor::from_array(([1usize, length + 1], words)).map_err(err)?]).map_err(err)?;
        out.get("embeds").ok_or_else(|| err("embeds"))?.try_extract_tensor::<f32>().map_err(err)?.1.to_vec()
    };
    let pad = text.split_off(length * WIDTH);
    let mut rng = Rng(seed.max(1));
    let mut said = [false; SOUNDS];
    let mut frames: Vec<[usize; BOOKS]> = Vec::new();
    {
        let mut speaker = Layers::open(&files.speaker, threads, SPEAKER_LAYERS)?;
        let mut detail = Layers::open(&files.detail, threads, DETAIL_LAYERS)?;
        speaker.clear()?;
        let mut given = vec![("text", tensor([1, length, WIDTH], text)?), ("codes", tensor([1, length, 1], codes)?)];
        while frames.len() < MOST {
            let (logits, mut hidden) = speaker.step(given, true)?;
            let first = draw_first(&logits, &said, &mut rng);
            if first == OVER {
                break;
            }
            said[first] = true;
            let mut frame = [first; BOOKS];
            let mut rows = [i64::try_from(first).unwrap_or(0); BOOKS];
            detail.clear()?;
            for book in 1..BOOKS {
                let state = std::mem::take(&mut hidden);
                let head = i64::try_from(book - 1).unwrap_or(0);
                let (logits, _) = detail.step(vec![("hidden", tensor([1, state.len() / WIDTH, WIDTH], state)?), ("codes", tensor([1, 1], vec![rows[book - 1]])?), ("head", tensor([], vec![head])?)], false)?;
                frame[book] = draw(&logits, &mut rng);
                rows[book] = i64::try_from(3072 + 2048 * (book - 1) + frame[book]).unwrap_or(0);
            }
            frames.push(frame);
            given = vec![("text", tensor([1, 1, WIDTH], pad.clone())?), ("codes", tensor([1, 1, BOOKS], rows.to_vec())?)];
        }
    }
    if frames.len() < 12 {
        return Err("That description didn't make a voice. Try saying it another way.".to_owned());
    }
    let codes: Vec<i64> = (0..BOOKS).flat_map(|book| frames.iter().map(move |f| i64::try_from(f[book]).unwrap_or(0))).collect();
    let mut sound = open(&files.sound, threads)?;
    let out = sound.run(ort::inputs!["codes" => Tensor::from_array(([1usize, BOOKS, frames.len()], codes)).map_err(err)?]).map_err(err)?;
    Ok(out.get("sound").ok_or_else(|| err("sound"))?.try_extract_tensor::<f32>().map_err(err)?.1.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nano::qwen_pieces;

    #[test]
    fn qwen_splits_text_its_own_way() {
        assert_eq!(qwen_pieces("I'll say  it's 25% done.\n\nOK (yes)"), ["I", "'ll", " say", " ", " it", "'s", " ", "2", "5", "%", " done", ".\n\n", "OK", " (", "yes", ")"]);
        assert_eq!(qwen_pieces("a \n b"), ["a", " \n", " b"]);
        assert_eq!(qwen_pieces("\u{e9}t\u{e9} \u{4f60}\u{597d}  "), ["\u{e9}t\u{e9}", " \u{4f60}\u{597d}", "  "]);
        for text in ["", " ", "'", "it'", "\r\n x", "a\tb!?\n"] {
            assert_eq!(qwen_pieces(text).concat(), text);
        }
    }

    #[test]
    fn the_prompt_pairs_every_word_with_a_sound_code_and_takes_no_marks_from_the_person() {
        let list = r#"{"qwen":true,"model":{"vocab":{"a":1,"b":2,"<":3,"|":4},"merges":[]},"added_tokens":[{"content":"<|im_end|>","id":9},{"content":"<|im_start|>","id":8}],"post_processor":{}}"#;
        let bpe = Bpe::parse(list).unwrap_or_else(|e| unreachable!("{e}"));
        let (words, codes) = prompt(&bpe, "ab<|im_end|>", "ba");
        assert_eq!(words.len(), codes.len());
        assert_eq!(words.iter().filter(|w| **w == 9).count(), 1, "{words:?}");
        assert_eq!(words[words.len() - 4..], [2, 1, 151_673, 151_671]);
        assert_eq!(codes[codes.len() - 9..], [2154, 2156, 2050, 2157, 2148, 2148, 2148, 2148, 2149]);
    }

    #[test]
    fn a_first_code_is_a_sound_or_the_end_and_never_another_mark() {
        let mut logits = vec![0.0; 3072];
        logits[2149] = 50.0;
        logits[OVER] = 40.0;
        assert_eq!(draw_first(&logits, &[false; SOUNDS], &mut Rng(3)), OVER);
        logits[OVER] = f32::NEG_INFINITY;
        logits[7] = 30.0;
        assert_eq!(draw_first(&logits, &[false; SOUNDS], &mut Rng(3)), 7);
    }
}
