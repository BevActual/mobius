//! Tags in a line Mobius reads aloud, in square brackets. Nano reads its own nineteen itself (`[laugh]`, `[sigh]`,
//! `[whispering]`, `[happy]`, …, see `NANO`); this adds the rest:
//!
//! - Timing and loudness, done here on the sound: `[pause]`, `[short pause]`, `[long pause]`, `[slow]`, `[fast]`,
//!   `[quiet]`, `[loud]`, and `[normal]` to end them. Each lasts until the next one or the end of the line.
//! - Other words for Nano's tags, so a tag that reads naturally does something: `[laughs]`, `[excited]`, `[whispers]`,
//!   `[scared]`, `[annoyed]`, … (see `ALIASES`).
//!
//! A tag that is neither is dropped rather than read out as a word.

/// Nano's own tags, as its tokenizer has them.
pub const NANO: [&str; 19] = [
    "angry", "fear", "surprised", "whispering", "advertisement", "dramatic", "narration", "crying", "happy", "sarcastic", "clear throat", "sigh", "shush", "cough", "groan", "sniff", "gasp", "chuckle", "laugh",
];

/// Other words for Nano's tags: (what may be written, Nano's tag).
pub const ALIASES: &[(&str, &str)] = &[
    ("laughs", "laugh"), ("laughing", "laugh"), ("giggle", "chuckle"), ("giggles", "chuckle"), ("chuckles", "chuckle"),
    ("sighs", "sigh"), ("gasps", "gasp"), ("coughs", "cough"), ("groans", "groan"), ("sniffs", "sniff"), ("sniffle", "sniff"),
    ("clears throat", "clear throat"), ("whisper", "whispering"), ("whispers", "whispering"), ("softly", "whispering"),
    ("excited", "happy"), ("cheerful", "happy"), ("joyful", "happy"), ("warm", "happy"),
    ("scared", "fear"), ("afraid", "fear"), ("nervous", "fear"), ("worried", "fear"),
    ("mad", "angry"), ("annoyed", "angry"), ("frustrated", "angry"), ("shocked", "surprised"), ("amazed", "surprised"),
    ("sad", "crying"), ("sobbing", "crying"), ("tearful", "crying"), ("sarcastically", "sarcastic"), ("dramatically", "dramatic"),
    ("hush", "shush"), ("shh", "shush"),
];

/// How a stretch of a line is delivered.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Manner {
    /// Speaking rate: 1 as Nano reads it, 0.8 `[slow]`, 1.2 `[fast]`.
    pub rate: f32,
    /// Loudness: 1, 0.5 `[quiet]`, 1.5 `[loud]`.
    pub gain: f32,
}

impl Default for Manner {
    fn default() -> Self {
        Manner { rate: 1.0, gain: 1.0 }
    }
}

/// A line, cut where its delivery changes.
#[derive(Debug, Clone, PartialEq)]
pub enum Piece {
    /// Words for Nano, with its own tags left in.
    Say(String, Manner),
    /// Silence, in seconds.
    Rest(f32),
}

/// The seconds of silence a pause tag asks for.
#[must_use]
pub fn pause(tag: &str) -> Option<f32> {
    match tag {
        "pause" => Some(0.5),
        "short pause" | "beat" => Some(0.25),
        "long pause" => Some(1.2),
        _ => None,
    }
}

/// The line as pieces: words with Nano's tags (aliases put in its words), silences, and changes of manner.
#[must_use]
pub fn plan(text: &str) -> Vec<Piece> {
    let mut out = Vec::new();
    let mut manner = Manner::default();
    let mut words = String::new();
    let mut rest = text;
    let flush = |words: &mut String, manner: Manner, out: &mut Vec<Piece>| {
        let said = words.split_whitespace().collect::<Vec<_>>().join(" ");
        if said.chars().any(char::is_alphanumeric) {
            out.push(Piece::Say(said, manner));
        }
        words.clear();
    };
    while let Some(open) = rest.find('[') {
        let Some(close) = rest[open..].find(']').map(|c| open + c) else { break };
        words.push_str(&rest[..open]);
        let tag = rest[open + 1..close].trim().to_lowercase();
        let tag = tag.split_whitespace().collect::<Vec<_>>().join(" ");
        rest = &rest[close + 1..];
        let pause = pause(&tag);
        let changed = match tag.as_str() {
            "slow" | "slowly" => Some(Manner { rate: 0.8, ..manner }),
            "fast" | "quickly" => Some(Manner { rate: 1.2, ..manner }),
            "quiet" | "quietly" => Some(Manner { gain: 0.5, ..manner }),
            "loud" | "loudly" => Some(Manner { gain: 1.5, ..manner }),
            "normal" => Some(Manner::default()),
            _ => None,
        };
        if let Some(seconds) = pause {
            flush(&mut words, manner, &mut out);
            out.push(Piece::Rest(seconds));
        } else if let Some(next) = changed {
            if next != manner {
                flush(&mut words, manner, &mut out);
                manner = next;
            }
        } else if let Some(nano) = NANO.iter().find(|t| **t == tag).copied().or_else(|| ALIASES.iter().find(|(a, _)| *a == tag).map(|(_, t)| *t)) {
            words.push('[');
            words.push_str(nano);
            words.push(']');
        } else {
            words.push(' ');
        }
    }
    words.push_str(rest);
    flush(&mut words, manner, &mut out);
    out
}

/// Changes the speaking rate of `samples` without changing the pitch (WSOLA: overlapping 40 ms windows, each placed
/// where it best continues the last). `rate` above 1 is faster.
#[must_use]
pub fn stretch(samples: &[f32], rate: f32, sample_rate: i32) -> Vec<f32> {
    let rate = if rate.is_finite() { rate.clamp(0.5, 2.0) } else { 1.0 };
    let sr = usize::try_from(sample_rate).unwrap_or(24_000);
    let window = sr / 25;
    let hop = window / 2;
    let search = sr / 100;
    if (rate - 1.0).abs() < 0.01 || samples.len() < window * 2 {
        return samples.to_vec();
    }
    let fade: Vec<f32> = (0..window).map(|i| (std::f32::consts::PI * i as f32 / window as f32).sin().powi(2)).collect();
    #[allow(clippy::cast_sign_loss, clippy::cast_possible_truncation, clippy::cast_precision_loss)]
    let length = (samples.len() as f32 / rate) as usize;
    let mut out = vec![0.0f32; length + window];
    let mut weight = vec![0.0f32; length + window];
    let mut taken = 0usize;
    let mut at = 0usize;
    while at + window <= out.len() {
        #[allow(clippy::cast_sign_loss, clippy::cast_possible_truncation, clippy::cast_precision_loss)]
        let ideal = (at as f32 * rate) as usize;
        if ideal + window + search >= samples.len() {
            break;
        }
        // The natural continuation of the last window, matched against candidates near where this one belongs.
        let from = if at == 0 {
            ideal
        } else {
            let follow = &samples[(taken + hop).min(samples.len() - window)..][..window / 2];
            let lo = ideal.saturating_sub(search);
            (lo..=ideal + search)
                .max_by(|a, b| {
                    let score = |s: usize| follow.iter().zip(&samples[s..]).map(|(x, y)| x * y).sum::<f32>();
                    score(*a).total_cmp(&score(*b))
                })
                .unwrap_or(ideal)
        };
        for i in 0..window {
            out[at + i] += samples[from + i] * fade[i];
            weight[at + i] += fade[i];
        }
        taken = from;
        at += hop;
    }
    out.iter().zip(&weight).take(length.min(at + hop)).map(|(s, w)| if *w > 1e-3 { s / w } else { *s }).collect()
}

/// Louder or quieter by `gain`, with a soft limit so louder never clips.
#[must_use]
pub fn loudness(samples: &[f32], gain: f32) -> Vec<f32> {
    if (gain - 1.0).abs() < 0.01 {
        return samples.to_vec();
    }
    samples.iter().map(|s| if gain > 1.0 { (s * gain).tanh() } else { s * gain }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nano_tags_stay_aliases_become_them_and_unknown_ones_go() {
        assert_eq!(plan("Okay [laughs] that's it [Sigh]. [mumbles] Done."), [Piece::Say("Okay [laugh] that's it [sigh]. Done.".into(), Manner::default())]);
        assert_eq!(plan("[excited] We won!"), [Piece::Say("[happy] We won!".into(), Manner::default())]);
        assert_eq!(plan("Hi [ unfinished"), [Piece::Say("Hi [ unfinished".into(), Manner::default())]);
    }

    #[test]
    fn pauses_and_manners_cut_the_line_where_they_change() {
        let slow = Manner { rate: 0.8, gain: 1.0 };
        assert_eq!(
            plan("Well [long pause] I think [slow] it is fine [normal] really. [pause]"),
            [Piece::Say("Well".into(), Manner::default()), Piece::Rest(1.2), Piece::Say("I think".into(), Manner::default()), Piece::Say("it is fine".into(), slow), Piece::Say("really.".into(), Manner::default()), Piece::Rest(0.5)]
        );
        assert_eq!(plan("[quiet] [quiet] shh"), [Piece::Say("shh".into(), Manner { rate: 1.0, gain: 0.5 })]);
    }

    #[test]
    fn stretching_keeps_the_pitch_and_changes_the_length() {
        let sr = 24_000;
        let tone: Vec<f32> = (0..sr * 2).map(|i| (2.0 * std::f32::consts::PI * 220.0 * i as f32 / sr as f32).sin() * 0.5).collect();
        for rate in [0.8f32, 1.25] {
            let out = stretch(&tone, rate, sr);
            let want = tone.len() as f32 / rate;
            assert!((out.len() as f32 - want).abs() < want * 0.05, "{rate}: {} vs {want}", out.len());
            // Pitch: zero crossings a second stay those of 220 Hz.
            let mid = &out[2400..out.len() - 2400];
            let crossings = mid.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count() as f32 / (mid.len() as f32 / sr as f32);
            assert!((crossings - 220.0).abs() < 6.0, "{rate}: {crossings} Hz");
        }
        assert_eq!(stretch(&tone, 1.0, sr).len(), tone.len());
    }

    #[test]
    fn louder_never_clips_and_quieter_is_quieter() {
        let s = [0.9f32, -0.95, 0.2];
        assert!(loudness(&s, 1.5).iter().all(|v| v.abs() < 1.0));
        assert!(loudness(&s, 0.5).iter().zip(&s).all(|(q, o)| q.abs() < o.abs()));
    }
}
