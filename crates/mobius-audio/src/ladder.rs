//! Auto Filter's warm circuit (ours): the four stages in a row, with the last fed back to the first, that old synths
//! filter with. It falls twice as steeply as the clean one (24 dB an octave), its first stage gives way softly when it is
//! driven, and with its resonance all the way up it sings at its cutoff on its own. The stages are solved together for
//! each sample (Zavalishin, "The Art of VA Filter Design", chapter 5), so its tuning holds as it is swept, and it runs at
//! twice the rate so what the drive adds doesn't fold back.
use crate::fx::FilterType;
use std::f64::consts::PI;

/// How many samples the cutoff goes straight between, as it moves.
const EVERY: usize = 16;
/// How far a full-scale sound reaches into the first stage's curve with no drive: far enough to hear it is not clean.
const REACH: f64 = 0.6;

#[derive(Clone)]
pub struct Ladder {
    kind: FilterType,
    stage: [[f64; 4]; 2],
    last: [f64; 2],
    g: Option<f64>,
    /// How far `one` moves its cutoff each sample, and for how many more.
    slope: f64,
    left: u32,
}

impl Ladder {
    pub(crate) fn new(kind: FilterType) -> Ladder {
        Ladder { kind, stage: [[0.0; 4]; 2], last: [0.0; 2], g: None, slope: 0.0, left: 0 }
    }

    /// One sample a side at twice the rate, with `g` the cutoff, `k` how much is fed back and `reach` into the curve.
    fn step(&mut self, side: usize, x: f64, g: f64, k: f64, reach: f64) -> f64 {
        let s = &mut self.stage[side];
        let (one, big) = (1.0 / (1.0 + g), g / (1.0 + g));
        // What comes out of the last stage this sample, as far as a straight filter goes: what is fed back.
        let held = one * (big * big * big * s[0] + big * big * s[1] + big * s[2] + s[3]);
        let all = big * big * big * big;
        // Resonance thins the lows of a filter like this: some of it is given back.
        let into = x * (1.0 + 0.4 * k);
        let back = (all * into + held) / (1.0 + k * all);
        let first = ((into - k * back) * reach).tanh() / reach;
        let mut y = [first, 0.0, 0.0, 0.0, 0.0];
        for i in 0..4 {
            let v = (y[i] - s[i]) * big;
            y[i + 1] = v + s[i];
            s[i] = y[i + 1] + v;
            if s[i].abs() < 1e-20 {
                s[i] = 0.0;
            }
        }
        match self.kind {
            FilterType::HighPass => y[0] - 4.0 * y[1] + 6.0 * y[2] - 4.0 * y[3] + y[4],
            FilterType::BandPass => 4.0 * (y[2] - 2.0 * y[3] + y[4]),
            FilterType::Notch => y[0] - 2.0 * y[1] + 2.0 * y[2],
            _ => y[4],
        }
    }

    /// One sample of one channel, for a synth's note: the settings [`Ladder::process`] takes, as they are now.
    pub(crate) fn one(&mut self, x: f64, cutoff: f64, resonance: f64, drive: f64, rate: f64) -> f64 {
        if self.left == 0 {
            // The tuning is worked out every so often, and goes straight there in between.
            let to = (PI * (cutoff.clamp(10.0, rate * 0.45) / (2.0 * rate))).tan();
            let from = *self.g.get_or_insert(to);
            self.slope = (to - from) / EVERY as f64;
            self.left = EVERY as u32;
        }
        self.left -= 1;
        let g = self.g.unwrap_or(0.0) + self.slope;
        self.g = Some(g);
        let (k, push) = shape_of(resonance, drive);
        let half = (x + self.last[0]) / 2.0;
        self.last[0] = x;
        (self.step(0, half, g, k, REACH * push) + self.step(0, x, g, k, REACH * push)) / 2.0 * push.powf(0.35)
    }

    /// Filters `n` samples: `cutoff` at a sample (Hz), `resonance` as the clean filter's (dB of peak, about), `drive` in dB.
    pub fn process(&mut self, ins: [&[f32]; 2], out: [&mut [f32]; 2], cutoff: impl Fn(usize) -> f64, resonance: f64, drive: f64, rate: f64) {
        let n = ins[0].len();
        let (k, push) = shape_of(resonance, drive);
        let reach = REACH * push;
        // Driven, it is louder as well as thicker, but not by all of it.
        let level = push.powf(0.35);
        let warp = |hz: f64| (PI * (hz.clamp(10.0, rate * 0.45) / (2.0 * rate))).tan();
        let [left, right] = out;
        let mut from = self.g.unwrap_or_else(|| warp(cutoff(0)));
        let mut i = 0;
        while i < n {
            let m = EVERY.min(n - i);
            let to = warp(cutoff(i + m - 1));
            for j in 0..m {
                let g = from + (to - from) * (j + 1) as f64 / m as f64;
                for (side, out) in [&mut *left, &mut *right].into_iter().enumerate() {
                    let x = f64::from(ins[side][i + j]);
                    let half = (x + self.last[side]) / 2.0;
                    self.last[side] = x;
                    let a = self.step(side, half, g, k, reach);
                    let b = self.step(side, x, g, k, reach);
                    out[i + j] = ((a + b) / 2.0 * level) as f32;
                }
            }
            from = to;
            i += m;
        }
        self.g = Some(from);
    }
}

/// How much is fed back for a `resonance` as the clean filter's, and how hard `drive` dB pushes.
fn shape_of(resonance: f64, drive: f64) -> (f64, f64) {
    (4.6 * (1.0 - 10f64.powf(-resonance.clamp(0.0, 20.0) / 20.0)), 10f64.powf(drive.clamp(0.0, 24.0) / 20.0))
}

#[cfg(test)]
mod tests {
    use super::*;
    const RATE: f64 = 48_000.0;

    fn through(kind: FilterType, hz: f64, cutoff: f64, resonance: f64, drive: f64, level: f64) -> Vec<f32> {
        let x: Vec<f32> = (0..24_000).map(|i| (level * (2.0 * PI * hz * f64::from(i) / RATE).sin()) as f32).collect();
        let (mut l, mut r) = (vec![0f32; x.len()], vec![0f32; x.len()]);
        let mut f = Ladder::new(kind);
        for (at, (l, r)) in l.chunks_mut(100).zip(r.chunks_mut(100)).enumerate() {
            let x = &x[at * 100..at * 100 + l.len()];
            f.process([x, x], [l, r], |_| cutoff, resonance, drive, RATE);
        }
        assert_eq!(l, r);
        l.split_off(12_000)
    }
    fn db(x: &[f32], level: f64) -> f64 {
        10.0 * (x.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / x.len() as f64 / (level * level / 2.0)).log10()
    }

    #[test]
    fn it_falls_24_db_an_octave_and_leaves_the_rest() {
        let at = |kind, hz| db(&through(kind, hz, 1_000.0, 0.0, 0.0, 0.05), 0.05);
        assert!(at(FilterType::LowPass, 60.0).abs() < 0.5);
        let fall = at(FilterType::LowPass, 4_000.0) - at(FilterType::LowPass, 8_000.0);
        assert!((21.0..27.0).contains(&fall), "{fall}");
        assert!(at(FilterType::HighPass, 100.0) < -60.0 && at(FilterType::HighPass, 10_000.0) > -3.0);
        assert!(at(FilterType::BandPass, 1_000.0) > -3.0 && at(FilterType::BandPass, 60.0) < -30.0);
        assert!(at(FilterType::Notch, 1_000.0) < -20.0);
    }

    #[test]
    fn drive_thickens_without_running_away_and_full_resonance_sings_at_the_cutoff() {
        let overtone = |drive| {
            let y = through(FilterType::LowPass, 200.0, 6_000.0, 0.0, drive, 0.5);
            let of = |hz: f64| {
                let (s, c) = y.iter().enumerate().fold((0.0, 0.0), |(s, c), (i, v)| { let a = 2.0 * PI * hz * i as f64 / RATE; (s + f64::from(*v) * a.sin(), c + f64::from(*v) * a.cos()) });
                s.hypot(c)
            };
            assert!(y.iter().all(|v| v.abs() < 1.6));
            of(600.0) / of(200.0)
        };
        assert!(overtone(18.0) > 0.12 && overtone(18.0) > overtone(0.0) * 5.0, "{} {}", overtone(18.0), overtone(0.0));
        // A tick, then nothing: it goes on by itself.
        let mut f = Ladder::new(FilterType::LowPass);
        let mut x = vec![0f32; 48_000];
        x[0] = 0.5;
        let (mut l, mut r) = (vec![0f32; x.len()], vec![0f32; x.len()]);
        f.process([&x, &x], [&mut l, &mut r], |_| 880.0, 20.0, 0.0, RATE);
        let tail = &l[24_000..];
        let peak = tail.iter().fold(0f32, |a, v| a.max(v.abs()));
        assert!((0.05..2.0).contains(&peak), "{peak}");
        let turns = tail.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count() as f64 / 0.5;
        assert!((turns - 880.0).abs() < 30.0, "{turns}");
    }
}
