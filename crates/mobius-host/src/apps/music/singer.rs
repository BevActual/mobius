//! A singer made from any voice Mobius can speak in (docs/design/voice-designer.md, "Singers"). SoulX-Singer sings in
//! the voice of a short recording when it is told what is said in it, when, and how high. So the voice says a line whose
//! words are known, each word's place is found from the pauses and how long its sounds take, and its pitch is read. The
//! recording and what was found are kept beside the singing model, one pair a voice, and any part is then sung in it.

use crate::apps::music::sing::{Dictionary, Note};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

/// What a voice says to become a singer: about five seconds, with a pause in the middle and most vowels in it.
pub const LINE: &str = "You have two new messages. Shall I read them to you now, or hold them until the morning?";
/// Seconds a reading of loudness covers.
const HOP: f64 = 0.01;
/// The shortest quiet that is a pause between words.
const PAUSE: f64 = 0.1;
/// How far above its speaking pitch a voice sings easily, in semitones.
const LIFT: f64 = 6.0;
/// How far from there a part may lie and still be sung as written.
const REACH: f64 = 9.0;

/// A voice to sing in, as `speakVoice` names it, and its voice box.
#[derive(Clone, Debug, PartialEq)]
pub struct Voice {
    pub name: String,
    pub tune: Value,
}

impl Voice {
    /// From `{ voice, tune? }`. Of the voice box only what makes the voice itself is kept: a hall, a radio or a robot
    /// would be learned as part of the voice, and Music has effects of its own.
    #[must_use]
    pub fn of(v: &Value) -> Option<Voice> {
        let name = v["voice"].as_str().filter(|n| !n.is_empty() && n.len() <= 100)?.to_owned();
        let tune: serde_json::Map<String, Value> = ["pitch", "warmth", "breath", "size", "blend"].iter().filter_map(|k| v["tune"].get(*k).map(|x| ((*k).to_owned(), x.clone()))).collect();
        Some(Voice { name, tune: Value::Object(tune) })
    }

    fn id(&self) -> String {
        Sha256::digest(format!("{} {} {LINE}", self.name, self.tune)).iter().take(12).map(|b| format!("{b:02x}")).collect()
    }
}

/// A singer ready to sing: its recording, what is said in it, and how high it speaks (a MIDI note).
#[derive(Clone, Debug, PartialEq)]
pub struct Singer {
    pub sound: PathBuf,
    pub notes: PathBuf,
    pub speaks_at: f64,
}

/// The singer `voice` makes, kept in `dir`: made by `speak` (its line, answered as a WAV) the first time.
///
/// # Errors
/// When the voice can't speak, or what it said can't be read.
pub fn singer(dir: &Path, voice: &Voice, dictionary: &Dictionary, speak: impl FnOnce(&str) -> Result<Vec<u8>, String>) -> Result<Singer, String> {
    let id = voice.id();
    let (sound, notes) = (dir.join(format!("{id}.wav")), dir.join(format!("{id}.json")));
    let kept = |p: &Path| std::fs::read_to_string(p).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
    if sound.is_file()
        && let Some(speaks_at) = kept(&notes).as_ref().and_then(middle)
    {
        return Ok(Singer { sound, notes, speaks_at });
    }
    let said = mobius_audio::wav::read(&speak(LINE)?)?;
    let score = score_of(&said, LINE, dictionary)?;
    let speaks_at = middle(&score).ok_or("That voice could not be heard clearly enough to sing.")?;
    let mono: Vec<f32> = said.left.iter().zip(&said.right).map(|(l, r)| 0.5 * (l + r)).collect();
    let mono = level(&mono);
    let bytes = mobius_audio::export::encode(&mono, &mono, said.rate as u32, mobius_audio::export::Format::Wav(16), 1)?;
    // The notes last: a singer half kept is made again.
    std::fs::create_dir_all(dir)
        .and_then(|()| std::fs::write(&sound, bytes))
        .and_then(|()| std::fs::write(&notes, score.to_string()))
        .map_err(|e| format!("The singer could not be kept: {e}"))?;
    Ok(Singer { sound, notes, speaks_at })
}

/// How loud a singer's recording is made (RMS while talking). The part comes out about as loud as the recording, and a
/// loud one made it clip.
const LEVEL: f64 = 0.07;

fn level(mono: &[f32]) -> Vec<f32> {
    let peak = mono.iter().fold(0.0_f32, |m, v| m.max(v.abs()));
    let loud: Vec<f64> = mono.iter().filter(|v| v.abs() > peak * 0.02).map(|v| f64::from(*v).powi(2)).collect();
    if loud.is_empty() {
        return mono.to_vec();
    }
    let gain = (LEVEL / (loud.iter().sum::<f64>() / loud.len() as f64).sqrt()).min(0.95 / f64::from(peak)) as f32;
    mono.iter().map(|v| v * gain).collect()
}

/// The middle pitch of a score's sung notes.
fn middle(score: &Value) -> Option<f64> {
    let pitches = score[0]["note_pitch"].as_str()?.split_whitespace().filter_map(|p| p.parse::<f64>().ok()).filter(|p| *p > 0.0).collect();
    median(pitches)
}

fn median(mut values: Vec<f64>) -> Option<f64> {
    values.sort_by(f64::total_cmp);
    values.get(values.len() / 2).copied()
}

/// How many octaves to move `notes` so a voice that speaks at `speaks_at` sings them easily: none when they are in
/// reach as written.
#[must_use]
pub fn octaves(notes: &[Note], speaks_at: f64) -> i32 {
    let Some(part) = median(notes.iter().map(|n| f64::from(n.pitch)).collect()) else { return 0 };
    let away = part - (speaks_at + LIFT);
    if away.abs() <= REACH { 0 } else { -(away / 12.0).round() as i32 }
}

/// What is said in `said`, as SoulX-Singer's metadata: each word of `line` with its time, phones and pitch.
fn score_of(said: &mobius_audio::wav::Sound, line: &str, dictionary: &Dictionary) -> Result<Value, String> {
    let words: Vec<(&str, Vec<String>)> = line.split_whitespace().map(|w| (w, dictionary.phones(w))).collect();
    let mono: Vec<f32> = said.left.iter().zip(&said.right).map(|(l, r)| 0.5 * (l + r)).collect();
    let seconds = mono.len() as f64 / said.rate;
    let times = places(&loudness(&mono, said.rate), &words);
    if times.len() != words.len() || seconds < 1.5 {
        return Err("That voice could not be heard clearly enough to sing.".into());
    }
    let (curve, _) = mobius_audio::pitch::track(said);
    let hop = mobius_audio::pitch::HOP_SECONDS;
    // Speech is looked for where people speak, so a creak or a hiss isn't taken for a note.
    let heard = |from: f64, to: f64| {
        let read = curve.iter().enumerate().filter(|(i, _)| (from..to).contains(&(*i as f64 * hop))).filter_map(|(_, p)| p.map(f64::from)).filter(|p| (33.0..=74.0).contains(p)).collect::<Vec<_>>();
        if read.len() > 3 { median(read) } else { None }
    };
    let usual = heard(0.0, seconds).ok_or("That voice could not be heard clearly enough to sing.")?;
    let (mut duration, mut text, mut phoneme, mut pitch, mut kind) = (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut add = |s: f64, t: &str, p: String, n: f64, k: u8| {
        duration.push(format!("{s:.2}"));
        text.push(t.to_owned());
        phoneme.push(p);
        pitch.push(format!("{n:.0}"));
        kind.push(k.to_string());
    };
    let (mut at, mut last) = (0.0, usual);
    for ((word, phones), (from, to)) in words.iter().zip(times) {
        // A gap too short for a rest belongs to the word after it, so no time is lost.
        let from = if from - at >= 0.05 {
            add(from - at, "<SP>", "<SP>".into(), 0.0, 1);
            from
        } else {
            at
        };
        last = heard(from, to).unwrap_or(last);
        add(to - from, word, format!("en_{}", phones.join("-")), last, 2);
        at = to;
    }
    if seconds - at > 0.02 {
        add(seconds - at, "<SP>", "<SP>".into(), 0.0, 1);
    }
    let ms = (seconds * 1000.0).round() as i64;
    // Its pitch line too, for a part sung to a drawn one.
    let length: f64 = duration.iter().filter_map(|d| d.parse::<f64>().ok()).sum();
    let line: Vec<String> = (0..(length / crate::apps::music::sing::FRAME).round() as usize)
        .map(|i| curve.get((i as f64 * crate::apps::music::sing::FRAME / hop).round() as usize).copied().flatten().map(f64::from).filter(|p| (33.0..=74.0).contains(p)).map_or_else(|| "0.0".to_owned(), |p| format!("{:.1}", crate::apps::music::sing::hertz(p))))
        .collect();
    Ok(json!([{
        "index": format!("vocal_0_{ms}"), "language": "English", "time": [0, ms],
        "duration": duration.join(" "), "text": text.join(" "), "phoneme": phoneme.join(" "), "note_pitch": pitch.join(" "), "note_type": kind.join(" "), "f0": line.join(" "),
    }]))
}

/// How loud the sound is every [`HOP`] seconds, evened out over five.
fn loudness(mono: &[f32], rate: f64) -> Vec<f64> {
    let raw: Vec<f64> = mono.chunks(((rate * HOP) as usize).max(1)).map(|c| (c.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / c.len() as f64).sqrt()).collect();
    (0..raw.len())
        .map(|i| {
            let near = &raw[i.saturating_sub(2)..(i + 3).min(raw.len())];
            near.iter().sum::<f64>() / near.len() as f64
        })
        .collect()
}

/// Where each word is said, in seconds. The talking between pauses is shared out by how long each word's sounds take,
/// and each pause falls after the word that ends nearest it, soonest one with a stop or a comma.
fn places(loud: &[f64], words: &[(&str, Vec<String>)]) -> Vec<(f64, f64)> {
    let mut sorted = loud.to_vec();
    sorted.sort_by(f64::total_cmp);
    let Some(top) = sorted.get(loud.len() * 95 / 100).copied().filter(|t| *t > 0.0) else { return Vec::new() };
    let talks: Vec<bool> = loud.iter().map(|l| *l > top * 0.06).collect();
    let (Some(first), Some(end)) = (talks.iter().position(|t| *t), talks.iter().rposition(|t| *t).map(|e| e + 1)) else { return Vec::new() };
    let mut pauses: Vec<(f64, f64)> = Vec::new();
    let mut quiet = None;
    for (i, talk) in talks.iter().enumerate().take(end).skip(first) {
        match (talk, quiet) {
            (false, None) => quiet = Some(i),
            (true, Some(from)) => {
                if (i - from) as f64 * HOP >= PAUSE {
                    pauses.push((from as f64 * HOP, i as f64 * HOP));
                }
                quiet = None;
            }
            _ => {}
        }
    }
    let stops = |w: &str| w.ends_with(['.', ',', '?', '!']);
    let vowel = |p: &String| p.ends_with(|c: char| c.is_ascii_digit());
    let weight: Vec<f64> = words.iter().map(|(w, phones)| phones.iter().map(|p| if vowel(p) { 1.6 } else { 1.0 }).sum::<f64>() + if stops(w) { 1.5 } else { 0.0 }).collect();
    let (start, end) = (first as f64 * HOP, end as f64 * HOP);
    let talking = end - start - pauses.iter().map(|(a, b)| b - a).sum::<f64>();
    let total: f64 = weight.iter().sum();
    let ends: Vec<f64> = weight.iter().scan(0.0, |sum, w| { *sum += w; Some(*sum / total * talking) }).collect();
    let mut out = Vec::with_capacity(words.len());
    let (mut next, mut from, mut rested) = (0, start, 0.0);
    let mut fill = |words: std::ops::Range<usize>, from: f64, to: f64| {
        let sum: f64 = weight[words.clone()].iter().sum();
        let mut at = from;
        for w in &weight[words] {
            let end = at + w / sum * (to - from);
            out.push((at, end));
            at = end;
        }
    };
    for (a, b) in pauses {
        let at = a - start - rested;
        rested += b - a;
        let away = |i: &usize| (ends[*i] - at).abs() - if stops(words[*i].0) { 0.35 } else { 0.0 };
        let Some(last) = (next..words.len().saturating_sub(1)).min_by(|i, j| away(i).total_cmp(&away(j))) else { break };
        fill(next..last + 1, from, a);
        (next, from) = (last + 1, b);
    }
    fill(next..words.len(), from, end);
    out
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const DICT: &str = "you Y UW1\nhave HH AE1 V\ntwo T UW1\nnew N UW1\nmessages M EH1 S AH0 JH AH0 Z\nshall SH AE1 L\ni AY1\nread R EH1 D\nthem DH EH1 M\nto T UW1\nnow N AW1\nor AO1 R\nhold HH OW1 L D\nuntil AH0 N T IH1 L\nthe DH AH0\nmorning M AO1 R N IH0 NG\n";

    /// A stand-in voice: a hum at 110 Hz with 0.2 s of quiet before it and a pause from 1.7 to 2.1 s, 5 s long.
    fn hum(seconds: f64) -> Vec<u8> {
        let rate = 24_000.0;
        let sound: Vec<f32> = (0..(seconds * rate) as usize)
            .map(|i| {
                let t = i as f64 / rate;
                if t < 0.2 || (1.7..2.1).contains(&t) { 0.0 } else { (0.3 * (std::f64::consts::TAU * 110.0 * t).sin() + 0.1 * (std::f64::consts::TAU * 220.0 * t).sin()) as f32 }
            })
            .collect();
        mobius_audio::export::encode(&sound, &sound, 24_000, mobius_audio::export::Format::Wav(16), 1).unwrap()
    }

    #[test]
    fn a_voice_says_its_line_once_and_is_kept_as_a_singer() {
        let dir = tempfile::tempdir().unwrap();
        let d = Dictionary::parse(DICT);
        let voice = Voice::of(&json!({ "voice": "nano:victor", "tune": { "warmth": 0.5, "echo": 1.0 } })).unwrap();
        assert_eq!(voice.tune, json!({ "warmth": 0.5 }));
        let made = singer(dir.path(), &voice, &d, |line| { assert_eq!(line, LINE); Ok(hum(5.0)) }).unwrap();
        // 110 Hz is A2.
        assert_eq!(made.speaks_at, 45.0);
        let score: Value = serde_json::from_str(&std::fs::read_to_string(&made.notes).unwrap()).unwrap();
        let of = |k: &str| score[0][k].as_str().unwrap().split(' ').map(str::to_owned).collect::<Vec<_>>();
        let (text, seconds) = (of("text"), of("duration").iter().map(|s| s.parse::<f64>().unwrap()).collect::<Vec<_>>());
        // The pause falls at the end of the first sentence, and the times add up to the recording's.
        assert_eq!(text[..8], ["<SP>", "You", "have", "two", "new", "messages.", "<SP>", "Shall"]);
        assert!((seconds[..6].iter().sum::<f64>() - 1.7).abs() < 0.06, "{seconds:?}");
        assert!((seconds.iter().sum::<f64>() - 5.0).abs() < 0.1, "{seconds:?}");
        assert_eq!(of("phoneme")[4], "en_N-UW1");
        assert!(["phoneme", "note_pitch", "note_type"].iter().all(|k| of(k).len() == text.len()));
        // Asked again, it is the one kept; another voice box is another singer.
        assert_eq!(singer(dir.path(), &voice, &d, |_| Err("spoke again".into())), Ok(made));
        let other = Voice { tune: json!({}), ..voice };
        assert_eq!(singer(dir.path(), &other, &d, |_| Err("spoke again".into())), Err("spoke again".into()));
        let silent = mobius_audio::export::encode(&[0.0; 48_000], &[0.0; 48_000], 24_000, mobius_audio::export::Format::Wav(16), 1).unwrap();
        assert!(singer(dir.path(), &other, &d, |_| Ok(silent)).unwrap_err().contains("clearly enough"));
    }

    #[test]
    fn a_part_out_of_a_voices_reach_moves_by_whole_octaves() {
        let part = |p: u8| [Note { start: 0.0, length: 1.0, pitch: p }];
        assert_eq!(octaves(&part(66), 64.0), 0);
        assert_eq!(octaves(&part(66), 56.0), 0);
        assert_eq!(octaves(&part(66), 44.0), -1);
        assert_eq!(octaves(&part(40), 60.0), 2);
        assert_eq!(octaves(&[], 60.0), 0);
    }
}
