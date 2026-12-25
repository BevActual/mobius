//! Charts of a table drawn as a picture (`sheets.chart`, `db.chart`; data_tools.rs): line, area, column, bar, scatter
//! and histogram, with a fitted trend line or a forecast with its interval laid over a line. The model sees the
//! picture (and the person sees the same one), and gets the numbers it was drawn from beside it.
//!
//! Drawn here as RGB at twice the size and halved, so lines and edges are smooth; text is a small pixel font, which
//! halving leaves sharp. No font files and nothing outside this file.

use chrono::{Datelike, NaiveDate};
use serde_json::{Value, json};

use crate::data::data_stats::{self as stats, Axis, Table};

/// The picture's size.
pub const WIDTH: usize = 960;
pub const HEIGHT: usize = 560;
/// Drawn this many times larger, then halved.
const S: usize = 2;
/// The most series one chart draws.
pub const MAX_SERIES: usize = 6;
/// The most categories a column or bar chart draws.
const MAX_CATEGORIES: usize = 60;
/// The most points a line, area or scatter chart draws.
const MAX_POINTS: usize = 20_000;

const BG: [u8; 3] = [255, 255, 255];
const GRID: [u8; 3] = [233, 235, 239];
const AXIS: [u8; 3] = [168, 172, 182];
const LABEL: [u8; 3] = [92, 98, 112];
const TITLE: [u8; 3] = [24, 28, 36];
const FIT: [u8; 3] = [55, 65, 81];
const PALETTE: [[u8; 3]; MAX_SERIES] = [[37, 99, 235], [234, 88, 12], [13, 148, 136], [219, 39, 119], [124, 58, 237], [100, 116, 139]];

/// What to draw.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Line,
    Area,
    Column,
    Bar,
    Scatter,
    Histogram,
}

impl Kind {
    pub fn of(word: &str) -> Result<Kind, String> {
        Ok(match word {
            "line" => Kind::Line,
            "area" => Kind::Area,
            "column" => Kind::Column,
            "bar" => Kind::Bar,
            "scatter" => Kind::Scatter,
            "histogram" => Kind::Histogram,
            other => return Err(format!("There is no {other} chart: use line, area, column, bar, scatter or histogram.")),
        })
    }
}

/// A chart asked for.
#[derive(Debug, Clone)]
pub struct Spec {
    pub kind: Kind,
    pub x: Option<usize>,
    pub ys: Vec<usize>,
    pub title: String,
    pub trend: bool,
    /// Periods ahead, the season (None to choose), and the interval's level.
    pub forecast: Option<(usize, Option<usize>, f64)>,
    pub bins: Option<usize>,
    /// "asc" or "desc": column and bar charts sorted by their first series.
    pub sort: Option<String>,
    /// Only the first this many categories (after sorting).
    pub top: Option<usize>,
}

// ---- the canvas -----------------------------------------------------------------------------------------------------

#[derive(Debug)]
pub struct Picture {
    pub width: usize,
    pub height: usize,
    pub rgb: Vec<u8>,
}

struct Canvas {
    w: usize,
    h: usize,
    rgb: Vec<u8>,
}

impl Canvas {
    fn new(w: usize, h: usize) -> Canvas {
        Canvas { w, h, rgb: BG.repeat(w * h) }
    }

    fn blend(&mut self, x: i64, y: i64, c: [u8; 3], a: f32) {
        if x < 0 || y < 0 || x as usize >= self.w || y as usize >= self.h {
            return;
        }
        let i = (y as usize * self.w + x as usize) * 3;
        for (px, ck) in self.rgb[i..i + 3].iter_mut().zip(c) {
            *px = (f32::from(*px) * (1.0 - a) + f32::from(ck) * a).round() as u8;
        }
    }

    fn rect(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, c: [u8; 3], a: f32) {
        let (xa, xb) = (x0.min(x1).round() as i64, x0.max(x1).round() as i64);
        let (ya, yb) = (y0.min(y1).round() as i64, y0.max(y1).round() as i64);
        for y in ya..yb.max(ya + 1) {
            for x in xa..xb.max(xa + 1) {
                self.blend(x, y, c, a);
            }
        }
    }

    fn disk(&mut self, cx: f64, cy: f64, r: f64, c: [u8; 3], a: f32) {
        let (x0, x1, y0, y1) = ((cx - r).floor() as i64, (cx + r).ceil() as i64, (cy - r).floor() as i64, (cy + r).ceil() as i64);
        for y in y0..=y1 {
            for x in x0..=x1 {
                let d = ((x as f64 + 0.5 - cx).powi(2) + (y as f64 + 0.5 - cy).powi(2)).sqrt();
                if d <= r {
                    self.blend(x, y, c, a);
                }
            }
        }
    }

    /// A line `width` wide; `dash` (on, off) in canvas pixels makes it dashed.
    fn line(&mut self, a: (f64, f64), b: (f64, f64), width: f64, c: [u8; 3], dash: Option<(f64, f64)>) {
        let len = ((b.0 - a.0).powi(2) + (b.1 - a.1).powi(2)).sqrt();
        let steps = (len / 0.75).ceil().max(1.0) as usize;
        for i in 0..=steps {
            let t = i as f64 / steps as f64;
            if let Some((on, off)) = dash
                && (t * len) % (on + off) > on
            {
                continue;
            }
            self.disk(a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t, width / 2.0, c, 1.0);
        }
    }

    fn polyline(&mut self, points: &[(f64, f64)], width: f64, c: [u8; 3], dash: Option<(f64, f64)>) {
        if points.len() == 1 {
            self.disk(points[0].0, points[0].1, width, c, 1.0);
        }
        for w in points.windows(2) {
            self.line(w[0], w[1], width, c, dash);
        }
    }

    /// Fills between two lines over the same x (each column of pixels between them), translucent.
    fn band(&mut self, upper: &[(f64, f64)], lower: &[(f64, f64)], c: [u8; 3], a: f32) {
        for (u, l) in upper.windows(2).zip(lower.windows(2)) {
            let (x0, x1) = (u[0].0.round() as i64, u[1].0.round() as i64);
            for x in x0..x1.max(x0 + 1) {
                let t = if x1 == x0 { 0.0 } else { (x - x0) as f64 / (x1 - x0) as f64 };
                let top = u[0].1 + (u[1].1 - u[0].1) * t;
                let bottom = l[0].1 + (l[1].1 - l[0].1) * t;
                for y in top.min(bottom).round() as i64..top.max(bottom).round() as i64 {
                    self.blend(x, y, c, a);
                }
            }
        }
    }

    /// Text in the 5 by 7 font, `px` canvas pixels a font pixel, top left at (x, y).
    fn text(&mut self, x: f64, y: f64, s: &str, c: [u8; 3], px: usize, bold: bool) {
        let mut cx = x.round() as i64;
        let y = y.round() as i64;
        let px = px as i64;
        for ch in s.chars() {
            let rows = glyph(ch);
            for (ry, row) in rows.iter().enumerate() {
                for rx in 0..5i64 {
                    if row & (0b10000 >> rx) != 0 {
                        for dy in 0..px {
                            for dx in 0..px + i64::from(bold) * (px / 2).max(1) {
                                self.blend(cx + rx * px + dx, y + ry as i64 * px + dy, c, 1.0);
                            }
                        }
                    }
                }
            }
            cx += 6 * px;
        }
    }

    /// Halves the canvas into the picture, averaging each 2 by 2 block.
    fn finish(self) -> Picture {
        let (w, h) = (self.w / S, self.h / S);
        let mut rgb = vec![0u8; w * h * 3];
        for y in 0..h {
            for x in 0..w {
                for k in 0..3 {
                    let mut sum = 0u32;
                    for dy in 0..S {
                        for dx in 0..S {
                            sum += u32::from(self.rgb[((y * S + dy) * self.w + x * S + dx) * 3 + k]);
                        }
                    }
                    rgb[(y * w + x) * 3 + k] = (sum / (S * S) as u32) as u8;
                }
            }
        }
        Picture { width: w, height: h, rgb }
    }
}

/// Canvas pixels a font pixel is: text is 10 by 14 picture pixels, the title larger.
const FONT: usize = 2 * S;
const TITLE_FONT: usize = 3 * S;

fn text_width(s: &str, px: usize) -> f64 {
    (s.chars().count() * 6 * px) as f64 - px as f64
}

/// Shortens text to `chars` characters, with `..` at the end when cut.
fn clip(s: &str, chars: usize) -> String {
    if s.chars().count() <= chars {
        s.to_owned()
    } else {
        s.chars().take(chars.saturating_sub(2)).collect::<String>() + ".."
    }
}

/// A 5 by 7 pixel font for printable ASCII; anything else is drawn as `?`.
fn glyph(c: char) -> [u8; 7] {
    match c {
        ' ' => [0; 7],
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
        'a' => [0, 0, 14, 1, 15, 17, 15],
        'b' => [16, 16, 22, 25, 17, 17, 30],
        'c' => [0, 0, 14, 16, 16, 17, 14],
        'd' => [1, 1, 13, 19, 17, 17, 15],
        'e' => [0, 0, 14, 17, 31, 16, 14],
        'f' => [6, 9, 8, 28, 8, 8, 8],
        'g' => [0, 0, 15, 17, 15, 1, 14],
        'h' => [16, 16, 22, 25, 17, 17, 17],
        'i' => [4, 0, 12, 4, 4, 4, 14],
        'j' => [2, 0, 6, 2, 2, 18, 12],
        'k' => [16, 16, 18, 20, 24, 20, 18],
        'l' => [12, 4, 4, 4, 4, 4, 14],
        'm' => [0, 0, 26, 21, 21, 17, 17],
        'n' => [0, 0, 22, 25, 17, 17, 17],
        'o' => [0, 0, 14, 17, 17, 17, 14],
        'p' => [0, 0, 30, 17, 30, 16, 16],
        'q' => [0, 0, 13, 19, 15, 1, 1],
        'r' => [0, 0, 22, 25, 16, 16, 16],
        's' => [0, 0, 14, 16, 14, 1, 30],
        't' => [8, 8, 28, 8, 8, 9, 6],
        'u' => [0, 0, 17, 17, 17, 19, 13],
        'v' => [0, 0, 17, 17, 17, 10, 4],
        'w' => [0, 0, 17, 17, 21, 21, 10],
        'x' => [0, 0, 17, 10, 4, 10, 17],
        'y' => [0, 0, 17, 17, 15, 1, 14],
        'z' => [0, 0, 31, 2, 4, 8, 31],
        '.' => [0, 0, 0, 0, 0, 12, 12],
        ',' => [0, 0, 0, 0, 12, 4, 8],
        ':' => [0, 12, 12, 0, 12, 12, 0],
        ';' => [0, 12, 12, 0, 12, 4, 8],
        '-' => [0, 0, 0, 31, 0, 0, 0],
        '+' => [0, 4, 4, 31, 4, 4, 0],
        '=' => [0, 0, 31, 0, 31, 0, 0],
        '_' => [0, 0, 0, 0, 0, 0, 31],
        '%' => [24, 25, 2, 4, 8, 19, 3],
        '/' => [0, 1, 2, 4, 8, 16, 0],
        '\\' => [0, 16, 8, 4, 2, 1, 0],
        '(' => [2, 4, 8, 8, 8, 4, 2],
        ')' => [8, 4, 2, 2, 2, 4, 8],
        '[' => [14, 8, 8, 8, 8, 8, 14],
        ']' => [14, 2, 2, 2, 2, 2, 14],
        '{' => [2, 4, 4, 8, 4, 4, 2],
        '}' => [8, 4, 4, 2, 4, 4, 8],
        '<' => [2, 4, 8, 16, 8, 4, 2],
        '>' => [8, 4, 2, 1, 2, 4, 8],
        '\'' => [12, 4, 8, 0, 0, 0, 0],
        '"' => [10, 10, 0, 0, 0, 0, 0],
        '`' => [8, 4, 2, 0, 0, 0, 0],
        '!' => [4, 4, 4, 4, 4, 0, 4],
        '?' => [14, 17, 1, 2, 4, 0, 4],
        '&' => [12, 18, 20, 8, 21, 18, 13],
        '#' => [10, 10, 31, 10, 31, 10, 10],
        '$' => [4, 15, 20, 14, 5, 30, 4],
        '*' => [0, 4, 21, 14, 21, 4, 0],
        '@' => [14, 17, 1, 13, 21, 21, 14],
        '|' => [4, 4, 4, 4, 4, 4, 4],
        '~' => [0, 0, 8, 21, 2, 0, 0],
        '^' => [4, 10, 17, 0, 0, 0, 0],
        '²' => [12, 2, 4, 14, 0, 0, 0],
        _ => [14, 17, 1, 2, 4, 0, 4],
    }
}

// ---- scales ---------------------------------------------------------------------------------------------------------

/// Ticks at 1, 2 or 5 times a power of ten, about `want` of them, covering `lo` to `hi`.
fn nice_ticks(lo: f64, hi: f64, want: usize) -> (f64, f64, Vec<f64>) {
    let (lo, hi) = if hi > lo { (lo, hi) } else if lo == 0.0 { (0.0, 1.0) } else { (lo - lo.abs() * 0.1, hi + hi.abs() * 0.1) };
    let step = nice_step((hi - lo) / want.max(1) as f64);
    let (a, b) = ((lo / step).floor() * step, (hi / step).ceil() * step);
    let ticks = (0..=((b - a) / step).round() as usize).map(|i| a + i as f64 * step).collect();
    (a, b, ticks)
}

/// The step of 1, 2, 2.5 or 5 times a power of ten at or above `raw`.
fn nice_step(raw: f64) -> f64 {
    let mag = 10f64.powf(raw.log10().floor());
    [1.0, 2.0, 2.5, 5.0, 10.0].iter().map(|m| m * mag).find(|s| *s >= raw * (1.0 - 1e-12)).unwrap_or(10.0 * mag)
}

/// Ticks for counts: whole numbers only.
fn count_ticks(most: f64) -> (f64, f64, Vec<f64>) {
    let step = nice_step(most.max(1.0) / 6.0).max(1.0).round();
    let top = (most.max(1.0) / step).ceil() * step;
    (0.0, top, (0..=(top / step) as usize).map(|i| i as f64 * step).collect())
}

/// A number short enough for an axis: 1.2k, 3.4M, 0.25.
fn short(v: f64) -> String {
    let a = v.abs();
    let (n, unit) = if a >= 1e12 { (v / 1e12, "T") } else if a >= 1e9 { (v / 1e9, "B") } else if a >= 1e6 { (v / 1e6, "M") } else if a >= 1e4 { (v / 1e3, "k") } else { (v, "") };
    let mut s = if n.fract().abs() < 1e-9 { format!("{n:.0}") } else if n.abs() >= 10.0 { format!("{n:.1}") } else if n.abs() >= 1.0 { format!("{n:.2}") } else { format!("{n:.3}") };
    if s.contains('.') {
        s = s.trim_end_matches('0').trim_end_matches('.').to_owned();
    }
    if s == "-0" { "0".to_owned() } else { s + unit }
}

fn date_of_days(d: f64) -> Option<NaiveDate> {
    NaiveDate::from_num_days_from_ce_opt(d.round() as i32)
}

/// Ticks for a span of dates: whole years, months or days, about `want` of them, with their labels.
fn date_ticks(lo: f64, hi: f64, want: usize) -> Vec<(f64, String)> {
    let (Some(a), Some(b)) = (date_of_days(lo), date_of_days(hi)) else { return Vec::new() };
    let span = hi - lo;
    if span >= 60.0 {
        let months = (b.year() - a.year()) * 12 + b.month() as i32 - a.month() as i32;
        let stride = [1, 2, 3, 6, 12, 24, 60, 120].into_iter().find(|s| months / s <= want as i32).unwrap_or(120);
        let mut d = NaiveDate::from_ymd_opt(a.year(), a.month(), 1);
        if stride >= 12 {
            d = NaiveDate::from_ymd_opt(a.year(), 1, 1);
        }
        let mut out = Vec::new();
        while let Some(day) = d {
            if day > b {
                break;
            }
            let at = f64::from(day.num_days_from_ce());
            if at >= lo {
                out.push((at, if stride >= 12 { day.year().to_string() } else { day.format("%Y-%m").to_string() }));
            }
            d = day.checked_add_months(chrono::Months::new(stride as u32));
        }
        out
    } else {
        let stride = [1.0, 2.0, 7.0, 14.0].into_iter().find(|s| span / s <= want as f64).unwrap_or(30.0);
        let mut out = Vec::new();
        let mut at = lo.ceil();
        while at <= hi {
            if let Some(d) = date_of_days(at) {
                out.push((at, d.format("%m-%d").to_string()));
            }
            at += stride;
        }
        out
    }
}

/// The plot's frame on the canvas.
struct Frame {
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
}

impl Frame {
    fn x(&self, v: f64, lo: f64, hi: f64) -> f64 {
        self.left + (v - lo) / (hi - lo) * (self.right - self.left)
    }

    fn y(&self, v: f64, lo: f64, hi: f64) -> f64 {
        self.bottom - (v - lo) / (hi - lo) * (self.bottom - self.top)
    }
}

/// A legend entry: its colour, how it is drawn (line, dashed, box) and its name.
struct Entry {
    colour: [u8; 3],
    dashed: bool,
    boxed: bool,
    name: String,
}

fn legend(c: &mut Canvas, entries: &[Entry], y: f64) {
    let mut x = (70 * S) as f64;
    for e in entries {
        let mid = y + (3 * FONT) as f64 + 1.0;
        if e.boxed {
            c.rect(x, mid - (4 * S) as f64, x + (18 * S) as f64, mid + (4 * S) as f64, e.colour, if e.dashed { 0.25 } else { 1.0 });
        } else {
            c.line((x, mid), (x + (18 * S) as f64, mid), (2 * S) as f64, e.colour, e.dashed.then_some(((5 * S) as f64, (3 * S) as f64)));
        }
        let name = clip(&e.name, 32);
        c.text(x + (24 * S) as f64, y, &name, LABEL, FONT, false);
        x += (24 * S) as f64 + text_width(&name, FONT) + (22 * S) as f64;
    }
}

// ---- drawing --------------------------------------------------------------------------------------------------------

/// Draws the chart, giving the picture and what it shows in numbers.
pub fn draw(table: &Table, spec: &Spec) -> Result<(Picture, Value), String> {
    if table.rows.is_empty() {
        return Err("There are no rows to chart.".into());
    }
    if spec.ys.is_empty() {
        return Err("Say which column (or columns) of numbers to chart, in y.".into());
    }
    let mut c = Canvas::new(WIDTH * S, HEIGHT * S);
    let title = clip(spec.title.trim(), 58);
    if !title.is_empty() {
        c.text((20 * S) as f64, (16 * S) as f64, &title, TITLE, TITLE_FONT, true);
    }
    let summary = match spec.kind {
        Kind::Line | Kind::Area | Kind::Scatter => xy_chart(&mut c, table, spec)?,
        Kind::Column | Kind::Bar => category_chart(&mut c, table, spec)?,
        Kind::Histogram => histogram(&mut c, table, spec)?,
    };
    Ok((c.finish(), summary))
}

/// The frame under the title and legend, with room on the left for `label_chars` of axis labels.
fn frame_for(label_chars: usize) -> Frame {
    let left = (26 + (label_chars * 12).clamp(30, 230)) as f64 * S as f64;
    Frame { left, right: ((WIDTH - 28) * S) as f64, top: (88 * S) as f64, bottom: ((HEIGHT - 46) * S) as f64 }
}

/// The y axis: gridlines and labels from `lo` to `hi`.
fn y_axis(c: &mut Canvas, f: &Frame, ticks: &[f64], lo: f64, hi: f64) {
    for &t in ticks {
        let y = f.y(t, lo, hi);
        c.rect(f.left, y - (S as f64) / 2.0, f.right, y + (S as f64) / 2.0, if t == 0.0 { AXIS } else { GRID }, 1.0);
        let label = short(t);
        c.text(f.left - (10 * S) as f64 - text_width(&label, FONT), y - (7 * S) as f64, &label, LABEL, FONT, false);
    }
}

/// x labels under the frame, skipping any that would run into the one before.
fn x_labels(c: &mut Canvas, f: &Frame, labels: &[(f64, String)]) {
    let mut last_end = f64::NEG_INFINITY;
    for (x, label) in labels {
        let w = text_width(label, FONT);
        let start = (x - w / 2.0).clamp(f.left - (30 * S) as f64, (WIDTH * S) as f64 - w - (4 * S) as f64);
        if start < last_end + (12 * S) as f64 {
            continue;
        }
        c.rect(*x - (S as f64) / 2.0, f.bottom, *x + (S as f64) / 2.0, f.bottom + (5 * S) as f64, AXIS, 1.0);
        c.text(start, f.bottom + (12 * S) as f64, label, LABEL, FONT, false);
        last_end = start + w;
    }
}

fn xy_chart(c: &mut Canvas, table: &Table, spec: &Spec) -> Result<Value, String> {
    if spec.kind == Kind::Scatter && spec.x.is_none() {
        return Err("A scatter chart needs an x column of numbers.".into());
    }
    // A text x is categories in order: each row its own place, named by its text.
    let text_x = spec.x.filter(|&x| !table.is_numeric(x) && !table.is_dates(x));
    let series: Vec<(usize, Axis, Vec<f64>, Vec<f64>)> = spec
        .ys
        .iter()
        .take(MAX_SERIES)
        .map(|&y| {
            let (axis, xs, ys) = stats::series(table, if text_x.is_some() { None } else { spec.x }, y);
            (y, axis, xs, ys)
        })
        .collect();
    if series.iter().all(|s| s.3.is_empty()) {
        return Err("The y columns hold no numbers.".into());
    }
    if series.iter().any(|s| s.3.len() > MAX_POINTS) {
        return Err(format!("That is more than {MAX_POINTS} points: group or sample the rows first (with sql)."));
    }
    let axis = series[0].1;
    let fc = match (spec.forecast, spec.kind) {
        (Some((periods, season, level)), Kind::Line | Kind::Area) => Some(stats::forecast(table, if text_x.is_some() { None } else { spec.x }, spec.ys[0], periods, season, level)?),
        (Some(_), _) => return Err("A forecast is drawn on a line or area chart.".into()),
        _ => None,
    };
    let line = if spec.trend { stats::fit_line(&series[0].2, &series[0].3) } else { None };
    // The ranges, forecast included.
    let all_x = series.iter().flat_map(|s| s.2.iter().copied());
    let mut xs_lo = f64::INFINITY;
    let mut xs_hi = f64::NEG_INFINITY;
    for v in all_x {
        xs_lo = xs_lo.min(v);
        xs_hi = xs_hi.max(v);
    }
    let fc_x: Vec<f64> = fc.as_ref().map_or_else(Vec::new, |f| {
        let last = f.xs.last().copied().unwrap_or(0.0);
        f.ahead.iter().enumerate().map(|(i, (x, ..))| x.as_str().and_then(stats::date_of).map_or_else(|| x.as_f64().unwrap_or(last + (i + 1) as f64), |d| f64::from(d.num_days_from_ce()))).collect()
    });
    if let Some(&hi) = fc_x.last() {
        xs_hi = xs_hi.max(hi);
    }
    let mut ys_lo = f64::INFINITY;
    let mut ys_hi = f64::NEG_INFINITY;
    for v in series.iter().flat_map(|s| s.3.iter().copied()).chain(fc.iter().flat_map(|f| f.ahead.iter().flat_map(|a| [a.2, a.3]))) {
        ys_lo = ys_lo.min(v);
        ys_hi = ys_hi.max(v);
    }
    if spec.kind == Kind::Area {
        ys_lo = ys_lo.min(0.0);
        ys_hi = ys_hi.max(0.0);
    }
    let (ylo, yhi, yt) = nice_ticks(ys_lo, ys_hi, 6);
    let f = frame_for(yt.iter().map(|t| short(*t).len()).max().unwrap_or(3));
    let (xlo, xhi) = if xs_hi > xs_lo { (xs_lo, xs_hi) } else { (xs_lo - 1.0, xs_hi + 1.0) };
    let (xlo, xhi) = if spec.kind == Kind::Scatter {
        let (a, b, _) = nice_ticks(xlo, xhi, 8);
        (a, b)
    } else {
        (xlo, xhi)
    };
    y_axis(c, &f, &yt, ylo, yhi);
    let labels: Vec<(f64, String)> = match (axis, text_x) {
        (_, Some(tx)) => {
            let names = table.texts(tx);
            let every = (names.len() / 12).max(1);
            series[0].2.iter().enumerate().filter(|(i, _)| i % every == 0).map(|(_, &x)| (f.x(x, xlo, xhi), clip(names.get(x as usize - 1).map_or("", String::as_str), 14))).collect()
        }
        (Axis::Dates, _) => date_ticks(xlo, xhi, 8).into_iter().map(|(x, l)| (f.x(x, xlo, xhi), l)).collect(),
        _ => nice_ticks(xlo, xhi, 8).2.into_iter().filter(|t| *t >= xlo - 1e-9 && *t <= xhi + 1e-9).map(|t| (f.x(t, xlo, xhi), short(t))).collect(),
    };
    c.rect(f.left, f.bottom - (S as f64) / 2.0, f.right, f.bottom + (S as f64) / 2.0, AXIS, 1.0);
    x_labels(c, &f, &labels);
    let mut entries = Vec::new();
    let mut summary_series = Vec::new();
    for (i, (y, _, xs, ys)) in series.iter().enumerate() {
        let colour = PALETTE[i % MAX_SERIES];
        let points: Vec<(f64, f64)> = xs.iter().zip(ys).map(|(x, v)| (f.x(*x, xlo, xhi), f.y(*v, ylo, yhi))).collect();
        match spec.kind {
            Kind::Scatter => {
                let r = if points.len() > 2000 { 2.0 } else { 3.5 } * S as f64;
                for p in &points {
                    c.disk(p.0, p.1, r, colour, 0.9);
                }
            }
            _ => {
                if spec.kind == Kind::Area {
                    let base: Vec<(f64, f64)> = points.iter().map(|p| (p.0, f.y(0.0, ylo, yhi))).collect();
                    c.band(&points, &base, colour, 0.18);
                }
                c.polyline(&points, (2 * S) as f64 + 0.5, colour, None);
                if points.len() <= 40 {
                    for p in &points {
                        c.disk(p.0, p.1, (3 * S) as f64 + 0.5, BG, 1.0);
                        c.disk(p.0, p.1, (2 * S) as f64 + 0.5, colour, 1.0);
                    }
                }
            }
        }
        entries.push(Entry { colour, dashed: false, boxed: false, name: table.columns[*y].clone() });
        let mut s = json!({ "y": table.columns[*y], "points": ys.len() });
        if !ys.is_empty() {
            let sorted = { let mut v = ys.clone(); v.sort_by(f64::total_cmp); v };
            s["min"] = stats::round(sorted[0], 6);
            s["max"] = stats::round(sorted[sorted.len() - 1], 6);
            s["first"] = stats::round(ys[0], 6);
            s["last"] = stats::round(ys[ys.len() - 1], 6);
        }
        summary_series.push(s);
    }
    let mut summary = json!({ "chart": format!("{:?}", spec.kind).to_lowercase(), "x": spec.x.map_or("row order", |x| table.columns[x].as_str()), "series": summary_series });
    if let Some(l) = line {
        let ends = [(xlo, l.intercept + l.slope * xlo), (xhi, l.intercept + l.slope * xhi)];
        let pts: Vec<(f64, f64)> = ends.iter().map(|(x, v)| (f.x(*x, xlo, xhi), f.y(v.clamp(ylo, yhi), ylo, yhi))).collect();
        c.line(pts[0], pts[1], (2 * S) as f64, FIT, Some(((7 * S) as f64, (5 * S) as f64)));
        entries.push(Entry { colour: FIT, dashed: true, boxed: false, name: format!("Trend (r² {:.2})", l.r2) });
        summary["trend"] = json!({ "slope": stats::round(l.slope, 6), "slope_per": match axis { Axis::Dates => "day", Axis::Numbers => "unit of x", Axis::Order => "row" }, "intercept": stats::round(l.intercept, 6), "r2": stats::round(l.r2, 4), "p_value": stats::round(l.p_value, 3) });
    }
    if let Some(fc) = &fc {
        let colour = PALETTE[0];
        let joint = (f.x(fc.xs.last().copied().unwrap_or(xlo), xlo, xhi), f.y(fc.ys.last().copied().unwrap_or(0.0), ylo, yhi));
        let mid: Vec<(f64, f64)> = std::iter::once(joint).chain(fc_x.iter().zip(&fc.ahead).map(|(x, a)| (f.x(*x, xlo, xhi), f.y(a.1, ylo, yhi)))).collect();
        let upper: Vec<(f64, f64)> = std::iter::once(joint).chain(fc_x.iter().zip(&fc.ahead).map(|(x, a)| (f.x(*x, xlo, xhi), f.y(a.3, ylo, yhi)))).collect();
        let lower: Vec<(f64, f64)> = std::iter::once(joint).chain(fc_x.iter().zip(&fc.ahead).map(|(x, a)| (f.x(*x, xlo, xhi), f.y(a.2, ylo, yhi)))).collect();
        c.band(&upper, &lower, colour, 0.16);
        c.polyline(&mid, (2 * S) as f64 + 0.5, colour, Some(((6 * S) as f64, (4 * S) as f64)));
        let pct = (fc.level * 100.0).round();
        entries.push(Entry { colour, dashed: true, boxed: false, name: "Forecast".into() });
        entries.push(Entry { colour, dashed: true, boxed: true, name: format!("{pct}% interval") });
        summary["forecast"] = json!({ "season": fc.model.season, "interval": format!("{pct}%"),
            "points": fc.ahead.iter().map(|(x, v, lo, hi)| json!({ "x": x, "value": stats::round(*v, 6), "low": stats::round(*lo, 6), "high": stats::round(*hi, 6) })).collect::<Vec<_>>() });
    }
    if entries.len() > 1 || spec.title.trim().is_empty() {
        legend(c, &entries, (54 * S) as f64);
    }
    Ok(summary)
}

fn category_chart(c: &mut Canvas, table: &Table, spec: &Spec) -> Result<Value, String> {
    let names: Vec<String> = match spec.x {
        Some(x) => table.texts(x),
        None => (1..=table.rows.len()).map(|i| i.to_string()).collect(),
    };
    let ys: Vec<usize> = spec.ys.iter().copied().take(MAX_SERIES).collect();
    let values: Vec<Vec<Option<f64>>> = ys.iter().map(|&y| table.numbers(y)).collect();
    let mut order: Vec<usize> = (0..table.rows.len()).filter(|&r| values.iter().any(|v| v[r].is_some())).collect();
    match spec.sort.as_deref() {
        Some("desc") => order.sort_by(|&a, &b| values[0][b].unwrap_or(f64::NEG_INFINITY).total_cmp(&values[0][a].unwrap_or(f64::NEG_INFINITY))),
        Some("asc") => order.sort_by(|&a, &b| values[0][a].unwrap_or(f64::INFINITY).total_cmp(&values[0][b].unwrap_or(f64::INFINITY))),
        _ => {}
    }
    let all = order.len();
    if let Some(top) = spec.top {
        order.truncate(top.max(1));
    }
    if order.is_empty() {
        return Err("The y columns hold no numbers.".into());
    }
    if order.len() > MAX_CATEGORIES {
        return Err(format!("That is {} categories; a chart shows at most {MAX_CATEGORIES}. Add up rows by category with sql (GROUP BY), or give top with sort.", order.len()));
    }
    let mut lo = 0.0f64;
    let mut hi = 0.0f64;
    for v in values.iter().flat_map(|v| order.iter().filter_map(|&r| v[r])) {
        lo = lo.min(v);
        hi = hi.max(v);
    }
    let (vlo, vhi, ticks) = nice_ticks(lo, hi, 6);
    let horizontal = spec.kind == Kind::Bar;
    let n = order.len() as f64;
    let k = ys.len() as f64;
    let f = if horizontal {
        frame_for(order.iter().map(|&r| names[r].chars().count().min(18)).max().unwrap_or(4))
    } else {
        frame_for(ticks.iter().map(|t| short(*t).len()).max().unwrap_or(3))
    };
    if horizontal {
        // Values across, categories down from the top.
        for &t in &ticks {
            let x = f.x(t, vlo, vhi);
            c.rect(x - (S as f64) / 2.0, f.top, x + (S as f64) / 2.0, f.bottom, if t == 0.0 { AXIS } else { GRID }, 1.0);
        }
        let labels: Vec<(f64, String)> = ticks.iter().map(|t| (f.x(*t, vlo, vhi), short(*t))).collect();
        x_labels(c, &f, &labels);
        let band = (f.bottom - f.top) / n;
        let every = ((14 * S) as f64 / band).ceil().max(1.0) as usize;
        for (i, &r) in order.iter().enumerate() {
            let y0 = f.top + band * i as f64;
            let bar = band * 0.72 / k;
            for (j, v) in values.iter().enumerate() {
                if let Some(v) = v[r] {
                    let top = y0 + band * 0.14 + bar * j as f64;
                    c.rect(f.x(0f64.clamp(vlo, vhi), vlo, vhi), top, f.x(v, vlo, vhi), top + bar - S as f64, PALETTE[j], 1.0);
                }
            }
            if i % every == 0 {
                let label = clip(&names[r], 18);
                c.text(f.left - (10 * S) as f64 - text_width(&label, FONT), y0 + band / 2.0 - (7 * S) as f64, &label, LABEL, FONT, false);
            }
        }
    } else {
        y_axis(c, &f, &ticks, vlo, vhi);
        let band = (f.right - f.left) / n;
        let bar = band * 0.72 / k;
        let mut labels = Vec::new();
        for (i, &r) in order.iter().enumerate() {
            let x0 = f.left + band * i as f64;
            for (j, v) in values.iter().enumerate() {
                if let Some(v) = v[r] {
                    let left = x0 + band * 0.14 + bar * j as f64;
                    c.rect(left, f.y(0f64.clamp(vlo, vhi), vlo, vhi), left + bar - S as f64, f.y(v, vlo, vhi), PALETTE[j], 1.0);
                }
            }
            labels.push((x0 + band / 2.0, clip(&names[r], 14)));
        }
        x_labels(c, &f, &labels);
    }
    let entries: Vec<Entry> = ys.iter().enumerate().map(|(j, &y)| Entry { colour: PALETTE[j], dashed: false, boxed: true, name: table.columns[y].clone() }).collect();
    if entries.len() > 1 || spec.title.trim().is_empty() {
        legend(c, &entries, (54 * S) as f64);
    }
    let rows: Vec<Value> = order
        .iter()
        .map(|&r| {
            let mut o = serde_json::Map::new();
            o.insert("category".into(), json!(names[r]));
            for (j, &y) in ys.iter().enumerate() {
                o.insert(table.columns[y].clone(), values[j][r].map_or(Value::Null, |v| stats::round(v, 6)));
            }
            Value::Object(o)
        })
        .collect();
    Ok(json!({ "chart": if horizontal { "bar" } else { "column" }, "categories": order.len(), "of": all, "values": rows }))
}

fn histogram(c: &mut Canvas, table: &Table, spec: &Spec) -> Result<Value, String> {
    let y = spec.ys[0];
    let vals: Vec<f64> = table.numbers(y).into_iter().flatten().collect();
    if vals.len() < 2 {
        return Err("A histogram needs at least two numbers.".into());
    }
    let mut sorted = vals.clone();
    sorted.sort_by(f64::total_cmp);
    let (lo, hi) = (sorted[0], sorted[sorted.len() - 1]);
    // Freedman-Diaconis, or Sturges when the quartiles are equal; between 5 and 60 bins.
    let iqr = stats::quantile(&sorted, 0.75) - stats::quantile(&sorted, 0.25);
    let n = vals.len() as f64;
    let auto = if iqr > 0.0 { ((hi - lo) / (2.0 * iqr / n.cbrt())).ceil() } else { n.log2().ceil() + 1.0 };
    let want = spec.bins.unwrap_or(auto as usize).clamp(1, MAX_CATEGORIES);
    // Bins of a round width, starting on a multiple of it, so their edges read as plain numbers.
    let width = if hi > lo { nice_step((hi - lo) / want as f64) } else { 1.0 };
    let blo = (lo / width).floor() * width;
    let bins = (((hi - blo) / width).floor() as usize + 1).clamp(1, MAX_CATEGORIES + 1);
    let mut counts = vec![0usize; bins];
    for v in &vals {
        let i = (((v - blo) / width).floor() as usize).min(bins - 1);
        counts[i] += 1;
    }
    let most = counts.iter().copied().max().unwrap_or(1) as f64;
    let (clo, chi, ticks) = count_ticks(most);
    let f = frame_for(ticks.iter().map(|t| short(*t).len()).max().unwrap_or(3));
    y_axis(c, &f, &ticks, clo, chi);
    for (i, &k) in counts.iter().enumerate() {
        let x0 = f.x(blo + width * i as f64, blo, blo + width * bins as f64);
        let x1 = f.x(blo + width * (i + 1) as f64, blo, blo + width * bins as f64);
        c.rect(x0 + S as f64, f.y(k as f64, clo, chi), x1 - S as f64, f.bottom, PALETTE[0], 1.0);
    }
    let (_, _, xt) = nice_ticks(blo, blo + width * bins as f64, 8);
    let labels: Vec<(f64, String)> = xt.iter().filter(|t| **t <= blo + width * bins as f64 + 1e-9).map(|t| (f.x(*t, blo, blo + width * bins as f64), short(*t))).collect();
    c.rect(f.left, f.bottom - (S as f64) / 2.0, f.right, f.bottom + (S as f64) / 2.0, AXIS, 1.0);
    x_labels(c, &f, &labels);
    if spec.title.trim().is_empty() {
        legend(c, &[Entry { colour: PALETTE[0], dashed: false, boxed: true, name: format!("{} (count)", table.columns[y]) }], (54 * S) as f64);
    }
    Ok(json!({ "chart": "histogram", "y": table.columns[y], "values": vals.len(), "bin_width": stats::round(width, 6),
        "bins": counts.iter().enumerate().map(|(i, k)| json!({ "from": stats::round(blo + width * i as f64, 6), "to": stats::round(blo + width * (i + 1) as f64, 6), "count": k })).collect::<Vec<_>>() }))
}

/// The picture as a PNG.
pub fn png_of(p: &Picture) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, p.width as u32, p.height as u32);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(&p.rgb).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table(columns: &[&str], rows: Vec<Vec<Value>>) -> Table {
        Table { columns: columns.iter().map(|c| (*c).to_owned()).collect(), rows }
    }

    fn spec(kind: Kind, x: Option<usize>, ys: Vec<usize>) -> Spec {
        Spec { kind, x, ys, title: "Test".into(), trend: false, forecast: None, bins: None, sort: None, top: None }
    }

    /// How many pixels are near a colour.
    fn count(p: &Picture, c: [u8; 3]) -> usize {
        p.rgb.chunks(3).filter(|px| px.iter().zip(c).all(|(a, b)| (i32::from(*a) - i32::from(b)).abs() < 24)).count()
    }

    fn months(n: i32) -> Table {
        let rows = (0..n)
            .map(|i| {
                let d = NaiveDate::from_ymd_opt(2022 + i / 12, (i % 12) as u32 + 1, 1).unwrap();
                vec![json!(d.to_string()), json!(100.0 + 2.0 * f64::from(i) + 15.0 * (f64::from(i) * std::f64::consts::PI / 6.0).sin()), json!(50.0 + f64::from(i))]
            })
            .collect();
        table(&["Month", "Sales", "Costs"], rows)
    }

    #[test]
    fn a_line_with_a_forecast_draws_both_and_gives_the_numbers() {
        let t = months(36);
        let mut s = spec(Kind::Line, Some(0), vec![1]);
        s.forecast = Some((6, None, 0.9));
        let (p, summary) = draw(&t, &s).unwrap();
        assert_eq!((p.width, p.height), (WIDTH, HEIGHT));
        assert!(count(&p, PALETTE[0]) > 1500, "the line and its forecast are drawn");
        assert_eq!(summary["forecast"]["points"].as_array().unwrap().len(), 6);
        assert_eq!(summary["forecast"]["points"][0]["x"], "2025-01-01");
        assert_eq!(summary["forecast"]["interval"], "90%");
        assert_eq!(summary["series"][0]["points"], 36);
        let png = png_of(&p).unwrap();
        assert!(png.starts_with(b"\x89PNG"));
    }

    #[test]
    fn each_kind_draws() {
        let t = months(24);
        for kind in [Kind::Line, Kind::Area, Kind::Column, Kind::Bar, Kind::Scatter, Kind::Histogram] {
            let x = if kind == Kind::Scatter { Some(2) } else { Some(0) };
            let mut s = spec(kind, x, vec![1, 2]);
            s.trend = kind == Kind::Scatter;
            let (p, summary) = draw(&t, &s).unwrap_or_else(|e| panic!("{kind:?}: {e}"));
            assert!(count(&p, PALETTE[0]) > 200, "{kind:?} draws its first series");
            if matches!(kind, Kind::Line | Kind::Area | Kind::Column | Kind::Bar) {
                assert!(count(&p, PALETTE[1]) > 200, "{kind:?} draws its second series");
            }
            if kind == Kind::Scatter {
                assert!(summary["trend"]["r2"].as_f64().unwrap() > 0.4, "{summary}");
            }
        }
    }

    #[test]
    fn categories_sort_and_cut_to_the_top() {
        let rows = [("Rent", 1200.0), ("Food", 310.0), ("Bus", 45.0), ("Fun", 2000.0)].iter().map(|(a, b)| vec![json!(a), json!(b)]).collect();
        let t = table(&["Item", "Cost"], rows);
        let mut s = spec(Kind::Bar, Some(0), vec![1]);
        s.sort = Some("desc".into());
        s.top = Some(2);
        let (_, summary) = draw(&t, &s).unwrap();
        assert_eq!(summary["values"], json!([{ "category": "Fun", "Cost": 2000 }, { "category": "Rent", "Cost": 1200 }]));
        assert_eq!(summary["of"], 4);
        let many = table(&["n", "v"], (0..100).map(|i| vec![json!(i.to_string()), json!(i)]).collect());
        assert!(draw(&many, &spec(Kind::Column, Some(0), vec![1])).unwrap_err().contains("GROUP BY"));
    }

    #[test]
    fn histogram_counts_every_value() {
        let t = table(&["v"], (0..200).map(|i| vec![json!(f64::from(i % 37))]).collect());
        let (_, summary) = draw(&t, &spec(Kind::Histogram, None, vec![0])).unwrap();
        let total: u64 = summary["bins"].as_array().unwrap().iter().map(|b| b["count"].as_u64().unwrap()).sum();
        assert_eq!(total, 200);
    }

    #[test]
    fn ticks_and_numbers_read_well() {
        assert_eq!(nice_ticks(3.0, 97.0, 5).2, vec![0.0, 20.0, 40.0, 60.0, 80.0, 100.0]);
        assert_eq!((short(1500.0), short(25_000.0), short(3_400_000.0), short(0.25), short(-12.5)), ("1500".into(), "25k".into(), "3.4M".into(), "0.25".into(), "-12.5".into()));
        let a = f64::from(NaiveDate::from_ymd_opt(2022, 1, 1).unwrap().num_days_from_ce());
        let b = f64::from(NaiveDate::from_ymd_opt(2024, 12, 1).unwrap().num_days_from_ce());
        let ticks = date_ticks(a, b, 8);
        assert_eq!(ticks.first().map(|t| t.1.as_str()), Some("2022-01"));
        assert!(ticks.len() <= 9);
    }
}
