//! The Sampler: a recorded sound played from notes (Live 12 manual, 36.8 "Working with Samples", which describes
//! Simpler). A track with `kind: "sampler"` plays its `sampler` sound, and a drum pad can hold a sound of its own in
//! place of its synthesised drum (25.6.1 "Pad View": a sample dropped on a pad plays from that pad's note).
//!
//! Simpler's three modes, as 36.8 describes them:
//! - **Classic**, the default: polyphonic, with an ADSR envelope (the track's `sound` attack, decay, sustain and
//!   release) and an optional loop, so a held note sustains.
//! - **One-Shot**: monophonic; a note plays the whole region whatever its length (Trigger), or fades out when the
//!   note ends (Gate), with a fade in and a fade out.
//! - **Slicing** (36.8.3): the region cut at `slices` (seconds of the file, the first at the region's start), each
//!   slice played at its own pitch from its own note, the first from C1 (MIDI 36) up, as Trigger or Gate with One-Shot's
//!   fades. `playback` is `"mono"` (the default: a slice cuts the one before), `"poly"` (slices play together) or
//!   `"thru"` (monophonic, a slice playing on through the rest of the region).
//!
//! And a fourth of Mobius's own, after granular instruments such as Live 12's Granulator III:
//! - **Grain**: the region read as a cloud of short overlapping grains (`grain`), each a little window of the sound
//!   from around a `position` in it, `spray` scattering where, `size` seconds long, `density` a second, played at the
//!   note's pitch and panned about by `spread`; `scan` moves the position through the region while the key is held.
//!   A note keeps the Classic envelope.
//!
//! The sound plays at its own pitch on its `root` note (C3, MIDI 60, unless the file says), a semitone higher for each
//! note above, re-pitched like a turntable. Its region is `start` to `end` in seconds of the file; a Classic loop goes
//! round from `loopStart` to the region's end.

use std::sync::Arc;

use serde::Deserialize;

use crate::song::{AutoPoint, Expression, auto_value_at};
use crate::wav::Sound;

/// A sampler's settings in the song file.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SamplerSound {
    /// Relative to the song's folder, as an audio clip's file is.
    pub file: String,
    /// `"classic"` (the default), `"oneshot"` or `"slice"`.
    #[serde(default)]
    pub mode: Option<String>,
    /// The note that plays the sound at its own pitch.
    #[serde(default = "root")]
    pub root: u8,
    #[serde(default)]
    pub gain_db: f64,
    /// The region played, in seconds of the file; no end is the file's end.
    #[serde(default)]
    pub start: f64,
    #[serde(default)]
    pub end: Option<f64>,
    /// Classic: go round from `loop_start` (seconds of the file) to the region's end while the note is held.
    #[serde(default, rename = "loop")]
    pub looped: bool,
    #[serde(default)]
    pub loop_start: Option<f64>,
    /// One-Shot: fade out when the note ends, rather than playing on.
    #[serde(default)]
    pub gate: bool,
    /// One-Shot: seconds to fade in from the start, and to fade out before the region's end (or after a gated note).
    #[serde(default)]
    pub fade_in: f64,
    #[serde(default)]
    pub fade_out: f64,
    /// Slicing: where each slice starts, in seconds of the file.
    #[serde(default)]
    pub slices: Vec<f64>,
    /// Slicing: `"mono"`, `"poly"` or `"thru"`.
    #[serde(default)]
    pub playback: Option<String>,
    /// Grain: how the grains are read.
    #[serde(default)]
    pub grain: Option<GrainSettings>,
}

/// Grain's settings in the song file.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GrainSettings {
    /// Where in the region grains are read from, 0 (its start) to 1 (its end).
    pub position: f64,
    /// How far from there each grain may start, 0 to 1 of the region.
    pub spray: f64,
    /// Each grain's length in seconds, 0.01 to 0.5.
    pub size: f64,
    /// Grains a second, 1 to 100.
    pub density: f64,
    /// How fast the position moves while the key is held, -1 to 1: at 1, through the whole region in a second.
    pub scan: f64,
    /// How far each grain is panned at random, 0 to 1.
    pub spread: f64,
}

impl Default for GrainSettings {
    fn default() -> GrainSettings {
        GrainSettings {
            position: 0.3,
            spray: 0.05,
            size: 0.08,
            density: 30.0,
            scan: 0.0,
            spread: 0.3,
        }
    }
}

impl GrainSettings {
    #[must_use]
    pub fn clamped(self) -> GrainSettings {
        let fit =
            |v: f64, lo: f64, hi: f64, or: f64| if v.is_finite() { v.clamp(lo, hi) } else { or };
        let d = GrainSettings::default();
        GrainSettings {
            position: fit(self.position, 0.0, 1.0, d.position),
            spray: fit(self.spray, 0.0, 1.0, d.spray),
            size: fit(self.size, 0.01, 0.5, d.size),
            density: fit(self.density, 1.0, 100.0, d.density),
            scan: fit(self.scan, -1.0, 1.0, 0.0),
            spread: fit(self.spread, 0.0, 1.0, d.spread),
        }
    }
}

/// The most grains sounding at once in a note; past it, a new grain waits for one to end.
const GRAINS: usize = 32;

/// One grain sounding: where in the file it reads, how many output frames it has played of how many, and its gains.
#[derive(Debug, Clone, Copy, Default)]
struct Grain {
    at: f64,
    age: f64,
    len: f64,
    sides: (f32, f32),
}

/// A Grain note's cloud: its grains, frames until the next starts, where the position is now (frames of the file), and
/// its dice.
#[derive(Debug, Clone)]
struct Cloud {
    grains: [Grain; GRAINS],
    next: f64,
    head: f64,
    seed: u32,
}

impl Cloud {
    /// The next of its dice, 0 to 1.
    fn roll(&mut self) -> f64 {
        let mut x = self.seed;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.seed = x;
        f64::from(x) / f64::from(u32::MAX)
    }
}

/// The note the first slice plays from (C1).
pub const FIRST_SLICE: u8 = 36;
/// The most slices a sampler has, as Simpler's 64 pads.
pub const MAX_SLICES: usize = 64;

const fn root() -> u8 {
    60
}

/// An ADSR envelope in seconds and a sustain level from 0 to 1.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Adsr {
    pub attack: f64,
    pub decay: f64,
    pub sustain: f64,
    pub release: f64,
}

impl Default for Adsr {
    /// Simpler's sound as it comes: a click-free start and a short release.
    fn default() -> Adsr {
        Adsr {
            attack: 0.001,
            decay: 0.0,
            sustain: 1.0,
            release: 0.05,
        }
    }
}

/// A sampler ready to play: its settings in frames of its sound, and the sound.
#[derive(Clone)]
pub struct Sampler {
    sound: Arc<Sound>,
    oneshot: bool,
    /// Slicing: each slice's first frame, in order, and how they play.
    slices: Vec<f64>,
    poly: bool,
    thru: bool,
    root: f64,
    gain: f64,
    start: f64,
    end: f64,
    /// Where a held Classic note goes back to at the region's end.
    loop_start: Option<f64>,
    gate: bool,
    fade_in: f64,
    fade_out: f64,
    env: Adsr,
    /// Grain mode's settings.
    grain: Option<GrainSettings>,
}

impl Sampler {
    /// `settings` playing `sound`, with a Classic note shaped by `env`.
    #[must_use]
    pub fn new(settings: &SamplerSound, sound: Arc<Sound>, env: Adsr) -> Sampler {
        let rate = sound.rate;
        let length = sound.left.len() as f64;
        let start = (settings.start.max(0.0) * rate).min(length);
        let end = settings
            .end
            .map_or(length, |e| (e * rate).clamp(start, length));
        let slicing = settings.mode.as_deref() == Some("slice");
        // Slices inside the region, in order, each a few frames apart at least.
        let mut slices: Vec<f64> = if slicing {
            settings
                .slices
                .iter()
                .filter(|s| s.is_finite())
                .map(|s| (s * rate).clamp(start, end))
                .collect()
        } else {
            Vec::new()
        };
        slices.sort_by(f64::total_cmp);
        slices.dedup_by(|a, b| *a - *b < 2.0);
        slices.retain(|s| end - s >= 2.0);
        slices.truncate(MAX_SLICES);
        if slicing && slices.is_empty() {
            slices.push(start);
        }
        let playback = settings.playback.as_deref();
        let oneshot = slicing || settings.mode.as_deref() == Some("oneshot");
        let loop_start = (settings.looped && !oneshot)
            .then(|| (settings.loop_start.unwrap_or(settings.start) * rate).clamp(start, end))
            .filter(|l| end - l > 1.0);
        Sampler {
            sound,
            oneshot,
            slices,
            poly: playback == Some("poly"),
            thru: playback == Some("thru"),
            root: f64::from(settings.root),
            gain: 10f64.powf(settings.gain_db.clamp(-70.0, 24.0) / 20.0),
            start,
            end,
            loop_start,
            gate: settings.gate,
            fade_in: settings.fade_in.max(0.0),
            fade_out: settings.fade_out.max(0.0),
            env,
            grain: (settings.mode.as_deref() == Some("grain"))
                .then(|| settings.grain.unwrap_or_default().clamped()),
        }
    }

    /// The note that plays the sound at its own pitch.
    #[must_use]
    pub fn root(&self) -> u8 {
        self.root as u8
    }

    /// Whether a new note cuts the one before (One-Shot is monophonic, and Slicing but in Poly).
    #[must_use]
    pub fn monophonic(&self) -> bool {
        self.oneshot && !(self.slicing() && self.poly)
    }

    /// Whether it plays slices.
    #[must_use]
    pub fn slicing(&self) -> bool {
        !self.slices.is_empty()
    }

    /// A note of a slicing sampler: slice `pitch - 36` at the sound's own pitch, from its start to the next slice's
    /// (Thru: to the region's end). None for a note with no slice.
    #[must_use]
    pub fn slice_note(&self, pitch: u8, velocity: f64, seconds: f64) -> Option<SampleVoice> {
        let k = usize::from(pitch.checked_sub(FIRST_SLICE)?);
        let from = *self.slices.get(k)?;
        let to = if self.thru {
            self.end
        } else {
            self.slices.get(k + 1).copied().unwrap_or(self.end)
        };
        let mut v = self.note(self.root(), 0.0, velocity, seconds);
        v.at = from;
        v.end = to;
        Some(v)
    }

    /// A note of `pitch` (moved by `tune` semitones) at `velocity`, held `seconds`.
    #[must_use]
    pub fn note(&self, pitch: u8, tune: f64, velocity: f64, seconds: f64) -> SampleVoice {
        let cloud = self.grain.map(|g| Cloud {
            grains: [Grain::default(); GRAINS],
            next: 0.0,
            head: self.start + g.position * (self.end - self.start),
            // Each note's dice its own, so two notes together do not read the same grains.
            seed: 0x9E37_79B9
                ^ (u32::from(pitch) << 16)
                ^ (velocity * 1000.0) as u32
                ^ (tune * 100.0) as u32,
        });
        SampleVoice {
            cloud,
            sampler: self.clone(),
            step: 2f64.powf((f64::from(pitch) + tune - self.root) / 12.0),
            at: self.start,
            end: self.end,
            time: 0.0,
            held: seconds.max(0.0),
            level: velocity.clamp(0.0, 1.0) * self.gain,
            released: None,
            done: false,
            sides: (1.0, 1.0),
            choked: None,
            expr: None,
        }
    }
}

impl std::fmt::Debug for Sampler {
    // Not the whole sound.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Sampler")
            .field("frames", &self.sound.left.len())
            .field("oneshot", &self.oneshot)
            .field("root", &self.root)
            .finish_non_exhaustive()
    }
}

/// What a track plays from samples: a sampler track's sound, or the drum pads that hold sounds of their own (by
/// pitch), made from the sounds the song has read ([`crate::song::Song::sounds`]). A file not read leaves it out: the
/// pad plays its drum, the sampler track nothing.
#[derive(Debug, Clone, Default)]
pub struct Samplers {
    pub track: Option<Sampler>,
    pub pads: Vec<(u8, Sampler)>,
}

impl Samplers {
    #[must_use]
    pub fn of(track: &crate::song::Track, sounds: &crate::song::Sounds) -> Samplers {
        let made = |settings: &SamplerSound, env| {
            sounds
                .get(&settings.file)
                .map(|sound| Sampler::new(settings, Arc::clone(sound), env))
        };
        if let Some(settings) = crate::song::Song::sampler_of(track) {
            let env = track.sound.map_or_else(Adsr::default, |s| Adsr {
                attack: s.attack,
                decay: s.decay,
                sustain: s.sustain,
                release: s.release,
            });
            return Samplers {
                track: made(settings, env),
                pads: Vec::new(),
            };
        }
        if track.instrument != crate::song::Instrument::Drums {
            return Samplers::default();
        }
        let pads = track
            .pads
            .iter()
            .filter_map(|(pitch, pad)| {
                Some((
                    pitch.parse().ok()?,
                    made(pad.sample.as_ref()?, Adsr::default())?,
                ))
            })
            .collect();
        Samplers { track: None, pads }
    }

    /// A note of `pitch` on the track, if a sample plays it, panned and at the level its pad gives: a sampler track's
    /// note, or a pad's sound at its own pitch moved by `kit_tune` and the pad's tune.
    #[must_use]
    pub fn note(
        &self,
        pitch: u8,
        velocity: f64,
        seconds: f64,
        kit_tune: f64,
        pad: Option<&crate::song::Pad>,
    ) -> Option<SampleVoice> {
        if let Some(s) = &self.track {
            return if s.slicing() {
                s.slice_note(pitch, velocity, seconds)
            } else {
                Some(s.note(pitch, 0.0, velocity, seconds))
            };
        }
        let (_, s) = self.pads.iter().find(|(p, _)| *p == pitch)?;
        let (tune, level, pan) = pad.map_or((0.0, 1.0, 0.0), |p| (p.tune, p.level, p.pan));
        Some(
            s.note(s.root(), kit_tune + tune, velocity * level, seconds)
                .panned(pan),
        )
    }

    /// Whether a note of `pitch` cuts the last off: One-Shot is monophonic (on a pad, for that pad's notes).
    #[must_use]
    pub fn monophonic(&self, pitch: u8) -> bool {
        self.track.as_ref().map_or_else(
            || self.pads.iter().any(|(p, s)| *p == pitch && s.monophonic()),
            Sampler::monophonic,
        )
    }
}

/// A sampler note sounding.
#[derive(Debug, Clone)]
pub struct SampleVoice {
    sampler: Sampler,
    /// Frames of the file a frame at the file's own rate moves on: the note's pitch against the root.
    step: f64,
    /// Where in the file it is, and where it stops.
    at: f64,
    end: f64,
    /// Seconds since the note started.
    time: f64,
    held: f64,
    level: f64,
    /// The envelope level when the note ended, and seconds since.
    released: Option<(f64, f64)>,
    done: bool,
    /// Its left and right gains: a drum pad's pan.
    sides: (f32, f32),
    /// When it was cut off by the next note of a monophonic sampler: it fades out over [`CHOKE`] from then.
    choked: Option<f64>,
    /// Grain: the note's grains.
    cloud: Option<Cloud>,
    /// Its own expression, when it has lines or follows a keyboard.
    expr: Option<Box<SampleExpr>>,
}

/// A sampler note's own expression (MPE, Live 12's Note Expression), as a synth note has it: its lines, or where a
/// keyboard has moved it to while held. `bend` moves its pitch (how fast it reads the sound), `slide` closes a tone
/// filter below the middle (open at and above it), and `pressure` swells it from 30% of its level to all of it.
#[derive(Debug, Clone)]
struct SampleExpr {
    lines: Expression,
    seconds_per_beat: f64,
    /// The pitch as a ratio, the tone as a scale and the level as a share, as last read.
    now: (f64, f64, f64),
    target: Option<(f64, f64, f64)>,
    /// The tone filter's two stages, left and right.
    tone: [f32; 4],
}

impl SampleExpr {
    /// Reads the lines (or glides towards the keyboard's place) `time` seconds into the note.
    fn read(&mut self, time: f64, rate: f64) {
        if let Some(t) = self.target {
            let k = 1.0
                - (-(crate::voice::EXPR_EVERY as f64) / (rate * crate::voice::EXPR_GLIDE)).exp();
            self.now = (
                self.now.0 + (t.0 - self.now.0) * k,
                self.now.1 + (t.1 - self.now.1) * k,
                self.now.2 + (t.2 - self.now.2) * k,
            );
        } else if !self.lines.is_empty() {
            let beat = time / self.seconds_per_beat;
            let at = |line: &Option<Arc<[AutoPoint]>>, rest: f64| {
                line.as_deref()
                    .map_or(rest, |p| auto_value_at(p, beat, rest))
            };
            self.now = crate::voice::expression_now(
                at(&self.lines.bend, 0.0),
                at(&self.lines.slide, 0.5),
                self.lines
                    .pressure
                    .as_ref()
                    .map(|_| at(&self.lines.pressure, 1.0)),
            );
        }
    }

    /// The tone filter's step for now: none (open) at the middle and above, closing to about 1.5 kHz at the bottom.
    fn tone_step(&self, rate: f64) -> Option<f32> {
        let cutoff = TONE_OPEN * self.now.1 * self.now.1;
        (cutoff < rate * 0.45)
            .then(|| (1.0 - (-std::f64::consts::TAU * cutoff / rate).exp()) as f32)
    }

    /// `l` and `r` through the tone filter (two gentle stages), with `step` from [`SampleExpr::tone_step`].
    fn tone(&mut self, l: f32, r: f32, step: Option<f32>) -> (f32, f32) {
        let Some(a) = step else {
            // Open: the stages follow the sound, so closing again starts from where it is, without a click.
            self.tone = [l, l, r, r];
            return (l, r);
        };
        let t = &mut self.tone;
        t[0] += a * (l - t[0]);
        t[1] += a * (t[0] - t[1]);
        t[2] += a * (r - t[2]);
        t[3] += a * (t[2] - t[3]);
        (t[1], t[3])
    }
}

/// The tone filter's cutoff with the slide at its middle: past the top of hearing, so it is open there.
const TONE_OPEN: f64 = 24_000.0;

/// Seconds a note cut off by the next fades over, so it does not click.
const CHOKE: f64 = 0.005;

impl SampleVoice {
    #[must_use]
    pub fn done(&self) -> bool {
        self.done
    }

    /// The same note panned, as a drum pad pans its drum (Live's pan law, [`crate::voice::pan_gains`]).
    #[must_use]
    pub fn panned(mut self, pan: f64) -> SampleVoice {
        let (l, r) = crate::voice::pan_gains(pan);
        self.sides = (l as f32, r as f32);
        self
    }

    /// Plays its note's own expression lines, as [`crate::voice::Voice::with_expression`] does for a synth's note.
    #[must_use]
    pub fn with_expression(mut self, lines: &Expression, seconds_per_beat: f64) -> SampleVoice {
        if !lines.is_empty() && seconds_per_beat > 0.0 {
            self.expr = Some(Box::new(SampleExpr {
                lines: lines.clone(),
                seconds_per_beat,
                now: (1.0, 1.0, 1.0),
                target: None,
                tone: [0.0; 4],
            }));
        }
        self
    }

    /// Made ready to follow a keyboard while its key is held ([`SampleVoice::express`]), off the audio thread.
    #[must_use]
    pub fn listening(mut self) -> SampleVoice {
        if self.expr.is_none() {
            self.expr = Some(Box::new(SampleExpr {
                lines: Expression::default(),
                seconds_per_beat: 0.5,
                now: (1.0, 1.0, 1.0),
                target: None,
                tone: [0.0; 4],
            }));
        }
        self
    }

    /// Bends, slides or swells it to `e`, as a keyboard moved it. Only a voice made [`SampleVoice::listening`] follows.
    pub fn express(&mut self, e: crate::voice::LiveExpression) {
        if let Some(x) = self.expr.as_deref_mut() {
            x.target = Some(crate::voice::expression_now(e.bend, e.slide, e.pressure));
        }
    }

    /// The expression for the next sample, `i` samples into the block: the pitch ratio, level share and tone step.
    fn expressed(&mut self, i: usize, rate: f64) -> (f64, f64, Option<f32>) {
        let time = self.time;
        match self.expr.as_deref_mut() {
            Some(e) => {
                if i % crate::voice::EXPR_EVERY == 0 {
                    e.read(time, rate);
                }
                (e.now.0, e.now.2, e.tone_step(rate))
            }
            None => (1.0, 1.0, None),
        }
    }

    /// Cuts the note off (quickly faded), as the next note of a monophonic sampler does.
    pub fn choke(&mut self) {
        self.choked.get_or_insert(self.time);
    }

    /// Ends the note now, as a key lifted does.
    pub fn lift(&mut self) {
        self.held = self.held.min(self.time);
    }

    /// Adds the note into `left` and `right` at `rate`.
    pub fn add_to(&mut self, left: &mut [f32], right: &mut [f32], rate: f64) {
        if self.cloud.is_some() {
            self.add_grains(left, right, rate);
            return;
        }
        let sound = Arc::clone(&self.sampler.sound);
        let (end, loop_start) = (self.end, self.sampler.loop_start);
        let (sl, sr) = (&sound.left, &sound.right);
        // File frames each output frame: the note's step, and the file's rate against the output's.
        let advance = self.step * sound.rate / rate;
        for (n, (l, r)) in left.iter_mut().zip(right.iter_mut()).enumerate() {
            if self.done {
                return;
            }
            let (bend, press, tone) = self.expressed(n, rate);
            if self.at >= end - 1.0 {
                match loop_start {
                    Some(from) if self.released.is_none() && self.time < self.held => {
                        self.at = from + (self.at - (end - 1.0))
                    }
                    _ => {
                        self.done = true;
                        return;
                    }
                }
            }
            let choke = self.choked.map_or(1.0, |at| 1.0 - (self.time - at) / CHOKE);
            if choke <= 0.0 {
                self.done = true;
                return;
            }
            let env = self.envelope() * choke;
            if env <= 0.0 && self.released.is_some_and(|(_, since)| since > 0.0) {
                self.done = true;
                return;
            }
            let i = self.at as usize;
            let t = (self.at - i as f64) as f32;
            let j = (i + 1).min(sl.len() - 1);
            let g = (env * self.level * press) as f32;
            let (x, y) = (sl[i] + (sl[j] - sl[i]) * t, sr[i] + (sr[j] - sr[i]) * t);
            let (x, y) = match self.expr.as_deref_mut() {
                Some(e) => e.tone(x, y, tone),
                None => (x, y),
            };
            *l += x * g * self.sides.0;
            *r += y * g * self.sides.1;
            self.at += advance * bend;
            self.time += 1.0 / rate;
            if let Some((_, since)) = self.released.as_mut() {
                *since += 1.0 / rate;
            }
        }
    }

    /// Adds a Grain note: a new grain every so often from around the position, each read through a smooth window.
    fn add_grains(&mut self, left: &mut [f32], right: &mut [f32], rate: f64) {
        let sound = Arc::clone(&self.sampler.sound);
        let Some(g) = self.sampler.grain else { return };
        let Some(mut cloud) = self.cloud.take() else {
            return;
        };
        let (sl, sr) = (&sound.left, &sound.right);
        let (start, end) = (
            self.sampler.start,
            self.sampler.end.max(self.sampler.start + 2.0),
        );
        let span = end - start;
        let wrap = |x: f64| start + (x - start).rem_euclid(span);
        let advance = self.step * sound.rate / rate;
        let every = rate / g.density;
        let len = (g.size * rate).max(8.0);
        // Grains overlapping sum louder: as many at once as density times size, so each is quieter by its root.
        let level = self.level / (g.density * g.size).max(1.0).sqrt();
        let scan = g.scan * span / rate;
        for (n, (l, r)) in left.iter_mut().zip(right.iter_mut()).enumerate() {
            if self.done {
                break;
            }
            let choke = self.choked.map_or(1.0, |at| 1.0 - (self.time - at) / CHOKE);
            let env = self.envelope() * choke;
            if choke <= 0.0 || (env <= 0.0 && self.released.is_some_and(|(_, since)| since > 0.0)) {
                self.done = true;
                break;
            }
            cloud.next -= 1.0;
            if cloud.next <= 0.0 {
                cloud.next += every;
                let at = wrap(cloud.head + (cloud.roll() * 2.0 - 1.0) * g.spray * span);
                let pan = (cloud.roll() * 2.0 - 1.0) * g.spread;
                let (pl, pr) = crate::voice::pan_gains(pan);
                if let Some(free) = cloud.grains.iter_mut().find(|x| x.age >= x.len) {
                    *free = Grain {
                        at,
                        age: 0.0,
                        len,
                        sides: (pl as f32, pr as f32),
                    };
                }
            }
            let (bend, press, tone) = self.expressed(n, rate);
            let (mut x, mut y) = (0f32, 0f32);
            for grain in cloud.grains.iter_mut().filter(|x| x.age < x.len) {
                // A Hann window: in and out without a click.
                let w = (0.5 - 0.5 * (std::f64::consts::TAU * grain.age / grain.len).cos()) as f32;
                let i = grain.at as usize;
                let t = (grain.at - i as f64) as f32;
                let j = (i + 1).min(sl.len() - 1);
                let i = i.min(sl.len() - 1);
                x += (sl[i] + (sl[j] - sl[i]) * t) * w * grain.sides.0;
                y += (sr[i] + (sr[j] - sr[i]) * t) * w * grain.sides.1;
                grain.at = wrap(grain.at + advance * bend);
                grain.age += 1.0;
            }
            if self.released.is_none() {
                cloud.head = wrap(cloud.head + scan);
            }
            let (x, y) = match self.expr.as_deref_mut() {
                Some(e) => e.tone(x, y, tone),
                None => (x, y),
            };
            let gain = (env * level * press) as f32;
            *l += x * gain * self.sides.0;
            *r += y * gain * self.sides.1;
            self.time += 1.0 / rate;
            if let Some((_, since)) = self.released.as_mut() {
                *since += 1.0 / rate;
            }
        }
        self.cloud = Some(cloud);
    }

    /// The envelope now: Classic's ADSR, or One-Shot's fades.
    fn envelope(&mut self) -> f64 {
        let s = &self.sampler;
        let rate = s.sound.rate;
        if s.oneshot {
            let fade_in = if s.fade_in > 0.0 {
                (self.time / s.fade_in).min(1.0)
            } else {
                1.0
            };
            let left_in_region = (self.end - self.at) / rate / self.step;
            let fade_out = if s.fade_out > 0.0 {
                (left_in_region / s.fade_out).min(1.0)
            } else {
                1.0
            };
            // Gate: when the note ends it fades over the fade out time (at once with none).
            let gated = if s.gate && self.time >= self.held {
                let since = self.time - self.held;
                if s.fade_out > 0.0 {
                    (1.0 - since / s.fade_out).max(0.0)
                } else {
                    0.0
                }
            } else {
                1.0
            };
            if gated <= 0.0 {
                self.released = Some((0.0, 1.0));
            }
            return fade_in.min(fade_out) * gated;
        }
        let e = s.env;
        if self.released.is_none() && self.time >= self.held {
            let level = held_level(e, self.held);
            self.released = Some((level, 0.0));
        }
        match self.released {
            Some((from, since)) => {
                if e.release <= 0.0 {
                    0.0
                } else {
                    from * (1.0 - since / e.release).max(0.0)
                }
            }
            None => held_level(e, self.time),
        }
    }
}

/// A Classic note's level `t` seconds in while held: up over the attack, down to the sustain over the decay.
fn held_level(e: Adsr, t: f64) -> f64 {
    if t < e.attack {
        return t / e.attack;
    }
    let t = t - e.attack;
    if t < e.decay {
        1.0 - (1.0 - e.sustain) * t / e.decay
    } else {
        e.sustain
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn settings(json: &str) -> SamplerSound {
        serde_json::from_str(json).unwrap()
    }

    /// A second of a 100 Hz sine at 48 kHz.
    fn sine() -> Arc<Sound> {
        let left: Vec<f32> = (0..48_000)
            .map(|n| (std::f64::consts::TAU * 100.0 * f64::from(n) / 48_000.0).sin() as f32)
            .collect();
        Arc::new(Sound {
            rate: 48_000.0,
            right: left.clone(),
            left,
        })
    }

    fn play(v: &mut SampleVoice, frames: usize) -> Vec<f32> {
        let (mut l, mut r) = (vec![0f32; frames], vec![0f32; frames]);
        v.add_to(&mut l, &mut r, 48_000.0);
        l
    }

    fn crossings(s: &[f32]) -> usize {
        s.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count()
    }

    #[test]
    fn the_root_note_plays_the_sound_as_it_is_and_an_octave_up_twice_as_fast() {
        let s = Sampler::new(&settings(r#"{"file":"a.wav"}"#), sine(), Adsr::default());
        let at_root = play(&mut s.note(60, 0.0, 1.0, 10.0), 48_000);
        assert!((crossings(&at_root) as i64 - 100).abs() <= 1);
        let up = play(&mut s.note(72, 0.0, 1.0, 10.0), 48_000);
        // Twice the pitch, and over in half the time.
        assert!((crossings(&up[..24_000]) as i64 - 100).abs() <= 1);
        assert!(up[30_000..].iter().all(|x| *x == 0.0));
    }

    fn line(points: &[(f64, f64)]) -> Option<Arc<[AutoPoint]>> {
        Some(
            points
                .iter()
                .map(|&(beat, value)| AutoPoint {
                    beat,
                    value,
                    curve: 0.0,
                })
                .collect::<Vec<_>>()
                .into(),
        )
    }

    fn peak(s: &[f32]) -> f32 {
        s.iter().fold(0.0, |m, x| m.max(x.abs()))
    }

    #[test]
    fn a_sampler_note_plays_its_expression_lines() {
        let s = Sampler::new(&settings(r#"{"file":"a.wav"}"#), sine(), Adsr::default());
        // Bent up an octave: twice the pitch, as the note an octave up.
        let bent = Expression {
            bend: line(&[(0.0, 12.0)]),
            ..Expression::default()
        };
        let up = play(
            &mut s.note(60, 0.0, 1.0, 10.0).with_expression(&bent, 0.5),
            24_000,
        );
        assert!(
            (crossings(&up) as i64 - 100).abs() <= 1,
            "{}",
            crossings(&up)
        );
        // Bent an octave down: half the pitch.
        let half = Expression {
            bend: line(&[(0.0, -12.0)]),
            ..Expression::default()
        };
        let down = play(
            &mut s.note(60, 0.0, 1.0, 10.0).with_expression(&half, 0.5),
            48_000,
        );
        assert!(
            (crossings(&down) as i64 - 50).abs() <= 1,
            "{}",
            crossings(&down)
        );
        // No pressure plays at 30% of its level; full pressure at all of it.
        let soft = Expression {
            pressure: line(&[(0.0, 0.0)]),
            ..Expression::default()
        };
        let quiet = peak(&play(
            &mut s.note(60, 0.0, 1.0, 10.0).with_expression(&soft, 0.5),
            4_800,
        ));
        let full = peak(&play(&mut s.note(60, 0.0, 1.0, 10.0), 4_800));
        assert!((quiet / full - 0.3).abs() < 0.02, "{quiet} {full}");
        // No lines: exactly as before.
        let plain = play(
            &mut s
                .note(60, 0.0, 1.0, 10.0)
                .with_expression(&Expression::default(), 0.5),
            4_800,
        );
        assert_eq!(plain, play(&mut s.note(60, 0.0, 1.0, 10.0), 4_800));
    }

    #[test]
    fn slide_closes_a_tone_filter_below_the_middle_and_leaves_it_open_at_the_middle() {
        // A bright sound: 9 kHz.
        let left: Vec<f32> = (0..48_000)
            .map(|n| (std::f64::consts::TAU * 9_000.0 * f64::from(n) / 48_000.0).sin() as f32)
            .collect();
        let bright = Arc::new(Sound {
            rate: 48_000.0,
            right: left.clone(),
            left,
        });
        let s = Sampler::new(&settings(r#"{"file":"a.wav"}"#), bright, Adsr::default());
        let at = |slide: f64| {
            let e = Expression {
                slide: line(&[(0.0, slide)]),
                ..Expression::default()
            };
            peak(
                &play(
                    &mut s.note(60, 0.0, 1.0, 10.0).with_expression(&e, 0.5),
                    9_600,
                )[4_800..],
            )
        };
        let open = peak(&play(&mut s.note(60, 0.0, 1.0, 10.0), 9_600)[4_800..]);
        assert!((at(0.5) - open).abs() < 1e-6);
        assert!((at(1.0) - open).abs() < 1e-6);
        assert!(at(0.0) < open * 0.1, "{} {open}", at(0.0));
        assert!(at(0.25) < open * 0.8 && at(0.25) > at(0.0));
    }

    #[test]
    fn a_held_sampler_note_follows_the_keyboard() {
        let s = Sampler::new(&settings(r#"{"file":"a.wav"}"#), sine(), Adsr::default());
        // Not listening: a keyboard's bend does nothing.
        let mut deaf = s.note(60, 0.0, 1.0, 10.0);
        deaf.express(crate::voice::LiveExpression {
            bend: 12.0,
            ..Default::default()
        });
        assert!((crossings(&play(&mut deaf, 48_000)) as i64 - 100).abs() <= 1);
        // Listening: bent an octave up while held, it glides there and plays twice as fast.
        let mut v = s.note(60, 0.0, 1.0, 10.0).listening();
        let before = play(&mut v, 4_800);
        assert!((crossings(&before) as i64 - 10).abs() <= 1);
        v.express(crate::voice::LiveExpression {
            bend: 12.0,
            ..Default::default()
        });
        let after = play(&mut v, 4_800);
        assert!(
            (crossings(&after[480..]) as i64 - 18).abs() <= 1,
            "{}",
            crossings(&after[480..])
        );
        // Pressure from the keyboard swells it.
        v.express(crate::voice::LiveExpression {
            bend: 12.0,
            slide: 0.5,
            pressure: Some(0.0),
        });
        let soft = play(&mut v, 4_800);
        assert!(peak(&soft[2_400..]) < 0.35, "{}", peak(&soft[2_400..]));
    }

    #[test]
    fn a_held_classic_note_goes_round_its_loop_and_releases() {
        let s = Sampler::new(
            &settings(r#"{"file":"a.wav","loop":true,"loopStart":0.5}"#),
            sine(),
            Adsr {
                attack: 0.001,
                decay: 0.0,
                sustain: 1.0,
                release: 0.1,
            },
        );
        let mut v = s.note(60, 0.0, 1.0, 2.0);
        // Two seconds held from a one-second sound: still sounding at 1.5 s, by the loop.
        let out = play(&mut v, 48_000 * 2);
        assert!(out[72_000..73_000].iter().any(|x| x.abs() > 0.5));
        // Released, it is gone 0.1 s later.
        let tail = play(&mut v, 9_600);
        assert!(tail[..480].iter().any(|x| x.abs() > 0.1));
        assert!(v.done() || tail[9_000..].iter().all(|x| x.abs() < 1e-3));
    }

    #[test]
    fn each_slice_plays_from_its_own_note_up_to_the_next_slice() {
        // A sound whose value is where in it it is (seconds), so what plays says which part it is.
        let ramp: Vec<f32> = (0..48_000).map(|n| n as f32 / 48_000.0).collect();
        let ramp = Arc::new(Sound {
            rate: 48_000.0,
            right: ramp.clone(),
            left: ramp,
        });
        let s = Sampler::new(
            &settings(r#"{"file":"a.wav","mode":"slice","slices":[0.5,0.0,0.25,0.75,2.0]}"#),
            Arc::clone(&ramp),
            Adsr::default(),
        );
        assert!(s.slicing() && s.monophonic());
        let samplers = Samplers {
            track: Some(s),
            pads: Vec::new(),
        };
        // C1 is the first slice, D1 the third; a note below C1 or past the slices plays nothing (2.0 is past the end).
        let mut first = samplers.note(36, 1.0, 1.0, 0.0, None).unwrap();
        let out = play(&mut first, 24_000);
        assert!(
            out[0].abs() < 1e-3 && (out[11_990] - 0.25).abs() < 1e-3,
            "{} {}",
            out[0],
            out[11_990]
        );
        assert!(out[12_001..].iter().all(|x| *x == 0.0));
        let third = play(&mut samplers.note(38, 1.0, 1.0, 0.0, None).unwrap(), 4);
        assert!((third[0] - 0.5).abs() < 1e-3);
        assert!(
            samplers.note(35, 1.0, 1.0, 0.0, None).is_none()
                && samplers.note(40, 1.0, 1.0, 0.0, None).is_none()
        );
        // Thru plays on to the region's end; Poly lets slices sound together.
        let thru = Sampler::new(
            &settings(r#"{"file":"a.wav","mode":"slice","slices":[0,0.25],"playback":"thru"}"#),
            Arc::clone(&ramp),
            Adsr::default(),
        );
        let out = play(&mut thru.slice_note(36, 1.0, 0.0).unwrap(), 48_000);
        assert!(out[40_000] > 0.8);
        let poly = Sampler::new(
            &settings(r#"{"file":"a.wav","mode":"slice","slices":[0,0.25],"playback":"poly"}"#),
            ramp,
            Adsr::default(),
        );
        assert!(!poly.monophonic());
    }

    #[test]
    fn a_one_shot_plays_its_region_whatever_the_note_length_unless_gated() {
        let s = Sampler::new(
            &settings(r#"{"file":"a.wav","mode":"oneshot","start":0.25,"end":0.5}"#),
            sine(),
            Adsr::default(),
        );
        assert!(s.monophonic());
        let mut v = s.note(60, 0.0, 1.0, 0.01);
        let out = play(&mut v, 24_000);
        // A quarter of a second plays, though the note was 10 ms.
        assert!(out[11_000..11_500].iter().any(|x| x.abs() > 0.5));
        assert!(out[12_100..].iter().all(|x| *x == 0.0));
        let gated = Sampler::new(
            &settings(r#"{"file":"a.wav","mode":"oneshot","gate":true,"fadeOut":0.01}"#),
            sine(),
            Adsr::default(),
        );
        let out = play(&mut gated.note(60, 0.0, 1.0, 0.05), 24_000);
        assert!(out[(0.07 * 48_000.0) as usize..].iter().all(|x| *x == 0.0));
    }

    #[test]
    fn grain_reads_the_sound_as_a_cloud_at_the_notes_pitch_and_ends_with_its_release() {
        let s = Sampler::new(
            &settings(
                r#"{"file":"a.wav","mode":"grain","grain":{"position":0.5,"size":0.05,"density":40,"spray":0.1,"spread":0}}"#,
            ),
            sine(),
            Adsr::default(),
        );
        // Held a second: a steady 100 Hz from the grains (a whole second of crossings, give or take the windows).
        let mut v = s.note(60, 0.0, 1.0, 1.0);
        let x = play(&mut v, 48_000);
        let c = crossings(&x[4_800..43_200]);
        assert!((76..=84).contains(&c), "{c}");
        let rms = (x[4_800..43_200]
            .iter()
            .map(|v| f64::from(*v).powi(2))
            .sum::<f64>()
            / 38_400.0)
            .sqrt();
        assert!(rms > 0.2 && rms < 1.0, "{rms}");
        // An octave up, twice the crossings.
        let mut up = s.note(72, 0.0, 1.0, 1.0);
        let y = play(&mut up, 48_000);
        let c2 = crossings(&y[4_800..43_200]);
        assert!((150..=170).contains(&c2), "{c2}");
        // After the release (50 ms), nothing.
        let tail = play(&mut v, 4_800);
        assert!(tail[2_500..].iter().all(|s| *s == 0.0));
        assert!(v.done());
    }

    #[test]
    fn grain_spread_pans_grains_apart_and_its_settings_are_kept_in_range() {
        let s = Sampler::new(
            &settings(r#"{"file":"a.wav","mode":"grain","grain":{"spread":1,"density":20}}"#),
            sine(),
            Adsr::default(),
        );
        let mut v = s.note(60, 0.0, 1.0, 0.5);
        let (mut l, mut r) = (vec![0f32; 24_000], vec![0f32; 24_000]);
        v.add_to(&mut l, &mut r, 48_000.0);
        assert!(l.iter().zip(&r).any(|(a, b)| (a - b).abs() > 0.05));
        let wild: GrainSettings =
            serde_json::from_str(r#"{"position":4,"size":0,"density":900,"scan":-3}"#).unwrap();
        let c = wild.clamped();
        assert_eq!(
            (c.position, c.size, c.density, c.scan),
            (1.0, 0.01, 100.0, -1.0)
        );
    }
}
