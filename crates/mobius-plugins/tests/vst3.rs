#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
//! End to end for VST3: the test plug-ins in test-vst3/ (one effect, one instrument), packed as a real `.vst3`
//! bundle and hosted by this program through mobius-plugin-link, exactly as CLAP plug-ins are. Covered: scanning a
//! bundle with two plug-ins in it, audio with a sample-timed parameter change, the delay a plug-in reports, state
//! save and restore, and an instrument playing the notes it is sent.

use mobius_plugin_link::{scan_all, scan_file, Event, Transport, Found, Outcome, Plugin};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

const RATE: f64 = 48_000.0;

fn program() -> &'static Path {
    Path::new(env!("CARGO_BIN_EXE_mobius-plugins"))
}

/// Builds test-vst3 once and packs it as `Mobius Test.vst3/Contents/<arch>/Mobius Test.<so|vst3>`.
fn bundle() -> &'static Path {
    static PATH: OnceLock<PathBuf> = OnceLock::new();
    PATH.get_or_init(|| {
        let status = std::process::Command::new(env!("CARGO"))
            .args(["build", "-q", "-p", "mobius-test-vst3"])
            .current_dir(env!("CARGO_MANIFEST_DIR"))
            .status()
            .expect("cargo runs");
        assert!(status.success(), "mobius-test-vst3 builds");
        let dir = program().parent().expect("the program is in a target folder");
        let built = dir.join(format!("{}mobius_test_vst3{}", std::env::consts::DLL_PREFIX, std::env::consts::DLL_SUFFIX));
        let (arch, ext) = if cfg!(windows) { ("x86_64-win", "vst3") } else { (if cfg!(target_arch = "aarch64") { "aarch64-linux" } else { "x86_64-linux" }, "so") };
        let bundle = dir.join("test-vst3").join("Mobius Test.vst3");
        let inner = bundle.join("Contents").join(arch);
        std::fs::create_dir_all(&inner).expect("a folder for it");
        std::fs::copy(built, inner.join(format!("Mobius Test.{ext}"))).expect("the test plug-in was built");
        bundle
    })
}

fn found() -> &'static [Found] {
    static FOUND: OnceLock<Vec<Found>> = OnceLock::new();
    FOUND.get_or_init(|| scan_file(program(), bundle(), Duration::from_secs(20)).expect("it scans"))
}

fn id_of(name: &str) -> String {
    found().iter().find(|f| f.name == name).map(|f| f.id.clone()).unwrap_or_else(|| panic!("{name} is in the bundle"))
}

fn start(name: &str) -> Plugin {
    Plugin::start(program(), bundle(), &id_of(name), RATE, 256).expect("the test plug-in starts")
}

fn run(audio: &mut mobius_plugin_link::Audio, input: f32, frames: usize, events: &[Event]) -> (Outcome, Vec<f32>, Vec<f32>) {
    let inp = vec![input; frames];
    let (mut left, mut right) = (vec![9.0; frames], vec![9.0; frames]);
    let outcome = audio.process([&inp, &inp], [&mut left, &mut right], events, true);
    (outcome, left, right)
}

#[test]
fn both_plugins_in_a_bundle_are_found_with_their_kind() {
    let gain = found().iter().find(|f| f.name == "Mobius Test Gain").expect("the effect");
    let tone = found().iter().find(|f| f.name == "Mobius Test Tone").expect("the instrument");
    assert_eq!(found().len(), 2);
    assert_eq!(gain.vendor, "Mobius");
    assert_eq!(gain.id.len(), 32, "a class id in hex: {}", gain.id);
    assert!(gain.features.iter().any(|f| f == "audio-effect"), "{:?}", gain.features);
    assert!(gain.features.iter().any(|f| f == "vst3"));
    assert!(tone.features.iter().any(|f| f == "instrument"), "{:?}", tone.features);

    // A folder scan finds the bundle whole, as one file.
    let folder = bundle().parent().unwrap().to_path_buf();
    let all = scan_all(program(), &[folder], &[], Duration::from_secs(20));
    assert_eq!(all.len(), 1, "one bundle, not its insides");
    assert!(all[0].error.is_none() && all[0].plugins.len() == 2);
}

#[test]
fn audio_goes_through_and_a_parameter_lands_on_its_sample() {
    let mut plugin = start("Mobius Test Gain");
    assert_eq!(plugin.hello.name, "Mobius Test Gain");
    assert_eq!(plugin.hello.latency, 32, "the delay it reports");
    let volume = plugin.hello.params.iter().find(|p| p.name.starts_with("Volume")).expect("its Volume");
    assert_eq!(volume.id, 0);
    assert!((volume.default - 0.5).abs() < 1e-9);
    assert!(volume.automatable);
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);

    let (outcome, left, right) = run(&mut audio, 0.5, 128, &[]);
    assert_eq!(outcome, Outcome::Done);
    assert!(left.iter().chain(&right).all(|&s| (s - 0.5).abs() < 1e-6), "Volume starts at half, which leaves it as it is");

    let (outcome, left, _) = run(&mut audio, 0.5, 128, &[Event::Param { time: 64, id: 0, value: 0.25 }]);
    assert_eq!(outcome, Outcome::Done);
    assert!((left[63] - 0.5).abs() < 1e-6, "before the change: {}", left[63]);
    assert!((left[64] - 0.25).abs() < 1e-6, "from the change on: {}", left[64]);
}

#[test]
fn state_is_saved_and_restored() {
    let mut plugin = start("Mobius Test Gain");
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);
    run(&mut audio, 1.0, 32, &[Event::Param { time: 0, id: 0, value: 0.125 }]);
    let state = plugin.save().expect("it saves");
    assert!(!state.is_empty());

    let mut other = start("Mobius Test Gain");
    let mut other_audio = other.take_audio().unwrap();
    other_audio.wait = Duration::from_secs(2);
    other.load(&state).expect("it loads");
    let (_, left, _) = run(&mut other_audio, 1.0, 32, &[]);
    assert!((left[0] - 0.25).abs() < 1e-6, "restored Volume: {}", left[0]);
}

#[cfg(windows)]
#[test]
fn its_own_window_opens_and_a_knob_turned_in_it_reaches_the_host() {
    use mobius_plugin_link::Note;
    let mut plugin = start("Mobius Test Gain");
    let (tx, notes) = std::sync::mpsc::channel();
    plugin.listen(move |note| {
        let _ = tx.send(note);
    });
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);
    plugin.show("Mobius Test Gain").expect("its window opens");
    // Put in Mobius's window, the test view turns Volume to 0.125, as a person turning its knob would.
    let note = notes.recv_timeout(Duration::from_secs(5)).expect("the change is told");
    assert_eq!(note, Note::Param { id: 0, value: 0.125 });
    let (outcome, left, _) = run(&mut audio, 1.0, 64, &[]);
    assert_eq!(outcome, Outcome::Done);
    assert!((left[0] - 0.25).abs() < 1e-6, "Volume from the window: {}", left[0]);
    plugin.show("Mobius Test Gain").expect("it comes to the front");
    plugin.hide().expect("it closes");
    plugin.show("Mobius Test Gain").expect("it opens again");
    plugin.hide().expect("it closes again");
}

#[cfg(not(windows))]
#[test]
fn its_own_window_opens_on_windows_only_for_now() {
    let mut plugin = start("Mobius Test Gain");
    let err = plugin.show("Mobius Test Gain").expect_err("not here yet");
    assert!(err.contains("on Windows"), "{err}");
}

#[test]
fn an_instrument_without_a_window_says_so() {
    let mut plugin = start("Mobius Test Tone");
    let err = plugin.show("Mobius Test Tone").expect_err("it has no window");
    assert!(err.contains("no window"), "{err}");
}

#[test]
fn an_instrument_plays_the_notes_it_is_sent() {
    let mut plugin = start("Mobius Test Tone");
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);
    let (outcome, left, _) = run(&mut audio, 0.0, 128, &[]);
    assert_eq!(outcome, Outcome::Done);
    assert!(left.iter().all(|&s| s == 0.0), "silent with no notes");
    let on = Event::NoteOn { time: 64, channel: 0, key: 69, velocity: 0.75 };
    let (_, left, right) = run(&mut audio, 0.0, 128, &[on]);
    assert!(left[..64].iter().all(|&s| s == 0.0), "the note starts on its sample");
    assert!(left[64..].iter().all(|&s| (s - 0.75).abs() < 1e-6), "{}", left[64]);
    assert_eq!(left, right);
    let off = Event::NoteOff { time: 0, channel: 0, key: 69, velocity: 0.0 };
    let (_, left, _) = run(&mut audio, 0.0, 128, &[off]);
    assert!(left.iter().all(|&s| s == 0.0), "the note off ends it");
}

#[test]
fn a_held_notes_pressure_and_tuning_reach_it_by_its_note_id() {
    use mobius_plugin_link::Expressing;
    let mut plugin = start("Mobius Test Tone");
    let mut audio = plugin.take_audio().unwrap();
    audio.wait = Duration::from_secs(2);
    let on = Event::NoteOn { time: 0, channel: 0, key: 60, velocity: 0.75 };
    let (_, left, _) = run(&mut audio, 0.0, 64, &[on]);
    assert!((left[0] - 0.75).abs() < 1e-6);
    // Pressure, as polyphonic pressure, sets the level from its sample.
    let pressed = Event::Expression { time: 32, channel: 0, key: 60, what: Expressing::Pressure, value: 0.25 };
    let (_, left, right) = run(&mut audio, 0.0, 64, &[pressed]);
    assert!((left[0] - 0.75).abs() < 1e-6 && (left[40] - 0.25).abs() < 1e-6, "{} {}", left[0], left[40]);
    assert_eq!(left, right);
    // Tuning, as a note expression over ±120 semitones: +12 is 0.55.
    let tuned = Event::Expression { time: 0, channel: 0, key: 60, what: Expressing::Tuning, value: 12.0 };
    let (_, _, right) = run(&mut audio, 0.0, 64, &[tuned]);
    assert!((right[0] - 0.55).abs() < 1e-6, "{}", right[0]);
    // Another key's expression is not this note's.
    let other = Event::Expression { time: 0, channel: 0, key: 61, what: Expressing::Pressure, value: 0.9 };
    let (_, left, _) = run(&mut audio, 0.0, 64, &[other]);
    assert!((left[0] - 0.25).abs() < 1e-6);
}

#[test]
fn an_instrument_is_told_the_songs_tempo_and_beat() {
    let mut plugin = start("Mobius Test Tone");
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
