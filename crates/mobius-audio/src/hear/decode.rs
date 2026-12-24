//! Reading a recording, whatever it was saved as, for Mobius to hear it: WAV and MP3 the way Music already reads them,
//! everything else (M4A/AAC, FLAC, OGG Vorbis and Opus, WebM, AIFF, ALAC, CAF) through Symphonia (MPL-2.0, pure Rust),
//! with Opus from `symphonia-opus` (MPL-2.0, pure Rust). The first audio track of a video file is its sound.

use std::io::Cursor;
use std::sync::OnceLock;

use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::codecs::registry::CodecRegistry;
use symphonia::core::common::Tier;
use symphonia::core::errors::Error;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;

use crate::wav::Sound;

/// The longest recording heard whole: an hour. Longer ones are cut there (the report says so).
pub const MAX_SECONDS: f64 = 3_600.0;

/// A recording read: its sound (a mono file's one channel on both sides), how many channels the file had, and whether
/// it was cut at [`MAX_SECONDS`].
#[derive(Debug, Clone)]
pub struct Recording {
    pub sound: Sound,
    pub channels: usize,
    pub cut: bool,
}

fn codecs() -> &'static CodecRegistry {
    static CODECS: OnceLock<CodecRegistry> = OnceLock::new();
    CODECS.get_or_init(|| {
        let mut registry = CodecRegistry::new();
        symphonia::default::register_enabled_codecs(&mut registry);
        // At the fallback tier, so a first-party Symphonia Opus decoder takes over once there is one.
        registry.register_audio_decoder_at_tier::<symphonia_opus::OpusDecoder>(Tier::Fallback);
        registry
    })
}

/// The file's ending, lower case, without the dot.
fn extension(name: &str) -> String {
    name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default()
}

/// Whether a file name is one this reads, by its ending.
#[must_use]
pub fn is_sound_name(name: &str) -> bool {
    matches!(
        extension(name).as_str(),
        "wav" | "wave" | "mp3" | "m4a" | "aac" | "mp4" | "m4v" | "mov" | "flac" | "ogg" | "oga" | "opus" | "webm" | "mkv" | "aif" | "aiff" | "aifc" | "caf"
    )
}

/// Reads `bytes`, named `name` (its ending is a hint, not trusted).
///
/// # Errors
/// When nothing in it can be read as sound.
pub fn read(bytes: &[u8], name: &str) -> Result<Recording, String> {
    let ext = extension(name);
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WAVE" {
        if let Ok(sound) = crate::wav::read(bytes) {
            let channels = wav_channels(bytes).unwrap_or(2);
            return Ok(cut(sound, channels));
        }
    }
    if ext == "mp3" || bytes.starts_with(b"ID3") || (bytes.len() > 2 && bytes[0] == 0xFF && bytes[1] & 0xE0 == 0xE0) {
        if let Ok(sound) = crate::mp3::decode(bytes) {
            let channels = if sound.left == sound.right { 1 } else { 2 };
            return Ok(cut(sound, channels));
        }
    }
    coded(bytes.to_vec(), &ext)
}

fn wav_channels(bytes: &[u8]) -> Option<usize> {
    let mut at = 12;
    while at + 8 <= bytes.len() {
        let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().ok()?) as usize;
        if &bytes[at..at + 4] == b"fmt " {
            return bytes.get(at + 10..at + 12).map(|b| usize::from(u16::from_le_bytes([b[0], b[1]])));
        }
        at = at.saturating_add(8).saturating_add(size).saturating_add(size & 1);
    }
    None
}

fn cut(mut sound: Sound, channels: usize) -> Recording {
    let most = (MAX_SECONDS * sound.rate) as usize;
    let cut = sound.left.len() > most;
    sound.left.truncate(most);
    sound.right.truncate(most);
    Recording { sound, channels: channels.max(1), cut }
}

/// A compressed recording, read by Symphonia.
pub(crate) fn coded(bytes: Vec<u8>, ext: &str) -> Result<Recording, String> {
    let source = MediaSourceStream::new(Box::new(Cursor::new(bytes)), Default::default());
    let mut hint = Hint::new();
    if !ext.is_empty() {
        hint.with_extension(ext);
    }
    let mut format = symphonia::default::get_probe()
        .probe(&hint, source, FormatOptions::default(), MetadataOptions::default())
        .map_err(|_| "That file is not a recording Mobius can read (it reads WAV, MP3, M4A, AAC, FLAC, OGG, Opus, WebM, MP4, MOV, AIFF and CAF).".to_owned())?;
    let track = format.default_track(TrackType::Audio).ok_or("That file has no sound in it.")?;
    let params = track.codec_params.as_ref().and_then(|p| p.audio()).ok_or("That file's sound is in a form Mobius cannot read.")?;
    let mut decoder = codecs()
        .make_audio_decoder(params, &AudioDecoderOptions::default())
        .map_err(|_| "That file's sound is in a codec Mobius cannot read yet.".to_owned())?;
    let id = track.id;
    let (mut rate, mut channels) = (0u32, 0usize);
    let (mut left, mut right) = (Vec::new(), Vec::new());
    let mut interleaved: Vec<f32> = Vec::new();
    loop {
        let packet = match format.next_packet() {
            Ok(Some(p)) => p,
            Ok(None) => break,
            Err(Error::ResetRequired) => break,
            Err(_) => break,
        };
        if packet.track_id != id {
            continue;
        }
        let buffer = match decoder.decode(&packet) {
            Ok(b) => b,
            Err(Error::DecodeError(_)) => continue,
            Err(_) => break,
        };
        rate = buffer.spec().rate();
        channels = buffer.spec().channels().count().max(1);
        interleaved.resize(buffer.samples_interleaved(), 0.0);
        buffer.copy_to_slice_interleaved(&mut interleaved);
        for frame in interleaved.chunks_exact(channels) {
            left.push(frame[0]);
            right.push(frame[usize::from(channels > 1)]);
        }
        if rate > 0 && left.len() as f64 > MAX_SECONDS * f64::from(rate) + 1.0 {
            break;
        }
    }
    if left.is_empty() || rate == 0 {
        return Err("No sound in that file could be read.".into());
    }
    Ok(cut(Sound { rate: f64::from(rate), left, right }, channels))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_wav_and_says_how_many_channels_it_had() {
        let tone: Vec<f32> = (0..4410).map(|i| (i as f32 * 0.05).sin() * 0.5).collect();
        let mut bytes = Vec::new();
        crate::wav::write(&mut bytes, &tone, &tone, 44_100).unwrap();
        let r = read(&bytes, "x.wav").unwrap();
        assert_eq!(r.channels, 2);
        assert_eq!(r.sound.left.len(), 4410);
        assert!(!r.cut);
        let mono = crate::meeting::wav16(&vec![1000i16; 1600]);
        let r = read(&mono, "voice.wav").unwrap();
        assert_eq!(r.channels, 1);
        assert_eq!(r.sound.rate, 16_000.0);
    }

    #[test]
    fn something_that_is_not_sound_says_so() {
        assert!(read(b"hello there, this is text", "notes.txt").is_err());
        assert!(is_sound_name("Interview.M4A"));
        assert!(!is_sound_name("song.json"));
    }

    #[test]
    fn reads_a_joint_stereo_mp3_as_it_went_in() {
        // A hit eight times a second over a 55 Hz hum, nearly the same in both channels, encoded by LAME (ffmpeg,
        // 160 kbps, joint stereo).
        let r = read(include_bytes!("testdata/beat-joint.mp3"), "beat.mp3").unwrap();
        assert_eq!((r.channels, r.sound.rate, r.sound.left.len()), (2, 44_100.0, 44_100));
        let (mut noise, mut off, mut all) = (1u64, 0.0, 0.0);
        for i in 0..44_100 {
            noise = noise * 48_271 % 2_147_483_647;
            let t = i as f64 / 44_100.0;
            let tone = |hz: f64| (std::f64::consts::TAU * hz * t).sin();
            let hit = (-(t * 8.0).fract() * 12.0).exp();
            let left = (0.35 * tone(220.0) + 0.2 * (noise as f64 / 2_147_483_647.0 * 2.0 - 1.0)) * hit + 0.15 * tone(55.0);
            let right = left * 0.9 + 0.08 * tone(3300.0) * hit;
            off += (left - f64::from(r.sound.left[i])).powi(2) + (right - f64::from(r.sound.right[i])).powi(2);
            all += left * left + right * right;
        }
        let off = (off / all).sqrt();
        assert!(off < 0.2, "{off} of the sound is off");
    }

    #[test]
    fn reads_webm_opus_m4a_and_flac() {
        // One-second 440 Hz tones made by ffmpeg (testdata/).
        for (name, bytes, rate) in [
            ("tone.webm", &include_bytes!("testdata/tone.webm")[..], 48_000.0),
            ("tone.m4a", &include_bytes!("testdata/tone.m4a")[..], 44_100.0),
            ("tone.flac", &include_bytes!("testdata/tone.flac")[..], 22_050.0),
        ] {
            let r = read(bytes, name).unwrap();
            assert_eq!(r.sound.rate, rate, "{name}");
            assert_eq!(r.channels, 1, "{name}");
            let seconds = r.sound.left.len() as f64 / rate;
            assert!((seconds - 1.0).abs() < 0.1, "{name}: {seconds}");
            let frames = super::super::frames::read(&super::super::frames::mono(&r.sound));
            assert!(frames.chroma[10][9] > 0.7, "{name} is an A");
        }
    }
}
