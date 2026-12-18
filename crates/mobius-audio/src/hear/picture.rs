//! Pictures of a sound for a model that reads pictures: a spectrogram (time across, pitch up on a log scale from
//! 30 Hz, loudness as colour), a waveform (clipping in red), and the long-term spectrum (for mix balance). Each has
//! labelled time or frequency axes and can mark stretches of time with numbered boxes, so the model can say "at the
//! box marked 2" and the person sees the same box. Drawn here as RGB; the host makes the PNG.

use realfft::RealFftPlanner;

use crate::wav::Sound;

pub const WIDTH: usize = 1_200;
const PAD_LEFT: usize = 56;
const PAD_BOTTOM: usize = 26;
const PAD_TOP: usize = 8;
const SPECTRO_H: usize = 340;
const WAVE_H: usize = 140;
const GAP: usize = 10;

/// What to draw.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Spectrogram,
    Waveform,
    Both,
    Spectrum,
}

impl Kind {
    #[must_use]
    pub fn of(word: &str) -> Kind {
        match word {
            "spectrogram" => Kind::Spectrogram,
            "waveform" => Kind::Waveform,
            "spectrum" => Kind::Spectrum,
            _ => Kind::Both,
        }
    }
}

/// A stretch of time to mark, with its label (a number or a few letters).
#[derive(Debug, Clone, PartialEq)]
pub struct Mark {
    pub from: f64,
    pub to: f64,
    pub label: String,
}

/// An RGB picture.
pub struct Picture {
    pub width: usize,
    pub height: usize,
    pub rgb: Vec<u8>,
}

impl Picture {
    fn new(width: usize, height: usize, bg: [u8; 3]) -> Picture {
        let mut rgb = Vec::with_capacity(width * height * 3);
        for _ in 0..width * height {
            rgb.extend_from_slice(&bg);
        }
        Picture { width, height, rgb }
    }

    fn set(&mut self, x: usize, y: usize, c: [u8; 3]) {
        if x < self.width && y < self.height {
            let i = (y * self.width + x) * 3;
            self.rgb[i..i + 3].copy_from_slice(&c);
        }
    }

    fn blend(&mut self, x: usize, y: usize, c: [u8; 3], a: f32) {
        if x < self.width && y < self.height {
            let i = (y * self.width + x) * 3;
            for k in 0..3 {
                self.rgb[i + k] = (f32::from(self.rgb[i + k]) * (1.0 - a) + f32::from(c[k]) * a) as u8;
            }
        }
    }

    fn hline(&mut self, x0: usize, x1: usize, y: usize, c: [u8; 3]) {
        for x in x0..x1 {
            self.set(x, y, c);
        }
    }

    fn vline(&mut self, x: usize, y0: usize, y1: usize, c: [u8; 3]) {
        for y in y0..y1 {
            self.set(x, y, c);
        }
    }

    /// Text in the 5 by 7 font, at `scale`, top-left at (x, y).
    fn text(&mut self, x: usize, y: usize, s: &str, c: [u8; 3], scale: usize) {
        let mut cx = x;
        for ch in s.chars() {
            if let Some(rows) = glyph(ch) {
                for (ry, row) in rows.iter().enumerate() {
                    for rx in 0..5 {
                        if row & (0b10000 >> rx) != 0 {
                            for dy in 0..scale {
                                for dx in 0..scale {
                                    self.set(cx + rx * scale + dx, y + ry * scale + dy, c);
                                }
                            }
                        }
                    }
                }
            }
            cx += 6 * scale;
        }
    }
}

fn text_width(s: &str, scale: usize) -> usize {
    s.chars().count() * 6 * scale
}

/// A 5 by 7 pixel font: digits, a few signs and capitals (lower case is drawn as capitals).
fn glyph(c: char) -> Option<[u8; 7]> {
    Some(match c.to_ascii_uppercase() {
        '0' => [14, 17, 19, 21, 25, 17, 14],
        '1' => [4, 12, 4, 4, 4, 4, 14],
        '2' => [14, 17, 1, 2, 4, 8, 31],
        '3' => [31, 2, 4, 2, 1, 17, 14],
        '4' => [2, 6, 10, 18, 31, 2, 2],
        '5' => [31, 16, 30, 1, 1, 17, 14],
        '6' => [6, 8, 16, 30, 17, 17, 14],
        '7' => [31, 1, 2, 4, 8, 8, 8],
        '8' => [14, 17, 17, 14, 17, 17, 14],
        '9' => [14, 17, 17, 15, 1, 2, 12],
        ':' => [0, 12, 12, 0, 12, 12, 0],
        '.' => [0, 0, 0, 0, 0, 12, 12],
        '-' => [0, 0, 0, 31, 0, 0, 0],
        '+' => [0, 4, 4, 31, 4, 4, 0],
        ' ' => [0; 7],
        'A' => [14, 17, 17, 31, 17, 17, 17],
        'B' => [30, 17, 17, 30, 17, 17, 30],
        'C' => [14, 17, 16, 16, 16, 17, 14],
        'D' => [28, 18, 17, 17, 17, 18, 28],
        'E' => [31, 16, 16, 30, 16, 16, 31],
        'F' => [31, 16, 16, 30, 16, 16, 16],
        'G' => [14, 17, 16, 23, 17, 17, 15],
        'H' => [17, 17, 17, 31, 17, 17, 17],
        'I' => [14, 4, 4, 4, 4, 4, 14],
        'J' => [7, 2, 2, 2, 2, 18, 12],
        'K' => [17, 18, 20, 24, 20, 18, 17],
        'L' => [16, 16, 16, 16, 16, 16, 31],
        'M' => [17, 27, 21, 21, 17, 17, 17],
        'N' => [17, 17, 25, 21, 19, 17, 17],
        'O' => [14, 17, 17, 17, 17, 17, 14],
        'P' => [30, 17, 17, 30, 16, 16, 16],
        'Q' => [14, 17, 17, 17, 21, 18, 13],
        'R' => [30, 17, 17, 30, 20, 18, 17],
        'S' => [15, 16, 16, 14, 1, 1, 30],
        'T' => [31, 4, 4, 4, 4, 4, 4],
        'U' => [17, 17, 17, 17, 17, 17, 14],
        'V' => [17, 17, 17, 17, 17, 10, 4],
        'W' => [17, 17, 17, 21, 21, 21, 10],
        'X' => [17, 17, 10, 4, 10, 17, 17],
        'Y' => [17, 17, 17, 10, 4, 4, 4],
        'Z' => [31, 1, 2, 4, 8, 16, 31],
        _ => return None,
    })
}

const BG: [u8; 3] = [18, 18, 22];
const AXIS: [u8; 3] = [150, 150, 160];
const GRID: [u8; 3] = [48, 48, 56];
const MARK: [u8; 3] = [255, 214, 10];
const WAVE: [u8; 3] = [110, 190, 255];
const CLIP: [u8; 3] = [255, 60, 60];

/// Loudness as colour: black, deep purple, red, orange, pale yellow (like "inferno").
fn heat(v: f32) -> [u8; 3] {
    const STOPS: [[f32; 3]; 5] = [[0.0, 0.0, 4.0], [87.0, 16.0, 110.0], [188.0, 55.0, 84.0], [249.0, 142.0, 9.0], [252.0, 255.0, 164.0]];
    let v = v.clamp(0.0, 1.0) * 4.0;
    let i = (v.floor() as usize).min(3);
    let f = v - i as f32;
    std::array::from_fn(|k| (STOPS[i][k] + (STOPS[i + 1][k] - STOPS[i][k]) * f) as u8)
}

/// "1:05" or "0:12.5" for a time, with tenths when the ticks are under a second apart.
#[must_use]
pub fn clock(t: f64, tenths: bool) -> String {
    let t = t.max(0.0);
    let m = (t / 60.0).floor() as u64;
    let s = t - m as f64 * 60.0;
    if tenths { format!("{m}:{:04.1}", s) } else { format!("{m}:{:02}", s.floor() as u64) }
}

fn tick_step(span: f64) -> f64 {
    for step in [0.1, 0.25, 0.5, 1.0, 2.0, 5.0, 10.0, 15.0, 30.0, 60.0, 120.0, 300.0, 600.0] {
        if span / step <= 12.0 {
            return step;
        }
    }
    1_200.0
}

fn x_of(t: f64, from: f64, to: f64, plot: usize) -> usize {
    PAD_LEFT + (((t - from) / (to - from)).clamp(0.0, 1.0) * (plot - 1) as f64) as usize
}

fn time_axis(p: &mut Picture, from: f64, to: f64, y: usize, top: usize) {
    let plot = p.width - PAD_LEFT - 8;
    let step = tick_step(to - from);
    let mut t = (from / step).ceil() * step;
    while t <= to + 1e-9 {
        let x = x_of(t, from, to, plot);
        p.vline(x, top, y, GRID);
        p.vline(x, y, y + 4, AXIS);
        let label = clock(t, step < 1.0);
        let w = text_width(&label, 2);
        p.text(x.saturating_sub(w / 2).max(PAD_LEFT.saturating_sub(10)), y + 7, &label, AXIS, 2);
        t += step;
    }
}

fn marks(p: &mut Picture, list: &[Mark], from: f64, to: f64, top: usize, bottom: usize) {
    let plot = p.width - PAD_LEFT - 8;
    for m in list {
        if m.to < from || m.from > to {
            continue;
        }
        let (x0, x1) = (x_of(m.from.max(from), from, to, plot), x_of(m.to.min(to), from, to, plot).max(x_of(m.from.max(from), from, to, plot) + 2));
        for x in x0..=x1 {
            for y in top..bottom {
                p.blend(x, y, MARK, 0.12);
            }
        }
        for k in 0..2 {
            p.vline(x0 + k, top, bottom, MARK);
            p.vline(x1.saturating_sub(k), top, bottom, MARK);
            p.hline(x0, x1 + 1, top + k, MARK);
            p.hline(x0, x1 + 1, bottom.saturating_sub(1 + k), MARK);
        }
        let label: String = m.label.chars().take(8).collect();
        let w = text_width(&label, 2) + 6;
        for y in top + 3..top + 21 {
            for x in x0 + 3..x0 + 3 + w {
                p.set(x, y, MARK);
            }
        }
        p.text(x0 + 6, top + 5, &label, BG, 2);
    }
}

fn spectrogram(p: &mut Picture, sound: &Sound, from: f64, to: f64, top: usize) {
    let plot = p.width - PAD_LEFT - 8;
    let rate = sound.rate;
    let n = if rate > 30_000.0 { 4_096 } else { 2_048 };
    let mut planner = RealFftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(n);
    let mut input = fft.make_input_vec();
    let mut out = fft.make_output_vec();
    let mut scratch = fft.make_scratch_vec();
    let window: Vec<f32> = (0..n).map(|i| (0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / n as f64).cos()) as f32).collect();
    let (lo, hi) = (30.0f64, (rate / 2.0).min(20_000.0));
    let bin_hz = rate / n as f64;
    // Each pixel row's band of bins.
    let rows: Vec<(usize, usize)> = (0..SPECTRO_H)
        .map(|r| {
            let f0 = lo * (hi / lo).powf((SPECTRO_H - 1 - r) as f64 / SPECTRO_H as f64);
            let f1 = lo * (hi / lo).powf((SPECTRO_H - r) as f64 / SPECTRO_H as f64);
            let a = (f0 / bin_hz).floor() as usize;
            let z = ((f1 / bin_hz).ceil() as usize).max(a + 1).min(n / 2);
            (a.min(n / 2 - 1), z)
        })
        .collect();
    let len = sound.left.len();
    let mut columns: Vec<Vec<f32>> = Vec::with_capacity(plot);
    let mut loudest = f32::MIN;
    let mut power = vec![0f32; n / 2 + 1];
    for c in 0..plot {
        let t0 = from + (to - from) * c as f64 / plot as f64;
        let t1 = from + (to - from) * (c + 1) as f64 / plot as f64;
        power.iter_mut().for_each(|v| *v = 0.0);
        // Up to four windows across the column, their power averaged.
        let reads = (((t1 - t0) * rate / (n as f64 / 2.0)).ceil() as usize).clamp(1, 4);
        for k in 0..reads {
            let centre = t0 + (t1 - t0) * (k as f64 + 0.5) / reads as f64;
            let start = (centre * rate) as isize - (n / 2) as isize;
            for i in 0..n {
                let idx = start + i as isize;
                input[i] = if idx >= 0 && (idx as usize) < len { 0.5 * (sound.left[idx as usize] + sound.right[idx as usize]) * window[i] } else { 0.0 };
            }
            if fft.process_with_scratch(&mut input, &mut out, &mut scratch).is_ok() {
                for (p, o) in power.iter_mut().zip(&out) {
                    *p += o.norm_sqr();
                }
            }
        }
        let col: Vec<f32> = rows.iter().map(|&(a, z)| 10.0 * (power[a..z].iter().copied().fold(0f32, f32::max) / reads as f32).max(1e-14).log10()).collect();
        loudest = col.iter().copied().fold(loudest, f32::max);
        columns.push(col);
    }
    let range = 90.0;
    for (c, col) in columns.iter().enumerate() {
        for (r, &v) in col.iter().enumerate() {
            p.set(PAD_LEFT + c, top + r, heat((v - (loudest - range)) / range));
        }
    }
    // Frequency labels.
    for (hz, label) in [(50.0, "50"), (100.0, "100"), (200.0, "200"), (500.0, "500"), (1_000.0, "1K"), (2_000.0, "2K"), (5_000.0, "5K"), (10_000.0, "10K"), (20_000.0, "20K")] {
        if hz < lo || hz > hi {
            continue;
        }
        let r = ((SPECTRO_H as f64) * (1.0 - (hz / lo).ln() / (hi / lo).ln())) as usize;
        let y = top + r.min(SPECTRO_H - 1);
        p.hline(PAD_LEFT - 4, PAD_LEFT, y, AXIS);
        for x in (PAD_LEFT..p.width - 8).step_by(6) {
            p.blend(x, y, [255, 255, 255], 0.18);
        }
        let w = text_width(label, 2);
        p.text(PAD_LEFT.saturating_sub(w + 6), y.saturating_sub(7), label, AXIS, 2);
    }
    p.text(PAD_LEFT.saturating_sub(text_width("HZ", 2) + 6), top + 2, "HZ", AXIS, 2);
}

fn waveform(p: &mut Picture, sound: &Sound, from: f64, to: f64, top: usize) {
    let plot = p.width - PAD_LEFT - 8;
    let mid = top + WAVE_H / 2;
    let half = (WAVE_H / 2 - 2) as f32;
    p.hline(PAD_LEFT, PAD_LEFT + plot, mid, GRID);
    // -6 dB lines.
    for y in [mid - (half * 0.5) as usize, mid + (half * 0.5) as usize] {
        for x in (PAD_LEFT..PAD_LEFT + plot).step_by(4) {
            p.set(x, y, GRID);
        }
    }
    let len = sound.left.len();
    for c in 0..plot {
        let a = (((from + (to - from) * c as f64 / plot as f64) * sound.rate) as usize).min(len);
        let z = (((from + (to - from) * (c + 1) as f64 / plot as f64) * sound.rate) as usize).clamp(a, len);
        let (mut lo, mut hi, mut sq) = (0f32, 0f32, 0f64);
        let mut clipped = false;
        for i in a..z {
            let v = 0.5 * (sound.left[i] + sound.right[i]);
            lo = lo.min(v);
            hi = hi.max(v);
            sq += f64::from(v * v);
            clipped |= sound.left[i].abs() >= 0.999 || sound.right[i].abs() >= 0.999;
        }
        let rms = (sq / (z - a).max(1) as f64).sqrt() as f32;
        let colour = if clipped { CLIP } else { WAVE };
        let y0 = (mid as f32 - hi.clamp(-1.0, 1.0) * half) as usize;
        let y1 = (mid as f32 - lo.clamp(-1.0, 1.0) * half) as usize;
        for y in y0..=y1 {
            p.blend(PAD_LEFT + c, y, colour, 0.55);
        }
        let r0 = (mid as f32 - rms * half) as usize;
        let r1 = (mid as f32 + rms * half) as usize;
        for y in r0..=r1 {
            p.set(PAD_LEFT + c, y, colour);
        }
    }
    p.text(PAD_LEFT.saturating_sub(text_width("0DB", 2) + 6), top + 1, "0DB", AXIS, 2);
    p.text(PAD_LEFT.saturating_sub(text_width("-6", 2) + 6), mid - (half * 0.5) as usize - 7, "-6", AXIS, 2);
}

fn spectrum(p: &mut Picture, sound: &Sound, from: f64, to: f64, top: usize, height: usize) {
    let plot = p.width - PAD_LEFT - 8;
    let n = 8_192;
    let rate = sound.rate;
    let mut planner = RealFftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(n);
    let mut input = fft.make_input_vec();
    let mut out = fft.make_output_vec();
    let mut scratch = fft.make_scratch_vec();
    let window: Vec<f32> = (0..n).map(|i| (0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / n as f64).cos()) as f32).collect();
    let (a, z) = (((from * rate) as usize).min(sound.left.len()), ((to * rate) as usize).min(sound.left.len()));
    let mut avg = vec![0f64; n / 2 + 1];
    let windows = if z > a + n { (z - a - n) / (n / 2) + 1 } else { 0 };
    let stride = (windows / 1_000).max(1);
    let mut w = 0;
    while w < windows {
        let s = a + w * (n / 2);
        for i in 0..n {
            input[i] = 0.5 * (sound.left[s + i] + sound.right[s + i]) * window[i];
        }
        if fft.process_with_scratch(&mut input, &mut out, &mut scratch).is_ok() {
            for (v, o) in avg.iter_mut().zip(&out) {
                *v += f64::from(o.norm_sqr());
            }
        }
        w += stride;
    }
    let (lo, hi) = (20.0f64, (rate / 2.0).min(20_000.0));
    let bin_hz = rate / n as f64;
    // Sixth-octave smoothed level per pixel column.
    let levels: Vec<f64> = (0..plot)
        .map(|c| {
            let hz = lo * (hi / lo).powf(c as f64 / plot as f64);
            let (f0, f1) = (hz * 2f64.powf(-1.0 / 12.0), hz * 2f64.powf(1.0 / 12.0));
            let (b0, b1) = ((f0 / bin_hz).floor() as usize, ((f1 / bin_hz).ceil() as usize).min(n / 2));
            let e: f64 = avg[b0.max(1)..=b1.max(b0.max(1))].iter().sum::<f64>() / (b1.saturating_sub(b0) + 1) as f64;
            10.0 * e.max(1e-20).log10()
        })
        .collect();
    let top_db = levels.iter().copied().fold(f64::MIN, f64::max);
    let range = 60.0;
    // dB grid every 10.
    for k in 0..=6 {
        let y = top + (k as f64 / 6.0 * (height - 1) as f64) as usize;
        p.hline(PAD_LEFT, PAD_LEFT + plot, y, GRID);
        let label = if k == 0 { "0DB".to_owned() } else { format!("-{}", k * 10) };
        p.text(PAD_LEFT.saturating_sub(text_width(&label, 2) + 6), y.saturating_sub(7).max(top), &label, AXIS, 2);
    }
    let mut prev: Option<usize> = None;
    for (c, &l) in levels.iter().enumerate() {
        let y = top + (((top_db - l) / range).clamp(0.0, 1.0) * (height - 1) as f64) as usize;
        let (y0, y1) = match prev {
            Some(py) => (py.min(y), py.max(y)),
            None => (y, y),
        };
        for yy in y0..=y1 {
            p.set(PAD_LEFT + c, yy, WAVE);
            p.set(PAD_LEFT + c, yy + 1, WAVE);
        }
        for yy in y + 2..top + height {
            p.blend(PAD_LEFT + c, yy, WAVE, 0.12);
        }
        prev = Some(y);
    }
    let axis_y = top + height;
    p.hline(PAD_LEFT, PAD_LEFT + plot, axis_y, AXIS);
    for (hz, label) in [(20.0, "20"), (50.0, "50"), (100.0, "100"), (200.0, "200"), (500.0, "500"), (1_000.0, "1K"), (2_000.0, "2K"), (5_000.0, "5K"), (10_000.0, "10K"), (20_000.0, "20K")] {
        if hz < lo || hz > hi {
            continue;
        }
        let x = PAD_LEFT + ((hz / lo).ln() / (hi / lo).ln() * (plot - 1) as f64) as usize;
        p.vline(x, top, axis_y, GRID);
        p.vline(x, axis_y, axis_y + 4, AXIS);
        let w = text_width(label, 2);
        p.text(x.saturating_sub(w / 2), axis_y + 7, label, AXIS, 2);
    }
    p.text(p.width - 8 - text_width("HZ", 2), axis_y + 7, "", AXIS, 2);
}

/// Draws `kind` of `sound` from `from` to `to` seconds, with `marks`.
#[must_use]
pub fn draw(sound: &Sound, kind: Kind, from: f64, to: f64, list: &[Mark]) -> Picture {
    let to = if to > from { to } else { from + 0.1 };
    match kind {
        Kind::Spectrum => {
            let h = 300;
            let mut p = Picture::new(WIDTH, PAD_TOP + h + PAD_BOTTOM, BG);
            spectrum(&mut p, sound, from, to, PAD_TOP, h);
            p
        }
        Kind::Spectrogram | Kind::Waveform | Kind::Both => {
            let spec = matches!(kind, Kind::Spectrogram | Kind::Both);
            let wave = matches!(kind, Kind::Waveform | Kind::Both);
            let height = PAD_TOP + if spec { SPECTRO_H } else { 0 } + if spec && wave { GAP } else { 0 } + if wave { WAVE_H } else { 0 } + PAD_BOTTOM;
            let mut p = Picture::new(WIDTH, height, BG);
            let mut y = PAD_TOP;
            let plot_top = y;
            if spec {
                spectrogram(&mut p, sound, from, to, y);
                y += SPECTRO_H + if wave { GAP } else { 0 };
            }
            if wave {
                waveform(&mut p, sound, from, to, y);
                y += WAVE_H;
            }
            time_axis(&mut p, from, to, y, plot_top);
            p.hline(PAD_LEFT, p.width - 8, y, AXIS);
            marks(&mut p, list, from, to, plot_top, y);
            p
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_each_kind_with_marks() {
        let x = crate::hear::frames::tests::tone(&[440.0, 1_760.0], 3.0, 44_100.0, 0.5);
        let s = Sound { rate: 44_100.0, left: x.clone(), right: x };
        let m = [Mark { from: 1.0, to: 1.5, label: "1".into() }];
        for kind in [Kind::Both, Kind::Spectrogram, Kind::Waveform, Kind::Spectrum] {
            let p = draw(&s, kind, 0.0, 3.0, &m);
            assert_eq!(p.rgb.len(), p.width * p.height * 3);
            assert!(p.rgb.iter().any(|&v| v > 200));
        }
        // The mark's yellow sits where 1 to 1.5 s is.
        let p = draw(&s, Kind::Waveform, 0.0, 3.0, &m);
        let plot = WIDTH - PAD_LEFT - 8;
        let x = x_of(1.0, 0.0, 3.0, plot);
        let i = ((PAD_TOP + 40) * p.width + x) * 3;
        assert_eq!(&p.rgb[i..i + 3], &MARK);
        assert_eq!(clock(65.0, false), "1:05");
        assert_eq!(clock(12.5, true), "0:12.5");
    }

    #[test]
    fn a_tone_lights_its_row() {
        let x = crate::hear::frames::tests::tone(&[1_000.0], 2.0, 44_100.0, 0.5);
        let s = Sound { rate: 44_100.0, left: x.clone(), right: x };
        let p = draw(&s, Kind::Spectrogram, 0.0, 2.0, &[]);
        let (lo, hi) = (30.0f64, 20_000.0f64);
        let row = ((SPECTRO_H as f64) * (1.0 - (1_000.0f64 / lo).ln() / (hi / lo).ln())) as usize;
        let at = |r: usize| {
            let i = ((PAD_TOP + r) * p.width + PAD_LEFT + 600) * 3;
            u32::from(p.rgb[i]) + u32::from(p.rgb[i + 1]) + u32::from(p.rgb[i + 2])
        };
        assert!(at(row) > at(row + 60) + 200, "{} vs {}", at(row), at(row + 60));
    }
}
