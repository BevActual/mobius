//! Control devices: a Workbench device that moves a track's settings, as a modulator of kind `device` with
//! `"for": "control"` (apps/desktop/src/device-format.ts has the format and its checks). Its parts make slow signals
//! (a cycle along the beats, steps, a drift, the track's level) and shape them (adjust, smooth); each `map` part moves
//! one setting by its `amount`, in that setting's units, as a modulator does. The song expands each map into a
//! modulator of its own ([`expand`]), so the rest of the engine moves settings as it always has.

use std::collections::BTreeMap;
use std::sync::Arc;

/// The most settings one control device moves.
pub const MAX_MAPS: usize = 8;

#[derive(Debug, Clone, PartialEq)]
struct Part {
    kind: String,
    nums: BTreeMap<String, f64>,
    words: BTreeMap<String, String>,
}

/// A control device ready to run: its parts in an order where each comes after those feeding it.
#[derive(Debug, Clone, PartialEq)]
pub struct ControlDevice {
    parts: Vec<Part>,
    order: Vec<usize>,
    /// For each part, the parts cabled into its input.
    from: Vec<Vec<usize>>,
    /// For each part, the parts cabled to its settings: (source, setting).
    moved: Vec<Vec<(usize, String)>>,
    /// The map parts: (part, the setting it moves, by how much).
    pub maps: Vec<(usize, String, f64)>,
}

impl ControlDevice {
    /// A control device from its file, or None when it has nothing to move.
    #[must_use]
    pub fn read(v: &serde_json::Value) -> Option<ControlDevice> {
        let mut parts = Vec::new();
        let mut ids: BTreeMap<String, usize> = BTreeMap::new();
        for p in v.get("parts")?.as_array()?.iter().take(24) {
            let (Some(id), Some(kind)) = (
                p.get("id").and_then(|x| x.as_str()),
                p.get("kind").and_then(|x| x.as_str()),
            ) else {
                continue;
            };
            let mut nums = BTreeMap::new();
            let mut words = BTreeMap::new();
            for (k, x) in p.as_object()? {
                if let Some(n) = x.as_f64() {
                    nums.insert(k.clone(), n);
                } else if let Some(s) = x.as_str() {
                    words.insert(k.clone(), s.to_string());
                }
            }
            ids.insert(id.to_string(), parts.len());
            parts.push(Part {
                kind: kind.to_string(),
                nums,
                words,
            });
        }
        let mut from = vec![Vec::new(); parts.len()];
        let mut moved = vec![Vec::new(); parts.len()];
        for c in v
            .get("cables")
            .and_then(|x| x.as_array())
            .into_iter()
            .flatten()
            .take(48)
        {
            let (Some(a), Some(b)) = (
                c.get(0).and_then(|x| x.as_str()),
                c.get(1).and_then(|x| x.as_str()),
            ) else {
                continue;
            };
            let Some(&src) = ids.get(a) else { continue };
            let (to, param) = b.split_once('.').map_or((b, None), |(t, p)| (t, Some(p)));
            let Some(&dst) = ids.get(to) else { continue };
            match param {
                Some(p) => moved[dst].push((src, p.to_string())),
                None => from[dst].push(src),
            }
        }
        // Kahn's order over every cable; a loop (which the format refuses) leaves its parts out.
        let feeds = |j: usize| {
            from[j]
                .iter()
                .copied()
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
        let maps: Vec<(usize, String, f64)> = parts
            .iter()
            .enumerate()
            .filter(|(i, p)| p.kind == "map" && order.contains(i))
            .filter_map(|(i, p)| {
                let target = p.words.get("target")?.clone();
                let amount = p
                    .nums
                    .get("amount")
                    .copied()
                    .filter(|a| a.is_finite() && *a != 0.0)?;
                Some((i, target, amount))
            })
            .take(MAX_MAPS)
            .collect();
        (!maps.is_empty()).then_some(ControlDevice {
            parts,
            order,
            from,
            moved,
            maps,
        })
    }
}

/// A control device running: what each part holds between samples.
#[derive(Debug, Clone)]
pub struct ControlState {
    device: Arc<ControlDevice>,
    values: Vec<f64>,
    /// Smooth and follow levels, and a drift's last step and where it glides from.
    held: Vec<f64>,
    step: Vec<i64>,
    from: Vec<f64>,
    sample_rate: f64,
}

/// A number in 0..1 from a step and a part, the same each time the song plays.
fn roll(step: i64, part: usize) -> f64 {
    let mut x = (step as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (part as u64 + 1).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x ^= x >> 30;
    x = x.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x ^= x >> 27;
    x = x.wrapping_mul(0x94D0_49BB_1331_11EB);
    x ^= x >> 31;
    (x >> 11) as f64 / (1u64 << 53) as f64
}

fn shape(name: &str, p: f64) -> f64 {
    match name {
        "triangle" => {
            let q = (p + 0.25).fract();
            if q < 0.5 {
                4.0 * q - 1.0
            } else {
                3.0 - 4.0 * q
            }
        }
        "square" => {
            if p < 0.5 {
                1.0
            } else {
                -1.0
            }
        }
        "saw" => 2.0 * p - 1.0,
        "ramp" => 1.0 - 2.0 * p,
        _ => (p * std::f64::consts::TAU).sin(),
    }
}

impl ControlState {
    #[must_use]
    pub fn new(device: Arc<ControlDevice>, sample_rate: u32) -> ControlState {
        let n = device.parts.len();
        ControlState {
            device,
            values: vec![0.0; n],
            held: vec![0.0; n],
            step: vec![i64::MIN; n],
            from: vec![0.0; n],
            sample_rate: f64::from(sample_rate.max(1)),
        }
    }

    /// One sample on: `beat` is the song's beat, `level` the track's level (0 to 1). Gives what map `out` sends.
    pub fn step(&mut self, beat: f64, level: f64, out: usize) -> f64 {
        let dev = Arc::clone(&self.device);
        for &i in &dev.order {
            let p = &dev.parts[i];
            let input: f64 = dev.from[i].iter().map(|&s| self.values[s]).sum();
            let num = |k: &str, lo: f64, hi: f64, start: f64| {
                let moved: f64 = dev.moved[i]
                    .iter()
                    .filter(|(_, n)| n == k)
                    .map(|(s, _)| self.values[*s])
                    .sum();
                (p.nums.get(k).copied().unwrap_or(start) + moved).clamp(lo, hi)
            };
            let share = |seconds: f64, rate: f64| 1.0 - (-1.0 / (seconds.max(0.0005) * rate)).exp();
            self.values[i] = match p.kind.as_str() {
                "cycle" => {
                    let rate = num("rate", 0.0625, 64.0, 4.0);
                    shape(
                        p.words.get("shape").map_or("sine", String::as_str),
                        (beat / rate + num("phase", 0.0, 1.0, 0.0)).rem_euclid(1.0),
                    )
                }
                "steps" => {
                    let count = num("count", 1.0, 8.0, 4.0).round() as i64;
                    let at = (beat / num("rate", 0.0625, 16.0, 1.0)).floor() as i64;
                    let k = at.rem_euclid(count) + 1;
                    num(&format!("s{k}"), -1.0, 1.0, 0.0)
                }
                "drift" => {
                    let at = beat / num("rate", 0.0625, 64.0, 1.0);
                    let step = at.floor() as i64;
                    if step != self.step[i] {
                        self.from[i] = if self.step[i] == i64::MIN {
                            roll(step - 1, i) * 2.0 - 1.0
                        } else {
                            roll(self.step[i], i) * 2.0 - 1.0
                        };
                        self.step[i] = step;
                    }
                    let to = roll(step, i) * 2.0 - 1.0;
                    let glide = num("glide", 0.0, 1.0, 0.5);
                    let t = if glide <= 0.0 {
                        1.0
                    } else {
                        (at.fract() / glide).min(1.0)
                    };
                    self.from[i] + (to - self.from[i]) * t
                }
                "follow" => {
                    let now = level.clamp(0.0, 1.0);
                    let s = if now > self.held[i] {
                        share(num("attack", 0.001, 1.0, 0.01), self.sample_rate)
                    } else {
                        share(num("release", 0.01, 4.0, 0.3), self.sample_rate)
                    };
                    self.held[i] += (now - self.held[i]) * s;
                    self.held[i]
                }
                "adjust" => input * num("times", -2.0, 2.0, 1.0) + num("plus", -1.0, 1.0, 0.0),
                "smooth" => {
                    let s = share(num("time", 0.0, 2.0, 0.1), self.sample_rate);
                    self.held[i] += (input - self.held[i]) * s;
                    self.held[i]
                }
                "map" => input.clamp(-1.0, 1.0),
                _ => 0.0,
            };
        }
        self.values.get(out).copied().unwrap_or(0.0)
    }
}

/// A track's modulators with each control device in place of the modulators its maps make: one for each setting it
/// moves, each running the device and taking that map's signal.
#[must_use]
pub fn expand(mods: Vec<crate::song::Modulator>) -> Vec<crate::song::Modulator> {
    mods.into_iter()
        .flat_map(|m| {
            if m.kind != "device" {
                return vec![m];
            }
            let Some(dev) = m.device.as_ref().and_then(ControlDevice::read) else {
                return Vec::new();
            };
            let dev = Arc::new(dev);
            dev.maps
                .iter()
                .map(|(part, target, amount)| crate::song::Modulator {
                    target: target.clone(),
                    amount: *amount,
                    control: Some((Arc::clone(&dev), *part)),
                    device: None,
                    ..m.clone()
                })
                .collect()
        })
        .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn device(json: &str) -> Arc<ControlDevice> {
        Arc::new(ControlDevice::read(&serde_json::from_str(json).unwrap()).unwrap())
    }

    #[test]
    fn a_cycle_scaled_and_mapped_to_two_settings() {
        let d = device(
            r#"{ "for": "control", "parts": [ {"id":"c","kind":"cycle","rate":4,"shape":"saw","phase":0},
                {"id":"half","kind":"adjust","times":0.5,"plus":0}, {"id":"vol","kind":"map","target":"volume","amount":0.2},
                {"id":"pan","kind":"map","target":"pan","amount":-1} ],
              "cables": [["c","half"],["half","vol"],["c","pan"]] }"#,
        );
        assert_eq!(
            d.maps
                .iter()
                .map(|(_, t, a)| (t.as_str(), *a))
                .collect::<Vec<_>>(),
            vec![("volume", 0.2), ("pan", -1.0)]
        );
        let (vol, pan) = (d.maps[0].0, d.maps[1].0);
        let mut s = ControlState::new(Arc::clone(&d), 48000);
        // A saw over four beats: -1 at the start, 0 halfway, near 1 at the end; halved on its way to volume.
        assert!((s.step(0.0, 0.0, vol) + 0.5).abs() < 1e-9);
        assert!((s.step(2.0, 0.0, pan) - 0.0).abs() < 1e-9);
        assert!((s.step(3.0, 0.0, vol) - 0.25).abs() < 1e-9);
    }

    #[test]
    fn steps_go_round_and_a_drift_is_the_same_each_time() {
        let d = device(
            r#"{ "parts": [ {"id":"s","kind":"steps","rate":1,"count":3,"s1":1,"s2":-0.5,"s3":0.25}, {"id":"m","kind":"map","target":"volume","amount":0.1},
                {"id":"d","kind":"drift","rate":1,"glide":0}, {"id":"n","kind":"map","target":"pan","amount":1} ],
              "cables": [["s","m"],["d","n"]] }"#,
        );
        let (m, n) = (d.maps[0].0, d.maps[1].0);
        let mut s = ControlState::new(Arc::clone(&d), 48000);
        let got: Vec<f64> = [0.5, 1.5, 2.5, 3.5]
            .iter()
            .map(|b| s.step(*b, 0.0, m))
            .collect();
        assert_eq!(got, vec![1.0, -0.5, 0.25, 1.0]);
        let a: Vec<f64> = (0..8).map(|k| s.step(f64::from(k) + 0.5, 0.0, n)).collect();
        let mut t = ControlState::new(Arc::clone(&d), 48000);
        let b: Vec<f64> = (0..8).map(|k| t.step(f64::from(k) + 0.5, 0.0, n)).collect();
        assert_eq!(a, b);
        assert!(a.iter().all(|v| (-1.0..=1.0).contains(v)) && a.windows(2).any(|w| w[0] != w[1]));
    }

    #[test]
    fn follow_rises_with_the_level_and_a_device_with_no_map_is_left_out() {
        let d = device(
            r#"{ "parts": [ {"id":"f","kind":"follow","attack":0.001,"release":0.3}, {"id":"m","kind":"map","target":"volume","amount":-0.5} ], "cables": [["f","m"]] }"#,
        );
        let m = d.maps[0].0;
        let mut s = ControlState::new(Arc::clone(&d), 1000);
        let mut v = 0.0;
        for _ in 0..50 {
            v = s.step(0.0, 0.8, m);
        }
        assert!(v > 0.79, "{v}");
        assert!(
            ControlDevice::read(
                &serde_json::json!({ "parts": [{"id":"c","kind":"cycle"}], "cables": [] })
            )
            .is_none()
        );
    }

    #[test]
    fn a_song_expands_its_control_device_and_it_moves_the_volume() {
        let song = |mods: &str| {
            crate::song::Song::parse(&format!(
                r#"{{"version":2,"tempo":120,"bars":2,"tracks":[{{"id":"t","instrument":"lead","notes":[{{"pitch":60,"start":0,"length":8,"velocity":1}}],"mods":{mods}}}]}}"#
            ))
            .unwrap()
        };
        let duck = r#"[{"kind":"device","device":{"for":"control","parts":[{"id":"c","kind":"cycle","rate":1,"shape":"square"},
            {"id":"v","kind":"map","target":"volume","amount":-0.8},{"id":"p","kind":"map","target":"pan","amount":0.5}],
            "cables":[["c","v"],["c","p"]]}}]"#;
        let moved = song(duck);
        assert_eq!(
            moved.tracks[0]
                .mods
                .iter()
                .map(|m| m.target.as_str())
                .collect::<Vec<_>>(),
            vec!["volume", "pan"]
        );
        let (still, _) = crate::render::render_song(&song("[]"), 8000);
        let (ducked, _) = crate::render::render_song(&moved, 8000);
        // The square is up for the first half of each beat, so the map's -0.8 turns the volume down then.
        let energy = |x: &[f32], a: usize, b: usize| {
            x[a..b].iter().map(|v| f64::from(*v).powi(2)).sum::<f64>()
        };
        let (a, b) = (400, 1600); // inside the first half of beat 1 at 120 bpm and 8 kHz
        assert!(energy(&ducked, a, b) < energy(&still, a, b) * 0.5);
    }
}
