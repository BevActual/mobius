//! How a phone line packs sound: eight bits a sample, in the American (mu-law) or the European way (A-law).

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Law {
    Mu,
    A,
}

impl Law {
    /// Its number in a call's description (RFC 3551).
    pub fn number(self) -> u8 {
        match self {
            Law::Mu => 0,
            Law::A => 8,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Law::Mu => "PCMU",
            Law::A => "PCMA",
        }
    }

    pub fn pack(self, sample: i16) -> u8 {
        match self {
            Law::Mu => to_mu(sample),
            Law::A => to_a(sample),
        }
    }

    pub fn open(self, byte: u8) -> i16 {
        match self {
            Law::Mu => from_mu(byte),
            Law::A => from_a(byte),
        }
    }
}

/// Which eighth of the scale a value is in, and the four bits under it.
fn to_mu(sample: i16) -> u8 {
    let sign = if sample < 0 { 0x80 } else { 0 };
    let m = (i32::from(sample).abs().min(32_635)) + 0x84;
    let part = (m >> 7).ilog2();
    let low = (m >> (part + 3)) & 0x0f;
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let byte = (sign | ((part as i32) << 4) | low) as u8;
    !byte
}

fn from_mu(byte: u8) -> i16 {
    let b = !byte;
    let m = ((i32::from(b & 0x0f) << 3) + 0x84) << ((b & 0x70) >> 4);
    let v = m - 0x84;
    #[allow(clippy::cast_possible_truncation)]
    let v = v as i16;
    if b & 0x80 == 0 { v } else { -v }
}

fn to_a(sample: i16) -> u8 {
    let (sign, m) = if sample >= 0 { (0x80, i32::from(sample) >> 3) } else { (0, (-i32::from(sample) - 1).max(0) >> 3) };
    let m = m.min(0xfff);
    let byte = if m < 32 {
        m >> 1
    } else {
        #[allow(clippy::cast_possible_wrap)]
        let part = m.ilog2() as i32 - 4;
        (part << 4) | ((m >> part) & 0x0f)
    };
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let byte = (sign | byte) as u8;
    byte ^ 0x55
}

fn from_a(byte: u8) -> i16 {
    let b = byte ^ 0x55;
    let (part, low) = (i32::from((b & 0x70) >> 4), i32::from(b & 0x0f));
    let m = if part == 0 { (low << 4) + 8 } else { ((low << 4) + 0x108) << (part - 1) };
    #[allow(clippy::cast_possible_truncation)]
    let m = m as i16;
    if b & 0x80 != 0 { m } else { -m }
}

/// Sound at another rate, brought to `to`. Going down it is smoothed first, so high tones don't fold into the voice.
pub fn at_rate(samples: &[i16], from: u32, to: u32) -> Vec<i16> {
    if from == to || samples.is_empty() || from == 0 {
        return samples.to_vec();
    }
    let step = f64::from(from) / f64::from(to);
    // A windowed sinc: wide enough that what lies over the new rate's half is gone.
    let cut = (1.0 / step).min(1.0) * 0.94;
    let half = (16.0 / cut).ceil();
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss, clippy::cast_precision_loss)]
    (0..(samples.len() as f64 / step) as usize)
        .map(|i| {
            let at = i as f64 * step;
            let (first, last) = ((at - half).ceil().max(0.0) as usize, ((at + half) as usize).min(samples.len() - 1));
            let (mut sum, mut weight) = (0.0, 0.0);
            for (j, s) in samples.iter().enumerate().take(last + 1).skip(first) {
                let x = (j as f64 - at) * cut;
                let sinc = if x.abs() < 1e-9 { 1.0 } else { (std::f64::consts::PI * x).sin() / (std::f64::consts::PI * x) };
                let w = sinc * (0.5 + 0.5 * (std::f64::consts::PI * (j as f64 - at) / half).cos());
                sum += f64::from(*s) * w;
                weight += w;
            }
            (sum / if weight.abs() < 1e-9 { 1.0 } else { weight }).clamp(-32768.0, 32767.0) as i16
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_ways_of_packing_give_back_nearly_the_same_sound() {
        for law in [Law::Mu, Law::A] {
            for s in (-32_000..32_000).step_by(37) {
                let back = i32::from(law.open(law.pack(s)));
                let off = (back - i32::from(s)).abs();
                assert!(off <= 16 + i32::from(s).abs() / 16, "{law:?} {s} came back as {back}");
            }
        }
        // As the standard has them: silence, and the loudest.
        assert_eq!(Law::Mu.pack(0), 0xff);
        assert_eq!(Law::A.pack(0), 0xd5);
        assert_eq!(Law::Mu.open(0x80), 32_124);
        assert_eq!(Law::A.open(0xaa), 32_256);
    }

    #[test]
    fn another_rate_keeps_the_length_and_leaves_out_what_the_line_cannot_carry() {
        let tone = |hz: f64| -> Vec<i16> {
            #[allow(clippy::cast_possible_truncation)]
            (0..16_000).map(|i| ((f64::from(i) * hz * std::f64::consts::TAU / 16_000.0).sin() * 10_000.0) as i16).collect()
        };
        let loud = |v: &[i16]| v.iter().map(|s| f64::from(*s).powi(2)).sum::<f64>().sqrt();
        let voice = at_rate(&tone(1000.0), 16_000, 8000);
        assert_eq!(voice.len(), 8000);
        assert!(loud(&voice) > 0.68 * loud(&tone(1000.0)), "a voice stays as loud");
        assert!(loud(&at_rate(&tone(6000.0), 16_000, 8000)) < 0.02 * loud(&tone(6000.0)), "a hiss does not fold in");
    }
}
