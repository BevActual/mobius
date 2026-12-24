//! The recorded instruments (a track's `instrument` "recorded"): strings, brass, an upright piano and concert drums,
//! each note a recording of the instrument itself. They ship with Mobius (`instruments/`, from the Versilian Studios
//! Chamber Orchestra 2, Community Edition, CC0 1.0; `make.py` there made them), so a song that uses them needs no file
//! of its own.
//!
//! A note plays the recording nearest to it, re-tuned the rest of the way, from the softer or the louder playing as its
//! velocity asks. An instrument that sustains goes round a stretch of its recording while the key is held. Two
//! recordings of one note take turns, by the note's own velocity and length, so a song sounds the same every time.

use std::collections::BTreeMap;
use std::sync::{Arc, OnceLock};

use serde::Deserialize;

use crate::sampler::{Adsr, SampleVoice, Sampler};
use crate::wav::Sound;

/// A recorded track's settings in the song file.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RecordedSound {
    /// Which instrument, by [`NAMES`]; one it does not know plays the strings.
    pub name: String,
    /// Seconds to swell in, on top of the player's own start.
    pub attack: f64,
    /// Seconds to die away once let go; none is the instrument's own.
    pub release: Option<f64>,
    /// 0 dark to 1 as recorded.
    pub tone: f64,
    /// How much a note's velocity changes its loudness, 0 to 1.
    pub dynamics: f64,
}

impl Default for RecordedSound {
    fn default() -> RecordedSound {
        RecordedSound { name: "strings".to_owned(), attack: 0.0, release: None, tone: 1.0, dynamics: 0.8 }
    }
}

/// The instruments, by the name a song gives.
pub const NAMES: [&str; 10] = ["strings", "violins", "cellos", "short-strings", "brass", "horns", "trombones", "tuba", "piano", "concert-drums"];

/// The recordings, each a file of notes one after another.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Bank {
    Violins,
    Cellos,
    Spiccato,
    Horns,
    Trombones,
    Tuba,
    Piano,
    Timpani,
    BassDrum,
}

const BANKS: [(Bank, &str, &[u8]); 9] = [
    (Bank::Violins, "violins", include_bytes!("../instruments/violins.opus")),
    (Bank::Cellos, "cellos", include_bytes!("../instruments/cellos.opus")),
    (Bank::Spiccato, "spiccato", include_bytes!("../instruments/spiccato.opus")),
    (Bank::Horns, "horns", include_bytes!("../instruments/horns.opus")),
    (Bank::Trombones, "trombones", include_bytes!("../instruments/trombones.opus")),
    (Bank::Tuba, "tuba", include_bytes!("../instruments/tuba.opus")),
    (Bank::Piano, "piano", include_bytes!("../instruments/piano.opus")),
    (Bank::Timpani, "timpani", include_bytes!("../instruments/timpani.opus")),
    (Bank::BassDrum, "bassdrum", include_bytes!("../instruments/bassdrum.opus")),
];

/// One recorded note, as `instruments.json` has it: the pitch it was heard at, the softer (0) or louder (1) playing,
/// where it is in its file and how long, and, when it sustains, where in it the held stretch starts, how long its
/// ends blend over and how alike they are.
#[derive(Debug, Clone, Copy, Deserialize)]
struct Take {
    root: f64,
    layer: u8,
    at: f64,
    length: f64,
    #[serde(default)]
    gain: Option<f64>,
    #[serde(default, rename = "loop")]
    loops: Option<f64>,
    #[serde(default)]
    fade: f64,
    #[serde(default)]
    alike: f64,
}

/// A bank read: its sound, and its notes in it.
struct Read {
    sound: Arc<Sound>,
    takes: Vec<Take>,
}

/// The bank's recordings, read the first time any track plays them and kept.
fn read(bank: Bank) -> &'static Read {
    static READ: [OnceLock<Read>; BANKS.len()] = [const { OnceLock::new() }; BANKS.len()];
    READ[bank as usize].get_or_init(|| {
        let (_, name, bytes) = BANKS[bank as usize];
        let takes = takes(name);
        let Ok(recording) = crate::hear::decode::read(bytes, "note.opus") else {
            return Read { sound: Arc::new(Sound { rate: 48_000.0, left: vec![0.0; 2], right: vec![0.0; 2] }), takes: Vec::new() };
        };
        let mut sound = recording.sound;
        for take in &takes {
            seam(&mut sound, take);
        }
        Read { sound: Arc::new(sound), takes }
    })
}

fn takes(bank: &str) -> Vec<Take> {
    static ALL: OnceLock<BTreeMap<String, Vec<Take>>> = OnceLock::new();
    ALL.get_or_init(|| serde_json::from_str(include_str!("../instruments/instruments.json")).unwrap_or_default()).get(bank).cloned().unwrap_or_default()
}

/// Blends the end of a held stretch into what comes before its start, so going round is not heard. Two alike waves
/// blend at their sum, two unlike ones at the root of their squares: `alike` says how far between, so the blend is
/// never louder or softer than the sound either side.
fn seam(sound: &mut Sound, take: &Take) {
    let Some(start) = take.loops else { return };
    let frame = |s: f64| (s * sound.rate).round() as usize;
    let (from, end, n) = (frame(take.at + start), frame(take.at + take.length), frame(take.fade));
    if n < 2 || from < n || end <= from || end > sound.left.len() {
        return;
    }
    for side in [&mut sound.left, &mut sound.right] {
        for k in 0..n {
            // The last frame but one goes on to the held stretch's first (see SampleVoice::add_to).
            let (tail, lead) = (end - 1 - k, from - k);
            let b = 0.5 + 0.5 * (std::f64::consts::PI * k as f64 / n as f64).cos();
            let a = 1.0 - b;
            let g = 1.0 / (a * a + b * b + 2.0 * a * b * take.alike).sqrt();
            side[tail] = ((f64::from(side[tail]) * a + f64::from(side[lead]) * b) * g) as f32;
        }
    }
}

/// A recorded instrument ready to play.
#[derive(Debug, Clone)]
pub struct Recorded {
    notes: Arc<[Ready]>,
    dynamics: f64,
}

/// One of its recordings: the notes it may play, its pitch and playing, and the sampler that plays it.
#[derive(Debug)]
struct Ready {
    low: f64,
    high: f64,
    root: f64,
    layer: u8,
    sampler: Sampler,
}

/// How much further a recording of the other playing may be before it is the better one, in semitones.
const OTHER_LAYER: f64 = 4.0;
/// The velocity the louder playing starts at.
const LOUD: f64 = 0.62;

impl Recorded {
    #[must_use]
    pub fn new(settings: &RecordedSound) -> Recorded {
        const ALL: (f64, f64) = (-1.0, 128.0);
        // Each instrument's banks, with the notes each plays; and seconds to die away.
        let (banks, release): (&[(Bank, (f64, f64))], f64) = match settings.name.as_str() {
            "violins" => (&[(Bank::Violins, ALL)], 0.35),
            "cellos" => (&[(Bank::Cellos, ALL)], 0.35),
            "short-strings" => (&[(Bank::Spiccato, ALL)], 0.4),
            "brass" => (&[(Bank::Tuba, (-1.0, 40.5)), (Bank::Trombones, (40.5, 60.5)), (Bank::Horns, (60.5, 128.0))], 0.25),
            "horns" => (&[(Bank::Horns, ALL)], 0.25),
            "trombones" => (&[(Bank::Trombones, ALL)], 0.2),
            "tuba" => (&[(Bank::Tuba, ALL)], 0.2),
            "piano" => (&[(Bank::Piano, ALL)], 0.25),
            "concert-drums" => (&[(Bank::BassDrum, (-1.0, 37.5)), (Bank::Timpani, (37.5, 128.0))], 2.5),
            _ => (&[(Bank::Cellos, (-1.0, 56.5)), (Bank::Violins, (56.5, 128.0))], 0.4),
        };
        // Short sounds made as loud as held ones are heard quieter: a drum most of all.
        let lift = |b: Bank| match b {
            Bank::BassDrum | Bank::Timpani => 2.0,
            Bank::Spiccato => 1.35,
            Bank::Piano => 1.2,
            _ => 1.0,
        };
        let fit = |v: f64, hi: f64, or: f64| if v.is_finite() { v.clamp(0.0, hi) } else { or };
        let env = Adsr { attack: fit(settings.attack, 4.0, 0.0), decay: 0.0, sustain: 1.0, release: settings.release.map_or(release, |r| fit(r, 8.0, release)).max(0.01) };
        let tone = fit(settings.tone, 1.0, 1.0);
        let mut notes = Vec::new();
        for (bank, (low, high)) in banks {
            let lift = lift(*bank);
            let bank = read(*bank);
            for t in &bank.takes {
                let sampler = Sampler::recorded(&bank.sound, (t.root, t.gain.unwrap_or(1.0) * lift), (t.at, t.at + t.length), t.loops.map(|l| t.at + l), env, tone);
                notes.push(Ready { low: *low, high: *high, root: t.root, layer: t.layer, sampler });
            }
        }
        Recorded { notes: notes.into(), dynamics: fit(settings.dynamics, 1.0, 0.8) }
    }

    /// A note of `pitch` at `velocity`, held `seconds`.
    #[must_use]
    pub fn note(&self, pitch: u8, velocity: f64, seconds: f64) -> Option<SampleVoice> {
        let p = f64::from(pitch);
        let layer = u8::from(velocity >= LOUD);
        let far = |r: &Ready| (r.root - p).abs() + if r.layer == layer { 0.0 } else { OTHER_LAYER };
        let here = || self.notes.iter().filter(|r| (r.low..r.high).contains(&p));
        let near = here().map(&far).fold(f64::INFINITY, f64::min);
        // Two recordings of one note are heard a hair apart.
        let turns = || here().filter(|r| far(r) < near + 0.6);
        let dice = pitch as usize ^ (velocity * 997.0) as usize ^ (seconds * 131.0) as usize;
        let ready = turns().nth(dice % turns().count().max(1))?;
        // A drum has no pitch of its own to be moved to: every key of it plays it as it is.
        let pitch = if ready.high < 38.0 && ready.low < 0.0 && ready.root == 36.0 { ready.root } else { p };
        let level = 1.0 - self.dynamics * (1.0 - velocity.clamp(0.0, 1.0).powf(1.4));
        Some(ready.sampler.note_at(pitch, level, seconds))
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn play(name: &str, pitch: u8, velocity: f64, held: f64, seconds: f64) -> (Vec<f32>, Vec<f32>) {
        let r = Recorded::new(&RecordedSound { name: name.to_owned(), ..RecordedSound::default() });
        let n = (seconds * 48_000.0) as usize;
        let (mut l, mut rr) = (vec![0f32; n], vec![0f32; n]);
        r.note(pitch, velocity, held).unwrap().add_to(&mut l, &mut rr, 48_000.0);
        (l, rr)
    }

    fn rms(x: &[f32]) -> f64 {
        (x.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / x.len().max(1) as f64).sqrt()
    }

    #[test]
    fn every_bank_is_read_and_its_notes_lie_inside_it() {
        for (bank, name, _) in BANKS {
            let b = read(bank);
            assert!(!b.takes.is_empty(), "{name}");
            let seconds = b.sound.left.len() as f64 / b.sound.rate;
            assert!(b.takes.iter().all(|t| t.at + t.length <= seconds + 0.01 && t.loops.is_none_or(|l| l > t.fade && l < t.length)), "{name} {seconds}");
        }
    }

    #[test]
    fn a_note_is_heard_at_its_own_pitch_on_every_instrument() {
        for name in NAMES.iter().filter(|n| **n != "concert-drums") {
            for pitch in [43u8, 50, 57, 62] {
                let (l, _) = play(name, pitch, 0.8, 1.0, 1.0);
                let x = &l[7_200..];
                // How alike the sound is to itself one period on, against half a semitone either side.
                let alike = |semitones: f64| {
                    let lag = 8.0 * 48_000.0 / crate::voice::hz(f64::from(pitch) + semitones);
                    let k = lag.round() as usize;
                    x.iter().zip(&x[k..]).map(|(a, b)| f64::from(a * b)).sum::<f64>()
                };
                assert!(alike(0.0) > alike(0.45) && alike(0.0) > alike(-0.45), "{name} {pitch}");
            }
        }
    }

    #[test]
    fn a_held_string_note_goes_on_evenly_past_its_recording_and_ends_when_let_go() {
        for name in ["strings", "violins", "cellos", "horns", "trombones", "tuba"] {
            let (l, _) = play(name, 58, 0.8, 14.0, 15.5);
            let seconds: Vec<f64> = l.chunks(48_000).map(rms).collect();
            let held = &seconds[2..13];
            let (lo, hi) = held.iter().fold((f64::INFINITY, 0f64), |(a, b), v| (a.min(*v), b.max(*v)));
            assert!(lo > 0.02 && hi < lo * 2.2, "{name} {seconds:?}");
            assert!(rms(&l[48_000 * 15..]) < 1e-6, "{name}");
        }
    }

    #[test]
    fn a_louder_note_is_louder_and_brighter() {
        let bright = |x: &[f32]| rms(&x.windows(2).map(|w| w[1] - w[0]).collect::<Vec<_>>()) / rms(x);
        let (soft, loud) = (play("trombones", 53, 0.35, 1.5, 1.5).0, play("trombones", 53, 1.0, 1.5, 1.5).0);
        assert!(rms(&loud) > rms(&soft) * 1.5);
        assert!(bright(&loud) > bright(&soft));
    }

    #[test]
    fn tone_darkens_and_a_song_sounds_the_same_twice() {
        let r = |tone: f64| Recorded::new(&RecordedSound { name: "short-strings".to_owned(), tone, ..RecordedSound::default() });
        let run = |r: &Recorded| {
            let (mut a, mut b) = (vec![0f32; 24_000], vec![0f32; 24_000]);
            r.note(60, 0.9, 0.3).unwrap().add_to(&mut a, &mut b, 48_000.0);
            a
        };
        let edge = |x: &[f32]| rms(&x.windows(2).map(|w| w[1] - w[0]).collect::<Vec<_>>()) / rms(x);
        assert!(edge(&run(&r(0.1))) < edge(&run(&r(1.0))) * 0.8);
        assert_eq!(run(&r(1.0)), run(&r(1.0)));
    }
}
