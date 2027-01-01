//! Mobius looking at what it made before the person sees it (docs/design/agent-skills.md, "Visual self-check").
//!
//! A design (`designs/…/*.json`) or a deck (`slides/…/*.md`) is laid out here as the apps lay it out (boxes, wrapped
//! words, the slide's column of title, bullets and text), then checked for what a person would see at a glance: words
//! cut off or spilling out of their box, words over other words, things off the frame, words too faint on what is
//! behind them, words too small to read, a picture whose file is missing, and edges that nearly line up. A document
//! (`docs/…/*.md`) is checked for what goes wrong in its shape: tables with ragged rows, headings that skip a level,
//! missing pictures.
//!
//! `look.check` gives the agent the problems and a picture of each page with the problems ringed and numbered, so a
//! model that sees can judge the rest itself. The write tools add the new problems to their own result (`after_change`),
//! so the agent fixes them in the same turn, before the person is shown the change.
use std::path::Path;

use serde_json::{Value, json};

mod docs;
pub mod draw;
pub mod picture;
mod sources;
pub mod text;

pub use sources::slide_count;
pub use text::{Fonts, Measure};

/// A colour, 0..=255 each, alpha included.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgba(pub u8, pub u8, pub u8, pub u8);

impl Rgba {
    pub const WHITE: Rgba = Rgba(255, 255, 255, 255);
    pub const BLACK: Rgba = Rgba(0, 0, 0, 255);

    /// `#rgb`, `#rrggbb` or `#rrggbbaa`.
    pub fn hex(s: &str) -> Option<Rgba> {
        let h = s.trim().strip_prefix('#')?;
        if !h.chars().all(|c| c.is_ascii_hexdigit()) {
            return None;
        }
        let byte = |i: usize| u8::from_str_radix(h.get(i..i + 2).unwrap_or("00"), 16).ok();
        match h.len() {
            3 => {
                let d = |i: usize| u8::from_str_radix(h.get(i..=i).unwrap_or("0"), 16).ok().map(|v| v * 17);
                Some(Rgba(d(0)?, d(1)?, d(2)?, 255))
            }
            6 => Some(Rgba(byte(0)?, byte(2)?, byte(4)?, 255)),
            8 => Some(Rgba(byte(0)?, byte(2)?, byte(4)?, byte(6)?)),
            _ => None,
        }
    }

    /// The middle of two colours (a gradient seen as one colour).
    pub fn mix(self, o: Rgba) -> Rgba {
        let m = |a: u8, b: u8| u8::try_from((u16::from(a) + u16::from(b)) / 2).unwrap_or(255);
        Rgba(m(self.0, o.0), m(self.1, o.1), m(self.2, o.2), m(self.3, o.3))
    }

    /// This colour laid over `under`.
    pub fn over(self, under: Rgba) -> Rgba {
        let a = f32::from(self.3) / 255.0;
        let c = |f: u8, b: u8| (f32::from(f) * a + f32::from(b) * (1.0 - a)).round().clamp(0.0, 255.0) as u8;
        Rgba(c(self.0, under.0), c(self.1, under.1), c(self.2, under.2), 255)
    }

    fn luminance(self) -> f32 {
        let l = |c: u8| {
            let c = f32::from(c) / 255.0;
            if c <= 0.039_28 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
        };
        0.2126 * l(self.0) + 0.7152 * l(self.1) + 0.0722 * l(self.2)
    }

    /// WCAG's contrast ratio, 1 to 21.
    pub fn contrast(self, o: Rgba) -> f32 {
        let (a, b) = (self.luminance(), o.luminance());
        (a.max(b) + 0.05) / (a.min(b) + 0.05)
    }

    pub fn css(self) -> String {
        format!("#{:02x}{:02x}{:02x}", self.0, self.1, self.2)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Rect,
    Ellipse,
    Text,
    Line,
    Image,
    Chart,
    Table,
    /// Anything else drawn (a path, a copy of a component): a box, checked only for where it is.
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Align {
    Left,
    Center,
    Right,
}

/// Words in a box, as the app sets them.
#[derive(Debug, Clone, PartialEq)]
pub struct Words {
    pub text: String,
    /// Size in px of the page.
    pub size: f32,
    pub weight: f32,
    /// Times the size.
    pub line_height: f32,
    pub color: Rgba,
    pub align: Align,
    /// Room kept inside the box, each side.
    pub pad_x: f32,
    pub pad_y: f32,
    /// Lines centred top to bottom in the box (a slide's box) rather than from its top (a design's text).
    pub middle: bool,
    /// The box follows its words (Design's auto size): it cannot be too small for them.
    pub grows: bool,
    /// One line that is never wrapped (Design's auto width).
    pub one_line: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Item {
    pub id: String,
    pub name: String,
    pub kind: Kind,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub fill: Option<Rgba>,
    pub stroke: Option<(Rgba, f32)>,
    pub radius: f32,
    pub opacity: f32,
    pub words: Option<Words>,
    /// A line runs from the bottom left to the top right.
    pub flip: bool,
    /// A picture whose file is not there.
    pub missing: bool,
    /// For a chart: its numbers, drawn as bars. For a table: its rows.
    pub cells: Vec<Vec<String>>,
    pub values: Vec<f32>,
    /// Placed by the app's auto layout: where the file says it is may not be where it shows.
    pub placed: bool,
}

impl Item {
    pub fn new(id: impl Into<String>, name: impl Into<String>, kind: Kind, x: f32, y: f32, w: f32, h: f32) -> Item {
        Item { id: id.into(), name: name.into(), kind, x, y, w, h, fill: None, stroke: None, radius: 0.0, opacity: 1.0, words: None, flip: false, missing: false, cells: Vec::new(), values: Vec::new(), placed: false }
    }

    fn right(&self) -> f32 {
        self.x + self.w
    }

    fn bottom(&self) -> f32 {
        self.y + self.h
    }

    /// What a person calls it: its name, else its words, else its kind.
    pub fn label(&self) -> String {
        let words = self.words.as_ref().map(|w| w.text.trim()).filter(|t| !t.is_empty());
        let named = self.name.trim();
        let base = if !named.is_empty() && !named.eq_ignore_ascii_case("text") { named.to_owned() } else if let Some(t) = words { t.to_owned() } else { format!("{:?}", self.kind).to_lowercase() };
        let mut out: String = base.chars().take(40).collect();
        if base.chars().count() > 40 {
            out.push('…');
        }
        out
    }
}

/// One frame of a design, one slide of a deck.
#[derive(Debug, Clone, PartialEq)]
pub struct Page {
    pub name: String,
    pub w: f32,
    pub h: f32,
    pub bg: Rgba,
    /// Drawn first to last.
    pub items: Vec<Item>,
    /// The slide's own column of kicker, title, bullets and text is taller than the slide: by this many px.
    pub column_over: f32,
    /// Smallest words that still read on this page, in its px.
    pub small_text: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Severity {
    /// Worth a look; may be meant.
    Note,
    /// The person would see something wrong.
    Problem,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Finding {
    /// Index of its page.
    pub page: usize,
    pub kind: &'static str,
    pub severity: Severity,
    pub ids: Vec<String>,
    pub said: String,
    pub fix: String,
    /// Where it is on the page, to ring it in the picture.
    pub at: Option<(f32, f32, f32, f32)>,
}

impl Finding {
    /// The same problem in two checks: its kind, page and the layers it is about.
    fn key(&self, pages: &[Page]) -> String {
        format!("{}|{}|{}", self.kind, pages.get(self.page).map_or("", |p| p.name.as_str()), self.ids.join(","))
    }
}

/// What is looked at, and how to name a place in it.
pub struct Looked {
    pub what: &'static str,
    pub pages: Vec<Page>,
    pub findings: Vec<Finding>,
}

/// Where the lines of some words fall in their box: their size and the ink box of each line.
pub struct Set {
    pub lines: Vec<(String, f32)>,
    pub height: f32,
    pub widest_word: f32,
}

pub fn set_words(words: &Words, width: f32, m: &dyn Measure) -> Set {
    let inner = (width - 2.0 * words.pad_x).max(1.0);
    let measure = |s: &str| m.width(s, words.size, words.weight);
    let mut lines = Vec::new();
    let mut widest_word: f32 = 0.0;
    for para in words.text.split('\n') {
        if words.one_line {
            lines.push((para.to_owned(), measure(para)));
            continue;
        }
        let mut line = String::new();
        for word in para.split(' ') {
            widest_word = widest_word.max(measure(word));
            let tried = if line.is_empty() { word.to_owned() } else { format!("{line} {word}") };
            if line.is_empty() || measure(&tried) <= inner {
                line = tried;
            } else {
                let w = measure(&line);
                lines.push((std::mem::take(&mut line), w));
                line = word.to_owned();
            }
            // A word wider than the box breaks inside itself, as overflow-wrap: break-word does.
            while measure(&line) > inner && line.chars().count() > 1 {
                let mut cut = String::new();
                for c in line.chars() {
                    let mut next = cut.clone();
                    next.push(c);
                    if measure(&next) > inner && !cut.is_empty() {
                        break;
                    }
                    cut = next;
                }
                let rest: String = line.chars().skip(cut.chars().count()).collect();
                let w = measure(&cut);
                lines.push((cut, w));
                line = rest;
            }
        }
        let w = measure(&line);
        lines.push((line, w));
    }
    let height = lines.len() as f32 * words.size * words.line_height;
    Set { lines, height, widest_word }
}

/// The box the words' ink takes, given its lines.
fn ink(item: &Item, words: &Words, set: &Set) -> (f32, f32, f32, f32) {
    let widest = set.lines.iter().map(|(_, w)| *w).fold(0.0, f32::max).min(item.w);
    let x = match words.align {
        Align::Left => item.x + words.pad_x,
        Align::Center => item.x + (item.w - widest) / 2.0,
        Align::Right => item.right() - words.pad_x - widest,
    };
    let room = item.h - 2.0 * words.pad_y;
    let y = if words.middle { item.y + words.pad_y + (room - set.height) / 2.0 } else { item.y + words.pad_y };
    (x, y, widest, set.height)
}

fn overlap(a: (f32, f32, f32, f32), b: (f32, f32, f32, f32)) -> Option<(f32, f32, f32, f32)> {
    let (x0, y0) = (a.0.max(b.0), a.1.max(b.1));
    let (x1, y1) = ((a.0 + a.2).min(b.0 + b.2), (a.1 + a.3).min(b.1 + b.3));
    (x1 - x0 > 3.0 && y1 - y0 > 3.0).then_some((x0, y0, x1 - x0, y1 - y0))
}

fn inside(inner: (f32, f32, f32, f32), outer: (f32, f32, f32, f32)) -> bool {
    inner.0 >= outer.0 - 0.5 && inner.1 >= outer.1 - 0.5 && inner.0 + inner.2 <= outer.0 + outer.2 + 0.5 && inner.1 + inner.3 <= outer.1 + outer.3 + 0.5
}

fn bounds(i: &Item) -> (f32, f32, f32, f32) {
    (i.x, i.y, i.w, i.h)
}

/// What is behind the middle of `at` on `page`, among the items drawn before `before`: the top shape there that hides
/// what is under it, else the page. None when a picture is behind (its colours are not known here).
fn behind(page: &Page, before: usize, at: (f32, f32)) -> Option<Rgba> {
    let mut colour = page.bg;
    for item in page.items.iter().take(before) {
        let hit = at.0 >= item.x && at.0 <= item.right() && at.1 >= item.y && at.1 <= item.bottom();
        if !hit {
            continue;
        }
        if item.kind == Kind::Image {
            return None;
        }
        if matches!(item.kind, Kind::Rect | Kind::Ellipse | Kind::Text | Kind::Other) && let Some(fill) = item.fill {
            let alpha = (f32::from(fill.3) * item.opacity.clamp(0.0, 1.0)).round() as u8;
            colour = Rgba(fill.0, fill.1, fill.2, alpha).over(colour);
        }
    }
    Some(colour)
}

/// Every check, page by page.
pub fn check(pages: &[Page], m: &dyn Measure) -> Vec<Finding> {
    let mut out = Vec::new();
    for (pi, page) in pages.iter().enumerate() {
        let frame = (0.0, 0.0, page.w, page.h);
        if page.column_over > 1.0 {
            out.push(Finding { page: pi, kind: "too-much", severity: Severity::Problem, ids: vec![], said: format!("The slide's title, bullets and text are {:.0}% taller than the slide, so the bottom is cut off.", page.column_over / page.h * 100.0), fix: "Cut words or bullets, split it into two slides, or move some of it into the presenter notes.".into(), at: Some((0.0, page.h * 0.8, page.w, page.h * 0.2)) });
        }
        let mut inks: Vec<(usize, (f32, f32, f32, f32))> = Vec::new();
        for (ii, item) in page.items.iter().enumerate() {
            let id = vec![item.id.clone()];
            let label = item.label();
            if item.missing {
                out.push(Finding { page: pi, kind: "missing-picture", severity: Severity::Problem, ids: id.clone(), said: format!("“{label}” shows a picture whose file is not there."), fix: "Point it at a picture that is in the folder beside the file, or remove it.".into(), at: Some(bounds(item)) });
            }
            let whole_out = item.right() <= 0.0 || item.bottom() <= 0.0 || item.x >= page.w || item.y >= page.h;
            if whole_out && !item.placed {
                out.push(Finding { page: pi, kind: "off-page", severity: Severity::Problem, ids: id.clone(), said: format!("“{label}” is entirely outside the {}, so it cannot be seen.", if page.small_text > 12.0 { "slide" } else { "frame" }), fix: "Move it inside, or remove it.".into(), at: None });
                continue;
            }
            let content = matches!(item.kind, Kind::Text | Kind::Chart | Kind::Table | Kind::Image) || item.words.as_ref().is_some_and(|w| !w.text.trim().is_empty());
            if content && !whole_out && !item.placed && !inside(bounds(item), frame) && !(item.kind == Kind::Image && item.w >= page.w * 0.9) {
                out.push(Finding { page: pi, kind: "cut-off", severity: Severity::Problem, ids: id.clone(), said: format!("“{label}” runs past the edge, so part of it is cut off."), fix: "Move or resize it to sit inside.".into(), at: Some(bounds(item)) });
            }
            let Some(words) = item.words.as_ref() else { continue };
            if words.text.trim().is_empty() {
                if item.kind == Kind::Text {
                    out.push(Finding { page: pi, kind: "empty-text", severity: Severity::Note, ids: id.clone(), said: format!("“{label}” has no words."), fix: "Give it words, or remove it.".into(), at: Some(bounds(item)) });
                }
                continue;
            }
            let set = set_words(words, item.w, m);
            let room = item.h - 2.0 * words.pad_y;
            if !words.grows && set.height > room * 1.08 + 2.0 {
                let lines = set.lines.len();
                out.push(Finding { page: pi, kind: "overflow", severity: Severity::Problem, ids: id.clone(), said: format!("“{label}” needs {lines} line{} ({:.0} px) but its box is {:.0} px tall, so its words spill out or are cut off.", if lines == 1 { "" } else { "s" }, set.height, room.max(0.0)), fix: "Make the box taller or wider, or the words fewer or smaller.".into(), at: Some(bounds(item)) });
            }
            if !words.one_line && set.widest_word > (item.w - 2.0 * words.pad_x) * 1.04 + 1.0 {
                out.push(Finding { page: pi, kind: "word-breaks", severity: Severity::Problem, ids: id.clone(), said: format!("A word in “{label}” is wider than its box, so it breaks in the middle."), fix: "Widen the box or make the words smaller.".into(), at: Some(bounds(item)) });
            }
            if words.size < page.small_text {
                out.push(Finding { page: pi, kind: "small-text", severity: Severity::Note, ids: id.clone(), said: format!("“{label}” is {:.0} px, small to read here.", words.size), fix: format!("Make it at least {:.0} px.", page.small_text.ceil()), at: Some(bounds(item)) });
            }
            let mark = ink(item, words, &set);
            let middle = (mark.0 + mark.2 / 2.0, mark.1 + (mark.3.min(room)) / 2.0);
            // A shape's own words sit on the shape.
            let under = if item.kind != Kind::Text && item.fill.is_some() { behind(page, ii + 1, middle) } else { behind(page, ii, middle) };
            if let Some(bg) = under {
                let ratio = words.color.over(bg).contrast(bg);
                let large = words.size >= 24.0 || (words.size >= 18.6 && words.weight >= 700.0);
                let need = if large { 3.0 } else { 4.5 };
                if ratio < need {
                    out.push(Finding { page: pi, kind: "low-contrast", severity: if ratio < need * 0.7 { Severity::Problem } else { Severity::Note }, ids: id.clone(), said: format!("“{label}” is {} on {}: contrast {ratio:.1}:1, under the {need}:1 words need to read.", words.color.css(), bg.css()), fix: "Darken or lighten the words or what is behind them.".into(), at: Some(mark) });
                }
            }
            let visible = (mark.0, mark.1, mark.2, if words.grows { mark.3 } else { mark.3.min(room.max(0.0)) });
            inks.push((ii, visible));
        }
        // Words over words, or over a chart or table.
        let solid: Vec<(usize, (f32, f32, f32, f32))> = page.items.iter().enumerate().filter(|(_, i)| matches!(i.kind, Kind::Chart | Kind::Table)).map(|(n, i)| (n, bounds(i))).collect();
        let mut seen = 0;
        for (a, (ia, ra)) in inks.iter().enumerate() {
            for (ib, rb) in inks.iter().skip(a + 1).chain(solid.iter()) {
                if ia == ib || seen >= 8 {
                    continue;
                }
                let (x, y) = (&page.items[*ia], &page.items[*ib]);
                if x.placed || y.placed {
                    continue;
                }
                if let Some(hit) = overlap(*ra, *rb) {
                    seen += 1;
                    out.push(Finding { page: pi, kind: "overlap", severity: Severity::Problem, ids: vec![x.id.clone(), y.id.clone()], said: format!("“{}” and “{}” are on top of each other.", x.label(), y.label()), fix: "Move one of them, or make room between them.".into(), at: Some(hit) });
                }
            }
        }
        // Edges that nearly line up: off by 1 to 3 px, which reads as a mistake.
        let mut near = 0;
        let edges: Vec<(usize, f32)> = page.items.iter().enumerate().filter(|(_, i)| !i.placed && i.kind != Kind::Line && i.w < page.w * 0.95).map(|(n, i)| (n, i.x)).collect();
        'outer: for (a, (ia, xa)) in edges.iter().enumerate() {
            for (ib, xb) in edges.iter().skip(a + 1) {
                let d = (xa - xb).abs();
                if (0.9..=3.0).contains(&d) && near < 3 {
                    near += 1;
                    let (x, y) = (&page.items[*ia], &page.items[*ib]);
                    out.push(Finding { page: pi, kind: "nearly-aligned", severity: Severity::Note, ids: vec![x.id.clone(), y.id.clone()], said: format!("“{}” and “{}” nearly line up on the left ({d:.0} px apart).", x.label(), y.label()), fix: "Line them up exactly, or move them clearly apart.".into(), at: Some((xa.min(*xb) - 2.0, x.y.min(y.y), d + 4.0, x.bottom().max(y.bottom()) - x.y.min(y.y))) });
                    continue 'outer;
                }
            }
        }
    }
    out
}

pub const LOOK: &str = "look.check";

pub fn is_look_tool(name: &str) -> bool {
    name == LOOK || name == picture::PICTURE
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({ "name": LOOK, "capability": "files.read", "resource_arg": "path",
        "description": "Look at a design, deck or document the way the person will see it, and find what is wrong with its layout: words cut off or spilling out of their box, words on top of each other, things off the edge, words too faint or too small to read, missing pictures, edges that nearly line up; for a document, ragged tables and skipped heading levels. Gives each problem with the layer ids to fix and, for a design or deck, a picture of the pages with the problems ringed and numbered. Use it after making or changing a design or deck, fix what it finds, and look again before telling the person it is done.",
        "input_schema": { "type": "object", "properties": {
            "path": { "type": "string", "description": "The file: designs/<folder>/<design>.json, slides/<folder>/<deck>.md or docs/<folder>/<document>.md." },
            "page": { "type": "string", "description": "Only this frame (its name or id) or slide (its number from 1). Left out, all of them; pictures are made of the first pages with problems." },
            "picture": { "type": "boolean", "description": "false to leave out the picture. Defaults to true." } }, "required": ["path"] } }), picture::description()]
}

/// Reads and lays out the file at `rel` in the workspace `root`.
pub fn look(root: &Path, rel: &str, m: &dyn Measure) -> Result<Looked, String> {
    let rel = clean(rel)?;
    let file = root.join(&rel);
    let content = std::fs::read_to_string(&file).map_err(|_| format!("there is no file {rel}"))?;
    look_text(root, &rel, &content, m)
}

fn clean(rel: &str) -> Result<String, String> {
    let rel = rel.trim().replace('\\', "/");
    let rel = rel.trim_start_matches("./").to_owned();
    if rel.split('/').any(|p| p == ".." || p.is_empty()) {
        return Err("that is not a file in the workspace".into());
    }
    Ok(rel)
}

/// Lays out `content` as the file at `rel` would be, its pictures looked for beside that file.
pub fn look_text(root: &Path, rel: &str, content: &str, m: &dyn Measure) -> Result<Looked, String> {
    let file = root.join(rel);
    let folder = file.parent().unwrap_or(root).to_path_buf();
    let stem = file.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_owned();
    let files_dir = folder.join(format!("{stem} files"));
    let exists = |src: &str| {
        let src = percent_decode(src);
        !src.contains("..") && !src.starts_with('/') && (folder.join(&src).is_file() || files_dir.join(&src).is_file())
    };
    if rel.starts_with("designs/") && rel.ends_with(".json") {
        let doc: Value = serde_json::from_str(content).map_err(|_| "that design is not valid JSON")?;
        let pages = sources::design(&doc, &exists);
        let findings = check(&pages, m);
        return Ok(Looked { what: "design", pages, findings });
    }
    if rel.starts_with("slides/") && rel.ends_with(".md") {
        let pages = sources::deck(content, &exists, m);
        let findings = check(&pages, m);
        return Ok(Looked { what: "deck", pages, findings });
    }
    if rel.ends_with(".md") {
        let findings = docs::check(content, &exists);
        return Ok(Looked { what: "document", pages: vec![], findings });
    }
    Err("look.check reads designs (designs/…/*.json), decks (slides/…/*.md) and documents (docs/…/*.md)".into())
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(v) = bytes.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok())
        {
            out.push(v);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Which pages `page` names: a frame's name or id, or a slide's number from 1.
fn chosen(pages: &[Page], page: Option<&str>) -> Result<Vec<usize>, String> {
    let Some(want) = page.map(str::trim).filter(|p| !p.is_empty()) else { return Ok((0..pages.len()).collect()) };
    if let Ok(n) = want.parse::<usize>()
        && (1..=pages.len()).contains(&n)
        && pages.iter().all(|p| p.name.starts_with("Slide "))
    {
        return Ok(vec![n - 1]);
    }
    let found: Vec<usize> = pages.iter().enumerate().filter(|(_, p)| p.name.eq_ignore_ascii_case(want) || p.name.split(" · ").any(|part| part.eq_ignore_ascii_case(want))).map(|(i, _)| i).collect();
    if found.is_empty() { Err(format!("there is no page {want}")) } else { Ok(found) }
}

/// The tool: problems, as JSON, with pictures when asked.
pub fn run(root: &Path, args: &Value, m: &dyn Measure) -> Result<String, String> {
    let path = args.get("path").and_then(Value::as_str).ok_or("say which file to look at")?;
    let looked = look(root, path, m)?;
    let want = chosen(&looked.pages, args.get("page").and_then(Value::as_str))?;
    let findings: Vec<&Finding> = looked.findings.iter().filter(|f| looked.pages.is_empty() || want.contains(&f.page)).collect();
    let mut numbered = Vec::new();
    for (n, f) in findings.iter().enumerate() {
        let mut o = json!({ "n": n + 1, "problem": f.said, "fix": f.fix, "kind": f.kind, "serious": f.severity == Severity::Problem });
        if let Some(p) = looked.pages.get(f.page) {
            o["page"] = json!(p.name);
        }
        if !f.ids.is_empty() {
            o["layers"] = json!(f.ids);
        }
        numbered.push(o);
    }
    let serious = findings.iter().filter(|f| f.severity == Severity::Problem).count();
    let summary = if findings.is_empty() {
        format!("Nothing wrong found in this {}'s layout.", looked.what)
    } else {
        format!("{} problem{} and {} thing{} worth a look in this {}.", serious, if serious == 1 { "" } else { "s" }, findings.len() - serious, if findings.len() - serious == 1 { "" } else { "s" }, looked.what)
    };
    let mut out = json!({ "text": summary, "found": numbered });
    if looked.pages.is_empty() {
        return Ok(out.to_string());
    }
    if args.get("picture").and_then(Value::as_bool) != Some(false) {
        // The pages with problems first, then the rest, as many as a result may carry.
        let mut order: Vec<usize> = want.iter().copied().filter(|p| findings.iter().any(|f| f.page == *p && f.severity == Severity::Problem)).collect();
        let rest: Vec<usize> = want.iter().copied().filter(|p| !order.contains(p)).collect();
        order.extend(rest);
        let mut pictures = Vec::new();
        let mut shown = Vec::new();
        for p in order.into_iter().take(2) {
            let Some(page) = looked.pages.get(p) else { continue };
            let marks: Vec<(usize, draw::Area)> = findings.iter().enumerate().filter(|(_, f)| f.page == p).filter_map(|(n, f)| f.at.map(|a| (n + 1, a))).collect();
            if let Some(url) = draw::png_data_url(page, &marks, m) {
                pictures.push(url);
                shown.push(page.name.clone());
            }
        }
        if !pictures.is_empty() {
            out["pictures"] = json!(pictures);
            out["shown"] = json!(shown);
            out["text"] = json!(format!("{} The picture{} show{} {}, with each problem ringed in red and numbered.", summary, if shown.len() == 1 { "" } else { "s" }, if shown.len() == 1 { "s" } else { "" }, shown.join(" and ")));
        }
    }
    Ok(out.to_string())
}

/// After a write tool changed a design or deck: the problems the change brought, as a line to add to its result, or
/// None when there are none (or the file is not one that is looked at). `before` is the file's content before.
pub fn after_change(root: &Path, rel: &str, before: Option<&str>, m: &dyn Measure) -> Option<String> {
    let rel = rel.trim().replace('\\', "/");
    if !((rel.starts_with("designs/") && rel.ends_with(".json")) || (rel.starts_with("slides/") && rel.ends_with(".md"))) {
        return None;
    }
    let now = look(root, &rel, m).ok()?;
    let had: Vec<String> = before.and_then(|old| look_text(root, &rel, old, m).ok()).map(|w| w.findings.iter().map(|f| f.key(&w.pages)).collect()).unwrap_or_default();
    let new: Vec<&Finding> = now.findings.iter().filter(|f| f.severity == Severity::Problem && !had.contains(&f.key(&now.pages))).collect();
    if new.is_empty() {
        return None;
    }
    let lines: Vec<String> = new.iter().take(6).map(|f| {
        let page = now.pages.get(f.page).map(|p| format!("{}: ", p.name)).unwrap_or_default();
        let ids = if f.ids.is_empty() { String::new() } else { format!(" [{}]", f.ids.join(", ")) };
        format!("- {page}{}{ids} {}", f.said, f.fix)
    }).collect();
    let more = if new.len() > 6 { format!("\n- and {} more", new.len() - 6) } else { String::new() };
    Some(format!("\n\nLayout check (Mobius looked at the result): this change left {} problem{} the person would see:\n{}{more}\nFix {} now, before you tell the person it is done; look.check shows a picture.", new.len(), if new.len() == 1 { "" } else { "s" }, lines.join("\n"), if new.len() == 1 { "it" } else { "them" }))
}

#[cfg(test)]
mod tests;
