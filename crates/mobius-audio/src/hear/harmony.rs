//! Key and chords from the chroma: the key is the major or minor key profile (Krumhansl and Kessler) the whole
//! sound's pitch classes correlate with best; chords are the triad templates each beat (or half second) matches
//! best, smoothed with a Viterbi pass that prefers staying on a chord, so a passing note does not read as a change.

use serde::Serialize;

use super::frames::{Frames, hop_seconds};

pub const NAMES: [&str; 12] = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MAJOR: [f64; 12] = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR: [f64; 12] = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Key {
    /// Such as "A minor".
    pub key: String,
    /// How much better it fits than the next key, 0 to 1 (under 0.1 is a guess between the two).
    pub confidence: f64,
    pub runner_up: String,
}

fn correlate(a: &[f64; 12], b: &[f64; 12]) -> f64 {
    let (ma, mb) = (a.iter().sum::<f64>() / 12.0, b.iter().sum::<f64>() / 12.0);
    let (mut num, mut da, mut db) = (0.0, 0.0, 0.0);
    for i in 0..12 {
        num += (a[i] - ma) * (b[i] - mb);
        da += (a[i] - ma).powi(2);
        db += (b[i] - mb).powi(2);
    }
    if da <= 0.0 || db <= 0.0 { 0.0 } else { num / (da * db).sqrt() }
}

/// The pitch classes over `range` of frames, weighted by how loud each frame is.
fn profile(chroma: &[[f32; 12]], level: &[f32], range: std::ops::Range<usize>) -> [f64; 12] {
    let mut sum = [0f64; 12];
    for f in range {
        let (Some(c), Some(&l)) = (chroma.get(f), level.get(f)) else { continue };
        let w = 10f64.powf(f64::from(l) / 20.0);
        for i in 0..12 {
            sum[i] += f64::from(c[i]) * w;
        }
    }
    sum
}

#[must_use]
pub fn key(frames: &Frames) -> Option<Key> {
    let p = profile(&frames.chroma, &frames.level, 0..frames.len());
    let total = p.iter().sum::<f64>();
    // A flat spread of pitch classes (speech, noise, drums alone) has no key: the strongest must stand out.
    if total <= 0.0 || p.iter().copied().fold(0.0, f64::max) / total < 0.13 {
        return None;
    }
    let mut fits: Vec<(String, f64)> = Vec::with_capacity(24);
    for tonic in 0..12 {
        let rot = |prof: &[f64; 12]| -> [f64; 12] { std::array::from_fn(|i| prof[(i + 12 - tonic) % 12]) };
        fits.push((format!("{} major", NAMES[tonic]), correlate(&p, &rot(&MAJOR))));
        fits.push((format!("{} minor", NAMES[tonic]), correlate(&p, &rot(&MINOR))));
    }
    fits.sort_by(|a, b| b.1.total_cmp(&a.1));
    let confidence = ((fits[0].1 - fits[1].1) * 5.0).clamp(0.0, 1.0);
    Some(Key { key: fits[0].0.clone(), confidence: (confidence * 100.0).round() / 100.0, runner_up: fits[1].0.clone() })
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Chord {
    pub from: f64,
    pub to: f64,
    /// Such as "Am", "F", or "N" where nothing chord-like plays.
    pub chord: String,
}

/// What a chord outside the key has to be better by: a borrowed chord still reads, a beat of passing notes doesn't
/// make one.
const OUT_OF_KEY: f64 = 0.08;
/// What a change of chord has to be better by, over all the beats it lasts.
const STAY: f64 = 0.1;

/// Which of the 24 triads belong to the key: made of its scale's notes, and in minor also the major chord on the
/// fifth. All of them where the key is unclear.
fn in_key(frames: &Frames) -> [bool; 24] {
    let Some(k) = key(frames).filter(|k| k.confidence >= 0.1) else { return [true; 24] };
    let minor = k.key.ends_with("minor");
    let tonic = NAMES.iter().position(|n| k.key.split(' ').next() == Some(*n)).unwrap_or(0);
    // The major scale these notes are in: a minor key's is three semitones up.
    let major = if minor { (tonic + 3) % 12 } else { tonic };
    std::array::from_fn(|i| {
        let (root, is_minor) = (i / 2, i % 2 == 1);
        let step = (root + 12 - major) % 12;
        if is_minor { matches!(step, 2 | 4 | 9) } else { matches!(step, 0 | 5 | 7) || (minor && step == 4) }
    })
}

/// The 24 triads, then "no chord".
fn templates() -> Vec<(String, [f64; 12])> {
    let mut out = Vec::with_capacity(25);
    for root in 0..12 {
        for (suffix, third) in [("", 4), ("m", 3)] {
            let mut t = [0f64; 12];
            t[root] = 1.0;
            t[(root + third) % 12] = 1.0;
            t[(root + 7) % 12] = 1.0;
            out.push((format!("{}{suffix}", NAMES[root]), t));
        }
    }
    out
}

/// Chords over the spans between `marks` (beat times in seconds, or evenly spaced when there are none).
#[must_use]
pub fn chords(frames: &Frames, marks: &[f64]) -> Vec<Chord> {
    let total = frames.len() as f64 * hop_seconds() + super::frames::N as f64 / super::frames::RATE;
    let marks: Vec<f64> = if marks.len() >= 4 {
        let mut m = marks.to_vec();
        m.insert(0, 0.0);
        m.push(total);
        m.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
        m
    } else {
        (0..=(total / 0.5).ceil() as usize).map(|i| (i as f64 * 0.5).min(total)).collect()
    };
    let spans: Vec<(f64, f64)> = marks.windows(2).filter(|w| w[1] > w[0]).map(|w| (w[0], w[1])).collect();
    if spans.is_empty() {
        return Vec::new();
    }
    let loud = frames.level.iter().copied().fold(f32::MIN, f32::max);
    let t = templates();
    let home = in_key(frames);
    // Each span's fit to each chord (cosine), and to no chord when it is quiet or flat.
    let fits: Vec<Vec<f64>> = spans
        .iter()
        .map(|&(a, z)| {
            let range = super::frames::Frames::at(a)..super::frames::Frames::at(z).max(super::frames::Frames::at(a) + 1).min(frames.len());
            let level = frames.level.get(range.clone()).map_or(-100.0, |l| l.iter().copied().fold(f32::MIN, f32::max));
            let p = profile(&frames.notes, &frames.level, range);
            let norm = p.iter().map(|v| v * v).sum::<f64>().sqrt();
            let mut row: Vec<f64> = t
                .iter()
                .enumerate()
                .map(|(i, (_, tpl))| if norm > 0.0 { tpl.iter().zip(&p).map(|(a, b)| a * b).sum::<f64>() / (norm * 3f64.sqrt()) - if home[i] { 0.0 } else { OUT_OF_KEY } } else { 0.0 })
                .collect();
            // Flat chroma (noise, drums) fits no triad well; nor does near silence.
            let quiet = level < loud - 35.0;
            row.push(if quiet { 1.0 } else { 0.55 });
            row
        })
        .collect();
    let states = t.len() + 1;
    let stay = STAY;
    let mut score: Vec<f64> = fits[0].clone();
    let mut back: Vec<Vec<usize>> = vec![vec![0; states]; fits.len()];
    for (i, row) in fits.iter().enumerate().skip(1) {
        let best_prev = score.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).map_or(0, |(k, _)| k);
        let mut next = vec![0.0; states];
        for s in 0..states {
            let (from, base) = if score[s] + stay >= score[best_prev] { (s, score[s] + stay) } else { (best_prev, score[best_prev]) };
            next[s] = base + row[s];
            back[i][s] = from;
        }
        score = next;
    }
    let mut s = score.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).map_or(0, |(k, _)| k);
    let mut path = vec![0; fits.len()];
    for i in (0..fits.len()).rev() {
        path[i] = s;
        s = back[i][s];
    }
    let mut out: Vec<Chord> = Vec::new();
    for (i, &s) in path.iter().enumerate() {
        let name = if s == t.len() { "N".to_owned() } else { t[s].0.clone() };
        let (a, z) = spans[i];
        match out.last_mut() {
            Some(c) if c.chord == name => c.to = z,
            _ => out.push(Chord { from: a, to: z, chord: name }),
        }
    }
    for c in &mut out {
        c.from = (c.from * 100.0).round() / 100.0;
        c.to = (c.to * 100.0).round() / 100.0;
    }
    out
}

/// The chord loop that repeats most (four chords in a row), if one repeats at least twice.
#[must_use]
pub fn progression(chords: &[Chord]) -> Option<(Vec<String>, usize)> {
    // A chord a third as long as the longest or less is more often a passing note than a step of the loop.
    let longest = chords.iter().filter(|c| c.chord != "N").map(|c| c.to - c.from).fold(0.0, f64::max);
    let mut names: Vec<&str> = chords.iter().filter(|c| c.chord != "N" && c.to - c.from > longest / 3.0).map(|c| c.chord.as_str()).collect();
    names.dedup();
    if names.len() < 8 {
        return None;
    }
    let mut counts: std::collections::HashMap<Vec<&str>, usize> = std::collections::HashMap::new();
    for w in names.windows(4) {
        *counts.entry(w.to_vec()).or_default() += 1;
    }
    counts.into_iter().filter(|(_, n)| *n >= 2).max_by(|a, b| a.1.cmp(&b.1).then_with(|| b.0.cmp(&a.0))).map(|(k, n)| (k.into_iter().map(str::to_owned).collect(), n))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hear::frames::{RATE, read, tests::tone};

    fn hz(midi: f64) -> f64 {
        440.0 * 2f64.powf((midi - 69.0) / 12.0)
    }

    /// Triads (root MIDI note, minor?) one after another, each `each` seconds, in a low and a middle octave.
    fn progression_of(chords: &[(f64, bool)], each: f64, times: usize) -> Vec<f32> {
        let mut x = Vec::new();
        for _ in 0..times {
            for &(root, minor) in chords {
                let third = if minor { 3.0 } else { 4.0 };
                x.extend(tone(&[hz(root - 12.0), hz(root), hz(root + third), hz(root + 7.0), hz(root + 12.0)], each, RATE, 0.4));
            }
        }
        x
    }

    #[test]
    fn hears_a_progression_and_its_key() {
        // C G Am F, twice: C major.
        let x = progression_of(&[(60.0, false), (67.0, false), (69.0, true), (65.0, false)], 2.0, 3);
        let f = read(&x);
        let k = key(&f).unwrap();
        assert!(k.key == "C major" || k.key == "A minor", "{k:?}");
        let c = chords(&f, &[]);
        let names: Vec<&str> = c.iter().map(|c| c.chord.as_str()).collect();
        assert_eq!(&names[..4], &["C", "G", "Am", "F"], "{c:?}");
        assert!((c[1].from - 2.0).abs() <= 0.5, "{c:?}");
        let (loop_, n) = progression(&c).unwrap();
        assert_eq!(loop_.len(), 4);
        assert!(n >= 2);
    }

    #[test]
    fn a_loud_walking_bass_does_not_make_up_chords() {
        // C G Am F at 120, held softly over a bass twice as loud that walks a new note each half second.
        let bass = [[36.0, 40.0, 43.0, 45.0], [43.0, 47.0, 50.0, 47.0], [45.0, 48.0, 52.0, 48.0], [41.0, 45.0, 48.0, 45.0]];
        let mut x = progression_of(&[(60.0, false), (55.0, false), (57.0, true), (53.0, false)], 2.0, 3);
        for (i, note) in bass.iter().flatten().cycle().take(48).enumerate() {
            let line = tone(&[hz(*note), 2.0 * hz(*note)], 0.5, RATE, 0.8);
            for (k, v) in line.iter().enumerate() {
                if let Some(s) = x.get_mut((i as f64 * 0.5 * RATE) as usize + k) {
                    *s = *s * 0.5 + v * 0.5;
                }
            }
        }
        let c = chords(&read(&x), &[]);
        let right: f64 = c
            .iter()
            .flat_map(|c| ["C", "G", "Am", "F"].iter().enumerate().flat_map(move |(k, want)| (0..3).map(move |r| (c, *want, (r * 4 + k) as f64 * 2.0))))
            .map(|(c, want, at)| if c.chord == want { (c.to.min(at + 2.0) - c.from.max(at)).max(0.0) } else { 0.0 })
            .sum();
        assert!(right / 24.0 > 0.85, "{right}: {c:?}");
        assert!(c.iter().all(|c| ["C", "Dm", "Em", "F", "G", "Am", "N"].contains(&c.chord.as_str())), "{c:?}");
    }

    #[test]
    fn a_passing_beat_is_no_part_of_the_loop() {
        let mut at = 0.0;
        let list: Vec<Chord> = [("C", 2.2), ("G", 1.7), ("Am", 0.5), ("Am", 2.0), ("F", 1.7), ("Bb", 0.5)]
            .iter()
            .cycle()
            .take(12)
            .map(|(name, long)| {
                at += long;
                Chord { from: at - long, to: at, chord: (*name).to_owned() }
            })
            .collect();
        assert_eq!(progression(&list).unwrap().0, ["C", "G", "Am", "F"]);
    }

    #[test]
    fn a_minor_key_reads_minor() {
        // Am Dm E Am, with the E major's G# giving it away.
        let x = progression_of(&[(57.0, true), (62.0, true), (64.0, false), (57.0, true)], 1.5, 3);
        let k = key(&read(&x)).unwrap();
        assert_eq!(k.key, "A minor", "{k:?}");
    }
}
