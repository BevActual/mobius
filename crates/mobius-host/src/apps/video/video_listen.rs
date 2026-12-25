//! Video's captions written from what is said: finds the spoken stretches of a clip's sound, and cuts each out as the
//! 16 kHz recording every listener takes. The window asks stretch by stretch, so it can show how far it is and stop.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::SystemTime;

/// Samples a second, as listening on this computer takes them.
const RATE: u32 = 16_000;
/// The largest clip read for its words.
const MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024;
/// One loudness reading covers this many seconds.
const STEP: f64 = 0.02;
/// A pause at least this long ends a phrase.
const PAUSE: f64 = 0.35;
/// Phrases with a short pause between them are listened to together, up to this many seconds: words are understood
/// better beside each other, and one that comes back without times is still placed closely.
const TOGETHER: f64 = 8.0;
/// By phrase, only one shorter than this is listened to with the one beside it: a word alone is often misheard.
const SHORT: f64 = 0.8;
/// Someone who does not pause is cut at the quietest moment before this.
const LONGEST: f64 = 12.0;

struct Kept {
    file: PathBuf,
    changed: Option<SystemTime>,
    samples: Arc<Vec<i16>>,
}

/// The sound of the clip being listened to, kept between one stretch and the next.
#[derive(Default)]
pub struct ClipSound(Mutex<Option<Kept>>);

impl ClipSound {
    /// Holds a sound that is no file of its own (a voice in one of Paint's pictures), to be asked for by `key`.
    ///
    /// # Errors
    /// When it has no sound Mobius can hear.
    pub fn hold(&self, key: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
        let samples = Arc::new(heard(bytes, name)?);
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(Kept { file: key.to_path_buf(), changed: None, samples });
        Ok(())
    }

    /// Whether the sound held is the one kept by `key`.
    pub fn holds(&self, key: &Path) -> bool {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).as_ref().is_some_and(|k| k.file == key)
    }

    fn samples(&self, file: &Path, name: &str) -> Result<Arc<Vec<i16>>, String> {
        if let Some(k) = self.0.lock().unwrap_or_else(PoisonError::into_inner).as_ref().filter(|k| k.file == file && k.changed.is_none()) {
            return Ok(k.samples.clone());
        }
        let about = std::fs::metadata(file).map_err(|e| e.to_string())?;
        let changed = about.modified().ok();
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(k) = kept.as_ref().filter(|k| k.file == file && k.changed == changed) {
            return Ok(k.samples.clone());
        }
        if about.len() > MAX_BYTES {
            return Err(format!("{name} is too big to listen to."));
        }
        // The last clip goes before the next is read, so only one is in memory.
        *kept = None;
        let bytes = std::fs::read(file).map_err(|e| e.to_string())?;
        let samples = Arc::new(heard(&bytes, name)?);
        *kept = Some(Kept { file: file.to_path_buf(), changed, samples: samples.clone() });
        Ok(samples)
    }

    /// The stretches with sound worth listening to between `from` and `to` seconds of a clip, in order. `phrases` ends
    /// one at every pause, for cutting the film between them; else those close together are one, for captions.
    ///
    /// # Errors
    /// When the clip cannot be read, or has no sound Mobius can hear.
    pub fn stretches(&self, file: &Path, name: &str, from: f64, to: f64, phrases: bool) -> Result<Vec<(f64, f64)>, String> {
        let samples = self.samples(file, name)?;
        let (a, b) = between(&samples, from, to);
        let start = a as f64 / f64::from(RATE);
        Ok(spoken(&samples[a..b], phrases).into_iter().map(|(s, e)| (round(start + s), round(start + e))).collect())
    }

    /// `from` to `to` seconds of a clip as a 16 kHz, one-channel, 16-bit WAV.
    ///
    /// # Errors
    /// When the clip cannot be read, or has no sound Mobius can hear.
    pub fn wav(&self, file: &Path, name: &str, from: f64, to: f64) -> Result<Vec<u8>, String> {
        let samples = self.samples(file, name)?;
        let (a, b) = between(&samples, from, to);
        Ok(wav(&samples[a..b]))
    }

    /// Lets go of the sound: nothing more is asked of it.
    pub fn forget(&self) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = None;
    }
}

/// A sound file as listeners take it: one channel, 16 kHz.
fn heard(bytes: &[u8], name: &str) -> Result<Vec<i16>, String> {
    let sound = mobius_audio::hear::decode::read(bytes, name)?.sound;
    let mid: Vec<f32> = sound.left.iter().zip(&sound.right).map(|(l, r)| 0.5 * (l + r)).collect();
    Ok(mobius_audio::hear::frames::resample(&mid, sound.rate, f64::from(RATE)).iter().map(|s| (s.clamp(-1.0, 1.0) * 32_767.0) as i16).collect())
}

fn round(t: f64) -> f64 {
    (t * 100.0).round() / 100.0
}

fn between(samples: &[i16], from: f64, to: f64) -> (usize, usize) {
    let at = |t: f64| ((t.max(0.0) * f64::from(RATE)) as usize).min(samples.len());
    let a = at(from);
    (a, at(to).max(a))
}

fn wav(samples: &[i16]) -> Vec<u8> {
    let size = (samples.len() * 2) as u32;
    let mut out = Vec::with_capacity(44 + samples.len() * 2);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + size).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&RATE.to_le_bytes());
    out.extend_from_slice(&(RATE * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&size.to_le_bytes());
    for s in samples {
        out.extend_from_slice(&s.to_le_bytes());
    }
    out
}

/// Where someone may be speaking, in seconds: louder than the room, split where they pause.
fn spoken(samples: &[i16], phrases: bool) -> Vec<(f64, f64)> {
    let size = (STEP * f64::from(RATE)) as usize;
    let loud: Vec<f64> = samples
        .chunks(size)
        .map(|c| {
            let power = c.iter().map(|s| (f64::from(*s) / 32_768.0).powi(2)).sum::<f64>() / c.len() as f64;
            (10.0 * power.max(1e-10).log10()).max(-100.0)
        })
        .collect();
    if loud.is_empty() {
        return Vec::new();
    }
    let mut order = loud.clone();
    order.sort_by(f64::total_cmp);
    let part = |p: f64| order[((order.len() - 1) as f64 * p) as usize];
    let (room, voice) = (part(0.1), part(0.95));
    // Nothing anyone could hear.
    if voice < -55.0 {
        return Vec::new();
    }
    // A third of the way up from the room to the voice. With hardly any difference it is one sound all through.
    let line = if voice - room < 6.0 { room - 1.0 } else { (room + (voice - room) / 3.0).max(-55.0) };
    let mut runs: Vec<(usize, usize)> = Vec::new();
    let pause = (PAUSE / STEP) as usize;
    for (i, _) in loud.iter().enumerate().filter(|(_, l)| **l >= line) {
        match runs.last_mut() {
            Some((_, end)) if i - *end < pause => *end = i + 1,
            _ => runs.push((i, i + 1)),
        }
    }
    // A click or a knock is not a word.
    runs.retain(|(a, b)| b - a >= 6);
    let most = (LONGEST / STEP) as usize;
    let short = (SHORT / STEP) as usize;
    let mut cut: Vec<(usize, usize)> = Vec::new();
    for (mut a, b) in runs {
        while b - a > most {
            let at = (a + most / 2..a + most).min_by(|x, y| loud[*x].total_cmp(&loud[*y])).unwrap_or(a + most);
            cut.push((a, at));
            a = at;
        }
        match cut.last_mut() {
            Some((from, to)) if a > *to && a - *to < 2 * pause && b - *from <= (TOGETHER / STEP) as usize && (!phrases || b - a < short || *to - *from < short) => *to = b,
            _ => cut.push((a, b)),
        }
    }
    // A little before and after, as words begin and end softly; never into the next stretch.
    let length = samples.len() as f64 / f64::from(RATE);
    let mut out: Vec<(f64, f64)> = Vec::new();
    for (i, (a, b)) in cut.iter().enumerate() {
        let (start, end) = (*a as f64 * STEP - 0.12, *b as f64 * STEP + 0.12);
        let after = out.last().map_or(0.0, |(_, e): &(f64, f64)| *e);
        let before = cut.get(i + 1).map_or(length, |(n, _)| *n as f64 * STEP);
        out.push((start.max(after), end.min(before).min(length)));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Seconds of a voice-like tone (true) and of a quiet room (false).
    fn sound(parts: &[(bool, f64)]) -> Vec<i16> {
        let mut out = Vec::new();
        for (voice, seconds) in parts {
            for i in 0..(seconds * f64::from(RATE)) as usize {
                let tone = (i as f64 / f64::from(RATE) * 2.0 * std::f64::consts::PI * 180.0).sin();
                out.push((tone * if *voice { 9_000.0 } else { 40.0 }) as i16);
            }
        }
        out
    }

    fn near(got: &[(f64, f64)], want: &[(f64, f64)]) {
        assert_eq!(got.len(), want.len(), "{got:?}");
        for (g, w) in got.iter().zip(want) {
            assert!((g.0 - w.0).abs() < 0.05 && (g.1 - w.1).abs() < 0.05, "{got:?} is not {want:?}");
        }
    }

    #[test]
    fn a_pause_splits_and_a_breath_does_not() {
        let s = sound(&[(false, 1.0), (true, 1.0), (false, 0.2), (true, 1.0), (false, 1.5), (true, 2.0), (false, 1.0)]);
        near(&spoken(&s, false), &[(0.88, 3.32), (4.58, 6.82)]);
    }

    #[test]
    fn by_phrase_every_pause_ends_one_unless_it_is_only_a_word() {
        let s = sound(&[(false, 1.0), (true, 2.0), (false, 0.5), (true, 1.5), (false, 0.5), (true, 0.4), (false, 1.0)]);
        near(&spoken(&s, false), &[(0.88, 6.02)]);
        near(&spoken(&s, true), &[(0.88, 3.12), (3.38, 6.02)]);
    }

    #[test]
    fn a_sound_held_for_paint_is_heard_without_a_file_until_forgotten() {
        let samples = sound(&[(false, 1.0), (true, 1.0), (false, 1.0)]);
        let mut wav = Vec::new();
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&(36 + samples.len() as u32 * 2).to_le_bytes());
        wav.extend_from_slice(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
        wav.extend_from_slice(&RATE.to_le_bytes());
        wav.extend_from_slice(&(RATE * 2).to_le_bytes());
        wav.extend_from_slice(b"\x02\0\x10\0data");
        wav.extend_from_slice(&(samples.len() as u32 * 2).to_le_bytes());
        wav.extend(samples.iter().flat_map(|s| s.to_le_bytes()));
        let (held, key) = (ClipSound::default(), Path::new("paint:Talk/a1"));
        held.hold(key, "voice.wav", &wav).unwrap();
        assert!(held.holds(key) && !held.holds(Path::new("paint:Talk/a2")));
        assert_eq!(held.stretches(key, "Talk", 0.0, 3.0, true).unwrap().len(), 1);
        held.forget();
        assert!(!held.holds(key) && held.stretches(key, "Talk", 0.0, 3.0, true).is_err());
    }

    #[test]
    fn silence_and_a_click_hold_no_words() {
        assert!(spoken(&[], false).is_empty());
        assert!(spoken(&vec![0; 32_000], false).is_empty());
        assert!(spoken(&sound(&[(false, 2.0), (true, 0.06), (false, 2.0)]), false).is_empty());
    }

    #[test]
    fn someone_who_never_pauses_is_cut_and_nothing_is_lost() {
        let got = spoken(&sound(&[(true, 40.0)]), false);
        assert!(got.len() >= 4 && got.iter().all(|(a, b)| b - a <= LONGEST + 0.3), "{got:?}");
        assert!(got[0].0 < 0.01 && got.last().is_some_and(|l| l.1 > 39.9));
        assert!(got.windows(2).all(|w| (w[1].0 - w[0].1).abs() < 0.01), "{got:?}");
    }

    #[test]
    fn a_stretch_is_cut_out_as_a_recording_listening_takes() {
        let dir = std::env::temp_dir().join(format!("mobius-video-listen-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("talk.wav");
        std::fs::write(&file, wav(&sound(&[(false, 1.0), (true, 1.0), (false, 1.0)]))).unwrap();
        let clip = ClipSound::default();
        near(&clip.stretches(&file, "talk.wav", 0.0, 3.0, false).unwrap(), &[(0.88, 2.12)]);
        // Only the part of the clip the film uses, in the clip's own time.
        near(&clip.stretches(&file, "talk.wav", 1.5, 3.0, false).unwrap(), &[(1.5, 2.12)]);
        let part = clip.wav(&file, "talk.wav", 0.5, 1.5).unwrap();
        assert!(crate::sound::voice_local::is_listening_wav(&part));
        assert_eq!(part.len(), 44 + 32_000);
        clip.forget();
        assert!(clip.stretches(&dir.join("gone.wav"), "gone.wav", 0.0, 1.0, false).is_err());
        let _ = std::fs::remove_dir_all(dir);
    }
}
