//! MIDI keyboards in: each one the computer has, and the notes of the one listened to, played on the armed track; its
//! knobs, faders and buttons (control changes) are passed on for the window's MIDI map.
//!
//! A note comes in on the MIDI driver's own thread. There it is made into a voice (or a drum hit) and handed to the
//! audio thread with the moment it arrived, so the audio thread only places it: see [`crate::engine::Engine::listen`].
//! On Windows through its MIDI driver (WinMM) and on macOS through Core MIDI; elsewhere there are no keyboards yet.

/// What a MIDI message asks for, with the channel (0 to 15) it came on: a key pressed (pitch, velocity 0 to 1) or
/// lifted, a control moved (controller number, value 0 to 127), the pitch wheel (-1 to 1, 0 at rest), the channel's
/// pressure (0 to 1), or one key's own pressure (polyphonic aftertouch). Anything else is ignored.
///
/// An MPE keyboard (MIDI Polyphonic Expression) plays each note on a channel of its own, so the wheel, the pressure and
/// controller 74 (slide, a finger moving up or down the key) on that channel are the note's own.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Message {
    Press(u8, u8, f64),
    Lift(u8, u8),
    Control(u8, u8, u8),
    Bend(u8, f64),
    Pressure(u8, f64),
    KeyPressure(u8, u8, f64),
}

/// The controller an MPE keyboard sends slide on.
pub const SLIDE: u8 = 74;

/// Reads a MIDI message on any channel. A note on at velocity 0 is a note off, as keyboards send them.
#[must_use]
pub fn message(bytes: &[u8]) -> Option<Message> {
    let (&status, rest) = bytes.split_first()?;
    let channel = status & 0x0F;
    let byte = |i: usize| rest.get(i).map(|b| b & 0x7F);
    match status & 0xF0 {
        0xD0 => Some(Message::Pressure(channel, f64::from(byte(0)?) / 127.0)),
        kind => {
            let (a, b) = (byte(0)?, byte(1)?);
            match kind {
                0x90 if b > 0 => Some(Message::Press(channel, a, f64::from(b) / 127.0)),
                0x80 | 0x90 => Some(Message::Lift(channel, a)),
                0xA0 => Some(Message::KeyPressure(channel, a, f64::from(b) / 127.0)),
                0xB0 => Some(Message::Control(channel, a, b)),
                // 14 bits, low then high, 8192 at rest.
                0xE0 => Some(Message::Bend(
                    channel,
                    ((f64::from((u16::from(b) << 7) | u16::from(a))) - 8192.0) / 8192.0,
                )),
                _ => None,
            }
        }
    }
}

/// Plays what a keyboard sent, arriving `at`, through `keys`.
pub(crate) fn play(keys: &crate::engine::Keys, bytes: &[u8], at: std::time::Instant) {
    // A note the engine has no room for is dropped: the next one has room again.
    let _ = match message(bytes) {
        Some(Message::Press(channel, pitch, velocity)) => {
            keys.noted(pitch, velocity);
            keys.press_on(channel, pitch, velocity, at)
        }
        Some(Message::Lift(_, pitch)) => {
            keys.noted(pitch, 0.0);
            keys.lift(pitch, at)
        }
        Some(Message::Control(channel, number, value)) => {
            keys.control(channel, number, value);
            if number == SLIDE {
                keys.express(crate::engine::Moved::Slide(
                    channel,
                    f64::from(value) / 127.0,
                ))
            } else {
                Ok(())
            }
        }
        Some(Message::Bend(channel, bend)) => {
            keys.express(crate::engine::Moved::Bend(channel, bend))
        }
        Some(Message::Pressure(channel, pressure)) => {
            keys.express(crate::engine::Moved::Pressure(channel, pressure))
        }
        Some(Message::KeyPressure(_, pitch, pressure)) => {
            keys.express(crate::engine::Moved::KeyPressure(pitch, pressure))
        }
        None => Ok(()),
    };
}

pub use device::{Input, inputs};

#[cfg(any(windows, target_os = "macos"))]
mod device {
    use crate::engine::Keys;

    /// The name of each MIDI keyboard (input) the computer has.
    #[must_use]
    pub fn inputs() -> Vec<String> {
        let Ok(midi) = midir::MidiInput::new("Mobius") else {
            return Vec::new();
        };
        midi.ports()
            .iter()
            .filter_map(|p| midi.port_name(p).ok())
            .collect()
    }

    /// A keyboard being listened to, until this is dropped.
    pub struct Input {
        name: String,
        _connection: midir::MidiInputConnection<()>,
    }

    impl Input {
        pub(crate) fn open(name: &str, keys: Keys) -> Result<Input, String> {
            let mut midi = midir::MidiInput::new("Mobius")
                .map_err(|e| format!("MIDI could not start: {e}"))?;
            midi.ignore(midir::Ignore::All);
            let port = midi
                .ports()
                .into_iter()
                .find(|p| midi.port_name(p).is_ok_and(|n| n == name))
                .ok_or_else(|| format!("No MIDI keyboard called \"{name}\"."))?;
            let connection = midi
                .connect(
                    &port,
                    "mobius-midi-in",
                    move |_, bytes, ()| super::play(&keys, bytes, std::time::Instant::now()),
                    (),
                )
                .map_err(|e| format!("{name} could not be opened: {e}"))?;
            Ok(Input {
                name: name.to_owned(),
                _connection: connection,
            })
        }

        #[must_use]
        pub fn name(&self) -> &str {
            &self.name
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod device {
    use crate::engine::Keys;

    /// No keyboards here yet.
    #[must_use]
    pub fn inputs() -> Vec<String> {
        Vec::new()
    }

    pub struct Input {
        name: String,
    }

    impl Input {
        pub(crate) fn open(name: &str, _keys: Keys) -> Result<Input, String> {
            Err(format!(
                "MIDI keyboards are heard on Windows and macOS only for now ({name})."
            ))
        }

        #[must_use]
        pub fn name(&self) -> &str {
            &self.name
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::engine::Engine;
    use crate::song::Song;
    use std::time::{Duration, Instant};

    #[test]
    fn notes_on_and_off_are_read_on_any_channel_and_velocity_0_lifts() {
        assert_eq!(message(&[0x90, 60, 127]), Some(Message::Press(0, 60, 1.0)));
        assert_eq!(message(&[0x9F, 61, 0]), Some(Message::Lift(15, 61)));
        assert_eq!(message(&[0x83, 62, 40]), Some(Message::Lift(3, 62)));
        assert_eq!(
            message(&[0xB3, 74, 127]),
            Some(Message::Control(3, 74, 127))
        );
        assert_eq!(message(&[0x90, 60]), None);
        assert_eq!(message(&[0xC0, 5]), None);
    }

    #[test]
    fn the_wheel_and_pressure_are_read_with_their_channel() {
        assert_eq!(message(&[0xE0, 0, 64]), Some(Message::Bend(0, 0.0)));
        assert_eq!(message(&[0xE2, 0, 0]), Some(Message::Bend(2, -1.0)));
        let up = match message(&[0xE1, 127, 127]) {
            Some(Message::Bend(1, up)) => up,
            other => unreachable!("{other:?}"),
        };
        assert!((up - 1.0).abs() < 1e-3);
        assert_eq!(message(&[0xD4, 127]), Some(Message::Pressure(4, 1.0)));
        assert_eq!(
            message(&[0xA0, 60, 0]),
            Some(Message::KeyPressure(0, 60, 0.0))
        );
    }

    #[test]
    fn each_note_played_is_passed_on_for_capture() {
        let engine = Engine::silent();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let into = seen.clone();
        engine.on_note(std::sync::Arc::new(move |p, v| {
            into.lock().unwrap().push((p, v))
        }));
        engine.keyboard(&[0x90, 60, 127]);
        engine.keyboard(&[0x80, 60, 0]);
        engine.keyboard(&[0xB0, 7, 1]);
        assert_eq!(*seen.lock().unwrap(), vec![(60, 1.0), (60, 0.0)]);
    }

    #[test]
    fn a_control_change_is_passed_on_and_plays_nothing() {
        let engine = Engine::silent();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let into = seen.clone();
        engine.on_control(std::sync::Arc::new(move |c, n, v| {
            into.lock().unwrap().push((c, n, v))
        }));
        play(&engine.keys(), &[0xB1, 7, 100], Instant::now());
        engine.control(0, 74, 12);
        assert_eq!(*seen.lock().unwrap(), [(1, 7, 100), (0, 74, 12)]);
    }

    /// Where a run of samples first gets louder than `level`.
    fn onset(samples: &[f32], level: f32) -> Option<usize> {
        samples.iter().position(|s| s.abs() > level)
    }

    #[test]
    fn played_notes_from_a_keyboard_land_a_block_late_to_the_sample_and_release_when_lifted() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"k","instrument":"bass","sound":{"shape":0,"detune":0,"sub":0,"drive":0,"cutoff":12000,"resonance":0,"envAmount":0,"attack":0.001,"decay":0.3,"sustain":1,"release":0.2,"vibrato":0,"rate":5}}]}"#).unwrap();
        engine.arm(Some(&song.tracks[0]), &song.sounds);
        let keys = engine.keys();
        // Blocks of 10 ms, as a sound output asks for them; a note on comes 3 ms before the first, on channel 2.
        let start = Instant::now() + Duration::from_secs(1);
        let block = |i: u64| start + Duration::from_millis(10 * i);
        play(&keys, &[0x91, 69, 127], block(0) - Duration::from_millis(3));
        let mut left = Vec::new();
        let mut buffer = vec![0f32; 480 * 2];
        let mut run =
            |audio: &mut crate::engine::AudioSide, from: u64, to: u64, left: &mut Vec<f32>| {
                for i in from..to {
                    audio.fill_at(&mut buffer, 2, block(i));
                    left.extend(buffer.iter().step_by(2));
                }
            };
        run(&mut audio, 0, 50, &mut left);
        // One block late: 7 ms into the first.
        let on = onset(&left, 1e-6).unwrap();
        assert!((334..=338).contains(&on), "{on}");
        // Held at full level until the key is lifted, half a second on, by a note on at velocity 0 halfway into a block.
        let held = left[19_200..24_000]
            .iter()
            .fold(0f32, |m, s| m.max(s.abs()));
        assert!(held > 0.3, "{held}");
        play(&keys, &[0x91, 69, 0], block(50) - Duration::from_millis(5));
        run(&mut audio, 50, 100, &mut left);
        // It falls from the lift (5 ms into the block after), by e each quarter release, and is silent after it.
        let lift = 24_000 + 240;
        let level = |at: usize| left[at..at + 200].iter().fold(0f32, |m, s| m.max(s.abs()));
        assert!(level(lift - 400) > 0.3);
        let quarter = level(lift + 2_400);
        assert!(
            (f64::from(quarter) - 0.35 / std::f64::consts::E).abs() < 0.04,
            "{quarter}"
        );
        assert!(left[lift + 12_200..].iter().all(|s| *s == 0.0));
        // A second key, pressed and lifted inside one block, still sounds for that sliver and then rings out.
        play(
            &keys,
            &[0x90, 60, 100],
            block(100) - Duration::from_millis(9),
        );
        play(&keys, &[0x80, 60, 0], block(100) - Duration::from_millis(8));
        let before = left.len();
        run(&mut audio, 100, 150, &mut left);
        let on = onset(&left[before..], 1e-6).unwrap();
        assert!((47..=49).contains(&on), "{on}");
        assert!(left[before + 14_400..].iter().all(|s| *s == 0.0));
    }

    /// How many times a run of samples rises through zero.
    fn rises(samples: &[f32]) -> usize {
        samples
            .windows(2)
            .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
            .count()
    }

    #[test]
    fn the_wheel_bends_and_pressure_swells_a_held_note_and_each_is_told() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"k","instrument":"bass","sound":{"shape":0,"detune":0,"sub":0,"drive":0,"cutoff":12000,"resonance":0,"envAmount":0,"attack":0.001,"decay":0.3,"sustain":1,"release":0.2,"vibrato":0,"rate":5}}]}"#).unwrap();
        engine.arm(Some(&song.tracks[0]), &song.sounds);
        let told = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let into = told.clone();
        engine.on_expression(std::sync::Arc::new(move |p, b, s, v| {
            into.lock().unwrap().push((p, b, s, v))
        }));
        let keys = engine.keys();
        let start = Instant::now() + Duration::from_secs(1);
        let block = |i: u64| start + Duration::from_millis(10 * i);
        let mut buffer = vec![0f32; 480 * 2];
        let mut run = |audio: &mut crate::engine::AudioSide, from: u64, to: u64| {
            let mut left = Vec::new();
            for i in from..to {
                audio.fill_at(&mut buffer, 2, block(i));
                left.extend(buffer.iter().step_by(2));
            }
            left
        };
        // A4 (440 Hz) held; a quarter second of it.
        play(&keys, &[0x90, 69, 127], block(0));
        let _ = run(&mut audio, 0, 10);
        let plain = run(&mut audio, 10, 35);
        assert!((108..=112).contains(&rises(&plain)), "{}", rises(&plain));
        // The wheel all the way up: 2 semitones, to B4 (494 Hz).
        play(&keys, &[0xE0, 127, 127], block(35));
        let _ = run(&mut audio, 35, 40);
        let bent = run(&mut audio, 40, 65);
        assert!((121..=126).contains(&rises(&bent)), "{}", rises(&bent));
        // No pressure: 30% of its level.
        let peak = |x: &[f32]| x.iter().fold(0f32, |m, s| m.max(s.abs()));
        play(&keys, &[0xD0, 0], block(65));
        let _ = run(&mut audio, 65, 70);
        let soft = run(&mut audio, 70, 80);
        assert!(
            (peak(&soft) / peak(&bent) - 0.3).abs() < 0.03,
            "{} {}",
            peak(&soft),
            peak(&bent)
        );
        let told = told.lock().unwrap();
        assert_eq!(told.len(), 2);
        assert!((told[0].1 - 2.0).abs() < 1e-3 && told[0].3.is_none());
        assert_eq!(told[1].3, Some(0.0));
    }

    #[test]
    fn the_wheel_bends_a_held_sampler_note_too() {
        let (engine, mut audio) = Engine::pair(48_000, "test".into());
        let mut song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"s","kind":"sampler","sampler":{"file":"sine.wav","loop":true},"sound":{"shape":0,"detune":0,"sub":0,"drive":0,"cutoff":12000,"resonance":0,"envAmount":0,"attack":0.001,"decay":0,"sustain":1,"release":0.05,"vibrato":0,"rate":5}}]}"#).unwrap();
        // A second of 440 Hz, played from its root (60).
        let sine: Vec<f32> = (0..48_000)
            .map(|n| (std::f64::consts::TAU * 440.0 * f64::from(n) / 48_000.0).sin() as f32)
            .collect();
        song.sounds.insert(
            "sine.wav".into(),
            std::sync::Arc::new(crate::wav::Sound {
                rate: 48_000.0,
                right: sine.clone(),
                left: sine,
            }),
        );
        engine.arm(Some(&song.tracks[0]), &song.sounds);
        let keys = engine.keys();
        let start = Instant::now() + Duration::from_secs(1);
        let block = |i: u64| start + Duration::from_millis(10 * i);
        let mut buffer = vec![0f32; 480 * 2];
        let mut run = |audio: &mut crate::engine::AudioSide, from: u64, to: u64| {
            let mut left = Vec::new();
            for i in from..to {
                audio.fill_at(&mut buffer, 2, block(i));
                left.extend(buffer.iter().step_by(2));
            }
            left
        };
        play(&keys, &[0x90, 60, 127], block(0));
        let _ = run(&mut audio, 0, 10);
        let plain = run(&mut audio, 10, 35);
        assert!((108..=112).contains(&rises(&plain)), "{}", rises(&plain));
        // The wheel all the way up: 2 semitones higher (494 Hz).
        play(&keys, &[0xE0, 127, 127], block(35));
        let _ = run(&mut audio, 35, 40);
        let bent = run(&mut audio, 40, 65);
        assert!((121..=126).contains(&rises(&bent)), "{}", rises(&bent));
    }

    #[test]
    fn an_mpe_keyboard_moves_each_note_on_its_own_channel() {
        use crate::engine::{Expressing, Moved};
        let mut e = Expressing::default();
        e.press(1, 60);
        // One channel only: an ordinary keyboard set to channel 2, its wheel 2 semitones.
        assert_eq!(e.apply(Moved::Bend(1, 0.5)), vec![60]);
        assert!((e.of(60).unwrap().bend - 1.0).abs() < 1e-9);
        // Notes on two channels: an MPE keyboard, each channel's wheel 48 semitones, and only its own note.
        e.press(2, 64);
        assert!((e.of(60).unwrap().bend - 24.0).abs() < 1e-9);
        assert_eq!(e.apply(Moved::Bend(2, -0.25)), vec![64]);
        assert!((e.of(64).unwrap().bend + 12.0).abs() < 1e-9);
        assert_eq!(e.apply(Moved::Slide(2, 0.9)), vec![64]);
        assert_eq!(e.of(60).unwrap().slide, 0.5);
        assert_eq!(e.apply(Moved::Pressure(1, 0.4)), vec![60]);
        assert_eq!(e.apply(Moved::KeyPressure(64, 0.7)), vec![64]);
        assert_eq!(e.of(64).unwrap().pressure, Some(0.7));
        // The zone's own wheel (channel 1) bends every note 2 semitones more.
        assert_eq!(e.apply(Moved::Bend(0, 1.0)), vec![60, 64]);
        assert!((e.of(64).unwrap().bend + 10.0).abs() < 1e-9);
        e.lift(60);
        assert!(e.of(60).is_none());
        assert!(e.apply(Moved::KeyPressure(60, 1.0)).is_empty());
    }
}
