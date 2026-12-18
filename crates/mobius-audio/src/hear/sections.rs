//! Where a piece changes, and which parts come back: beat-long (or half-second) summaries of harmony and timbre,
//! compared each with each; a boundary is where the past and the future stop looking alike (Foote's novelty, a
//! checkerboard kernel along the diagonal). Parts that sound alike get the same letter, so a song reads like
//! A B A B C B. It cannot know a verse from a chorus by name; the part that returns most and loudest is marked as the
//! likely chorus or hook.

use serde::Serialize;

use super::frames::{Frames, hop_seconds};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Section {
    pub from: f64,
    pub to: f64,
    /// A, B, C...: the same letter sounds alike.
    pub label: String,
    /// Its average level against the whole piece, in dB.
    pub level_db: f64,
}

fn units(frames: &Frames, beats: &[f64]) -> Vec<(f64, f64)> {
    let total = frames.len() as f64 * hop_seconds() + super::frames::N as f64 / super::frames::RATE;
    let marks: Vec<f64> = if beats.len() >= 16 {
        let mut m = vec![0.0];
        m.extend(beats.iter().copied().filter(|&b| b > 0.05));
        m.push(total);
        m
    } else {
        (0..=(total / 0.5).ceil() as usize).map(|i| (i as f64 * 0.5).min(total)).collect()
    };
    marks.windows(2).filter(|w| w[1] - w[0] > 0.05).map(|w| (w[0], w[1])).collect()
}

fn feature(frames: &Frames, a: f64, z: f64) -> (Vec<f64>, f64) {
    let (fa, fz) = (Frames::at(a), Frames::at(z).max(Frames::at(a) + 1).min(frames.len()));
    let n = fz.saturating_sub(fa).max(1) as f64;
    let mut chroma = [0f64; 12];
    let mut timbre = [0f64; 12];
    let mut level = 0f64;
    for f in fa..fz {
        for i in 0..12 {
            chroma[i] += f64::from(frames.chroma[f][i]);
            timbre[i] += frames.bands[f][i * 4..i * 4 + 4].iter().map(|&v| f64::from(v)).sum::<f64>() / 4.0;
        }
        level += f64::from(frames.level[f]);
    }
    let mut v: Vec<f64> = chroma.iter().map(|c| c / n).collect();
    let tm: Vec<f64> = timbre.iter().map(|t| t / n).collect();
    let mean = tm.iter().sum::<f64>() / 12.0;
    // Timbre's shape (not its loudness), scaled to weigh about as much as the chroma.
    v.extend(tm.iter().map(|t| (t - mean) / 30.0));
    (v, level / n)
}

/// Sections this alike (cosine of their differences from the average) share a letter.
const SAME: f64 = 0.6;

fn cosine(a: &[f64], b: &[f64]) -> f64 {
    let (mut d, mut na, mut nb) = (0.0, 0.0, 0.0);
    for (x, y) in a.iter().zip(b) {
        d += x * y;
        na += x * x;
        nb += y * y;
    }
    if na <= 0.0 || nb <= 0.0 { 0.0 } else { d / (na * nb).sqrt() }
}

#[must_use]
pub fn find(frames: &Frames, beats: &[f64]) -> Vec<Section> {
    let spans = units(frames, beats);
    let n = spans.len();
    if n < 8 {
        return Vec::new();
    }
    let mut feats: Vec<(Vec<f64>, f64)> = spans.iter().map(|&(a, z)| feature(frames, a, z)).collect();
    // Compared as differences from the piece's own average, so what every part shares does not make all alike.
    let dims = feats[0].0.len();
    let mean: Vec<f64> = (0..dims).map(|d| feats.iter().map(|f| f.0[d]).sum::<f64>() / n as f64).collect();
    for f in &mut feats {
        for (v, m) in f.0.iter_mut().zip(&mean) {
            *v -= m;
        }
    }
    // Kernel half-width: 8 beats (two bars) or 4 seconds.
    let k = if beats.len() >= 16 { 8 } else { 8 };
    let sim = |i: usize, j: usize| cosine(&feats[i].0, &feats[j].0);
    let novelty: Vec<f64> = (0..n)
        .map(|c| {
            let mut s = 0.0;
            for i in c.saturating_sub(k)..(c + k).min(n) {
                for j in c.saturating_sub(k)..(c + k).min(n) {
                    let same_side = (i < c) == (j < c);
                    let taper = (-(((i as f64 - c as f64).powi(2) + (j as f64 - c as f64).powi(2)) / (2.0 * (k as f64 / 2.0).powi(2)))).exp();
                    s += if same_side { sim(i, j) } else { -sim(i, j) } * taper;
                }
            }
            s
        })
        .collect();
    let mean = novelty.iter().sum::<f64>() / n as f64;
    let sd = (novelty.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / n as f64).sqrt();
    let mut cuts = vec![0usize];
    for c in k..n.saturating_sub(k / 2) {
        let window = c.saturating_sub(k)..(c + k).min(n);
        let is_peak = window.clone().all(|j| novelty[j] <= novelty[c]);
        if is_peak && novelty[c] > mean + 0.5 * sd && c - cuts.last().copied().unwrap_or(0) >= k {
            cuts.push(c);
        }
    }
    cuts.push(n);
    let overall = feats.iter().map(|f| f.1).sum::<f64>() / n as f64;
    let mut sections: Vec<(usize, usize, Vec<f64>, f64)> = cuts
        .windows(2)
        .map(|w| {
            let len = (w[1] - w[0]) as f64;
            let mut mean_feat = vec![0.0; feats[0].0.len()];
            let mut level = 0.0;
            for f in &feats[w[0]..w[1]] {
                for (m, v) in mean_feat.iter_mut().zip(&f.0) {
                    *m += v / len;
                }
                level += f.1 / len;
            }
            (w[0], w[1], mean_feat, level)
        })
        .collect();
    sections.truncate(30);
    // Letters: a section takes an earlier one's letter when it sounds alike.
    let mut labels: Vec<usize> = Vec::new();
    let mut letters = 0usize;
    for i in 0..sections.len() {
        let same = (0..i).filter(|&j| cosine(&sections[i].2, &sections[j].2) > SAME).max_by(|&a, &b| cosine(&sections[i].2, &sections[a].2).total_cmp(&cosine(&sections[i].2, &sections[b].2)));
        labels.push(match same {
            Some(j) => labels[j],
            None => {
                letters += 1;
                letters - 1
            }
        });
    }
    let mut out: Vec<Section> = Vec::new();
    for ((a, z, _, level), l) in sections.iter().zip(labels) {
        let label = char::from(b'A' + (l % 26) as u8).to_string();
        let to = (spans[z - 1].1 * 100.0).round() / 100.0;
        let level_db = ((level - overall) * 10.0).round() / 10.0;
        // Two in a row that sound alike are one.
        match out.last_mut() {
            Some(last) if last.label == label => {
                let (w0, w1) = (last.to - last.from, to - last.to);
                last.level_db = ((last.level_db * w0 + level_db * w1) / (w0 + w1).max(1e-9) * 10.0).round() / 10.0;
                last.to = to;
            }
            _ => out.push(Section { from: (spans[*a].0 * 100.0).round() / 100.0, to, label, level_db }),
        }
    }
    // Letters again in order of first appearance, after merging.
    let mut seen: Vec<String> = Vec::new();
    for s in &mut out {
        let i = seen.iter().position(|l| *l == s.label).unwrap_or_else(|| {
            seen.push(s.label.clone());
            seen.len() - 1
        });
        s.label = char::from(b'A' + (i % 26) as u8).to_string();
    }
    out
}

/// The letter that comes back most, loudest on ties: the likely chorus or hook.
#[must_use]
pub fn likely_chorus(sections: &[Section]) -> Option<String> {
    let mut by: std::collections::BTreeMap<&str, (usize, f64)> = std::collections::BTreeMap::new();
    for s in sections {
        let e = by.entry(&s.label).or_insert((0, 0.0));
        e.0 += 1;
        e.1 += s.level_db;
    }
    by.into_iter().filter(|(_, (n, _))| *n >= 2).max_by(|a, b| a.1.0.cmp(&b.1.0).then(a.1.1.total_cmp(&b.1.1))).map(|(l, _)| l.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hear::frames::{RATE, read, tests::tone};

    #[test]
    fn a_b_a_reads_as_two_letters() {
        // Eight seconds of a low A minor chord, eight of a bright high C major, then the first again.
        let a = tone(&[110.0, 220.0, 261.6, 329.6], 8.0, RATE, 0.3);
        let b = tone(&[523.3, 659.3, 784.0, 1046.5, 2093.0], 8.0, RATE, 0.5);
        let x: Vec<f32> = a.iter().chain(&b).chain(&a).copied().collect();
        let s = find(&read(&x), &[]);
        assert_eq!(s.len(), 3, "{s:?}");
        assert_eq!(s[0].label, s[2].label);
        assert_ne!(s[0].label, s[1].label);
        assert!((s[1].from - 8.0).abs() < 1.0, "{s:?}");
        assert!(s[1].level_db > s[0].level_db);
        assert_eq!(likely_chorus(&s).as_deref(), Some(s[0].label.as_str()));
    }
}
