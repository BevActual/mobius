//! Instrument devices: a Workbench device that plays a track's notes, as the track's instrument `device` with
//! `"for": "instrument"` (apps/desktop/src/device-format.ts has the format and its checks). Each note runs the device's
//! parts on its own: oscillators and noise make the sound, filters, gain, drive and mix shape it on its way to the
//! output, and envelopes and LFOs move the parts' settings (an envelope cabled to a gain is how a note fades in and
//! out). Every setting is moved in its own units, as in a sound device.

use crate::fx::{Coefficients, FilterType, biquad, filter_named};
use serde_json::Value;
use std::f64::consts::TAU;
use std::sync::Arc;

/// The most parts one device holds (device-format.ts `MAX_PARTS`).
const MAX_PARTS: usize = 24;
/// The most cables one device holds (device-format.ts `MAX_CABLES`).
const MAX_CABLES: usize = 48;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Wave {
    Sine,
    Triangle,
    Square,
    Saw,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Kind {
    Output,
    Osc(Wave),
    Noise,
    Env,
    Lfo(Wave),
    Gain,
    Filter(FilterType),
    Drive,
    Mix,
}

/// A kind's number settings: name, lowest, highest and what it starts at (device-format.ts `PART_KINDS` has the same).
fn settings(kind: Kind) -> &'static [(&'static str, f64, f64, f64)] {
    match kind {
        Kind::Output => &[],
        Kind::Osc(_) => &[
            ("octave", -3.0, 3.0, 0.0),
            ("pitch", -48.0, 48.0, 0.0),
            ("detune", -100.0, 100.0, 0.0),
            ("level", 0.0, 1.0, 0.8),
            ("fm", 0.0, 8.0, 1.0),
        ],
        Kind::Noise => &[("level", 0.0, 1.0, 0.3)],
        Kind::Env => &[
            ("attack", 0.0, 10.0, 0.01),
            ("decay", 0.0, 10.0, 0.3),
            ("sustain", 0.0, 1.0, 0.7),
            ("release", 0.0, 10.0, 0.3),
            ("depth", -20_000.0, 20_000.0, 1.0),
        ],
        Kind::Lfo(_) => &[("rate", 0.01, 40.0, 1.0), ("depth", 0.0, 20_000.0, 0.0)],
        Kind::Gain => &[("gain", 0.0, 16.0, 1.0)],
        Kind::Filter(_) => &[
            ("cutoff", 20.0, 20_000.0, 1000.0),
            ("resonance", 0.1, 20.0, 0.7),
            ("gain", -24.0, 24.0, 0.0),
        ],
        Kind::Drive | Kind::Mix => &[("amount", 0.0, 1.0, 0.3)],
    }
}

/// The settings a cable can move (device-format.ts `moves`).
fn moves(kind: Kind, name: &str) -> bool {
    match kind {
        Kind::Osc(_) => matches!(name, "pitch" | "detune" | "level" | "fm"),
        Kind::Noise => name == "level",
        Kind::Gain => name == "gain",
        Kind::Filter(_) => matches!(name, "cutoff" | "resonance" | "gain"),
        Kind::Env => matches!(name, "depth"),
        Kind::Output | Kind::Lfo(_) | Kind::Drive | Kind::Mix => false,
    }
}

fn wave(name: Option<&str>) -> Wave {
    match name {
        Some("triangle") => Wave::Triangle,
        Some("square") => Wave::Square,
        Some("saw" | "sawtooth") => Wave::Saw,
        _ => Wave::Sine,
    }
}

#[derive(Debug, Clone, PartialEq)]
struct Part {
    kind: Kind,
    /// Its settings as set, in the order `settings` lists them.
    base: [f64; 5],
}

/// An instrument device ready to play: its parts in an order where each comes after those feeding it.
#[derive(Debug, Clone, PartialEq)]
pub struct PatchSynth {
    parts: Vec<Part>,
    order: Vec<usize>,
    /// For each part, what is cabled into it: (source, input), input 1 a mix's wet and 0 any other.
    from: Vec<Vec<(usize, usize)>>,
    /// For each part, what is cabled to its settings: (source, setting).
    moved: Vec<Vec<(usize, usize)>>,
    out: usize,
    /// The longest an envelope takes to die away once the key is let go: how long a note rings on.
    pub release: f64,
}

impl PatchSynth {
    /// An instrument device from its file, or None when it has no output to play through.
    #[must_use]
    pub fn read(v: &Value) -> Option<PatchSynth> {
        let mut parts = Vec::new();
        let mut ids: Vec<(String, usize)> = Vec::new();
        for p in v.get("parts")?.as_array()?.iter().take(MAX_PARTS) {
            let (Some(id), Some(kind)) = (
                p.get("id").and_then(Value::as_str),
                p.get("kind").and_then(Value::as_str),
            ) else {
                continue;
            };
            let word = |k: &str| p.get(k).and_then(Value::as_str);
            let kind = match kind {
                "output" => Kind::Output,
                "osc" => Kind::Osc(wave(word("wave"))),
                "noise" => Kind::Noise,
                "env" => Kind::Env,
                "lfo" => Kind::Lfo(wave(word("shape"))),
                "gain" => Kind::Gain,
                "filter" => Kind::Filter(filter_named(word("type").unwrap_or("lowpass"))),
                "drive" => Kind::Drive,
                "mix" => Kind::Mix,
                _ => continue,
            };
            let mut base = [0.0; 5];
            for (slot, (name, lo, hi, start)) in settings(kind).iter().enumerate() {
                base[slot] = p
                    .get(*name)
                    .and_then(Value::as_f64)
                    .filter(|x| x.is_finite())
                    .unwrap_or(*start)
                    .clamp(*lo, *hi);
            }
            if let Kind::Osc(_) = kind {
                base[0] = base[0].round();
            }
            ids.push((id.to_string(), parts.len()));
            parts.push(Part { kind, base });
        }
        let find = |id: &str| ids.iter().find(|(i, _)| i == id).map(|(_, p)| *p);
        let out = parts.iter().position(|p| p.kind == Kind::Output)?;
        let mut from = vec![Vec::new(); parts.len()];
        let mut moved = vec![Vec::new(); parts.len()];
        for c in v
            .get("cables")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .take(MAX_CABLES)
        {
            let (Some(a), Some(b)) = (
                c.get(0).and_then(Value::as_str),
                c.get(1).and_then(Value::as_str),
            ) else {
                continue;
            };
            let Some(src) = find(a) else { continue };
            if parts[src].kind == Kind::Output {
                continue;
            }
            let (to, name) = b.split_once('.').map_or((b, None), |(t, n)| (t, Some(n)));
            let Some(dst) = find(to) else { continue };
            let kind = parts[dst].kind;
            let control = matches!(parts[src].kind, Kind::Env | Kind::Lfo(_));
            match name {
                Some("dry") if kind == Kind::Mix && !control => from[dst].push((src, 0)),
                Some("wet") if kind == Kind::Mix && !control => from[dst].push((src, 1)),
                Some(n) if moves(kind, n) => {
                    if let Some(slot) = settings(kind).iter().position(|(s, ..)| *s == n) {
                        moved[dst].push((src, slot));
                    }
                }
                None if !control
                    && matches!(
                        kind,
                        Kind::Output | Kind::Osc(_) | Kind::Gain | Kind::Filter(_) | Kind::Drive
                    ) =>
                {
                    from[dst].push((src, 0))
                }
                _ => {}
            }
        }
        // Kahn's order over every cable; a loop (which the format refuses) leaves its parts out.
        let feeds = |j: usize| {
            from[j]
                .iter()
                .map(|(s, _)| *s)
                .chain(moved[j].iter().map(|(s, _)| *s))
                .collect::<Vec<usize>>()
        };
        let mut waiting: Vec<usize> = (0..parts.len()).map(|j| feeds(j).len()).collect();
        let mut ready: Vec<usize> = (0..parts.len()).filter(|&i| waiting[i] == 0).collect();
        let mut order = Vec::with_capacity(parts.len());
        while let Some(i) = ready.pop() {
            order.push(i);
            for (j, wait) in waiting.iter_mut().enumerate() {
                for s in feeds(j) {
                    if s == i {
                        *wait -= 1;
                        if *wait == 0 {
                            ready.push(j);
                        }
                    }
                }
            }
        }
        if !order.contains(&out) {
            return None;
        }
        let release = order
            .iter()
            .filter(|&&i| parts[i].kind == Kind::Env)
            .map(|&i| parts[i].base[3])
            .fold(0.005, f64::max);
        Some(PatchSynth {
            parts,
            order,
            from,
            moved,
            out,
            release,
        })
    }
}

/// One note running an instrument device: what each part holds between samples.
#[derive(Debug, Clone)]
pub struct PatchVoice {
    synth: Arc<PatchSynth>,
    values: Vec<f64>,
    phase: Vec<f64>,
    /// Each filter's last two ins and outs, and the coefficients for the settings it last had.
    filters: Vec<[f64; 4]>,
    cached: Vec<Option<([f64; 3], Coefficients)>>,
    seed: u32,
    rate: f64,
}

/// An envelope's level `t` seconds into a note let go at `off`: up to 1 over attack, down to sustain over decay, then
/// away over release.
fn envelope(t: f64, off: f64, s: &[f64; 5]) -> f64 {
    let (attack, decay, sustain, release) = (s[0], s[1], s[2], s[3]);
    let held = |t: f64| {
        if t < attack {
            t / attack
        } else if decay <= 0.0 {
            sustain
        } else {
            sustain + (1.0 - sustain) * (-(t - attack) / (decay / 4.0)).exp()
        }
    };
    if t < off {
        held(t)
    } else if release <= 0.0 {
        0.0
    } else {
        held(off) * (-(t - off) / (release / 5.0)).exp()
    }
}

impl PatchVoice {
    #[must_use]
    pub fn new(synth: Arc<PatchSynth>, rate: f64, seed: u32) -> PatchVoice {
        let n = synth.parts.len();
        PatchVoice {
            synth,
            values: vec![0.0; n],
            phase: vec![0.0; n],
            filters: vec![[0.0; 4]; n],
            cached: vec![None; n],
            seed: seed | 1,
            rate,
        }
    }

    /// The next sample of a note of `hz`, `t` seconds in and let go at `off`.
    pub fn sample(&mut self, t: f64, off: f64, hz: f64) -> f64 {
        let synth = Arc::clone(&self.synth);
        let dt = 1.0 / self.rate;
        for &i in &synth.order {
            let part = &synth.parts[i];
            let mut ins = [0.0; 2];
            for &(s, port) in &synth.from[i] {
                ins[port] += self.values[s];
            }
            let mut set = part.base;
            for &(s, slot) in &synth.moved[i] {
                set[slot] += self.values[s];
            }
            for (slot, (_, lo, hi, _)) in settings(part.kind).iter().enumerate() {
                set[slot] = set[slot].clamp(*lo, *hi);
            }
            self.values[i] = match part.kind {
                Kind::Output => ins[0],
                Kind::Osc(w) => {
                    let step =
                        (hz * 2f64.powf(set[0] + (set[1] + set[2] / 100.0) / 12.0) * dt).min(0.49);
                    // What comes in bends the phase: frequency modulation, as Operator's oscillators do.
                    let p = (self.phase[i] + ins[0] * set[4] / TAU).rem_euclid(1.0);
                    self.phase[i] = (self.phase[i] + step).fract();
                    set[3]
                        * match w {
                            Wave::Sine => (TAU * p).sin(),
                            Wave::Triangle => crate::voice::triangle(p),
                            Wave::Square => crate::voice::square(p, step) * crate::voice::GIBBS,
                            Wave::Saw => {
                                crate::voice::saw((p + 0.5).fract(), step) * crate::voice::GIBBS
                            }
                        }
                }
                Kind::Noise => {
                    self.seed ^= self.seed << 13;
                    self.seed ^= self.seed >> 17;
                    self.seed ^= self.seed << 5;
                    set[0] * (f64::from(self.seed) / f64::from(u32::MAX) * 2.0 - 1.0)
                }
                Kind::Env => envelope(t, off, &part.base) * set[4],
                Kind::Lfo(w) => {
                    let p = self.phase[i];
                    self.phase[i] = (p + set[0] * dt).fract();
                    set[1]
                        * match w {
                            Wave::Sine => (TAU * p).sin(),
                            Wave::Triangle => crate::voice::triangle(p),
                            Wave::Square => {
                                if p < 0.5 {
                                    1.0
                                } else {
                                    -1.0
                                }
                            }
                            Wave::Saw => 2.0 * p - 1.0,
                        }
                }
                Kind::Gain => ins[0] * set[0],
                Kind::Filter(ft) => {
                    let s = [set[0].min(self.rate * 0.49), set[1], set[2]];
                    let c = match self.cached[i] {
                        Some((was, c)) if was == s => c,
                        _ => {
                            let c = biquad(ft, s[0], s[1], s[2], self.rate);
                            self.cached[i] = Some((s, c));
                            c
                        }
                    };
                    let [x1, x2, y1, y2] = &mut self.filters[i];
                    let y = c[0] * ins[0] + c[1] * *x1 + c[2] * *x2 - c[3] * *y1 - c[4] * *y2;
                    let y = if y.abs() < 1e-20 { 0.0 } else { y };
                    (*x2, *x1, *y2, *y1) = (*x1, ins[0], *y1, y);
                    y
                }
                Kind::Drive => crate::voice::shape(ins[0], set[0]),
                Kind::Mix => ins[0] * (1.0 - set[0]) + ins[1] * set[0],
            };
        }
        self.values[synth.out]
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn synth(json: &str) -> Arc<PatchSynth> {
        Arc::new(PatchSynth::read(&serde_json::from_str(json).unwrap()).unwrap())
    }

    const PLAIN: &str = r#"{ "for": "instrument", "parts": [ {"id":"o","kind":"osc","wave":"sine","level":1}, {"id":"amp","kind":"gain","gain":0},
        {"id":"e","kind":"env","attack":0.01,"decay":0.1,"sustain":0.5,"release":0.2,"depth":1}, {"id":"out","kind":"output"} ],
        "cables": [["o","amp"],["e","amp.gain"],["amp","out"]] }"#;

    #[test]
    fn an_envelope_on_a_gain_shapes_the_note() {
        let s = synth(PLAIN);
        assert!((s.release - 0.2).abs() < 1e-12);
        let mut v = PatchVoice::new(Arc::clone(&s), 1000.0, 1);
        let peak = |v: &mut PatchVoice, from: usize, to: usize| {
            (from..to)
                .map(|k| v.sample(k as f64 / 1000.0, 0.5, 100.0).abs())
                .fold(0.0, f64::max)
        };
        let rising = peak(&mut v, 0, 5);
        let top = peak(&mut v, 5, 30);
        let held = peak(&mut v, 300, 480);
        let gone = peak(&mut v, 700, 760);
        assert!(rising < 0.6 && top > 0.8, "{rising} {top}");
        assert!((held - 0.5).abs() < 0.05, "{held}");
        assert!(gone < 0.02, "{gone}");
    }

    #[test]
    fn an_lfo_on_detune_and_fm_between_oscillators_change_the_sound() {
        let plain = synth(
            r#"{ "parts": [ {"id":"o","kind":"osc","wave":"sine","level":1}, {"id":"out","kind":"output"} ], "cables": [["o","out"]] }"#,
        );
        let fm = synth(
            r#"{ "parts": [ {"id":"m","kind":"osc","wave":"sine","octave":1,"level":1}, {"id":"o","kind":"osc","wave":"sine","level":1,"fm":3},
                {"id":"l","kind":"lfo","rate":5,"depth":50}, {"id":"out","kind":"output"} ], "cables": [["m","o"],["l","o.detune"],["o","out"]] }"#,
        );
        let run = |s: &Arc<PatchSynth>| {
            let mut v = PatchVoice::new(Arc::clone(s), 8000.0, 1);
            (0..800)
                .map(|k| v.sample(k as f64 / 8000.0, 1.0, 220.0))
                .collect::<Vec<f64>>()
        };
        let (a, b) = (run(&plain), run(&fm));
        // The plain sine rises through zero once a cycle: 220 Hz for a tenth of a second is about 22 times.
        let crossings = |x: &[f64]| x.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count();
        assert!((21..=23).contains(&crossings(&a)), "{}", crossings(&a));
        assert!(crossings(&b) > crossings(&a));
        assert!(a.iter().chain(&b).all(|x| x.abs() <= 1.0 + 1e-9));
    }

    #[test]
    fn a_filter_softens_noise_and_a_device_without_an_output_is_left_out() {
        let open = synth(
            r#"{ "parts": [ {"id":"n","kind":"noise","level":1}, {"id":"out","kind":"output"} ], "cables": [["n","out"]] }"#,
        );
        let shut = synth(
            r#"{ "parts": [ {"id":"n","kind":"noise","level":1}, {"id":"f","kind":"filter","type":"lowpass","cutoff":200}, {"id":"out","kind":"output"} ], "cables": [["n","f"],["f","out"]] }"#,
        );
        let energy = |s: &Arc<PatchSynth>| {
            let mut v = PatchVoice::new(Arc::clone(s), 48_000.0, 7);
            (0..4800)
                .map(|k| v.sample(k as f64 / 48_000.0, 1.0, 220.0).powi(2))
                .sum::<f64>()
        };
        assert!(energy(&shut) < energy(&open) * 0.1);
        assert!(
            PatchSynth::read(
                &serde_json::json!({ "parts": [{"id":"o","kind":"osc"}], "cables": [] })
            )
            .is_none()
        );
    }

    #[test]
    fn a_device_track_plays_its_notes_and_rings_on_for_its_release() {
        let song = format!(
            r#"{{"version":2,"tempo":120,"bars":1,"tracks":[{{"id":"t","instrument":"device","device":{PLAIN},"notes":[{{"pitch":57,"start":0,"length":1,"velocity":1}}]}}]}}"#
        );
        let song = crate::song::Song::parse(&song).unwrap();
        assert!(song.tracks[0].patch.is_some());
        let (x, _) = crate::render::render_song(&song, 8000);
        let peak = |a: usize, b: usize| x[a..b].iter().fold(0.0f32, |m, v| m.max(v.abs()));
        // A beat at 120 bpm is half a second: heard while held, still heard just after, gone once the release has run.
        assert!(peak(1000, 3800) > 0.05);
        assert!(peak(4000, 4400) > 0.01);
        assert!(peak(7000, 7900) < 0.001);
    }
}
