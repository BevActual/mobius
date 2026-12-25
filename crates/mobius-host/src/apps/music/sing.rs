//! Singing from notes (docs/design/voice-designer.md, "Voice instrument in Music"): a MIDI clip's notes and a line of
//! lyrics written as SoulX-Singer's target metadata, as its upstream examples have it (Soul-AILab/SoulX-Singer,
//! `example/audio/en_target.json`, Apache-2.0), for audio.cpp's `--task gen --family soulx_singer`.
//!
//! The metadata is a list of phrases. Each has its `time` in milliseconds and, one entry a note, space-separated: the
//! `duration` in seconds, the `text` (a word, or `<SP>` for a rest), the `phoneme` (`en_` and the word's ARPAbet
//! phones joined by `-`, as CMUdict spells them), the `note_pitch` (MIDI, 0 for a rest) and the `note_type` (1 a rest,
//! 2 a new word, 3 the word before held on into this note). Words come from CMUdict (Carnegie Mellon University,
//! BSD-2-Clause), with a plain letter-by-letter guess for a word it doesn't have.

use crate::sound::sound_local::DeviceSound;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// A note to sing: from `start` seconds, for `length` seconds, at MIDI `pitch`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Note {
    pub start: f64,
    pub length: f64,
    pub pitch: u8,
}

/// A rest this long or longer between notes ends a phrase.
const PHRASE_GAP: f64 = 1.0;
/// A gap shorter than this is sung through: the note before is held into it.
const BREATH: f64 = 0.05;
/// The quiet given before and after each phrase, as the upstream examples have.
const EDGE: f64 = 0.2;

/// CMUdict's words: each one's first pronunciation, its phones with their stress (`HH UW1`).
#[derive(Default)]
pub struct Dictionary(HashMap<String, Vec<String>>);

impl Dictionary {
    /// From CMUdict's `cmudict.dict` text: `word PH ON ES`, a variant as `word(2)`, a `#` comment after.
    #[must_use]
    pub fn parse(text: &str) -> Dictionary {
        let mut words = HashMap::new();
        for line in text.lines() {
            let line = line.split('#').next().unwrap_or("").trim();
            let mut parts = line.split_whitespace();
            let Some(word) = parts.next() else { continue };
            if word.contains('(') {
                continue;
            }
            let phones: Vec<String> = parts.map(str::to_owned).collect();
            if !phones.is_empty() {
                words.entry(word.to_lowercase()).or_insert(phones);
            }
        }
        Dictionary(words)
    }

    /// How a word is said: CMUdict's, or else a letter-by-letter guess that always has a sung vowel.
    #[must_use]
    pub fn phones(&self, word: &str) -> Vec<String> {
        let clean: String = word.to_lowercase().chars().filter(|c| c.is_alphanumeric() || *c == '\'').collect();
        let clean = clean.trim_matches('\'');
        if let Some(p) = self.0.get(clean) {
            return p.clone();
        }
        guess(clean)
    }
}

/// A rough reading of a word CMUdict doesn't have: each letter (or pair) its usual sound, the first vowel stressed.
fn guess(word: &str) -> Vec<String> {
    const PAIRS: [(&str, &str); 8] = [("ch", "CH"), ("sh", "SH"), ("th", "TH"), ("ng", "NG"), ("ph", "F"), ("ee", "IY"), ("oo", "UW"), ("ck", "K")];
    let letter = |c: char| match c {
        'a' => "AE",
        'e' => "EH",
        'i' | 'y' => "IH",
        'o' => "AA",
        'u' => "AH",
        'b' => "B",
        'c' | 'k' | 'q' => "K",
        'd' => "D",
        'f' => "F",
        'g' => "G",
        'h' => "HH",
        'j' => "JH",
        'l' => "L",
        'm' => "M",
        'n' => "N",
        'p' => "P",
        'r' => "R",
        's' => "S",
        't' => "T",
        'v' => "V",
        'w' => "W",
        'x' => "K S",
        'z' => "Z",
        _ => "",
    };
    let chars: Vec<char> = word.chars().filter(char::is_ascii_alphabetic).collect();
    let mut out: Vec<String> = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let pair: String = chars[i..(i + 2).min(chars.len())].iter().collect();
        if let Some((_, p)) = PAIRS.iter().find(|(k, _)| *k == pair) {
            out.push((*p).to_owned());
            i += 2;
            continue;
        }
        out.extend(letter(chars[i]).split_whitespace().map(str::to_owned));
        i += 1;
    }
    let vowel = |p: &str| matches!(p, "AE" | "EH" | "IH" | "AA" | "AH" | "IY" | "UW");
    let mut stressed = false;
    for p in &mut out {
        if vowel(p) {
            p.push(if stressed { '0' } else { '1' });
            stressed = true;
        }
    }
    if !stressed {
        out.push("AH1".into());
    }
    out
}

/// The words of a lyric line, one a note: `-` or `_` holds the word before on into its note.
#[must_use]
pub fn words(lyrics: &str) -> Vec<String> {
    lyrics.split_whitespace().map(str::to_owned).collect()
}

struct Sung {
    seconds: f64,
    text: String,
    phoneme: String,
    pitch: u8,
    kind: u8,
}

fn rest(seconds: f64) -> Sung {
    Sung { seconds, text: "<SP>".into(), phoneme: "<SP>".into(), pitch: 0, kind: 1 }
}

/// SoulX-Singer's target metadata for `notes` (in time order, overlaps cut short) sung to `lyrics`. A note past the
/// last word holds the last word on; with no words at all it's sung to "la".
#[must_use]
pub fn target_of(notes: &[Note], lyrics: &[String], dictionary: &Dictionary) -> Value {
    let mut notes: Vec<Note> = notes.iter().copied().filter(|n| n.length > 0.0 && n.start >= 0.0).collect();
    notes.sort_by(|a, b| a.start.total_cmp(&b.start));
    let mut phrases: Vec<(f64, Vec<Sung>)> = Vec::new();
    let mut last: Option<(String, String)> = None;
    for (i, n) in notes.iter().enumerate() {
        let end = notes.get(i + 1).map_or(n.start + n.length, |next| (n.start + n.length).min(next.start));
        let gap_after = notes.get(i + 1).map_or(f64::INFINITY, |next| next.start - end);
        let held = if gap_after < BREATH { gap_after.max(0.0) } else { 0.0 };
        let previous_end = i.checked_sub(1).map(|j| (notes[j].start + notes[j].length).min(n.start));
        let new_phrase = previous_end.is_none_or(|p| n.start - p >= PHRASE_GAP);
        if new_phrase {
            // The quiet before a phrase is cut short where the clip starts sooner: the notes keep their time.
            let lead = EDGE.min(n.start);
            phrases.push((n.start - lead, if lead >= 0.02 { vec![rest(lead)] } else { Vec::new() }));
        } else if let Some(p) = previous_end.filter(|p| n.start - p >= BREATH) {
            if let Some((_, items)) = phrases.last_mut() {
                items.push(rest(n.start - p));
            }
        }
        let token = lyrics.get(i).cloned();
        let (text, phoneme, kind) = match token.as_deref() {
            Some("-" | "_") | None if last.is_some() => {
                let (t, p) = last.clone().unwrap_or_default();
                (t, p, 3)
            }
            Some("-" | "_") | None => ("la".to_owned(), "en_L-AA1".to_owned(), 2),
            Some(w) => (w.to_owned(), format!("en_{}", dictionary.phones(w).join("-")), 2),
        };
        last = Some((text.clone(), phoneme.clone()));
        if let Some((_, items)) = phrases.last_mut() {
            items.push(Sung { seconds: end - n.start + held, text, phoneme, pitch: n.pitch, kind });
        }
        if gap_after >= PHRASE_GAP {
            if let Some((_, items)) = phrases.last_mut() {
                items.push(rest(EDGE));
            }
        }
    }
    Value::Array(
        phrases
            .into_iter()
            .map(|(start, items)| {
                let start = start.max(0.0);
                let length: f64 = items.iter().map(|s| s.seconds).sum();
                let (from, to) = ((start * 1000.0).round() as i64, ((start + length) * 1000.0).round() as i64);
                let join = |f: &dyn Fn(&Sung) -> String| items.iter().map(f).collect::<Vec<_>>().join(" ");
                json!({
                    "index": format!("vocal_{from}_{to}"),
                    "language": "English",
                    "time": [from, to],
                    "duration": join(&|s| format!("{:.2}", s.seconds)),
                    "text": join(&|s| s.text.clone()),
                    "phoneme": join(&|s| s.phoneme.clone()),
                    "note_pitch": join(&|s| s.pitch.to_string()),
                    "note_type": join(&|s| s.kind.to_string()),
                })
            })
            .collect(),
    )
}

/// What to sing: `notes` (seconds from the clip's start) to `lyrics`, the new take named after `name`, `seed` picking
/// one of the ways it could be sung, by `singer` (a voice Mobius can speak in) or, with none, the example singer.
#[derive(Debug, PartialEq)]
pub struct Ask {
    pub notes: Vec<Note>,
    pub lyrics: String,
    pub name: String,
    pub seed: u32,
    pub singer: Option<crate::apps::music::singer::Voice>,
    /// How far to move it, when that is settled (another try of a take already moved); none works it out.
    pub octaves: Option<i32>,
    pub again: Option<Again>,
}

/// A few words of a take sung again: between `from` and `to` seconds of `file` (in the song's folder), the rest left as
/// it was. `line` is the pitch drawn for them, if any: seconds and MIDI notes, as the take sounds.
#[derive(Debug, PartialEq)]
pub struct Again {
    pub file: String,
    pub from: f64,
    pub to: f64,
    pub line: Vec<(f64, f64)>,
}

impl Again {
    fn of(v: &Value) -> Result<Option<Again>, String> {
        let Some(file) = v["file"].as_str() else { return Ok(None) };
        // A name inside the song's folder, never a way out of it.
        let inside = !file.is_empty() && file.len() <= 400 && Path::new(file).components().all(|c| matches!(c, std::path::Component::Normal(_)));
        let (from, to) = (v["from"].as_f64().unwrap_or(0.0).max(0.0), v["to"].as_f64().unwrap_or(0.0));
        if !inside || !to.is_finite() || to - from < 0.03 {
            return Err("Choose the words to sing again first.".into());
        }
        let mut line: Vec<(f64, f64)> = v["line"].as_array().into_iter().flatten().filter_map(|p| Some((p["at"].as_f64()?, p["pitch"].as_f64()?))).filter(|(at, pitch)| at.is_finite() && (0.0..=127.0).contains(pitch)).take(20_000).collect();
        line.sort_by(|a, b| a.0.total_cmp(&b.0));
        Ok(Some(Again { file: file.to_owned(), from, to, line }))
    }

    /// The notes and words to sing for these words: theirs, and one word either side, so the voice comes into them and
    /// leaves them as in the whole part.
    fn part(&self, notes: &[Note], lyrics: &[String]) -> (Vec<Note>, Vec<String>) {
        let held = |i: usize| !lyrics.is_empty() && lyrics.get(i).is_none_or(|w| w == "-" || w == "_");
        let theirs = |n: &Note| n.start < self.to - 0.01 && n.start + n.length > self.from + 0.01;
        let Some(first) = notes.iter().position(theirs) else { return (Vec::new(), Vec::new()) };
        let last = notes.iter().rposition(theirs).unwrap_or(first);
        let mut from = first.saturating_sub(1);
        while from > 0 && held(from) {
            from -= 1;
        }
        let to = (last + 1).min(notes.len() - 1);
        let said = if lyrics.is_empty() { Vec::new() } else { (from..=to).map(|i| lyrics.get(i).cloned().unwrap_or_else(|| "-".into())).collect() };
        (notes[from..=to].to_vec(), said)
    }

    /// Writes the pitch line into `metadata`: the one drawn where there is one, else the take's own, silent where the
    /// take has no pitch (its consonants).
    fn draw(&self, metadata: &mut Value, take: &mobius_audio::wav::Sound) {
        let (curve, _) = mobius_audio::pitch::track(take);
        let own = |at: f64, near: usize| {
            let i = (at / mobius_audio::pitch::HOP_SECONDS).round() as usize;
            (0..=near).find_map(|d| [i.checked_sub(d), Some(i + d)].into_iter().flatten().find_map(|j| curve.get(j).copied().flatten()))
        };
        let drawn = |at: f64| {
            let next = self.line.iter().position(|p| p.0 >= at)?;
            let (b, a) = (self.line[next], self.line[next.checked_sub(1)?]);
            // A gap in the drawing is not a line across it.
            (b.0 - a.0 < 0.25).then(|| a.1 + (b.1 - a.1) * (at - a.0) / (b.0 - a.0).max(1e-6))
        };
        for phrase in metadata.as_array_mut().into_iter().flatten() {
            let start = phrase["time"][0].as_f64().unwrap_or(0.0) / 1000.0;
            let seconds: f64 = phrase["duration"].as_str().unwrap_or("").split_whitespace().filter_map(|d| d.parse::<f64>().ok()).sum();
            let line: Vec<String> = (0..(seconds / FRAME).round() as usize)
                .map(|i| {
                    let at = start + i as f64 * FRAME;
                    let pitch = own(at, 4).and_then(|_| (self.from..self.to).contains(&at).then(|| drawn(at)).flatten()).or_else(|| own(at, 0).map(f64::from));
                    pitch.map_or_else(|| "0.0".to_owned(), |p| format!("{:.1}", hertz(p)))
                })
                .collect();
            phrase["f0"] = json!(line.join(" "));
        }
    }

    /// The take with these words from `sung` in their place, faded into it over [`SEAM`] at each end.
    fn put(&self, take: &[f32], sung: &[f32]) -> Vec<f32> {
        let edge = |at: f64, from: f64| (((at - from) / SEAM) + 0.5).clamp(0.0, 1.0) as f32;
        (0..take.len().max(((self.to + SEAM) * RATE) as usize).min(take.len().max(sung.len())))
            .map(|i| {
                let at = i as f64 / RATE;
                let new = edge(at, self.from) * (1.0 - edge(at, self.to));
                take.get(i).copied().unwrap_or(0.0) * (1.0 - new) + sung.get(i).copied().unwrap_or(0.0) * new
            })
            .collect()
    }
}

/// Seconds between SoulX-Singer's readings of a pitch line.
pub(crate) const FRAME: f64 = 0.02;
/// How long a take fades into words sung again, in seconds.
const SEAM: f64 = 0.016;
pub(crate) fn hertz(note: f64) -> f64 {
    440.0 * 2f64.powf((note - 69.0) / 12.0)
}

/// The longest part sung at once.
const MAX_SECONDS: f64 = 10.0 * 60.0;
/// What the new take is kept at.
const RATE: f64 = 44_100.0;

/// A sound's two sides at [`RATE`].
fn at_rate(sound: &mobius_audio::wav::Sound) -> (Vec<f32>, Vec<f32>) {
    let (mut left, mut right) = (Vec::new(), Vec::new());
    let mut resample = mobius_audio::record::Resample::new(sound.rate, RATE);
    for (l, r) in sound.left.iter().zip(&sound.right) {
        resample.push((*l, *r), |(l, r)| {
            left.push(l);
            right.push(r);
        });
    }
    (left, right)
}

impl Ask {
    /// From `{ notes: [{ start, length, pitch }], lyrics?, name?, seed?, singer?: { voice, tune? }, octaves?,
    /// again?: { file, from, to, line?: [{ at, pitch }] } }`.
    ///
    /// # Errors
    /// When there are no notes to sing, or they run past ten minutes, or no words are chosen to sing again.
    pub fn of(v: &Value) -> Result<Ask, String> {
        let notes: Vec<Note> = v["notes"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|n| {
                        let (start, length) = (n["start"].as_f64()?, n["length"].as_f64()?);
                        let pitch = u8::try_from(n["pitch"].as_u64()?).ok().filter(|p| *p <= 127)?;
                        (start.is_finite() && length.is_finite() && start >= 0.0 && length > 0.0).then_some(Note { start, length, pitch })
                    })
                    .collect()
            })
            .unwrap_or_default();
        if notes.is_empty() {
            return Err("The clip has no notes to sing.".into());
        }
        if notes.iter().any(|n| n.start + n.length > MAX_SECONDS) {
            return Err("A part can be sung for up to 10 minutes at a time. Shorten the clip first.".into());
        }
        let name: String = v["name"].as_str().unwrap_or("").chars().filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()).collect();
        let name = name.trim().trim_matches('.').chars().take(60).collect::<String>();
        Ok(Ask {
            notes,
            lyrics: v["lyrics"].as_str().unwrap_or("").chars().take(4000).collect(),
            name: if name.is_empty() { "Vocal".into() } else { name },
            seed: v["seed"].as_u64().map_or(42, |s| (s % u64::from(u32::MAX)) as u32),
            singer: crate::apps::music::singer::Voice::of(&v["singer"]),
            octaves: v["octaves"].as_i64().map(|o| o.clamp(-4, 4) as i32),
            again: Again::of(&v["again"])?,
        })
    }
}

/// The first `Samples/Processed/Sing/<name>.wav` (then `<name> 2.wav` and on) not yet used.
fn fresh(folder: &Path, name: &str) -> (PathBuf, String) {
    let base = folder.join("Samples").join("Processed").join("Sing");
    (1..)
        .map(|n| if n == 1 { name.to_owned() } else { format!("{name} {n}") })
        .map(|n| (base.join(format!("{n}.wav")), format!("Samples/Processed/Sing/{n}.wav")))
        .find(|(p, _)| !p.exists())
        .unwrap_or_else(|| (base.join(format!("{name}.wav")), format!("Samples/Processed/Sing/{name}.wav")))
}

/// Sings the part `ask` names: `{ ok, file, octaves }`, the new take in the song's folder, starting where the clip
/// starts, and how many octaves it was moved to where its singer sings easily. `speak` has the singer's voice say a
/// line, as a WAV; the example singer, set up beside the model, needs none.
#[must_use]
pub fn sing(device: &DeviceSound, folder: &Path, ask: &Ask, speak: impl FnOnce(&crate::apps::music::singer::Voice, &str) -> Result<Vec<u8>, String>) -> Value {
    let files = |name: &str| device.extra_path(name);
    let dictionary = || std::fs::read_to_string(files("cmudict.dict")).map(|t| Dictionary::parse(&t)).unwrap_or_default();
    let melody = ask.again.as_ref().is_some_and(|a| !a.line.is_empty());
    let done = match &ask.singer {
        None => singer_wav(&files("singer.mp3"), &files(SINGER_WAV)).and_then(|()| {
            let octaves = ask.octaves.unwrap_or(0);
            sing_with(folder, ask, octaves, &dictionary(), |[target, out]| device.sing_part([target, &files(SINGER_WAV), &files("singer.json"), out], ask.seed, melody)).map(|file| (file, octaves))
        }),
        // Said first: without the singing model there is nothing to make a singer for.
        Some(_) if !device.can_sing() => Err("Singing needs the singer set up first.".into()),
        Some(voice) => {
            let dictionary = dictionary();
            crate::apps::music::singer::singer(&files("singers"), voice, &dictionary, |line| speak(voice, line)).and_then(|singer| {
                let octaves = ask.octaves.unwrap_or_else(|| crate::apps::music::singer::octaves(&ask.notes, singer.speaks_at));
                sing_with(folder, ask, octaves, &dictionary, |[target, out]| device.sing_part([target, &singer.sound, &singer.notes, out], ask.seed, melody)).map(|file| (file, octaves))
            })
        }
    };
    match done {
        Ok((file, octaves)) => json!({ "ok": true, "file": file, "octaves": octaves }),
        Err(message) => json!({ "ok": false, "message": message }),
    }
}

/// The example singer as a WAV. An earlier version kept a `singer.wav` read a little late and partly wrong, so this one
/// has a name of its own.
const SINGER_WAV: &str = "singer-example.wav";

/// The example singer's MP3 as the WAV the program reads, made once. Nothing to do when the MP3 isn't there (the
/// stand-ins in tests).
fn singer_wav(mp3: &Path, wav: &Path) -> Result<(), String> {
    if wav.is_file() || !mp3.is_file() {
        return Ok(());
    }
    let sound = mobius_audio::mp3::decode(&std::fs::read(mp3).map_err(|e| format!("The singer could not be read: {e}"))?)?;
    let mono: Vec<f32> = sound.left.iter().zip(&sound.right).map(|(l, r)| 0.5 * (l + r)).collect();
    let bytes = mobius_audio::export::encode(&mono, &mono, sound.rate as u32, mobius_audio::export::Format::Wav(16), 1)?;
    let _ = std::fs::remove_file(mp3.with_file_name("singer.wav"));
    std::fs::write(wav, bytes).map_err(|e| format!("The singer could not be made ready: {e}"))
}

fn sing_with(folder: &Path, ask: &Ask, octaves: i32, dictionary: &Dictionary, run: impl FnOnce([&Path; 2]) -> Result<(), String>) -> Result<String, String> {
    let (out, rel) = fresh(folder, &ask.name);
    let dir = out.parent().unwrap_or(folder).to_path_buf();
    std::fs::create_dir_all(&dir).map_err(|e| format!("The singing folder could not be made: {e}"))?;
    let take = match &ask.again {
        Some(again) => Some(mobius_audio::wav::read(&std::fs::read(folder.join(&again.file)).map_err(|e| format!("The take could not be read: {e}"))?)?),
        None => None,
    };
    let (target, made) = (dir.join(".target.json"), dir.join(".made.wav"));
    let notes: Vec<Note> = ask.notes.iter().map(|n| Note { pitch: (i32::from(n.pitch) + 12 * octaves).clamp(0, 127) as u8, ..*n }).collect();
    let lyrics = words(&ask.lyrics);
    let (notes, lyrics) = ask.again.as_ref().map_or((notes.clone(), lyrics.clone()), |a| a.part(&notes, &lyrics));
    if notes.is_empty() {
        return Err("There are no notes there to sing again.".into());
    }
    let mut metadata = target_of(&notes, &lyrics, dictionary);
    if let (Some(again), Some(take)) = (&ask.again, &take)
        && !again.line.is_empty()
    {
        again.draw(&mut metadata, take);
    }
    let done = std::fs::write(&target, metadata.to_string())
        .map_err(|e| format!("The part could not be made ready: {e}"))
        .and_then(|()| run([&target, &made]))
        .and_then(|()| {
            // Kept as the song's own sounds are: 32-bit float stereo at 44.1 kHz.
            let sound = mobius_audio::wav::read(&std::fs::read(&made).map_err(|e| format!("The sung part could not be read: {e}"))?)?;
            let (mut left, mut right) = at_rate(&sound);
            if let (Some(again), Some(take)) = (&ask.again, &take) {
                let (was_left, was_right) = at_rate(take);
                (left, right) = (again.put(&was_left, &left), again.put(&was_right, &right));
            }
            let mut file = std::fs::File::create(&out).map(std::io::BufWriter::new).map_err(|e| format!("The sung part could not be saved: {e}"))?;
            mobius_audio::wav::write(&mut file, &left, &right, RATE as u32).map_err(|e| format!("The sung part could not be saved: {e}"))
        });
    for f in [&target, &made] {
        let _ = std::fs::remove_file(f);
    }
    done.map(|()| rel)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const DICT: &str = ";;; comment\nwho HH UW1\nsays S EH1 Z\nsays(2) S EY1 Z\npretty P R IH1 T IY0 # common\n";

    #[test]
    fn reads_cmudict_and_guesses_the_rest() {
        let d = Dictionary::parse(DICT);
        assert_eq!(d.phones("Who"), ["HH", "UW1"]);
        assert_eq!(d.phones("says,"), ["S", "EH1", "Z"]);
        assert_eq!(d.phones("pretty!"), ["P", "R", "IH1", "T", "IY0"]);
        assert_eq!(d.phones("zoop"), ["Z", "UW1", "P"]);
        assert_eq!(d.phones("shh"), ["SH", "HH", "AH1"]);
    }

    #[test]
    fn notes_and_words_become_soulx_singers_metadata() {
        let d = Dictionary::parse(DICT);
        let n = |start: f64, length: f64, pitch: u8| Note { start, length, pitch };
        // Who says pret- ty, a held note, a short rest, then a new phrase after two seconds.
        let notes = [n(1.0, 0.5, 64), n(1.5, 0.5, 67), n(2.0, 0.5, 69), n(2.5, 0.25, 67), n(3.0, 0.5, 65), n(5.5, 1.0, 64)];
        let got = target_of(&notes, &words("Who says pretty - who"), &d);
        let phrases = got.as_array().unwrap();
        assert_eq!(phrases.len(), 2);
        let first = &phrases[0];
        assert_eq!(first["time"], json!([800, 3700]));
        assert_eq!(first["index"], "vocal_800_3700");
        assert_eq!(first["text"], "<SP> Who says pretty pretty <SP> who <SP>");
        assert_eq!(first["phoneme"], "<SP> en_HH-UW1 en_S-EH1-Z en_P-R-IH1-T-IY0 en_P-R-IH1-T-IY0 <SP> en_HH-UW1 <SP>");
        assert_eq!(first["note_pitch"], "0 64 67 69 67 0 65 0");
        assert_eq!(first["note_type"], "1 2 2 2 3 1 2 1");
        assert_eq!(first["duration"], "0.20 0.50 0.50 0.50 0.25 0.25 0.50 0.20");
        // Past the words, the last is held on.
        assert_eq!(phrases[1]["text"], "<SP> who <SP>");
        assert_eq!(phrases[1]["note_type"], "1 3 1");
        // A clip whose first note is at its very start: no quiet before it, so it is sung on time.
        let early = target_of(&[n(0.1, 0.5, 60), n(3.0, 0.5, 62)], &[], &d);
        assert_eq!((early[0]["time"].clone(), early[0]["text"].clone()), (json!([0, 800]), json!("<SP> la <SP>")));
        assert_eq!(target_of(&[n(0.0, 0.5, 60)], &[], &d)[0]["text"], "la <SP>");
        // No words at all: "la".
        assert_eq!(target_of(&notes[..1], &[], &d)[0]["phoneme"], "<SP> en_L-AA1 <SP>");
    }

    /// The score the Sound workflow sings for real (scripts/sing-check-target.json) is what this module writes.
    #[test]
    fn the_sound_workflows_score_is_this_modules() {
        let d = Dictionary::parse(DICT);
        let n = |start: f64, length: f64, pitch: u8| Note { start, length, pitch };
        let notes = [n(0.5, 0.5, 64), n(1.0, 0.5, 67), n(1.5, 0.75, 69), n(2.25, 0.25, 67), n(2.75, 1.0, 64)];
        let made = target_of(&notes, &words("Who says pretty - who"), &d);
        let kept: Value = serde_json::from_str(include_str!("../../../../../scripts/sing-check-target.json")).unwrap();
        assert_eq!(made, kept, "{}", serde_json::to_string_pretty(&made).unwrap());
    }

    #[test]
    fn a_sung_part_is_kept_in_the_songs_folder_at_44_1_khz() {
        let folder = std::env::temp_dir().join(format!("mobius-sing-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        let ask = Ask::of(&json!({ "notes": [{ "start": 0.5, "length": 1.0, "pitch": 60 }, { "pitch": 300 }], "lyrics": "who", "name": "Lead: 1" })).unwrap();
        assert_eq!(ask.notes.len(), 1);
        assert_eq!(ask.name, "Lead 1");
        assert!(Ask::of(&json!({ "notes": [] })).is_err());
        let d = Dictionary::parse(DICT);
        let file = sing_with(&folder, &ask, 0, &d, |[target, out]| {
            let meta: Value = serde_json::from_str(&std::fs::read_to_string(target).unwrap()).unwrap();
            assert_eq!(meta[0]["phoneme"], "<SP> en_HH-UW1 <SP>");
            let half = vec![0.25_f32; 12_000];
            let mut f = std::fs::File::create(out).unwrap();
            mobius_audio::wav::write(&mut f, &half, &half, 24_000).unwrap();
            Ok(())
        })
        .unwrap();
        assert_eq!(file, "Samples/Processed/Sing/Lead 1.wav");
        let kept = mobius_audio::wav::read(&std::fs::read(folder.join(&file)).unwrap()).unwrap();
        assert!((kept.rate - 44_100.0).abs() < 1.0);
        assert!((kept.left.len() as f64 - 22_050.0).abs() < 64.0);
        assert!(!folder.join("Samples/Processed/Sing/.target.json").exists());
        let failed = sing_with(&folder, &ask, 0, &d, |_| Err("no".into()));
        assert_eq!(failed, Err("no".into()));
        let _ = std::fs::remove_dir_all(&folder);
    }

    #[test]
    fn a_few_words_are_sung_again_with_a_word_either_side_and_the_rest_stays() {
        let folder = std::env::temp_dir().join(format!("mobius-sing-again-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).unwrap();
        let second = 44_100_usize;
        // The take is at another rate, as a sound brought in could be.
        let was = vec![0.1_f32; 4 * 48_000];
        mobius_audio::wav::write(&mut std::fs::File::create(folder.join("Take.wav")).unwrap(), &was, &was, 48_000).unwrap();
        let notes: Vec<Value> = [60, 62, 64, 65].iter().enumerate().map(|(i, p)| json!({ "start": i, "length": 1.0, "pitch": p })).collect();
        let ask = |again: Value| Ask::of(&json!({ "notes": notes, "lyrics": "who - says pretty", "name": "Take", "octaves": -1, "again": again }));
        assert!(ask(json!({ "file": "../Other.wav", "from": 0.0, "to": 1.0 })).is_err());
        assert!(ask(json!({ "file": "Take.wav", "from": 1.0, "to": 1.0 })).is_err());
        let d = Dictionary::parse(DICT);
        // "says" again: the held word before it comes from its start, and the word after it is there to lead into.
        let again = ask(json!({ "file": "Take.wav", "from": 2.0, "to": 3.0, "line": [{ "at": 2.0, "pitch": 60 }, { "at": 2.2, "pitch": 62 }] })).unwrap();
        let file = sing_with(&folder, &again, again.octaves.unwrap(), &d, |[target, out]| {
            let meta: Value = serde_json::from_str(&std::fs::read_to_string(target).unwrap()).unwrap();
            assert_eq!(meta[0]["text"], "who who says pretty <SP>");
            assert_eq!(meta[0]["note_pitch"], "48 50 52 53 0");
            assert_eq!(meta[0]["f0"].as_str().unwrap().split(' ').count(), 210);
            let sung = vec![0.5_f32; 4 * 24_000];
            mobius_audio::wav::write(&mut std::fs::File::create(out).unwrap(), &sung, &sung, 24_000).unwrap();
            Ok(())
        })
        .unwrap();
        let made = mobius_audio::wav::read(&std::fs::read(folder.join(&file)).unwrap()).unwrap();
        let at = |s: f64| made.left[(s * 44_100.0) as usize];
        assert!([(1.9, 0.1), (2.5, 0.5), (3.1, 0.1)].iter().all(|(s, v): &(f64, f32)| (at(*s) - v).abs() < 1e-3));
        assert!((at(2.0) - 0.3).abs() < 0.02, "it fades in: {}", at(2.0));
        assert!(made.left.len().abs_diff(4 * second) < 100);
        let _ = std::fs::remove_dir_all(&folder);
    }
}
