//! Live playback: the song rendered on the audio thread of the computer's sound output.
//!
//! The audio thread only renders. Everything it is given is made beforehand on the caller's side and handed over
//! through a wait-free queue ([`rtrb`]): a [`Renderer`] for the song from a beat, or Stop. What it lets go of comes
//! back through a second queue to be dropped here, so the audio thread neither allocates nor frees. Its position and
//! the levels go the other way as atomics, read whenever the window asks (about 30 times a second).

// The audio side is driven by the output device on Windows and macOS; elsewhere only the tests use it.
#![cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]

use crate::render::{MAX_BLOCK, Oneshot, Oneshots, Playing, Renderer, SessionState};
use crate::song::Song;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

/// The most tracks whose levels are reported; the master's comes after them.
pub const MAX_METERS: usize = 128;
/// The most levels between devices measured: coming in, then after each device or stack of a chain.
const MAX_TAPS: usize = 48;
/// The key of the level coming into a chain, before its devices.
const TAP_IN: u64 = u64::MAX;
/// The track whose devices are metered, and its effects' ids by their [`crate::fx::fx_key`].
type Metering = (String, Vec<(u64, String)>);

// Carried by value through a fixed ring: boxing the big variant would free memory on the audio thread.
#[allow(clippy::large_enum_variant)]
pub(crate) enum Command {
    /// Play this from where it starts, taking over what the one before it still has sounding.
    Play(Box<Renderer>),
    Stop,
    /// In the Session view: start a track's clip in a slot (or stop it) at the next bar line.
    Launch(usize, Option<usize>),
    /// A sound apart from the song: a note heard as it is played or put in, or a count-in.
    Oneshot(Oneshot),
    /// A key pressed or lifted on a keyboard at this moment: placed a block after it, so every note is late by the
    /// same amount and none jitters with where in a block it came.
    Played(Oneshot, std::time::Instant),
    /// What comes in from the sound input, its channels interleaved, and how many there are; or none. (Rare: letting
    /// the old one go may free its queue here.)
    Input(Option<(rtrb::Consumer<f32>, usize)>),
    /// The armed audio tracks heard from the input, each through its effects. (Rare: the list before is let go here.)
    Monitor(Vec<Monitored>),
    /// The track keys play: they go through its effects, then its volume and pan. (Rare: the one before is let go here.)
    Keys(Option<Box<ArmedKeys>>),
    /// Takes, one for each armed audio track: its channels are handed to its queue while the song plays. None ends them.
    Record(Vec<(Pick, rtrb::Producer<f32>)>),
    /// The song's Main level, which notes played apart from it go through as its own do, and its metronome's level.
    Levels {
        main: f32,
        metronome: f32,
    },
    /// The plug-in instrument keys and previews play, at its track's volume and pan (rare: the one before is let go
    /// here).
    Live(Option<Box<crate::plugin::Instrument>>, crate::render::Gains),
    /// The live plug-in's track volume and pan moved.
    LiveGains(crate::render::Gains),
    /// The drum pads with effects of their own that keys (true) or previews (false) play through. (Rare: the ones
    /// before are let go here.)
    Pads(bool, Vec<crate::render::KeyPad>),
    /// A held key's note bent, slid or pressed (a keyboard's wheel, slide or pressure; one key's own on an MPE one).
    Express(u8, crate::voice::LiveExpression),
}

/// What the audio thread reports.
pub(crate) struct Shared {
    playing: AtomicBool,
    /// A note preview or count-in is sounding (with the transport stopped or not).
    sounding: AtomicBool,
    /// The beat it has reached, as f64 bits.
    beat: AtomicU64,
    /// Each track's level and then the master's, left and right, as f32 bits.
    peaks: Vec<(AtomicU32, AtomicU32)>,
    /// How many of `peaks` are tracks.
    tracks: AtomicU32,
    /// From the audio being made to it being heard, in microseconds.
    latency_us: AtomicU64,
    /// In the Session view, each track's slot playing (-1 for none), the beat it started on (f64 bits), and the
    /// launch waiting (`NO_LAUNCH` for none, -1 to stop).
    session: Vec<(AtomicI32, AtomicU64, AtomicI32)>,
    /// The effect the Workbench has open: its lane (-1 for none), its [`crate::fx::fx_key`], and a count that moves on
    /// each time it changes. Then each of its parts' level in dB, as f64 bits (NaN for none yet).
    watch_lane: AtomicI32,
    watch_key: AtomicU64,
    watch_turn: AtomicU32,
    parts: Vec<AtomicU64>,
    /// The track whose devices are shown, its lane (-1 for none): the loudest sample between its devices in the last
    /// block, as f32 bits, each by its effect's key ([`TAP_IN`] coming in), and how many of `taps` hold one.
    meter_lane: AtomicI32,
    taps: Vec<(AtomicU64, AtomicU32)>,
    tap_count: AtomicU32,
    /// The beat a take's first frame was played at (f64 bits, NaN before it has one), and whether the writer fell
    /// behind and frames were lost.
    take_beat: AtomicU64,
    take_lost: AtomicBool,
    /// From sound reaching the input to the engine having it, in microseconds.
    input_latency_us: AtomicU64,
    /// Frames the sound input has given since it opened: how to tell an input that never starts from a quiet one.
    input_frames: AtomicU64,
}

/// The most channels of a sound input that are kept (a recording interface's first eight).
pub const MAX_INPUTS: usize = 8;

/// Which channels of the sound input a track records: one (counted from 0) on both sides, or the first two as left and
/// right (none; the first alone when it has one). Live 12 manual, 19.1 "Choosing what to record".
pub type Pick = Option<u32>;

/// The pick that records what Main plays (Live 12's Resampling) in place of the input.
pub const RESAMPLE: u32 = u32::MAX;

/// Picks from here up to [`RESAMPLE`] record a track of the song (Audio From a track): its lane, counted from here.
pub const FROM_TRACK: u32 = 0x4000_0000;

/// Whether a pick records the song as it plays (Main, or a track of it) rather than the sound input.
fn internal(pick: Pick) -> bool {
    pick.is_some_and(|c| c >= FROM_TRACK)
}

/// The lane a pick records, when it records a track of the song.
fn lane_picked(pick: Pick) -> Option<usize> {
    pick.filter(|c| (FROM_TRACK..RESAMPLE).contains(c))
        .map(|c| (c - FROM_TRACK) as usize)
}

/// What a track of `song` records: its input's channels, Main with `resample`, or the track it takes audio from.
///
/// # Errors
/// When the track it takes audio from is not in the song or is not heard.
pub fn pick_of(song: &crate::song::Song, track: &crate::song::Track) -> Result<Pick, String> {
    if track.resample {
        return Ok(Some(RESAMPLE));
    }
    match track.audio_from.as_deref() {
        Some(id) => {
            let name = song.tracks.iter().find(|t| t.id == id).map_or_else(
                || "The track it records from".to_owned(),
                |t| {
                    t.name
                        .clone()
                        .unwrap_or_else(|| "The track it records from".to_owned())
                },
            );
            let lane = crate::render::lane_index(song, id)
                .filter(|_| id != track.id)
                .ok_or_else(|| {
                    format!("{name} isn't playing, so there is nothing to record from it.")
                })?;
            Ok(Some(FROM_TRACK + u32::try_from(lane).unwrap_or(0)))
        }
        None => Ok(track.input),
    }
}

/// An armed audio track heard from the sound input (Live 12 manual, 19.2 "Monitoring"). While the song plays, what
/// comes in goes into its track as its clips do, through its volume, effects, pan and sends; stopped, through effects
/// of its own made like the track's, then its volume and pan. Made on the caller's side, with room for a block.
pub struct Monitored {
    track: String,
    pick: Pick,
    gains: crate::render::Gains,
    chain: Option<Box<crate::fx::Chain>>,
    left: Vec<f32>,
    right: Vec<f32>,
    /// Heard in its track this block (it plays), not apart from it.
    fed: bool,
}

/// The track keys play (Live 12 manual, 19.2: what is played is heard through the track's devices). While the song
/// plays, keys go into its track as its notes do; stopped, through effects of its own made like the track's, then its
/// volume and pan. Made on the caller's side, with room for a block.
pub struct ArmedKeys {
    track: String,
    gains: crate::render::Gains,
    chain: Option<Box<crate::fx::Chain>>,
    left: Vec<f32>,
    right: Vec<f32>,
    /// Samples since a key last sounded, so its effects' tails ring out and then it rests.
    quiet: usize,
}

/// How long an armed track's effects ring on after its keys fall silent, in seconds (a long reverb's tail).
const KEYS_TAIL: f64 = 3.0;

/// The most armed tracks heard in the song as it plays (more are heard apart from it).
const MAX_FEEDS: usize = 16;

/// The most parts of a device (as `Device::new` takes).
const MAX_PARTS: usize = 24;

const NO_LAUNCH: i32 = i32::MIN;

impl Shared {
    fn new() -> Shared {
        Shared {
            playing: AtomicBool::new(false),
            sounding: AtomicBool::new(false),
            beat: AtomicU64::new(0),
            peaks: (0..=MAX_METERS)
                .map(|_| (AtomicU32::new(0), AtomicU32::new(0)))
                .collect(),
            tracks: AtomicU32::new(0),
            latency_us: AtomicU64::new(0),
            session: (0..MAX_METERS)
                .map(|_| {
                    (
                        AtomicI32::new(-1),
                        AtomicU64::new(0),
                        AtomicI32::new(NO_LAUNCH),
                    )
                })
                .collect(),
            watch_lane: AtomicI32::new(-1),
            watch_key: AtomicU64::new(0),
            watch_turn: AtomicU32::new(0),
            parts: (0..MAX_PARTS)
                .map(|_| AtomicU64::new(f64::NAN.to_bits()))
                .collect(),
            meter_lane: AtomicI32::new(-1),
            taps: (0..MAX_TAPS)
                .map(|_| (AtomicU64::new(0), AtomicU32::new(0)))
                .collect(),
            tap_count: AtomicU32::new(0),
            take_beat: AtomicU64::new(f64::NAN.to_bits()),
            take_lost: AtomicBool::new(false),
            input_latency_us: AtomicU64::new(0),
            input_frames: AtomicU64::new(0),
        }
    }
}

/// The audio thread's side: what it plays, and where it hands things back.
pub(crate) struct AudioSide {
    commands: rtrb::Consumer<Command>,
    trash: rtrb::Producer<Box<Renderer>>,
    shared: Arc<Shared>,
    playing: Option<Box<Renderer>>,
    oneshots: Oneshots,
    rate: f64,
    /// The `watch_turn` last seen.
    watch_turn: u32,
    left: Vec<f32>,
    right: Vec<f32>,
    /// The sound input and how many channels it has, a block of each channel, the tracks it is heard on and the takes
    /// it goes to.
    input: Option<rtrb::Consumer<f32>>,
    in_channels: usize,
    ins: Vec<Vec<f32>>,
    monitor: Vec<Monitored>,
    /// What keys play on the armed track (apart from previews and count-ins), and where it goes.
    played: Oneshots,
    keys: Option<Box<ArmedKeys>>,
    takes: Vec<(Pick, rtrb::Producer<f32>)>,
    take_started: bool,
    /// Each meter's held peak, left and right, and the seconds it is held for yet.
    held: Vec<(f32, f32, f64)>,
}

impl AudioSide {
    /// Fills an interleaved buffer of `channels` channels: the left and right, and silence on any others.
    pub(crate) fn fill(&mut self, data: &mut [f32], channels: usize) {
        self.fill_at(data, channels, std::time::Instant::now());
    }

    /// As [`AudioSide::fill`], with the block made at `now`.
    pub(crate) fn fill_at(&mut self, data: &mut [f32], channels: usize, now: std::time::Instant) {
        let frames = data.len() / channels.max(1);
        while let Ok(command) = self.commands.pop() {
            match command {
                Command::Play(mut next) => {
                    if let Some(mut old) = self.playing.take() {
                        next.adopt(&mut old);
                        self.let_go(old);
                    }
                    self.playing = Some(next);
                }
                Command::Launch(track, slot) => {
                    if let Some(renderer) = self.playing.as_mut() {
                        renderer.launch(track, slot);
                    }
                }
                Command::Oneshot(shot) => self.route(shot),
                Command::Live(live, gains) => self.oneshots.play_on(live, gains),
                Command::LiveGains(gains) => self.oneshots.live_gains(gains),
                Command::Express(key, e) => {
                    self.played.express(key, e, self.rate);
                    self.oneshots.express(key, e, self.rate);
                    // A plug-in instrument the song plays, played from the keyboard: its held note too.
                    if let (Some(live), Some(r)) = (self.oneshots.live(), self.playing.as_mut()) {
                        if let Some(p) = r.plugin_like(live) {
                            p.express(key, e, self.rate);
                        }
                    }
                }
                Command::Levels { main, metronome } => {
                    self.oneshots.main = main;
                    self.oneshots.metronome = metronome;
                }
                Command::Played(shot, at) => {
                    let wait = place(at, now, frames, self.rate);
                    let shot = match shot {
                        Oneshot::Press {
                            key,
                            voice,
                            gains,
                            layer,
                            ..
                        } => Oneshot::Press {
                            key,
                            voice,
                            gains,
                            wait,
                            layer,
                        },
                        Oneshot::Lift { key, .. } => Oneshot::Lift { key, wait },
                        Oneshot::Hit(hit, gains) => Oneshot::Hit(hit.waiting(wait), gains),
                        Oneshot::Sample {
                            key,
                            voice,
                            gains,
                            cuts,
                            ..
                        } => Oneshot::Sample {
                            key,
                            voice,
                            gains,
                            wait,
                            cuts,
                        },
                        Oneshot::PluginNote {
                            key,
                            velocity,
                            seconds,
                            ..
                        } => Oneshot::PluginNote {
                            key,
                            velocity,
                            wait,
                            seconds,
                        },
                        other => other,
                    };
                    match shot {
                        // A key of the armed track's own sound goes through its effects; a plug-in's, to the plug-in.
                        shot @ (Oneshot::Press { .. }
                        | Oneshot::Hit(..)
                        | Oneshot::Sample { .. }
                        | Oneshot::Voice(..)) => self.played.start(shot, self.rate),
                        Oneshot::Lift { key, wait } => {
                            self.played.start(Oneshot::Lift { key, wait }, self.rate);
                            self.route(Oneshot::Lift { key, wait });
                        }
                        shot => self.route(shot),
                    }
                }
                Command::Stop => {
                    if let Some(old) = self.playing.take() {
                        self.let_go(old);
                    }
                }
                Command::Input(input) => {
                    self.in_channels = input.as_ref().map_or(0, |(_, n)| (*n).clamp(1, MAX_INPUTS));
                    self.input = input.map(|(queue, _)| queue);
                }
                Command::Monitor(tracks) => self.monitor = tracks,
                Command::Keys(keys) => self.keys = keys,
                Command::Pads(true, pads) => self.played.set_pads(pads),
                Command::Pads(false, pads) => self.oneshots.set_pads(pads),
                Command::Record(takes) => {
                    self.takes = takes;
                    self.take_started = false;
                }
            }
        }
        let channels = channels.max(1);
        // While the song plays the live plug-in, it is heard there.
        let elsewhere = match (self.playing.as_mut(), self.oneshots.live()) {
            (Some(r), Some(live)) => r.plugin_like(live).is_some(),
            _ => false,
        };
        self.oneshots.live_moved(elsewhere);
        // Played to the end and rung out: let it go.
        if self.playing.as_ref().is_some_and(|r| r.finished()) {
            if let Some(old) = self.playing.take() {
                self.let_go(old);
            }
        }
        let monitoring = !self.monitor.is_empty() && self.input.is_some();
        // Keys played on the armed track, and its effects' tail after them.
        if self.keys.is_none() && self.played.busy() {
            self.played.start(Oneshot::Hush, self.rate);
        }
        let tail = (KEYS_TAIL * self.rate) as usize;
        let keyed = self.played.busy()
            || self
                .keys
                .as_ref()
                .is_some_and(|k| k.chain.is_some() && k.quiet < tail);
        let monitoring = monitoring || keyed;
        if self.playing.is_none() && !self.oneshots.busy() && !monitoring {
            // Nothing to hear: what came in is let go, so it is not heard late when monitoring starts.
            if let Some(input) = self.input.as_mut() {
                let waiting = input.slots();
                if let Ok(chunk) = input.read_chunk(waiting) {
                    chunk.commit_all();
                }
            }
            data.fill(0.0);
            self.shared.playing.store(false, Ordering::Release);
            if self.shared.sounding.load(Ordering::Acquire) {
                // What was sounding has ended: the master falls silent once its last peak has been held.
                if self.shared.tracks.swap(0, Ordering::Relaxed) != 0 {
                    self.held[0] = (0.0, 0.0, 0.0);
                }
                self.publish(0, (0.0, 0.0), data.len() / channels);
                if self.held[0].2 <= 0.0 {
                    self.shared.sounding.store(false, Ordering::Release);
                }
            }
            return;
        }
        let (mut peak_l, mut peak_r) = (0.0f32, 0.0f32);
        let watch = self.watching();
        let metered = usize::try_from(self.shared.meter_lane.load(Ordering::Acquire)).ok();
        if let Some(renderer) = self.playing.as_mut() {
            renderer.watch(watch);
            renderer.meter_chain(metered);
        }
        for frames in data.chunks_mut(MAX_BLOCK * channels) {
            let n = frames.len() / channels;
            let (left, right) = (&mut self.left[..n], &mut self.right[..n]);
            // The beat this block starts on, while the song plays (a take keeps only what is played over).
            let at = self
                .playing
                .as_ref()
                .filter(|r| !r.past_end())
                .map(|r| r.beat());
            let live = self.input.is_some();
            if live {
                read_input(self.input.as_mut(), self.in_channels, &mut self.ins, n);
                for m in &mut self.monitor {
                    let (l, r) = picked(&self.ins, self.in_channels, m.pick);
                    m.left[..n].copy_from_slice(&l[..n]);
                    m.right[..n].copy_from_slice(&r[..n]);
                    m.fed = false;
                }
            }
            let mut keys_fed = false;
            if keyed {
                if let Some(k) = self.keys.as_mut() {
                    k.left[..n].fill(0.0);
                    k.right[..n].fill(0.0);
                    self.played
                        .add_to(&mut k.left[..n], &mut k.right[..n], self.rate);
                    k.quiet = if self.played.busy() {
                        0
                    } else {
                        k.quiet.saturating_add(n)
                    };
                }
            }
            match self.playing.as_mut() {
                Some(renderer) => {
                    // Playing, each armed track hears its input in the song, through all it has there; and keys,
                    // the track they play.
                    let mut feeds: [crate::render::Feed<'_>; MAX_FEEDS] =
                        [(0, &[], &[]); MAX_FEEDS];
                    let mut count = 0;
                    if let Some(k) = self.keys.as_ref().filter(|_| keyed) {
                        if let Some(lane) = renderer.lane_of(&k.track) {
                            keys_fed = true;
                            feeds[count] = (lane, &k.left[..n], &k.right[..n]);
                            count += 1;
                        }
                    }
                    if live {
                        for m in &mut self.monitor {
                            if count < MAX_FEEDS {
                                if let Some(lane) = renderer.lane_of(&m.track) {
                                    m.fed = true;
                                    feeds[count] = (lane, &m.left[..n], &m.right[..n]);
                                    count += 1;
                                }
                            }
                        }
                    }
                    renderer.render_fed(left, right, &feeds[..count]);
                }
                None => {
                    left.fill(0.0);
                    right.fill(0.0);
                }
            }
            if let Some(k) = self.keys.as_mut().filter(|_| keyed && !keys_fed) {
                // Stopped (or its track not heard in the song), keys go through its own effects, then its volume and
                // pan, and Main's level, as the song plays them.
                if let Some(chain) = k.chain.as_mut() {
                    chain.process(&mut k.left[..n], &mut k.right[..n], self.rate);
                }
                let main = self.oneshots.main;
                let (gl, gr) = (k.gains.0 * main, k.gains.1 * main);
                for i in 0..n {
                    left[i] += k.left[i] * gl;
                    right[i] += k.right[i] * gr;
                }
            }
            if live {
                // Stopped (or its track not heard in the song), through its own effects, then its volume and pan, and
                // Main's level, as the song plays it.
                let main = self.oneshots.main;
                for m in self.monitor.iter_mut().filter(|m| !m.fed) {
                    if let Some(chain) = m.chain.as_mut() {
                        chain.process(&mut m.left[..n], &mut m.right[..n], self.rate);
                    }
                    let (gl, gr) = (m.gains.0 * main, m.gains.1 * main);
                    for i in 0..n {
                        left[i] += m.left[i] * gl;
                        right[i] += m.right[i] * gr;
                    }
                }
                if let Some(beat) = at.filter(|_| !self.takes.is_empty()) {
                    if !self.take_started {
                        self.take_started = true;
                        self.shared
                            .take_beat
                            .store(beat.to_bits(), Ordering::Release);
                    }
                    for (pick, take) in self.takes.iter_mut().filter(|(p, _)| !internal(*p)) {
                        let (l, r) = picked(&self.ins, self.in_channels, *pick);
                        for i in 0..n {
                            if take.slots() < 2 {
                                self.shared.take_lost.store(true, Ordering::Relaxed);
                                break;
                            }
                            let _ = take.push(l[i]);
                            let _ = take.push(r[i]);
                        }
                    }
                }
            }
            // Resampling: what Main plays, as it is made, before the window's own sounds go in; or what a track of it
            // sends to Main.
            if let Some(beat) = at.filter(|_| self.takes.iter().any(|(p, _)| internal(*p))) {
                if !self.take_started {
                    self.take_started = true;
                    self.shared
                        .take_beat
                        .store(beat.to_bits(), Ordering::Release);
                }
                let renderer = self.playing.as_deref();
                for (pick, take) in self.takes.iter_mut().filter(|(p, _)| internal(*p)) {
                    let (l, r): (&[f32], &[f32]) = match lane_picked(*pick) {
                        Some(lane) => renderer
                            .and_then(|r| r.lane_stem(lane, n))
                            .unwrap_or((&[], &[])),
                        None => (&left[..], &right[..]),
                    };
                    for i in 0..n {
                        if take.slots() < 2 {
                            self.shared.take_lost.store(true, Ordering::Relaxed);
                            break;
                        }
                        let _ = take.push(l.get(i).copied().unwrap_or(0.0));
                        let _ = take.push(r.get(i).copied().unwrap_or(0.0));
                    }
                }
            }
            self.oneshots.add_to(left, right, self.rate);
            peak_l = left.iter().fold(peak_l, |p, x| p.max(x.abs()));
            peak_r = right.iter().fold(peak_r, |p, x| p.max(x.abs()));
            for (i, frame) in frames.chunks_mut(channels).enumerate() {
                for (c, out) in frame.iter_mut().enumerate() {
                    *out = match c {
                        0 => left[i],
                        1 => right[i],
                        _ => 0.0,
                    };
                }
            }
        }
        // Monitoring an input sounds too, so its meters move while stopped.
        self.shared
            .sounding
            .store(self.oneshots.busy() || monitoring, Ordering::Release);
        let Some(renderer) = self.playing.as_mut() else {
            // Stopped, with a preview or count-in sounding: no tracks, and the master is what is heard (not what was
            // held for the first track while the song played).
            if self.shared.tracks.swap(0, Ordering::Relaxed) != 0 {
                self.held[0] = (0.0, 0.0, 0.0);
            }
            self.publish(0, (peak_l, peak_r), data.len() / channels);
            // A peak still held keeps it sounding, so its meter is read before it falls silent.
            if self.held[0].2 > 0.0 {
                self.shared.sounding.store(true, Ordering::Release);
            }
            self.shared.playing.store(false, Ordering::Release);
            return;
        };
        let mut count = 0u32;
        for (i, peak) in renderer.peaks().enumerate().take(MAX_METERS + 1) {
            hold_peak(
                &mut self.held[i],
                &self.shared.peaks[i],
                peak,
                data.len() as f64 / channels as f64 / self.rate,
            );
            count += 1;
        }
        let shared = &self.shared;
        shared
            .tracks
            .store(count.saturating_sub(1), Ordering::Relaxed);
        if let Some((lane, _)) = watch {
            renderer.part_levels(lane, |i, db| {
                if let Some(slot) = shared.parts.get(i) {
                    slot.store(db.to_bits(), Ordering::Relaxed);
                }
            });
        }
        if let Some(lane) = metered {
            let mut n = 0usize;
            renderer.chain_taps(lane, |key, peak| {
                if let Some((k, p)) = shared.taps.get(n) {
                    k.store(key.unwrap_or(TAP_IN), Ordering::Relaxed);
                    p.store(peak.to_bits(), Ordering::Relaxed);
                    n += 1;
                }
            });
            shared
                .tap_count
                .store(u32::try_from(n).unwrap_or(0), Ordering::Release);
        }
        for (slot, (_, state)) in shared.session.iter().zip(renderer.session()) {
            let as_i32 = |n: usize| i32::try_from(n).unwrap_or(i32::MAX);
            slot.0.store(
                state.playing.map_or(-1, |(s, _)| as_i32(s)),
                Ordering::Relaxed,
            );
            slot.1.store(
                state.playing.map_or(0.0, |(_, b)| b).to_bits(),
                Ordering::Relaxed,
            );
            slot.2.store(
                state.queued.map_or(NO_LAUNCH, |q| q.map_or(-1, as_i32)),
                Ordering::Relaxed,
            );
        }
        shared
            .beat
            .store(renderer.beat().to_bits(), Ordering::Release);
        // At the song's end it says it has stopped, while what is ringing rings out.
        shared
            .playing
            .store(!renderer.past_end(), Ordering::Release);
    }

    /// The effect to listen to: its lane and key. When it has changed, the levels of the last one are cleared.
    /// Puts the peak of a block of `frames` in meter `i`, held (see [`hold_peak`]).
    fn publish(&mut self, i: usize, peak: (f32, f32), frames: usize) {
        hold_peak(
            &mut self.held[i],
            &self.shared.peaks[i],
            peak,
            frames as f64 / self.rate,
        );
    }

    fn watching(&mut self) -> Option<(usize, u64)> {
        let shared = &self.shared;
        let turn = shared.watch_turn.load(Ordering::Acquire);
        if turn != self.watch_turn {
            self.watch_turn = turn;
            for slot in &shared.parts {
                slot.store(f64::NAN.to_bits(), Ordering::Relaxed);
            }
        }
        let lane = usize::try_from(shared.watch_lane.load(Ordering::Acquire)).ok()?;
        Some((lane, shared.watch_key.load(Ordering::Acquire)))
    }

    /// Starts `shot` apart from the song; a key on a plug-in instrument the song is playing goes to the song's.
    fn route(&mut self, shot: Oneshot) {
        let routed = match (&shot, self.playing.as_mut(), self.oneshots.live()) {
            (
                Oneshot::PluginNote {
                    key,
                    velocity,
                    wait,
                    seconds,
                },
                Some(r),
                Some(live),
            ) => r
                .plugin_like(live)
                .map(|p| {
                    p.press(
                        *key,
                        *velocity,
                        *wait,
                        seconds.map(|s| (s * self.rate).max(1.0) as u64),
                    )
                })
                .is_some(),
            (Oneshot::Lift { key, wait }, Some(r), Some(live)) => {
                if let Some(p) = r.plugin_like(live) {
                    p.lift(*key, *wait);
                }
                false
            }
            _ => false,
        };
        if !routed {
            self.oneshots.start(shot, self.rate);
        }
    }

    fn let_go(&mut self, old: Box<Renderer>) {
        // If the queue back is full (nobody has emptied it for a long while) it is dropped here instead.
        let _ = self.trash.push(old);
    }
}

/// The next `n` frames of each of the input's `channels` into `ins` (silence for any it has not given yet). When more
/// has piled up than a block and a bit, the oldest is let go, so what is heard stays as late as a block and no later.
fn read_input(
    input: Option<&mut rtrb::Consumer<f32>>,
    channels: usize,
    ins: &mut [Vec<f32>],
    n: usize,
) {
    for channel in ins.iter_mut() {
        channel[..n].fill(0.0);
    }
    let Some(input) = input else { return };
    let channels = channels.max(1);
    let extra = (input.slots() / channels).saturating_sub(n + MAX_BLOCK);
    if extra > 0 {
        if let Ok(chunk) = input.read_chunk(extra * channels) {
            chunk.commit_all();
        }
    }
    let have = (input.slots() / channels).min(n);
    if let Ok(chunk) = input.read_chunk(have * channels) {
        let (a, b) = chunk.as_slices();
        for (k, s) in a.iter().chain(b.iter()).enumerate() {
            if let Some(channel) = ins.get_mut(k % channels) {
                channel[k / channels] = *s;
            }
        }
        chunk.commit_all();
    }
}

/// The left and right a track hears of the input: its one channel on both sides, or the first two.
fn picked(ins: &[Vec<f32>], channels: usize, pick: Pick) -> (&[f32], &[f32]) {
    let last = channels.clamp(1, ins.len()) - 1;
    match pick {
        Some(c) => {
            let c = (c as usize).min(last);
            (&ins[c], &ins[c])
        }
        None => (&ins[0], &ins[1.min(last)]),
    }
}

/// A note of a track, made on the caller's side: a drum through its kit and pad, a sampler's note (or a pad's own
/// sound) from `samplers`, anything else through its sound.
// Made and taken apart at once on the caller's side, never stored.
#[allow(clippy::large_enum_variant)]
enum Note {
    Hit(crate::drum::Hit, crate::render::Gains),
    /// Its instrument's note, or one for each chain of its stack that plays it (none when none does).
    Voices(Vec<(crate::voice::Voice, crate::render::Gains)>),
    Sample(
        crate::sampler::SampleVoice,
        crate::render::Gains,
        crate::render::Cuts,
    ),
    /// A plug-in instrument's note, at the track's volume and pan.
    Plugin(crate::render::Gains, f64),
}

fn note_of(
    track: &crate::song::Track,
    samplers: &crate::sampler::Samplers,
    pitch: u8,
    velocity: f64,
    seconds: f64,
    bare: bool,
) -> Note {
    // Heard at the track's volume and pan, as its notes are when it plays; `bare`, without them (a key played on the
    // armed track goes through its effects first, then its volume and pan: [`ArmedKeys`]).
    let gains = if bare {
        (1.0, 1.0)
    } else {
        crate::render::track_gains(track)
    };
    // A plug-in instrument plays its own note, never the track's own voices in its place.
    if crate::song::Song::plugin_of(track).is_some() {
        return Note::Plugin(gains, velocity);
    }
    let drums = track.instrument == crate::song::Instrument::Drums && samplers.track.is_none();
    let pad = track.pads.get(&pitch.to_string()).filter(|_| drums);
    if let Some(voice) = samplers.note(
        pitch,
        velocity,
        seconds,
        track.kit.unwrap_or_default().tune,
        pad,
    ) {
        let cuts = match (samplers.monophonic(pitch), drums) {
            (false, _) => crate::render::Cuts::None,
            (true, true) => crate::render::Cuts::SameKey,
            (true, false) => crate::render::Cuts::All,
        };
        return Note::Sample(voice, gains, cuts);
    }
    if drums {
        let pad = pad.cloned().unwrap_or_default();
        Note::Hit(
            crate::drum::Hit::new(
                pitch,
                velocity,
                track.kit.unwrap_or_default(),
                &pad,
                u32::from(pitch).wrapping_mul(2_654_435_761),
            ),
            gains,
        )
    } else if !track.chains().is_empty() {
        // Each chain's own volume and pan, then the track's: a panned chain is a stereo sound, so the track's pan is a
        // balance on it, as the lane mixes it.
        let (pan, volume) = if bare {
            ((1.0, 1.0), 1.0)
        } else {
            (crate::voice::pan_gains(track.pan), track.volume)
        };
        Note::Voices(
            track
                .chains()
                .iter()
                .filter(|c| c.plays(pitch, velocity))
                .map(|c| {
                    let (l, r) = crate::render::chain_gains(c);
                    (
                        crate::render::chain_voice(c, pitch, seconds, velocity),
                        (
                            (f64::from(l) * pan.0 * volume) as f32,
                            (f64::from(r) * pan.1 * volume) as f32,
                        ),
                    )
                })
                .collect(),
        )
    } else {
        Note::Voices(vec![(
            crate::voice::Voice::for_note(
                track.instrument,
                track.sound.as_ref(),
                crate::voice::Models {
                    string: track.string.as_ref(),
                    mallet: track.mallet.as_ref(),
                    electric: track.electric.as_ref(),
                    wavetable: track.wavetable.as_ref(),
                    user_table: track.user_frames.as_ref(),
                    fm: track.fm.as_ref(),
                    patch: track.patch.as_ref(),
                },
                pitch,
                seconds,
                velocity,
            ),
            gains,
        )])
    }
}

// The host shares one engine between its threads, keyboard and all.
const _: fn() = || {
    fn shared<T: Send + Sync>() {}
    shared::<Engine>();
};

/// The song's Main and metronome levels, for what sounds apart from the song.
fn levels(song: &Song) -> Command {
    Command::Levels {
        main: song.main.volume.max(0.0) as f32,
        metronome: song.metronome.volume.clamp(0.0, 1.0) as f32,
    }
}

/// Puts a block's `peak` in a meter's `slot`, held at its highest for [`METER_HOLD`] (so a short hit is read whenever
/// the position is), then following the sound again.
fn hold_peak(
    held: &mut (f32, f32, f64),
    slot: &(AtomicU32, AtomicU32),
    (l, r): (f32, f32),
    seconds: f64,
) {
    if (l >= held.0 || r >= held.1) && (l > 0.0 || r > 0.0) {
        *held = (l.max(held.0), r.max(held.1), METER_HOLD);
    } else {
        held.2 -= seconds;
        if held.2 <= 0.0 {
            *held = (l, r, 0.0);
        }
    }
    slot.0.store(held.0.to_bits(), Ordering::Relaxed);
    slot.1.store(held.1.to_bits(), Ordering::Relaxed);
}

/// How long a meter holds a peak: longer than the time between two reports of the position, so a hit shorter than
/// that is still read at its peak.
const METER_HOLD: f64 = 0.1;

/// The way into the engine that a keyboard plays through, from whichever thread its notes arrive on.
#[derive(Clone)]
pub(crate) struct Keys {
    commands: Arc<Mutex<rtrb::Producer<Command>>>,
    /// The track a keyboard plays.
    armed: Arc<Mutex<Option<(crate::song::Track, crate::sampler::Samplers)>>>,
    /// Told when a key is pressed (off the audio thread), so whoever reports the position starts while stopped.
    pressed: Arc<Mutex<Option<Pressed>>>,
    /// Told of each control change (a knob, fader or button on the controller), for the window's MIDI map.
    controlled: Arc<Mutex<Option<Controlled>>>,
    /// Told of each note a MIDI keyboard plays, so the window hears it too (for Capture).
    noted: Arc<Mutex<Option<Noted>>>,
    /// The pitches each key held is sounding through the armed track's MIDI effects (30), so lifting it lifts them,
    /// and how many keys have been pressed, for Random's turns.
    held: Arc<Mutex<Held>>,
    /// The armed track's Arpeggiator played from the keys (30.1): its run, the pitches each key feeds it (after the
    /// effects before it), whether its clock is going, and the clock's start.
    arp: Arc<Mutex<crate::midifx::LiveArp>>,
    arp_keys: Arc<Mutex<std::collections::HashMap<u8, Vec<u8>>>>,
    arp_running: Arc<std::sync::atomic::AtomicBool>,
    epoch: std::time::Instant,
    /// The song's tempo (bits of an f64), for the Arpeggiator's steps.
    tempo: Arc<AtomicU64>,
    /// The plug-in instrument keys and previews play: its key, its running plug-in (by address) and its track's
    /// volume and pan, as last sent.
    live: Arc<Mutex<Option<(String, usize, crate::render::Gains)>>>,
    /// The wheel, slide and pressure on each channel, and the channel each held key came on.
    expressing: Arc<Mutex<Expressing>>,
    /// Told of each held key's expression as it moves, so the window can record it.
    expressed: Arc<Mutex<Option<Expressed>>>,
}

/// What moved on a keyboard: the wheel (-1 to 1), slide (controller 74) or pressure on a channel (0 to 15), or one
/// key's own pressure.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Moved {
    Bend(u8, f64),
    Slide(u8, f64),
    Pressure(u8, f64),
    KeyPressure(u8, f64),
}

/// The wheel, slide and pressure on each channel a keyboard plays on, and the channel each held key came on with its
/// own pressure (polyphonic aftertouch), if it sent one.
///
/// An MPE keyboard plays each note on a channel of its own (2 to 16, the lower zone), so what moves there moves that
/// note only, with the wheel reaching 48 semitones as MPE sets by default; channel 1 is the zone's own, its wheel
/// bending every note 2 semitones. A keyboard is taken for an MPE one once notes have come on two of those channels.
/// Any other keyboard's wheel bends every note on its channel 2 semitones, as a synth's pitch wheel does.
#[derive(Debug, Default)]
pub(crate) struct Expressing {
    bend: [f64; 16],
    slide: [Option<f64>; 16],
    pressure: [Option<f64>; 16],
    keys: std::collections::HashMap<u8, (u8, Option<f64>)>,
    /// The channels other than the first that notes have come on, one bit each.
    members: u16,
}

impl Expressing {
    fn mpe(&self) -> bool {
        (self.members & !1).count_ones() >= 2
    }

    /// `pitch`'s expression now, while it is held.
    pub(crate) fn of(&self, pitch: u8) -> Option<crate::voice::LiveExpression> {
        let &(channel, own) = self.keys.get(&pitch)?;
        let c = usize::from(channel & 0x0F);
        let member = channel != 0 && self.mpe();
        let bend = self.bend[c] * if member { 48.0 } else { 2.0 }
            + if member { self.bend[0] * 2.0 } else { 0.0 };
        Some(crate::voice::LiveExpression {
            bend,
            slide: self.slide[c].unwrap_or(0.5),
            pressure: own.or(self.pressure[c]),
        })
    }

    pub(crate) fn press(&mut self, channel: u8, pitch: u8) {
        self.keys.insert(pitch, (channel & 0x0F, None));
        self.members |= 1 << (channel & 0x0F);
    }

    pub(crate) fn lift(&mut self, pitch: u8) {
        self.keys.remove(&pitch);
    }

    /// Takes in what moved; the held keys it moves.
    pub(crate) fn apply(&mut self, moved: Moved) -> Vec<u8> {
        let channel = match moved {
            Moved::Bend(c, v) => {
                self.bend[usize::from(c & 0x0F)] = v.clamp(-1.0, 1.0);
                c & 0x0F
            }
            Moved::Slide(c, v) => {
                self.slide[usize::from(c & 0x0F)] = Some(v.clamp(0.0, 1.0));
                c & 0x0F
            }
            Moved::Pressure(c, v) => {
                self.pressure[usize::from(c & 0x0F)] = Some(v.clamp(0.0, 1.0));
                c & 0x0F
            }
            Moved::KeyPressure(pitch, v) => {
                let Some(key) = self.keys.get_mut(&pitch) else {
                    return Vec::new();
                };
                key.1 = Some(v.clamp(0.0, 1.0));
                return vec![pitch];
            }
        };
        // The zone's own wheel bends every note of an MPE keyboard.
        let every = channel == 0 && matches!(moved, Moved::Bend(..)) && self.mpe();
        let mut moved: Vec<u8> = self
            .keys
            .iter()
            .filter(|(_, (c, _))| every || *c == channel)
            .map(|(p, _)| *p)
            .collect();
        moved.sort_unstable();
        moved
    }
}

/// Called with a held key's expression as it moves: its pitch, bend in semitones, slide (0 to 1, 0.5 at rest) and
/// pressure (0 to 1, none until the keyboard sends one).
pub type Expressed = Arc<dyn Fn(u8, f64, f64, Option<f64>) + Send + Sync>;

/// Each key held and the pitches it sounds, and how many keys have been pressed.
type Held = (std::collections::HashMap<u8, Vec<u8>>, usize);

/// Called when a keyboard's key is pressed.
pub type Pressed = Arc<dyn Fn() + Send + Sync>;
/// Called with a control change: its channel (0 to 15), controller number and value (each 0 to 127).
pub type Controlled = Arc<dyn Fn(u8, u8, u8) + Send + Sync>;
/// Called with a note a keyboard played: its pitch and velocity (0 to 1; 0 when it is lifted).
pub type Noted = Arc<dyn Fn(u8, f64) + Send + Sync>;

impl Keys {
    /// A note from the keyboard, passed on to whoever listens (the window's Capture); `velocity` 0 lifts it.
    pub(crate) fn noted(&self, pitch: u8, velocity: f64) {
        let told = lock(&self.noted).clone();
        if let Some(told) = told {
            told(pitch, velocity);
        }
    }

    /// A control change from the keyboard, passed on to whoever maps it; nothing is played.
    pub(crate) fn control(&self, channel: u8, number: u8, value: u8) {
        let told = lock(&self.controlled).clone();
        if let Some(told) = told {
            told(channel, number, value);
        }
    }

    fn send(&self, command: Command) -> Result<(), String> {
        lock(&self.commands)
            .push(command)
            .map_err(|_| "The sound engine is not answering.".to_owned())
    }

    /// What sounds `note` of `key` (held until lifted, or for `seconds`). A plug-in instrument's note plays the live
    /// plug-in ([`Keys::play_on`]).
    fn shots(&self, key: u8, note: Note, seconds: Option<f64>) -> Result<Vec<Oneshot>, String> {
        Ok(match note {
            Note::Hit(hit, gains) => vec![Oneshot::Hit(hit, gains)],
            Note::Voices(voices) if seconds.is_some() => voices
                .into_iter()
                .map(|(voice, gains)| Oneshot::Voice(voice, gains))
                .collect(),
            Note::Voices(voices) => voices
                .into_iter()
                .enumerate()
                .map(|(k, (voice, gains))| Oneshot::Press {
                    key,
                    voice,
                    gains,
                    wait: 0,
                    layer: k > 0,
                })
                .collect(),
            // A preview's own length: no key lifts it.
            Note::Sample(voice, gains, cuts) => vec![Oneshot::Sample {
                key: if seconds.is_some() { u8::MAX } else { key },
                voice,
                gains,
                wait: 0,
                cuts,
            }],
            Note::Plugin(_, velocity) => vec![Oneshot::PluginNote {
                key,
                velocity,
                wait: 0,
                seconds,
            }],
        })
    }

    /// Makes keys and previews play `track`'s plug-in instrument (or none), if they don't already.
    pub(crate) fn play_on(&self, track: Option<&crate::song::Track>) -> Result<(), String> {
        let found = track.and_then(|t| {
            let key = crate::plugin::instrument_key(&t.id);
            let value = crate::song::Song::plugin_of(t)?;
            let slot = crate::plugin::slot(&key)?;
            Some((
                key,
                Arc::as_ptr(&slot) as usize,
                value.clone(),
                crate::render::track_gains(t),
            ))
        });
        let mut live = lock(&self.live);
        match (&found, live.as_mut()) {
            (Some((key, ptr, _, gains)), Some((k, p, g))) if key == k && ptr == p => {
                if g == gains {
                    return Ok(());
                }
                *g = *gains;
                let gains = *gains;
                drop(live);
                return self.send(Command::LiveGains(gains));
            }
            (None, None) => return Ok(()),
            _ => {}
        }
        let instrument = found.as_ref().and_then(|(key, _, value, _)| {
            crate::plugin::Instrument::new(key, Some(value)).map(Box::new)
        });
        let gains = found.as_ref().map_or((1.0, 1.0), |f| f.3);
        *live = found.map(|(key, ptr, _, gains)| (key, ptr, gains));
        drop(live);
        self.send(Command::Live(instrument, gains))
    }

    /// `pitch` pressed `at` on the armed track (nothing when none is armed).
    pub(crate) fn press(
        &self,
        pitch: u8,
        velocity: f64,
        at: std::time::Instant,
    ) -> Result<(), String> {
        let notes = {
            let armed = lock(&self.armed);
            let Some((track, samplers)) = armed.as_ref() else {
                return Ok(());
            };
            if crate::song::Song::plugin_of(track).is_some() {
                self.play_on(Some(track))?;
            }
            // Through the track's MIDI effects first, as its notes go (a chord sounds every key of it).
            let fx = crate::midifx::read(&track.midi_fx);
            // With an Arpeggiator, the keys (through the effects before it) go to it, and it plays them in steps.
            if let Some((k, a)) = crate::midifx::arp_at(&fx) {
                let before = &fx[..k];
                let fed = {
                    let mut held = lock(&self.held);
                    let fed = if before.is_empty() {
                        vec![(pitch, velocity.clamp(0.0, 1.0))]
                    } else {
                        crate::midifx::live(before, pitch, velocity.clamp(0.0, 1.0), held.1)
                    };
                    held.1 += 1;
                    fed
                };
                let now = at.saturating_duration_since(self.epoch).as_secs_f64();
                let spb = self.seconds_per_beat();
                {
                    let mut live = lock(&self.arp);
                    for &(p, v) in &fed {
                        live.press(a, p, v, now, spb);
                    }
                }
                lock(&self.arp_keys).insert(pitch, fed.iter().map(|(p, _)| *p).collect());
                drop(armed);
                self.run_arp();
                let told = lock(&self.pressed).clone();
                if let Some(told) = told {
                    told();
                }
                return Ok(());
            }
            let keys = if fx.is_empty() {
                vec![(pitch, velocity.clamp(0.0, 1.0))]
            } else {
                let mut held = lock(&self.held);
                let out = crate::midifx::live(&fx, pitch, velocity.clamp(0.0, 1.0), held.1);
                held.1 += 1;
                held.0.insert(pitch, out.iter().map(|(p, _)| *p).collect());
                out
            };
            // Each voice made ready here for what the keyboard moves while it is held, so the audio thread makes nothing.
            keys.into_iter()
                .map(|(p, v)| {
                    let note =
                        match note_of(track, samplers, p, v, crate::voice::HELD_SECONDS, true) {
                            Note::Voices(voices) => Note::Voices(
                                voices
                                    .into_iter()
                                    .map(|(voice, gains)| (voice.listening(), gains))
                                    .collect(),
                            ),
                            Note::Sample(voice, gains, cuts) => {
                                Note::Sample(voice.listening(), gains, cuts)
                            }
                            other => other,
                        };
                    (p, note)
                })
                .collect::<Vec<_>>()
        };
        for (key, note) in notes {
            for shot in self.shots(key, note, None)? {
                self.send(Command::Played(shot, at))?;
            }
        }
        let told = lock(&self.pressed).clone();
        if let Some(told) = told {
            told();
        }
        Ok(())
    }

    /// `pitch` pressed on `channel` of a MIDI keyboard: its note follows what moves on that channel (see [`Expressing`]),
    /// from where it already is.
    pub(crate) fn press_on(
        &self,
        channel: u8,
        pitch: u8,
        velocity: f64,
        at: std::time::Instant,
    ) -> Result<(), String> {
        let now = {
            let mut e = lock(&self.expressing);
            e.press(channel, pitch);
            e.of(pitch)
        };
        self.press(pitch, velocity, at)?;
        match now {
            Some(e) if e != crate::voice::LiveExpression::default() => self.express_key(pitch, e),
            _ => Ok(()),
        }
    }

    /// Something moved on the keyboard: the held keys it reaches bend, slide or swell.
    pub(crate) fn express(&self, moved: Moved) -> Result<(), String> {
        let reached: Vec<(u8, crate::voice::LiveExpression)> = {
            let mut e = lock(&self.expressing);
            let keys = e.apply(moved);
            keys.into_iter()
                .filter_map(|p| Some((p, e.of(p)?)))
                .collect()
        };
        for (pitch, e) in reached {
            self.express_key(pitch, e)?;
        }
        Ok(())
    }

    /// `pitch`'s note (or the notes the track's MIDI effects made of it) moved to `e`, and whoever records it told.
    fn express_key(&self, pitch: u8, e: crate::voice::LiveExpression) -> Result<(), String> {
        let keys = lock(&self.held)
            .0
            .get(&pitch)
            .cloned()
            .unwrap_or_else(|| vec![pitch]);
        for key in keys {
            self.send(Command::Express(key, e))?;
        }
        let told = lock(&self.expressed).clone();
        if let Some(told) = told {
            told(pitch, e.bend, e.slide, e.pressure);
        }
        Ok(())
    }

    /// `pitch` lifted `at`.
    pub(crate) fn lift(&self, pitch: u8, at: std::time::Instant) -> Result<(), String> {
        lock(&self.expressing).lift(pitch);
        if let Some(fed) = lock(&self.arp_keys).remove(&pitch) {
            let fx = lock(&self.armed)
                .as_ref()
                .map(|(t, _)| crate::midifx::read(&t.midi_fx))
                .unwrap_or_default();
            if let Some((_, a)) = crate::midifx::arp_at(&fx) {
                let now = at.saturating_duration_since(self.epoch).as_secs_f64();
                let spb = self.seconds_per_beat();
                let mut live = lock(&self.arp);
                for p in fed {
                    live.lift(a, p, now, spb);
                }
            }
            return Ok(());
        }
        let keys = lock(&self.held)
            .0
            .remove(&pitch)
            .unwrap_or_else(|| vec![pitch]);
        for key in keys {
            self.send(Command::Played(Oneshot::Lift { key, wait: 0 }, at))?;
        }
        Ok(())
    }

    fn seconds_per_beat(&self) -> f64 {
        let tempo = f64::from_bits(self.tempo.load(Ordering::Relaxed));
        60.0 / if tempo.is_finite() && tempo > 0.0 {
            tempo.clamp(20.0, 999.0)
        } else {
            120.0
        }
    }

    /// Starts the Arpeggiator's clock, unless it is going: every couple of milliseconds it sounds the steps due, through
    /// the effects after it, on the armed track, until its run is over and nothing it played still sounds.
    fn run_arp(&self) {
        if self.arp_running.swap(true, Ordering::AcqRel) {
            return;
        }
        let keys = self.clone();
        let started = std::thread::Builder::new()
            .name("mobius-arp".into())
            .spawn(move || {
                loop {
                    std::thread::sleep(std::time::Duration::from_millis(2));
                    let now = keys.epoch.elapsed().as_secs_f64();
                    let (events, idle) = {
                        let armed = lock(&keys.armed);
                        let fx = armed
                            .as_ref()
                            .map(|(t, _)| crate::midifx::read(&t.midi_fx))
                            .unwrap_or_default();
                        let mut live = lock(&keys.arp);
                        match crate::midifx::arp_at(&fx) {
                            Some((_, a)) => {
                                let events = live.due(a, now, keys.seconds_per_beat());
                                (events, live.idle())
                            }
                            // Disarmed, or its Arpeggiator gone: what it played stops.
                            None => (
                                live.stop()
                                    .into_iter()
                                    .map(|p| (now, crate::midifx::ArpEvent::Off(p)))
                                    .collect(),
                                true,
                            ),
                        }
                    };
                    for (t, e) in events {
                        let at = keys.epoch + std::time::Duration::from_secs_f64(t.max(0.0));
                        let _ = keys.arp_sound(e, at);
                    }
                    if idle {
                        keys.arp_running.store(false, Ordering::Release);
                        // A key pressed just as it stopped starts it again.
                        if lock(&keys.arp).idle() || keys.arp_running.swap(true, Ordering::AcqRel) {
                            return;
                        }
                    }
                }
            });
        if started.is_err() {
            self.arp_running.store(false, Ordering::Release);
        }
    }

    /// One of the Arpeggiator's steps sounded (through the effects after it) or lifted, `at`.
    fn arp_sound(
        &self,
        event: crate::midifx::ArpEvent,
        at: std::time::Instant,
    ) -> Result<(), String> {
        match event {
            crate::midifx::ArpEvent::Off(p) => {
                let keys = lock(&self.held)
                    .0
                    .remove(&(p | 0x80))
                    .unwrap_or_else(|| vec![p]);
                for key in keys {
                    self.send(Command::Played(Oneshot::Lift { key, wait: 0 }, at))?;
                }
                Ok(())
            }
            crate::midifx::ArpEvent::On(p, v) => {
                let notes = {
                    let armed = lock(&self.armed);
                    let Some((track, samplers)) = armed.as_ref() else {
                        return Ok(());
                    };
                    if crate::song::Song::plugin_of(track).is_some() {
                        self.play_on(Some(track))?;
                    }
                    let fx = crate::midifx::read(&track.midi_fx);
                    let after = crate::midifx::arp_at(&fx).map_or(&fx[..0], |(k, _)| &fx[k + 1..]);
                    let out = if after.is_empty() {
                        vec![(p, v)]
                    } else {
                        let mut held = lock(&self.held);
                        let out = crate::midifx::live(after, p, v, held.1);
                        held.1 += 1;
                        // What it sounds, kept apart from the keys (high bit set) so its Off lifts them.
                        held.0
                            .insert(p | 0x80, out.iter().map(|(q, _)| *q).collect());
                        out
                    };
                    out.into_iter()
                        .map(|(q, v)| {
                            (
                                q,
                                note_of(track, samplers, q, v, crate::voice::HELD_SECONDS, true),
                            )
                        })
                        .collect::<Vec<_>>()
                };
                for (key, note) in notes {
                    for shot in self.shots(key, note, None)? {
                        self.send(Command::Played(shot, at))?;
                    }
                }
                Ok(())
            }
        }
    }
}

/// Where in a block of `frames` made at `now` something that happened `at` goes: one block after it happened, as a
/// count of samples into the block (the block's start if that has already gone by).
fn place(at: std::time::Instant, now: std::time::Instant, frames: usize, rate: f64) -> usize {
    let block = frames as f64 / rate;
    let ago = now.saturating_duration_since(at).as_secs_f64();
    (((block - ago) * rate).round().max(0.0) as usize).min(frames.saturating_sub(1))
}

/// The caller's side of a live engine. Made by [`Engine::open`]; the stream plays until this is dropped.
pub struct Engine {
    keys: Keys,
    /// The keyboard listened to, if any.
    midi: Mutex<Option<crate::midi::Input>>,
    trash: Mutex<rtrb::Consumer<Box<Renderer>>>,
    shared: Arc<Shared>,
    /// The tracks whose levels `position` reports, in the order the audio thread has them.
    tracks: Mutex<Vec<String>>,
    /// In the Session view, every track's id, in the order launches name them.
    session: Mutex<Vec<String>>,
    /// How it was last asked to play: its loop and click carry on through a change to the song.
    how: Mutex<Playing>,
    /// The effect the Workbench has open: its track's id, its own id, and its parts' ids.
    watching: Mutex<Option<(String, String, Vec<String>)>>,
    /// The track whose devices are shown, for the levels between them ([`Engine::meter_chain`]): its id, and its
    /// effects' ids by their keys.
    metering: Mutex<Option<Metering>>,
    /// The track whose notes sound while stopped (the armed one, or the last previewed): the master's level is its own.
    heard: Mutex<Option<String>>,
    /// What made the pads previews play through last ([`crate::render::key_pads_key`]), so they are made again only
    /// when they change and a pad's effects ring on from one preview to the next.
    preview_pads: Mutex<String>,
    sample_rate: u32,
    device: String,
    /// Dropped to end the stream.
    _stream: Option<std::sync::mpsc::Sender<()>>,
    /// The sound input open: its name and channels, and dropped to close it.
    input: Mutex<Option<OpenInput>>,
    /// The takes being recorded, one for each armed audio track.
    takes: Mutex<Vec<crate::record::Recorder>>,
    /// Which of the takes record what Main plays: written as it is made, with no input latency to take off.
    resampled: Mutex<Vec<bool>>,
}

/// The computer's sound inputs: each one's name and how many channels it has (none on Linux for now).
#[must_use]
pub fn inputs() -> Vec<(String, u16)> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        device::inputs()
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        Vec::new()
    }
}

/// The sound input open: its name, the one asked for (none for the default), how many channels it gives, and the end
/// that closes it.
type OpenInput = (String, Option<String>, usize, std::sync::mpsc::Sender<()>);

/// A recorded take: its file, the beat it starts on, and how far into the file that beat is (the time from the
/// sound being made to it coming back in, which Live also takes off a recording: 19.1.1).
#[derive(Debug, Clone, PartialEq)]
pub struct Take {
    pub written: crate::record::Written,
    pub beat: f64,
    pub offset: f64,
    /// Frames were lost because the disk fell behind.
    pub lost: bool,
}

/// Where playback is.
#[derive(Debug, Clone, PartialEq)]
pub struct Position {
    pub playing: bool,
    /// A note preview or count-in is sounding. Stopped, `meters` then holds only `"master"`.
    pub sounding: bool,
    pub beat: f64,
    /// Each track's level, left and right in dB, then `"master"`'s.
    pub meters: Vec<(String, [f64; 2])>,
    /// In the Session view, each track's id and what it is doing.
    pub session: Vec<(String, SessionState)>,
    /// While an effect is listened to ([`Engine::watch`]) and playing: each of its parts' level in dB, named
    /// `track/fx/part` as the Workbench asks for them.
    pub levels: Vec<(String, f64)>,
}

fn db(level: f32) -> f64 {
    (20.0 * f64::from(level).max(1e-6).log10()).max(-120.0)
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Engine {
    /// The two sides of an engine at `sample_rate`, without a device: the audio side is driven by whoever has it
    /// (the device's callback, or a test).
    pub(crate) fn pair(sample_rate: u32, device: String) -> (Engine, AudioSide) {
        let (commands, consumer) = rtrb::RingBuffer::new(64);
        let (trash_in, trash) = rtrb::RingBuffer::new(64);
        let shared = Arc::new(Shared::new());
        let audio = AudioSide {
            commands: consumer,
            trash: trash_in,
            shared: Arc::clone(&shared),
            playing: None,
            oneshots: Oneshots::default(),
            rate: f64::from(sample_rate),
            watch_turn: 0,
            left: vec![0.0; MAX_BLOCK],
            right: vec![0.0; MAX_BLOCK],
            input: None,
            in_channels: 0,
            ins: vec![vec![0.0; MAX_BLOCK]; MAX_INPUTS],
            monitor: Vec::new(),
            played: Oneshots::default(),
            keys: None,
            takes: Vec::new(),
            take_started: false,
            held: vec![(0.0, 0.0, 0.0); MAX_METERS + 1],
        };
        let keys = Keys {
            commands: Arc::new(Mutex::new(commands)),
            armed: Arc::new(Mutex::new(None)),
            pressed: Arc::new(Mutex::new(None)),
            controlled: Arc::new(Mutex::new(None)),
            noted: Arc::new(Mutex::new(None)),
            held: Arc::new(Mutex::new((std::collections::HashMap::new(), 0))),
            arp: Arc::new(Mutex::new(crate::midifx::LiveArp::default())),
            arp_keys: Arc::new(Mutex::new(std::collections::HashMap::new())),
            arp_running: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            epoch: std::time::Instant::now(),
            tempo: Arc::new(AtomicU64::new(120f64.to_bits())),
            live: Arc::new(Mutex::new(None)),
            expressing: Arc::new(Mutex::new(Expressing::default())),
            expressed: Arc::new(Mutex::new(None)),
        };
        let engine = Engine {
            keys,
            midi: Mutex::new(None),
            trash: Mutex::new(trash),
            shared,
            tracks: Mutex::new(Vec::new()),
            session: Mutex::new(Vec::new()),
            how: Mutex::new(Playing::default()),
            watching: Mutex::new(None),
            metering: Mutex::new(None),
            heard: Mutex::new(None),
            preview_pads: Mutex::new(String::new()),
            sample_rate,
            device,
            _stream: None,
            input: Mutex::new(None),
            takes: Mutex::new(Vec::new()),
            resampled: Mutex::new(Vec::new()),
        };
        (engine, audio)
    }

    /// Opens the computer's default sound output and starts its stream (silent until something plays).
    ///
    /// # Errors
    /// When there is no output, or it cannot be opened.
    pub fn open() -> Result<Engine, String> {
        #[cfg(any(windows, target_os = "macos"))]
        {
            device::open()
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        {
            Err("The sound engine plays on Windows and macOS only for now.".to_owned())
        }
    }

    /// The same engine with no sound output: run on a clock of its own, heard by nobody, so playing, the position,
    /// meters and the keyboard work on a computer with no output (or one the engine doesn't open yet), and in tests.
    #[must_use]
    pub fn silent() -> Engine {
        const RATE: u32 = 48_000;
        const BLOCK: usize = 480;
        let (mut engine, mut audio) = Engine::pair(RATE, String::new());
        let (end_tx, end_rx) = std::sync::mpsc::channel::<()>();
        engine.shared.latency_us.store(10_000, Ordering::Relaxed);
        let spawned = std::thread::Builder::new()
            .name("mobius-audio-silent".into())
            .spawn(move || {
                let mut buffer = vec![0f32; BLOCK * 2];
                let block =
                    std::time::Duration::from_micros(BLOCK as u64 * 1_000_000 / u64::from(RATE));
                let mut next = std::time::Instant::now();
                loop {
                    // Blocks as fast as they would be heard; a late wake catches up rather than slowing the song.
                    while next <= std::time::Instant::now() {
                        audio.fill(&mut buffer, 2);
                        next += block;
                    }
                    match end_rx
                        .recv_timeout(next.saturating_duration_since(std::time::Instant::now()))
                    {
                        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
                        _ => break,
                    }
                }
            });
        if spawned.is_ok() {
            engine._stream = Some(end_tx);
        }
        engine
    }

    /// Whether it plays to no output (see [`Engine::silent`]).
    #[must_use]
    pub fn is_silent(&self) -> bool {
        self.device.is_empty()
    }

    /// The output's name.
    #[must_use]
    pub fn device(&self) -> &str {
        &self.device
    }

    #[must_use]
    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    /// From the audio being made to it being heard, in milliseconds (0 until the stream has run).
    #[must_use]
    pub fn latency_ms(&self) -> f64 {
        self.shared.latency_us.load(Ordering::Relaxed) as f64 / 1000.0
    }

    /// Plays `song` as `how` says: from a beat, round a loop or to the end, with the metronome or not. Playing
    /// already, it changes to this at once, and notes still ringing carry on.
    ///
    /// # Errors
    /// When the audio thread has not taken the last commands (it has stopped running).
    pub fn play(&self, song: &Song, how: Playing) -> Result<(), String> {
        self.keys
            .tempo
            .store(song.tempo.to_bits(), Ordering::Relaxed);
        self.empty_trash();
        *lock(&self.how) = how;
        let renderer = Box::new(Renderer::playing(song, self.sample_rate, how));
        *lock(&self.tracks) = renderer.track_ids().map(str::to_owned).collect();
        *lock(&self.session) = renderer.session().map(|(id, _)| id.to_owned()).collect();
        self.aim(Some(song));
        self.send(levels(song))?;
        self.send(Command::Play(renderer))
    }

    /// Plays the Session view from the first beat, with the clips in `launches` (track id, slot) starting at once.
    ///
    /// # Errors
    /// As [`Engine::play`].
    pub fn play_session(
        &self,
        song: &Song,
        click: bool,
        launches: &[(String, Option<usize>)],
    ) -> Result<(), String> {
        self.empty_trash();
        let how = Playing {
            from: 0.0,
            cycle: None,
            click,
            session: true,
        };
        *lock(&self.how) = how;
        let mut renderer = Box::new(Renderer::playing(song, self.sample_rate, how));
        let ids: Vec<String> = renderer.session().map(|(id, _)| id.to_owned()).collect();
        for (id, slot) in launches {
            if let Some(index) = ids.iter().position(|t| t == id) {
                renderer.launch(index, *slot);
            }
        }
        *lock(&self.tracks) = renderer.track_ids().map(str::to_owned).collect();
        *lock(&self.session) = ids;
        self.aim(Some(song));
        self.send(Command::Play(renderer))
    }

    /// In the Session view, starts a track's clip in `slot` (or stops the track, with `None`) at the next bar line.
    ///
    /// # Errors
    /// When the track is not in the song playing, or as [`Engine::play`].
    pub fn launch(&self, track: &str, slot: Option<usize>) -> Result<(), String> {
        let index = lock(&self.session)
            .iter()
            .position(|t| t == track)
            .ok_or_else(|| format!("No track \"{track}\" is playing in Session."))?;
        self.send(Command::Launch(index, slot))
    }

    /// Sounds a note of `track` at once, playing or not, as the window does when a key is pressed or a note is put on
    /// the roll: its instrument and sound (a drum through its kit and pad, a sampler's from the song's `sounds`),
    /// straight out, `seconds` long.
    ///
    /// # Errors
    /// As [`Engine::play`].
    pub fn preview(
        &self,
        track: &crate::song::Track,
        sounds: &crate::song::Sounds,
        pitch: u8,
        velocity: f64,
        seconds: f64,
    ) -> Result<(), String> {
        if crate::song::Song::plugin_of(track).is_some() {
            self.keys.play_on(Some(track))?;
        }
        // A drum pad heard through its own effects, as the song plays it (Live 12 manual, 25.6).
        let made = crate::render::key_pads_key(track);
        let mut pads = lock(&self.preview_pads);
        if *pads != made {
            self.send(Command::Pads(
                false,
                crate::render::key_pads(track, self.sample_rate, self.keys.seconds_per_beat()),
            ))?;
            *pads = made;
        }
        drop(pads);
        let shots = self.keys.shots(
            pitch,
            note_of(
                track,
                &crate::sampler::Samplers::of(track, sounds),
                pitch,
                velocity,
                seconds,
                false,
            ),
            Some(seconds),
        )?;
        *lock(&self.heard) = Some(track.id.clone()).filter(|id| id != "preview");
        shots
            .into_iter()
            .try_for_each(|shot| self.send(Command::Oneshot(shot)))
    }

    /// `pressed` is called each time a key is pressed, from a MIDI keyboard or [`Engine::press`].
    pub fn on_key(&self, pressed: Pressed) {
        *lock(&self.keys.pressed) = Some(pressed);
    }

    /// `controlled` is called with each control change the keyboard listened to sends, or [`Engine::control`].
    pub fn on_control(&self, controlled: Controlled) {
        *lock(&self.keys.controlled) = Some(controlled);
    }

    /// `noted` is called with each note a MIDI keyboard plays (pitch, and velocity 0 when lifted).
    pub fn on_note(&self, noted: Noted) {
        *lock(&self.keys.noted) = Some(noted);
    }

    /// `expressed` is called as a held key's bend, slide or pressure moves on the keyboard listened to.
    pub fn on_expression(&self, expressed: Expressed) {
        *lock(&self.keys.expressed) = Some(expressed);
    }

    /// A MIDI message as if the keyboard sent it: for tests without a keyboard.
    pub fn keyboard(&self, bytes: &[u8]) {
        crate::midi::play(&self.keys, bytes, std::time::Instant::now());
    }

    /// A control change as if the keyboard sent it: for the window's own controls and for tests.
    pub fn control(&self, channel: u8, number: u8, value: u8) {
        self.keys
            .control(channel & 0x0F, number & 0x7F, value & 0x7F);
    }

    /// Opens the sound input called `device` (as [`inputs`] names them), or the computer's default, keeping its first
    /// [`MAX_INPUTS`] channels for the armed tracks to pick from. Returns its name. Open already, it is kept.
    ///
    /// # Errors
    /// When there is no input, it cannot be opened at the engine's rate, or the engine has no output.
    pub fn open_input(&self, device: Option<&str>) -> Result<String, String> {
        let mut input = lock(&self.input);
        if let Some((name, wanted, _, _)) = input.as_ref() {
            if wanted.as_deref() == device {
                return Ok(name.clone());
            }
        }
        *input = None;
        #[cfg(any(windows, target_os = "macos"))]
        {
            if self.is_silent() {
                return Err("There is no sound output to monitor through.".to_owned());
            }
            self.shared.input_frames.store(0, Ordering::Relaxed);
            let (name, queue, channels, end) = device::open_input(
                self.sample_rate,
                device.map(str::to_owned),
                Arc::clone(&self.shared),
            )?;
            self.send(Command::Input(Some((queue, channels))))?;
            *input = Some((name.clone(), device.map(str::to_owned), channels, end));
            Ok(name)
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        {
            let _ = device;
            Err("Recording audio works on Windows and macOS only for now.".to_owned())
        }
    }

    /// Closes the sound input.
    ///
    /// # Errors
    /// As [`Engine::play`].
    pub fn close_input(&self) -> Result<(), String> {
        if lock(&self.input).take().is_some() {
            self.send(Command::Input(None))?;
        }
        Ok(())
    }

    /// When the open input does not have channel `pick` (counted from 0), why. Fine with none open.
    fn has_channel(&self, pick: Pick) -> Result<(), String> {
        match (lock(&self.input).as_ref(), pick) {
            (Some((name, _, channels, _)), Some(c))
                if !internal(Some(c)) && c as usize >= *channels =>
            {
                Err(format!(
                    "{name} has {channels} input{}; input {} is not one of them.",
                    if *channels == 1 { "" } else { "s" },
                    c + 1
                ))
            }
            _ => Ok(()),
        }
    }

    /// Hears each armed audio track's input, the channels it picks, through its effects (Live's Auto monitoring, 19.2
    /// "Monitoring"): in the song while it plays, and through a copy of its effects at `tempo` while stopped. None
    /// hears no input.
    ///
    /// # Errors
    /// When the open input lacks a channel a track picks (none is then heard), or as [`Engine::play`].
    pub fn monitor(&self, tracks: &[&crate::song::Track], tempo: f64) -> Result<(), String> {
        for t in tracks {
            if let Err(why) = self.has_channel(t.input) {
                self.send(Command::Monitor(Vec::new()))?;
                return Err(why);
            }
        }
        // Stopped, its meter is the one that moves with Main's. Monitoring nothing leaves the armed track's.
        if let Some(t) = tracks.first() {
            *lock(&self.heard) = Some(t.id.clone());
        }
        let per = if tempo > 0.0 { 60.0 / tempo } else { 0.5 };
        let heard = tracks
            .iter()
            .map(|t| Monitored {
                track: t.id.clone(),
                pick: t.input,
                gains: crate::render::track_gains(t),
                chain: crate::fx::Chain::new(&t.fx, self.sample_rate, per, true).map(Box::new),
                left: vec![0.0; MAX_BLOCK],
                right: vec![0.0; MAX_BLOCK],
                fed: false,
            })
            .collect();
        self.send(Command::Monitor(heard))
    }

    /// How many channels the open sound input gives (0 when none is open).
    #[must_use]
    pub fn input_channels(&self) -> usize {
        lock(&self.input)
            .as_ref()
            .map_or(0, |(_, _, channels, _)| *channels)
    }

    /// Frames the sound input has given since it opened (0 when none is open, or it has not started).
    #[must_use]
    pub fn input_frames(&self) -> u64 {
        if lock(&self.input).is_none() {
            return 0;
        }
        self.shared.input_frames.load(Ordering::Relaxed)
    }

    /// Starts a take in `file`: what comes in from the input is written to it while the song plays.
    ///
    /// # Errors
    /// As [`Engine::start_takes`].
    pub fn start_take(&self, file: &std::path::Path) -> Result<(), String> {
        self.start_takes(&[(None, file)])
    }

    /// Starts a take for each armed audio track, all at once: the channels it picks are written to its file while the
    /// song plays (Live 12, 19.1: recording on several tracks at once).
    ///
    /// # Errors
    /// When a file cannot be made, the input lacks a channel, or takes are being recorded already.
    pub fn start_takes(&self, takes: &[(Pick, &std::path::Path)]) -> Result<(), String> {
        let mut recording = lock(&self.takes);
        if !recording.is_empty() {
            return Err("A take is being recorded already.".to_owned());
        }
        for (pick, _) in takes {
            self.has_channel(*pick)?;
        }
        let (mut recorders, mut queues) = (
            Vec::with_capacity(takes.len()),
            Vec::with_capacity(takes.len()),
        );
        for (pick, file) in takes {
            match crate::record::Recorder::start(file, self.sample_rate) {
                Ok((recorder, queue)) => {
                    recorders.push(recorder);
                    queues.push((*pick, queue));
                }
                Err(e) => {
                    // The takes started before it are let go, and their empty files removed.
                    drop(queues);
                    for recorder in recorders {
                        if let Ok(written) = recorder.finish() {
                            let _ = std::fs::remove_file(written.file);
                        }
                    }
                    return Err(e);
                }
            }
        }
        self.shared
            .take_beat
            .store(f64::NAN.to_bits(), Ordering::Release);
        self.shared.take_lost.store(false, Ordering::Relaxed);
        self.send(Command::Record(queues))?;
        *lock(&self.resampled) = takes.iter().map(|(p, _)| internal(*p)).collect();
        *recording = recorders;
        Ok(())
    }

    /// Ends the take, once it is written. `None` when none was being recorded; a take with nothing in it (the song was
    /// not playing) is removed, and is `None` too.
    ///
    /// # Errors
    /// When writing it failed.
    pub fn end_take(&self) -> Result<Option<Take>, String> {
        Ok(self.end_takes()?.into_iter().next().flatten())
    }

    /// Ends every take, once each is written, in the order they were started. A take with nothing in it (the song was
    /// not playing) is removed, and is `None`.
    ///
    /// # Errors
    /// When writing one failed (the others are still ended).
    pub fn end_takes(&self) -> Result<Vec<Option<Take>>, String> {
        let recorders = std::mem::take(&mut *lock(&self.takes));
        if recorders.is_empty() {
            return Ok(Vec::new());
        }
        self.send(Command::Record(Vec::new()))?;
        let beat = f64::from_bits(self.shared.take_beat.load(Ordering::Acquire));
        let latency = (self.shared.latency_us.load(Ordering::Relaxed)
            + self.shared.input_latency_us.load(Ordering::Relaxed)) as f64
            / 1e6;
        let lost = self.shared.take_lost.load(Ordering::Relaxed);
        let mut ended = Vec::with_capacity(recorders.len());
        let mut failed = None;
        let resampled = std::mem::take(&mut *lock(&self.resampled));
        for (k, recorder) in recorders.into_iter().enumerate() {
            let offset = if resampled.get(k).copied().unwrap_or(false) {
                0.0
            } else {
                latency
            };
            match recorder.finish() {
                Ok(written) if written.frames == 0 || beat.is_nan() => {
                    let _ = std::fs::remove_file(&written.file);
                    ended.push(None);
                }
                Ok(written) => ended.push(Some(Take {
                    written,
                    beat,
                    offset,
                    lost,
                })),
                Err(e) => {
                    failed.get_or_insert(e);
                    ended.push(None);
                }
            }
        }
        failed.map_or(Ok(ended), Err)
    }

    /// Plays a keyboard on `track` (its instrument and sound, or its samples from the song's `sounds`, at its volume
    /// and pan), or on none.
    pub fn arm(&self, track: Option<&crate::song::Track>, sounds: &crate::song::Sounds) {
        // Another track: the keys held on the last one, and what its Arpeggiator plays, are let go.
        let other = lock(&self.keys.armed).as_ref().map(|(t, _)| t.id.clone())
            != track.map(|t| t.id.clone());
        if other {
            lock(&self.keys.arp_keys).clear();
            let lifted = lock(&self.keys.arp).stop();
            let now = std::time::Instant::now();
            for key in lifted {
                let _ = self
                    .keys
                    .send(Command::Played(Oneshot::Lift { key, wait: 0 }, now));
            }
        }
        *lock(&self.keys.armed) =
            track.map(|t| (t.clone(), crate::sampler::Samplers::of(t, sounds)));
        // What its keys play goes through its effects, then its volume and pan.
        let keys = track.map(|t| {
            Box::new(ArmedKeys {
                track: t.id.clone(),
                gains: crate::render::track_gains(t),
                chain: if t.frozen.is_some() {
                    None
                } else {
                    crate::fx::Chain::new(
                        &t.fx,
                        self.sample_rate,
                        self.keys.seconds_per_beat(),
                        true,
                    )
                    .map(Box::new)
                },
                left: vec![0.0; MAX_BLOCK],
                right: vec![0.0; MAX_BLOCK],
                quiet: usize::MAX,
            })
        });
        let _ = self.send(Command::Keys(keys));
        // A drum pad's hits go through its own effects first (Live 12 manual, 25.6).
        let _ = self.send(Command::Pads(
            true,
            track
                .map(|t| crate::render::key_pads(t, self.sample_rate, self.keys.seconds_per_beat()))
                .unwrap_or_default(),
        ));
        // Keys play this track's plug-in instrument, if it has one.
        let _ = self.keys.play_on(track);
        *lock(&self.heard) = track.map(|t| t.id.clone());
    }

    /// A key pressed on the armed track: its note sounds until [`Engine::lift`] (a drum's hit rings out alone).
    ///
    /// # Errors
    /// As [`Engine::play`].
    pub fn press(&self, pitch: u8, velocity: f64) -> Result<(), String> {
        self.keys.press(pitch, velocity, std::time::Instant::now())
    }

    /// A key lifted: its note dies away over its release.
    ///
    /// # Errors
    /// As [`Engine::play`].
    pub fn lift(&self, pitch: u8) -> Result<(), String> {
        self.keys.lift(pitch, std::time::Instant::now())
    }

    /// Listens to the MIDI keyboard named `input` (as [`crate::midi::inputs`] names them), playing the armed track
    /// from it; or to none. Returns the name of the one now listened to.
    ///
    /// # Errors
    /// When there is no such keyboard, or it cannot be opened.
    pub fn listen(&self, input: Option<&str>) -> Result<Option<String>, String> {
        let mut midi = lock(&self.midi);
        // The last one is closed first: a keyboard opens for one listener at a time.
        *midi = None;
        let Some(name) = input else { return Ok(None) };
        let opened = crate::midi::Input::open(name, self.keys.clone())?;
        let name = opened.name().to_owned();
        *midi = Some(opened);
        Ok(Some(name))
    }

    /// The way a keyboard plays in, for tests below the MIDI driver.
    #[cfg(test)]
    pub(crate) fn keys(&self) -> Keys {
        self.keys.clone()
    }

    /// The keyboard listened to.
    #[must_use]
    pub fn listening(&self) -> Option<String> {
        lock(&self.midi).as_ref().map(|i| i.name().to_owned())
    }

    /// A count-in of `beats` ticks at `tempo`, a high one first, starting 50 ms from now (studio-audio.ts `countIn`).
    /// `None` for `beats` cuts one short.
    ///
    /// # Errors
    /// As [`Engine::play`].
    pub fn count_in(&self, tempo: f64, beats: Option<usize>) -> Result<(), String> {
        let shot = match beats {
            Some(beats) if tempo > 0.0 => Oneshot::CountIn {
                beats,
                seconds_per_beat: 60.0 / tempo,
            },
            _ => Oneshot::Hush,
        };
        self.send(Command::Oneshot(shot))
    }

    /// Changes the song being played, from the beat it has reached. Stopped, it does nothing.
    ///
    /// # Errors
    /// As [`Engine::play`].
    pub fn update(&self, song: &Song) -> Result<(), String> {
        self.keys
            .tempo
            .store(song.tempo.to_bits(), Ordering::Relaxed);
        self.send(levels(song))?;
        let at = self.position();
        let how = Playing {
            from: at.beat,
            ..*lock(&self.how)
        };
        if at.playing {
            self.play(song, how)
        } else {
            Ok(())
        }
    }

    /// Listens to the parts of one effect, `(track, fx)` by their ids in `song`, for the Workbench's cables: while it
    /// plays, [`Position::levels`] gives each part's level. `None` stops listening. It carries on through `play` and
    /// changes to the song.
    pub fn watch(&self, song: &Song, target: Option<(&str, &str)>) {
        *lock(&self.watching) =
            target.map(|(track, fx)| (track.to_owned(), fx.to_owned(), Vec::new()));
        self.aim(Some(song));
    }

    /// Measures the level between the devices of one track (by its id in `song`) while it plays, as Live's meters
    /// between devices (12 manual, 23.2): [`Position::levels`] gives `track/@chain/@in` (coming into its effects)
    /// and `track/@chain/<fx id>` (after each). `None` stops. It carries on through `play` and changes to the song.
    pub fn meter_chain(&self, song: &Song, track: Option<&str>) {
        *lock(&self.metering) = track.map(|t| (t.to_owned(), Vec::new()));
        self.aim(Some(song));
    }

    /// Points the audio thread at the effect being listened to, in the lanes it has now; with `song`, its parts'
    /// ids are read again (they may have changed).
    fn aim(&self, song: Option<&Song>) {
        let mut watching = lock(&self.watching);
        let lane = watching.as_mut().and_then(|(track, fx, parts)| {
            if let Some(song) = song {
                let e = song.tracks.iter().find(|t| t.id == *track).and_then(|t| {
                    t.fx.iter().find(|e| {
                        e.get("id").and_then(serde_json::Value::as_str) == Some(fx.as_str())
                    })
                });
                *parts = e.map(crate::fx::part_ids).unwrap_or_default();
            }
            let lane = lock(&self.tracks).iter().position(|t| t == track)?;
            Some((lane, crate::fx::fx_key(fx)))
        });
        let shared = &self.shared;
        let mut metering = lock(&self.metering);
        let meter_lane = metering.as_mut().and_then(|(track, ids)| {
            if let Some(song) = song {
                let t = song.tracks.iter().find(|t| t.id == *track);
                *ids = t
                    .map(|t| {
                        t.fx.iter()
                            .filter_map(|e| e.get("id").and_then(serde_json::Value::as_str))
                            .map(|id| (crate::fx::fx_key(id), id.to_owned()))
                            .collect()
                    })
                    .unwrap_or_default();
            }
            lock(&self.tracks).iter().position(|t| t == track)
        });
        shared.meter_lane.store(
            meter_lane.and_then(|l| i32::try_from(l).ok()).unwrap_or(-1),
            Ordering::Release,
        );
        shared.tap_count.store(0, Ordering::Release);
        drop(metering);
        let (lane, key) = lane.map_or((-1, 0), |(l, k)| (i32::try_from(l).unwrap_or(-1), k));
        shared.watch_key.store(key, Ordering::Release);
        shared.watch_lane.store(lane, Ordering::Release);
        shared.watch_turn.fetch_add(1, Ordering::AcqRel);
    }

    /// Stops; what was sounding stops with it.
    ///
    /// # Errors
    /// As [`Engine::play`].
    pub fn stop(&self) -> Result<(), String> {
        self.empty_trash();
        self.shared.playing.store(false, Ordering::Release);
        self.send(Command::Stop)
    }

    /// Where it has got to, and the levels of the last block.
    #[must_use]
    pub fn position(&self) -> Position {
        let shared = &self.shared;
        let playing = shared.playing.load(Ordering::Acquire);
        let sounding = shared.sounding.load(Ordering::Acquire);
        let beat = f64::from_bits(shared.beat.load(Ordering::Acquire));
        let tracks = lock(&self.tracks);
        let count = (shared.tracks.load(Ordering::Relaxed) as usize)
            .min(tracks.len())
            .min(MAX_METERS);
        let level = |i: usize| {
            shared.peaks.get(i).map_or([-120.0; 2], |(l, r)| {
                [
                    db(f32::from_bits(l.load(Ordering::Relaxed))),
                    db(f32::from_bits(r.load(Ordering::Relaxed))),
                ]
            })
        };
        let mut meters: Vec<(String, [f64; 2])> = tracks
            .iter()
            .take(count)
            .enumerate()
            .map(|(i, id)| (id.clone(), level(i)))
            .collect();
        if playing || sounding {
            // Stopped, what sounds is one track's notes (a key played, a note put in): its meter moves too, as in Live.
            if !playing {
                if let Some(id) = lock(&self.heard).clone() {
                    meters.push((id, level(count)));
                }
            }
            meters.push(("master".to_owned(), level(count)));
        }
        let session = lock(&self.session)
            .iter()
            .zip(&shared.session)
            .map(|(id, (slot, start, queued))| {
                let slot = slot.load(Ordering::Relaxed);
                let queued = queued.load(Ordering::Relaxed);
                let state = SessionState {
                    playing: usize::try_from(slot)
                        .ok()
                        .map(|s| (s, f64::from_bits(start.load(Ordering::Relaxed)))),
                    queued: (queued != NO_LAUNCH).then(|| usize::try_from(queued).ok()),
                };
                (id.clone(), state)
            })
            .collect();
        let levels = lock(&self.watching)
            .as_ref()
            .filter(|_| playing)
            .map(|(track, fx, parts)| {
                parts
                    .iter()
                    .zip(&shared.parts)
                    .filter_map(|(part, slot)| {
                        let db = f64::from_bits(slot.load(Ordering::Relaxed));
                        (!db.is_nan()).then(|| (format!("{track}/{fx}/{part}"), db))
                    })
                    .collect()
            })
            .unwrap_or_default();
        let mut levels: Vec<(String, f64)> = levels;
        if playing {
            if let Some((track, ids)) = lock(&self.metering).as_ref() {
                let count = (shared.tap_count.load(Ordering::Acquire) as usize).min(MAX_TAPS);
                for (k, p) in shared.taps.iter().take(count) {
                    let key = k.load(Ordering::Relaxed);
                    let name = if key == TAP_IN {
                        Some("@in")
                    } else {
                        ids.iter()
                            .find(|(x, _)| *x == key)
                            .map(|(_, id)| id.as_str())
                    };
                    if let Some(name) = name {
                        levels.push((
                            format!("{track}/@chain/{name}"),
                            db(f32::from_bits(p.load(Ordering::Relaxed))),
                        ));
                    }
                }
            }
        }
        Position {
            playing,
            sounding,
            beat,
            meters,
            session,
            levels,
        }
    }

    fn send(&self, command: Command) -> Result<(), String> {
        self.keys.send(command)
    }

    fn empty_trash(&self) {
        let mut trash = lock(&self.trash);
        while trash.pop().is_ok() {}
    }
}

#[cfg(any(windows, target_os = "macos"))]
mod device {
    use super::{AudioSide, Engine, Ordering};
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

    /// The default output, its stream kept on a thread of its own (a stream cannot move between threads) until the
    /// engine is dropped.
    pub(super) fn open() -> Result<Engine, String> {
        let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<Engine, String>>();
        let (end_tx, end_rx) = std::sync::mpsc::channel::<()>();
        std::thread::Builder::new()
            .name("mobius-audio-out".into())
            .spawn(move || {
                let opened = start(end_tx);
                let stream = match opened {
                    Ok((engine, stream)) => {
                        let _ = ready_tx.send(Ok(engine));
                        stream
                    }
                    Err(e) => {
                        let _ = ready_tx.send(Err(e));
                        return;
                    }
                };
                // Kept alive until the engine (holding the other end) is dropped.
                let _ = end_rx.recv();
                drop(stream);
            })
            .map_err(|e| format!("The sound engine could not start: {e}"))?;
        ready_rx
            .recv()
            .map_err(|_| "The sound engine could not start.".to_owned())?
    }

    /// What [`open_input`] gives: the input's name, the queue its sound comes through, how many channels are in it,
    /// and the end that closes it.
    type Opened = (
        String,
        rtrb::Consumer<f32>,
        usize,
        std::sync::mpsc::Sender<()>,
    );

    /// The default input at `rate`, its stream kept on a thread of its own as the output's is, its first
    /// [`super::MAX_INPUTS`] channels put into a queue for the audio thread, interleaved.
    pub(super) fn open_input(
        rate: u32,
        device: Option<String>,
        shared: std::sync::Arc<super::Shared>,
    ) -> Result<Opened, String> {
        let (ready_tx, ready_rx) =
            std::sync::mpsc::channel::<Result<(String, rtrb::Consumer<f32>, usize), String>>();
        let (end_tx, end_rx) = std::sync::mpsc::channel::<()>();
        std::thread::Builder::new()
            .name("mobius-audio-in".into())
            .spawn(move || match start_input(rate, device.as_deref(), shared) {
                Ok((name, queue, channels, stream)) => {
                    let _ = ready_tx.send(Ok((name, queue, channels)));
                    let _ = end_rx.recv();
                    drop(stream);
                }
                Err(e) => {
                    let _ = ready_tx.send(Err(e));
                }
            })
            .map_err(|e| format!("The sound input could not start: {e}"))?;
        let (name, queue, channels) = ready_rx
            .recv()
            .map_err(|_| "The sound input could not start.".to_owned())??;
        Ok((name, queue, channels, end_tx))
    }

    /// The sound inputs, by name, and how many channels each has by default.
    pub(super) fn inputs() -> Vec<(String, u16)> {
        let Ok(devices) = cpal::default_host().input_devices() else {
            return Vec::new();
        };
        devices
            .filter_map(|d| {
                Some((
                    d.name().ok()?,
                    d.default_input_config().map_or(0, |c| c.channels()),
                ))
            })
            .collect()
    }

    fn start_input(
        rate: u32,
        wanted: Option<&str>,
        shared: std::sync::Arc<super::Shared>,
    ) -> Result<(String, rtrb::Consumer<f32>, usize, cpal::Stream), String> {
        let host = cpal::default_host();
        let device = match wanted {
            Some(want) => host
                .input_devices()
                .map_err(|e| e.to_string())?
                .find(|d| d.name().is_ok_and(|n| n == want))
                .ok_or_else(|| format!("{want} is not connected."))?,
            None => host
                .default_input_device()
                .ok_or("This computer has no sound input.")?,
        };
        let name = device.name().unwrap_or_else(|_| "Sound input".to_owned());
        // The engine's rate when the input has it; else the input's own (48 kHz on most computers), resampled.
        let ranges: Vec<_> = device
            .supported_input_configs()
            .map_err(|e| format!("{name} could not be opened: {e}"))?
            .filter(|c| c.sample_format() == cpal::SampleFormat::F32)
            .collect();
        let config: cpal::StreamConfig = match ranges
            .iter()
            .find(|c| c.min_sample_rate().0 <= rate && rate <= c.max_sample_rate().0)
        {
            Some(range) => (*range).with_sample_rate(cpal::SampleRate(rate)).into(),
            None => match device.default_input_config() {
                Ok(c) if c.sample_format() == cpal::SampleFormat::F32 => c.into(),
                _ => ranges
                    .first()
                    .copied()
                    .map(|r| r.with_max_sample_rate().into())
                    .ok_or_else(|| format!("{name} does not record in a format Mobius takes."))?,
            },
        };
        let channels = usize::from(config.channels).max(1);
        let kept = channels.min(super::MAX_INPUTS);
        // Its channels resampled in pairs, in step: each pair gives as many frames out as the others.
        let mut resample: Vec<_> = (0..kept.div_ceil(2))
            .map(|_| crate::record::Resample::new(f64::from(config.sample_rate.0), f64::from(rate)))
            .collect();
        let failed: std::sync::Arc<std::sync::Mutex<Option<String>>> = std::sync::Arc::default();
        let watch = std::sync::Arc::clone(&shared);
        // A quarter of a second of room: the audio thread takes it every block.
        let (mut producer, consumer) = rtrb::RingBuffer::<f32>::new(rate as usize / 4 * kept);
        // The most frames out one frame in can give (a 22.05 kHz input into a 192 kHz song gives 9).
        const MOST_OUT: usize = 16;
        let mut outs = [[0f32; super::MAX_INPUTS]; MOST_OUT];
        let stream = device
            .build_input_stream(
                &config,
                move |data: &[f32], info: &cpal::InputCallbackInfo| {
                    let t = info.timestamp();
                    let late = t
                        .callback
                        .duration_since(&t.capture)
                        .map_or(0, |d| u64::try_from(d.as_micros()).unwrap_or(u64::MAX));
                    shared.input_latency_us.store(late, Ordering::Relaxed);
                    shared
                        .input_frames
                        .fetch_add((data.len() / channels) as u64, Ordering::Relaxed);
                    for frame in data.chunks_exact(channels) {
                        if producer.slots() < kept {
                            break;
                        }
                        let mut count = 0;
                        for (p, pair) in resample.iter_mut().enumerate() {
                            let l = frame[2 * p];
                            let r = frame.get(2 * p + 1).copied().unwrap_or(l);
                            let mut k = 0;
                            pair.push((l, r), |(l, r)| {
                                if let Some(out) = outs.get_mut(k) {
                                    out[2 * p] = l;
                                    if 2 * p + 1 < super::MAX_INPUTS {
                                        out[2 * p + 1] = r;
                                    }
                                }
                                k += 1;
                            });
                            count = k.min(MOST_OUT);
                        }
                        for out in &outs[..count] {
                            if producer.slots() >= kept {
                                for sample in &out[..kept] {
                                    let _ = producer.push(*sample);
                                }
                            }
                        }
                    }
                },
                {
                    let failed = std::sync::Arc::clone(&failed);
                    move |e| {
                        eprintln!("[mobius] sound input: {e}");
                        *failed
                            .lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner) =
                            Some(e.to_string());
                    }
                },
                None,
            )
            .map_err(|e| format!("{name} could not be opened: {e}"))?;
        stream
            .play()
            .map_err(|e| format!("{name} could not start: {e}"))?;
        // Wait (up to a second) for its first sound, so an input that opens but never starts says so now rather
        // than recording silence.
        let shared = std::sync::Arc::clone(&watch);
        for _ in 0..100 {
            if shared.input_frames.load(Ordering::Relaxed) > 0 {
                return Ok((name, consumer, kept, stream));
            }
            if let Some(e) = failed
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .take()
            {
                return Err(format!("{name} stopped: {e}"));
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        Err(format!(
            "{name} opened but sent no sound. Check that Windows lets desktop apps use the microphone."
        ))
    }

    fn start(end: std::sync::mpsc::Sender<()>) -> Result<(Engine, cpal::Stream), String> {
        let host = cpal::default_host();
        let device = host
            .default_output_device()
            .ok_or("This computer has no sound output.")?;
        let name = device.name().unwrap_or_else(|_| "Sound output".to_owned());
        let supported = device
            .default_output_config()
            .map_err(|e| format!("{name} could not be opened: {e}"))?;
        if supported.sample_format() != cpal::SampleFormat::F32 {
            return Err(format!(
                "{name} does not take the sound format Mobius makes ({:?}).",
                supported.sample_format()
            ));
        }
        let config: cpal::StreamConfig = supported.into();
        let channels = usize::from(config.channels);
        let rate = config.sample_rate.0;
        let (mut engine, mut audio): (Engine, AudioSide) =
            Engine::pair(config.sample_rate.0, name.clone());
        let shared = std::sync::Arc::clone(&engine.shared);
        let stream = device
            .build_output_stream(
                &config,
                move |data: &mut [f32], info: &cpal::OutputCallbackInfo| {
                    // Plug-ins on this thread never hold the block up (crate::plugin).
                    crate::plugin::mark_realtime();
                    // How far ahead of the speakers this block is: what the device says, and at least the block itself
                    // (some devices give the same time for both).
                    let t = info.timestamp();
                    let said = t
                        .playback
                        .duration_since(&t.callback)
                        .map_or(0, |d| u64::try_from(d.as_micros()).unwrap_or(u64::MAX));
                    let block =
                        (data.len() / channels.max(1)) as u64 * 1_000_000 / u64::from(rate.max(1));
                    shared.latency_us.store(said.max(block), Ordering::Relaxed);
                    audio.fill(data, channels);
                },
                |e| eprintln!("[mobius] sound output: {e}"),
                None,
            )
            .map_err(|e| format!("{name} could not be opened: {e}"))?;
        stream
            .play()
            .map_err(|e| format!("{name} could not start: {e}"))?;
        // Wait (briefly) for the first block, so the latency asked for straight after opening is the real one.
        for _ in 0..50 {
            if engine.shared.latency_us.load(Ordering::Relaxed) > 0 {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(4));
        }
        engine._stream = Some(end);
        Ok((engine, stream))
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn the_audio_side_plays_what_it_is_given_and_reports_where_it_is() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":2,"tracks":[{"id":"keys","instrument":"lead","notes":[{"pitch":72,"start":0,"length":2,"velocity":1}]}]}"#).unwrap();
        let mut buffer = vec![0f32; 960 * 2];
        audio.fill(&mut buffer, 2);
        assert!(buffer.iter().all(|s| *s == 0.0) && !engine.position().playing);

        engine.play(&song, Playing::default()).unwrap();
        audio.fill(&mut buffer, 2);
        let at = engine.position();
        assert!(at.playing && (at.beat - 0.04).abs() < 1e-9, "{at:?}");
        assert!(buffer.iter().any(|s| s.abs() > 0.01));
        assert_eq!(
            at.meters
                .iter()
                .map(|(id, _)| id.as_str())
                .collect::<Vec<_>>(),
            ["keys", "master"]
        );
        assert!(at.meters[0].1[0] > -40.0);

        // A change to the song carries on from where it is; Stop goes quiet and gives the renderers back.
        engine.update(&song).unwrap();
        audio.fill(&mut buffer, 2);
        assert!((engine.position().beat - 0.08).abs() < 1e-9);
        engine.stop().unwrap();
        audio.fill(&mut buffer, 2);
        assert!(buffer.iter().all(|s| *s == 0.0) && !engine.position().playing);
        engine.empty_trash();
        assert!(lock(&engine.trash).pop().is_err());
    }

    #[test]
    fn with_no_output_the_engine_still_keeps_time() {
        let engine = Engine::silent();
        assert!(engine.is_silent() && engine.latency_ms() > 0.0);
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":8,"tracks":[{"id":"t","instrument":"bass","notes":[{"pitch":45,"start":0,"length":4,"velocity":1}]}]}"#).unwrap();
        engine.play(&song, Playing::default()).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let at = engine.position();
        // 300 ms at 120 bpm is 0.6 of a beat (a slow test machine may lag a little, never run ahead).
        assert!(at.playing && at.beat > 0.3 && at.beat < 0.7, "{at:?}");
        assert!(
            at.meters.iter().any(|(id, db)| id == "t" && db[0] > -60.0),
            "{at:?}"
        );
        engine.stop().unwrap();
    }

    #[test]
    fn more_channels_than_two_get_silence_past_the_second() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"t","instrument":"bass","notes":[{"pitch":45,"start":0,"length":1,"velocity":1}]}]}"#).unwrap();
        engine.play(&song, Playing::default()).unwrap();
        let mut buffer = vec![0f32; 480 * 4];
        audio.fill(&mut buffer, 4);
        assert!(buffer.chunks(4).all(|f| f[2] == 0.0 && f[3] == 0.0));
        assert!(buffer.chunks(4).any(|f| f[0] != 0.0));
    }

    #[test]
    fn the_session_view_launches_through_the_audio_side_and_reports_each_track() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":2,"tracks":[{"id":"a","instrument":"bass","slots":[{"bars":1,"notes":[{"pitch":45,"start":0,"length":1,"velocity":1}]},{"bars":1,"notes":[]}]},{"id":"b","instrument":"lead","slots":[]}]}"#).unwrap();
        engine
            .play_session(&song, false, &[("a".to_owned(), Some(0))])
            .unwrap();
        let mut buffer = vec![0f32; 960 * 2];
        audio.fill(&mut buffer, 2);
        let at = engine.position();
        assert_eq!(
            at.session[0],
            (
                "a".to_owned(),
                SessionState {
                    playing: Some((0, 0.0)),
                    queued: None
                }
            )
        );
        assert_eq!(at.session[1].1, SessionState::default());
        assert!(buffer.iter().any(|s| s.abs() > 0.01));
        engine.launch("a", Some(1)).unwrap();
        audio.fill(&mut buffer, 2);
        assert_eq!(engine.position().session[0].1.queued, Some(Some(1)));
        assert!(engine.launch("nope", None).is_err());
    }

    #[test]
    fn a_previewed_or_played_pad_sounds_through_its_own_effects() {
        // A snare whose pad has a delay all wet: heard a quarter beat (an eighth of a second) late, and the kick, without effects, at once.
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"d","instrument":"drums","volume":1,"pads":{"38":{"tune":0,"decay":1,"level":1,"pan":0,"fx":[{"id":"e","kind":"delay","time":0.25,"feedback":0,"mix":1}]}}}]}"#).unwrap();
        let heard = |pitch: u8, armed: bool| {
            let (engine, mut audio) = Engine::pair(48_000, "test".into());
            if armed {
                engine.arm(Some(&song.tracks[0]), &song.sounds);
                engine.press(pitch, 1.0).unwrap();
            } else {
                engine
                    .preview(&song.tracks[0], &song.sounds, pitch, 1.0, 0.35)
                    .unwrap();
            }
            let mut out = vec![0f32; 24_000 * 2];
            for chunk in out.chunks_mut(480 * 2) {
                audio.fill(chunk, 2);
            }
            out.iter().step_by(2).position(|s| s.abs() > 0.01)
        };
        for armed in [false, true] {
            let (kick, snare) = (heard(36, armed), heard(38, armed));
            assert!(
                kick.is_some_and(|k| k < 2_400),
                "the kick at once ({armed}): {kick:?}"
            );
            assert!(
                snare.is_some_and(|k| k > 5_000),
                "the snare through its delay ({armed}): {snare:?}"
            );
        }
    }

    #[test]
    fn a_previewed_note_and_a_count_in_sound_while_stopped_and_a_count_in_can_be_cut_short() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"k","instrument":"piano"},{"id":"d","instrument":"drums"}]}"#).unwrap();
        let mut buffer = vec![0f32; 4_800 * 2];
        engine
            .preview(&song.tracks[0], &song.sounds, 60, 0.8, 0.35)
            .unwrap();
        audio.fill(&mut buffer, 2);
        assert!(buffer.iter().any(|s| s.abs() > 0.01) && !engine.position().playing);
        // While it sounds the position says so: the master's level, which is the previewed track's too.
        let at = engine.position();
        assert!(at.sounding);
        assert_eq!(
            at.meters
                .iter()
                .map(|(id, _)| id.as_str())
                .collect::<Vec<_>>(),
            ["k", "master"]
        );
        assert!(
            at.meters[1].1[0] > -40.0 && at.meters[0].1 == at.meters[1].1,
            "{:?}",
            at.meters
        );
        // It rings out and goes quiet.
        for _ in 0..30 {
            audio.fill(&mut buffer, 2);
        }
        assert!(buffer.iter().all(|s| *s == 0.0));
        let at = engine.position();
        assert!(!at.sounding && at.meters.is_empty(), "{:?}", at.meters);
        engine
            .preview(&song.tracks[1], &song.sounds, 36, 1.0, 0.35)
            .unwrap();
        audio.fill(&mut buffer, 2);
        assert!(buffer.iter().any(|s| s.abs() > 0.01));
        for _ in 0..30 {
            audio.fill(&mut buffer, 2);
        }
        // A count-in at 120: ticks at 50 ms and every half second after, the first louder.
        engine.count_in(120.0, Some(4)).unwrap();
        let mut out = vec![0f32; 48_000 * 2 * 2];
        for chunk in out.chunks_mut(960 * 2) {
            audio.fill(chunk, 2);
        }
        let left: Vec<f32> = out.iter().step_by(2).copied().collect();
        let onsets: Vec<usize> = (0..4).map(|i| 2_400 + i * 24_000).collect();
        for at in &onsets {
            assert!(
                left[at - 10..*at].iter().all(|s| *s == 0.0)
                    && left[*at..at + 200].iter().any(|s| s.abs() > 0.05),
                "{at}"
            );
        }
        let peak = |at: usize| left[at..at + 200].iter().fold(0f32, |m, s| m.max(s.abs()));
        assert!(peak(onsets[0]) > peak(onsets[1]) * 1.5);
        engine.count_in(120.0, Some(4)).unwrap();
        engine.count_in(120.0, None).unwrap();
        audio.fill(&mut out, 2);
        assert!(out.iter().all(|s| *s == 0.0));
    }

    #[test]
    fn keys_held_on_a_track_with_an_arpeggiator_play_in_its_steps_until_lifted() {
        use std::time::Duration;
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        // Up in sixteenths at 240 bpm: a step every 62.5 ms.
        let song = Song::parse(r#"{"version":2,"tempo":240,"bars":1,"tracks":[{"id":"k","instrument":"bass","midiFx":[{"kind":"arp","style":"up"}]}]}"#).unwrap();
        engine.update(&song).unwrap();
        engine.arm(Some(&song.tracks[0]), &song.sounds);
        engine.press(60, 0.9).unwrap();
        engine.press(64, 0.9).unwrap();
        let mut block = vec![0f32; 480 * 2];
        for _ in 0..30 {
            std::thread::sleep(Duration::from_millis(10));
            audio.fill(&mut block, 2);
        }
        let played = lock(&engine.keys.arp).played();
        assert!((3..=7).contains(&played), "{played}");
        assert!(engine.position().sounding);
        // Lifted, the run ends and its clock stops.
        engine.lift(60).unwrap();
        engine.lift(64).unwrap();
        std::thread::sleep(Duration::from_millis(150));
        let after = lock(&engine.keys.arp).played();
        std::thread::sleep(Duration::from_millis(150));
        assert_eq!(lock(&engine.keys.arp).played(), after);
        assert!(lock(&engine.keys.arp).idle() && !engine.keys.arp_running.load(Ordering::Acquire));
    }

    #[test]
    fn a_key_played_lands_a_block_after_it_came_and_sounds_until_it_is_lifted() {
        use std::time::{Duration, Instant};
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"k","instrument":"bass","sound":{"shape":0,"detune":0,"sub":0,"drive":0,"cutoff":12000,"resonance":0,"envAmount":0,"attack":0.001,"decay":0.3,"sustain":1,"release":0.1,"vibrato":0,"rate":5}},{"id":"d","instrument":"drums"}]}"#).unwrap();
        // Nothing armed: a key is not heard.
        engine.press(60, 1.0).unwrap();
        let mut block = vec![0f32; 480 * 2];
        audio.fill(&mut block, 2);
        assert!(block.iter().all(|s| *s == 0.0));
        engine.arm(Some(&song.tracks[0]), &song.sounds);
        // Pressed 4 ms before a 10 ms block is made: it starts 6 ms into it, whatever block it came in.
        let made = Instant::now() + Duration::from_secs(1);
        engine
            .keys
            .press(69, 1.0, made - Duration::from_millis(4))
            .unwrap();
        let mut out = vec![0f32; 48_000 * 2];
        audio.fill_at(&mut out[..960], 2, made);
        let left: Vec<f32> = out[..960].iter().step_by(2).copied().collect();
        let onset = left.iter().position(|s| s.abs() > 1e-6).unwrap();
        assert!((287..=290).contains(&onset), "{onset}");
        // Held: still sounding half a second on.
        for (i, chunk) in out[960..].chunks_mut(960).enumerate() {
            audio.fill_at(chunk, 2, made + Duration::from_millis(10 * (i as u64 + 1)));
        }
        let top = out[47_000..].iter().fold(0f32, |m, s| m.max(s.abs()));
        assert!(top > 0.3, "{top}");
        // Lifted: gone after its release, and the engine says it has stopped sounding.
        engine.lift(69).unwrap();
        for _ in 0..40 {
            audio.fill(&mut block, 2);
        }
        assert!(block.iter().all(|s| *s == 0.0) && !engine.position().sounding);
        // A drum pad rings out on its own.
        engine.arm(Some(&song.tracks[1]), &song.sounds);
        engine.press(36, 1.0).unwrap();
        for chunk in out.chunks_mut(960) {
            audio.fill(chunk, 2);
        }
        assert!(out.iter().any(|s| s.abs() > 0.05));
    }

    #[test]
    fn a_key_on_a_plugin_track_plays_its_plugin_stopped_or_playing_and_a_preview_too() {
        let key = crate::plugin::instrument_key("plugkeys");
        crate::plugin::tests::synth(&key);
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":8,"tracks":[{"id":"plugkeys","kind":"plugin","instrument":"lead","plugin":{"plugin":{"file":"x.clap","id":"x"}}}]}"#).unwrap();
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let mut block = vec![0f32; 480 * 2];
        let loud = |b: &[f32]| b.iter().fold(0f32, |m, s| m.max(s.abs()));
        engine.arm(Some(&song.tracks[0]), &song.sounds);
        engine.press(60, 1.0).unwrap();
        audio.fill(&mut block, 2);
        audio.fill(&mut block, 2);
        assert!(loud(&block) > 0.3, "stopped: the key plays the plug-in");
        assert!(engine.position().sounding);
        engine.lift(60).unwrap();
        audio.fill(&mut block, 2);
        audio.fill(&mut block, 2);
        assert_eq!(loud(&block), 0.0, "lifted: the plug-in's note off");

        // Playing, the key goes to the song's own player of that plug-in, through the track.
        engine.play(&song, Playing::default()).unwrap();
        audio.fill(&mut block, 2);
        assert_eq!(loud(&block), 0.0);
        engine.press(64, 1.0).unwrap();
        audio.fill(&mut block, 2);
        audio.fill(&mut block, 2);
        assert!(loud(&block) > 0.3, "playing: heard through the song");
        engine.lift(64).unwrap();
        audio.fill(&mut block, 2);
        audio.fill(&mut block, 2);
        assert_eq!(loud(&block), 0.0);
        engine.stop().unwrap();
        audio.fill(&mut block, 2);

        // A preview sounds for its length alone.
        engine
            .preview(&song.tracks[0], &song.sounds, 67, 1.0, 0.02)
            .unwrap();
        audio.fill(&mut block, 2);
        assert!(loud(&block) > 0.3, "a preview on the plug-in");
        for _ in 0..3 {
            audio.fill(&mut block, 2);
        }
        assert_eq!(loud(&block), 0.0, "its length over");
        crate::plugin::remove(&key);
    }

    #[test]
    fn a_key_on_a_stacked_track_plays_every_chain_it_is_in_until_lifted() {
        let sound = r#""sound":{"shape":0,"detune":0,"sub":0,"drive":0,"cutoff":12000,"resonance":0,"envAmount":0,"attack":0.001,"decay":0.3,"sustain":1,"release":0.05,"vibrato":0,"rate":5}"#;
        let song = Song::parse(&format!(r#"{{"version":2,"tempo":120,"bars":1,"tracks":[{{"id":"k","instrument":"piano","stack":{{"chains":[
            {{"instrument":"lead",{sound},"pan":-1}},{{"instrument":"bass",{sound},"pan":1}},{{"instrument":"lead",{sound},"keys":{{"low":0,"high":40}}}}]}}}}]}}"#)).unwrap();
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        engine.arm(Some(&song.tracks[0]), &song.sounds);
        engine.press(69, 1.0).unwrap();
        let mut out = vec![0f32; 9_600 * 2];
        for chunk in out.chunks_mut(960) {
            audio.fill(chunk, 2);
        }
        let peak = |b: &[f32], c: usize| {
            b.iter()
                .skip(c)
                .step_by(2)
                .fold(0f32, |m, s| m.max(s.abs()))
        };
        // Both chains in the key's zone sound, one on each side: the second did not let the first go.
        assert!(peak(&out[9_600..], 0) > 0.1 && peak(&out[9_600..], 1) > 0.1);
        engine.lift(69).unwrap();
        let mut block = vec![0f32; 960];
        for _ in 0..20 {
            audio.fill(&mut block, 2);
        }
        assert!(block.iter().all(|s| *s == 0.0) && !engine.position().sounding);
        // A key in no chain's zone is not heard.
        let mut quiet = song.clone();
        quiet.tracks[0].stack.as_mut().unwrap().chains.drain(..2);
        engine.arm(Some(&quiet.tracks[0]), &quiet.sounds);
        engine.press(69, 1.0).unwrap();
        for chunk in out.chunks_mut(960) {
            audio.fill(chunk, 2);
        }
        assert!(out.iter().all(|s| *s == 0.0));
    }

    #[test]
    fn a_key_lands_a_block_late_or_at_once_if_that_has_gone_by() {
        use std::time::{Duration, Instant};
        let now = Instant::now() + Duration::from_secs(1);
        assert_eq!(place(now, now, 480, 48_000.0), 479);
        assert_eq!(
            place(now - Duration::from_millis(5), now, 480, 48_000.0),
            240
        );
        assert_eq!(
            place(now - Duration::from_millis(50), now, 480, 48_000.0),
            0
        );
        assert_eq!(
            place(now + Duration::from_millis(5), now, 480, 48_000.0),
            479
        );
    }

    #[test]
    fn a_previewed_note_is_heard_at_its_tracks_volume_and_pan() {
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"a","instrument":"piano","volume":1},{"id":"b","instrument":"piano","volume":0.1},{"id":"c","instrument":"piano","volume":1,"pan":-1},{"id":"d","instrument":"drums","volume":0.1}]}"#).unwrap();
        let peaks = |track: usize, pitch: u8| {
            let (engine, mut audio) = Engine::pair(48_000, "test".into());
            engine
                .preview(&song.tracks[track], &song.sounds, pitch, 0.8, 0.35)
                .unwrap();
            let mut buffer = vec![0f32; 4_800 * 2];
            audio.fill(&mut buffer, 2);
            let peak = |c: usize| {
                buffer
                    .iter()
                    .skip(c)
                    .step_by(2)
                    .fold(0f32, |m, s| m.max(s.abs()))
            };
            (peak(0), peak(1))
        };
        let (full, _) = peaks(0, 60);
        let (quiet, _) = peaks(1, 60);
        assert!((quiet / full - 0.1).abs() < 0.01, "{quiet} {full}");
        let (left, right) = peaks(2, 60);
        assert!(left > 0.01 && right < 1e-6, "{left} {right}");
        let (drum, _) = peaks(3, 36);
        let loud = {
            let mut s = song.clone();
            s.tracks[3].volume = 1.0;
            let (engine, mut audio) = Engine::pair(48_000, "test".into());
            engine
                .preview(&s.tracks[3], &s.sounds, 36, 0.8, 0.35)
                .unwrap();
            let mut b = vec![0f32; 4_800 * 2];
            audio.fill(&mut b, 2);
            b.iter().step_by(2).fold(0f32, |m, x| m.max(x.abs()))
        };
        assert!((drum / loud - 0.1).abs() < 0.01, "{drum} {loud}");
    }

    #[test]
    fn the_shown_tracks_devices_report_the_level_between_them_while_playing() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":2,"tracks":[{"id":"keys","instrument":"lead","notes":[{"pitch":72,"start":0,"length":2,"velocity":1}],
            "fx":[{"id":"quiet","kind":"eq","low":-18,"mid":-18,"high":-18},{"id":"off","kind":"reverb","on":false},{"id":"eq1","kind":"eq","low":0,"mid":0,"high":0}]},
            {"id":"bass","instrument":"bass","notes":[{"pitch":36,"start":0,"length":2,"velocity":1}],"fx":[{"id":"b1","kind":"eq"}]}]}"#).unwrap();
        let mut buffer = vec![0f32; 960 * 2];
        engine.meter_chain(&song, Some("keys"));
        audio.fill(&mut buffer, 2);
        assert!(engine.position().levels.is_empty(), "stopped, nothing");
        engine.play(&song, Playing::default()).unwrap();
        audio.fill(&mut buffer, 2);
        let levels = engine.position().levels;
        let names: Vec<&str> = levels.iter().map(|(n, _)| n.as_str()).collect();
        // Coming in, then after each device that runs (one switched off is passed by), on the shown track only.
        assert_eq!(
            names,
            ["keys/@chain/@in", "keys/@chain/quiet", "keys/@chain/eq1"],
            "{levels:?}"
        );
        let level = |name: &str| levels.iter().find(|(n, _)| n == name).unwrap().1;
        assert!(level("keys/@chain/@in") > -30.0, "{levels:?}");
        assert!(
            level("keys/@chain/quiet") < level("keys/@chain/@in") - 6.0,
            "{levels:?}"
        );
        engine.meter_chain(&song, Some("bass"));
        audio.fill(&mut buffer, 2);
        let names: Vec<String> = engine
            .position()
            .levels
            .into_iter()
            .map(|(n, _)| n)
            .collect();
        assert_eq!(names, ["bass/@chain/@in", "bass/@chain/b1"]);
        engine.meter_chain(&song, None);
        audio.fill(&mut buffer, 2);
        assert!(engine.position().levels.is_empty());
    }

    #[test]
    fn the_effect_the_workbench_has_open_reports_each_parts_level_while_playing() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":2,"tracks":[{"id":"keys","instrument":"lead","notes":[{"pitch":72,"start":0,"length":2,"velocity":1}],
            "fx":[{"id":"eq1","kind":"eq","low":0,"mid":0,"high":-12},{"id":"verb","kind":"reverb","size":1,"damp":0.4,"mix":0}]}]}"#).unwrap();
        let mut buffer = vec![0f32; 960 * 2];
        engine.watch(&song, Some(("keys", "verb")));
        // Stopped, nothing is reported.
        audio.fill(&mut buffer, 2);
        assert!(engine.position().levels.is_empty());
        engine.play(&song, Playing::default()).unwrap();
        audio.fill(&mut buffer, 2);
        let levels = engine.position().levels;
        let names: Vec<&str> = levels.iter().map(|(n, _)| n.as_str()).collect();
        // The output's level is the effect's own; the rest are each part's.
        assert_eq!(names, ["keys/verb/in", "keys/verb/room", "keys/verb/mix"]);
        let level = |name: &str| levels.iter().find(|(n, _)| n == name).unwrap().1;
        assert!(level("keys/verb/in") > -30.0, "{levels:?}");
        // The mix is all dry, so it is the input's level.
        assert!(
            (level("keys/verb/mix") - level("keys/verb/in")).abs() < 0.5,
            "{levels:?}"
        );
        // Another effect, then none.
        engine.watch(&song, Some(("keys", "eq1")));
        audio.fill(&mut buffer, 2);
        let names: Vec<String> = engine
            .position()
            .levels
            .into_iter()
            .map(|(n, _)| n)
            .collect();
        assert_eq!(
            names,
            [
                "keys/eq1/in",
                "keys/eq1/low",
                "keys/eq1/mid",
                "keys/eq1/high"
            ]
        );
        engine.watch(&song, None);
        audio.fill(&mut buffer, 2);
        assert!(engine.position().levels.is_empty());
        // It carries on through a new play, and an effect not in the song reports nothing.
        engine.watch(&song, Some(("keys", "verb")));
        engine
            .play(
                &song,
                Playing {
                    from: 1.0,
                    ..Playing::default()
                },
            )
            .unwrap();
        audio.fill(&mut buffer, 2);
        assert_eq!(engine.position().levels.len(), 3);
        engine.watch(&song, Some(("keys", "nope")));
        audio.fill(&mut buffer, 2);
        assert!(engine.position().levels.is_empty());
    }

    #[test]
    fn an_armed_input_is_heard_and_recorded_while_the_song_plays() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let (mut feed, queue) = rtrb::RingBuffer::<f32>::new(48_000);
        let mut give = |frames: usize| {
            for _ in 0..frames {
                feed.push(0.5).unwrap();
                feed.push(0.5).unwrap();
            }
        };
        engine.send(Command::Input(Some((queue, 2)))).unwrap();
        let armed = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"v","kind":"audio","volume":0.5,"pan":0}]}"#).unwrap();
        engine.monitor(&[&armed.tracks[0]], 120.0).unwrap();
        // Stopped, the input is heard at the track's gains.
        let mut buffer = vec![0f32; 480 * 2];
        give(480);
        audio.fill(&mut buffer, 2);
        assert!(
            (buffer[0] - 0.25).abs() < 1e-6 && (buffer[1] - 0.25).abs() < 1e-6,
            "{:?}",
            &buffer[..2]
        );
        // Not playing, a take gets nothing and is removed.
        let dir = std::env::temp_dir().join(format!("mobius-engine-take-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let end = |engine: &Engine, audio: &mut AudioSide| {
            std::thread::scope(|s| {
                let ending = s.spawn(|| engine.end_take());
                let mut buffer = vec![0f32; 480 * 2];
                while !ending.is_finished() {
                    audio.fill(&mut buffer, 2);
                    std::thread::sleep(std::time::Duration::from_millis(1));
                }
                ending.join().unwrap().unwrap()
            })
        };
        engine.start_take(&dir.join("empty.wav")).unwrap();
        assert!(end(&engine, &mut audio).is_none());
        assert!(!dir.join("empty.wav").exists());
        // Played from beat 1, a take gets what comes in from that beat.
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":2,"tracks":[]}"#).unwrap();
        engine
            .play(
                &song,
                Playing {
                    from: 1.0,
                    ..Playing::default()
                },
            )
            .unwrap();
        engine.start_take(&dir.join("take.wav")).unwrap();
        for _ in 0..10 {
            give(480);
            audio.fill(&mut buffer, 2);
        }
        let take = end(&engine, &mut audio).unwrap();
        assert_eq!(take.beat, 1.0);
        assert!(!take.lost);
        assert!(take.written.frames >= 4800, "{take:?}");
        let sound = crate::wav::read(&std::fs::read(dir.join("take.wav")).unwrap()).unwrap();
        assert_eq!(&sound.left[..4800], &[0.5; 4800][..]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn several_armed_tracks_each_hear_and_record_their_own_input_channel() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        // A four-channel interface: each channel a level of its own.
        let (mut feed, queue) = rtrb::RingBuffer::<f32>::new(48_000 * 4);
        let levels = [0.1, 0.2, 0.3, 0.4];
        let mut give = |frames: usize| {
            for _ in 0..frames {
                for level in levels {
                    feed.push(level).unwrap();
                }
            }
        };
        engine.send(Command::Input(Some((queue, 4)))).unwrap();
        // Two tracks heard: one on channel 3 alone, one on the first two.
        let armed = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"a","kind":"audio","input":2,"volume":1,"pan":0},{"id":"b","kind":"audio","volume":1,"pan":0}]}"#).unwrap();
        engine
            .monitor(&[&armed.tracks[0], &armed.tracks[1]], 120.0)
            .unwrap();
        let mut buffer = vec![0f32; 480 * 2];
        give(480);
        audio.fill(&mut buffer, 2);
        assert!(
            (buffer[0] - 0.4).abs() < 1e-6 && (buffer[1] - 0.5).abs() < 1e-6,
            "{:?}",
            &buffer[..2]
        );
        let dir = std::env::temp_dir().join(format!("mobius-engine-takes-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":2,"tracks":[]}"#).unwrap();
        engine.play(&song, Playing::default()).unwrap();
        let (a, b) = (dir.join("a.wav"), dir.join("b.wav"));
        engine
            .start_takes(&[(Some(3), a.as_path()), (None, b.as_path())])
            .unwrap();
        assert!(
            engine.start_take(&dir.join("c.wav")).is_err(),
            "one set of takes at a time"
        );
        for _ in 0..10 {
            give(480);
            audio.fill(&mut buffer, 2);
        }
        let takes = std::thread::scope(|s| {
            let ending = s.spawn(|| engine.end_takes());
            while !ending.is_finished() {
                audio.fill(&mut buffer, 2);
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
            ending.join().unwrap().unwrap()
        });
        assert_eq!(takes.len(), 2);
        assert!(
            takes.iter().all(|t| t
                .as_ref()
                .is_some_and(|t| t.beat == 0.0 && t.written.frames >= 4800)),
            "{takes:?}"
        );
        let a = crate::wav::read(&std::fs::read(&a).unwrap()).unwrap();
        let b = crate::wav::read(&std::fs::read(&b).unwrap()).unwrap();
        assert!(
            a.left[..4800]
                .iter()
                .chain(&a.right[..4800])
                .all(|s| (s - 0.4).abs() < 1e-6),
            "{}",
            a.left[0]
        );
        assert!(
            b.left[..4800].iter().all(|s| (s - 0.1).abs() < 1e-6)
                && b.right[..4800].iter().all(|s| (s - 0.2).abs() < 1e-6)
        );
        assert_eq!(engine.end_takes().unwrap(), vec![]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_resampling_track_records_what_main_plays_with_no_input_open() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let mut song = Song::parse(r#"{"version":2,"tempo":120,"bars":2,"main":{"volume":1},"tracks":[{"id":"s","kind":"audio","volume":1,"pan":0,"clips":[{"id":"c","start":0,"length":8,"notes":[],"audio":{"file":"a.wav"}}]},{"id":"r","kind":"audio","resample":true,"volume":1,"pan":0}]}"#).unwrap();
        song.sounds.insert(
            "a.wav".into(),
            Arc::new(crate::wav::Sound {
                rate: 48_000.0,
                left: vec![0.5; 48_000],
                right: vec![0.25; 48_000],
            }),
        );
        assert_eq!(pick_of(&song, &song.tracks[1]), Ok(Some(RESAMPLE)));
        assert_eq!(pick_of(&song, &song.tracks[0]), Ok(None));
        let dir =
            std::env::temp_dir().join(format!("mobius-engine-resample-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("main.wav");
        engine.play(&song, Playing::default()).unwrap();
        engine
            .start_takes(&[(Some(RESAMPLE), file.as_path())])
            .unwrap();
        let mut buffer = vec![0f32; 480 * 2];
        let mut heard = Vec::new();
        for _ in 0..10 {
            audio.fill(&mut buffer, 2);
            heard.extend_from_slice(&buffer);
        }
        let takes = std::thread::scope(|s| {
            let ending = s.spawn(|| engine.end_takes());
            while !ending.is_finished() {
                audio.fill(&mut buffer, 2);
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
            ending.join().unwrap().unwrap()
        });
        let take = takes[0].as_ref().unwrap();
        // From the song's start, with no input latency taken off: what was heard, sample for sample.
        assert_eq!((take.beat, take.offset), (0.0, 0.0));
        let sound = crate::wav::read(&std::fs::read(&file).unwrap()).unwrap();
        assert!(sound.left.len() >= 4_800);
        let played: Vec<f32> = heard.chunks(2).map(|f| f[0]).collect();
        assert!(played[2_000] > 0.1, "{}", played[2_000]);
        assert_eq!(&sound.left[..4_800], &played[..4_800]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_track_records_another_tracks_sound_and_not_the_rest_of_the_song() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let clip = |file: &str| {
            format!(r#"[{{"id":"c","start":0,"length":8,"notes":[],"audio":{{"file":"{file}"}}}}]"#)
        };
        let mut song = Song::parse(&format!(r#"{{"version":2,"tempo":120,"bars":2,"main":{{"volume":1}},"tracks":[{{"id":"s","name":"Source","kind":"audio","volume":0.5,"pan":0,"clips":{}}},{{"id":"o","kind":"audio","volume":1,"pan":0,"clips":{}}},{{"id":"r","kind":"audio","audioFrom":"s","volume":1,"pan":0}}]}}"#, clip("a.wav"), clip("b.wav"))).unwrap();
        song.sounds.insert(
            "a.wav".into(),
            Arc::new(crate::wav::Sound {
                rate: 48_000.0,
                left: vec![0.6; 48_000],
                right: vec![0.6; 48_000],
            }),
        );
        song.sounds.insert(
            "b.wav".into(),
            Arc::new(crate::wav::Sound {
                rate: 48_000.0,
                left: vec![0.2; 48_000],
                right: vec![0.2; 48_000],
            }),
        );
        let pick = pick_of(&song, &song.tracks[2]);
        assert_eq!(pick, Ok(Some(FROM_TRACK)));
        // A track that isn't heard has nothing to record.
        let mut quiet = song.clone();
        quiet.tracks[0].muted = true;
        assert!(pick_of(&quiet, &quiet.tracks[2]).is_err_and(|e| e.contains("Source")));
        let dir =
            std::env::temp_dir().join(format!("mobius-engine-from-track-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("from.wav");
        engine.play(&song, Playing::default()).unwrap();
        engine
            .start_takes(&[(pick.unwrap(), file.as_path())])
            .unwrap();
        let mut buffer = vec![0f32; 480 * 2];
        for _ in 0..10 {
            audio.fill(&mut buffer, 2);
        }
        let takes = std::thread::scope(|s| {
            let ending = s.spawn(|| engine.end_takes());
            while !ending.is_finished() {
                audio.fill(&mut buffer, 2);
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
            ending.join().unwrap().unwrap()
        });
        let take = takes[0].as_ref().unwrap();
        assert_eq!((take.beat, take.offset), (0.0, 0.0));
        let sound = crate::wav::read(&std::fs::read(&file).unwrap()).unwrap();
        // Only the source, at its own volume (after a moment for its clip's fade in).
        let late = &sound.left[2_000..4_000];
        assert!(
            late.iter().all(|x| (x - 0.3).abs() < 0.02),
            "{:?}",
            &late[..4]
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_armed_track_is_heard_through_its_effects_stopped_and_playing() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let (mut feed, queue) = rtrb::RingBuffer::<f32>::new(48_000 * 2);
        let mut give = |frames: usize| {
            for _ in 0..frames * 2 {
                feed.push(0.8).unwrap();
            }
        };
        engine.send(Command::Input(Some((queue, 2)))).unwrap();
        // Its effect halves it; its volume halves it again.
        let half = r#"{"kind":"device","id":"half","device":{"parts":[{"id":"in","kind":"input"},{"id":"g","kind":"gain","gain":0.5},{"id":"out","kind":"output"}],"cables":[["in","g"],["g","out"]]}}"#;
        let song = Song::parse(&format!(r#"{{"version":2,"tempo":120,"bars":4,"main":{{"volume":1}},"tracks":[{{"id":"v","kind":"audio","volume":0.5,"pan":0,"fx":[{half}]}}]}}"#)).unwrap();
        engine.monitor(&[&song.tracks[0]], 120.0).unwrap();
        let mut buffer = vec![0f32; 480 * 2];
        give(480);
        audio.fill(&mut buffer, 2);
        assert!(
            buffer.iter().all(|s| (s - 0.2).abs() < 1e-5),
            "stopped: {:?}",
            &buffer[..2]
        );
        // Playing, it is heard in its track (one way, not twice), and its meter moves.
        engine.play(&song, Playing::default()).unwrap();
        for _ in 0..4 {
            give(480);
            audio.fill(&mut buffer, 2);
        }
        assert!(
            buffer.iter().all(|s| (s - 0.2).abs() < 1e-5),
            "playing: {:?}",
            &buffer[..2]
        );
        assert!(
            engine
                .position()
                .meters
                .iter()
                .any(|(id, db)| id == "v" && db[0] > -20.0),
            "{:?}",
            engine.position().meters
        );
    }

    #[test]
    fn keys_on_the_armed_track_are_heard_through_its_effects_stopped_and_playing() {
        let half = r#"{"kind":"device","id":"half","device":{"parts":[{"id":"in","kind":"input"},{"id":"g","kind":"gain","gain":0.5},{"id":"out","kind":"output"}],"cables":[["in","g"],["g","out"]]}}"#;
        let song = |fx: &str| {
            Song::parse(&format!(r#"{{"version":2,"tempo":120,"bars":4,"main":{{"volume":1}},"tracks":[{{"id":"k","instrument":"piano","volume":0.5,"pan":0,"fx":[{fx}]}}]}}"#)).unwrap()
        };
        // A key held for a tenth of a second, from an engine stopped or playing.
        let heard = |song: &Song, playing: bool| {
            let (engine, mut audio) = Engine::pair(48_000, "test".into());
            if playing {
                engine.play(song, Playing::default()).unwrap();
            }
            engine.arm(Some(&song.tracks[0]), &song.sounds);
            let mut block = vec![0f32; 480 * 2];
            audio.fill(&mut block, 2);
            engine.press(60, 1.0).unwrap();
            let mut out = Vec::new();
            for _ in 0..10 {
                audio.fill(&mut block, 2);
                out.extend_from_slice(&block);
            }
            out
        };
        let peak = |s: &[f32]| s.iter().fold(0f32, |p, x| p.max(x.abs()));
        let dry = heard(&song(""), false);
        let wet = heard(&song(half), false);
        assert!(peak(&dry) > 0.01, "the key sounds");
        assert!(
            (peak(&wet) / peak(&dry) - 0.5).abs() < 0.01,
            "stopped: {} of {}",
            peak(&wet),
            peak(&dry)
        );
        // Playing, it goes through its track (its volume once, its effects) as stopped.
        let playing = heard(&song(half), true);
        assert!(
            (peak(&playing) / peak(&wet) - 1.0).abs() < 0.05,
            "playing: {} against {}",
            peak(&playing),
            peak(&wet)
        );
    }

    #[test]
    fn a_key_on_a_sampler_track_plays_its_sound_until_lifted_and_a_pad_sample_rings_out() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let mut song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"s","kind":"sampler","sampler":{"file":"a.wav","loop":true},"sound":{"shape":0,"detune":0,"sub":0,"drive":0,"cutoff":12000,"resonance":0,"envAmount":0,"attack":0.001,"decay":0,"sustain":1,"release":0.05,"vibrato":0,"rate":5}},{"id":"d","instrument":"drums","pads":{"36":{"tune":0,"decay":1,"level":1,"pan":0,"sample":{"file":"a.wav","mode":"oneshot","end":0.05}}}}]}"#).unwrap();
        song.sounds.insert(
            "a.wav".into(),
            Arc::new(crate::wav::Sound {
                rate: 48_000.0,
                left: vec![0.5; 4_800],
                right: vec![0.5; 4_800],
            }),
        );
        engine.arm(Some(&song.tracks[0]), &song.sounds);
        // Arming a track that is not audio hears no input, and its keys still move its meter while stopped.
        engine.monitor(&[], 120.0).unwrap();
        engine.press(60, 1.0).unwrap();
        let mut block = vec![0f32; 480 * 2];
        // Held for half a second of a tenth-of-a-second sound: its loop keeps it going.
        for _ in 0..50 {
            audio.fill(&mut block, 2);
        }
        assert!(block.iter().all(|s| (s - 0.5).abs() < 0.01), "{}", block[0]);
        assert!(
            engine.position().meters.iter().any(|(id, _)| id == "s"),
            "{:?}",
            engine.position().meters
        );
        engine.lift(60).unwrap();
        for _ in 0..10 {
            audio.fill(&mut block, 2);
        }
        assert!(block.iter().all(|s| *s == 0.0));
        // The kick pad's sound plays its 50 ms through, though the key is lifted at once.
        engine.arm(Some(&song.tracks[1]), &song.sounds);
        engine.press(36, 1.0).unwrap();
        engine.lift(36).unwrap();
        // Pressed just now, it starts on the last frame of the next block made, and its 2,400 frames end in the one
        // after.
        audio.fill(&mut block, 2);
        let mut out = vec![0f32; 4_800 * 2];
        audio.fill(&mut out, 2);
        assert!(
            (out[2_300 * 2] - 0.5).abs() < 0.01 && out[2_400 * 2..].iter().all(|s| *s == 0.0),
            "{} {:?}",
            out[2_300 * 2],
            out.iter().rposition(|s| *s != 0.0)
        );
        // And previewed, as a note put on the roll is.
        engine
            .preview(&song.tracks[1], &song.sounds, 36, 1.0, 0.1)
            .unwrap();
        audio.fill(&mut out, 2);
        assert!((out[1_000 * 2] - 0.5).abs() < 0.01);
        // Through the song's Main level, as its notes are when it plays.
        song.main.volume = 0.5;
        engine.update(&song).unwrap();
        engine
            .preview(&song.tracks[1], &song.sounds, 36, 1.0, 0.1)
            .unwrap();
        audio.fill(&mut out, 2);
        assert!((out[1_000 * 2] - 0.25).abs() < 0.01, "{}", out[1_000 * 2]);
    }

    #[test]
    fn a_count_in_is_at_the_metronomes_level_and_notes_at_mains() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let mut song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"main":{"volume":0.1},"metronome":{"volume":0.4},"tracks":[]}"#).unwrap();
        engine.update(&song).unwrap();
        engine.count_in(120.0, Some(1)).unwrap();
        let mut out = vec![0f32; 4_800 * 2];
        audio.fill(&mut out, 2);
        let peak = out.iter().fold(0f32, |m, x| m.max(x.abs()));
        assert!((f64::from(peak) - 0.28 * 0.4).abs() < 0.01, "{peak}");
        song.metronome.volume = 0.0;
        engine.update(&song).unwrap();
        engine.count_in(120.0, Some(1)).unwrap();
        audio.fill(&mut out, 2);
        assert!(out.iter().all(|x| *x == 0.0));
    }

    #[test]
    fn a_meter_holds_a_short_hit_between_reports_and_falls_back() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let mut song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"s","kind":"sampler","sampler":{"file":"a.wav","mode":"oneshot"}}]}"#).unwrap();
        song.sounds.insert(
            "a.wav".into(),
            Arc::new(crate::wav::Sound {
                rate: 48_000.0,
                left: vec![0.5; 480],
                right: vec![0.5; 480],
            }),
        );
        engine
            .preview(&song.tracks[0], &song.sounds, 60, 1.0, 0.01)
            .unwrap();
        // A 10 ms hit, then 30 ms of nothing in 10 ms blocks before the position is read.
        let mut block = vec![0f32; 480 * 2];
        for _ in 0..4 {
            audio.fill(&mut block, 2);
        }
        let main = |p: &Position| {
            p.meters
                .iter()
                .find(|(id, _)| id == "master")
                .map(|(_, m)| m[0])
        };
        let read = main(&engine.position()).unwrap();
        // 0.5 is about -6 dB: still within a dB of it, though it ended 30 ms ago.
        assert!((read + 6.02).abs() < 1.0, "{read}");
        // A second on, it has fallen away.
        for _ in 0..100 {
            audio.fill(&mut block, 2);
        }
        assert!(main(&engine.position()).is_none_or(|m| m < -20.0));
    }
}
