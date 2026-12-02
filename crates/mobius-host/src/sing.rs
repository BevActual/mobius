//! Singing from notes (docs/design/voice-designer.md, "Voice instrument in Music"): a MIDI clip's notes and a line of
//! lyrics written as SoulX-Singer's target metadata, as its upstream examples have it (Soul-AILab/SoulX-Singer,
//! `example/audio/en_target.json`, Apache-2.0), for audio.cpp's `--task gen --family soulx_singer`.
//!
//! The metadata is a list of phrases. Each has its `time` in milliseconds and, one entry a note, space-separated: the
//! `duration` in seconds, the `text` (a word, or `<SP>` for a rest), the `phoneme` (`en_` and the word's ARPAbet
//! phones joined by `-`, as CMUdict spells them), the `note_pitch` (MIDI, 0 for a rest) and the `note_type` (1 a rest,
//! 2 a new word, 3 the word before held on into this note). Words come from CMUdict (Carnegie Mellon University,
//! BSD-2-Clause), with a plain letter-by-letter guess for a word it doesn't have.

use serde_json::{Value, json};
use std::collections::HashMap;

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
pub fn target(notes: &[Note], lyrics: &[String], dictionary: &Dictionary) -> Value {
    let mut notes: Vec<Note> = notes.iter().copied().filter(|n| n.length > 0.0 && n.start >= 0.0).collect();
    notes.sort_by(|a, b| a.start.total_cmp(&b.start));
    let mut phrases: Vec<(f64, Vec<Sung>)> = Vec::new();
    let mut word = 0;
    let mut last: Option<(String, String)> = None;
    for (i, n) in notes.iter().enumerate() {
        let end = notes.get(i + 1).map_or(n.start + n.length, |next| (n.start + n.length).min(next.start));
        let gap_after = notes.get(i + 1).map_or(f64::INFINITY, |next| next.start - end);
        let held = if gap_after < BREATH { gap_after.max(0.0) } else { 0.0 };
        let previous_end = i.checked_sub(1).map(|j| (notes[j].start + notes[j].length).min(n.start));
        let new_phrase = previous_end.is_none_or(|p| n.start - p >= PHRASE_GAP);
        if new_phrase {
            phrases.push((n.start - EDGE, vec![rest(EDGE)]));
        } else if let Some(p) = previous_end.filter(|p| n.start - p >= BREATH) {
            if let Some((_, items)) = phrases.last_mut() {
                items.push(rest(n.start - p));
            }
        }
        let token = lyrics.get(word).cloned();
        word += 1;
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
        let got = target(&notes, &words("Who says pretty - who"), &d);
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
        // No words at all: "la".
        assert_eq!(target(&notes[..1], &[], &d)[0]["phoneme"], "<SP> en_L-AA1 <SP>");
    }
}
