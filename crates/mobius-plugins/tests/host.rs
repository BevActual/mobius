#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
//! End to end: the test plug-ins (test-plugin/, test-synth/) hosted by this program through mobius-plugin-link, as the engine will
//! host every plug-in. Covered: scanning, processing with sample-timed parameter changes, state save and restore, a
//! crash (the caller plays on, and the device reads as stopped) and a slow block (silence, not a stall).

use mobius_plugin_link::{scan_all, scan_file, Event, Transport, Note, Outcome, Plugin};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

const ID: &str = "com.mobiusworkspace.test-gain";
const RATE: f64 = 48_000.0;

fn program() -> &'static Path {
    Path::new(env!("CARGO_BIN_EXE_mobius-plugins"))
}

/// Builds test plug-in crate `package` and copies its library to `<file>.clap` in a folder of its own.
fn built(package: &str, file: &str) -> PathBuf {
    let status = std::process::Command::new(env!("CARGO"))
        .args(["build", "-q", "-p", package])
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .status()
        .expect("cargo runs");
    assert!(status.success(), "{package} builds");
    let dir = program().parent().expect("the program is in a target folder");
    let name = format!("{}{}{}", std::env::consts::DLL_PREFIX, package.replace('-', "_"), std::env::consts::DLL_SUFFIX);
    let folder = dir.join("test-clap");
    std::fs::create_dir_all(&folder).expect("a folder for it");
    let clap = folder.join(format!("{file}.clap"));
    std::fs::copy(dir.join(name), &clap).expect("the test plug-in was built");
    clap
}

/// The test effect, built once.
fn test_plugin() -> &'static Path {
    static PATH: OnceLock<PathBuf> = OnceLock::new();
    PATH.get_or_init(|| built("mobius-test-plugin", "Mobius Test Gain"))
}

/// The test instrument, built once.
fn test_synth() -> &'static Path {
    static PATH: OnceLock<PathBuf> = OnceLock::new();
    PATH.get_or_init(|| built("mobius-test-synth", "Mobius Test Synth"))
}

fn start() -> Plugin {
    Plugin::start(program(), test_plugin(), ID, RATE, 256).expect("the test plug-in starts")
}

fn run(audio: &mut mobius_plugin_link::Audio, input: f32, frames: usize, events: &[Event]) -> (Outcome, Vec<f32>, Vec<f32>) {
    let inp = vec![input; frames];
    let (mut left, mut right) = (vec![9.0; frames], vec![9.0; frames]);
    let outcome = audio.process([&inp, &inp], [&mut left, &mut right], events, true);
    (outcome, left, right)
}

#[test]
fn the_test_plugin_is_found_with_its_name_and_maker() {
    let found = scan_file(program(), test_plugin(), Duration::from_secs(20)).expect("it scans");
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].id, ID);
    assert_eq!(found[0].name, "Mobius Test Gain");
    assert_eq!(found[0].vendor, "Mobius");
    assert!(found[0].features.iter().any(|f| f == "audio-effect"));

    let folder = test_plugin().parent().unwrap().to_path_buf();
    let all = scan_all(program(), &[folder], &[], Duration::from_secs(20));
    assert!(all.iter().any(|s| s.error.is_none() && s.plugins.iter().any(|p| p.id == ID)));
}

#[test]
fn a_file_that_is_not_a_plugin_is_named_and_skipped() {
    let dir = std::env::temp_dir().join(format!("mobius-not-a-plugin-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("Broken.clap");
    std::fs::write(&file, b"not a library").unwrap();
    assert!(scan_file(program(), &file, Duration::from_secs(20)).is_err());
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn audio_goes_through_and_parameters_land_on_their_sample() {
    let mut plugin = start();
    assert_eq!(plugin.hello.name, "Mobius Test Gain");
    let names: Vec<_> = plugin.hello.params.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, ["Volume", "Misbehave"]);
    assert_eq!(plugin.hello.latency, 0);
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);

    let (outcome, left, right) = run(&mut audio, 0.5, 128, &[]);
    assert_eq!(outcome, Outcome::Done);
    assert!(left.iter().chain(&right).all(|&s| (s - 0.5).abs() < 1e-6), "Volume starts at 1");

    let (outcome, left, _) = run(&mut audio, 0.5, 128, &[Event::Param { time: 64, id: 1, value: 0.5 }]);
    assert_eq!(outcome, Outcome::Done);
    assert!((left[63] - 0.5).abs() < 1e-6, "before the change: {}", left[63]);
    assert!((left[64] - 0.25).abs() < 1e-6, "from the change on: {}", left[64]);
}

#[test]
fn state_is_saved_and_restored() {
    let mut plugin = start();
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);
    run(&mut audio, 1.0, 32, &[Event::Param { time: 0, id: 1, value: 0.25 }]);
    let state = plugin.save().expect("it saves");
    assert!(!state.is_empty());

    let mut other = start();
    let mut other_audio = other.take_audio().unwrap();
    other_audio.wait = Duration::from_secs(2);
    other.load(&state).expect("it loads");
    let (_, left, _) = run(&mut other_audio, 1.0, 32, &[]);
    assert!((left[0] - 0.25).abs() < 1e-6, "restored Volume: {}", left[0]);
}

#[test]
fn the_plugins_own_window_opens_and_a_knob_turned_in_it_reaches_the_host() {
    let mut plugin = start();
    let (tx, notes) = std::sync::mpsc::channel();
    plugin.listen(move |note| {
        let _ = tx.send(note);
    });
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);
    plugin.show("Mobius Test Gain").expect("its window opens");
    // Opening the test plug-in's window turns its Volume to 25 %, as a person turning its own knob would. It is told
    // with no block sent (the song stopped), through the flush the plug-in asks for.
    let note = notes.recv_timeout(Duration::from_secs(5)).expect("the change is told");
    assert_eq!(note, Note::Param { id: 1, value: 0.25 });
    let (outcome, left, _) = run(&mut audio, 1.0, 64, &[]);
    assert_eq!(outcome, Outcome::Done);
    assert!((left[0] - 0.25).abs() < 1e-6, "Volume from the window: {}", left[0]);
    // Showing it again brings it to the front; hiding closes it, and it opens again.
    plugin.show("Mobius Test Gain").expect("it comes to the front");
    plugin.hide().expect("it closes");
    plugin.show("Mobius Test Gain").expect("it opens again");
    plugin.hide().expect("it closes again");
    // The window's change is the plug-in's own state too.
    let state = plugin.save().expect("it saves");
    let mut other = start();
    let mut other_audio = other.take_audio().unwrap();
    other_audio.wait = Duration::from_secs(2);
    other.load(&state).expect("it loads");
    let (_, left, _) = run(&mut other_audio, 1.0, 32, &[]);
    assert!((left[0] - 0.25).abs() < 1e-6, "restored Volume: {}", left[0]);
}

#[test]
fn a_plugin_without_a_window_says_so() {
    let mut synth = Plugin::start(program(), test_synth(), "com.mobiusworkspace.test-synth", RATE, 256).expect("the synth starts");
    let err = synth.show("Synth").expect_err("it has no window");
    assert!(err.contains("no window"), "{err}");
}

#[test]
fn a_crash_stops_one_device_and_the_caller_plays_on() {
    let mut plugin = start();
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_millis(500);
    let (outcome, left, _) = run(&mut audio, 0.5, 64, &[Event::Param { time: 0, id: 2, value: 1.0 }]);
    assert_ne!(outcome, Outcome::Done);
    assert!(left.iter().all(|&s| (s - 0.5).abs() < 1e-6), "an effect passes the dry signal");

    let until = Instant::now() + Duration::from_secs(5);
    while plugin.running() && Instant::now() < until {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(!plugin.running(), "the program has ended");
    let started = Instant::now();
    let (outcome, _, _) = run(&mut audio, 0.5, 64, &[]);
    assert_eq!(outcome, Outcome::Stopped);
    assert!(started.elapsed() < Duration::from_millis(50), "a stopped device costs nothing");
    assert!(plugin.save().is_err());
}

#[test]
fn a_slow_block_becomes_silence_not_a_stall() {
    let mut plugin = start();
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_millis(20);
    let inp = vec![0.5f32; 64];
    let (mut left, mut right) = (vec![9.0f32; 64], vec![9.0f32; 64]);
    let started = Instant::now();
    let outcome = audio.process([&inp, &inp], [&mut left, &mut right], &[Event::Param { time: 0, id: 2, value: 2.0 }], false);
    assert_eq!(outcome, Outcome::Late);
    assert!(started.elapsed() < Duration::from_millis(150), "the wait is bounded: {:?}", started.elapsed());
    assert!(left.iter().chain(&right).all(|&s| s == 0.0), "an instrument goes silent");

    // While the slow block is still out, the next one is skipped at once rather than waited for.
    let started = Instant::now();
    let (outcome, _, _) = run(&mut audio, 0.5, 64, &[]);
    assert_eq!(outcome, Outcome::Late);
    assert!(started.elapsed() < Duration::from_millis(5));
    assert!(plugin.late_blocks() >= 2);
    assert!(plugin.running(), "slow is not stopped");
}

#[test]
fn an_instrument_plays_the_notes_it_is_sent_and_stops_on_their_note_offs() {
    let found = scan_file(program(), test_synth(), Duration::from_secs(20)).expect("it scans");
    assert!(found[0].features.iter().any(|f| f == "instrument"));
    let mut plugin = Plugin::start(program(), test_synth(), "com.mobiusworkspace.test-synth", RATE, 256).expect("the test synth starts");
    let mut audio = plugin.take_audio().unwrap();
    let (outcome, left, _) = run(&mut audio, 0.0, 128, &[]);
    assert_eq!(outcome, Outcome::Done);
    assert!(left.iter().all(|&s| s == 0.0), "silent with no notes");
    let on = Event::NoteOn { time: 64, channel: 0, key: 69, velocity: 1.0 };
    let (_, left, right) = run(&mut audio, 0.0, 128, &[on]);
    assert!(left[..64].iter().all(|&s| s == 0.0), "the note starts on its sample");
    assert!(left[64..].iter().any(|&s| s.abs() > 0.01));
    assert_eq!(left, right);
    let off = Event::NoteOff { time: 0, channel: 0, key: 69, velocity: 0.0 };
    let (_, left, _) = run(&mut audio, 0.0, 128, &[off]);
    assert!(left.iter().all(|&s| s == 0.0), "the note off ends it");
}

#[test]
fn a_held_notes_tuning_and_pressure_reach_it_as_note_expressions() {
    use mobius_plugin_link::Expressing;
    let mut plugin = Plugin::start(program(), test_synth(), "com.mobiusworkspace.test-synth", RATE, 256).expect("the test synth starts");
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);
    // Sign changes over ten blocks: about twice the frequency times the time.
    let crossings = |audio: &mut mobius_plugin_link::Audio, first: &[Event]| {
        let (mut count, mut last, mut peak) = (0, 0.0f32, 0.0f32);
        for k in 0..10 {
            let (_, left, _) = run(audio, 0.0, 256, if k == 0 { first } else { &[] });
            for s in left {
                if s != 0.0 && last != 0.0 && (s > 0.0) != (last > 0.0) {
                    count += 1;
                }
                if s != 0.0 {
                    last = s;
                }
                peak = peak.max(s.abs());
            }
        }
        (count, peak)
    };
    let on = Event::NoteOn { time: 0, channel: 0, key: 69, velocity: 1.0 };
    let (at_440, loud) = crossings(&mut audio, &[on]);
    assert!((45..=49).contains(&at_440), "440 Hz: {at_440}");
    let up = Event::Expression { time: 0, channel: 0, key: 69, what: Expressing::Tuning, value: 12.0 };
    let (at_880, _) = crossings(&mut audio, &[up]);
    assert!((92..=97).contains(&at_880), "an octave up: {at_880}");
    let soft = Event::Expression { time: 0, channel: 0, key: 69, what: Expressing::Pressure, value: 0.25 };
    let (_, quiet) = crossings(&mut audio, &[soft]);
    assert!((quiet / loud - 0.25).abs() < 0.02, "{quiet} {loud}");
}

#[test]
fn an_instrument_is_told_the_songs_tempo_and_beat() {
    let mut plugin = Plugin::start(program(), test_synth(), "com.mobiusworkspace.test-synth", RATE, 256).expect("the test synth starts");
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);
    audio.set_transport(Some(Transport { tempo: 132.0, beat: 9.5, playing: true, signature: (3, 4) }));
    let (_, left, right) = run(&mut audio, 0.0, 64, &[]);
    assert!((left[0] - 0.0095).abs() < 1e-6, "the beat: {}", left[0] * 1000.0);
    assert!((right[0] - 0.132).abs() < 1e-6, "the tempo: {}", right[0] * 1000.0);
    // Stopped, it is told so.
    audio.set_transport(Some(Transport { tempo: 132.0, beat: 9.5, playing: false, signature: (3, 4) }));
    let (_, left, _) = run(&mut audio, 0.0, 64, &[]);
    assert!(left.iter().all(|&s| s == 0.0));
}
