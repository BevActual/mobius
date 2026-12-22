//! The voice box: how Mobius's voice is tuned, on top of whose voice it is. Each knob is optional and 0 (or absent)
//! leaves the voice as Nano made it.
//!
//! - `expressive` (0-1): how freely Nano draws its delivery. 0.4 is the default (temperature 0.5, see
//!   `nano::TEMPERATURE`); lower is steadier and plainer, higher livelier and riskier.
//! - `mood`: a recording of the same voice in a mood; Nano takes its delivery (pace, energy, melody) and keeps the
//!   voice's own print, so it is still the same person.
//! - `blend`: another voice and how much of it (0-1), mixed into the voice's timbre (Nano's voice print).
//! - `pitch` (semitones, -12 to 12), `warmth` (-1 brighter to 1 warmer), `breath` (0-1), `pauses` (-1 tight to 1
//!   relaxed: the silences between phrases, half to twice as long), `room` (0 close to 1 across a room) and
//!   `presence` (0 as made to 1 broadcast: even loudness, fuller lows), `range` (-1 flat to 1 animated: how far the
//!   pitch moves around its middle) and `size` (-1 smaller to 1 bigger: the voice's formants, as a smaller or larger
//!   person, at the same pitch): done here on the sound. Range and size are TD-PSOLA, which moves pitch and keeps
//!   formants.
//! - The character effects, each 0-1 and done on the sound: `layers` (deeper voices under it), `robot` (spoken by a
//!   buzz at one pitch), `mask` (speaking inside a helmet), `radio` (a narrow, gritty line), `echo` (a great hall) and
//!   `breathing` (a mask's breath before the words). A masked villain is a low pitch, some layers, the mask and
//!   the breathing.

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
    pub pauses: f32,
    #[serde(default)]
    pub range: f32,
    #[serde(default)]
    pub size: f32,
    #[serde(default)]
    pub room: f32,
    #[serde(default)]
    pub presence: f32,
    #[serde(default)]
    pub layers: f32,
    #[serde(default)]
    pub robot: f32,
    #[serde(default)]
    pub mask: f32,
    #[serde(default)]
    pub radio: f32,
    #[serde(default)]
    pub echo: f32,
    #[serde(default)]
    pub breathing: f32,
    #[serde(default)]
    pub expressive: Option<f32>,
    /// A mood: a recording (or `.nanovoice`) of the same voice speaking calm, excited, friendly, serious…, whose
    /// delivery Nano follows while the voice stays the voice's own.
    #[serde(default)]
    pub mood: Option<String>,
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
        let unit = |v: f32| if v.is_finite() { v.clamp(-1.0, 1.0) } else { 0.0 };
        let (range, size) = (unit(self.range), unit(self.size));
        if range.abs() > 0.01 || size.abs() > 0.01 {
            out = reshape(&out, range, size, sample_rate);
        }
        let pitch = if self.pitch.is_finite() { self.pitch.clamp(-12.0, 12.0) } else { 0.0 };
        if pitch.abs() > 0.05 {
            out = shift(&out, pitch, sample_rate);
        }
        let warmth = if self.warmth.is_finite() { self.warmth.clamp(-1.0, 1.0) } else { 0.0 };
        if warmth.abs() > 0.01 {
            out = tilt(&out, warmth, sample_rate);
        }
        let knob = |v: f32, lo: f32| if v.is_finite() { v.clamp(lo, 1.0) } else { 0.0 };
        let pauses = knob(self.pauses, -1.0);
        if pauses.abs() > 0.01 {
            out = pace_pauses(&out, 2f32.powf(pauses), sample_rate);
        }
        let breath = knob(self.breath, 0.0);
        if breath > 0.01 {
            out = breathe(&out, breath, sample_rate);
        }
        let layers = knob(self.layers, 0.0);
        if layers > 0.01 {
            out = layered(&out, layers, sample_rate);
        }
        let robot = knob(self.robot, 0.0);
        if robot > 0.01 {
            out = robotic(&out, robot, sample_rate);
        }
        let mask = knob(self.mask, 0.0);
        if mask > 0.01 {
            out = masked(&out, mask, sample_rate);
        }
        let radio = knob(self.radio, 0.0);
        if radio > 0.01 {
            out = over_radio(&out, radio, sample_rate);
        }
        let presence = knob(self.presence, 0.0);
        if presence > 0.01 {
            out = broadcast(&out, presence, sample_rate);
        }
        let room = knob(self.room, 0.0);
        if room > 0.01 {
            out = in_a_room(&out, room, sample_rate);
        }
        let breathing = knob(self.breathing, 0.0);
        if breathing > 0.01 {
            out = after_a_breath(&out, breathing, sample_rate);
        }
        let echo = knob(self.echo, 0.0);
        if echo > 0.01 {
            out = in_a_hall(&out, echo, sample_rate);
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

/// The pitch every 10 ms (0 where there is none: silence, breath, s and f), by normalised autocorrelation between
/// 70 and 400 Hz.
fn pitch_track(samples: &[f32], sample_rate: i32) -> (usize, Vec<f32>) {
    let sr = usize::try_from(sample_rate).unwrap_or(24_000);
    let hop = sr / 100;
    let window = sr / 25;
    let (shortest, longest) = (sr / 400, sr / 70);
    let loudest = samples.iter().fold(0.0f32, |m, s| m.max(s.abs()));
    let mut f0 = Vec::new();
    let mut at = 0;
    while at + window + longest <= samples.len() {
        let a = &samples[at..at + window];
        let energy: f32 = a.iter().map(|x| x * x).sum();
        let mut best = (0.0f32, 0usize);
        if energy / window as f32 > (loudest * 0.03).powi(2) {
            let scores: Vec<f32> = (shortest..=longest)
                .map(|lag| {
                    let b = &samples[at + lag..at + lag + window];
                    let (mut ab, mut bb) = (0.0f32, 0.0f32);
                    for (x, y) in a.iter().zip(b) {
                        ab += x * y;
                        bb += y * y;
                    }
                    ab / (energy * bb).sqrt().max(1e-9)
                })
                .collect();
            let top = scores.iter().copied().fold(0.0f32, f32::max);
            // The shortest lag nearly as good as the best, at a local peak: the period, not a multiple of it.
            if let Some(n) = (1..scores.len().saturating_sub(1)).find(|n| scores[*n] >= top * 0.9 && scores[*n] >= scores[n - 1] && scores[*n] >= scores[n + 1]) {
                best = (scores[n], shortest + n);
            }
        }
        #[allow(clippy::cast_precision_loss)]
        f0.push(if best.0 > 0.6 { sr as f32 / best.1 as f32 } else { 0.0 });
        at += hop;
    }
    (hop, f0)
}

/// Pitch range and size, by TD-PSOLA: two-period grains cut at each pitch period and laid down again at new spacing.
/// Range scales how far each moment's pitch sits from the voice's middle; size first resamples (moving formants and
/// pitch together), then puts pitch and length back with the grains, which leave formants where they are.
fn reshape(samples: &[f32], range: f32, size: f32, sample_rate: i32) -> Vec<f32> {
    // Bigger is lower formants: up to about 12% either way, beyond which it stops sounding like one person.
    let formants = 2f32.powf(-size * 0.18);
    let source: Vec<f32> = if (formants - 1.0).abs() > 1e-3 {
        #[allow(clippy::cast_precision_loss, clippy::cast_sign_loss, clippy::cast_possible_truncation)]
        let n = (samples.len() as f32 / formants) as usize;
        (0..n)
            .map(|i| {
                #[allow(clippy::cast_precision_loss)]
                let at = i as f32 * formants;
                #[allow(clippy::cast_sign_loss, clippy::cast_possible_truncation)]
                let k = at as usize;
                let t = at - k as f32;
                let a = samples.get(k).copied().unwrap_or(0.0);
                a + (samples.get(k + 1).copied().unwrap_or(a) - a) * t
            })
            .collect()
    } else {
        samples.to_vec()
    };
    let (hop, f0) = pitch_track(&source, sample_rate);
    let mut voiced: Vec<f32> = f0.iter().copied().filter(|f| *f > 0.0).collect();
    if voiced.len() < 10 {
        return samples.to_vec();
    }
    voiced.sort_by(f32::total_cmp);
    let middle = voiced[voiced.len() / 2];
    // How far pitch moves from the middle: flat (-1) keeps 30% of it, animated (1) 180%.
    let spread = if range < 0.0 { 1.0 + 0.7 * range } else { 1.0 + 0.8 * range };
    let pitch_at = |pos: usize| f0.get(pos / hop).copied().unwrap_or(0.0);
    // Analysis marks: one per period where voiced (at the period's peak), every 10 ms where not.
    let mut marks: Vec<(usize, usize, f32)> = Vec::new();
    let mut pos = 0usize;
    while pos < source.len() {
        let f = pitch_at(pos);
        #[allow(clippy::cast_precision_loss, clippy::cast_sign_loss, clippy::cast_possible_truncation)]
        let period = if f > 0.0 { (sample_rate as f32 / f) as usize } else { hop };
        let peak = if f > 0.0 {
            let lo = pos.saturating_sub(period / 4);
            let hi = (pos + period / 4).min(source.len() - 1);
            (lo..=hi).max_by(|a, b| source[*a].total_cmp(&source[*b])).unwrap_or(pos)
        } else {
            pos
        };
        let peak = peak.max(marks.last().map_or(0, |m| m.0 + 1));
        marks.push((peak, period.max(1), f));
        pos = peak + period.max(1);
    }
    let length = samples.len();
    let mut out = vec![0.0f32; length + 2 * sample_rate as usize / 70];
    let mut weight = vec![0.0f32; out.len()];
    let time = source.len() as f32 / length as f32;
    let mut t = 0usize;
    let mut i = 0usize;
    while t < length {
        #[allow(clippy::cast_precision_loss, clippy::cast_sign_loss, clippy::cast_possible_truncation)]
        let want = (t as f32 * time) as usize;
        while i + 1 < marks.len() && marks[i + 1].0 <= want {
            i += 1;
        }
        let (m, period, f) = marks[i];
        // The new pitch: the moment's distance from the middle scaled by the spread, and the size's resample undone.
        let target = if f > 0.0 { middle * (f / middle).powf(spread) / formants } else { 0.0 };
        #[allow(clippy::cast_precision_loss, clippy::cast_sign_loss, clippy::cast_possible_truncation)]
        let step = if target > 0.0 { (sample_rate as f32 / target) as usize } else { period };
        for k in 0..2 * period {
            let (Some(src), Some(dst)) = ((m + k).checked_sub(period), (t + k).checked_sub(period)) else { continue };
            if src >= source.len() || dst >= out.len() {
                continue;
            }
            #[allow(clippy::cast_precision_loss)]
            let w = 0.5 - 0.5 * (std::f32::consts::PI * k as f32 / period as f32).cos();
            out[dst] += source[src] * w;
            weight[dst] += w;
        }
        t += step.max(1);
    }
    let shaped: Vec<f32> = out.iter().zip(&weight).take(length).map(|(s, w)| if *w > 0.1 { s / w } else { *s }).collect();
    level_like(samples, shaped)
}

/// Each silence between phrases (quieter than -40 dB of the loudest stretch, at least 120 ms) made `factor` times as
/// long; its edges (40 ms each side) are kept, so words are never cut.
fn pace_pauses(samples: &[f32], factor: f32, sample_rate: i32) -> Vec<f32> {
    let frame = usize::try_from(sample_rate).unwrap_or(24_000) / 100;
    if samples.len() < frame * 4 {
        return samples.to_vec();
    }
    let rms: Vec<f32> = samples.chunks(frame).map(|c| (c.iter().map(|s| s * s).sum::<f32>() / c.len() as f32).sqrt()).collect();
    let loudest = rms.iter().copied().fold(0.0f32, f32::max);
    let quiet = loudest * 0.01;
    let mut out = Vec::with_capacity(samples.len());
    let mut i = 0;
    while i < rms.len() {
        if rms[i] >= quiet {
            out.extend_from_slice(&samples[i * frame..((i + 1) * frame).min(samples.len())]);
            i += 1;
            continue;
        }
        let start = i;
        while i < rms.len() && rms[i] < quiet {
            i += 1;
        }
        let gap = &samples[start * frame..(i * frame).min(samples.len())];
        // A gap at the very start or end, or too short to be a pause, stays as it is.
        if start == 0 || i == rms.len() || i - start < 12 {
            out.extend_from_slice(gap);
            continue;
        }
        let edge = 4 * frame;
        let middle = &gap[edge..gap.len() - edge];
        out.extend_from_slice(&gap[..edge]);
        #[allow(clippy::cast_precision_loss, clippy::cast_sign_loss, clippy::cast_possible_truncation)]
        let want = (middle.len() as f32 * factor) as usize;
        if want <= middle.len() {
            out.extend_from_slice(&middle[..want]);
        } else {
            out.extend_from_slice(middle);
            out.extend(std::iter::repeat_n(0.0, want - middle.len()));
        }
        out.extend_from_slice(&gap[gap.len() - edge..]);
    }
    out
}

/// A broadcast voice: fuller lows (up to +3 dB below 250 Hz) and gentle compression (up to 4:1 above -24 dB), back at
/// the loudness it had.
fn broadcast(samples: &[f32], amount: f32, sample_rate: i32) -> Vec<f32> {
    #[allow(clippy::cast_precision_loss)]
    let sr = sample_rate as f32;
    let a = (-2.0 * std::f32::consts::PI * 250.0 / sr).exp();
    let lift = 10f32.powf(3.0 * amount / 20.0) - 1.0;
    let (attack, release) = ((-1.0 / (0.005 * sr)).exp(), (-1.0 / (0.08 * sr)).exp());
    let threshold = 10f32.powf(-24.0 / 20.0);
    let ratio = 1.0 + 3.0 * amount;
    let (mut low, mut level) = (0.0f32, 0.0f32);
    let out: Vec<f32> = samples
        .iter()
        .map(|s| {
            low = (1.0 - a) * s + a * low;
            let x = s + low * lift;
            let k = if x.abs() > level { attack } else { release };
            level = k * level + (1.0 - k) * x.abs();
            let gain = if level > threshold { (threshold * (level / threshold).powf(1.0 / ratio)) / level } else { 1.0 };
            x * gain
        })
        .collect();
    level_like(samples, out)
}

/// The voice in a small room: early reflections and a short tail (four combs and two all-passes, about 0.4 s at
/// most), mixed in up to a third.
fn in_a_room(samples: &[f32], amount: f32, sample_rate: i32) -> Vec<f32> {
    #[allow(clippy::cast_precision_loss)]
    let ms = |m: f32| ((m / 1000.0) * sample_rate as f32) as usize;
    let tail = ms(400.0);
    let mut input = samples.to_vec();
    input.extend(std::iter::repeat_n(0.0, tail));
    let feedback = 0.55 + 0.25 * amount;
    let mut wet = vec![0.0f32; input.len()];
    for delay in [ms(29.7), ms(37.1), ms(41.1), ms(43.7)] {
        let mut line = vec![0.0f32; delay.max(1)];
        let (mut at, mut damp) = (0usize, 0.0f32);
        for (n, x) in input.iter().enumerate() {
            let y = line[at];
            damp = y * 0.7 + damp * 0.3;
            line[at] = x + damp * feedback;
            at = (at + 1) % line.len();
            wet[n] += y * 0.25;
        }
    }
    for delay in [ms(5.0), ms(1.7)] {
        let mut line = vec![0.0f32; delay.max(1)];
        let mut at = 0usize;
        for w in &mut wet {
            let y = line[at];
            let x = *w;
            line[at] = x + y * 0.5;
            *w = y - x * 0.5;
            at = (at + 1) % line.len();
        }
    }
    let mix = amount * 0.33;
    let out: Vec<f32> = input.iter().zip(&wet).map(|(d, w)| d * (1.0 - mix * 0.5) + w * mix).collect();
    // The tail is kept only as far as it is heard.
    let end = out.iter().rposition(|s| s.abs() > 1e-4).map_or(samples.len(), |p| (p + 1).max(samples.len()));
    level_like(samples, out[..end].to_vec())
}

/// A second-order filter (the Audio EQ Cookbook's), run once over the sound.
#[derive(Clone, Copy)]
struct Biquad {
    b: [f32; 3],
    a: [f32; 2],
}

impl Biquad {
    fn new(kind: Pass, hz: f32, q: f32, sample_rate: i32) -> Biquad {
        #[allow(clippy::cast_precision_loss)]
        let w = 2.0 * std::f32::consts::PI * (hz / sample_rate as f32).min(0.49);
        let (cos, alpha) = (w.cos(), w.sin() / (2.0 * q));
        let a0 = 1.0 + alpha;
        let b = match kind {
            Pass::Low => [(1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0],
            Pass::High => [f32::midpoint(1.0, cos), -(1.0 + cos), f32::midpoint(1.0, cos)],
            Pass::Band => [alpha, 0.0, -alpha],
        };
        Biquad { b: b.map(|v| v / a0), a: [-2.0 * cos / a0, (1.0 - alpha) / a0] }
    }

    fn run(self, samples: &[f32]) -> Vec<f32> {
        let (mut z1, mut z2) = (0.0f32, 0.0f32);
        samples
            .iter()
            .map(|x| {
                let y = self.b[0] * x + z1;
                z1 = self.b[1] * x - self.a[0] * y + z2;
                z2 = self.b[2] * x - self.a[1] * y;
                y
            })
            .collect()
    }
}

#[derive(Clone, Copy)]
enum Pass {
    Low,
    High,
    Band,
}

/// White noise, the same every time.
fn noise(len: usize, seed: u32) -> Vec<f32> {
    let mut seed = seed | 1;
    (0..len)
        .map(|_| {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            #[allow(clippy::cast_precision_loss)]
            let n = seed as f32 / u32::MAX as f32;
            n * 2.0 - 1.0
        })
        .collect()
}

/// `dry` with `wet` mixed in, `amount` of it, at the loudness of `dry`.
fn mixed(dry: &[f32], wet: Vec<f32>, amount: f32) -> Vec<f32> {
    let wet = level_like(dry, wet);
    level_like(dry, dry.iter().zip(&wet).map(|(d, w)| d * (1.0 - amount) + w * amount).collect())
}

/// Deeper voices under it: the same words five and twelve semitones lower.
fn layered(samples: &[f32], amount: f32, sample_rate: i32) -> Vec<f32> {
    let low = level_like(samples, shift(samples, -5.0, sample_rate));
    let lowest = level_like(samples, shift(samples, -12.0, sample_rate));
    let at = |v: &[f32], n: usize| v.get(n).copied().unwrap_or(0.0);
    let out = samples.iter().enumerate().map(|(n, s)| s + amount * (0.8 * at(&low, n) + 0.5 * at(&lowest, n))).collect();
    level_like(samples, out)
}

/// The words spoken by a buzz at one pitch: a channel vocoder, twenty bands from 110 Hz to 9 kHz.
fn robotic(samples: &[f32], amount: f32, sample_rate: i32) -> Vec<f32> {
    const BANDS: u8 = 20;
    #[allow(clippy::cast_precision_loss)]
    let sr = sample_rate as f32;
    let hiss = noise(samples.len(), 0x5eed);
    let (mut a, mut b) = (0.0f32, 0.0f32);
    let buzz: Vec<f32> = hiss
        .iter()
        .map(|h| {
            a = (a + 95.0 / sr).fract();
            b = (b + 142.5 / sr).fract();
            (2.0 * a - 1.0) + 0.6 * (2.0 * b - 1.0) + 0.25 * h
        })
        .collect();
    let mut wet = vec![0.0f32; samples.len()];
    let step = (9000.0f32 / 110.0).powf(1.0 / f32::from(BANDS));
    // How quickly a band's loudness is followed: about 45 Hz, quick enough for consonants.
    let follow = (-2.0 * std::f32::consts::PI * 45.0 / sr).exp();
    for band in 0..BANDS {
        let middle = 110.0 * step.powf(f32::from(band) + 0.5);
        let filter = Biquad::new(Pass::Band, middle, 1.0 / (step.sqrt() - 1.0 / step.sqrt()), sample_rate);
        let (voice, carrier) = (filter.run(&filter.run(samples)), filter.run(&filter.run(&buzz)));
        let mut loud = 0.0f32;
        for ((w, v), c) in wet.iter_mut().zip(&voice).zip(&carrier) {
            loud = loud.mul_add(follow, v.abs() * (1.0 - follow));
            *w += c * loud;
        }
    }
    mixed(samples, wet, amount * 0.85)
}

/// Inside a helmet: three very short, ringing reflections, the edges of the sound taken off, and a little strain.
fn masked(samples: &[f32], amount: f32, sample_rate: i32) -> Vec<f32> {
    let mut wet = vec![0.0f32; samples.len()];
    for ms in [1.1f32, 1.7, 2.6] {
        #[allow(clippy::cast_precision_loss, clippy::cast_sign_loss, clippy::cast_possible_truncation)]
        let delay = (ms / 1000.0 * sample_rate as f32) as usize;
        let mut line = vec![0.0f32; delay.max(1)];
        let mut at = 0;
        for (w, s) in wet.iter_mut().zip(samples) {
            let y = s + 0.32 * line[at];
            line[at] = y;
            at = (at + 1) % line.len();
            *w += y / 3.0;
        }
    }
    let wet = Biquad::new(Pass::High, 70.0, 0.7, sample_rate).run(&Biquad::new(Pass::Low, 3800.0, 0.7, sample_rate).run(&wet));
    mixed(samples, strained(wet, 1.8), amount * 0.7)
}

/// Down a radio: only the middle of the sound, strained, with a hiss under it.
fn over_radio(samples: &[f32], amount: f32, sample_rate: i32) -> Vec<f32> {
    let narrow = |v: &[f32]| {
        let (high, low) = (Biquad::new(Pass::High, 380.0, 0.8, sample_rate), Biquad::new(Pass::Low, 3000.0, 0.8, sample_rate));
        low.run(&low.run(&high.run(&high.run(v))))
    };
    let voice = level_like(samples, strained(narrow(samples), 4.0));
    let hiss = level_like(samples, narrow(&noise(samples.len(), 0xca11)));
    mixed(samples, voice.iter().zip(&hiss).map(|(v, h)| v + 0.05 * h).collect(), amount)
}

/// Pushed into soft clipping, `drive` times its loudest.
fn strained(samples: Vec<f32>, drive: f32) -> Vec<f32> {
    let loudest = samples.iter().fold(1e-6f32, |m, s| m.max(s.abs()));
    samples.into_iter().map(|s| (s / loudest * drive).tanh()).collect()
}

/// A mask's breath before the words: in, then out and lower. Only before, as a reply is spoken line by line and each
/// line would otherwise wait for two.
fn after_a_breath(samples: &[f32], amount: f32, sample_rate: i32) -> Vec<f32> {
    #[allow(clippy::cast_precision_loss, clippy::cast_sign_loss, clippy::cast_possible_truncation)]
    let count = |seconds: f32| (seconds * sample_rate as f32) as usize;
    let puff = |seconds: f32, low: f32, high: f32, seed: u32| {
        let air = Biquad::new(Pass::High, low, 0.7, sample_rate).run(&Biquad::new(Pass::Low, high, 0.7, sample_rate).run(&noise(count(seconds), seed)));
        #[allow(clippy::cast_precision_loss)]
        let n = air.len() as f32;
        #[allow(clippy::cast_precision_loss)]
        air.iter().enumerate().map(|(i, a)| a * (std::f32::consts::PI * (i as f32 / n).powf(0.7)).sin().max(0.0).powf(1.5)).collect::<Vec<f32>>()
    };
    let rms = |v: &[f32]| (v.iter().map(|s| s * s).sum::<f32>() / v.len().max(1) as f32).sqrt();
    let at = |v: Vec<f32>, gain: f32| {
        let g = rms(samples) * gain * amount / rms(&v).max(1e-6);
        v.into_iter().map(move |s| (s * g).clamp(-1.0, 1.0)).collect::<Vec<f32>>()
    };
    let breath = [at(puff(0.7, 500.0, 2600.0, 0xb4ea), 0.6), vec![0.0; count(0.1)], at(puff(0.8, 220.0, 1300.0, 0x7e57), 0.55)].concat();
    [breath, vec![0.0; count(0.12)], samples.to_vec()].concat()
}

/// A great hall: a long, darkening tail (eight combs of 50 to 80 ms), up to about two seconds.
fn in_a_hall(samples: &[f32], amount: f32, sample_rate: i32) -> Vec<f32> {
    #[allow(clippy::cast_precision_loss, clippy::cast_sign_loss, clippy::cast_possible_truncation)]
    let count = |ms: f32| (ms / 1000.0 * sample_rate as f32) as usize;
    let mut dry = samples.to_vec();
    dry.extend(std::iter::repeat_n(0.0, count(600.0 + 1400.0 * amount)));
    let feedback = 0.7 + 0.17 * amount;
    let mut wet = vec![0.0f32; dry.len()];
    for (n, ms) in [50.3f32, 54.7, 58.9, 63.1, 67.3, 71.9, 75.7, 79.3].into_iter().enumerate() {
        let mut line = vec![0.0f32; count(ms).max(1)];
        let (mut at, mut dull) = (0usize, 0.0f32);
        let sign = if n % 2 == 0 { 1.0 } else { -1.0 };
        for (w, x) in wet.iter_mut().zip(&dry) {
            let y = line[at];
            dull = y * 0.6 + dull * 0.4;
            line[at] = x + dull * feedback;
            at = (at + 1) % line.len();
            *w += y * sign * 0.125;
        }
    }
    let wet = level_like(&dry, wet);
    let out: Vec<f32> = dry.iter().zip(&wet).map(|(d, w)| d * (1.0 - 0.4 * amount) + w * 0.45 * amount).collect();
    let end = out.iter().rposition(|s| s.abs() > 1e-3).map_or(samples.len(), |p| (p + 1).max(samples.len()));
    let kept = &out[..end];
    level_like(samples, kept.to_vec())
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

    /// A sliding tone, like an intonation rising and falling: range widens or narrows its swing around the middle,
    /// size leaves its pitch where it was, and the length stays.
    #[test]
    fn range_scales_the_pitch_swing_and_size_keeps_the_pitch() {
        let sr = 24_000;
        let mut phase = 0.0f32;
        let glide: Vec<f32> = (0..sr * 2)
            .map(|i| {
                let f = 180.0 * 2f32.powf(0.25 * (2.0 * std::f32::consts::PI * i as f32 / sr as f32).sin());
                phase += 2.0 * std::f32::consts::PI * f / sr as f32;
                phase.sin() * 0.4
            })
            .collect();
        let swing = |v: &[f32]| {
            let (_, f0) = pitch_track(v, sr);
            let mut on: Vec<f32> = f0.into_iter().filter(|f| *f > 0.0).collect();
            on.sort_by(f32::total_cmp);
            (on[on.len() * 95 / 100] / on[on.len() * 5 / 100], on[on.len() / 2])
        };
        let (plain, plain_mid) = swing(&glide);
        let animated = Tune { range: 1.0, ..Tune::default() }.shape(&glide, sr);
        let flat = Tune { range: -1.0, ..Tune::default() }.shape(&glide, sr);
        assert!(swing(&animated).0 > plain * 1.2, "{} vs {plain}", swing(&animated).0);
        assert!(swing(&flat).0 < plain * 0.85, "{} vs {plain}", swing(&flat).0);
        let bigger = Tune { size: 1.0, ..Tune::default() }.shape(&glide, sr);
        assert!((swing(&bigger).1 / plain_mid - 1.0).abs() < 0.06, "{} vs {plain_mid}", swing(&bigger).1);
        for v in [&animated, &flat, &bigger] {
            assert!((v.len() as f32 / glide.len() as f32 - 1.0).abs() < 0.02);
        }
    }

    #[test]
    fn relaxed_pauses_are_longer_and_tight_ones_shorter_and_the_words_stay() {
        let word: Vec<f32> = tone(200.0)[..7200].to_vec();
        let mut line = word.clone();
        line.extend(vec![0.0; 7200]);
        line.extend(&word);
        let relaxed = Tune { pauses: 1.0, ..Tune::default() }.shape(&line, 24_000);
        let tight = Tune { pauses: -1.0, ..Tune::default() }.shape(&line, 24_000);
        assert!(relaxed.len() > line.len() + 4000, "{}", relaxed.len());
        assert!(tight.len() < line.len() - 2000, "{}", tight.len());
        assert_eq!(&tight[..7000], &line[..7000]);
    }

    #[test]
    fn room_adds_a_tail_and_presence_evens_the_loudness() {
        let mut burst = tone(300.0)[..2400].to_vec();
        burst.extend(vec![0.0; 2400]);
        let roomy = Tune { room: 1.0, ..Tune::default() }.shape(&burst, 24_000);
        assert!(roomy[3000..].iter().any(|s| s.abs() > 0.005), "a tail after the sound");
        let mut uneven: Vec<f32> = tone(300.0)[..12_000].iter().map(|s| s * 0.1).collect();
        uneven.extend(tone(300.0)[..12_000].iter().map(|s| s * 2.0));
        let even = Tune { presence: 1.0, ..Tune::default() }.shape(&uneven, 24_000);
        let peak = |v: &[f32]| v.iter().fold(0.0f32, |m, s| m.max(s.abs()));
        let ratio = |v: &[f32]| peak(&v[14_000..24_000]) / peak(&v[2_000..12_000]);
        assert!(ratio(&even) < ratio(&uneven) * 0.7, "{} vs {}", ratio(&even), ratio(&uneven));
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

    #[test]
    fn character_effects_change_the_sound_and_keep_its_loudness() {
        let said = tone(180.0);
        let loud = |v: &[f32]| (v.iter().map(|s| s * s).sum::<f32>() / v.len() as f32).sqrt();
        for (name, tune) in [
            ("layers", Tune { layers: 1.0, ..Tune::default() }),
            ("robot", Tune { robot: 1.0, ..Tune::default() }),
            ("mask", Tune { mask: 1.0, ..Tune::default() }),
            ("radio", Tune { radio: 1.0, ..Tune::default() }),
        ] {
            let out = tune.shape(&said, 24_000);
            assert_eq!(out.len(), said.len(), "{name}");
            assert!(out.iter().all(|s| s.is_finite() && s.abs() <= 1.0), "{name}");
            assert!((loud(&out) / loud(&said) - 1.0).abs() < 0.15, "{name}: {} against {}", loud(&out), loud(&said));
            let moved = out.iter().zip(&said).map(|(a, b)| (a - b).abs()).sum::<f32>() / said.len() as f32;
            assert!(moved > 0.01, "{name} changed nothing");
        }
    }

    #[test]
    fn a_hall_rings_on_and_a_mask_breathes_first() {
        let said = tone(180.0);
        let hall = Tune { echo: 1.0, ..Tune::default() }.shape(&said, 24_000);
        assert!(hall.len() > said.len() + 6_000, "{} against {}", hall.len(), said.len());
        let breathing = Tune { breathing: 1.0, ..Tune::default() }.shape(&said, 24_000);
        // 1.6 s of breath and 0.12 s of quiet.
        assert!(breathing.len().abs_diff(said.len() + 41_280) < 10, "{}", breathing.len());
        assert!(breathing[10_000..12_000].iter().any(|s| s.abs() > 0.01), "a breath before the words");
    }
}
