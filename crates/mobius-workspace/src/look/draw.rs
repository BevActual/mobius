//! A page drawn to a picture for the agent to look at: shapes, lines, pictures as grey boxes, charts as bars, tables as
//! grids, words in the computer's own font (as grey bars of each line when it has none), and each problem ringed in
//! red with its number. It is a sketch for judging layout, not the app's exact rendering.
use ab_glyph::{Font, PxScale, ScaleFont, point};
use base64::Engine;
use tiny_skia::{Color, FillRule, Paint, Path, PathBuilder, Pixmap, Rect, Stroke, Transform};

use super::{Align, Item, Kind, Measure, Page, Rgba, Words, set_words};

/// The longest side of a picture, in px.
const MOST: f32 = 1280.0;
/// A place on the page: x, y, width, height.
pub type Area = (f32, f32, f32, f32);
const MARK: Rgba = Rgba(0xe5, 0x1c, 0x23, 255);

fn paint(c: Rgba, opacity: f32) -> Paint<'static> {
    let mut p = Paint::default();
    let a = (f32::from(c.3) * opacity.clamp(0.0, 1.0)).round().clamp(0.0, 255.0) as u8;
    p.set_color_rgba8(c.0, c.1, c.2, a);
    p.anti_alias = true;
    p
}

fn rounded(x: f32, y: f32, w: f32, h: f32, r: f32) -> Option<Path> {
    let r = r.min(w / 2.0).min(h / 2.0).max(0.0);
    if r < 0.5 {
        return Some(PathBuilder::from_rect(Rect::from_xywh(x, y, w.max(0.5), h.max(0.5))?));
    }
    let mut b = PathBuilder::new();
    b.move_to(x + r, y);
    b.line_to(x + w - r, y);
    b.quad_to(x + w, y, x + w, y + r);
    b.line_to(x + w, y + h - r);
    b.quad_to(x + w, y + h, x + w - r, y + h);
    b.line_to(x + r, y + h);
    b.quad_to(x, y + h, x, y + h - r);
    b.line_to(x, y + r);
    b.quad_to(x, y, x + r, y);
    b.close();
    b.finish()
}

fn line(x0: f32, y0: f32, x1: f32, y1: f32) -> Option<Path> {
    let mut b = PathBuilder::new();
    b.move_to(x0, y0);
    b.line_to(x1, y1);
    b.finish()
}

struct Canvas<'a> {
    pix: Pixmap,
    s: f32,
    m: &'a dyn Measure,
}

impl Canvas<'_> {
    fn t(&self) -> Transform {
        Transform::from_scale(self.s, self.s)
    }

    fn fill(&mut self, path: Option<Path>, c: Rgba, opacity: f32) {
        if let Some(p) = path {
            let t = self.t();
            self.pix.fill_path(&p, &paint(c, opacity), FillRule::Winding, t, None);
        }
    }

    fn stroke(&mut self, path: Option<Path>, c: Rgba, width: f32) {
        if let Some(p) = path {
            let t = self.t();
            self.pix.stroke_path(&p, &paint(c, 1.0), &Stroke { width, ..Stroke::default() }, t, None);
        }
    }

    /// Lays one pixel of `c` at `cover` (0..1) over what is there; the picture is opaque throughout.
    fn blend(&mut self, x: i64, y: i64, c: Rgba, cover: f32) {
        let (w, h) = (i64::from(self.pix.width()), i64::from(self.pix.height()));
        if x < 0 || y < 0 || x >= w || y >= h {
            return;
        }
        let a = (cover * f32::from(c.3) / 255.0).clamp(0.0, 1.0);
        let at = usize::try_from((y * w + x) * 4).unwrap_or(0);
        let data = self.pix.data_mut();
        for (k, v) in [c.0, c.1, c.2].into_iter().enumerate() {
            let old = f32::from(data[at + k]);
            data[at + k] = (old * (1.0 - a) + f32::from(v) * a).round().clamp(0.0, 255.0) as u8;
        }
        data[at + 3] = 255;
    }

    /// Words laid out as `set_words` lays them out, from (x, y) in the page's px.
    fn words(&mut self, item: &Item, words: &Words) {
        let set = set_words(words, item.w, self.m);
        let lh = words.size * words.line_height;
        let room = item.h - 2.0 * words.pad_y;
        let top = if words.middle { item.y + words.pad_y + (room - set.height) / 2.0 } else { item.y + words.pad_y };
        for (n, (text, width)) in set.lines.iter().enumerate() {
            let x = match words.align {
                Align::Left => item.x + words.pad_x,
                Align::Center => item.x + (item.w - width) / 2.0,
                Align::Right => item.x + item.w - words.pad_x - width,
            };
            let y = top + n as f32 * lh;
            self.line_of_words(text, x, y, lh, words.size, words.weight, words.color, *width);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn line_of_words(&mut self, text: &str, x: f32, y: f32, lh: f32, size: f32, weight: f32, color: Rgba, width: f32) {
        let s = self.s;
        let Some(font) = self.m.font(weight >= 600.0) else {
            // No font: a bar as long as the line, where its letters would be.
            if !text.trim().is_empty() {
                let bar = Rect::from_xywh(x, y + (lh - size * 0.55) / 2.0, width.max(1.0), size * 0.55);
                self.fill(bar.map(PathBuilder::from_rect), color, 0.55);
            }
            return;
        };
        let scaled = font.as_scaled(PxScale::from(size * s));
        let baseline = (y + (lh - size) / 2.0) * s + scaled.ascent() * 0.92 + (size * s - (scaled.ascent() - scaled.descent())) / 2.0;
        let mut pen = x * s;
        let mut last = None;
        let mut glyphs = Vec::new();
        for c in text.chars() {
            let id = scaled.glyph_id(c);
            if let Some(prev) = last {
                pen += scaled.kern(prev, id);
            }
            glyphs.push(id.with_scale_and_position(PxScale::from(size * s), point(pen, baseline)));
            pen += scaled.h_advance(id);
            last = Some(id);
        }
        for g in glyphs {
            if let Some(outline) = font.outline_glyph(g) {
                let b = outline.px_bounds();
                let mut px = Vec::new();
                outline.draw(|gx, gy, cover| px.push((b.min.x as i64 + i64::from(gx), b.min.y as i64 + i64::from(gy), cover)));
                for (gx, gy, cover) in px {
                    self.blend(gx, gy, color, cover);
                }
            }
        }
    }

    fn item(&mut self, item: &Item) {
        let (x, y, w, h) = (item.x, item.y, item.w, item.h);
        match item.kind {
            Kind::Rect | Kind::Other | Kind::Text => {
                if let Some(f) = item.fill {
                    self.fill(rounded(x, y, w, h, item.radius), f, item.opacity);
                }
            }
            Kind::Ellipse => {
                if let Some(f) = item.fill {
                    self.fill(Rect::from_xywh(x, y, w.max(0.5), h.max(0.5)).and_then(PathBuilder::from_oval), f, item.opacity);
                }
            }
            Kind::Line => {
                let (c, sw) = item.stroke.unwrap_or((Rgba::BLACK, 1.0));
                let (y0, y1) = if item.flip { (y + h, y) } else { (y, y + h) };
                self.stroke(line(x, y0, x + w, y1), c, sw * self.s);
                return;
            }
            Kind::Image => {
                let grey = Rgba(0xc8, 0xc8, 0xcc, 255);
                self.fill(rounded(x, y, w, h, item.radius), grey, item.opacity);
                let cross = if item.missing { MARK } else { Rgba(0x9a, 0x9a, 0xa0, 255) };
                self.stroke(line(x, y, x + w, y + h), cross, 1.5);
                self.stroke(line(x, y + h, x + w, y), cross, 1.5);
            }
            Kind::Chart => {
                let c = item.fill.unwrap_or(Rgba::BLACK);
                let most = item.values.iter().copied().fold(0.0_f32, f32::max).max(f32::EPSILON);
                let n = item.values.len().max(1) as f32;
                let slot = w / n;
                for (i, v) in item.values.iter().enumerate() {
                    let bh = (v.max(0.0) / most) * h * 0.9;
                    self.fill(Rect::from_xywh(x + slot * i as f32 + slot * 0.15, y + h - bh, slot * 0.7, bh.max(0.5)).map(PathBuilder::from_rect), c, 0.8);
                }
                self.stroke(line(x, y + h, x + w, y + h), c, 1.0);
            }
            Kind::Table => {
                let rows = item.cells.len().max(1);
                let cols = item.cells.iter().map(Vec::len).max().unwrap_or(1).max(1);
                let (rh, cw) = (h / rows as f32, w / cols as f32);
                let (lc, _) = item.stroke.unwrap_or((Rgba(0x88, 0x88, 0x88, 255), 1.0));
                if let Some(f) = item.fill {
                    self.fill(Rect::from_xywh(x, y, w, rh).map(PathBuilder::from_rect), f, 1.0);
                }
                for r in 0..=rows {
                    self.stroke(line(x, y + rh * r as f32, x + w, y + rh * r as f32), lc, 1.0);
                }
                for c in 0..=cols {
                    self.stroke(line(x + cw * c as f32, y, x + cw * c as f32, y + h), lc, 1.0);
                }
                let size = (rh * 0.55).min(28.0);
                for (r, row) in item.cells.iter().enumerate() {
                    for (c, cell) in row.iter().enumerate() {
                        let text: String = cell.chars().take(24).collect();
                        let width = self.m.width(&text, size, 400.0);
                        self.line_of_words(&text, x + cw * c as f32 + size * 0.3, y + rh * r as f32, rh, size, if r == 0 { 700.0 } else { 400.0 }, lc, width);
                    }
                }
            }
        }
        if let Some((c, sw)) = item.stroke.filter(|_| item.kind != Kind::Table) {
            let path = if item.kind == Kind::Ellipse { Rect::from_xywh(x, y, w.max(0.5), h.max(0.5)).and_then(PathBuilder::from_oval) } else { rounded(x + sw / 2.0, y + sw / 2.0, w - sw, h - sw, item.radius) };
            self.stroke(path, c, sw * self.s);
        }
        if let Some(words) = &item.words {
            self.words(item, words);
        }
    }

    fn mark(&mut self, n: usize, at: Area) {
        let (x, y, w, h) = at;
        let s = self.s;
        self.stroke(rounded(x - 3.0, y - 3.0, w + 6.0, h + 6.0, 4.0), MARK, 2.5);
        // The number in a red dot, kept on the picture.
        let r = 11.0 / s;
        let cx = (x - 3.0).clamp(r, self.pix.width() as f32 / s - r);
        let cy = (y - 3.0).clamp(r, self.pix.height() as f32 / s - r);
        self.fill(PathBuilder::from_circle(cx, cy, r), MARK, 1.0);
        let label = n.to_string();
        let size = 13.0 / s;
        let width = self.m.width(&label, size, 700.0);
        self.line_of_words(&label, cx - width / 2.0, cy - r, 2.0 * r, size, 700.0, Rgba::WHITE, width);
    }
}

/// The page as a PNG, its problems marked: each `(number, where)`.
pub fn png(page: &Page, marks: &[(usize, Area)], m: &dyn Measure) -> Option<Vec<u8>> {
    let s = (MOST / page.w.max(page.h)).clamp(0.05, 2.0);
    let (pw, ph) = ((page.w * s).ceil().max(1.0) as u32, (page.h * s).ceil().max(1.0) as u32);
    let mut pix = Pixmap::new(pw, ph)?;
    pix.fill(Color::from_rgba8(page.bg.0, page.bg.1, page.bg.2, 255));
    let mut canvas = Canvas { pix, s, m };
    for item in &page.items {
        canvas.item(item);
    }
    for (n, at) in marks {
        canvas.mark(*n, *at);
    }
    canvas.pix.encode_png().ok()
}

pub fn png_data_url(page: &Page, marks: &[(usize, Area)], m: &dyn Measure) -> Option<String> {
    png(page, marks, m).map(|bytes| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}
