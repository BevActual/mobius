//! One note through a track's sound, as studio-audio.ts `shaped` makes it: a sine and a saw mixed by `shape` (two of
//! each when detuned), a sine sub an octave down, through drive, a resonant low-pass the envelope can sweep open, and
//! an attack, decay, sustain and release envelope, with vibrato on every oscillator.

use crate::param::Param;
use crate::song::{auto_value_at, AutoPoint, Expression, Instrument, Sound};
use crate::analog::{Analog, AnalogSound};
use crate::electric::{ElectricSound, Tines};
use crate::fm::{FmNote, FmSound};
use crate::wavetable::{Wavetable, WavetableSound};
use crate::mallet::{MalletSound, Modes};
use crate::breath::{shaped, BreathSound, Tube};
use crate::string::{Exciter, Played, StringSound, Stroke};
use crate::patch::{PatchSynth, PatchVoice};
use std::f64::consts::{PI, SQRT_2, TAU};
use std::sync::Arc;

/// How loud a note at full velocity peaks, by instrument (as the window has it).
#[must_use]
pub fn peak_of(instrument: Instrument) -> f64 {
    match instrument {
        Instrument::Pad => 0.18,
        Instrument::Lead => 0.12,
        Instrument::Bass => 0.35,
        Instrument::Piano | Instrument::Drums => 0.3,
        Instrument::String => 0.5,
        Instrument::Mallet => 0.4,
        Instrument::Breath => 0.35,
        Instrument::Electric => 0.45,
        Instrument::Wavetable | Instrument::Fm | Instrument::Analog | Instrument::Device | Instrument::Recorded => 0.3,
    }
}

/// A track's modelled instruments' settings, for the one its instrument is.
#[derive(Debug, Clone, Copy, Default)]
pub struct Models<'a> {
    pub string: Option<&'a StringSound>,
    pub mallet: Option<&'a MalletSound>,
    pub electric: Option<&'a ElectricSound>,
    pub wavetable: Option<&'a WavetableSound>,
    /// A wavetable track's own table, cut from its sample.
    pub user_table: Option<&'a Arc<crate::wavetable::Frames>>,
    pub fm: Option<&'a FmSound>,
    pub analog: Option<&'a AnalogSound>,
    pub breath: Option<&'a BreathSound>,
    /// What makes this note unlike the next, on an instrument that drifts.
    pub seed: u32,
    pub patch: Option<&'a Arc<PatchSynth>>,
}

/// How long a held note is made to last: far longer than any key is held, so only letting it go ends it.
pub const HELD_SECONDS: f64 = 3_600.0;

/// The frequency of a MIDI pitch.
#[must_use]
pub fn hz(pitch: f64) -> f64 {
    440.0 * 2f64.powf((pitch - 69.0) / 12.0)
}

/// An oscillator: its phase (0 to 1), how far detuned in cents, a multiple of the note's frequency, and its level.
#[derive(Debug, Clone, Copy)]
struct Osc {
    phase: f64,
    cents: f64,
    ratio: f64,
    wave: Wave,
    level: f64,
}

/// An oscillator's wave, each band-limited as Web Audio's is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Wave {
    Sine,
    Saw,
    Square,
    Triangle,
}

/// A two-pole low-pass, as the Web Audio `BiquadFilterNode` computes it (Q in dB).
#[derive(Debug, Clone, Copy, Default)]
struct LowPass {
    x1: f64,
    x2: f64,
    y1: f64,
    y2: f64,
}

impl LowPass {
    fn run(&mut self, x: f64, cutoff: f64, q_db: f64, rate: f64) -> f64 {
        let w0 = TAU * (cutoff / rate).clamp(1e-5, 0.4999);
        let alpha = w0.sin() / (2.0 * 10f64.powf(q_db / 20.0));
        let cos = w0.cos();
        let (b0, b1, a0, a1, a2) = ((1.0 - cos) / 2.0, 1.0 - cos, 1.0 + alpha, -2.0 * cos, 1.0 - alpha);
        let y = (b0 * x + b1 * self.x1 + b0 * self.x2 - a1 * self.y1 - a2 * self.y2) / a0;
        (self.x2, self.x1, self.y2, self.y1) = (self.x1, x, self.y1, y);
        y
    }
}

/// A sounding note. It is made when the note starts and is done once its release has run out.
#[derive(Debug, Clone)]
pub struct Voice {
    /// At most two detuned pairs of sine and saw, and the sub: held in place, so a note allocates nothing.
    oscs: [Osc; 5],
    count: usize,
    base: f64,
    gain: Param,
    cutoff: Param,
    q_db: f64,
    drive: f64,
    vibrato: f64,
    rate: f64,
    lfo: f64,
    filter: LowPass,
    /// Seconds from the note's start until it is silent.
    end: f64,
    /// Seconds since the note started.
    time: f64,
    /// How long it takes to die away once let go.
    release: f64,
    /// Let go early (a key lifted): when, and the level it fell from.
    fade: Option<(f64, f64)>,
    /// A modelled string in place of the oscillators: its settings, the string once made (it needs the output's
    /// rate), and when its bow lifts.
    string: Option<StringNote>,
    /// A modelled struck resonator in place of the oscillators: its settings and strike, and its partials once made.
    mallet: Option<MalletNote>,
    /// A modelled electric piano in place of the oscillators: its settings and strike, and its fork once made.
    electric: Option<ElectricNote>,
    /// A wavetable synth's oscillators in place of the plain ones: its settings, and its tables once read.
    wavetable: Option<WavetableNote>,
    /// An FM synth's operators in place of the oscillators: their settings, envelopes and phases.
    fm: Option<FmNote>,
    /// Analog's oscillators and filter in place of the plain ones.
    analog: Option<Box<AnalogNote>>,
    /// A blown tube in place of the oscillators: its settings, and the tube once made.
    breath: Option<Box<BreathNote>>,
    /// An instrument device in place of the oscillators: the device, its parts once made, and when the key lifts.
    patch: Option<PatchNote>,
    /// Automation or a modulator moving the track's filter (Live 12 lets them reach an instrument's settings): its
    /// cutoff times a scale and its resonance plus some dB, from where the last block left them to where this one ends.
    moved: Option<FilterMove>,
    /// Its own expression (MPE): how its pitch, filter and loudness move while it sounds.
    expr: Option<Box<NoteExpr>>,
}

/// A note's expression as it plays: its lines, how long a beat is, and where they were last read (every few samples).
#[derive(Debug, Clone)]
struct NoteExpr {
    lines: Expression,
    seconds_per_beat: f64,
    /// The pitch as a ratio, the cutoff as a scale and the level as a share, as last read.
    now: (f64, f64, f64),
    /// Where a keyboard has moved them to while the note is held, in place of the lines: `now` glides there.
    target: Option<(f64, f64, f64)>,
}

/// A held key's expression from a keyboard as it moves: its bend in semitones, slide (0 to 1, 0.5 at rest) and
/// pressure (0 to 1), none until the keyboard sends one, so a keyboard without it plays at full level.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LiveExpression {
    pub bend: f64,
    pub slide: f64,
    pub pressure: Option<f64>,
}

impl Default for LiveExpression {
    fn default() -> LiveExpression {
        LiveExpression { bend: 0.0, slide: 0.5, pressure: None }
    }
}

/// How long a keyboard's expression takes to glide to where it moved (most of the way), so its steps never click.
pub(crate) const EXPR_GLIDE: f64 = 0.005;

/// The pitch ratio, cutoff scale and level share a note plays at for `bend` semitones, `slide` and `pressure`.
pub(crate) fn expression_now(bend: f64, slide: f64, pressure: Option<f64>) -> (f64, f64, f64) {
    (2f64.powf(bend.clamp(-48.0, 48.0) / 12.0), 2f64.powf((slide.clamp(0.0, 1.0) - 0.5) * 4.0), pressure.map_or(1.0, |p| 0.3 + 0.7 * p.clamp(0.0, 1.0)))
}

/// How many samples go by between readings of a note's expression.
pub(crate) const EXPR_EVERY: usize = 16;

#[derive(Debug, Clone, Copy)]
struct FilterMove {
    scale: (f64, f64),
    q: (f64, f64),
}

/// A note on an instrument device: the device, what its parts hold once made (at the output's rate), when the key is
/// let go, and a seed for its noise.
#[derive(Debug, Clone)]
struct PatchNote {
    synth: Arc<PatchSynth>,
    state: Option<Box<PatchVoice>>,
    off: f64,
    seed: u32,
}

/// A note on the wavetable synth: its settings, and its oscillators once made (at the output's rate).
struct WavetableNote {
    sound: WavetableSound,
    user: Option<Arc<crate::wavetable::Frames>>,
    oscs: Option<Box<Wavetable>>,
}

impl std::fmt::Debug for WavetableNote {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("WavetableNote").field("sound", &self.sound).finish_non_exhaustive()
    }
}

impl Clone for WavetableNote {
    fn clone(&self) -> WavetableNote {
        WavetableNote { sound: self.sound, user: self.user.clone(), oscs: None }
    }
}

/// A note on a blown tube: when it stops being blown, whether it is joined to the note before, and the pitch it slides
/// from as a ratio of its own.
#[derive(Debug, Clone)]
struct BreathNote {
    sound: BreathSound,
    velocity: f64,
    seed: u32,
    lift: f64,
    joined: bool,
    from: f64,
    tube: Option<Tube>,
}

/// How far a slide from `from` (a ratio) has still to go `time` seconds in, when most of it is over in `slide`.
fn sliding(from: f64, slide: f64, time: f64) -> f64 {
    if from == 1.0 || slide <= 0.0 { 1.0 } else { from.powf((-3.0 * time / slide).exp()) }
}

/// A note on the analog synth: its oscillators and filter, its filter's envelope (0 to 1), and the slide from the note
/// before it.
#[derive(Clone)]
struct AnalogNote {
    synth: Analog,
    sound: AnalogSound,
    env: Param,
    /// The pitch it slides from, as a ratio of its own.
    from: f64,
}

impl std::fmt::Debug for AnalogNote {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AnalogNote").field("sound", &self.sound).finish_non_exhaustive()
    }
}

impl AnalogNote {
    /// The pitch it is at `time` seconds in, as a ratio of its own: most of the slide is over in `glide`.
    fn slid(&self, time: f64) -> f64 {
        if self.sound.glide <= 0.0 || self.from == 1.0 { 1.0 } else { self.from.powf((-3.0 * time / self.sound.glide).exp()) }
    }
}

/// A note on a modelled electric piano: its settings and how hard it was struck, and its fork once made (at the
/// output's rate).
#[derive(Debug, Clone)]
struct ElectricNote {
    sound: ElectricSound,
    velocity: f64,
    tines: Option<Box<Tines>>,
}

/// A note on a modelled resonator: what was struck and how hard, and its partials once made (at the output's rate).
#[derive(Debug, Clone)]
struct MalletNote {
    sound: MalletSound,
    velocity: f64,
    seed: u32,
    modes: Option<Box<Modes>>,
}

/// A note on a modelled string: its settings and how it was played, and the string once made (it needs the output's
/// rate, which only the first block brings).
#[derive(Debug, Clone)]
struct StringNote {
    sound: StringSound,
    velocity: f64,
    seed: u32,
    /// When the bow lifts (the note's end).
    lift: f64,
    /// Whether a bowed note is joined to the one before, and the pitch it slides from.
    joined: bool,
    from: f64,
    strand: Option<Box<Played>>,
}

impl Voice {
    /// A note of `pitch`, held for `seconds`, through `sound`.
    #[must_use]
    pub fn new(instrument: Instrument, sound: &Sound, pitch: u8, seconds: f64, velocity: f64) -> Voice {
        let (attack, decay, release) = (sound.attack.max(0.0), sound.decay.max(0.001), sound.release.max(0.001));
        let held = attack.max(seconds);
        let peak = velocity.clamp(0.0, 1.0) * peak_of(instrument);
        let rest = (peak * sound.sustain).max(0.0001);
        let gain = Param::new(0.0).set(0.0, 0.0).linear(peak, attack).target(rest, attack, decay / 3.0).target(0.0001, held, release / 4.0);
        let open = (sound.cutoff * 2f64.powf(sound.env_amount * 4.0)).min(18_000.0);
        let mut cutoff = Param::new(sound.cutoff).set(sound.cutoff, 0.0);
        if sound.env_amount > 0.001 {
            cutoff = cutoff.linear(open, attack).target(sound.cutoff, attack, decay / 3.0);
        }
        let detunes: &[f64] = if sound.detune > 0.0 { &[-0.5, 0.5] } else { &[0.0] };
        let mut oscs = [SILENT; 5];
        let mut count = 0;
        let mut add = |osc: Osc| {
            if let Some(slot) = oscs.get_mut(count) {
                *slot = osc;
                count += 1;
            }
        };
        for share in detunes {
            for (wave, level) in [(Wave::Sine, 1.0 - sound.shape), (Wave::Saw, sound.shape)] {
                if level > 0.001 {
                    add(Osc { phase: 0.0, cents: share * sound.detune, ratio: 1.0, wave, level: level / detunes.len() as f64 });
                }
            }
        }
        if sound.sub > 0.001 {
            add(Osc { phase: 0.0, cents: 0.0, ratio: 0.5, wave: Wave::Sine, level: sound.sub * 0.8 });
        }
        Voice {
            oscs,
            count,
            base: hz(f64::from(pitch)),
            gain,
            cutoff,
            q_db: 0.7 + sound.resonance * 14.0,
            drive: sound.drive,
            vibrato: if sound.vibrato > 0.5 { sound.vibrato } else { 0.0 },
            rate: sound.rate,
            lfo: 0.0,
            filter: LowPass::default(),
            end: held + release + 0.05,
            time: 0.0,
            release,
            fade: None,
            string: None,
            mallet: None,
            electric: None,
            wavetable: None,
            fm: None,
            analog: None,
            breath: None,
            patch: None,
            moved: None,
            expr: None,
        }
    }

    /// A note on an instrument: a string plays its `string` settings (or its own); another plays `sound`, or its
    /// instrument's own voices without one.
    #[must_use]
    pub fn for_note(instrument: Instrument, sound: Option<&Sound>, models: Models, pitch: u8, seconds: f64, velocity: f64) -> Voice {
        match (instrument, sound) {
            (Instrument::String, _) => Voice::string(&models.string.copied().unwrap_or_default(), pitch, seconds, velocity, models.seed),
            (Instrument::Mallet, _) => Voice::mallet(&models.mallet.copied().unwrap_or_default(), pitch, seconds, velocity, models.seed),
            (Instrument::Electric, _) => Voice::electric(&models.electric.copied().unwrap_or_default(), pitch, seconds, velocity),
            (Instrument::Breath, _) => Voice::breath(&models.breath.copied().unwrap_or_default(), pitch, seconds, velocity, models.seed),
            (Instrument::Analog, _) => Voice::analog(&models.analog.copied().unwrap_or_default(), pitch, seconds, velocity, models.seed),
            (Instrument::Fm, _) => Voice::fm(&models.fm.copied().unwrap_or_default(), pitch, seconds, velocity),
            (Instrument::Wavetable, _) => Voice::wavetable(&models.wavetable.copied().unwrap_or_default(), models.user_table.cloned(), pitch, seconds, velocity),
            (Instrument::Device, _) => match models.patch {
                Some(synth) => Voice::patch(synth, pitch, seconds, velocity),
                None => Voice::legacy(Instrument::Lead, pitch, seconds, velocity),
            },
            (_, Some(sound)) => Voice::new(instrument, sound, pitch, seconds, velocity),
            (_, None) => Voice::legacy(instrument, pitch, seconds, velocity),
        }
    }

    /// A note of a track with no sound of its own, as studio-audio.ts `tone` plays it: the instrument's own voices
    /// (piano a triangle and a sine an octave up, bass a saw, pad two saws 7 cents apart, lead a square), each at full
    /// level, through a fixed low-pass, with the instrument's own envelope. A piano note dies away as it is held.
    #[must_use]
    pub fn legacy(instrument: Instrument, pitch: u8, seconds: f64, velocity: f64) -> Voice {
        let pad = instrument == Instrument::Pad;
        let attack: f64 = if pad { 0.25 } else { 0.005 };
        let release = match instrument {
            Instrument::Pad => 0.5,
            Instrument::Piano => 0.3,
            _ => 0.08,
        };
        let peak = velocity.clamp(0.0, 1.0) * peak_of(instrument);
        let held = attack.max(seconds);
        let mut gain = Param::new(0.0).set(0.0, 0.0).linear(peak, attack);
        gain = if instrument == Instrument::Piano { gain.exponential((peak * 0.3).max(0.001), (attack + 0.01).max(seconds)) } else { gain.set(peak, held) };
        gain = gain.exponential(0.0001, held + release);
        let osc = |wave: Wave, ratio: f64, cents: f64| Osc { phase: 0.0, cents, ratio, wave, level: 1.0 };
        let mut oscs = [SILENT; 5];
        let list: &[Osc] = match instrument {
            Instrument::Bass => &[osc(Wave::Saw, 1.0, 0.0)],
            Instrument::Pad => &[osc(Wave::Saw, 1.0, -7.0), osc(Wave::Saw, 1.0, 7.0)],
            Instrument::Lead => &[osc(Wave::Square, 1.0, 0.0)],
            Instrument::Piano | Instrument::Drums | Instrument::String | Instrument::Mallet | Instrument::Electric | Instrument::Wavetable | Instrument::Fm | Instrument::Analog | Instrument::Breath | Instrument::Device | Instrument::Recorded => &[osc(Wave::Triangle, 1.0, 0.0), osc(Wave::Sine, 2.0, 0.0)],
        };
        oscs[..list.len()].copy_from_slice(list);
        let cutoff = match instrument {
            Instrument::Bass => 700.0,
            Instrument::Pad => 1800.0,
            _ => 5000.0,
        };
        Voice {
            oscs,
            count: list.len(),
            base: hz(f64::from(pitch)),
            gain,
            cutoff: Param::new(cutoff),
            // The filter's Q as the node starts: 1 (dB).
            q_db: 1.0,
            drive: 0.0,
            vibrato: 0.0,
            rate: 5.0,
            lfo: 0.0,
            filter: LowPass::default(),
            end: held + release + 0.05,
            time: 0.0,
            release,
            fade: None,
            string: None,
            mallet: None,
            electric: None,
            wavetable: None,
            fm: None,
            analog: None,
            breath: None,
            patch: None,
            moved: None,
            expr: None,
        }
    }

    /// A note of `pitch` on a modelled string (Live 12's Tension), held for `seconds`. A pluck or a hammer
    /// rings by itself for as long as its decay; a bow plays for as long as the note is held.
    #[must_use]
    pub fn string(sound: &StringSound, pitch: u8, seconds: f64, velocity: f64, seed: u32) -> Voice {
        let s = sound.clamped();
        let release = if s.exciter == Exciter::Bow { 0.25 } else { 0.12 };
        let held = seconds.max(0.01);
        let rings = if s.exciter == Exciter::Bow { held } else { held.min(s.decay * 2.0) };
        let peak = peak_of(Instrument::String);
        let gain = Param::new(peak).set(peak, 0.0).target(0.0001, rings, release / 4.0);
        Voice {
            oscs: [SILENT; 5],
            count: 0,
            base: hz(f64::from(pitch)),
            gain,
            cutoff: Param::new(18_000.0),
            q_db: 0.0,
            drive: 0.0,
            vibrato: 0.0,
            rate: 5.0,
            lfo: 0.0,
            filter: LowPass::default(),
            end: rings + release + 0.05,
            time: 0.0,
            release,
            fade: None,
            // The same note sounds the same each time it is rendered; with some variation, no two in a song do.
            string: Some(StringNote { sound: s, velocity: velocity.clamp(0.0, 1.0), seed: 0x9e37_79b9 ^ u32::from(pitch).wrapping_mul(2_654_435_761) ^ if s.vary > 0.0 { seed } else { 0 }, lift: held, joined: false, from: 1.0, strand: None }),
            mallet: None,
            electric: None,
            wavetable: None,
            fm: None,
            analog: None,
            breath: None,
            patch: None,
            moved: None,
            expr: None,
        }
    }

    /// A note on a struck resonator (Live 12's Collision): it rings by itself for as long as its decay, and lifting the
    /// key damps it, as a hand on a bar does.
    #[must_use]
    pub fn mallet(sound: &MalletSound, pitch: u8, seconds: f64, velocity: f64, seed: u32) -> Voice {
        let s = sound.clamped();
        let release = 0.08;
        let rings = seconds.max(0.01).min(s.rings());
        let peak = peak_of(Instrument::Mallet);
        let gain = Param::new(peak).set(peak, 0.0).target(0.0001, rings, release / 4.0);
        Voice {
            oscs: [SILENT; 5],
            count: 0,
            base: hz(f64::from(pitch)),
            gain,
            cutoff: Param::new(18_000.0),
            q_db: 0.0,
            drive: 0.0,
            vibrato: 0.0,
            rate: 5.0,
            lfo: 0.0,
            filter: LowPass::default(),
            end: rings + release + 0.05,
            time: 0.0,
            release,
            fade: None,
            string: None,
            mallet: Some(MalletNote { sound: s, velocity: velocity.clamp(0.0, 1.0), seed, modes: None }),
            electric: None,
            wavetable: None,
            fm: None,
            analog: None,
            breath: None,
            patch: None,
            moved: None,
            expr: None,
        }
    }

    /// A note on the wavetable synth (Live 12's Wavetable): its oscillators through its own amp envelope and low-pass
    /// filter, the filter opened by the envelope as much as its `filter_env` says.
    #[must_use]
    pub fn wavetable(sound: &WavetableSound, user: Option<Arc<crate::wavetable::Frames>>, pitch: u8, seconds: f64, velocity: f64) -> Voice {
        let s = sound.clamped();
        crate::wavetable::warm(&s);
        let held = s.attack.max(seconds);
        let peak = velocity.clamp(0.0, 1.0) * peak_of(Instrument::Wavetable);
        let rest = (peak * s.sustain).max(0.0001);
        let gain = Param::new(0.0).set(0.0, 0.0).linear(peak, s.attack).target(rest, s.attack, s.decay / 3.0).target(0.0001, held, s.release / 4.0);
        let open = (s.cutoff * 2f64.powf(s.filter_env * 4.0)).min(18_000.0);
        let mut cutoff = Param::new(s.cutoff).set(s.cutoff, 0.0);
        if s.filter_env > 0.001 {
            cutoff = cutoff.linear(open, s.attack).target(s.cutoff, s.attack, s.decay / 3.0);
        }
        Voice {
            oscs: [SILENT; 5],
            count: 0,
            base: hz(f64::from(pitch)),
            gain,
            cutoff,
            q_db: 0.7 + s.resonance * 14.0,
            drive: 0.0,
            vibrato: 0.0,
            rate: 5.0,
            lfo: 0.0,
            filter: LowPass::default(),
            end: held + s.release + 0.05,
            time: 0.0,
            release: s.release,
            fade: None,
            string: None,
            mallet: None,
            electric: None,
            wavetable: Some(WavetableNote { sound: s, user, oscs: None }),
            fm: None,
            analog: None,
            breath: None,
            patch: None,
            moved: None,
            expr: None,
        }
    }

    /// A note on the analog synth (analog.rs), through its own warm filter: `seed` makes it unlike the next.
    #[must_use]
    pub fn analog(sound: &AnalogSound, pitch: u8, seconds: f64, velocity: f64, seed: u32) -> Voice {
        let s = sound.clamped();
        let held = s.attack.max(seconds);
        let synth = Analog::new(s, seed);
        let pace = synth.pace;
        let peak = velocity.clamp(0.0, 1.0) * peak_of(Instrument::Analog);
        let gain = Param::new(0.0).set(0.0, 0.0).linear(peak, s.attack).target((peak * s.sustain).max(0.0001), s.attack, s.decay / 3.0).target(0.0001, held, s.release / 4.0);
        let (up, down) = (s.filter_attack * pace, s.filter_decay * pace);
        let mut env = Param::new(0.0).set(0.0, 0.0).linear(1.0, up).target(s.filter_sustain, up, down / 3.0);
        if held > up {
            env = env.target(0.0, held, s.release / 3.0);
        }
        Voice {
            oscs: [SILENT; 5],
            count: 0,
            base: hz(f64::from(pitch)),
            gain,
            cutoff: Param::new(s.cutoff),
            q_db: 0.0,
            drive: 0.0,
            vibrato: 0.0,
            rate: 5.0,
            lfo: 0.0,
            filter: LowPass::default(),
            end: held + s.release * 1.6 + 0.05,
            time: 0.0,
            release: s.release,
            fade: None,
            string: None,
            mallet: None,
            electric: None,
            wavetable: None,
            fm: None,
            analog: Some(Box::new(AnalogNote { synth, sound: s, env, from: 1.0 })),
            breath: None,
            patch: None,
            moved: None,
            expr: None,
        }
    }

    /// A note on a blown tube (breath.rs), blown for `seconds`.
    #[must_use]
    pub fn breath(sound: &BreathSound, pitch: u8, seconds: f64, velocity: f64, seed: u32) -> Voice {
        let s = sound.clamped();
        let held = seconds.max(0.03);
        let peak = peak_of(Instrument::Breath);
        Voice {
            oscs: [SILENT; 5],
            count: 0,
            base: hz(f64::from(pitch)),
            gain: Param::new(peak).set(peak, 0.0).target(0.0001, held, s.release / 3.0),
            cutoff: Param::new(18_000.0),
            q_db: 0.0,
            drive: 0.0,
            vibrato: 0.0,
            rate: 5.0,
            lfo: 0.0,
            filter: LowPass::default(),
            end: held + s.release * 1.8 + 0.05,
            time: 0.0,
            release: s.release,
            fade: None,
            string: None,
            mallet: None,
            electric: None,
            wavetable: None,
            fm: None,
            analog: None,
            breath: Some(Box::new(BreathNote { sound: s, velocity: velocity.clamp(0.0, 1.0), seed, lift: held, joined: false, from: 1.0, tube: None })),
            patch: None,
            moved: None,
            expr: None,
        }
    }

    /// How a blown or bowed note is held: its slide, when it is let go, and the pitch it is at now.
    fn line(&self) -> Option<(f64, f64, f64)> {
        let (slide, lift, from) = match (&self.breath, &self.string) {
            (Some(b), _) => (b.sound.slide, b.lift, b.from),
            (_, Some(s)) if s.sound.exciter == Exciter::Bow && s.sound.grip > 0.0 => (s.sound.slide, s.lift, s.from),
            _ => return None,
        };
        Some((slide, self.fade.map_or(lift, |(at, _)| at.min(lift)), self.base * sliding(from, slide, self.time)))
    }

    /// Ends it within a few milliseconds, from wherever it is.
    fn cut(&mut self, within: f64) {
        let level = self.level();
        self.fade = Some((self.time, level));
        self.release = within;
        self.end = self.end.min(self.time + within * 1.7);
    }

    /// Follows on from the `last` note of its track: with Analog's glide it slides from there, and one at a time it cuts
    /// that one off.
    pub fn take_over(&mut self, last: &mut Voice) {
        // Blown and bowed notes that touch are one breath, or one bow: the pitch slides, and nothing starts again. Notes
        // begun together are a chord, each its own player.
        if let (Some((slide, ..)), Some((_, lift, at))) = (self.line(), last.line()) {
            if slide > 0.0 && last.time > 0.05 && last.time < lift + 0.03 && (at / self.base - 1.0).abs() > 0.001 {
                let from = at / self.base;
                if let Some(b) = &mut self.breath {
                    (b.joined, b.from) = (true, from);
                }
                if let Some(s) = &mut self.string {
                    (s.joined, s.from) = (true, from);
                }
                last.cut(0.03);
            }
            return;
        }
        let Some(note) = self.analog.as_mut().filter(|_| !last.done()) else { return };
        if note.sound.glide > 0.0 {
            let was = last.base * last.analog.as_ref().map_or(1.0, |n| n.slid(last.time));
            note.from = was / self.base;
        }
        if note.sound.mono {
            last.cut(0.012);
        }
    }

    /// How loud its envelope has it now.
    fn level(&mut self) -> f64 {
        match self.fade {
            Some((from, level)) => level * (-(self.time - from) / (self.release / 4.0)).exp(),
            None => self.gain.at(self.time),
        }
    }

    /// A note on the FM synth: its operators, each through its own envelope, wired by its algorithm, then its low-pass
    /// filter. Its carriers' envelopes are its level, so it is let go through them (see [`Voice::release`]).
    #[must_use]
    pub fn fm(sound: &FmSound, pitch: u8, seconds: f64, velocity: f64) -> Voice {
        let s = sound.clamped();
        let held = seconds.max(0.01);
        let release = s.release();
        let peak = velocity.clamp(0.0, 1.0) * peak_of(Instrument::Fm);
        Voice {
            oscs: [SILENT; 5],
            count: 0,
            base: hz(f64::from(pitch)),
            gain: Param::new(peak).set(peak, 0.0),
            cutoff: Param::new(s.cutoff).set(s.cutoff, 0.0),
            q_db: 0.7 + s.resonance * 14.0,
            drive: 0.0,
            vibrato: 0.0,
            rate: 5.0,
            lfo: 0.0,
            filter: LowPass::default(),
            end: held + release + 0.05,
            time: 0.0,
            release,
            fade: None,
            string: None,
            mallet: None,
            electric: None,
            wavetable: None,
            fm: Some(FmNote::new(s, velocity, held)),
            analog: None,
            breath: None,
            patch: None,
            moved: None,
            expr: None,
        }
    }

    /// A note on an electric piano (Live 12's Electric): it rings by itself while the key is held, and lifting the key
    /// brings the damper down on it.
    #[must_use]
    pub fn electric(sound: &ElectricSound, pitch: u8, seconds: f64, velocity: f64) -> Voice {
        let s = sound.clamped();
        let release = 0.15;
        let rings = seconds.max(0.01).min(s.decay * 2.0);
        let peak = peak_of(Instrument::Electric);
        let gain = Param::new(peak).set(peak, 0.0).target(0.0001, rings, release / 4.0);
        Voice {
            oscs: [SILENT; 5],
            count: 0,
            base: hz(f64::from(pitch)),
            gain,
            cutoff: Param::new(18_000.0),
            q_db: 0.0,
            drive: 0.0,
            vibrato: 0.0,
            rate: 5.0,
            lfo: 0.0,
            filter: LowPass::default(),
            end: rings + release + 0.05,
            time: 0.0,
            release,
            fade: None,
            string: None,
            mallet: None,
            electric: Some(ElectricNote { sound: s, velocity: velocity.clamp(0.0, 1.0), tines: None }),
            wavetable: None,
            fm: None,
            analog: None,
            breath: None,
            patch: None,
            moved: None,
            expr: None,
        }
    }

    /// A note on an instrument device (Live's Max Instrument): the device's parts make it, its envelopes shape it, and
    /// it rings on for its longest envelope's release once let go.
    #[must_use]
    pub fn patch(synth: &Arc<PatchSynth>, pitch: u8, seconds: f64, velocity: f64) -> Voice {
        let held = seconds.max(0.001);
        let peak = velocity.clamp(0.0, 1.0) * peak_of(Instrument::Device);
        Voice {
            oscs: [SILENT; 5],
            count: 0,
            base: hz(f64::from(pitch)),
            gain: Param::new(peak).set(peak, 0.0),
            cutoff: Param::new(18_000.0),
            q_db: 0.0,
            drive: 0.0,
            vibrato: 0.0,
            rate: 5.0,
            lfo: 0.0,
            filter: LowPass::default(),
            end: held + synth.release + 0.05,
            time: 0.0,
            release: synth.release,
            fade: None,
            string: None,
            mallet: None,
            electric: None,
            wavetable: None,
            fm: None,
            analog: None,
            breath: None,
            patch: Some(PatchNote { synth: Arc::clone(synth), state: None, off: held, seed: u32::from(pitch).wrapping_mul(2_654_435_761) }),
            moved: None,
            expr: None,
        }
    }

    /// Lets the note go now (a key lifted): it dies away over its release from wherever its envelope has reached, as
    /// Web Audio's `setTargetAtTime` takes over from the level a ramp is at. A note already let go is left alone.
    pub fn release(&mut self) {
        if let Some(strand) = self.string.as_mut().and_then(|n| n.strand.as_mut()) {
            strand.lift();
        }
        // FM's operators' envelopes let go on their own.
        if let Some(note) = &mut self.fm {
            if self.time < note.off {
                note.off = self.time;
                self.end = self.end.min(self.time + self.release + 0.05);
            }
            return;
        }
        // An instrument device's envelopes let go on their own.
        if let Some(note) = &mut self.patch {
            if self.time < note.off {
                note.off = self.time;
                self.end = self.end.min(self.time + self.release + 0.05);
            }
            return;
        }
        if self.fade.is_none() && self.time < self.end {
            self.fade = Some((self.time, self.gain.at(self.time)));
            self.end = self.end.min(self.time + self.release + 0.05);
        }
    }

    /// Whether it has finished sounding.
    #[must_use]
    pub fn done(&self) -> bool {
        self.time >= self.end
    }

    /// Plays its note's own expression (MPE, Live 12's Note Expression): `bend` in semitones moves its pitch (the
    /// synths' and the wavetable's oscillators), `slide` opens or closes its filter around the middle (two octaves
    /// either way), and `pressure` swells it from 30% of its level at none to all of it.
    #[must_use]
    pub fn with_expression(mut self, lines: &Expression, seconds_per_beat: f64) -> Voice {
        if !lines.is_empty() && seconds_per_beat > 0.0 {
            self.expr = Some(Box::new(NoteExpr { lines: lines.clone(), seconds_per_beat, now: (1.0, 1.0, 1.0), target: None }));
        }
        self
    }

    /// Made ready to follow a keyboard while its key is held ([`Voice::express`]): the room for it is made here, off
    /// the audio thread.
    #[must_use]
    pub fn listening(mut self) -> Voice {
        if self.expr.is_none() {
            self.expr = Some(Box::new(NoteExpr { lines: Expression::default(), seconds_per_beat: 0.5, now: (1.0, 1.0, 1.0), target: None }));
        }
        self
    }

    /// Bends, slides or swells it to `e`, as a keyboard moved it, as [`Voice::with_expression`] says for a note's lines.
    /// Only a voice made [`Voice::listening`] follows.
    pub fn express(&mut self, e: LiveExpression) {
        if let Some(x) = self.expr.as_deref_mut() {
            x.target = Some(expression_now(e.bend, e.slide, e.pressure));
        }
    }

    /// Moves its filter for the next block: the cutoff `scale` times where it would be and the resonance `q` dB more,
    /// gliding there across the block from where the last one left it (a new note starts there).
    pub fn move_filter(&mut self, scale: f64, q: f64) {
        self.moved = Some(match self.moved {
            Some(m) => FilterMove { scale: (m.scale.1, scale), q: (m.q.1, q) },
            None => FilterMove { scale: (scale, scale), q: (q, q) },
        });
    }

    /// Adds the next `out.len()` samples of the note into `out`.
    pub fn add_to(&mut self, out: &mut [f32], rate: f64) {
        let dt = 1.0 / rate;
        let n = out.len().max(1) as f64;
        for (i, sample) in out.iter_mut().enumerate() {
            if self.done() {
                return;
            }
            if let Some(e) = self.expr.as_deref_mut() {
                if i % EXPR_EVERY == 0 {
                    if let Some(t) = e.target {
                        let k = 1.0 - (-(EXPR_EVERY as f64) / (rate * EXPR_GLIDE)).exp();
                        e.now = (e.now.0 + (t.0 - e.now.0) * k, e.now.1 + (t.1 - e.now.1) * k, e.now.2 + (t.2 - e.now.2) * k);
                    } else if !e.lines.is_empty() {
                        let beat = self.time / e.seconds_per_beat;
                        let at = |line: &Option<std::sync::Arc<[AutoPoint]>>, rest: f64| line.as_deref().map_or(rest, |p| auto_value_at(p, beat, rest));
                        e.now = expression_now(at(&e.lines.bend, 0.0), at(&e.lines.slide, 0.5), e.lines.pressure.as_ref().map(|_| at(&e.lines.pressure, 1.0)));
                    }
                }
            }
            let (bend, slide, press) = self.expr.as_ref().map_or((1.0, 1.0, 1.0), |e| e.now);
            let mut x = 0.0;
            if let Some(note) = &mut self.string {
                let (sound, base) = (note.sound, self.base);
                let stroke = Stroke { velocity: note.velocity, held: note.lift, joined: note.joined, seed: note.seed };
                let made = note.strand.get_or_insert_with(|| Box::new(Played::new(sound, base, rate, stroke)));
                let on = self.time < note.lift && self.fade.is_none();
                if !on {
                    made.lift();
                }
                x = made.sample(base * bend * sliding(note.from, sound.slide, self.time), on, press, rate);
            }
            if let Some(note) = &mut self.breath {
                let (sound, base, velocity, seed, joined) = (note.sound, self.base, note.velocity, note.seed, note.joined);
                let tube = note.tube.get_or_insert_with(|| Tube::new(sound, base * 0.24, rate, velocity, seed, joined));
                let on = self.time < note.lift && self.fade.is_none();
                x = tube.sample(base * bend * sliding(note.from, sound.slide, self.time), on, press * shaped(sound.shape, self.time, note.lift));
            }
            if let Some(note) = &mut self.mallet {
                let (sound, velocity, seed, base) = (note.sound, note.velocity, note.seed, self.base);
                x = note.modes.get_or_insert_with(|| Box::new(Modes::new(sound, base, rate, velocity, seed))).sample();
            }
            if let Some(note) = &mut self.electric {
                let (sound, velocity, base) = (note.sound, note.velocity, self.base);
                x = note.tines.get_or_insert_with(|| Box::new(Tines::new(sound, base, rate, velocity))).sample();
            }
            if let Some(note) = &mut self.wavetable {
                let (sound, base, user) = (note.sound, self.base, &note.user);
                let oscs = note.oscs.get_or_insert_with(|| Box::new(Wavetable::new(sound, base, rate, user.clone())));
                oscs.set_base(base * bend);
                x = oscs.sample();
            }
            if let Some(note) = &mut self.fm {
                // The last few milliseconds fade out, so a ring cut off at its end never clicks.
                x = note.sample(self.time, self.base * bend, rate, i) * ((self.end - self.time) / 0.005).clamp(0.0, 1.0);
            }
            if let Some(note) = &mut self.patch {
                let (synth, seed, off) = (&note.synth, note.seed, note.off);
                let made = note.state.get_or_insert_with(|| Box::new(PatchVoice::new(Arc::clone(synth), rate, seed)));
                // The last few milliseconds fade out, so a sound the device leaves ringing never ends in a click.
                let tail = ((self.end - self.time) / 0.005).clamp(0.0, 1.0);
                *sample += (made.sample(self.time, off, self.base) * self.gain.at(self.time) * tail) as f32;
                self.time += dt;
                continue;
            }
            if let Some(note) = &mut self.analog {
                let (mut cutoff, mut more) = (self.cutoff.at(self.time) * slide, 0.0);
                if let Some(m) = self.moved {
                    let t = (i + 1) as f64 / n;
                    cutoff *= m.scale.0 + (m.scale.1 - m.scale.0) * t;
                    more = (m.q.0 + (m.q.1 - m.q.0) * t) / 14.0 * 20.0;
                }
                // Let go early, its envelopes go on from where they were.
                let env = match self.fade {
                    Some((from, _)) => note.env.at(from) * (-(self.time - from) / (self.release / 3.0)).exp(),
                    None => note.env.at(self.time),
                };
                cutoff *= 2f64.powf(env * note.sound.filter_env * 5.0);
                let x = note.synth.sample(self.base * bend * note.slid(self.time), cutoff, more, rate);
                let gain = match self.fade {
                    Some((from, level)) => level * (-(self.time - from) / (self.release / 4.0)).exp(),
                    None => self.gain.at(self.time),
                };
                let tail = ((self.end - self.time) / 0.005).clamp(0.0, 1.0);
                *sample += (x * gain * press * tail) as f32;
                self.time += dt;
                continue;
            }
            let wobble = if self.vibrato > 0.0 { self.vibrato * (TAU * self.lfo).sin() } else { 0.0 };
            self.lfo = (self.lfo + self.rate * dt).fract();
            for osc in &mut self.oscs[..self.count] {
                let step = self.base * bend * osc.ratio * 2f64.powf((osc.cents + wobble) / 1200.0) * dt;
                x += osc.level * match osc.wave {
                    Wave::Sine => (TAU * osc.phase).sin(),
                    // Web Audio's saw starts at 0 going up, in step with its sine: half a cycle on from one at -1.
                    Wave::Saw => saw((osc.phase + 0.5).fract(), step) * GIBBS,
                    Wave::Square => square(osc.phase, step) * GIBBS,
                    Wave::Triangle => triangle(osc.phase),
                };
                osc.phase = (osc.phase + step).fract();
            }
            if self.drive > 0.001 {
                x = shape(x, self.drive);
            }
            let (mut cutoff, mut q_db) = (self.cutoff.at(self.time) * slide, self.q_db);
            if let Some(m) = self.moved {
                let t = (i + 1) as f64 / n;
                cutoff = (cutoff * (m.scale.0 + (m.scale.1 - m.scale.0) * t)).clamp(20.0, 20_000.0);
                q_db = (q_db + m.q.0 + (m.q.1 - m.q.0) * t).max(0.0);
            }
            let gain = match self.fade {
                Some((from, level)) => level * (-(self.time - from) / (self.release / 4.0)).exp(),
                None => self.gain.at(self.time),
            };
            let y = self.filter.run(x, cutoff.clamp(20.0, 20_000.0), q_db, rate) * gain * press;
            *sample += y as f32;
            self.time += dt;
        }
    }
}

/// Web Audio scales its saw and square so their band-limited peak (the Gibbs overshoot, 1.179) is 1: they come out
/// this much quieter than a plain one.
pub(crate) const GIBBS: f64 = 1.0 / 1.178_979_744;

const SILENT: Osc = Osc { phase: 0.0, cents: 0.0, ratio: 1.0, wave: Wave::Sine, level: 0.0 };

/// The PolyBLEP correction for a step at phase 0, `step` the phase moved per sample.
fn blep(phase: f64, step: f64) -> f64 {
    if phase < step {
        let t = phase / step;
        t + t - t * t - 1.0
    } else if phase > 1.0 - step {
        let t = (phase - 1.0) / step;
        t * t + t + t + 1.0
    } else {
        0.0
    }
}

/// A band-limited square, +1 for the first half of each cycle (as Web Audio's starts).
pub(crate) fn square(phase: f64, step: f64) -> f64 {
    let y = if phase < 0.5 { 1.0 } else { -1.0 };
    y + blep(phase, step) - blep((phase + 0.5).fract(), step)
}

/// A triangle from 0 up to 1 at a quarter cycle (as Web Audio's starts). Its harmonics fall fast enough not to alias.
pub(crate) fn triangle(phase: f64) -> f64 {
    if phase < 0.25 {
        4.0 * phase
    } else if phase < 0.75 {
        2.0 - 4.0 * phase
    } else {
        4.0 * phase - 4.0
    }
}

/// A band-limited saw from -1 to 1 (PolyBLEP), so high notes do not alias: the Web Audio saw is band-limited too.
pub(crate) fn saw(phase: f64, step: f64) -> f64 {
    let mut y = 2.0 * phase - 1.0;
    if phase < step {
        let t = phase / step;
        y -= t + t - t * t - 1.0;
    } else if phase > 1.0 - step {
        let t = (phase - 1.0) / step;
        y -= t * t + t + t + 1.0;
    }
    y
}

/// The drive curve: tanh, steeper as `drive` goes up, as studio-audio.ts `driveCurve` (its input kept to -1 to 1,
/// as a wave shaper's is).
pub(crate) fn shape(x: f64, drive: f64) -> f64 {
    let k = 1.0 + (drive * 20.0).round() * 1.5;
    (k * x.clamp(-1.0, 1.0)).tanh() / k.tanh()
}

/// The left and right gains for a pan from -1 to 1: Live's constant-power law, 0 dB on both sides in the middle and
/// +3 dB on one side hard over.
#[must_use]
pub fn pan_gains(pan: f64) -> (f64, f64) {
    if pan.abs() < 1e-9 {
        return (1.0, 1.0);
    }
    // Live's law (Audio Fact Sheet, Panning): constant power with sinusoidal curves, 0 dB in the middle and +3 dB
    // hard to one side, so the level changes smoothly away from the middle.
    let x = (pan.clamp(-1.0, 1.0) + 1.0) / 2.0;
    (SQRT_2 * (x * PI / 2.0).cos(), SQRT_2 * (x * PI / 2.0).sin())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    /// The frequency of a run of samples, from how often it crosses zero going up.
    fn frequency(samples: &[f32], rate: f64) -> f64 {
        let ups: Vec<usize> = samples.windows(2).enumerate().filter(|(_, w)| w[0] <= 0.0 && w[1] > 0.0).map(|(i, _)| i).collect();
        match (ups.first(), ups.last()) {
            (Some(a), Some(b)) if b > a => (ups.len() - 1) as f64 * rate / (b - a) as f64,
            _ => 0.0,
        }
    }

    #[test]
    fn a_pure_tone_sounds_at_its_pitch_and_level_then_stops() {
        let sound = Sound { shape: 0.0, detune: 0.0, sub: 0.0, drive: 0.0, cutoff: 12_000.0, resonance: 0.0, env_amount: 0.0, attack: 0.001, decay: 0.3, sustain: 1.0, release: 0.05, vibrato: 0.0, rate: 5.0 };
        let mut voice = Voice::new(Instrument::Bass, &sound, 69, 0.5, 1.0);
        let mut out = vec![0f32; 48_000];
        voice.add_to(&mut out, 48_000.0);
        let held = &out[4_800..19_200];
        assert!((frequency(held, 48_000.0) - 440.0).abs() < 1.0, "{}", frequency(held, 48_000.0));
        let top = held.iter().fold(0f32, |m, s| m.max(s.abs()));
        assert!((f64::from(top) - 0.35).abs() < 0.02, "{top}");
        assert!(voice.done());
        assert!(out[40_000..].iter().all(|s| s.abs() < 1e-4));
    }

    #[test]
    fn the_saw_is_brighter_and_the_filter_takes_its_top_off() {
        let base = Sound::default_for(Instrument::Bass).unwrap();
        let energy = |cutoff: f64| {
            let sound = Sound { cutoff, sustain: 1.0, ..base };
            let mut voice = Voice::new(Instrument::Bass, &sound, 45, 0.4, 1.0);
            let mut out = vec![0f32; 19_200];
            voice.add_to(&mut out, 48_000.0);
            // High-frequency energy: the change from sample to sample.
            out.windows(2).map(|w| f64::from(w[1] - w[0]).powi(2)).sum::<f64>()
        };
        assert!(energy(6_000.0) > energy(300.0) * 4.0);
    }

    #[test]
    fn a_held_note_sounds_until_it_is_let_go_then_dies_away_over_its_release() {
        let sound = Sound { shape: 0.0, detune: 0.0, sub: 0.0, drive: 0.0, cutoff: 12_000.0, resonance: 0.0, env_amount: 0.0, attack: 0.001, decay: 0.3, sustain: 1.0, release: 0.2, vibrato: 0.0, rate: 5.0 };
        let mut voice = Voice::new(Instrument::Bass, &sound, 69, HELD_SECONDS, 1.0);
        let mut out = vec![0f32; 48_000];
        voice.add_to(&mut out, 48_000.0);
        // A second in, still at full level.
        let top = out[40_000..].iter().fold(0f32, |m, s| m.max(s.abs()));
        assert!((f64::from(top) - 0.35).abs() < 0.02, "{top}");
        voice.release();
        let mut tail = vec![0f32; 24_000];
        voice.add_to(&mut tail, 48_000.0);
        // A release's quarter in it is down by e, and gone by its end.
        let near = tail[2_200..2_600].iter().fold(0f32, |m, s| m.max(s.abs()));
        assert!((f64::from(near) - 0.35 / std::f64::consts::E).abs() < 0.03, "{near}");
        assert!(voice.done() && tail[12_500..].iter().all(|s| *s == 0.0));
    }

    #[test]
    fn pan_follows_lives_law_0_db_in_the_middle_and_3_db_up_hard_over() {
        assert_eq!(pan_gains(0.0), (1.0, 1.0));
        let (l, r) = pan_gains(-1.0);
        assert!((20.0 * l.log10() - 3.0103).abs() < 1e-3 && r.abs() < 1e-12);
        // Constant power everywhere, and no step just off the middle.
        let (l, r) = pan_gains(0.5);
        assert!((l * l + r * r - 2.0).abs() < 1e-12 && r > l);
        let (l, r) = pan_gains(0.001);
        assert!((l - 1.0).abs() < 0.01 && (r - 1.0).abs() < 0.01);
    }
}
