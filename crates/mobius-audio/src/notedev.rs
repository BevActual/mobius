//! Notes devices: a Workbench device that a track's notes go through before its instrument, as a MIDI effect of kind
//! `device` with `"for": "notes"` (apps/desktop/src/device-format.ts has the format and its checks). Its parts take
//! notes in and send notes on; a `wave` part moves another part's setting along the song's beats instead. Like the
//! other MIDI effects it is worked out as the song loads, one note at a time, so the notes as written stay in the song.

use std::collections::BTreeMap;

use serde::Deserialize;

use crate::song::Note;

/// The most notes one note may turn into, however the parts are wired, so a patch can't flood the instrument.
pub const MAX_NOTES_OUT: usize = 128;

/// The scales a `scale` part can keep notes in, as steps from its base (device-format.ts `NOTE_SCALES`).
fn scale_steps(name: &str) -> &'static [i32] {
    match name {
        "minor" => &[0, 2, 3, 5, 7, 8, 10],
        "dorian" => &[0, 2, 3, 5, 7, 9, 10],
        "mixolydian" => &[0, 2, 4, 5, 7, 9, 10],
        "pentatonic" => &[0, 2, 4, 7, 9],
        "minorPentatonic" => &[0, 3, 5, 7, 10],
        "blues" => &[0, 3, 5, 6, 7, 10],
        "harmonic" => &[0, 2, 3, 5, 7, 8, 11],
        _ => &[0, 2, 4, 5, 7, 9, 11],
    }
}

/// A number setting's range, for clamping once a wave has moved it (device-format.ts `PART_KINDS`).
fn range(kind: &str, param: &str) -> (f64, f64) {
    match (kind, param) {
        ("transpose", "shift") => (-48.0, 48.0),
        ("velocity", "scale") => (0.0, 4.0),
        ("velocity", "add") => (-1.0, 1.0),
        ("length", "scale") => (0.05, 8.0),
        ("later", "time") => (0.0, 8.0),
        ("echo", "repeats") => (1.0, 16.0),
        ("echo", "time") => (0.0625, 4.0),
        ("echo", "decay") | ("chance" | "random", "chance") | ("keep", "softest" | "loudest") => {
            (0.0, 1.0)
        }
        ("echo", "shift") => (-24.0, 24.0),
        ("keep", "lowest" | "highest") => (0.0, 127.0),
        ("scale", "base") => (0.0, 11.0),
        ("random", "amount") => (0.0, 24.0),
        ("wave", "rate") => (0.25, 64.0),
        ("wave", "depth") => (0.0, 48.0),
        _ => (f64::MIN, f64::MAX),
    }
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
struct RawPart {
    id: String,
    kind: String,
    #[serde(flatten)]
    settings: BTreeMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
struct RawDevice {
    #[serde(default)]
    parts: Vec<RawPart>,
    #[serde(default)]
    cables: Vec<(String, String)>,
}

#[derive(Debug, Clone, PartialEq)]
struct Part {
    kind: String,
    nums: BTreeMap<String, f64>,
    words: BTreeMap<String, String>,
}

/// A notes device ready to play: its parts in the order notes reach them, where each takes its notes from, and which
/// waves move which settings.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(try_from = "RawDevice")]
pub struct NoteDevice {
    parts: Vec<Part>,
    /// The parts in an order where every part comes after those it takes notes from.
    order: Vec<usize>,
    /// For each part, the parts whose notes go into it.
    from: Vec<Vec<usize>>,
    /// For each part, the waves moving its settings: (wave part, setting).
    moved: Vec<Vec<(usize, String)>>,
    input: usize,
    output: usize,
}

impl TryFrom<RawDevice> for NoteDevice {
    type Error = String;

    fn try_from(raw: RawDevice) -> Result<Self, String> {
        let mut parts = Vec::new();
        let mut ids: BTreeMap<String, usize> = BTreeMap::new();
        for p in raw.parts.iter().take(24) {
            let mut nums = BTreeMap::new();
            let mut words = BTreeMap::new();
            for (k, v) in &p.settings {
                if let Some(n) = v.as_f64() {
                    nums.insert(k.clone(), n);
                } else if let Some(s) = v.as_str() {
                    words.insert(k.clone(), s.to_string());
                }
            }
            ids.insert(p.id.clone(), parts.len());
            parts.push(Part {
                kind: p.kind.clone(),
                nums,
                words,
            });
        }
        let find = |kind: &str| {
            parts
                .iter()
                .position(|p| p.kind == kind)
                .ok_or_else(|| format!("no {kind} part"))
        };
        let (input, output) = (find("input")?, find("output")?);
        let mut from = vec![Vec::new(); parts.len()];
        let mut moved = vec![Vec::new(); parts.len()];
        for (a, b) in raw.cables.iter().take(48) {
            let Some(&src) = ids.get(a) else { continue };
            let (to, param) = match b.split_once('.') {
                Some((t, p)) => (t, Some(p)),
                None => (b.as_str(), None),
            };
            let Some(&dst) = ids.get(to) else { continue };
            match (parts[src].kind.as_str(), param) {
                ("wave", Some(p)) => moved[dst].push((src, p.to_string())),
                ("wave" | "output", _) | (_, Some(_)) => {}
                _ => from[dst].push(src),
            }
        }
        // Kahn's order over the note cables; a loop (which the format refuses) leaves its parts out.
        let mut waiting: Vec<usize> = from.iter().map(Vec::len).collect();
        let mut order = Vec::with_capacity(parts.len());
        let mut ready: Vec<usize> = (0..parts.len()).filter(|&i| waiting[i] == 0).collect();
        while let Some(i) = ready.pop() {
            order.push(i);
            for (j, srcs) in from.iter().enumerate() {
                for &s in srcs {
                    if s == i {
                        waiting[j] -= 1;
                        if waiting[j] == 0 {
                            ready.push(j);
                        }
                    }
                }
            }
        }
        Ok(NoteDevice {
            parts,
            order,
            from,
            moved,
            input,
            output,
        })
    }
}

/// A wave's value at `beat`: -1 to 1 (`random` holds one value per cycle).
fn wave_at(shape: &str, rate: f64, beat: f64, seed: usize) -> f64 {
    let cycle = beat / rate.max(0.25);
    let phase = cycle.rem_euclid(1.0);
    match shape {
        "triangle" => 1.0 - 4.0 * (phase - 0.5).abs(),
        "square" => {
            if phase < 0.5 {
                1.0
            } else {
                -1.0
            }
        }
        "saw" => 2.0 * phase - 1.0,
        "random" => {
            crate::groove::roll(u8::try_from(seed % 128).unwrap_or(0), cycle.floor()) * 2.0 - 1.0
        }
        _ => (phase * std::f64::consts::TAU).sin(),
    }
}

impl NoteDevice {
    /// A part's number setting for a note: as set, moved by the waves cabled to it at the note's start, kept in range.
    fn num(&self, i: usize, name: &str, n: &Note) -> f64 {
        let p = &self.parts[i];
        let (lo, hi) = range(&p.kind, name);
        let mut v = p.nums.get(name).copied().unwrap_or(0.0);
        for (w, param) in &self.moved[i] {
            if param == name {
                let wp = &self.parts[*w];
                let get = |k: &str| wp.nums.get(k).copied().unwrap_or(0.0);
                v += get("depth")
                    * wave_at(
                        wp.words.get("shape").map_or("sine", String::as_str),
                        get("rate"),
                        n.from.unwrap_or(n.start),
                        *w,
                    );
            }
        }
        v.clamp(lo, hi)
    }

    /// One note through the device: the notes that come out of its output.
    #[must_use]
    pub fn play(&self, n: &Note, nth: usize) -> Vec<Note> {
        let mut held: Vec<Vec<Note>> = vec![Vec::new(); self.parts.len()];
        for &i in &self.order {
            let notes: Vec<Note> = if i == self.input {
                vec![n.clone()]
            } else {
                self.from[i]
                    .iter()
                    .flat_map(|&s| held[s].iter().cloned())
                    .take(MAX_NOTES_OUT)
                    .collect()
            };
            held[i] = notes
                .iter()
                .flat_map(|m| self.part(i, m, nth))
                .take(MAX_NOTES_OUT)
                .collect();
        }
        std::mem::take(&mut held[self.output])
    }

    fn part(&self, i: usize, n: &Note, nth: usize) -> Vec<Note> {
        let p = &self.parts[i];
        let num = |k: &str| self.num(i, k, n);
        let pitched = |shift: f64| -> Option<u8> {
            let to = i32::from(n.pitch) + shift.round() as i32;
            u8::try_from(to).ok().filter(|p| *p <= 127)
        };
        // Rolls that come out the same each time the song plays, different for each part.
        let roll = |salt: u8| {
            crate::groove::roll(
                n.pitch.wrapping_add(salt).wrapping_add(i as u8 * 31),
                n.from.unwrap_or(n.start) + nth as f64 * 1e-3,
            )
        };
        match p.kind.as_str() {
            "transpose" => pitched(num("shift"))
                .map(|pitch| Note { pitch, ..n.clone() })
                .into_iter()
                .collect(),
            "velocity" => {
                let v = (n.velocity * num("scale") + num("add")).clamp(0.0, 1.0);
                if v <= 0.0 {
                    Vec::new()
                } else {
                    vec![Note {
                        velocity: v,
                        ..n.clone()
                    }]
                }
            }
            "length" => vec![Note {
                length: (n.length * num("scale")).max(1.0 / 64.0),
                ..n.clone()
            }],
            "later" => vec![Note {
                start: n.start + num("time"),
                from: Some(n.from.unwrap_or(n.start)),
                ..n.clone()
            }],
            "echo" => {
                let (repeats, time, decay, shift) = (
                    num("repeats").round() as usize,
                    num("time"),
                    num("decay"),
                    num("shift"),
                );
                let mut out = vec![n.clone()];
                let mut v = n.velocity;
                for k in 1..=repeats {
                    v *= decay;
                    if v < 1.0 / 127.0 {
                        break;
                    }
                    let Some(pitch) = pitched(shift * k as f64) else {
                        break;
                    };
                    out.push(Note {
                        pitch,
                        start: n.start + time * k as f64,
                        velocity: v,
                        from: Some(n.from.unwrap_or(n.start)),
                        ..n.clone()
                    });
                }
                out
            }
            "chance" => (roll(7) < num("chance"))
                .then(|| n.clone())
                .into_iter()
                .collect(),
            "keep" => {
                let (pitch, vel) = (f64::from(n.pitch), n.velocity);
                let keep = pitch >= num("lowest")
                    && pitch <= num("highest")
                    && vel >= num("softest") - 1e-9
                    && vel <= num("loudest") + 1e-9;
                keep.then(|| n.clone()).into_iter().collect()
            }
            "scale" => {
                let steps = scale_steps(p.words.get("scale").map_or("major", String::as_str));
                let base = num("base").round() as i32;
                let pitch = i32::from(n.pitch);
                // The scale's note at or below it.
                let at = (pitch - base).rem_euclid(12);
                let step = steps
                    .iter()
                    .copied()
                    .filter(|s| *s <= at)
                    .max()
                    .unwrap_or(0);
                u8::try_from(pitch - (at - step))
                    .ok()
                    .map(|pitch| Note { pitch, ..n.clone() })
                    .into_iter()
                    .collect()
            }
            "random" => {
                if roll(11) >= num("chance") {
                    return vec![n.clone()];
                }
                let amount = num("amount").round();
                let by =
                    ((roll(13) * (2.0 * amount + 1.0)).floor() - amount).clamp(-amount, amount);
                vec![Note {
                    pitch: pitched(by).unwrap_or(n.pitch),
                    ..n.clone()
                }]
            }
            // Input and output pass notes on; a wave sends none.
            "wave" => Vec::new(),
            _ => vec![n.clone()],
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn device(json: &str) -> NoteDevice {
        serde_json::from_str(json).unwrap()
    }
    fn note(pitch: u8, start: f64) -> Note {
        Note {
            pitch,
            start,
            length: 1.0,
            velocity: 0.8,
            chance: 1.0,
            repeat: 0,
            from: None,
            expression: crate::song::Expression::default(),
        }
    }

    #[test]
    fn parallel_paths_layer_an_octave_and_an_echo_fades() {
        let d = device(
            r#"{ "parts": [ {"id":"in","kind":"input"}, {"id":"up","kind":"transpose","shift":12},
                {"id":"echo","kind":"echo","repeats":2,"time":0.5,"decay":0.5,"shift":0}, {"id":"out","kind":"output"} ],
              "cables": [["in","out"],["in","up"],["up","echo"],["echo","out"]] }"#,
        );
        let mut out = d.play(&note(60, 1.0), 0);
        out.sort_by(|a, b| a.start.total_cmp(&b.start).then(a.pitch.cmp(&b.pitch)));
        let got: Vec<(u8, f64, f64)> = out
            .iter()
            .map(|n| (n.pitch, n.start, (n.velocity * 100.0).round() / 100.0))
            .collect();
        assert_eq!(
            got,
            vec![
                (60, 1.0, 0.8),
                (72, 1.0, 0.8),
                (72, 1.5, 0.4),
                (72, 2.0, 0.2)
            ]
        );
    }

    #[test]
    fn keep_scale_and_a_wave_moving_a_setting() {
        let d = device(
            r#"{ "parts": [ {"id":"in","kind":"input"}, {"id":"hi","kind":"keep","lowest":60,"highest":127,"softest":0,"loudest":1},
                {"id":"sc","kind":"scale","base":0,"scale":"minor"}, {"id":"t","kind":"transpose","shift":0},
                {"id":"w","kind":"wave","rate":4,"depth":12,"shape":"square"}, {"id":"out","kind":"output"} ],
              "cables": [["in","hi"],["hi","sc"],["sc","t"],["t","out"],["w","t.shift"]] }"#,
        );
        assert!(
            d.play(&note(48, 0.0), 0).is_empty(),
            "below the lowest is kept out"
        );
        // E is not in C minor: down to E flat; the square wave is up for the first half of each four beats.
        assert_eq!(d.play(&note(64, 0.0), 0)[0].pitch, 63 + 12);
        assert_eq!(d.play(&note(64, 2.5), 0)[0].pitch, 63 - 12);
    }

    #[test]
    fn chance_is_the_same_each_time_and_a_flood_is_capped() {
        let d = device(
            r#"{ "parts": [ {"id":"in","kind":"input"}, {"id":"c","kind":"chance","chance":0.5}, {"id":"out","kind":"output"} ], "cables": [["in","c"],["c","out"]] }"#,
        );
        let kept: Vec<usize> = (0..64)
            .map(|k| d.play(&note(60, f64::from(k) * 0.25), k as usize).len())
            .collect();
        let again: Vec<usize> = (0..64)
            .map(|k| d.play(&note(60, f64::from(k) * 0.25), k as usize).len())
            .collect();
        assert_eq!(kept, again);
        let some = kept.iter().sum::<usize>();
        assert!(some > 16 && some < 48, "about half: {some}");
        let flood = device(
            r#"{ "parts": [ {"id":"in","kind":"input"}, {"id":"a","kind":"echo","repeats":16,"time":0.0625,"decay":1},
                {"id":"b","kind":"echo","repeats":16,"time":0.0625,"decay":1}, {"id":"out","kind":"output"} ],
              "cables": [["in","a"],["a","b"],["b","out"]] }"#,
        );
        assert_eq!(flood.play(&note(60, 0.0), 0).len(), MAX_NOTES_OUT);
    }
}
