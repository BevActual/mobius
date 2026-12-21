//! The voice box: how Mobius's voice is tuned, on top of whose voice it is. Each knob is optional and 0 (or absent)
//! leaves the voice as Nano made it.
//!
//! - `expressive` (0-1): how freely Nano draws its delivery. 0.4 is the default (temperature 0.5, see
//!   `nano::TEMPERATURE`); lower is steadier and plainer, higher livelier and riskier.
//! - `blend`: another voice and how much of it (0-1), mixed into the voice's timbre (Nano's voice print).
//! - `pitch` (semitones, -6 to 6), `warmth` (-1 brighter to 1 warmer), `breath` (0-1): done here on the sound.

use serde::Deserialize;

#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
pub struct Tune {
    #[serde(default)]
    pub pitch: f32,
    #[serde(default)]
    pub warmth: f32,
    #[serde(default)]
    pub breath: f32,
    #[serde(default)]
    pub expressive: Option<f32>,
    /// Another voice (a recording or `.nanovoice`), and how much of it.
    #[serde(default)]
    pub blend: Option<Blend>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Blend {
    pub with: String,
    #[serde(default = "half")]
    pub amount: f32,
}

fn half() -> f32 {
    0.5
}

/// The expressiveness when none is set: Nano's drawing temperature 0.5.
pub const EXPRESSIVE: f32 = 0.4;

impl Tune {
    /// Nano's drawing temperature for this tune: 0.25 at 0, 0.5 at the default, 0.85 at 1.
    #[must_use]
    pub fn temperature(&self) -> f64 {
        let e = f64::from(self.expressive.filter(|e| e.is_finite()).unwrap_or(EXPRESSIVE).clamp(0.0, 1.0));
        if e <= f64::from(EXPRESSIVE) { 0.25 + 0.25 * e / f64::from(EXPRESSIVE) } else { 0.5 + 0.35 * (e - f64::from(EXPRESSIVE)) / (1.0 - f64::from(EXPRESSIVE)) }
    }

    /// The sound, shaped by the knobs done on it (pitch, warmth, breath).
    #[must_use]
    pub fn shape(&self, samples: &[f32], sample_rate: i32) -> Vec<f32> {
        let mut out = samples.to_vec();
        let pitch = if self.pitch.is_finite() { self.pitch.clamp(-6.0, 6.0) } else { 0.0 };
        if pitch.abs() > 0.05 {
            out = shift(&out, pitch, sample_rate);
        }
        let warmth = if self.warmth.is_finite() { self.warmth.clamp(-1.0, 1.0) } else { 0.0 };
        if warmth.abs() > 0.01 {
            out = tilt(&out, warmth, sample_rate);
        }
        let breath = if self.breath.is_finite() { self.breath.clamp(0.0, 1.0) } else { 0.0 };
        if breath > 0.01 {
            out = breathe(&out, breath, sample_rate);
        }
        out
    }
}

/// Up or down `semitones`, keeping the length: stretched, then resampled back (formants move with it, so beyond a
/// few semitones it starts to sound like another, smaller or larger, person).
fn shift(samples: &[f32], semitones: f32, sample_rate: i32) -> Vec<f32> {
    let factor = 2f32.powf(semitones / 12.0);
    let longer = crate::tags::stretch(samples, 1.0 / factor, sample_rate);
    #[allow(clippy::cast_precision_loss, clippy::cast_sign_loss, clippy::cast_possible_truncation)]
    let n = (longer.len() as f32 / factor) as usize;
    (0..n)
        .map(|i| {
            #[allow(clippy::cast_precision_loss)]
            let at = i as f32 * factor;
            #[allow(clippy::cast_sign_loss, clippy::cast_possible_truncation)]
            let k = at as usize;
            let t = at - k as f32;
            let a = longer.get(k).copied().unwrap_or(0.0);
            let b = longer.get(k + 1).copied().unwrap_or(a);
            a + (b - a) * t
        })
        .collect()
}

/// A gentle tilt around 1 kHz: warmer lifts the lows and softens the highs, brighter the other way, up to 6 dB.
fn tilt(samples: &[f32], warmth: f32, sample_rate: i32) -> Vec<f32> {
    #[allow(clippy::cast_precision_loss)]
    let a = (-2.0 * std::f32::consts::PI * 1000.0 / sample_rate as f32).exp();
    let low_gain = 10f32.powf(3.0 * warmth / 20.0);
    let high_gain = 10f32.powf(-3.0 * warmth / 20.0);
    let mut low = 0.0f32;
    let out: Vec<f32> = samples
        .iter()
        .map(|s| {
            low = (1.0 - a) * s + a * low;
            low * low_gain + (s - low) * high_gain
        })
        .collect();
    level_like(samples, out)
}

/// Air on the voice: soft noise, shaped like a breath (above 2 kHz) and following the voice's own loudness.
fn breathe(samples: &[f32], amount: f32, sample_rate: i32) -> Vec<f32> {
    #[allow(clippy::cast_precision_loss)]
    let a = (-2.0 * std::f32::consts::PI * 2000.0 / sample_rate as f32).exp();
    #[allow(clippy::cast_precision_loss)]
    let follow = (-1.0 / (0.01 * sample_rate as f32)).exp();
    let (mut envelope, mut low, mut seed) = (0.0f32, 0.0f32, 0x9e37_79b9_u32);
    samples
        .iter()
        .map(|s| {
            envelope = envelope.mul_add(follow, s.abs() * (1.0 - follow));
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            #[allow(clippy::cast_precision_loss)]
            let noise = (seed as f32 / u32::MAX as f32) * 2.0 - 1.0;
            low = (1.0 - a) * noise + a * low;
            s * (1.0 - 0.3 * amount) + (noise - low) * envelope * 1.2 * amount
        })
        .collect()
}

/// `out` at the loudness (RMS) of `like`.
fn level_like(like: &[f32], mut out: Vec<f32>) -> Vec<f32> {
    let rms = |v: &[f32]| (v.iter().map(|s| s * s).sum::<f32>() / v.len().max(1) as f32).sqrt();
    let (want, got) = (rms(like), rms(&out));
    if got > 1e-6 {
        let g = want / got;
        out.iter_mut().for_each(|s| *s = (*s * g).clamp(-1.0, 1.0));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(hz: f32) -> Vec<f32> {
        (0..48_000).map(|i| (2.0 * std::f32::consts::PI * hz * i as f32 / 24_000.0).sin() * 0.4).collect()
    }

    fn hz(v: &[f32]) -> f32 {
        let mid = &v[2400..v.len() - 2400];
        mid.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count() as f32 / (mid.len() as f32 / 24_000.0)
    }

    #[test]
    fn untouched_knobs_leave_the_sound_alone() {
        let t = tone(200.0);
        assert_eq!(Tune::default().shape(&t, 24_000), t);
        assert!((Tune::default().temperature() - 0.5).abs() < 1e-9);
        assert!(Tune { expressive: Some(0.0), ..Tune::default() }.temperature() < Tune { expressive: Some(1.0), ..Tune::default() }.temperature());
    }

    #[test]
    fn pitch_moves_by_semitones_and_keeps_the_length() {
        let t = tone(200.0);
        let up = Tune { pitch: 3.0, ..Tune::default() }.shape(&t, 24_000);
        assert!((up.len() as f32 - t.len() as f32).abs() < 0.03 * t.len() as f32, "{}", up.len());
        let want = 200.0 * 2f32.powf(3.0 / 12.0);
        assert!((hz(&up) - want).abs() < 6.0, "{} vs {want}", hz(&up));
    }

    #[test]
    fn warmth_keeps_the_loudness_and_breath_adds_air() {
        let t = tone(3000.0);
        let warm = Tune { warmth: 1.0, ..Tune::default() }.shape(&t, 24_000);
        let rms = |v: &[f32]| (v.iter().map(|s| s * s).sum::<f32>() / v.len() as f32).sqrt();
        assert!((rms(&warm) - rms(&t)).abs() < 0.01);
        let airy = Tune { breath: 1.0, ..Tune::default() }.shape(&t, 24_000);
        assert_ne!(airy, t);
        assert!(airy.iter().all(|s| s.abs() <= 1.0));
    }
}
