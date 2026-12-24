//! Analog (ours): a synth made as the old ones were, two oscillators and a sub into a filter that gives way when it is
//! pushed. What makes those sound alive is that nothing in them holds still: each note's oscillators start wherever they
//! happen to be, sit a cent or two off, wander as the note sounds, and its filter and envelopes are never quite the same
//! twice. `drift` is how much of that there is. The filter is the warm circuit of ladder.rs, one for each note.

use crate::fx::FilterType;
use crate::ladder::Ladder;
use crate::voice::{saw, square};
use serde::Deserialize;

/// An oscillator's wave.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AnalogWave {
    #[default]
    Saw,
    Pulse,
    Triangle,
}

/// An analog track's settings, as the song file has them (a track's `analog`).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AnalogSound {
    pub wave1: AnalogWave,
    pub wave2: AnalogWave,
    /// How loud the second oscillator is against the first, 0 to 1.
    pub second: f64,
    /// The second oscillator's distance from the note, in semitones.
    pub interval: f64,
    /// How far apart the two are tuned, in cents.
    pub detune: f64,
    /// How long of each round a pulse is up, 0.05 to 0.95 (0.5 a square).
    pub width: f64,
    /// A square an octave down, 0 to 1.
    pub sub: f64,
    pub noise: f64,
    /// The filter: Hz, 0 to 1 (at 1 it sings by itself), and how hard the sound is pushed into it.
    pub cutoff: f64,
    pub resonance: f64,
    pub drive: f64,
    /// How far the filter's envelope moves it, in shares of five octaves, up or down (-1 to 1).
    pub filter_env: f64,
    pub filter_attack: f64,
    pub filter_decay: f64,
    pub filter_sustain: f64,
    /// How far the filter follows the note up the keys, 0 to 1.
    pub track: f64,
    pub attack: f64,
    pub decay: f64,
    pub sustain: f64,
    pub release: f64,
    /// 0 steady as a clock to 1 an old one that needs a service.
    pub drift: f64,
    /// Seconds to slide from the last note to this one.
    pub glide: f64,
    /// One note at a time: a new one takes over from the last.
    pub mono: bool,
    /// How loud it comes out against the other instruments, in dB.
    pub level: f64,
}

impl Default for AnalogSound {
    fn default() -> AnalogSound {
        AnalogSound {
            wave1: AnalogWave::Saw,
            wave2: AnalogWave::Saw,
            second: 0.8,
            interval: 0.0,
            detune: 10.0,
            width: 0.5,
            sub: 0.25,
            noise: 0.0,
            cutoff: 900.0,
            resonance: 0.25,
            drive: 0.3,
            filter_env: 0.35,
            filter_attack: 0.005,
            filter_decay: 0.45,
            filter_sustain: 0.25,
            track: 0.4,
            attack: 0.005,
            decay: 0.5,
            sustain: 0.75,
            release: 0.25,
            drift: 0.35,
            glide: 0.0,
            mono: false,
            level: 0.0,
        }
    }
}

impl AnalogSound {
    /// The settings kept to their ranges.
    #[must_use]
    pub fn clamped(self) -> AnalogSound {
        let d = AnalogSound::default();
        let fit = |v: f64, lo: f64, hi: f64, or: f64| if v.is_finite() { v.clamp(lo, hi) } else { or };
        AnalogSound {
            wave1: self.wave1,
            wave2: self.wave2,
            second: fit(self.second, 0.0, 1.0, d.second),
            interval: fit(self.interval, -24.0, 24.0, d.interval),
            detune: fit(self.detune, 0.0, 50.0, d.detune),
            width: fit(self.width, 0.05, 0.95, d.width),
            sub: fit(self.sub, 0.0, 1.0, d.sub),
            noise: fit(self.noise, 0.0, 1.0, d.noise),
            cutoff: fit(self.cutoff, 40.0, 16_000.0, d.cutoff),
            resonance: fit(self.resonance, 0.0, 1.0, d.resonance),
            drive: fit(self.drive, 0.0, 1.0, d.drive),
            filter_env: fit(self.filter_env, -1.0, 1.0, d.filter_env),
            filter_attack: fit(self.filter_attack, 0.001, 5.0, d.filter_attack),
            filter_decay: fit(self.filter_decay, 0.01, 10.0, d.filter_decay),
            filter_sustain: fit(self.filter_sustain, 0.0, 1.0, d.filter_sustain),
            track: fit(self.track, 0.0, 1.0, d.track),
            attack: fit(self.attack, 0.001, 5.0, d.attack),
            decay: fit(self.decay, 0.01, 10.0, d.decay),
            sustain: fit(self.sustain, 0.0, 1.0, d.sustain),
            release: fit(self.release, 0.005, 10.0, d.release),
            drift: fit(self.drift, 0.0, 1.0, d.drift),
            glide: fit(self.glide, 0.0, 2.0, d.glide),
            mono: self.mono,
            level: fit(self.level, -24.0, 12.0, 0.0),
        }
    }
}

/// How often what wanders is moved on, in samples.
const EVERY: u32 = 32;
/// The most the two oscillators sit off by, and wander by, in cents, with all of the drift.
const OFF: f64 = 7.0;
const WANDER: f64 = 9.0;
/// What brings it level with the other instruments, in dB.
const MAKEUP: f64 = 6.0;

/// Random numbers from -1 to 1, the same for the same note of a song each time it plays.
#[derive(Debug, Clone, Copy)]
struct Dice(u32);

impl Dice {
    fn roll(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        f64::from(self.0) / f64::from(u32::MAX) * 2.0 - 1.0
    }
}

/// One note's oscillators and filter.
#[derive(Clone)]
pub struct Analog {
    sound: AnalogSound,
    dice: Dice,
    phase: [f64; 3],
    /// The oscillators' own places off the note, in cents, and the filter's, in octaves.
    off: [f64; 2],
    filter_off: f64,
    /// How much longer or shorter this note's filter envelope is.
    pub pace: f64,
    /// Where each oscillator has wandered to, and where to next.
    wander: [f64; 2],
    toward: [f64; 2],
    ratio: [f64; 2],
    wait: u32,
    filter: Ladder,
    gain: f64,
    /// What came out last, before and after the steady push a driven, lopsided wave leaves is taken out.
    settled: [f64; 2],
}

impl Analog {
    #[must_use]
    pub fn new(sound: AnalogSound, seed: u32) -> Analog {
        let mut dice = Dice(seed | 1);
        for _ in 0..4 {
            dice.roll();
        }
        let d = sound.drift;
        let mut phase = [0.0; 3];
        if d > 0.0 {
            phase = phase.map(|_| dice.roll() / 2.0 + 0.5).map(|p: f64| p.fract());
        }
        // Tuned apart around the note: the louder one stays nearer to it, and one alone is on it.
        let share = sound.second / (1.0 + sound.second);
        Analog {
            off: [dice.roll() * OFF * d - sound.detune * share, dice.roll() * OFF * d + sound.detune * (1.0 - share) + sound.interval * 100.0],
            filter_off: dice.roll() * 0.12 * d,
            pace: 1.0 + dice.roll() * 0.12 * d,
            wander: [0.0; 2],
            toward: [0.0; 2],
            ratio: [1.0; 2],
            wait: 0,
            filter: Ladder::new(FilterType::LowPass),
            gain: 10f64.powf((sound.level + MAKEUP) / 20.0),
            settled: [0.0; 2],
            sound,
            dice,
            phase,
        }
    }

    /// One sample of a note at `hz`: `cutoff` where its filter is now and `more` resonance (in the clean filters' dB)
    /// that automation adds, before its loudness.
    pub fn sample(&mut self, hz: f64, cutoff: f64, more: f64, rate: f64) -> f64 {
        let s = &self.sound;
        if self.wait == 0 {
            self.wait = EVERY;
            // Each wanders to a new place about twice a second, never in a straight line.
            let ease = 1.0 - (-f64::from(EVERY) / (rate * 0.35)).exp();
            for (at, to) in self.wander.iter_mut().zip(&mut self.toward) {
                if (self.dice.roll() + 1.0) / 2.0 < 2.0 * f64::from(EVERY) / rate {
                    *to = self.dice.roll();
                }
                *at += (*to - *at) * ease;
            }
            for i in 0..2 {
                self.ratio[i] = 2f64.powf((self.off[i] + self.wander[i] * WANDER * s.drift) / 1200.0);
            }
        }
        self.wait -= 1;
        let mut x = 0.0;
        for (i, (wave, level)) in [(s.wave1, 1.0), (s.wave2, s.second)].into_iter().enumerate() {
            let step = (hz * self.ratio[i] / rate).min(0.45);
            if level > 0.0 {
                x += level * wave_at(wave, self.phase[i], step, s.width);
            }
            self.phase[i] = (self.phase[i] + step).fract();
        }
        if s.sub > 0.0 {
            let step = hz * self.ratio[0] / rate / 2.0;
            x += s.sub * 0.8 * square(self.phase[2], step.min(0.45));
            self.phase[2] = (self.phase[2] + step).fract();
        }
        if s.noise > 0.0 {
            x += s.noise * 0.7 * self.dice.roll();
        }
        // Two oscillators at once are about as loud as one.
        x *= 0.75 / (1.0 + s.second * s.second + s.sub * s.sub * 0.5).sqrt();
        let followed = cutoff * 2f64.powf(self.filter_off + (hz / 261.63).log2() * s.track);
        // The song's 0 to 1 as the warm circuit's 0 to 20 dB, the top of it singing.
        let y = self.filter.one(x, followed, (s.resonance * 20.0 + more).clamp(0.0, 20.0), s.drive * 24.0, rate);
        let out = y - self.settled[0] + (1.0 - 30.0 / rate) * self.settled[1];
        self.settled = [y, out];
        out * self.gain
    }
}

fn wave_at(wave: AnalogWave, phase: f64, step: f64, width: f64) -> f64 {
    match wave {
        AnalogWave::Saw => saw(phase, step),
        // One saw less another, `width` on: a pulse, with no steady push left in it.
        AnalogWave::Pulse => saw((phase + width).fract(), step) - saw(phase, step),
        AnalogWave::Triangle => crate::voice::triangle(phase) * 1.2,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::voice::Voice;
    const RATE: f64 = 48_000.0;

    fn note(sound: AnalogSound, pitch: u8, seconds: f64) -> Vec<f32> {
        let mut out = vec![0f32; (RATE * seconds) as usize + 24_000];
        let mut v = Voice::analog(&sound, pitch, seconds, 0.9, 7);
        for block in out.chunks_mut(256) {
            v.add_to(block, RATE);
        }
        out
    }
    fn of(x: &[f32], hz: f64) -> f64 {
        let (s, c) = x.iter().enumerate().fold((0.0, 0.0), |(s, c), (i, v)| { let a = std::f64::consts::TAU * hz * i as f64 / RATE; (s + f64::from(*v) * a.sin(), c + f64::from(*v) * a.cos()) });
        2.0 * s.hypot(c) / x.len() as f64
    }

    #[test]
    fn its_filter_opens_with_its_envelope_and_closes_again() {
        let still = AnalogSound { drift: 0.0, second: 0.0, sub: 0.0, cutoff: 300.0, filter_env: 0.8, filter_attack: 0.05, filter_decay: 0.2, filter_sustain: 0.0, track: 0.0, sustain: 1.0, ..AnalogSound::default() };
        let x = note(still, 45, 2.0);
        // The tenth harmonic of A2, just after its envelope peaks and long after.
        let (open, shut) = (of(&x[2_400..7_200], 1_100.0), of(&x[72_000..81_600], 1_100.0));
        assert!(open > shut * 20.0, "{open} {shut}");
    }

    #[test]
    fn every_corner_of_it_stays_in_bounds_and_ends_in_silence() {
        for wave in [AnalogWave::Saw, AnalogWave::Pulse, AnalogWave::Triangle] {
            for resonance in [0.0, 1.0] {
                for drive in [0.0, 1.0] {
                    for pitch in [24, 60, 108] {
                        let x = note(AnalogSound { wave1: wave, wave2: wave, second: 1.0, sub: 1.0, noise: 1.0, width: 0.05, resonance, drive, cutoff: 16_000.0, filter_env: 1.0, drift: 1.0, release: 0.05, ..AnalogSound::default() }, pitch, 0.4);
                        let peak = x.iter().fold(0f32, |p, v| p.max(v.abs()));
                        assert!((0.02..1.2).contains(&peak), "{wave:?} {resonance} {drive} {pitch}: {peak}");
                        assert!(x[x.len() - 4_800..].iter().all(|v| *v == 0.0));
                    }
                }
            }
        }
    }

    #[test]
    fn a_pulse_has_no_steady_push_and_a_square_no_even_harmonics() {
        let square = AnalogSound { wave1: AnalogWave::Pulse, second: 0.0, detune: 0.0, sub: 0.0, drift: 0.0, drive: 0.0, resonance: 0.0, filter_env: 0.0, cutoff: 16_000.0, sustain: 1.0, ..AnalogSound::default() };
        let x = note(square, 57, 1.0);
        let steady = &x[14_400..38_400];
        assert!(of(steady, 440.0) < of(steady, 660.0) * 0.05);
        let thin = note(AnalogSound { width: 0.1, ..square }, 57, 1.0);
        let mean = thin[14_400..38_400].iter().map(|v| f64::from(*v)).sum::<f64>() / 24_000.0;
        assert!(mean.abs() < 0.005, "{mean}");
    }

    #[test]
    fn it_reads_its_settings_and_keeps_them_in_range() {
        let s: AnalogSound = serde_json::from_str(r#"{"wave1":"pulse","filterEnv":-3,"cutoff":1e9,"mono":true}"#).unwrap();
        let c = s.clamped();
        assert_eq!((c.wave1, c.filter_env, c.cutoff, c.mono, c.detune), (AnalogWave::Pulse, -1.0, 16_000.0, true, 10.0));
    }
}
