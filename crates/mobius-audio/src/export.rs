//! Export formats, as Live's audio export offers them: a render kept as 32-bit float WAV, as Music renders, or made
//! into 24 or 16-bit WAV or FLAC on the way out. Going down to 16 or 24 bits dithers once, at the end, with triangular
//! (TPDF) noise of one step; louder than 0 dB is clipped there, and the window says so. FLAC is lossless, through
//! `flacenc` (Apache-2.0). MP3 is Live's 320 kbps constant bitrate (or 192 kbps for a smaller file), through Mobius's
//! own encoder in [`crate::mp3`]. Ogg Vorbis is for games and web pages (`crate::game`): small, and exactly as long as
//! what went in, where an MP3 has silence at its ends; through `vorbis-enc` (BSD-3-Clause, pure Rust).

/// What an export is written as.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    /// 32-bit float WAV: nothing over 0 dB is lost.
    Float,
    /// PCM WAV at 16 or 24 bits.
    Wav(u8),
    /// FLAC at 16 or 24 bits.
    Flac(u8),
    /// MP3 at this many kbps, constant bitrate.
    Mp3(u16),
    /// Ogg Vorbis at about 160 kbps.
    Ogg,
}

impl Format {
    /// From the window's word: `wav32`, `wav24`, `wav16`, `flac24`, `flac16`, `mp3` (320 kbps), `mp3-192` or `ogg`; anything
    /// else is 32-bit float WAV.
    #[must_use]
    pub fn of(word: &str) -> Self {
        match word {
            "wav24" => Self::Wav(24),
            "wav16" => Self::Wav(16),
            "flac24" => Self::Flac(24),
            "flac16" => Self::Flac(16),
            "mp3" => Self::Mp3(320),
            "mp3-192" => Self::Mp3(192),
            "ogg" => Self::Ogg,
            _ => Self::Float,
        }
    }

    /// The file's ending, without the dot.
    #[must_use]
    pub fn extension(self) -> &'static str {
        match self {
            Self::Flac(_) => "flac",
            Self::Mp3(_) => "mp3",
            Self::Ogg => "ogg",
            _ => "wav",
        }
    }

    /// Whether a peak over 0 dB is clipped in this format.
    #[must_use]
    pub fn clips(self) -> bool {
        self != Self::Float
    }
}

/// `left` and `right` as a whole file in `format`. `seed` starts the dither's noise, so the same render makes the
/// same file.
///
/// # Errors
/// When the render is too long for the format.
pub fn encode(left: &[f32], right: &[f32], rate: u32, format: Format, seed: u32) -> Result<Vec<u8>, String> {
    match format {
        Format::Float => {
            let mut bytes = Vec::with_capacity(left.len() * 8 + 44);
            crate::wav::write(&mut bytes, left, right, rate).map_err(|e| e.to_string())?;
            Ok(bytes)
        }
        Format::Wav(bits) => pcm_wav(&quantize(left, right, bits, seed), rate, bits),
        Format::Flac(bits) => flac(&quantize(left, right, bits, seed), rate, bits),
        Format::Mp3(kbps) => {
            let clip = |s: &[f32]| s.iter().map(|v| v.clamp(-1.0, 1.0)).collect::<Vec<_>>();
            crate::mp3::encode(&clip(left), &clip(right), rate, u32::from(kbps))
        }
        Format::Ogg => ogg(left, right, rate),
    }
}

/// Interleaved whole-number samples at `bits`, dithered with TPDF noise of one step and clipped to full scale.
#[must_use]
pub fn quantize(left: &[f32], right: &[f32], bits: u8, seed: u32) -> Vec<i32> {
    let top = f64::from((1u32 << (bits - 1)) - 1);
    let mut state = seed.max(1);
    let mut noise = || {
        // xorshift32: two uniform draws, their difference is triangular over ±1 step.
        let mut draw = || {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            f64::from(state) / f64::from(u32::MAX)
        };
        draw() - draw()
    };
    let frames = left.len().min(right.len());
    let mut out = Vec::with_capacity(frames * 2);
    for i in 0..frames {
        for s in [left[i], right[i]] {
            let v = (f64::from(s) * top + noise()).round().clamp(-top - 1.0, top);
            // Within ±2^23 by the clamp above.
            #[allow(clippy::cast_possible_truncation)]
            out.push(v as i32);
        }
    }
    out
}

fn pcm_wav(samples: &[i32], rate: u32, bits: u8) -> Result<Vec<u8>, String> {
    let width = usize::from(bits / 8);
    let data = u32::try_from(samples.len() * width).map_err(|_| "The render is too long for a WAV file.".to_owned())?;
    let block = u16::from(bits / 8) * 2;
    let mut out = Vec::with_capacity(44 + samples.len() * width);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * u32::from(block)).to_le_bytes());
    out.extend_from_slice(&block.to_le_bytes());
    out.extend_from_slice(&u16::from(bits).to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data.to_le_bytes());
    for s in samples {
        out.extend_from_slice(&s.to_le_bytes()[..width]);
    }
    Ok(out)
}

/// Somebody's line in a game, as a small Ogg of one channel: as loud as every other, without the silence round it.
///
/// # Errors
/// When there is nothing to hear in it, or it could not be written.
pub fn spoken(sound: &crate::wav::Sound) -> Result<Vec<u8>, String> {
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let rate = sound.rate as u32;
    let all: Vec<f32> = sound.left.iter().zip(&sound.right).map(|(l, r)| f32::midpoint(*l, *r)).collect();
    let most = all.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
    let heard = |s: &f32| s.abs() > (most * 0.02).max(0.000_1);
    let (Some(from), Some(to)) = (all.iter().position(heard), all.iter().rposition(heard)) else { return Err("There is nothing to hear in it.".into()) };
    // A moment is left at both ends, so that no word is cut.
    let beside = rate as usize / 20;
    let line = &all[from.saturating_sub(beside)..(to + beside).min(all.len())];
    #[allow(clippy::cast_precision_loss)]
    let usual = (line.iter().map(|s| s * s).sum::<f32>() / line.len() as f32).sqrt().max(1e-5);
    let gain = (0.13 / usual).min(0.95 / most);
    let line: Vec<f32> = line.iter().map(|s| s * gain).collect();
    vorbis(&[&line], rate, 0.3)
}

fn ogg(left: &[f32], right: &[f32], rate: u32) -> Result<Vec<u8>, String> {
    vorbis(&[left, right], rate, 0.5)
}

fn vorbis(channels: &[&[f32]], rate: u32, target_quality: f32) -> Result<Vec<u8>, String> {
    use vorbis_enc::{BitrateManagementStrategy, EncoderBuilder};
    let failed = |e: &dyn std::fmt::Display| format!("The Ogg file could not be made: {e}");
    let many = u8::try_from(channels.len()).ok().and_then(std::num::NonZeroU8::new).ok_or("The Ogg file needs a sound.")?;
    let mut encoder = EncoderBuilder::new(std::num::NonZeroU32::new(rate).ok_or("The Ogg file needs a sample rate.")?, many, Vec::new())
        .bitrate_management_strategy(BitrateManagementStrategy::QualityVbr { target_quality })
        .build()
        .map_err(|e| failed(&e))?;
    // A second or so at a time: the encoder keeps what it is given until it has been written.
    for from in (0..channels.iter().map(|c| c.len()).min().unwrap_or(0)).step_by(1 << 16) {
        let part: Vec<&[f32]> = channels.iter().map(|c| &c[from..c.len().min(from + (1 << 16))]).collect();
        encoder.encode_audio_block(&part).map_err(|e| failed(&e))?;
    }
    encoder.finish().map_err(|e| failed(&e))
}

fn flac(samples: &[i32], rate: u32, bits: u8) -> Result<Vec<u8>, String> {
    use flacenc::component::BitRepr;
    use flacenc::error::Verify;
    let config = flacenc::config::Encoder::default().into_verified().map_err(|(_, e)| format!("FLAC could not be set up: {e:?}"))?;
    let source = flacenc::source::MemSource::from_samples(samples, 2, usize::from(bits), rate as usize);
    let stream = flacenc::encode_with_fixed_block_size(&config, source, config.block_size).map_err(|e| format!("The FLAC file could not be made: {e:?}"))?;
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.write(&mut sink).map_err(|e| format!("The FLAC file could not be made: {e:?}"))?;
    Ok(sink.as_slice().to_vec())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn tone(frames: usize, level: f32) -> Vec<f32> {
        (0..frames).map(|i| (i as f32 * 0.03).sin() * level).collect()
    }

    #[test]
    fn a_line_in_a_game_is_as_loud_as_the_others_and_begins_at_once() {
        let of = |level: f32| {
            let mut left = vec![0.0; 24_000];
            left.extend(tone(24_000, level));
            left.extend(vec![0.0; 12_000]);
            let heard = crate::hear::decode::read(&spoken(&crate::wav::Sound { rate: 24_000.0, right: left.clone(), left }).unwrap(), "a.ogg").unwrap().sound;
            (heard.left.len(), (heard.left.iter().map(|s| s * s).sum::<f32>() / heard.left.len() as f32).sqrt())
        };
        let (soft, loud) = (of(0.02), of(0.8));
        assert!((26_000..27_000).contains(&soft.0) && soft.0 == loud.0, "{soft:?} {loud:?}");
        assert!((soft.1 - 0.13).abs() < 0.01 && (loud.1 - 0.13).abs() < 0.01, "{soft:?} {loud:?}");
        assert!(spoken(&crate::wav::Sound { rate: 24_000.0, left: vec![0.0; 100], right: vec![0.0; 100] }).is_err());
    }

    #[test]
    fn reads_the_window_words() {
        assert_eq!(Format::of("flac16"), Format::Flac(16));
        assert_eq!(Format::of("wav24").extension(), "wav");
        assert_eq!(Format::of("nonsense"), Format::Float);
        assert!(!Format::Float.clips());
        assert_eq!(Format::of("mp3"), Format::Mp3(320));
        assert_eq!(Format::of("mp3-192").extension(), "mp3");
    }

    #[test]
    fn a_pcm_wav_reads_back_as_what_went_in() {
        let l = tone(4800, 0.5);
        for bits in [16u8, 24] {
            let bytes = encode(&l, &l, 48_000, Format::Wav(bits), 1).unwrap();
            let back = crate::wav::read(&bytes).unwrap();
            assert_eq!(back.left.len(), 4800);
            let step = 1.0 / f32::from(1u16 << 15) * if bits == 16 { 1.0 } else { 1.0 / 256.0 };
            let worst = back.left.iter().zip(&l).map(|(a, b)| (a - b).abs()).fold(0f32, f32::max);
            assert!(worst <= step * 2.0, "{bits}-bit is off by {worst}");
        }
    }

    #[test]
    fn dither_is_the_same_for_the_same_seed_and_silence_stays_near_silent() {
        let quiet = vec![0f32; 1000];
        let a = quantize(&quiet, &quiet, 16, 7);
        assert_eq!(a, quantize(&quiet, &quiet, 16, 7));
        assert!(a.iter().all(|s| s.abs() <= 1));
        assert!(a.iter().any(|s| *s != 0), "dither adds a little noise");
    }

    #[test]
    fn louder_than_full_scale_is_clipped() {
        let loud = vec![1.5f32; 10];
        assert!(quantize(&loud, &loud, 16, 1).iter().all(|s| *s == 32767));
        assert!(quantize(&[-1.5], &[-1.5], 24, 1).iter().all(|s| *s == -8_388_608));
    }

    #[test]
    fn flac_is_a_flac_stream_and_smaller_than_the_wav() {
        let l = tone(48_000, 0.4);
        let wav = encode(&l, &l, 48_000, Format::Wav(16), 1).unwrap();
        let flac = encode(&l, &l, 48_000, Format::Flac(16), 1).unwrap();
        assert_eq!(&flac[..4], b"fLaC");
        assert!(flac.len() < wav.len(), "{} vs {}", flac.len(), wav.len());
        assert_eq!(&encode(&l, &l, 48_000, Format::Flac(24), 1).unwrap()[..4], b"fLaC");
    }

    #[test]
    fn an_mp3_export_is_frames_of_the_chosen_bitrate() {
        let l = tone(44_100, 1.4);
        let bytes = encode(&l, &l, 44_100, Format::Mp3(320), 1).unwrap();
        // A frame sync and MPEG-1 Layer III, 320 kbps (index 14), 44.1 kHz.
        assert_eq!((bytes[0], bytes[1] & 0xFE, bytes[2] >> 4), (0xFF, 0xFA, 14));
        let small = encode(&l, &l, 44_100, Format::Mp3(192), 1).unwrap();
        assert!(small.len() * 5 < bytes.len() * 3 + 2000, "{} vs {}", small.len(), bytes.len());
    }

    #[test]
    fn an_ogg_is_as_long_as_what_went_in_and_sounds_like_it() {
        for frames in [4_000, 50_001] {
            let l = tone(frames, 0.4);
            let bytes = encode(&l, &l, 48_000, Format::Ogg, 1).unwrap();
            assert_eq!(&bytes[..4], b"OggS");
            // The last page says how many frames there are.
            let last = bytes.windows(4).rposition(|w| w == b"OggS").unwrap();
            assert_eq!(u64::from_le_bytes(bytes[last + 6..last + 14].try_into().unwrap()), frames as u64);
            assert!(bytes.len() < frames * 4 / 3 + 6_000, "{}", bytes.len());
        }
    }
}
