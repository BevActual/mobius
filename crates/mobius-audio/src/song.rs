//! The part of `song.json` the engine plays: the song file, version 2 (docs/reference/music-parity.md, "The song file,
//! version 2"; apps/desktop/src/song-format.ts is the full format). Anything it does not know yet is left alone, so a
//! newer file still loads. A version 1 track's one list of `notes` is played as one clip over the whole song.

use serde::Deserialize;

/// Beats (quarter notes) in a bar of 4/4, a song's time signature when it has none.
pub const BEATS_PER_BAR: f64 = 4.0;
/// The most notes a track plays (as the window keeps to).
const MAX_NOTES: usize = 20_000;

#[derive(Debug, Clone, Deserialize)]
pub struct Song {
    pub tempo: f64,
    pub bars: u32,
    /// The time signature, `[beats, unit]` as 6/8 is `[6, 8]` (Live 12's control bar); none is 4/4.
    #[serde(default)]
    pub signature: Option<[u32; 2]>,
    #[serde(default)]
    pub tracks: Vec<Track>,
    /// The Main track: where every track and return ends up, with its own effects and level.
    #[serde(default)]
    pub main: Main,
    /// The metronome's own level, apart from Main's (as Live's metronome volume is).
    #[serde(default)]
    pub metronome: Metronome,
    /// Return tracks, fed by the tracks' sends (at most [`MAX_RETURNS`]).
    #[serde(default)]
    pub returns: Vec<Return>,
    /// Group tracks (Live 12 manual, 18.3 "Group Tracks"): each sums the tracks in it (and the groups in it) through
    /// its own effects, volume and pan, on to the group it is in or to Main.
    #[serde(default)]
    pub groups: Vec<Group>,
    /// The Groove Pool (Live 12 manual, 14.1): the grooves its clips can play with.
    #[serde(default)]
    pub grooves: Vec<crate::groove::Groove>,
    /// Global Amount (14.1.1): how much of every groove's Timing, Random and Velocity is heard, 0 to 1.3.
    #[serde(default = "one", rename = "grooveAmount")]
    pub groove_amount: f64,
    /// The sounds its audio clips, samplers and drum pads play, by the file they name: read from the song's folder by
    /// [`crate::sample::Samples::attach`], not from the song file.
    #[serde(skip)]
    pub sounds: Sounds,
}

/// Sounds read from a song's folder, by the file the song names.
pub type Sounds = std::collections::BTreeMap<String, std::sync::Arc<crate::wav::Sound>>;

/// The most return tracks a song has, as in Live; any past them are left out.
pub const MAX_RETURNS: usize = 12;

/// The Main track (Live's Master): its effects, then its level.
#[derive(Debug, Clone, Deserialize)]
pub struct Main {
    #[serde(default = "main_volume")]
    pub volume: f64,
    /// Its effects in order, as a track's are.
    #[serde(default)]
    pub fx: Vec<serde_json::Value>,
    /// Its automation and what of it is overridden, as a track's (`"volume"`).
    #[serde(default)]
    pub auto: std::collections::BTreeMap<String, Vec<AutoPoint>>,
    #[serde(default)]
    pub auto_off: Vec<String>,
}

impl Default for Main {
    fn default() -> Main {
        Main {
            volume: main_volume(),
            fx: Vec::new(),
            auto: std::collections::BTreeMap::new(),
            auto_off: Vec::new(),
        }
    }
}

/// The metronome's settings in the song file.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Metronome {
    /// 0 to 1; 0.8 unless the file says, as loud as the metronome has always played.
    #[serde(default = "main_volume")]
    pub volume: f64,
}

impl Default for Metronome {
    fn default() -> Metronome {
        Metronome {
            volume: main_volume(),
        }
    }
}

/// The Main track's level when the file says none: 0.8, as Music has always mixed.
const fn main_volume() -> f64 {
    0.8
}

/// A return track: what the tracks send to it goes through its effects, then its volume and pan, into Main.
#[derive(Debug, Clone, Deserialize)]
pub struct Return {
    pub id: String,
    #[serde(default = "one")]
    pub volume: f64,
    #[serde(default)]
    pub pan: f64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub fx: Vec<serde_json::Value>,
}

/// The most groups a song has; any past them are left out.
pub const MAX_GROUPS: usize = 64;

/// A group track: what its tracks and groups play is summed, through its effects, then its volume and pan, into the
/// group it is in (`group`) or into Main. Muting it mutes everything in it; soloing it solos everything in it.
#[derive(Debug, Clone, Deserialize)]
pub struct Group {
    pub id: String,
    /// What the person calls it (a stem is named for it).
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default = "one")]
    pub volume: f64,
    #[serde(default)]
    pub pan: f64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub solo: bool,
    #[serde(default)]
    pub fx: Vec<serde_json::Value>,
    /// The group it is in, if any.
    #[serde(default)]
    pub group: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Instrument {
    #[default]
    Piano,
    Bass,
    Pad,
    Lead,
    Drums,
    /// A modelled string (Live 12's Tension): its `string` settings, not a `sound`.
    String,
    /// A modelled struck resonator (Live 12's Collision): its `mallet` settings.
    Mallet,
    /// A modelled electric piano (Live 12's Electric): its `electric` settings.
    Electric,
    /// A wavetable synth (Live 12's Wavetable): its `wavetable` settings.
    Wavetable,
    /// An FM synth (after Live 12's Operator): its `fm` settings.
    Fm,
    /// An instrument device built in the Workbench (Live's Max Instrument): its `device`.
    Device,
}

/// A wavetable track's own table's sample.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct UserTable {
    pub file: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    /// What the person calls it: a recording on it is named for it.
    #[serde(default)]
    pub name: Option<String>,
    /// What it plays: notes on an instrument (none in the file), `"audio"`, its clips' recorded sound (Live 12
    /// manual, chapter 9 "Audio Clips, Tempo, and Warping"), or `"sampler"`, notes on its `sampler`'s sound.
    #[serde(default)]
    pub kind: Option<String>,
    /// When frozen (Live 12 manual, 38.1.4 "Track Freeze"): the file its instrument, clips and effects were rendered
    /// to, played in their place from the song's start; its volume, pan and sends still apply.
    #[serde(default)]
    pub frozen: Option<Frozen>,
    /// A sampler track's sound (36.8 "Working with Samples").
    #[serde(default)]
    pub sampler: Option<crate::sampler::SamplerSound>,
    /// A `"plugin"` track's plug-in instrument, as the window keeps it: `{ "plugin": { "file", "id", "name",
    /// "vendor", "state" }, "params": { "<param id>": value }, "info": [..] }` (docs/design/plugins.md).
    #[serde(default)]
    pub plugin: Option<serde_json::Value>,
    /// An audio track's input, by its place in the sound input's channels (chapter 19.1 "Choosing what to record").
    #[serde(default)]
    pub input: Option<u32>,
    /// An audio track that records what Main plays in place of an input (Live 12's Resampling, 19.1).
    #[serde(default)]
    pub resample: bool,
    /// An audio track that records another track's sound (Live 12's Audio From a track, 19.1), by its id, in place
    /// of an input: what that track sends to Main, after its effects, volume and pan.
    #[serde(default)]
    pub audio_from: Option<String>,
    /// When an audio track hears its input (Live 12's Monitor switch, 19.2): `auto` while armed, `in` always and in
    /// place of its clips, `off` never (an armed one still records).
    #[serde(default)]
    pub monitor: Monitor,
    /// An audio track has none; one from an older window is a piano.
    #[serde(default)]
    pub instrument: Instrument,
    #[serde(default = "one")]
    pub volume: f64,
    #[serde(default)]
    pub pan: f64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub solo: bool,
    /// False when the instrument is switched off: its notes are not played.
    #[serde(default)]
    pub instrument_on: Option<bool>,
    /// Arrange's clips, in song beats.
    #[serde(default)]
    pub clips: Vec<Clip>,
    /// Version 1: every note of the track, in song beats.
    #[serde(default)]
    pub notes: Vec<Note>,
    #[serde(default)]
    pub sound: Option<Sound>,
    /// A string track's settings (`instrument` "string"); none plays the string's own.
    #[serde(default)]
    pub string: Option<crate::string::StringSound>,
    /// A mallet track's settings (`instrument` "mallet"); none plays the marimba bar.
    #[serde(default)]
    pub mallet: Option<crate::mallet::MalletSound>,
    /// An electric piano track's settings (`instrument` "electric"); none plays the tine piano's own.
    #[serde(default)]
    pub electric: Option<crate::electric::ElectricSound>,
    /// A wavetable track's settings (`instrument` "wavetable"); none plays its own.
    #[serde(default)]
    pub wavetable: Option<crate::wavetable::WavetableSound>,
    /// A wavetable track's own table: the sample it is cut from (`{ "file" }`, relative to the song's folder), played
    /// by an oscillator on table `user`.
    #[serde(default)]
    pub user_table: Option<UserTable>,
    /// That table once made from the sound read for it.
    #[serde(skip)]
    pub user_frames: Option<std::sync::Arc<crate::wavetable::Frames>>,
    /// An FM track's settings (`instrument` "fm"); none plays its own.
    #[serde(default)]
    pub fm: Option<crate::fm::FmSound>,
    /// An instrument device's file (`instrument` "device"), and the device read from it when the song is.
    #[serde(default)]
    pub device: Option<serde_json::Value>,
    #[serde(skip)]
    pub patch: Option<std::sync::Arc<crate::patch::PatchSynth>>,
    /// An instrument stack (Live 12's Instrument Rack): its chains play each note in their key and velocity zones in
    /// place of the track's own instrument. None, or no chain, plays the track's own.
    #[serde(default)]
    pub stack: Option<InstrumentStack>,
    /// A drums track's kit, and each drum's own settings by its pitch (`"36"` and so on).
    #[serde(default)]
    pub kit: Option<Kit>,
    #[serde(default)]
    pub pads: std::collections::BTreeMap<String, Pad>,
    /// How its volume moves along the song (beats from 0, values 0 to 1); none keeps `volume`. The older form of
    /// `auto["volume"]`, read when that is not there.
    #[serde(default)]
    pub volume_auto: Vec<AutoPoint>,
    /// Arrangement automation (Live 12 manual, chapter 25): how a setting moves along the song, by the setting's name:
    /// `"volume"` (0 to 1), `"pan"` (-1 to 1), `"send:<return id>"` (0 to 1), `"fx:<effect id>:<setting>"` (in the
    /// setting's own units). A setting with automation plays it in place of its own value.
    #[serde(default)]
    pub auto: std::collections::BTreeMap<String, Vec<AutoPoint>>,
    /// Automation overridden by hand, by the same names: it does not play until re-enabled, as Live's does when a
    /// control is moved (25.4 "Deleting Automation", the Re-Enable Automation button).
    #[serde(default)]
    pub auto_off: Vec<String>,
    /// Its modulators: each moves one setting (named as automation names it) up and down around where it is, in the
    /// Arrange and Session views alike.
    #[serde(default)]
    pub mods: Vec<Modulator>,
    /// The Session view's clips, one slot per scene; an empty slot is null.
    #[serde(default)]
    pub slots: Vec<Option<SlotClip>>,
    /// Its effects in order, as the file has them (read by [`crate::fx::Chain`]).
    #[serde(default)]
    pub fx: Vec<serde_json::Value>,
    /// Its MIDI effects in order (Live 12 manual, 30), as the file has them (read by [`crate::midifx::read`]): the notes
    /// go through them before the instrument.
    #[serde(default)]
    pub midi_fx: Vec<serde_json::Value>,
    /// How much it sends to each return (by the return's id, 0 to 1), after its volume and pan. A send to a return the
    /// song does not have is left out.
    #[serde(default)]
    pub sends: std::collections::BTreeMap<String, f64>,
    /// The group track it is in (18.3), by the group's id; none goes straight to Main.
    #[serde(default)]
    pub group: Option<String>,
}

/// A track's instrument stack: chains side by side, each an instrument of its own.
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
pub struct InstrumentStack {
    #[serde(default)]
    pub chains: Vec<InstrumentChain>,
}

/// One chain of an instrument stack: an instrument and its sound, the notes it plays (Live's key and velocity zones,
/// without their fades), and its volume and pan after the instrument. A drums chain plays nothing.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct InstrumentChain {
    #[serde(default)]
    pub instrument: Instrument,
    /// None plays the instrument's own sound, as a track with none does.
    #[serde(default)]
    pub sound: Option<Sound>,
    /// The lowest and highest key it plays (MIDI notes, 0 to 127); none plays every key.
    #[serde(default)]
    pub keys: Option<Zone>,
    /// The softest and hardest note it plays (MIDI velocities, 1 to 127); none plays every one.
    #[serde(default)]
    pub velocities: Option<Zone>,
    #[serde(default = "one")]
    pub volume: f64,
    #[serde(default)]
    pub pan: f64,
    #[serde(default)]
    pub muted: bool,
}

/// A key or velocity zone, both ends in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub struct Zone {
    pub low: u8,
    pub high: u8,
}

impl InstrumentChain {
    /// Whether it plays `pitch` at `velocity` (0 to 1).
    #[must_use]
    pub fn plays(&self, pitch: u8, velocity: f64) -> bool {
        let v = (velocity.clamp(0.0, 1.0) * 127.0).round().max(1.0) as u8;
        !self.muted
            && self.instrument != Instrument::Drums
            && self.keys.is_none_or(|z| (z.low..=z.high).contains(&pitch))
            && self
                .velocities
                .is_none_or(|z| (z.low..=z.high).contains(&v))
    }
}

/// The most chains an instrument stack plays, as Live's racks.
pub const MAX_CHAINS: usize = 16;

impl Track {
    /// Its instrument stack's chains that play, if it has any (no more than [`MAX_CHAINS`]).
    #[must_use]
    pub fn chains(&self) -> &[InstrumentChain] {
        self.stack
            .as_ref()
            .map_or(&[], |s| &s.chains[..s.chains.len().min(MAX_CHAINS)])
    }
}

/// A frozen track's sound (relative to the song's folder, as `Samples/Processed/Freeze/Lead Freeze.wav`) and, by
/// Session slot, each slot clip's own (38.1.4: "only two loop cycles are included in the frozen sample file"). A
/// track frozen with no slot files plays its clips live in the Session view, as before slots were frozen.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Frozen {
    pub file: String,
    #[serde(default)]
    pub slots: Vec<Option<String>>,
}

/// A drums track's kit (song-format.ts `KitSound`): tune in semitones, decay as a multiple, tone from dark to bright.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Kit {
    pub tune: f64,
    pub decay: f64,
    pub tone: f64,
}

impl Default for Kit {
    fn default() -> Kit {
        Kit {
            tune: 0.0,
            decay: 1.0,
            tone: 0.5,
        }
    }
}

/// One drum's own settings on top of the kit (song-format.ts `DrumPad`), and the sound it plays in place of its
/// drum, if it holds one (Live 12 manual, 25.6.1 "Pad View": a sample dropped on a pad plays from that pad's note).
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Pad {
    pub tune: f64,
    pub decay: f64,
    pub level: f64,
    pub pan: f64,
    #[serde(default)]
    pub sample: Option<crate::sampler::SamplerSound>,
    /// A Drum Synth it plays in place of its kit drum (Live 12 manual, 33.1); one it can't read is left out.
    #[serde(default, deserialize_with = "crate::ds::lenient")]
    pub synth: Option<crate::ds::DrumSynth>,
    /// Its choke group, 1 to 16 (Live 12 manual, 25.6: a pad in a group silences the others in it when it plays); 0 none.
    #[serde(default)]
    pub choke: u8,
    /// Its own effects (Live 12 manual, 25.6: each Drum Rack pad holds a chain), as a track's `fx`: what it plays goes
    /// through them before the track's.
    #[serde(default)]
    pub fx: Vec<serde_json::Value>,
}

impl Default for Pad {
    fn default() -> Pad {
        Pad {
            tune: 0.0,
            decay: 1.0,
            level: 1.0,
            pan: 0.0,
            sample: None,
            synth: None,
            choke: 0,
            fx: Vec::new(),
        }
    }
}

impl Pad {
    /// Its choke group, if it has one.
    #[must_use]
    pub fn choke_group(&self) -> Option<u8> {
        (1..=16).contains(&self.choke).then_some(self.choke)
    }
}

/// A point on an automation line: the value at a beat, and how the line bends on its way to the next point (Live 12
/// manual, 25.5.2: a segment is curved by Alt-dragging it): 0 straight; toward 1 it moves early and eases in, toward -1
/// it waits and moves late.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct AutoPoint {
    pub beat: f64,
    pub value: f64,
    #[serde(default)]
    pub curve: f64,
}

/// How far along a segment bent by `curve` its value is, `t` of the way (0 to 1) from one point to the next.
#[must_use]
pub fn bend(t: f64, curve: f64) -> f64 {
    let c = curve.clamp(-1.0, 1.0);
    if c.abs() < 1e-9 {
        t
    } else {
        t.clamp(0.0, 1.0).powf(4f64.powf(-c))
    }
}

/// An automation line's value at each sample of a block: `beat_of(i)` is sample `i`'s beat (rising), and `out` is
/// filled from where the last call left `at` (a place in `points`), so a block costs a step per sample, not a search.
pub fn fill_auto(
    points: &[AutoPoint],
    beat_of: impl Fn(usize) -> f64,
    out: &mut [f32],
    empty: f64,
) {
    if points.is_empty() {
        out.fill(empty as f32);
        return;
    }
    // The first point after the block's first beat.
    let mut next = points.partition_point(|p| p.beat <= beat_of(0));
    for (i, v) in out.iter_mut().enumerate() {
        let beat = beat_of(i);
        while next < points.len() && points[next].beat <= beat {
            next += 1;
        }
        *v = (if next == 0 {
            points[0].value
        } else if next == points.len() {
            points[next - 1].value
        } else {
            let (a, b) = (points[next - 1], points[next]);
            a.value + bend((beat - a.beat) / (b.beat - a.beat), a.curve) * (b.value - a.value)
        }) as f32;
    }
}

/// The value of an automation line at a beat (song-format.ts `autoValueAt`): flat before the first point and after
/// the last, straight between. `points` are in beat order.
#[must_use]
pub fn auto_value_at(points: &[AutoPoint], beat: f64, empty: f64) -> f64 {
    let (Some(first), Some(last)) = (points.first(), points.last()) else {
        return empty;
    };
    if beat <= first.beat {
        return first.value;
    }
    for pair in points.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if beat <= b.beat {
            return if b.beat == a.beat {
                b.value
            } else {
                a.value + bend((beat - a.beat) / (b.beat - a.beat), a.curve) * (b.value - a.value)
            };
        }
    }
    last.value
}

/// A modulator on a track (Live 12's LFO, Shaper and Envelope Follower, as devices that map to a setting): it moves `target`
/// by `amount` (in the setting's own units) times what it makes, added to where the setting is (its automation, or
/// its own value).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Modulator {
    /// `"lfo"`, from -1 to 1 along its shape; `"shaper"`, from -1 to 1 along the line its `points` draw; or `"follow"`,
    /// from 0 to 1 with the track's level before its volume.
    pub kind: String,
    /// `"volume"`, `"pan"`, `"send:<return id>"` or `"fx:<effect id>:<setting>"`.
    #[serde(default)]
    pub target: String,
    #[serde(default)]
    pub amount: f64,
    /// A control device built in the Workbench (kind `"device"`), as the file has it; the song turns it into one
    /// modulator for each setting it moves ([`crate::control::expand`]).
    #[serde(default)]
    pub device: Option<serde_json::Value>,
    /// For a modulator a control device made: the device, and the map part whose signal this one takes.
    #[serde(skip)]
    pub control: Option<(std::sync::Arc<crate::control::ControlDevice>, usize)>,
    /// An LFO's speed in Hz, unless it is synced.
    #[serde(default = "one")]
    pub rate: f64,
    /// Synced to the song: beats for once round (in place of `rate`).
    #[serde(default)]
    pub sync: Option<f64>,
    /// An LFO's shape: `"sine"` (the default), `"triangle"`, `"square"`, `"saw"` (rising) or `"ramp"` (falling).
    #[serde(default)]
    pub shape: Option<String>,
    /// Where in its round an LFO or shaper starts, 0 to 1, at the song's start.
    #[serde(default)]
    pub phase: f64,
    /// A shaper's line through one round: each point's `beat` is where in the round (0 to 1), its `value` -1 to 1, and
    /// its `curve` bends the line to the next point, as automation's. It goes round from the last point to the first.
    #[serde(default)]
    pub points: Vec<AutoPoint>,
    /// An envelope follower's rise and fall times in seconds.
    #[serde(default = "follow_attack")]
    pub attack: f64,
    #[serde(default = "follow_release")]
    pub release: f64,
    /// Off, it moves nothing.
    #[serde(default)]
    pub on: Option<bool>,
}

const fn follow_attack() -> f64 {
    0.01
}

const fn follow_release() -> f64 {
    0.2
}

/// A clip in a Session slot: `bars` long, going round while it plays.
#[derive(Debug, Clone, Deserialize)]
pub struct SlotClip {
    pub bars: f64,
    #[serde(default)]
    pub notes: Vec<Note>,
    /// On an audio track, the sound it plays.
    #[serde(default)]
    pub audio: Option<Audio>,
    /// Its clip envelopes (Live 12 manual, 27), in the clip's own beats: `"volume"` (0 to 1, a share of the track's
    /// volume), `"pan"` (-1 to 1, added to the track's pan), `"send:<return id>"` (0 to 1, a share of the send),
    /// `"fx:<effect id>:<setting>"` (the setting itself, in its own units, while the clip plays) and, for an audio clip,
    /// `"transpose"` (semitones added to its transpose, 27.2.2).
    #[serde(default)]
    pub envelopes: std::collections::BTreeMap<String, Vec<AutoPoint>>,
    /// Envelopes unlinked from the clip (27): each goes round its own loop, in beats from when the clip starts, and
    /// not the clip's.
    #[serde(default)]
    pub unlinked: std::collections::BTreeMap<String, Span>,
    /// What happens when it has played a while (Live 12 manual, 16.7 "Follow Actions"); none, it goes round.
    #[serde(default)]
    pub follow: Option<Follow>,
    /// The groove in the Groove Pool it plays with (14: the Clip Groove chooser); none plays it as written.
    #[serde(default)]
    pub groove: Option<String>,
}

/// A Session clip's follow action (16.7): what plays next on its track.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FollowAction {
    /// Nothing: the clip goes on round, and no follow action fires again until it is launched.
    #[default]
    None,
    Stop,
    /// The clip again, from its start.
    Again,
    /// The clip above in its group (the filled slots next to each other), going round to the last.
    Previous,
    /// The clip below in its group, going round to the first.
    Next,
    First,
    Last,
    /// Any clip in its group, this one too.
    Any,
    /// Any other clip in its group (this one when it is alone).
    Other,
    /// The slot in `jump`.
    Jump,
}

/// A clip's two follow actions, A and B, and the chance of A (B has the rest), fired after `time` beats or, linked,
/// after its length `times` over.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Follow {
    pub a: FollowAction,
    pub b: FollowAction,
    /// The chance of A, 0 to 1 (Live's Chance A against Chance B).
    pub chance: f64,
    /// Beats from its launch to the action (Live's Follow Action Time, unlinked); none, linked to the clip's end.
    pub time: Option<f64>,
    /// Linked: how many times round the clip before the action (Live's Follow Action Multiplier).
    pub times: f64,
    /// Jump's slot.
    pub jump: Option<usize>,
}

impl Default for Follow {
    fn default() -> Follow {
        Follow {
            a: FollowAction::Next,
            b: FollowAction::None,
            chance: 1.0,
            time: None,
            times: 1.0,
            jump: None,
        }
    }
}

impl Follow {
    /// Beats from the clip's launch to its action, for a clip `length` beats long; none when it never fires.
    #[must_use]
    pub fn after(&self, length: f64) -> Option<f64> {
        let beats = match self.time {
            Some(t) if t.is_finite() => t,
            _ => {
                length
                    * if self.times.is_finite() {
                        self.times.clamp(1.0, 64.0)
                    } else {
                        1.0
                    }
            }
        };
        (beats > 1e-9 && (self.a != FollowAction::None || self.b != FollowAction::None))
            .then_some(beats)
    }
}

/// A clip in Arrange: `length` song beats from `start`, playing its own notes from `offset`, going round `loop` if it
/// has one.
#[derive(Debug, Clone, Deserialize)]
pub struct Clip {
    pub start: f64,
    pub length: f64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default, rename = "loop")]
    pub cycle: Option<Span>,
    #[serde(default)]
    pub offset: f64,
    #[serde(default)]
    pub notes: Vec<Note>,
    /// On an audio track, the sound it plays.
    #[serde(default)]
    pub audio: Option<Audio>,
    /// Its clip envelopes (Live 12 manual, 27), in the clip's own beats: `"volume"` (0 to 1, a share of the track's
    /// volume), `"pan"` (-1 to 1, added to the track's pan), `"send:<return id>"` (0 to 1, a share of the send),
    /// `"fx:<effect id>:<setting>"` (the setting itself, in its own units, while the clip plays) and, for an audio clip,
    /// `"transpose"` (semitones added to its transpose, 27.2.2).
    #[serde(default)]
    pub envelopes: std::collections::BTreeMap<String, Vec<AutoPoint>>,
    /// Envelopes unlinked from the clip (27): each goes round its own loop, in beats from when the clip starts, and
    /// not the clip's.
    #[serde(default)]
    pub unlinked: std::collections::BTreeMap<String, Span>,
    /// The groove in the Groove Pool it plays with (14: the Clip Groove chooser); none plays it as written.
    #[serde(default)]
    pub groove: Option<String>,
    /// An audio clip's fade in and fade out, in beats from its start and to its end (Live 12, 22 "Audio Clip Fades");
    /// where two clips meet, they crossfade over the longer of the two (see the renderer).
    #[serde(default, rename = "fadeIn")]
    pub fade_in: f64,
    #[serde(default, rename = "fadeOut")]
    pub fade_out: f64,
}

/// An audio clip's sound (Live 12 manual, chapter 9): a WAV file in the song's folder, from `offset` seconds in, at
/// `gain_db`. Unwarped, it plays at its own speed whatever the tempo (9.2 "Tempo Control and Warping"). Warped, it
/// follows the song's tempo: its `bpm`, or its warp markers (9.2.3), pin its own beats to places in the file.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Audio {
    /// Relative to the song's folder, as `Samples/Recorded/Vocal 1.wav`.
    pub file: String,
    #[serde(default)]
    pub gain_db: f64,
    /// Where in the file the clip's first beat is, in seconds.
    #[serde(default)]
    pub offset: f64,
    #[serde(default)]
    pub warp: bool,
    /// The warp mode (9.3): `"repitch"` plays faster or slower like a turntable. The others (beats, tones, texture,
    /// complex, complexpro) keep their pitch with the granular stretcher in [`crate::sample`]; none is Re-Pitch.
    #[serde(default)]
    pub mode: Option<String>,
    /// The file's own tempo, warped with no markers.
    #[serde(default)]
    pub bpm: Option<f64>,
    /// Warp markers: a sample frame of the file at a beat of the clip, in order.
    #[serde(default)]
    pub markers: Vec<WarpMarker>,
    /// Its pitch in semitones, hundredths as cents (Live 12 manual, 8.4.7 "Clip Gain and Pitch"), -48 to 48. Only a
    /// warped clip in a mode that keeps pitch is transposed: Re-Pitch deactivates it (9.3.4).
    #[serde(default)]
    pub transpose: f64,
    /// Notes moved in the pitch editor: each a stretch of the file (seconds) and how far it is moved (semitones).
    #[serde(default)]
    pub tune: Vec<Tune>,
}

/// A stretch of an audio file moved in pitch in the pitch editor (`clip.audio.tune` in a song file).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Tune {
    /// Seconds into the file where it starts and ends.
    pub start: f64,
    pub end: f64,
    /// How far it is moved, in semitones (hundredths as cents), -24 to 24.
    pub shift: f64,
    /// How much of its drift and vibrato is taken out, toward its own pitch: 0 (as sung) to 1 (held steady).
    #[serde(default)]
    pub drift: f64,
    /// How far it is moved in time, in seconds (earlier below 0): it plays from `start + time`, as long as it was, and
    /// the sound either side of it is stretched or squeezed to meet it.
    #[serde(default)]
    pub time: f64,
    /// How far its formants (the voice's character: throat and mouth, apart from the note) are moved, in semitones,
    /// -12 to 12: up sounds smaller and brighter, down bigger and darker.
    #[serde(default)]
    pub formant: f64,
}

impl Tune {
    /// Whether it changes anything.
    #[must_use]
    pub fn moves(&self) -> bool {
        self.end > self.start
            && (self.shift != 0.0 || self.drift > 0.0 || self.time != 0.0 || self.formant != 0.0)
    }
}

impl Audio {
    /// The key its sound is kept under in the song's sounds: the file, or the file with its notes moved.
    #[must_use]
    pub fn sound_key(&self) -> String {
        let tune: Vec<&Tune> = self.tune.iter().filter(|t| t.moves()).collect();
        if tune.is_empty() {
            return self.file.clone();
        }
        let mut key = format!("{}#tune", self.file);
        for t in tune {
            key.push_str(&format!(":{:.4},{:.4},{:.3}", t.start, t.end, t.shift));
            if t.drift > 0.0 || t.time != 0.0 || t.formant != 0.0 {
                key.push_str(&format!(",{:.2},{:.3}", t.drift, t.time));
            }
            if t.formant != 0.0 {
                key.push_str(&format!(",{:.2}", t.formant));
            }
        }
        key
    }
}

/// A warp marker (ui/Waveform.tsx `WarpMarker`): the file's `sample` frame lands on the clip's `beat`.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct WarpMarker {
    pub sample: f64,
    pub beat: f64,
}

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Span {
    pub start: f64,
    pub end: f64,
}

const fn one() -> f64 {
    1.0
}

/// A note, in beats from the song's start.
#[derive(Debug, Clone, Deserialize)]
pub struct Note {
    pub pitch: u8,
    pub start: f64,
    pub length: f64,
    pub velocity: f64,
    /// The chance it plays each time it comes round, 0 to 1 (Live 12's note Chance); left out, it always plays.
    #[serde(default = "one")]
    pub chance: f64,
    /// How many times it plays, evenly over its length (Live 13's step Repeat); 1 or none plays it once.
    #[serde(default)]
    pub repeat: u32,
    /// For one of a note's repeats: where the note it came from starts, so all of them share one roll of its chance.
    #[serde(skip)]
    pub from: Option<f64>,
    /// How it moves while it sounds (MPE, Live 12's Note Expression): its own pitch bend, slide and pressure.
    #[serde(flatten)]
    pub expression: Expression,
}

/// A note's own expression (Live 12 manual, "MPE" and Note Expression), each a line in beats from the note's start:
/// `bend` in semitones (-48 to 48) moves its pitch, `slide` (0 to 1, MPE's Y) opens its filter, `pressure` (0 to 1)
/// makes it louder as it is pressed. Shared, so copying a note to play it copies no points.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Expression {
    #[serde(default, deserialize_with = "shared_points")]
    pub bend: Option<std::sync::Arc<[AutoPoint]>>,
    #[serde(default, deserialize_with = "shared_points")]
    pub slide: Option<std::sync::Arc<[AutoPoint]>>,
    #[serde(default, deserialize_with = "shared_points")]
    pub pressure: Option<std::sync::Arc<[AutoPoint]>>,
}

impl Expression {
    /// Whether it has any line at all.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.bend.is_none() && self.slide.is_none() && self.pressure.is_none()
    }
}

/// Up to 64 points, sorted by beat; none when there are none.
fn shared_points<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<std::sync::Arc<[AutoPoint]>>, D::Error> {
    let mut points: Vec<AutoPoint> = Vec::deserialize(d)?;
    points.retain(|p| p.beat.is_finite() && p.value.is_finite());
    points.truncate(64);
    points.sort_by(|a, b| a.beat.total_cmp(&b.beat));
    Ok((!points.is_empty()).then(|| points.into()))
}

/// The most times a note repeats.
pub const MAX_REPEAT: u32 = 8;

impl Note {
    /// The note as it plays: its repeats, each an equal part of its length, or itself when it plays once.
    pub fn repeats(&self) -> impl Iterator<Item = Note> + '_ {
        let times = self.repeat.clamp(1, MAX_REPEAT);
        let part = self.length / f64::from(times);
        (0..times).map(move |k| {
            if times == 1 {
                self.clone()
            } else {
                Note {
                    start: self.start + part * f64::from(k),
                    length: part,
                    repeat: 1,
                    from: Some(self.from.unwrap_or(self.start)),
                    ..self.clone()
                }
            }
        })
    }

    /// Whether it plays when it comes round at `beat` on the track whose dice are `dice`: always at full chance, else
    /// by a roll that is the same each time the song is rendered (and differs each time round a loop).
    #[must_use]
    pub fn plays(&self, beat: f64, dice: u64) -> bool {
        if self.chance >= 1.0 || self.chance.is_nan() {
            return true;
        }
        if self.chance <= 0.0 {
            return false;
        }
        // The roll is where the note it came from falls, so a note's repeats play or rest together.
        let at = beat - self.start + self.from.unwrap_or(self.start);
        let mut x = dice
            ^ u64::from(self.pitch).wrapping_mul(0x9E37_79B9_7F4A_7C15)
            ^ ((at * 960.0).round() as i64 as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        x ^= x >> 30;
        x = x.wrapping_mul(0xBF58_476D_1CE4_E5B9);
        x ^= x >> 27;
        x = x.wrapping_mul(0x94D0_49BB_1331_11EB);
        x ^= x >> 31;
        ((x >> 11) as f64 / (1u64 << 53) as f64) < self.chance
    }
}

/// A track's dice for its notes' chances: from its id, so each track rolls its own.
#[must_use]
pub fn dice_of(id: &str) -> u64 {
    id.bytes().fold(0xCBF2_9CE4_8422_2325, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01B3)
    })
}

/// A track's own sound (song-format.ts `Sound`): oscillator, filter, envelope and vibrato.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
    pub shape: f64,
    pub detune: f64,
    pub sub: f64,
    pub drive: f64,
    pub cutoff: f64,
    pub resonance: f64,
    pub env_amount: f64,
    pub attack: f64,
    pub decay: f64,
    pub sustain: f64,
    pub release: f64,
    pub vibrato: f64,
    pub rate: f64,
}

impl Sound {
    /// What each instrument starts as (song-format.ts `SOUND_DEFAULTS`). Drums have a kit instead.
    #[must_use]
    pub fn default_for(instrument: Instrument) -> Option<Sound> {
        let s = |shape, detune, cutoff, resonance, decay, sustain, attack, release| Sound {
            shape,
            detune,
            sub: 0.0,
            drive: 0.0,
            cutoff,
            resonance,
            env_amount: 0.0,
            attack,
            decay,
            sustain,
            release,
            vibrato: 0.0,
            rate: 5.0,
        };
        match instrument {
            Instrument::Piano => Some(s(0.2, 0.0, 5000.0, 0.0, 0.8, 0.3, 0.005, 0.3)),
            Instrument::Bass => Some(s(1.0, 0.0, 700.0, 0.1, 0.3, 1.0, 0.005, 0.08)),
            Instrument::Pad => Some(s(1.0, 14.0, 1800.0, 0.1, 0.3, 1.0, 0.25, 0.5)),
            Instrument::Lead => Some(s(0.7, 0.0, 5000.0, 0.1, 0.3, 1.0, 0.005, 0.08)),
            Instrument::Drums
            | Instrument::String
            | Instrument::Mallet
            | Instrument::Electric
            | Instrument::Wavetable
            | Instrument::Fm
            | Instrument::Device => None,
        }
    }
}

impl Song {
    /// Reads a song from its JSON text.
    ///
    /// # Errors
    /// When the text is not a song.
    pub fn parse(text: &str) -> Result<Song, String> {
        let mut song: Song = serde_json::from_str(text)
            .map_err(|e| format!("That is not a song Music can play: {e}"))?;
        if !(song.tempo.is_finite() && (20.0..=400.0).contains(&song.tempo)) {
            return Err("The song's tempo is out of range.".to_owned());
        }
        song.apply_grooves();
        song.apply_midi_fx();
        for track in &mut song.tracks {
            track.mods = crate::control::expand(std::mem::take(&mut track.mods));
            if track.instrument == Instrument::Device {
                track.patch = track
                    .device
                    .as_ref()
                    .and_then(crate::patch::PatchSynth::read)
                    .map(std::sync::Arc::new);
            }
        }
        Ok(song)
    }

    /// Plays each track's notes through its MIDI effects (30), in Arrange and Session alike; the notes as written stay
    /// in the file, as a groove's do.
    pub fn apply_midi_fx(&mut self) {
        let spb = 60.0 / self.tempo;
        let bar = self.bar_beats();
        let song_beats = f64::from(self.bars) * bar;
        for track in &mut self.tracks {
            let fx = crate::midifx::read(&track.midi_fx);
            if fx.is_empty() || track.kind.as_deref() == Some("audio") {
                continue;
            }
            for clip in &mut track.clips {
                clip.notes = crate::midifx::apply(
                    &fx,
                    &clip.notes,
                    spb,
                    clip.cycle
                        .as_ref()
                        .map_or(clip.length + clip.offset, |c| c.end),
                );
            }
            for slot in track.slots.iter_mut().flatten() {
                slot.notes = crate::midifx::apply(&fx, &slot.notes, spb, slot.bars * bar);
            }
            if !track.notes.is_empty() {
                track.notes = crate::midifx::apply(&fx, &track.notes, spb, song_beats);
            }
        }
    }

    /// The tracks heard: the soloed ones if any are, else every one not muted (song-format.ts `audible`).
    pub fn audible(&self) -> impl Iterator<Item = &Track> {
        // A group's mute and solo reach everything in it, however deep.
        let solo = self.tracks.iter().any(|t| t.solo) || self.groups().any(|g| g.solo);
        self.tracks.iter().filter(move |t| {
            let mut up = self.groups_up(t.group.as_deref());
            if solo {
                t.solo || up.any(|g| g.solo)
            } else {
                !t.muted && !up.any(|g| g.muted)
            }
        })
    }

    /// The groups the engine plays: the first [`MAX_GROUPS`], each id once.
    pub fn groups(&self) -> impl Iterator<Item = &Group> {
        self.groups
            .iter()
            .take(MAX_GROUPS)
            .enumerate()
            .filter(|(i, g)| !self.groups[..*i].iter().any(|h| h.id == g.id))
            .map(|(_, g)| g)
    }

    /// The group with this id, and the groups it is in, innermost first; a group named twice in the chain (a loop)
    /// ends it.
    pub fn groups_up<'a>(&'a self, from: Option<&'a str>) -> impl Iterator<Item = &'a Group> + 'a {
        let mut seen: Vec<&str> = Vec::new();
        let mut at = from;
        std::iter::from_fn(move || {
            let id = at?;
            if seen.contains(&id) || seen.len() >= MAX_GROUPS {
                return None;
            }
            seen.push(id);
            let g = self.groups().find(|g| g.id == id)?;
            at = g.group.as_deref();
            Some(g)
        })
    }

    /// Every note a track plays, in song beats and in time order: its clips laid out (cut at a clip's end, and going
    /// round a clip's loop), or a version 1 track's notes as they are.
    #[must_use]
    pub fn notes_of(track: &Track) -> Vec<Note> {
        let mut out: Vec<Note> = track
            .notes
            .iter()
            .filter(|n| n.length > 0.0)
            .cloned()
            .collect();
        for clip in track.clips.iter().filter(|c| !c.muted && c.length > 0.0) {
            let (from, to) = match clip.cycle {
                Some(c) if c.end > c.start => (c.start, c.end),
                _ => (f64::NEG_INFINITY, f64::INFINITY),
            };
            let looped = from.is_finite();
            // The clip's own time at its start, and each pass through it (one without a loop).
            let mut own = clip.offset;
            let mut played = 0.0;
            while played < clip.length && out.len() < MAX_NOTES {
                let pass_end = if looped { to } else { f64::INFINITY };
                let span = (pass_end - own).min(clip.length - played);
                for n in &clip.notes {
                    if n.start < own - 1e-9 || n.start >= own + span - 1e-9 || n.length <= 0.0 {
                        continue;
                    }
                    let at = clip.start + played + (n.start - own);
                    let length = n.length.min(clip.start + played + span - at);
                    out.push(Note {
                        start: at,
                        length,
                        ..n.clone()
                    });
                }
                played += span;
                own = if looped { from } else { own + span };
                if !looped || span <= 1e-9 {
                    break;
                }
            }
        }
        out.truncate(MAX_NOTES);
        // Each note's repeats in its place (Live 13's step Repeat).
        if out.iter().any(|n| n.repeat > 1) {
            out = out.iter().flat_map(Note::repeats).take(MAX_NOTES).collect();
        }
        out.sort_by(|a, b| a.start.total_cmp(&b.start));
        out
    }

    /// Whether a track plays audio clips rather than notes.
    #[must_use]
    pub fn is_audio(track: &Track) -> bool {
        track.kind.as_deref() == Some("audio")
    }

    /// The automation of `track`'s setting `name`, in beat order, unless it has none or it is overridden.
    #[must_use]
    pub fn auto_of(track: &Track, name: &str) -> Vec<AutoPoint> {
        let fallback = if name == "volume" {
            track.volume_auto.as_slice()
        } else {
            &[]
        };
        points_of(&track.auto, &track.auto_off, name, fallback)
    }

    /// Main's automation of `name` (`"volume"`), as [`Song::auto_of`] a track's.
    #[must_use]
    pub fn main_auto_of(&self, name: &str) -> Vec<AutoPoint> {
        points_of(&self.main.auto, &self.main.auto_off, name, &[])
    }

    /// The plug-in instrument a track plays its notes on, if it is a plug-in track.
    #[must_use]
    pub fn plugin_of(track: &Track) -> Option<&serde_json::Value> {
        track
            .plugin
            .as_ref()
            .filter(|_| track.kind.as_deref() == Some("plugin"))
    }

    /// The sampler a track plays its notes on, if it is a sampler track.
    #[must_use]
    pub fn sampler_of(track: &Track) -> Option<&crate::sampler::SamplerSound> {
        track
            .sampler
            .as_ref()
            .filter(|_| track.kind.as_deref() == Some("sampler"))
    }

    /// The song as one track heard alone for freezing `id`: its instrument, clips and effects at full volume, in the
    /// middle, sending nothing, through a Main with no effects at 1 (so the file is what goes into its volume and pan).
    /// It keeps its Session clips, for [`crate::render::render_slot`]. `None` when the song has no such track.
    #[must_use]
    pub fn for_freezing(&self, id: &str) -> Option<Song> {
        let mut track = self.tracks.iter().find(|t| t.id == id)?.clone();
        track.volume = 1.0;
        track.pan = 0.0;
        track.muted = false;
        track.solo = false;
        track.frozen = None;
        track.volume_auto.clear();
        // What goes into its volume, pan and sends stays out of the file; what moves its sound (effects, its
        // instrument's filter, a plug-in's parameters) is in it.
        let kept = |name: &str| name != "volume" && name != "pan" && !name.starts_with("send:");
        track.auto.retain(|name, _| kept(name));
        track.mods.retain(|m| kept(&m.target));
        track.sends.clear();
        Some(Song {
            tracks: vec![track],
            returns: Vec::new(),
            main: Main {
                volume: 1.0,
                ..Main::default()
            },
            ..self.clone()
        })
    }

    /// The song's length in beats.
    #[must_use]
    pub fn beats(&self) -> f64 {
        f64::from(self.bars) * self.bar_beats()
    }

    /// The time signature kept to what the window allows: 1 to 32 beats of a whole, half, quarter, eighth or sixteenth.
    #[must_use]
    pub fn meter(&self) -> (u32, u32) {
        match self.signature {
            Some([n, d]) if (1..=32).contains(&n) && matches!(d, 1 | 2 | 4 | 8 | 16) => (n, d),
            _ => (4, 4),
        }
    }

    /// Quarter-note beats in a bar: 4 in 4/4, 3 in 3/4 and in 6/8, 3.5 in 7/8.
    #[must_use]
    pub fn bar_beats(&self) -> f64 {
        let (n, d) = self.meter();
        f64::from(n) * 4.0 / f64::from(d)
    }

    /// Quarter-note beats from one beat of the time signature to the next: 1 in 4/4, a half in 6/8. The metronome ticks on them.
    #[must_use]
    pub fn beat_unit(&self) -> f64 {
        4.0 / f64::from(self.meter().1)
    }
}

/// The points of `name` in `auto` (or `fallback` when it has none), finite and in beat order; none when it is overridden.
pub(crate) fn points_of(
    auto: &std::collections::BTreeMap<String, Vec<AutoPoint>>,
    off: &[String],
    name: &str,
    fallback: &[AutoPoint],
) -> Vec<AutoPoint> {
    if off.iter().any(|n| n == name) {
        return Vec::new();
    }
    let mut points = auto
        .get(name)
        .map_or_else(|| fallback.to_vec(), Clone::clone);
    points.retain(|p| p.beat.is_finite() && p.value.is_finite());
    points.sort_by(|a, b| a.beat.total_cmp(&b.beat));
    points
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn a_song_from_the_window_loads_and_keeps_only_what_is_heard() {
        let song = Song::parse(r#"{"version":1,"tempo":120,"key":"C major","bars":2,"scenes":["A"],"tracks":[
            {"id":"t1","name":"Keys","instrument":"piano","volume":0.8,"pan":0,"muted":false,"solo":false,"color":"blue","notes":[{"pitch":60,"start":0,"length":1,"velocity":0.8}],"fx":[]},
            {"id":"t2","name":"Bass","instrument":"bass","volume":0.7,"pan":-0.2,"muted":true,"solo":false,"color":"amber","notes":[]}]}"#)
        .unwrap();
        assert_eq!(song.beats(), 8.0);
        assert_eq!(
            song.audible().map(|t| t.id.as_str()).collect::<Vec<_>>(),
            ["t1"]
        );
        assert!(Song::parse(r#"{"tempo":0,"bars":1}"#).is_err());
    }

    #[test]
    fn clips_lay_their_notes_out_in_song_time_going_round_their_loops() {
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":4,"tracks":[{"id":"t1","instrument":"bass","clips":[
            {"id":"c1","start":4,"length":5,"loop":{"start":0,"end":2},"notes":[{"pitch":40,"start":0,"length":1,"velocity":1},{"pitch":43,"start":1.5,"length":1,"velocity":1}]},
            {"id":"c2","start":10,"length":2,"offset":1,"notes":[{"pitch":50,"start":0,"length":1,"velocity":1},{"pitch":52,"start":2,"length":4,"velocity":1}]},
            {"id":"c3","start":12,"length":2,"muted":true,"notes":[{"pitch":60,"start":0,"length":1,"velocity":1}]}]}]}"#).unwrap();
        let notes: Vec<(u8, f64, f64)> = Song::notes_of(&song.tracks[0])
            .iter()
            .map(|n| (n.pitch, n.start, n.length))
            .collect();
        // c1 goes round its two beats: 40 at 4, 6, 8; 43 at 5.5 and 7.5 cut to the loop's end. c2 starts a beat in, so
        // 50 is left out and 52 plays at 11, cut at the clip's end. c3 is muted.
        assert_eq!(
            notes,
            [
                (40, 4.0, 1.0),
                (43, 5.5, 0.5),
                (40, 6.0, 1.0),
                (43, 7.5, 0.5),
                (40, 8.0, 1.0),
                (52, 11.0, 1.0)
            ]
        );
    }
}

/// When an audio track hears its input (Live 12, 19.2 "Monitoring").
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Monitor {
    /// While it is armed.
    #[default]
    Auto,
    /// Always, armed or not; its clips are not heard.
    In,
    /// Never: an armed track records what it isn't heard playing.
    Off,
}
