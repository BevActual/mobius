//! Word documents (.docx) to and from Markdown, so a document goes to someone on Word and a Word file opens in Docs.
//! Only what Markdown can hold travels: headings, paragraphs, bold, italic, underlined (`++`), highlighted (`==`),
//! struck, raised (`^`), lowered (`~`) and code text, links, bulleted, numbered and check lists, quotes, code blocks,
//! tables, dividers, page breaks (`<!-- page break -->`) and pictures. On the way out the page setup goes too (paper,
//! margins, page numbers and the title at the top). Review travels too: suggestions (`{++added++}`, `{--removed--}`)
//! are Word's tracked changes both ways, and comments travel both ways around the words they are about, replies and resolved threads with them. Anything else in a Word
//! file (fonts, colours, columns, headers) is left behind on the way in.
use crate::docx_picture::{crop_of, src_rect, style_width, text_box, DrawingIn, PictureLook, Place, EMU_PER_TWIP};
use std::collections::HashMap;
use std::io::{Cursor, Read, Write};

use pulldown_cmark::{CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use quick_xml::events::Event as XmlEvent;
use quick_xml::name::QName;
use quick_xml::reader::Reader;

/// The most a Word file may be, and the most its unpacked parts may add up to (so a small file cannot unpack huge).
pub const MAX_DOCX: usize = 50 * 1024 * 1024;
const MAX_UNPACKED: u64 = 200 * 1024 * 1024;

/// A Word equation holding `tex` as its linear text.
fn omath(tex: &str) -> String {
    crate::docx_math::latex_to_omml(tex)
}

/// Docs' caption line: the paragraph under it is a numbered caption, `Figure 1: …` or `Table 2: …` (Word's Caption
/// style, with the number in a SEQ field so Word numbers and lists them as its own).
const CAPTION_MARK: &str = "<!-- caption -->";
const CAPTION_KINDS: &[&str] = &["Figure", "Table", "Equation"];

/// A caption's first words split as (kind, number, the rest after `: `), when they start `Figure 3: `.
fn caption_head(text: &str) -> Option<(&'static str, &str, &str)> {
    let kind = CAPTION_KINDS.iter().find(|k| text.starts_with(&format!("{k} ")))?;
    let after = &text[kind.len() + 1..];
    let digits = after.len() - after.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    if digits == 0 {
        return None;
    }
    let rest = &after[digits..];
    let rest = rest.strip_prefix(':').or_else(|| rest.strip_prefix('.')).unwrap_or(rest);
    Some((kind, &after[..digits], rest.strip_prefix(' ').unwrap_or(rest)))
}

/// Docs' watermark line: `<!-- watermark: DRAFT -->`, the faint words across every page.
const WATERMARK_MARK: &str = "<!-- watermark:";

fn watermark_of(block: &str) -> Option<String> {
    let words = block.trim().strip_prefix(WATERMARK_MARK)?.strip_suffix("-->")?.trim();
    (!words.is_empty() && words.len() <= 80 && !words.contains('\n')).then(|| words.to_owned())
}

/// A watermark as Word makes one: grey words on a slant behind the text, in a header (VML, as Word's own
/// Design › Watermark writes it). `width` is the text's width in points.
fn watermark_para(words: &str, width: f32) -> String {
    let w = width.round();
    let h = (width / 4.0).round();
    format!(
        "<w:p><w:pPr><w:pStyle w:val=\"Header\"/></w:pPr><w:r><w:rPr><w:noProof/></w:rPr><w:pict>\
<v:shapetype id=\"_x0000_t136\" coordsize=\"21600,21600\" o:spt=\"136\" adj=\"10800\" path=\"m@7,l@8,m@5,21600l@6,21600e\">\
<v:formulas><v:f eqn=\"sum #0 0 10800\"/><v:f eqn=\"prod #0 2 1\"/><v:f eqn=\"sum 21600 0 @1\"/><v:f eqn=\"sum 0 0 @2\"/><v:f eqn=\"sum 21600 0 @3\"/><v:f eqn=\"if @0 @3 0\"/><v:f eqn=\"if @0 21600 @1\"/><v:f eqn=\"if @0 0 @2\"/><v:f eqn=\"if @0 @4 21600\"/><v:f eqn=\"mid @5 @6\"/><v:f eqn=\"mid @8 @5\"/><v:f eqn=\"mid @7 @8\"/><v:f eqn=\"mid @6 @7\"/><v:f eqn=\"sum @6 0 @5\"/></v:formulas>\
<v:path textpathok=\"t\" o:connecttype=\"custom\" o:connectlocs=\"@9,0;@10,10800;@11,21600;@12,10800\" o:connectangles=\"270,180,90,0\"/><v:textpath on=\"t\" fitshape=\"t\"/><v:handles><v:h position=\"#0,bottomRight\" xrange=\"6629,14971\"/></v:handles><o:lock v:ext=\"edit\" text=\"t\" shapetype=\"t\"/></v:shapetype>\
<v:shape id=\"PowerPlusWaterMarkObject\" o:spid=\"_x0000_s2049\" type=\"#_x0000_t136\" style=\"position:absolute;margin-left:0;margin-top:0;width:{w}pt;height:{h}pt;rotation:315;z-index:-251657216;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin\" o:allowincell=\"f\" fillcolor=\"silver\" stroked=\"f\"><v:fill opacity=\".5\"/><v:textpath style=\"font-family:&quot;Calibri&quot;;font-size:1pt\" string=\"{}\"/></v:shape>\
</w:pict></w:r></w:p>",
        esc(words)
    )
}

/// The watermark's words in a Word header part, when it has one (Word's own, or any slanted text-path shape).
fn read_watermark(header: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(header);
    // The shape's own text path holds the words; its shape type's has none.
    let words = text.match_indices("<v:textpath").find_map(|(at, _)| {
        let tag = &text[at..at + text[at..].find('>')?];
        let start = tag.find("string=\"")? + 8;
        Some(&tag[start..start + tag[start..].find('"')?])
    })?;
    let words = words.replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">").replace("&apos;", "'").replace("&amp;", "&");
    let words = words.trim();
    (!words.is_empty()).then(|| words.to_owned())
}

pub(crate) fn esc(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            // Characters XML 1.0 cannot hold at all.
            c if (c as u32) < 0x20 && !matches!(c, '\t' | '\n' | '\r') => {}
            c => out.push(c),
        }
    }
    out
}

/// The width and height of a PNG, JPEG or GIF in pixels, read from its header.
pub fn picture_size(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() >= 24 && bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        let w = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
        let h = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
        return (w > 0 && h > 0).then_some((w, h));
    }
    if bytes.len() >= 10 && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
        let w = u16::from_le_bytes([bytes[6], bytes[7]]) as u32;
        let h = u16::from_le_bytes([bytes[8], bytes[9]]) as u32;
        return (w > 0 && h > 0).then_some((w, h));
    }
    if bytes.starts_with(&[0xff, 0xd8]) {
        let mut i = 2;
        while i + 9 < bytes.len() {
            if bytes[i] != 0xff {
                i += 1;
                continue;
            }
            let marker = bytes[i + 1];
            let len = u16::from_be_bytes([bytes[i + 2], bytes[i + 3]]) as usize;
            // Start of frame (not DHT, JPG or DAC, which share the range).
            if (0xc0..=0xcf).contains(&marker) && !matches!(marker, 0xc4 | 0xc8 | 0xcc) {
                let h = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
                let w = u16::from_be_bytes([bytes[i + 7], bytes[i + 8]]) as u32;
                return (w > 0 && h > 0).then_some((w, h));
            }
            i += 2 + len;
        }
    }
    None
}

fn picture_ext(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG") {
        Some("png")
    } else if bytes.starts_with(&[0xff, 0xd8]) {
        Some("jpeg")
    } else if bytes.starts_with(b"GIF8") {
        Some("gif")
    } else {
        None
    }
}

// ---- Words' own look: colour, font and size ----

/// The fonts Docs offers, as Word names them. A run in another font comes in without one (the document's own font).
pub const FONTS: [&str; 10] = ["Arial", "Calibri", "Cambria", "Courier New", "Garamond", "Georgia", "Helvetica", "Times New Roman", "Trebuchet MS", "Verdana"];

/// Words' own look, as Docs writes it: `<span style="color:#c00000; font-family:Georgia; font-size:14pt">`.
/// Colour as RGB, font as its place in `FONTS`, size in half-points (Word's unit).
#[derive(Default, Clone, Copy, PartialEq, Eq, Debug)]
pub struct Look {
    pub colour: Option<[u8; 3]>,
    pub font: Option<u8>,
    pub size: Option<u16>,
}

impl Look {
    /// The look from a span's opening tag; nothing it does not know.
    pub fn from_span(tag: &str) -> Look {
        let mut look = Look::default();
        let Some(style) = tag.split("style=\"").nth(1).and_then(|s| s.split('"').next()) else { return look };
        for part in style.split(';') {
            let Some((key, value)) = part.split_once(':') else { continue };
            let value = value.trim().trim_matches(|c| c == '\'' || c == '"' || c == ' ');
            match key.trim() {
                "color" => look.colour = hex_rgb(value),
                "font-family" => look.font = FONTS.iter().position(|f| f.eq_ignore_ascii_case(value)).map(|i| i as u8),
                "font-size" => look.size = value.strip_suffix("pt").and_then(|n| n.trim().parse::<f32>().ok()).filter(|n| (4.0..=96.0).contains(n)).map(|n| (n * 2.0).round() as u16),
                _ => {}
            }
        }
        look
    }

    /// The span's opening tag, or nothing for plain words.
    pub fn span(&self) -> Option<String> {
        let mut parts = Vec::new();
        if let Some([r, g, b]) = self.colour {
            parts.push(format!("color:#{r:02x}{g:02x}{b:02x}"));
        }
        if let Some(f) = self.font.and_then(|i| FONTS.get(usize::from(i))) {
            parts.push(format!("font-family:{f}"));
        }
        if let Some(half) = self.size {
            let pt = f32::from(half) / 2.0;
            parts.push(if half % 2 == 0 { format!("font-size:{}pt", half / 2) } else { format!("font-size:{pt}pt") });
        }
        (!parts.is_empty()).then(|| format!("<span style=\"{}\">", parts.join("; ")))
    }

    /// The look as Word run properties.
    fn word(&self) -> String {
        let mut out = String::new();
        if let Some(f) = self.font.and_then(|i| FONTS.get(usize::from(i))) {
            out.push_str(&format!("<w:rFonts w:ascii=\"{f}\" w:hAnsi=\"{f}\" w:cs=\"{f}\"/>"));
        }
        if let Some([r, g, b]) = self.colour {
            out.push_str(&format!("<w:color w:val=\"{r:02X}{g:02X}{b:02X}\"/>"));
        }
        if let Some(half) = self.size {
            out.push_str(&format!("<w:sz w:val=\"{half}\"/><w:szCs w:val=\"{half}\"/>"));
        }
        out
    }
}

fn hex_rgb(text: &str) -> Option<[u8; 3]> {
    let h = text.strip_prefix('#').unwrap_or(text);
    if h.len() != 6 || !h.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let at = |i: usize| u8::from_str_radix(&h[i..i + 2], 16).ok();
    Some([at(0)?, at(2)?, at(4)?])
}

// ---- Markdown to Word ----

#[derive(Default, Clone, Copy)]
struct Marks {
    bold: bool,
    italic: bool,
    strike: bool,
    code: bool,
    underline: bool,
    highlight: bool,
    sup: bool,
    sub: bool,
    /// A suggestion (`{++added++}`, `{--removed--}`): a tracked change in Word.
    added: bool,
    removed: bool,
    /// Words' own colour, font and size (a span).
    look: Look,
}

/// A page break as Docs writes it: an HTML comment on a line of its own, so other Markdown readers show nothing.
pub const PAGE_BREAK: &str = "<!-- page break -->";

/// A table's own look from Word, kept on a comment line above it in the page, which other Markdown readers pass over:
/// `<!-- table: widths 30 45 25; style GridTable4-Accent1 -->`. Widths are each column's share of the table, in
/// percent; the style is the Word table style's id (it goes back only where the file's own styles still have it).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TableLook {
    pub widths: Vec<u32>,
    pub style: Option<String>,
    /// Each row's own fill colour, top to bottom (None for a row without one), when its cells are all shaded alike:
    /// `fills 1F4E79 - F2F2F2`.
    pub fills: Vec<Option<[u8; 3]>>,
    /// The table's own lines, over its style's: `borders none`, `outside`, `rows` (across only) or `grid`.
    pub borders: Option<&'static str>,
}

/// The table lines a look can name, as Word's `w:tblBorders` has them: top, left, bottom, right, insideH, insideV.
const TABLE_BORDERS: [(&str, [bool; 6]); 4] = [
    ("none", [false; 6]),
    ("outside", [true, true, true, true, false, false]),
    ("rows", [true, false, true, false, true, false]),
    ("grid", [true; 6]),
];
/// At most this many rows keep their fill.
const MAX_FILLS: usize = 500;

const TABLE_MARK: &str = "<!-- table: ";
/// The width of a page's text, in twentieths of a point, for a table's grid (Letter or A4 less one-inch margins).
const TEXT_WIDTH_TWIPS: u32 = 9360;

impl TableLook {
    pub fn parse(line: &str) -> Option<TableLook> {
        let inner = line.trim().strip_prefix(TABLE_MARK)?.strip_suffix(" -->")?;
        let mut look = TableLook::default();
        for part in inner.split(';') {
            let part = part.trim();
            if let Some(w) = part.strip_prefix("widths ") {
                look.widths = w.split_whitespace().filter_map(|n| n.parse::<u32>().ok()).filter(|n| (1..=100).contains(n)).collect();
            } else if let Some(f) = part.strip_prefix("fills ") {
                look.fills = f.split_whitespace().take(MAX_FILLS).map(hex_rgb).collect();
                while look.fills.last() == Some(&None) {
                    look.fills.pop();
                }
            } else if let Some(b) = part.strip_prefix("borders ") {
                look.borders = TABLE_BORDERS.iter().find(|(name, _)| *name == b.trim()).map(|(name, _)| *name);
            } else if let Some(st) = part.strip_prefix("style ") {
                let st = st.trim();
                if !st.is_empty() && st.len() <= 120 && st.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.')) {
                    look.style = Some(st.to_owned());
                }
            }
        }
        (look != TableLook::default()).then_some(look)
    }

    /// The comment line, or None when there is nothing beyond Docs' own plain table.
    pub fn line(&self) -> Option<String> {
        let mut parts = Vec::new();
        if !self.widths.is_empty() {
            parts.push(format!("widths {}", self.widths.iter().map(u32::to_string).collect::<Vec<_>>().join(" ")));
        }
        if let Some(st) = &self.style {
            parts.push(format!("style {st}"));
        }
        if self.fills.iter().any(Option::is_some) {
            parts.push(format!("fills {}", self.fills.iter().map(|f| f.map_or_else(|| "-".to_owned(), |[r, g, b]| format!("{r:02X}{g:02X}{b:02X}"))).collect::<Vec<_>>().join(" ")));
        }
        if let Some(b) = self.borders {
            parts.push(format!("borders {b}"));
        }
        (!parts.is_empty()).then(|| format!("{TABLE_MARK}{} -->", parts.join("; ")))
    }

    /// From Word's grid (each column's width in twips) and table style: widths as shares of the whole, left out when
    /// the columns are all about the same; the style left out when it is the plain grid Docs writes anyway.
    fn from_word(grid: &[u32], style: Option<String>) -> TableLook {
        let total: u32 = grid.iter().sum();
        let mut widths: Vec<u32> = if total == 0 || grid.len() < 2 { Vec::new() } else { grid.iter().map(|w| ((w * 100 + total / 2) / total).max(1)).collect() };
        if widths.iter().max().zip(widths.iter().min()).is_some_and(|(a, b)| a - b <= 2) {
            widths.clear();
        }
        let style = style.filter(|st| !st.eq_ignore_ascii_case("TableGrid") && !st.eq_ignore_ascii_case("TableNormal"));
        TableLook { widths, style, ..TableLook::default() }
    }
}

/// How one level of a numbered list from Word counts, kept on a comment line above the list in the page, one label
/// per level from the outside in:
///
/// ```text
/// <!-- list: 1. a. i. -->
/// 1. First
///    1. Inside
/// ```
///
/// The page keeps plain numbers, so any Markdown reader still sees a list; Docs shows the letters, and the Word copy
/// counts each level the way the label says. A label is the counting style's first mark (`1`, `a`, `A`, `i` or `I`)
/// with what goes round it, such as `(a)` or `1)`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListLabel {
    /// Word's `w:numFmt`.
    pub fmt: &'static str,
    pub before: String,
    pub after: String,
}

const LIST_MARK: &str = "<!-- list: ";
/// The counting styles a label can name: its first mark and Word's name for it.
const LIST_STYLES: [(&str, &str); 5] = [("1", "decimal"), ("a", "lowerLetter"), ("A", "upperLetter"), ("i", "lowerRoman"), ("I", "upperRoman")];

impl ListLabel {
    /// What Docs writes when nothing else is kept: 1. at every level.
    pub fn plain() -> ListLabel {
        ListLabel { fmt: "decimal", before: String::new(), after: ".".to_owned() }
    }

    fn round(part: &str) -> bool {
        part.len() <= 2 && part.chars().all(|c| matches!(c, '(' | ')' | '[' | ']' | '.' | '-' | ':'))
    }

    /// One label, such as `a.` or `(i)`.
    pub fn parse(token: &str) -> Option<ListLabel> {
        let at = token.find(|c: char| c.is_ascii_alphanumeric())?;
        let (before, rest) = token.split_at(at);
        let (mark, after) = rest.split_at(1);
        let fmt = LIST_STYLES.iter().find(|(m, _)| *m == mark)?.1;
        (Self::round(before) && Self::round(after)).then(|| ListLabel { fmt, before: before.to_owned(), after: after.to_owned() })
    }

    pub fn token(&self) -> String {
        let mark = LIST_STYLES.iter().find(|(_, f)| *f == self.fmt).map_or("1", |(m, _)| m);
        format!("{}{mark}{}", self.before, self.after)
    }

    /// Word's `w:lvlText` for this label at a level (0 outermost).
    fn level_text(&self, level: usize) -> String {
        format!("{}%{}{}", self.before, level + 1, self.after)
    }

    /// From a level of Word's numbering; None for bullets. A style Docs cannot show counts 1, 2, 3; text that shows
    /// other levels' numbers too (1.1.) keeps only this level's.
    fn from_word(fmt: &str, text: &str, level: usize) -> Option<ListLabel> {
        if fmt == "bullet" || fmt == "none" {
            return None;
        }
        let fmt = LIST_STYLES.iter().find(|(_, f)| *f == fmt).map_or("decimal", |(_, f)| f);
        let own = format!("%{}", level + 1);
        let label = text.find(&own).map(|at| ListLabel { fmt, before: text[..at].to_owned(), after: text[at + own.len()..].to_owned() });
        Some(label.filter(|l| Self::round(&l.before) && Self::round(&l.after)).unwrap_or(ListLabel { fmt, ..ListLabel::plain() }))
    }

    /// The labels on a comment line, or None when it is not one.
    pub fn parse_line(line: &str) -> Option<Vec<ListLabel>> {
        let inner = line.trim().strip_prefix(LIST_MARK)?.strip_suffix(" -->")?;
        let labels: Option<Vec<ListLabel>> = inner.split_whitespace().take(9).map(ListLabel::parse).collect();
        labels.filter(|l| !l.is_empty())
    }

    /// The comment line for these labels, or None when they are all Docs' own 1.
    pub fn line(labels: &[ListLabel]) -> Option<String> {
        let mut labels = labels.to_vec();
        while labels.last() == Some(&ListLabel::plain()) {
            labels.pop();
        }
        (!labels.is_empty()).then(|| format!("{LIST_MARK}{} -->", labels.iter().map(ListLabel::token).collect::<Vec<_>>().join(" ")))
    }
}

/// Where a new section starts: on the next page (Word's own), straight after the last (continuous), or on the next
/// even or odd page.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum SectionStart {
    #[default]
    NextPage,
    Continuous,
    EvenPage,
    OddPage,
}

/// A section break in the page, as Docs writes it: a comment line where the new section starts, saying how it starts
/// and what differs from the page's own setup, such as `<!-- section break: continuous; 2 columns -->` or
/// `<!-- section break: landscape -->`. The first section is the page's own setup.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct SectionBreak {
    pub start: SectionStart,
    /// Some(true) for pages turned on their side, Some(false) upright, None as the page's own setup.
    pub landscape: Option<bool>,
    /// Columns of text, 1 to 4.
    pub columns: u8,
}

const SECTION_MARK: &str = "<!-- section break";
const SECTION_STARTS: [(SectionStart, &str, &str); 4] =
    [(SectionStart::NextPage, "next page", "nextPage"), (SectionStart::Continuous, "continuous", "continuous"), (SectionStart::EvenPage, "even page", "evenPage"), (SectionStart::OddPage, "odd page", "oddPage")];

impl SectionBreak {
    /// The break on a comment line, or None when it is not one. Words it does not know are passed over.
    pub fn parse_line(line: &str) -> Option<SectionBreak> {
        let rest = line.trim().strip_prefix(SECTION_MARK)?.strip_suffix("-->")?.trim();
        let rest = if rest.is_empty() { rest } else { rest.strip_prefix(':')?.trim() };
        let mut out = SectionBreak { columns: 1, ..SectionBreak::default() };
        for part in rest.split(';').map(|p| p.trim().to_lowercase()) {
            if let Some((start, _, _)) = SECTION_STARTS.iter().find(|(_, name, _)| *name == part) {
                out.start = *start;
            } else if part == "landscape" || part == "portrait" {
                out.landscape = Some(part == "landscape");
            } else if let Some(n) = part.strip_suffix(" columns").or_else(|| part.strip_suffix(" column")).and_then(|n| n.trim().parse::<u8>().ok()) {
                out.columns = n.clamp(1, 4);
            }
        }
        Some(out)
    }

    pub fn line(&self) -> String {
        let mut parts: Vec<String> = Vec::new();
        if self.start != SectionStart::NextPage {
            parts.extend(SECTION_STARTS.iter().find(|(s, _, _)| *s == self.start).map(|(_, name, _)| (*name).to_owned()));
        }
        if let Some(landscape) = self.landscape {
            parts.push(if landscape { "landscape" } else { "portrait" }.to_owned());
        }
        if self.columns > 1 {
            parts.push(format!("{} columns", self.columns));
        }
        if parts.is_empty() { format!("{SECTION_MARK} -->") } else { format!("{SECTION_MARK}: {} -->", parts.join("; ")) }
    }

    /// Word's section properties: how it starts, which way round its pages are and its columns.
    fn from_word(sect: &str) -> (SectionStart, bool, u8) {
        let value = |tag: &str, name: &str| -> Option<String> {
            let at = sect.find(&format!("<w:{tag}"))?;
            let el = &sect[at..at + sect[at..].find('>')?];
            let key = format!("{name}=\"");
            let v = el.find(&key)? + key.len();
            Some(el[v..v + el[v..].find('"')?].to_owned())
        };
        let start = value("type", "w:val").and_then(|v| SECTION_STARTS.iter().find(|(_, _, w)| *w == v).map(|(s, _, _)| *s)).unwrap_or_default();
        let (w, h) = (value("pgSz", "w:w").and_then(|v| v.parse::<u32>().ok()), value("pgSz", "w:h").and_then(|v| v.parse::<u32>().ok()));
        let landscape = value("pgSz", "w:orient").as_deref() == Some("landscape") || matches!((w, h), (Some(w), Some(h)) if w > h);
        let columns = value("cols", "w:num").and_then(|v| v.parse::<u8>().ok()).unwrap_or(1).clamp(1, 4);
        (start, landscape, columns)
    }
}

/// Where the writer leaves the end of section `i`, filled in when the package is made.
fn section_marker(i: usize) -> String {
    format!("\u{1}section {i}\u{1}")
}

/// A section's `<w:sectPr>` made from another (the page's own): how it starts, its pages' way round and its columns.
fn section_as(base: &str, start: SectionStart, landscape: Option<bool>, columns: u8) -> String {
    let mut out = base.to_owned();
    // Drop what this section says for itself.
    for tag in ["<w:type ", "<w:cols ", "<w:cols>"] {
        while let Some(at) = out.find(tag) {
            let end = if out[at..].starts_with("<w:cols>") { out[at..].find("</w:cols>").map(|e| at + e + "</w:cols>".len()) } else { out[at..].find("/>").map(|e| at + e + 2) };
            let Some(end) = end else { break };
            out.replace_range(at..end, "");
        }
    }
    if let (Some(landscape), Some(at)) = (landscape, out.find("<w:pgSz ")) {
        if let Some(end) = out[at..].find("/>").map(|e| at + e + 2) {
            let el = out[at..end].to_owned();
            let num = |name: &str| -> Option<u32> {
                let key = format!("{name}=\"");
                let v = el.find(&key)? + key.len();
                el[v..v + el[v..].find('"')?].parse().ok()
            };
            let (w, h) = (num("w:w").unwrap_or(11906), num("w:h").unwrap_or(16838));
            let (short, long) = (w.min(h), w.max(h));
            let size = if landscape { format!("<w:pgSz w:w=\"{long}\" w:h=\"{short}\" w:orient=\"landscape\"/>") } else { format!("<w:pgSz w:w=\"{short}\" w:h=\"{long}\"/>") };
            out.replace_range(at..end, &size);
        }
    }
    // Word's order: type before pgSz, cols after pgMar.
    if start != SectionStart::NextPage {
        let word = SECTION_STARTS.iter().find(|(s, _, _)| *s == start).map_or("nextPage", |(_, _, w)| w);
        let at = out.find("<w:pgSz").unwrap_or_else(|| out.rfind("</w:sectPr>").unwrap_or(out.len()));
        out.insert_str(at, &format!("<w:type w:val=\"{word}\"/>"));
    }
    if columns > 1 {
        let at = out.find("<w:pgMar").and_then(|a| out[a..].find("/>").map(|e| a + e + 2)).or_else(|| out.rfind("</w:sectPr>")).unwrap_or(out.len());
        out.insert_str(at, &format!("<w:cols w:num=\"{columns}\" w:space=\"708\"/>"));
    }
    out
}

/// A list as written to Word: numbered or bulleted, the number it starts at, how deep it sits, and its labels.
struct NumUse {
    numbered: bool,
    start: u32,
    level: usize,
    labels: Option<Vec<ListLabel>>,
}

/// Where the page number goes on each page.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum Numbers {
    #[default]
    None,
    /// Bottom centre.
    Bottom,
    /// Bottom right.
    Corner,
}

/// Docs' page setup, for the Word copy: the paper, its way round, the margins, and what goes round the text.
#[derive(Debug, Clone, PartialEq)]
pub struct PageLook {
    pub letter: bool,
    pub landscape: bool,
    /// Margins in inches: left and right, then top and bottom.
    pub side: f32,
    pub top: f32,
    pub numbers: Numbers,
    /// The document's title in small type at the top of each page.
    pub title_on_top: bool,
    /// Neither on the first page (a title page).
    pub skip_first: bool,
    /// Pictures Word can't show (a drawing, WebP), drawn by the window as PNGs: by link, with the size they show at.
    pub drawn: HashMap<String, (Vec<u8>, (u32, u32))>,
}

impl Default for PageLook {
    /// What a Word copy had before page setup went along: A4, upright, an inch all round, nothing round the text.
    fn default() -> Self {
        Self { letter: false, landscape: false, side: 1.0, top: 1.0, numbers: Numbers::None, title_on_top: false, skip_first: false, drawn: HashMap::new() }
    }
}

impl PageLook {
    /// Docs' page setup as the window keeps it (`{paper, orientation, margins, numbers, title, skipFirst}`); anything
    /// unknown is the default.
    pub fn from_json(v: &serde_json::Value) -> Self {
        let (side, top) = match v["margins"].as_str() {
            Some("narrow") => (0.5, 0.5),
            Some("wide") => (2.0, 1.0),
            _ => (1.0, 1.0),
        };
        Self {
            letter: v["paper"].as_str() == Some("letter"),
            landscape: v["orientation"].as_str() == Some("landscape"),
            side,
            top,
            numbers: match v["numbers"].as_str() {
                Some("bottom") => Numbers::Bottom,
                Some("corner") => Numbers::Corner,
                _ => Numbers::None,
            },
            title_on_top: v["title"].as_bool().unwrap_or(false),
            skip_first: v["skipFirst"].as_bool().unwrap_or(false),
            drawn: v["pictures"].as_object().into_iter().flatten().filter_map(|(link, p)| {
                let side = |k: &str| p[k].as_u64().and_then(|n| u32::try_from(n).ok()).filter(|n| (1..=20_000).contains(n));
                Some((link.clone(), (crate::notes::from_base64(p["png"].as_str()?)?, (side("w")?, side("h")?))))
            }).collect(),
        }
    }
}

/// Docs' own inline marks that CommonMark does not know, `==highlight==`, `++underline++`, `^raised^` and `~lowered~`,
/// made into HTML tags the parser hands over as they are (`<mark>`, `<ins>`, `<sup>`, `<sub>`); code (fenced blocks and spans) is left alone. A mark opens only
/// before a word and closes only after one, as the editor reads them, so `a == b` stays words.
fn tag_marks(markdown: &str) -> String {
    let mut out = String::with_capacity(markdown.len() + 32);
    let mut fence: Option<&str> = None;
    let mut aligned: Option<char> = None;
    for line in markdown.split_inclusive('\n') {
        let trimmed = line.trim_start();
        if let Some(f) = fence {
            if trimmed.starts_with(f) {
                fence = None;
            }
            out.push_str(line);
            continue;
        }
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            fence = Some(if trimmed.starts_with("```") { "```" } else { "~~~" });
            out.push_str(line);
            continue;
        }
        if let Some(letter) = align_line(line) {
            aligned = Some(letter);
            continue;
        }
        let marked = aligned.take().filter(|_| !trimmed.trim().is_empty()).map(|letter| aligned_line(line, letter));
        let line = marked.as_deref().unwrap_or(line);
        // Outside code spans only: the line in pieces between backticks, every other piece code.
        for (i, piece) in line.split('`').enumerate() {
            if i > 0 {
                out.push('`');
            }
            if i % 2 == 1 {
                out.push_str(piece);
            } else {
                // Suggestions first: `{++` would otherwise read as the start of underlined words.
                let piece = piece.replace("{++", "<add>").replace("++}", "</add>").replace("{--", "<del>").replace("--}", "</del>");
                out.push_str(&tag_single(&tag_single(&tag_pair(&tag_pair(&piece, "==", "mark"), "++", "ins"), '^', "sup"), '~', "sub"));
            }
        }
    }
    out
}

/// Marks the start of an aligned paragraph's words on their way through the Markdown parser: this character, then
/// `c`, `r` or `j`. (A private-use character, which no page holds.)
const ALIGN_MARK: char = '\u{E000}';
/// Docs' alignments as (the word in the page, the letter after `ALIGN_MARK`, Word's `w:jc` value).
const ALIGNS: [(&str, char, &str); 3] = [("center", 'c', "center"), ("right", 'r', "right"), ("justify", 'j', "both")];

/// The line over a reference in a reference list (papers.rs writes it): Word's Bibliography style.
pub const REFERENCE_LINE: &str = "<!-- reference -->";
const REFERENCE: char = 'b';

/// An aligned paragraph or heading has a comment on the line above it, which other Markdown readers pass over:
/// `<!-- align: center -->` (or `right`, `justify`). This is the letter for such a line.
fn align_line(line: &str) -> Option<char> {
    if line.trim() == REFERENCE_LINE {
        return Some(REFERENCE);
    }
    let word = line.trim().strip_prefix("<!-- align: ")?.strip_suffix(" -->")?;
    ALIGNS.iter().find(|a| a.0 == word).map(|a| a.1)
}

/// The line under an alignment comment, with `ALIGN_MARK` and the letter where its words start (after a heading's
/// `#`s), so the parser hands them over at the start of the paragraph's text.
fn aligned_line(line: &str, letter: char) -> String {
    let lead = line.len() - line.trim_start().len();
    let hashes = line[lead..].bytes().take_while(|b| *b == b'#').count();
    let at = if (1..=6).contains(&hashes) && line[lead + hashes..].starts_with(' ') { lead + hashes + 1 } else { lead };
    format!("{}{ALIGN_MARK}{letter}{}", &line[..at], &line[at..])
}

/// `^raised^` and `~lowered~`, as Pandoc writes them: one mark each side (`~~` is struck), no space inside, and not
/// after a backslash.
fn tag_single(text: &str, mark: char, tag: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let lone = |i: usize| chars[i] == mark && (i == 0 || (chars[i - 1] != mark && chars[i - 1] != '\\')) && chars.get(i + 1) != Some(&mark);
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        if lone(i) {
            let close = (i + 2..chars.len()).take_while(|&j| !chars[j].is_whitespace() && !matches!(chars[j], '[' | ']')).find(|&j| lone(j));
            if let Some(j) = close.filter(|_| !chars[i + 1].is_whitespace()) {
                out.push_str(&format!("<{tag}>{}</{tag}>", chars[i + 1..j].iter().collect::<String>()));
                i = j + 1;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn tag_pair(text: &str, marker: &str, tag: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(marker) {
        let after = &rest[at + marker.len()..];
        let opens = after.chars().next().is_some_and(|c| !c.is_whitespace() && !marker.starts_with(c));
        let close = opens.then(|| after.find(marker)).flatten().filter(|&end| {
            let inner = &after[..end];
            !inner.contains('\n') && inner.chars().last().is_some_and(|c| !c.is_whitespace())
        });
        match close {
            Some(end) => {
                out.push_str(&rest[..at]);
                out.push_str(&format!("<{tag}>{}</{tag}>", &after[..end]));
                rest = &after[end + marker.len()..];
            }
            None => {
                out.push_str(&rest[..at + marker.len()]);
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

struct ListAt {
    /// The numbering this list uses in numbering.xml; a numbered list gets its own so it starts again at 1.
    num: u32,
}

#[derive(Default)]
struct Para {
    style: Option<&'static str>,
    numbering: Option<(u32, usize)>,
    indent: usize,
    runs: String,
    border: bool,
    /// Centred, right or justified, as Word's `w:jc` names it; left is not written.
    align: Option<&'static str>,
    /// The paragraph's words as read, and where each run of them sits in `runs`, so a comment's marks can go
    /// around the very words it is about.
    plain: String,
    pieces: Vec<Piece>,
}

/// One run of words in a paragraph: where its words start in the paragraph's text, and its XML in `runs`.
struct Piece {
    plain_at: usize,
    xml_at: usize,
    xml_len: usize,
    rpr: String,
    text: String,
    removed: bool,
}

fn text_run(rpr: &str, text: &str, removed: bool) -> String {
    let t = if removed { "w:delText" } else { "w:t" };
    format!("<w:r>{rpr}<{t} xml:space=\"preserve\">{}</{t}></w:r>", esc(text))
}

struct Writer<'a> {
    body: String,
    para: Option<Para>,
    marks: Marks,
    link: Option<String>,
    lists: Vec<ListAt>,
    /// The first paragraph of a list item carries its bullet or number; later ones are only indented.
    item_starts: bool,
    quote: usize,
    code_block: bool,
    heading: Option<&'static str>,
    table: Option<(bool, bool)>,
    /// The look the next table takes (from the comment line above it), the widths of the one being written (fiftieths
    /// of a percent), and the column the next cell is in.
    table_next: Option<TableLook>,
    table_widths: Vec<u32>,
    table_col: usize,
    /// The table being written: its rows' fills, and which row is being written.
    table_fills: Vec<Option<[u8; 3]>>,
    table_row: usize,
    image: Option<(String, String)>,
    rels: Vec<(String, String, String)>,
    media: Vec<(String, Vec<u8>)>,
    nums: Vec<NumUse>,
    /// The labels from a list comment line, for the list under it.
    list_next: Option<Vec<ListLabel>>,
    /// The page's section breaks, in order; the body holds a marker where each one ends a section.
    sections: Vec<SectionBreak>,
    picture: &'a dyn Fn(&str) -> Option<Vec<u8>>,
    drawn: &'a HashMap<String, (Vec<u8>, (u32, u32))>,
    /// The paragraphs of the table cell being written, and the cells of its row.
    cell: String,
    row: String,
    /// Footnotes: their numbers in Word by label, in the order met; each one's paragraphs, by number.
    note_ids: HashMap<String, u32>,
    notes: Vec<(u32, String)>,
    /// Inside a footnote: its number, and the body written so far, put aside while the footnote is written.
    in_note: Option<(u32, String)>,
    /// The footnote's own mark goes first in its first paragraph.
    note_mark: bool,
    /// Tracked changes written so far, for their ids.
    changes: u32,
    /// The page's comments, and whether each has found its words yet. A comment's id in Word is its place here, from 1.
    comments: Vec<(WordComment, bool)>,
    /// The watermark's words, from its comment line.
    watermark: Option<String>,
    /// How the next picture is shown (from the comment before it), and the page's text: how wide and how high, in EMU.
    picture_next: Option<PictureLook>,
    room: (u64, u64),
    /// The pictures put in the file so far, by link: relationship, name and size; and how many times one is shown.
    shown: HashMap<String, (String, String, (u32, u32))>,
    drawings: usize,
    /// Pictures with words beside them, waiting for the next paragraph, which holds them.
    beside: String,
    /// The table being written has this many columns.
    table_columns: usize,
    /// The next paragraph is a caption (from its comment line), and its first words not yet written.
    caption_next: bool,
    caption_head: bool,
}

impl Writer<'_> {
    fn note_id(&mut self, label: &str) -> u32 {
        let next = self.note_ids.len() as u32 + 1;
        *self.note_ids.entry(label.to_owned()).or_insert(next)
    }

    fn rel(&mut self, kind: &str, target: String) -> String {
        let id = format!("rId{}", self.rels.len() + 10);
        self.rels.push((id.clone(), kind.to_owned(), target));
        id
    }

    fn context_para(&self) -> Para {
        let mut p = Para { style: self.heading, ..Para::default() };
        if self.code_block {
            p.style = Some("Code");
        } else if self.quote > 0 && p.style.is_none() {
            p.style = Some("Quote");
        }
        if let Some(list) = self.lists.last() {
            if self.item_starts {
                p.numbering = Some((list.num, self.lists.len() - 1));
            } else {
                p.indent = self.lists.len();
            }
        }
        p
    }

    fn ensure(&mut self) -> &mut Para {
        if self.para.is_none() && self.context_para().numbering.is_some() {
            self.item_starts = false;
            let mut p = self.context_para();
            p.numbering = self.lists.last().map(|l| (l.num, self.lists.len() - 1));
            p.indent = 0;
            return self.para.insert(p);
        }
        let fresh = self.context_para();
        self.para.get_or_insert(fresh)
    }

    fn flush(&mut self) {
        let Some(mut p) = self.para.take() else { return };
        if !self.comments.is_empty() {
            self.place_comments(&mut p);
        }
        if !self.beside.is_empty() && self.table.is_none() {
            // A paragraph that held only such a picture isn't one of its own.
            if p.runs.is_empty() && p.numbering.is_none() && !p.border {
                return;
            }
            p.runs.insert_str(0, &std::mem::take(&mut self.beside));
        }
        let mut ppr = String::new();
        if let Some(style) = p.style {
            ppr.push_str(&format!("<w:pStyle w:val=\"{style}\"/>"));
        }
        if let Some((num, level)) = p.numbering {
            ppr.push_str(&format!("<w:numPr><w:ilvl w:val=\"{}\"/><w:numId w:val=\"{num}\"/></w:numPr>", level.min(8)));
        }
        if p.border {
            ppr.push_str("<w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"BFBFBF\"/></w:pBdr>");
        }
        if p.indent > 0 {
            ppr.push_str(&format!("<w:ind w:left=\"{}\"/>", 720 * p.indent.min(8)));
        }
        if let Some(jc) = p.align {
            ppr.push_str(&format!("<w:jc w:val=\"{jc}\"/>"));
        }
        let ppr = if ppr.is_empty() { String::new() } else { format!("<w:pPr>{ppr}</w:pPr>") };
        let p_xml = format!("<w:p>{ppr}{}</w:p>", p.runs);
        if self.table.is_some() {
            // Inside a cell: the cell writes it.
            self.cell.push_str(&p_xml);
        } else {
            self.body.push_str(&p_xml);
        }
    }

    /// As `flush`, and a picture still waiting for words beside it gets a paragraph of its own.
    fn settle(&mut self) {
        self.flush();
        if !self.beside.is_empty() {
            let runs = std::mem::take(&mut self.beside);
            self.body.push_str(&format!("<w:p>{runs}</w:p>"));
        }
    }

    fn run(&mut self, text: &str) {
        let m = self.marks;
        let head = self.table.is_some_and(|t| t.1);
        let mut rpr = String::new();
        // Word wants a run's properties in its own order: fonts, bold, italic, strike, colour, size, underline...
        let look = m.look.word();
        let (fonts, rest) = look.split_at(look.find("<w:color").or_else(|| look.find("<w:sz")).unwrap_or(look.len()));
        rpr.push_str(fonts);
        if m.bold || head {
            rpr.push_str("<w:b/>");
        }
        if m.italic {
            rpr.push_str("<w:i/>");
        }
        if m.strike {
            rpr.push_str("<w:strike/>");
        }
        rpr.push_str(rest);
        if m.underline {
            rpr.push_str("<w:u w:val=\"single\"/>");
        }
        if m.highlight {
            rpr.push_str("<w:highlight w:val=\"yellow\"/>");
        }
        if m.sup || m.sub {
            rpr.push_str(if m.sup { "<w:vertAlign w:val=\"superscript\"/>" } else { "<w:vertAlign w:val=\"subscript\"/>" });
        }
        if m.code {
            rpr.push_str("<w:rStyle w:val=\"CodeChar\"/>");
        }
        if self.link.is_some() {
            rpr.push_str("<w:rStyle w:val=\"Hyperlink\"/>");
        }
        let rpr = if rpr.is_empty() { String::new() } else { format!("<w:rPr>{rpr}</w:rPr>") };
        let mut runs = String::new();
        // Each run of words: where it starts in `runs`, how long its XML is, and its words (None for a tab).
        let mut made: Vec<(usize, usize, Option<&str>)> = Vec::new();
        for (i, part) in text.split('\t').enumerate() {
            if i > 0 {
                runs.push_str(&format!("<w:r>{rpr}<w:tab/></w:r>"));
                made.push((0, 0, None));
            }
            if !part.is_empty() {
                let xml = text_run(&rpr, part, m.removed);
                made.push((runs.len(), xml.len(), Some(part)));
                runs.push_str(&xml);
            }
        }
        // What goes in front of the runs (a tracked change's and a link's opening tags) moves them along.
        let mut lead = 0;
        // A suggestion is a tracked change: Word shows it for accepting or rejecting.
        if (m.added || m.removed) && !runs.is_empty() {
            self.changes += 1;
            let tag = if m.removed { "w:del" } else { "w:ins" };
            let open = format!("<{tag} w:id=\"{}\" w:author=\"Mobius Docs\">", 9000 + self.changes);
            lead += open.len();
            runs = format!("{open}{runs}</{tag}>");
        }
        let link = self.link.clone();
        let p = self.ensure();
        if let Some(id) = link {
            let open = format!("<w:hyperlink r:id=\"{id}\">");
            lead += open.len();
            runs = format!("{open}{runs}</w:hyperlink>");
        }
        let base = p.runs.len() + lead;
        for (at, len, words) in made {
            match words {
                Some(words) => {
                    p.pieces.push(Piece { plain_at: p.plain.len(), xml_at: base + at, xml_len: len, rpr: rpr.clone(), text: words.to_owned(), removed: m.removed });
                    p.plain.push_str(words);
                }
                None => p.plain.push('\t'),
            }
        }
        p.runs.push_str(&runs);
    }

    /// Puts each comment not yet placed around the words it is about, when this paragraph has them: a mark before
    /// the first word, one after the last, and the comment's own mark after that. A run is cut in two where a
    /// comment starts or ends inside it.
    fn place_comments(&mut self, p: &mut Para) {
        // (piece, offset in its words, 0 for an end / 1 for a start so ends come first, the marks).
        let mut cuts: Vec<(usize, usize, u8, String)> = Vec::new();
        for (i, (c, placed)) in self.comments.iter_mut().enumerate() {
            let quote = c.quote.trim();
            if *placed || quote.is_empty() {
                continue;
            }
            let Some(a) = p.plain.find(quote) else { continue };
            let b = a + quote.len();
            let first = p.pieces.iter().position(|x| x.plain_at <= a && a < x.plain_at + x.text.len());
            let last = p.pieces.iter().position(|x| x.plain_at < b && b <= x.plain_at + x.text.len());
            if let (Some(first), Some(last)) = (first, last) {
                let id = i + 1;
                cuts.push((first, a - p.pieces[first].plain_at, 1, format!("<w:commentRangeStart w:id=\"{id}\"/>")));
                cuts.push((last, b - p.pieces[last].plain_at, 0, format!("<w:commentRangeEnd w:id=\"{id}\"/><w:r><w:commentReference w:id=\"{id}\"/></w:r>")));
                *placed = true;
            }
        }
        if cuts.is_empty() {
            return;
        }
        cuts.sort_by(|x, y| (x.0, x.1, x.2).cmp(&(y.0, y.1, y.2)));
        // From the last run back, so the places of the earlier ones in `runs` hold.
        for at in (0..p.pieces.len()).rev() {
            let mine: Vec<&(usize, usize, u8, String)> = cuts.iter().filter(|c| c.0 == at).collect();
            if mine.is_empty() {
                continue;
            }
            let piece = &p.pieces[at];
            let mut xml = String::new();
            let mut done = 0;
            for (_, offset, _, marks) in mine {
                if *offset > done {
                    xml.push_str(&text_run(&piece.rpr, &piece.text[done..*offset], piece.removed));
                    done = *offset;
                }
                xml.push_str(marks);
            }
            if done < piece.text.len() {
                xml.push_str(&text_run(&piece.rpr, &piece.text[done..], piece.removed));
            }
            p.runs.replace_range(piece.xml_at..piece.xml_at + piece.xml_len, &xml);
        }
    }

    fn picture(&mut self, url: &str, alt: &str) {
        let look = self.picture_next.take().unwrap_or_default();
        // A picture shown twice is in the file once.
        let known = self.shown.get(url).cloned();
        let Some((id, name, size)) = known.or_else(|| {
            let (bytes, size) = match self.drawn.get(url) {
                Some((bytes, size)) => (bytes.clone(), *size),
                None => (self.picture)(url).and_then(|b| Some((picture_size(&b)?, b))).map(|(size, b)| (b, size))?,
            };
            let name = format!("image{}.{}", self.media.len() + 1, picture_ext(&bytes)?);
            self.media.push((name.clone(), bytes));
            let id = self.rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", format!("media/{name}"));
            self.shown.insert(url.to_owned(), (id.clone(), name.clone(), size));
            Some((id, name, size))
        }) else {
            if !alt.is_empty() {
                self.run(&format!("[{alt}]"));
            }
            return;
        };
        self.drawings += 1;
        let n = self.drawings;
        // In a table, its share is of its cell.
        let room = if self.table.is_some() { cell_room(self.room.0, self.table_widths.get(self.table_col).map(|w| (u64::from(*w), 5000)).unwrap_or((1, self.table_columns.max(1) as u64))) } else { self.room.0 };
        let (cx, cy) = look.extent(size, room, self.room.1);
        let alt = esc(alt);
        let crop = src_rect(look.crop);
        let graphic = format!(
            "<wp:docPr id=\"{n}\" name=\"Picture {n}\" descr=\"{alt}\"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" noChangeAspect=\"1\"/></wp:cNvGraphicFramePr><a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:nvPicPr><pic:cNvPr id=\"{n}\" name=\"{name}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"{id}\"/>{crop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>"
        );
        if let Some(side) = look.beside().filter(|_| self.table.is_none() && self.in_note.is_none()) {
            // At its side of the text with the words running beside it: it belongs to the paragraph that comes next.
            self.beside.push_str(&format!(
                "<w:r><w:drawing><wp:anchor distT=\"0\" distB=\"114300\" distL=\"180000\" distR=\"180000\" simplePos=\"0\" relativeHeight=\"{n}\" behindDoc=\"0\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"0\"><wp:simplePos x=\"0\" y=\"0\"/><wp:positionH relativeFrom=\"column\"><wp:align>{side}</wp:align></wp:positionH><wp:positionV relativeFrom=\"paragraph\"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:wrapSquare wrapText=\"bothSides\"/>{graphic}</wp:anchor></w:drawing></w:r>"
            ));
            return;
        }
        let jc = look.jc();
        let p = self.ensure();
        if jc.is_some() && p.runs.is_empty() {
            p.align = jc;
        }
        p.runs.push_str(&format!("<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/>{graphic}</wp:inline></w:drawing></w:r>"));
    }
}

/// How wide a picture can be in a table's cell that is `share.0` in `share.1` of a text `room` EMU wide: the cell less
/// Word's own space at its sides.
fn cell_room(room: u64, share: (u64, u64)) -> u64 {
    (room * share.0 / share.1.max(1)).saturating_sub(216 * EMU_PER_TWIP).max(216 * EMU_PER_TWIP)
}

/// A Markdown document as a Word file. `picture` gives the bytes of a picture the document links to (its address as
/// written), or none; a picture it cannot give is written as its description.
pub fn markdown_to_docx(markdown: &str, title: &str, look: &PageLook, picture: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Vec<u8>, String> {
    markdown_to_docx_with(markdown, title, look, picture, &[])
}

/// As `markdown_to_docx`, with the page's comments: each goes to Word around the words it is about (the first place
/// they come in the document), under its author's name and time. One whose words are no longer there is kept at the
/// end of the document.
pub fn markdown_to_docx_with(markdown: &str, title: &str, look: &PageLook, picture: &dyn Fn(&str) -> Option<Vec<u8>>, comments: &[WordComment]) -> Result<Vec<u8>, String> {
    markdown_to_docx_keeping(markdown, title, look, picture, comments, None)
}

/// As `markdown_to_docx_with`, in the look a Word file came in with when there is one (`kept`, from `keep_look`): its
/// styles, theme and fonts, its page (size, margins, columns) and its headers and footers, in place of Docs' own.
pub fn markdown_to_docx_keeping(markdown: &str, title: &str, look: &PageLook, picture: &dyn Fn(&str) -> Option<Vec<u8>>, comments: &[WordComment], kept: Option<&WordLook>) -> Result<Vec<u8>, String> {
    let page = kept.and_then(|k| k.sect.clone()).unwrap_or_else(|| section(look, false));
    let (wide, tall, _) = text_box(&page);
    let mut w = Writer {
        picture_next: None,
        room: (wide, tall),
        shown: HashMap::new(),
        drawings: 0,
        beside: String::new(),
        table_columns: 0,
        body: String::new(),
        para: None,
        marks: Marks::default(),
        link: None,
        lists: Vec::new(),
        item_starts: false,
        quote: 0,
        code_block: false,
        heading: None,
        table: None,
        table_next: None,
        table_widths: Vec::new(),
        table_col: 0,
        table_fills: Vec::new(),
        table_row: 0,
        image: None,
        rels: Vec::new(),
        media: Vec::new(),
        nums: Vec::new(),
        list_next: None,
        sections: Vec::new(),
        picture,
        drawn: &look.drawn,
        cell: String::new(),
        row: String::new(),
        note_ids: HashMap::new(),
        notes: Vec::new(),
        in_note: None,
        note_mark: false,
        changes: 0,
        watermark: None,
        caption_next: false,
        caption_head: false,
        comments: {
            // Only comments with words go; a reply follows its thread's first comment to its new place.
            let kept: Vec<usize> = (0..comments.len()).filter(|i| !comments[*i].text.trim().is_empty()).collect();
            kept.iter().enumerate().map(|(at, i)| {
                let mut c = comments[*i].clone();
                c.reply_to = c.reply_to.and_then(|r| kept.iter().position(|k| *k == r)).filter(|r| *r < at);
                if let Some(r) = c.reply_to {
                    // A reply is about the words its thread is about, and done when the thread is.
                    c.quote = comments[kept[r]].quote.clone();
                    c.resolved = comments[kept[r]].resolved;
                }
                (c, false)
            }).collect()
        },
    };
    let options = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS | Options::ENABLE_FOOTNOTES | Options::ENABLE_MATH;
    let tagged = tag_marks(markdown);
    for event in Parser::new_ext(&tagged, options) {
        if let Some((_, alt)) = w.image.as_mut() {
            match event {
                Event::Text(t) | Event::Code(t) => {
                    alt.push_str(&t);
                    continue;
                }
                Event::End(TagEnd::Image) => {
                    let (url, alt) = w.image.take().unwrap_or_default();
                    w.picture(&url, &alt);
                    continue;
                }
                _ => continue,
            }
        }
        match event {
            Event::Start(Tag::Paragraph) => {
                if w.para.as_ref().is_some_and(|p| !p.runs.is_empty()) {
                    w.flush();
                }
                if std::mem::take(&mut w.caption_next) {
                    w.ensure().style = Some("Caption");
                    w.caption_head = true;
                }
                w.ensure();
                if std::mem::take(&mut w.note_mark) {
                    w.ensure().runs.push_str("<w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space=\"preserve\"> </w:t></w:r>");
                }
            }
            // A footnote: `[^1]` in the text is Word's number there, and `[^1]: …` its text at the foot of the page.
            Event::FootnoteReference(label) => {
                let id = w.note_id(&label);
                w.ensure().runs.push_str(&format!("<w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteReference w:id=\"{id}\"/></w:r>"));
            }
            Event::Start(Tag::FootnoteDefinition(label)) => {
                w.settle();
                let id = w.note_id(&label);
                let body = std::mem::take(&mut w.body);
                w.in_note = Some((id, body));
                w.heading = Some("FootnoteText");
                w.note_mark = true;
            }
            Event::End(TagEnd::FootnoteDefinition) => {
                w.flush();
                w.heading = None;
                w.note_mark = false;
                if let Some((id, body)) = w.in_note.take() {
                    let text = std::mem::replace(&mut w.body, body);
                    w.notes.push((id, text));
                }
            }
            Event::End(TagEnd::Paragraph) => w.flush(),
            // An equation (`$…$` in a line, `$$ … $$` of its own): a Word equation holding its LaTeX in Word's linear
            // form, which Word draws as LaTeX once it is switched to (Equation > LaTeX, then Professional).
            Event::InlineMath(tex) => w.ensure().runs.push_str(&omath(&tex)),
            Event::DisplayMath(tex) => {
                // On a paragraph of its own, centred, as Word puts a display equation.
                let alone = w.para.as_ref().is_none_or(|p| p.runs.is_empty());
                if !alone {
                    w.flush();
                }
                w.ensure().runs.push_str(&format!("<m:oMathPara>{}</m:oMathPara>", omath(tex.trim())));
                w.flush();
            }
            Event::Start(Tag::Heading { level, .. }) => {
                w.flush();
                w.heading = Some(match level {
                    HeadingLevel::H1 => "Heading1",
                    HeadingLevel::H2 => "Heading2",
                    HeadingLevel::H3 => "Heading3",
                    HeadingLevel::H4 => "Heading4",
                    HeadingLevel::H5 => "Heading5",
                    HeadingLevel::H6 => "Heading6",
                });
                w.ensure();
            }
            Event::End(TagEnd::Heading(_)) => {
                w.flush();
                w.heading = None;
            }
            Event::Start(Tag::BlockQuote(_)) => {
                w.flush();
                w.quote += 1;
            }
            Event::End(TagEnd::BlockQuote(_)) => {
                w.flush();
                w.quote = w.quote.saturating_sub(1);
            }
            Event::Start(Tag::CodeBlock(kind)) => {
                w.flush();
                w.code_block = true;
                let _ = matches!(kind, CodeBlockKind::Fenced(_));
            }
            Event::End(TagEnd::CodeBlock) => {
                w.flush();
                w.code_block = false;
            }
            Event::Start(Tag::List(first)) => {
                w.flush();
                let numbered = first.is_some();
                let level = w.lists.len();
                // A list inside another counts by the outermost list's labels.
                let labels = match w.lists.first() {
                    Some(top) => w.nums.get(top.num as usize - 1).and_then(|n| n.labels.clone()),
                    None => w.list_next.take(),
                };
                let start = first.unwrap_or(1).clamp(1, 999_999_999) as u32;
                w.nums.push(NumUse { numbered, start, level, labels: labels.filter(|_| numbered || level > 0) });
                w.lists.push(ListAt { num: w.nums.len() as u32 });
            }
            Event::End(TagEnd::List(_)) => {
                w.flush();
                w.lists.pop();
            }
            Event::Start(Tag::Item) => {
                w.flush();
                w.item_starts = true;
            }
            Event::End(TagEnd::Item) => {
                w.flush();
                w.item_starts = false;
            }
            Event::TaskListMarker(done) => w.run(if done { "☒ " } else { "☐ " }),
            // How the picture under it, or right after it in a line, is shown.
            Event::Html(line) | Event::InlineHtml(line) if PictureLook::parse(&line).is_some() => w.picture_next = PictureLook::parse(&line),
            Event::Html(block) if block.trim().starts_with(TABLE_MARK) => w.table_next = TableLook::parse(&block),
            Event::Html(block) if block.trim().starts_with(LIST_MARK) => w.list_next = ListLabel::parse_line(&block),
            Event::Start(Tag::Table(columns)) => {
                w.settle();
                w.table_columns = columns.len();
                let look = w.table_next.take().unwrap_or_default();
                let style = esc(look.style.as_deref().unwrap_or("TableGrid"));
                // Widths go back only while the table has as many columns as they were measured for.
                let widths: Vec<u32> = if look.widths.len() == columns.len() { look.widths.clone() } else { Vec::new() };
                // The table's own lines, over its style's.
                let lines = look.borders.and_then(|b| TABLE_BORDERS.iter().find(|(name, _)| *name == b)).map_or_else(String::new, |(_, on)| {
                    let sides: String = ["top", "left", "bottom", "right", "insideH", "insideV"]
                        .iter()
                        .zip(on)
                        .map(|(side, on)| if *on { format!("<w:{side} w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"auto\"/>") } else { format!("<w:{side} w:val=\"nil\"/>") })
                        .collect();
                    format!("<w:tblBorders>{sides}</w:tblBorders>")
                });
                w.table_fills = look.fills.clone();
                w.table_row = 0;
                if widths.is_empty() {
                    w.body.push_str(&format!("<w:tbl><w:tblPr><w:tblStyle w:val=\"{style}\"/><w:tblW w:w=\"0\" w:type=\"auto\"/>{lines}</w:tblPr><w:tblGrid>{}</w:tblGrid>", format!("<w:gridCol w:w=\"{}\"/>", w.room.0 / EMU_PER_TWIP / columns.len().max(1) as u64).repeat(columns.len())));
                    w.table_widths.clear();
                } else {
                    let total: u32 = widths.iter().sum::<u32>().max(1);
                    let grid: String = widths.iter().map(|p| format!("<w:gridCol w:w=\"{}\"/>", p * TEXT_WIDTH_TWIPS / total)).collect();
                    w.body.push_str(&format!("<w:tbl><w:tblPr><w:tblStyle w:val=\"{style}\"/><w:tblW w:w=\"5000\" w:type=\"pct\"/>{lines}<w:tblLayout w:type=\"fixed\"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>"));
                    w.table_widths = widths.iter().map(|p| p * 5000 / total).collect();
                }
                w.table = Some((true, false));
            }
            Event::End(TagEnd::Table) => {
                w.body.push_str("</w:tbl><w:p/>");
                w.table = None;
            }
            Event::Start(Tag::TableHead) => {
                w.row.clear();
                w.table_col = 0;
                w.table = Some((true, true));
            }
            Event::End(TagEnd::TableHead) => {
                w.body.push_str(&format!("<w:tr><w:trPr><w:tblHeader/></w:trPr>{}</w:tr>", w.row));
                w.table = Some((true, false));
                w.table_row += 1;
            }
            Event::Start(Tag::TableRow) => {
                w.row.clear();
                w.table_col = 0;
            }
            Event::End(TagEnd::TableRow) => {
                w.body.push_str(&format!("<w:tr>{}</w:tr>", w.row));
                w.table_row += 1;
            }
            Event::Start(Tag::TableCell) => w.cell.clear(),
            Event::End(TagEnd::TableCell) => {
                w.flush();
                let inner = if w.cell.is_empty() { "<w:p/>".to_owned() } else { std::mem::take(&mut w.cell) };
                let width = w.table_widths.get(w.table_col).map_or_else(|| "<w:tcW w:w=\"0\" w:type=\"auto\"/>".to_owned(), |pct| format!("<w:tcW w:w=\"{pct}\" w:type=\"pct\"/>"));
                w.table_col += 1;
                let fill = w.table_fills.get(w.table_row).copied().flatten().map_or_else(String::new, |[r, g, b]| format!("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{r:02X}{g:02X}{b:02X}\"/>"));
                w.row.push_str(&format!("<w:tc><w:tcPr>{width}{fill}</w:tcPr>{inner}</w:tc>"));
            }
            Event::Start(Tag::Emphasis) => w.marks.italic = true,
            Event::End(TagEnd::Emphasis) => w.marks.italic = false,
            Event::Start(Tag::Strong) => w.marks.bold = true,
            Event::End(TagEnd::Strong) => w.marks.bold = false,
            Event::Start(Tag::Strikethrough) => w.marks.strike = true,
            Event::End(TagEnd::Strikethrough) => w.marks.strike = false,
            // Highlight, underline, raised and lowered, as `tag_marks` wrote them.
            Event::InlineHtml(tag) => match tag.as_ref() {
                "<mark>" => w.marks.highlight = true,
                "</mark>" => w.marks.highlight = false,
                "<ins>" => w.marks.underline = true,
                "</ins>" => w.marks.underline = false,
                "<sup>" => w.marks.sup = true,
                "</sup>" => w.marks.sup = false,
                "<sub>" => w.marks.sub = true,
                "</sub>" => w.marks.sub = false,
                "<add>" => w.marks.added = true,
                "</add>" => w.marks.added = false,
                "<del>" => w.marks.removed = true,
                "</del>" => w.marks.removed = false,
                "<br>" | "<br/>" | "<br />" => w.ensure().runs.push_str("<w:r><w:br/></w:r>"),
                "</span>" => w.marks.look = Look::default(),
                t if t.starts_with("<span ") => w.marks.look = Look::from_span(t),
                _ => {}
            },
            Event::Html(block) if watermark_of(&block).is_some() => w.watermark = watermark_of(&block),
            Event::Html(block) if block.trim() == CAPTION_MARK => w.caption_next = true,
            Event::Html(block) if block.trim() == PAGE_BREAK => {
                w.settle();
                w.body.push_str("<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>");
            }
            Event::Html(block) if SectionBreak::parse_line(&block).is_some() => {
                w.settle();
                // The section that ends here is written once the page's own section is known (see `package`).
                w.body.push_str(&format!("<w:p><w:pPr>{}</w:pPr></w:p>", section_marker(w.sections.len())));
                w.sections.extend(SectionBreak::parse_line(&block));
            }
            Event::Start(Tag::Link { dest_url, .. }) => {
                let url = dest_url.to_string();
                // Only web and mail links go out: a link to another document of the workspace means nothing in Word.
                if url.starts_with("http://") || url.starts_with("https://") || url.starts_with("mailto:") {
                    let id = w.rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", url);
                    w.link = Some(id);
                }
            }
            Event::End(TagEnd::Link) => w.link = None,
            Event::Start(Tag::Image { dest_url, .. }) => w.image = Some((dest_url.to_string(), String::new())),
            Event::Text(text) => {
                if w.code_block {
                    let mut lines = text.split('\n').peekable();
                    while let Some(line) = lines.next() {
                        if lines.peek().is_none() && line.is_empty() {
                            break;
                        }
                        w.run(line);
                        w.flush();
                    }
                } else if let Some(rest) = text.strip_prefix(ALIGN_MARK) {
                    // An aligned paragraph's first words (see `aligned_line`).
                    let jc = ALIGNS.iter().find(|a| rest.starts_with(a.1)).map(|a| a.2);
                    let listed = rest.starts_with(REFERENCE);
                    let rest = if jc.is_some() || listed { &rest[1..] } else { rest };
                    let p = w.ensure();
                    p.align = jc;
                    if listed {
                        p.style = Some("Bibliography");
                    }
                    if !rest.is_empty() {
                        w.run(rest);
                    }
                } else if std::mem::take(&mut w.caption_head) && caption_head(&text).is_some() {
                    // `Figure 3: ` as Word writes a caption: the word, its number in a SEQ field, then the words.
                    let (kind, n, rest) = caption_head(&text).unwrap_or(("Figure", "1", ""));
                    w.run(&format!("{kind} "));
                    w.ensure().runs.push_str(&format!("<w:fldSimple w:instr=\" SEQ {kind} \\* ARABIC \"><w:r><w:t>{n}</w:t></w:r></w:fldSimple>"));
                    w.run(&format!(": {rest}"));
                } else {
                    w.run(&text);
                }
            }
            Event::Code(text) => {
                w.marks.code = true;
                w.run(&text);
                w.marks.code = false;
            }
            Event::SoftBreak => w.run(" "),
            Event::HardBreak => w.ensure().runs.push_str("<w:r><w:br/></w:r>"),
            Event::Rule => {
                w.flush();
                w.ensure().border = true;
                w.flush();
            }
            // HTML (Mobius's own notes in comments) and anything else stay behind.
            _ => {}
        }
    }
    w.settle();
    // Comments whose words were not found: their marks alone, at the end of the last paragraph.
    let lost: String = w.comments.iter().enumerate().filter(|(_, c)| !c.1).map(|(i, _)| format!("<w:r><w:commentReference w:id=\"{}\"/></w:r>", i + 1)).collect();
    if !lost.is_empty() {
        match w.body.rfind("</w:p>") {
            Some(at) => w.body.insert_str(at, &lost),
            None => w.comments.clear(),
        }
    }
    package(&w, title, look, kept)
}

/// Milliseconds since 1970 as `2026-12-01T10:00:00Z`.
fn iso_of(ms: u64) -> String {
    let secs = ms / 1000;
    let (days, rem) = ((secs / 86_400) as i64, secs % 86_400);
    // The civil date from days (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}

/// The section's page: size and way round, margins, and the header and footer it points at (`rId3`, `rId4`; a
/// watermark's own first-page header `rIdMark` when the first page has no number or title).
fn section(look: &PageLook, watermark: bool) -> String {
    // Twentieths of a point: A4 is 210 x 297 mm, Letter 8.5 x 11 inches.
    let (mut pw, mut ph) = if look.letter { (12240, 15840) } else { (11906, 16838) };
    if look.landscape {
        std::mem::swap(&mut pw, &mut ph);
    }
    let orient = if look.landscape { " w:orient=\"landscape\"" } else { "" };
    let (side, top) = ((look.side * 1440.0).round() as u32, (look.top * 1440.0).round() as u32);
    let mut refs = String::new();
    if look.title_on_top || watermark {
        refs.push_str("<w:headerReference w:type=\"default\" r:id=\"rId3\"/>");
    }
    if watermark && look.skip_first && (look.title_on_top || look.numbers != Numbers::None) {
        refs.push_str("<w:headerReference w:type=\"first\" r:id=\"rIdMark\"/>");
    }
    if look.numbers != Numbers::None {
        refs.push_str("<w:footerReference w:type=\"default\" r:id=\"rId4\"/>");
    }
    // A first page of its own, with no header or footer given for it, is a first page with neither.
    let first = if look.skip_first && !refs.is_empty() { "<w:titlePg/>" } else { "" };
    format!("<w:sectPr>{refs}<w:pgSz w:w=\"{pw}\" w:h=\"{ph}\"{orient}/><w:pgMar w:top=\"{top}\" w:right=\"{side}\" w:bottom=\"{top}\" w:left=\"{side}\" w:header=\"708\" w:footer=\"708\" w:gutter=\"0\"/>{first}</w:sectPr>")
}

fn package(w: &Writer<'_>, title: &str, look: &PageLook, kept: Option<&WordLook>) -> Result<Vec<u8>, String> {
    const NS: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\"";
    const EXTRA_NS: &str = "xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\" xmlns:w14=\"http://schemas.microsoft.com/office/word/2010/wordml\" xmlns:w15=\"http://schemas.microsoft.com/office/word/2012/wordml\"";
    const PART_NS: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\"";
    // A Word file's own page and styles, when it came in from Word: its headings keep its own heading styles' ids.
    let body = kept.map_or_else(|| w.body.clone(), |k| k.restyled(&w.body));
    // A table style the file's own styles no longer have (or a page going to Word without them) is Docs' plain grid.
    let have: Vec<String> = style_names(kept.and_then(|k| k.styles.as_deref()).unwrap_or(STYLES)).into_iter().map(|(id, _)| id).collect();
    let body = plain_missing_table_styles(&body, &have);
    // A Word file's own page keeps its own headers, and so no watermark of Docs'.
    let watermark = w.watermark.as_deref().filter(|_| !kept.is_some_and(|k| k.sect.is_some()));
    let sect = kept.and_then(|k| k.sect.clone()).unwrap_or_else(|| section(look, watermark.is_some()));
    let look = &if kept.is_some_and(|k| k.sect.is_some()) { PageLook { numbers: Numbers::None, title_on_top: false, ..look.clone() } } else { look.clone() };
    // Each section break ends the section before it: its properties sit in the break's paragraph, and the body's own
    // `<w:sectPr>` is the last section's.
    let mut body = body;
    let mut ending = (SectionStart::NextPage, None, 0u8);
    for (i, next) in w.sections.iter().enumerate() {
        let (start, landscape, columns) = ending;
        let here = if columns == 0 { sect.clone() } else { section_as(&sect, start, landscape, columns) };
        body = body.replacen(&section_marker(i), &here, 1);
        ending = (next.start, next.landscape, next.columns.max(1));
    }
    let sect = if ending.2 == 0 { sect } else { section_as(&sect, ending.0, ending.1, ending.2) };
    let document = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document {NS}><w:body>{body}{sect}</w:body></w:document>");
    // The title, small and grey at the top, and the watermark behind the text; the page's number in a PAGE field at the foot.
    const VML_NS: &str = "xmlns:v=\"urn:schemas-microsoft-com:vml\" xmlns:o=\"urn:schemas-microsoft-com:office:office\"";
    let text_pt = {
        let (pw, ph) = if look.letter { (612.0, 792.0) } else { (595.3, 841.9) };
        (if look.landscape { ph } else { pw }) - 2.0 * look.side * 72.0
    };
    let mark = watermark.map(|words| watermark_para(words, text_pt)).unwrap_or_default();
    let header = (look.title_on_top || watermark.is_some()).then(|| {
        let title = if look.title_on_top {
            format!("<w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:r><w:rPr><w:color w:val=\"7F7F7F\"/><w:sz w:val=\"18\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>", esc(title))
        } else {
            String::new()
        };
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:hdr {PART_NS} {VML_NS}>{mark}{title}</w:hdr>")
    });
    // On a title page with no number or title, the watermark still goes behind it.
    let first_header = (watermark.is_some() && look.skip_first && (look.title_on_top || look.numbers != Numbers::None))
        .then(|| format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:hdr {PART_NS} {VML_NS}>{mark}</w:hdr>"));
    let footer = (look.numbers != Numbers::None).then(|| {
        let jc = if look.numbers == Numbers::Corner { "right" } else { "center" };
        format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:ftr {PART_NS}><w:p><w:pPr><w:jc w:val=\"{jc}\"/></w:pPr><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText xml:space=\"preserve\"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p></w:ftr>"
        )
    });
    let mut rels = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering\" Target=\"numbering.xml\"/>");
    if header.is_some() {
        rels.push_str("<Relationship Id=\"rId3\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header1.xml\"/>");
    }
    if first_header.is_some() {
        rels.push_str("<Relationship Id=\"rIdMark\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header-first.xml\"/>");
    }
    if footer.is_some() {
        rels.push_str("<Relationship Id=\"rId4\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer\" Target=\"footer1.xml\"/>");
    }
    // Footnotes, after Word's two separators; a footnote with a mark but no text still gets an empty one.
    let footnotes = (!w.note_ids.is_empty()).then(|| {
        let mut xml = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:footnotes {PART_NS}><w:footnote w:type=\"separator\" w:id=\"-1\"><w:p><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type=\"continuationSeparator\" w:id=\"0\"><w:p><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>");
        let mut ids: Vec<u32> = w.note_ids.values().copied().collect();
        ids.sort_unstable();
        for id in ids {
            let text = w.notes.iter().find(|(n, _)| *n == id).map(|(_, t)| t.clone()).unwrap_or_else(|| "<w:p><w:pPr><w:pStyle w:val=\"FootnoteText\"/></w:pPr><w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteRef/></w:r></w:p>".to_owned());
            xml.push_str(&format!("<w:footnote w:id=\"{id}\">{text}</w:footnote>"));
        }
        xml.push_str("</w:footnotes>");
        xml
    });
    if footnotes.is_some() {
        rels.push_str("<Relationship Id=\"rId5\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes\" Target=\"footnotes.xml\"/><Relationship Id=\"rId6\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings\" Target=\"settings.xml\"/>");
    }
    let comments = (!w.comments.is_empty()).then(|| {
        let mut xml = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:comments {PART_NS} {EXTRA_NS} mc:Ignorable=\"w14\">");
        for (i, (c, _)) in w.comments.iter().enumerate() {
            let by = if c.by.trim().is_empty() { "Mobius Docs" } else { c.by.trim() };
            let initials: String = by.split_whitespace().filter_map(|part| part.chars().next()).take(3).collect::<String>().to_uppercase();
            let date = if c.when_ms > 0 { format!(" w:date=\"{}\"", iso_of(c.when_ms)) } else { String::new() };
            xml.push_str(&format!("<w:comment w:id=\"{}\" w:author=\"{}\"{date} w:initials=\"{}\">", i + 1, esc(by), esc(&initials)));
            let lines: Vec<&str> = c.text.trim().lines().collect();
            for (n, line) in lines.iter().enumerate() {
                // The last paragraph carries the id that replies and "done" point at.
                let id = if n + 1 == lines.len() { format!(" w14:paraId=\"{}\"", para_id(i + 1)) } else { String::new() };
                xml.push_str(&format!("<w:p{id}><w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>", esc(line)));
            }
            xml.push_str("</w:comment>");
        }
        xml.push_str("</w:comments>");
        xml
    });
    // Threads: which comment each reply answers, and which threads are done (Word 2013 and later read this part).
    let threads = comments.is_some().then(|| {
        let mut xml = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w15:commentsEx {EXTRA_NS} mc:Ignorable=\"w15\">");
        for (i, (c, _)) in w.comments.iter().enumerate() {
            let parent = c.reply_to.map(|r| format!(" w15:paraIdParent=\"{}\"", para_id(r + 1))).unwrap_or_default();
            xml.push_str(&format!("<w15:commentEx w15:paraId=\"{}\"{parent} w15:done=\"{}\"/>", para_id(i + 1), u8::from(c.resolved)));
        }
        xml.push_str("</w15:commentsEx>");
        xml
    });
    if comments.is_some() {
        rels.push_str("<Relationship Id=\"rIdComments\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments\" Target=\"comments.xml\"/><Relationship Id=\"rIdThreads\" Type=\"http://schemas.microsoft.com/office/2011/relationships/commentsExtended\" Target=\"commentsExtended.xml\"/>");
    }
    if let Some(k) = kept {
        for p in &k.parts {
            rels.push_str(&format!("<Relationship Id=\"{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/{}\" Target=\"{}\"/>", p.rid, p.kind, esc(&p.name)));
        }
        if k.theme.is_some() {
            rels.push_str("<Relationship Id=\"rIdLookTheme\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme\" Target=\"theme/theme1.xml\"/>");
        }
        if k.fonts.is_some() {
            rels.push_str("<Relationship Id=\"rIdLookFonts\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable\" Target=\"fontTable.xml\"/>");
        }
    }
    for (id, kind, target) in &w.rels {
        let external = if kind.ends_with("/hyperlink") { " TargetMode=\"External\"" } else { "" };
        rels.push_str(&format!("<Relationship Id=\"{id}\" Type=\"{kind}\" Target=\"{}\"{external}/>", esc(target)));
    }
    rels.push_str("</Relationships>");
    let mut numbering = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:numbering xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">");
    for (abs, numbered) in [(0, false), (1, true)] {
        numbering.push_str(&format!("<w:abstractNum w:abstractNumId=\"{abs}\"><w:multiLevelType w:val=\"hybridMultilevel\"/>"));
        for level in 0..9 {
            let (fmt, text) = if numbered { ("decimal", format!("%{}.", level + 1)) } else { ("bullet", ["•", "◦", "▪"][level % 3].to_owned()) };
            numbering.push_str(&format!(
                "<w:lvl w:ilvl=\"{level}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{fmt}\"/><w:lvlText w:val=\"{text}\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{}\" w:hanging=\"360\"/></w:pPr></w:lvl>",
                720 * (level + 1)
            ));
        }
        numbering.push_str("</w:abstractNum>");
    }
    // A numbered list with its own labels counts by its own abstract numbering (one after Docs' two).
    for (i, n) in w.nums.iter().enumerate() {
        let Some(labels) = n.labels.as_ref().filter(|_| n.numbered) else { continue };
        numbering.push_str(&format!("<w:abstractNum w:abstractNumId=\"{}\"><w:multiLevelType w:val=\"hybridMultilevel\"/>", i + 2));
        for level in 0..9 {
            let label = labels.get(level).cloned().unwrap_or_else(ListLabel::plain);
            numbering.push_str(&format!(
                "<w:lvl w:ilvl=\"{level}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{}\"/><w:lvlText w:val=\"{}\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{}\" w:hanging=\"360\"/></w:pPr></w:lvl>",
                label.fmt,
                esc(&label.level_text(level)),
                720 * (level + 1)
            ));
        }
        numbering.push_str("</w:abstractNum>");
    }
    for (i, n) in w.nums.iter().enumerate() {
        let id = i + 1;
        let abs = if n.numbered && n.labels.is_some() { i + 2 } else { usize::from(n.numbered) };
        // Each numbered list counts from its own start (1 unless the page says otherwise), at its own depth.
        let restart = if n.numbered { format!("<w:lvlOverride w:ilvl=\"{}\"><w:startOverride w:val=\"{}\"/></w:lvlOverride>", n.level.min(8), n.start) } else { String::new() };
        numbering.push_str(&format!("<w:num w:numId=\"{id}\"><w:abstractNumId w:val=\"{abs}\"/>{restart}</w:num>"));
    }
    numbering.push_str("</w:numbering>");
    let mut types = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpeg\" ContentType=\"image/jpeg\"/><Default Extension=\"gif\" ContentType=\"image/gif\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/><Override PartName=\"/word/numbering.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>");
    if header.is_some() {
        types.push_str("<Override PartName=\"/word/header1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/>");
    }
    if first_header.is_some() {
        types.push_str("<Override PartName=\"/word/header-first.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/>");
    }
    if footnotes.is_some() {
        types.push_str("<Override PartName=\"/word/footnotes.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml\"/><Override PartName=\"/word/settings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml\"/>");
    }
    if footer.is_some() {
        types.push_str("<Override PartName=\"/word/footer1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml\"/>");
    }
    if comments.is_some() {
        types.push_str("<Override PartName=\"/word/comments.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml\"/><Override PartName=\"/word/commentsExtended.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml\"/>");
    }
    if let Some(k) = kept {
        for p in &k.parts {
            types.push_str(&format!("<Override PartName=\"/word/{}\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.{}+xml\"/>", esc(&p.name), p.kind));
        }
        if k.theme.is_some() {
            types.push_str("<Override PartName=\"/word/theme/theme1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.theme+xml\"/>");
        }
        if k.fonts.is_some() {
            types.push_str("<Override PartName=\"/word/fontTable.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml\"/>");
        }
        let mut exts: Vec<String> = k.media.iter().filter_map(|(n, _)| n.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase())).collect();
        exts.sort();
        exts.dedup();
        for ext in exts.iter().filter(|e| !["png", "jpeg", "gif", "xml", "rels"].contains(&e.as_str())) {
            if let Some(kind) = media_type(ext) {
                types.push_str(&format!("<Default Extension=\"{ext}\" ContentType=\"{kind}\"/>"));
            }
        }
    }
    types.push_str("</Types>");
    let root_rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>";
    let core = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{}</dc:title><dc:creator>Mobius</dc:creator></cp:coreProperties>",
        esc(title)
    );

    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut put = |name: &str, bytes: &[u8]| -> Result<(), String> {
        zip.start_file(name, opts).map_err(|e| e.to_string())?;
        zip.write_all(bytes).map_err(|e| e.to_string())
    };
    put("[Content_Types].xml", types.as_bytes())?;
    put("_rels/.rels", root_rels.as_bytes())?;
    put("docProps/core.xml", core.as_bytes())?;
    put("word/document.xml", document.as_bytes())?;
    put("word/_rels/document.xml.rels", rels.as_bytes())?;
    put("word/styles.xml", kept.and_then(|k| k.styles.as_deref()).map_or_else(|| STYLES.to_owned(), with_our_styles).as_bytes())?;
    if let Some(k) = kept {
        for p in &k.parts {
            put(&format!("word/{}", p.name), &p.xml)?;
            if let Some(r) = &p.rels {
                put(&format!("word/_rels/{}.rels", p.name), r)?;
            }
        }
        for (name, bytes) in &k.media {
            put(&format!("word/media/{name}"), bytes)?;
        }
        if let Some(t) = &k.theme {
            put("word/theme/theme1.xml", t)?;
        }
        if let Some(f) = &k.fonts {
            put("word/fontTable.xml", f)?;
        }
    }
    put("word/numbering.xml", numbering.as_bytes())?;
    if let Some(header) = &header {
        put("word/header1.xml", header.as_bytes())?;
    }
    if let Some(header) = &first_header {
        put("word/header-first.xml", header.as_bytes())?;
    }
    if let Some(footer) = &footer {
        put("word/footer1.xml", footer.as_bytes())?;
    }
    if let Some(footnotes) = &footnotes {
        put("word/footnotes.xml", footnotes.as_bytes())?;
        put("word/settings.xml", format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:settings {PART_NS}><w:footnotePr><w:footnote w:id=\"-1\"/><w:footnote w:id=\"0\"/></w:footnotePr></w:settings>").as_bytes())?;
    }
    if let Some(comments) = &comments {
        put("word/comments.xml", comments.as_bytes())?;
    }
    if let Some(threads) = &threads {
        put("word/commentsExtended.xml", threads.as_bytes())?;
    }
    for (name, bytes) in &w.media {
        put(&format!("word/media/{name}"), bytes)?;
    }
    Ok(zip.finish().map_err(|e| e.to_string())?.into_inner())
}

const STYLES: &str = concat!(
    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">",
    "<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\" w:eastAsia=\"Calibri\" w:cs=\"Calibri\"/><w:sz w:val=\"22\"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after=\"160\" w:line=\"276\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults>",
    "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"FootnoteText\"><w:name w:val=\"footnote text\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:rPr><w:sz w:val=\"18\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Caption\"><w:name w:val=\"caption\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:spacing w:after=\"200\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val=\"44546A\"/><w:sz w:val=\"18\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Bibliography\"><w:name w:val=\"Bibliography\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:ind w:left=\"720\" w:hanging=\"720\"/></w:pPr></w:style>",
    "<w:style w:type=\"character\" w:styleId=\"FootnoteReference\"><w:name w:val=\"footnote reference\"/><w:rPr><w:vertAlign w:val=\"superscript\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading1\"><w:name w:val=\"heading 1\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:spacing w:before=\"360\" w:after=\"120\"/><w:outlineLvl w:val=\"0\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"40\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading2\"><w:name w:val=\"heading 2\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:spacing w:before=\"280\" w:after=\"100\"/><w:outlineLvl w:val=\"1\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"32\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading3\"><w:name w:val=\"heading 3\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:spacing w:before=\"240\" w:after=\"80\"/><w:outlineLvl w:val=\"2\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"26\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading4\"><w:name w:val=\"heading 4\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:outlineLvl w:val=\"3\"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading5\"><w:name w:val=\"heading 5\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:outlineLvl w:val=\"4\"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading6\"><w:name w:val=\"heading 6\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:outlineLvl w:val=\"5\"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Quote\"><w:name w:val=\"Quote\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:pBdr><w:left w:val=\"single\" w:sz=\"18\" w:space=\"8\" w:color=\"BFBFBF\"/></w:pBdr><w:ind w:left=\"360\"/></w:pPr><w:rPr><w:i/><w:color w:val=\"595959\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Code\"><w:name w:val=\"Code\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F2F2F2\"/><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/><w:sz w:val=\"20\"/></w:rPr></w:style>",
    "<w:style w:type=\"character\" w:styleId=\"CodeChar\"><w:name w:val=\"Code Char\"/><w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F2F2F2\"/></w:rPr></w:style>",
    "<w:style w:type=\"character\" w:styleId=\"Hyperlink\"><w:name w:val=\"Hyperlink\"/><w:rPr><w:color w:val=\"0563C1\"/><w:u w:val=\"single\"/></w:rPr></w:style>",
    "<w:style w:type=\"table\" w:styleId=\"TableGrid\"><w:name w:val=\"Table Grid\"/><w:tblPr><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:left w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:right w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/></w:tblBorders><w:tblCellMar><w:left w:w=\"108\" w:type=\"dxa\"/><w:right w:w=\"108\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr></w:style>",
    "</w:styles>"
);

// ---- A Word file's own look, kept for the way back ----

/// A Word file's look, kept beside a page that came in from Word (`keep_look`), so the page goes back to Word in it:
/// the styles (with their fonts and sizes), theme and font table, the last section's page (size, margins, columns,
/// a first page of its own) and the headers and footers it points at, with their pictures.
#[derive(Debug, Clone, Default)]
pub struct WordLook {
    styles: Option<String>,
    theme: Option<Vec<u8>>,
    fonts: Option<Vec<u8>>,
    /// The section's `<w:sectPr>`, its header and footer references renamed to the parts' `rid`s.
    sect: Option<String>,
    parts: Vec<LookPart>,
    /// Pictures the headers and footers show, named `look-…` so they never meet the page's own.
    media: Vec<(String, Vec<u8>)>,
}

#[derive(Debug, Clone)]
struct LookPart {
    rid: String,
    /// `header` or `footer`.
    kind: &'static str,
    /// Its name in `word/`, such as `header1.xml`.
    name: String,
    xml: Vec<u8>,
    rels: Option<Vec<u8>>,
}

/// The most a kept look may hold, pictures included.
const MAX_LOOK: u64 = 8 * 1024 * 1024;

/// A file's relationships with their kind and whether they point outside the file: id, type, target, external.
fn read_rels_full(xml: &[u8]) -> Vec<(String, String, String, bool)> {
    let mut out = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Empty(e) | XmlEvent::Start(e) if local(e.name()) == "Relationship" => {
                if let (Some(id), Some(kind), Some(target)) = (attr(&e, "Id"), attr(&e, "Type"), attr(&e, "Target")) {
                    out.push((id, kind, target, attr(&e, "TargetMode").is_some_and(|m| m == "External")));
                }
            }
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// The body's own section, the last `<w:sectPr>` in the document (Word writes it as the body's last child).
fn last_sect(document: &str) -> Option<String> {
    let start = document.rfind("<w:sectPr")?;
    let rest = &document[start..];
    let open_end = rest.find('>')?;
    if rest[..open_end].ends_with('/') {
        return Some(rest[..=open_end].to_owned());
    }
    let end = rest.find("</w:sectPr>")?;
    Some(rest[..end + "</w:sectPr>".len()].to_owned())
}

/// `xml` without each empty element `<w:{tag} …/>` that `keep` turns down (given the element's text).
fn drop_elements(xml: &str, tag: &str, keep: &dyn Fn(&str) -> bool) -> String {
    let open = format!("<w:{tag}");
    let mut out = String::with_capacity(xml.len());
    let mut rest = xml;
    while let Some(at) = rest.find(&open) {
        out.push_str(&rest[..at]);
        let tail = &rest[at..];
        let Some(end) = tail.find("/>") else { out.push_str(tail); return out };
        let element = &tail[..end + 2];
        if keep(element) {
            out.push_str(element);
        }
        rest = &tail[end + 2..];
    }
    out.push_str(rest);
    out
}

/// The `r:id` an element points at.
fn rid_of(element: &str) -> Option<&str> {
    let at = element.find("r:id=\"")? + 6;
    element[at..].split('"').next()
}

fn media_type(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        "emf" => "image/x-emf",
        "wmf" => "image/x-wmf",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

/// A Word file's look, to keep beside the page made from it (a small zip of its own); None when it has nothing worth
/// keeping. Headers and footers that point at anything but pictures and links are left out.
pub fn keep_look(docx: &[u8]) -> Option<Vec<u8>> {
    let mut a = zip::ZipArchive::new(Cursor::new(docx)).ok()?;
    let mut budget = MAX_LOOK;
    let rels = read_rels_full(&part(&mut a, "word/_rels/document.xml.rels", &mut budget)?);
    let mut big = MAX_UNPACKED;
    let document = String::from_utf8(part(&mut a, "word/document.xml", &mut big)?).ok()?;
    let target_of = |kind: &str| rels.iter().find(|r| r.1.ends_with(&format!("/{kind}")) && !r.3).map(|r| r.2.trim_start_matches('/').trim_start_matches("word/").to_owned());
    let styles = target_of("styles").and_then(|t| part(&mut a, &format!("word/{t}"), &mut budget));
    let theme = target_of("theme").and_then(|t| part(&mut a, &format!("word/{t}"), &mut budget));
    let fonts = target_of("fontTable").and_then(|t| part(&mut a, &format!("word/{t}"), &mut budget));
    let mut parts: Vec<(String, String, String)> = Vec::new(); // (old id, kind, name)
    let mut out_parts = Vec::new();
    let mut media = Vec::new();
    // The page's own setup is the first section's: with section breaks, the body's last section may be another.
    let sect = last_sect(&document).map(|sect| match document.find("<w:sectPr").filter(|at| document[..*at].len() < document.rfind("<w:sectPr").unwrap_or(0)) {
        Some(at) => {
            let end = document[at..].find("</w:sectPr>").map_or(document.len(), |e| at + e);
            let (start, landscape, columns) = SectionBreak::from_word(&document[at..end]);
            section_as(&sect, start, Some(landscape), columns)
        }
        None => sect,
    });
    let sect = sect.map(|sect| {
        let mut renamed = HashMap::new();
        for (id, kind, target, external) in &rels {
            let kind = if kind.ends_with("/header") { "header" } else if kind.ends_with("/footer") { "footer" } else { continue };
            if *external || !sect.contains(&format!("r:id=\"{id}\"")) {
                continue;
            }
            parts.push((id.clone(), kind.to_owned(), target.trim_start_matches('/').trim_start_matches("word/").to_owned()));
        }
        for (old, kind, name) in &parts {
            if name.contains('/') || !name.ends_with(".xml") {
                continue;
            }
            let Some(xml) = part(&mut a, &format!("word/{name}"), &mut budget) else { continue };
            // Its own pictures come along under new names; anything else it points at inside the file leaves it out.
            let own = part(&mut a, &format!("word/_rels/{name}.rels"), &mut budget).map(|r| read_rels_full(&r)).unwrap_or_default();
            let mut fits = true;
            let mut kept_rels = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">");
            for (id, rkind, target, external) in &own {
                if *external {
                    kept_rels.push_str(&format!("<Relationship Id=\"{}\" Type=\"{}\" Target=\"{}\" TargetMode=\"External\"/>", esc(id), esc(rkind), esc(target)));
                    continue;
                }
                let file = target.trim_start_matches("../").trim_start_matches('/').trim_start_matches("word/");
                let leaf = file.rsplit('/').next().unwrap_or(file);
                let ext = leaf.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
                if !rkind.ends_with("/image") || media_type(&ext).is_none() {
                    fits = false;
                    break;
                }
                let Some(bytes) = part(&mut a, &format!("word/{file}"), &mut budget) else { fits = false; break };
                let new = format!("look-{}", leaf.replace(|c: char| !c.is_ascii_alphanumeric() && c != '.' && c != '-', "_"));
                if !media.iter().any(|(n, _): &(String, Vec<u8>)| *n == new) {
                    media.push((new.clone(), bytes));
                }
                kept_rels.push_str(&format!("<Relationship Id=\"{}\" Type=\"{}\" Target=\"media/{}\"/>", esc(id), esc(rkind), esc(&new)));
            }
            kept_rels.push_str("</Relationships>");
            if !fits {
                continue;
            }
            let rid = format!("rIdLook{}", out_parts.len() + 1);
            renamed.insert(old.clone(), rid.clone());
            out_parts.push(LookPart { rid, kind: if kind == "header" { "header" } else { "footer" }, name: name.clone(), xml, rels: (!own.is_empty()).then(|| kept_rels.into_bytes()) });
        }
        // References to parts not kept go, as does anything else the section points at (printer settings).
        let kept = |e: &str| rid_of(e).is_some_and(|id| renamed.contains_key(id));
        let mut sect = drop_elements(&sect, "headerReference", &kept);
        sect = drop_elements(&sect, "footerReference", &kept);
        sect = drop_elements(&sect, "printerSettings", &|_| false);
        for (old, new) in &renamed {
            sect = sect.replace(&format!("r:id=\"{old}\""), &format!("r:id=\"{new}\""));
        }
        sect
    });
    if styles.is_none() && sect.is_none() {
        return None;
    }
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut put = |name: &str, bytes: &[u8]| -> Option<()> {
        zip.start_file(name, opts).ok()?;
        zip.write_all(bytes).ok()
    };
    let manifest: String = out_parts.iter().map(|p| format!("{}\t{}\t{}\n", p.rid, p.kind, p.name)).collect();
    put("look.txt", manifest.as_bytes())?;
    if let Some(s) = &styles {
        put("styles.xml", s)?;
    }
    if let Some(t) = &theme {
        put("theme.xml", t)?;
    }
    if let Some(f) = &fonts {
        put("fontTable.xml", f)?;
    }
    if let Some(s) = &sect {
        put("sect.xml", s.as_bytes())?;
    }
    for p in &out_parts {
        put(&format!("parts/{}", p.name), &p.xml)?;
        if let Some(r) = &p.rels {
            put(&format!("parts/{}.rels", p.name), r)?;
        }
    }
    for (name, bytes) in &media {
        put(&format!("media/{name}"), bytes)?;
    }
    Some(zip.finish().ok()?.into_inner())
}

/// A look kept by `keep_look`, read back for the way out; None when it can't be read.
pub fn read_look(bytes: &[u8]) -> Option<WordLook> {
    let mut a = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let mut budget = MAX_LOOK * 2;
    let manifest = String::from_utf8(part(&mut a, "look.txt", &mut budget)?).ok()?;
    let mut look = WordLook {
        styles: part(&mut a, "styles.xml", &mut budget).and_then(|s| String::from_utf8(s).ok()),
        theme: part(&mut a, "theme.xml", &mut budget),
        fonts: part(&mut a, "fontTable.xml", &mut budget),
        sect: part(&mut a, "sect.xml", &mut budget).and_then(|s| String::from_utf8(s).ok()).filter(|s| s.starts_with("<w:sectPr")),
        ..WordLook::default()
    };
    for line in manifest.lines() {
        let mut f = line.split('\t');
        let (Some(rid), Some(kind), Some(name)) = (f.next(), f.next(), f.next()) else { continue };
        let kind = match kind { "header" => "header", "footer" => "footer", _ => continue };
        if !rid.starts_with("rIdLook") || name.contains('/') || !name.ends_with(".xml") {
            continue;
        }
        let Some(xml) = part(&mut a, &format!("parts/{name}"), &mut budget) else { continue };
        look.parts.push(LookPart { rid: rid.to_owned(), kind, name: name.to_owned(), xml, rels: part(&mut a, &format!("parts/{name}.rels"), &mut budget) });
    }
    let names: Vec<String> = a.file_names().filter(|n| n.starts_with("media/look-")).map(str::to_owned).collect();
    for n in names {
        if let Some(bytes) = part(&mut a, &n, &mut budget) {
            look.media.push((n.trim_start_matches("media/").to_owned(), bytes));
        }
    }
    // A section that points at a part not kept would make Word say the file is damaged: those references go.
    if let Some(sect) = look.sect.take() {
        let have = |e: &str| rid_of(e).is_some_and(|id| look.parts.iter().any(|p| p.rid == id));
        let sect = drop_elements(&drop_elements(&sect, "headerReference", &have), "footerReference", &have);
        look.sect = Some(sect);
    }
    Some(look)
}

/// Each style's id and name (`Heading1`, `heading 1`) in a styles part.
fn style_names(xml: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut reader = Reader::from_reader(xml.as_bytes());
    let mut buf = Vec::new();
    let mut id: Option<String> = None;
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) if local(e.name()) == "style" => id = attr(&e, "w:styleId"),
            XmlEvent::Empty(e) if local(e.name()) == "name" => {
                if let (Some(i), Some(n)) = (id.take(), attr(&e, "w:val")) {
                    out.push((i, n));
                }
            }
            XmlEvent::End(e) if local(e.name()) == "style" => id = None,
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

impl WordLook {
    /// The body with Docs' heading styles named as the file names its own (a German Word file's `berschrift1`).
    fn restyled(&self, body: &str) -> String {
        let Some(styles) = &self.styles else { return body.to_owned() };
        let names = style_names(styles);
        let mut out = body.to_owned();
        for n in 1..=6 {
            let ours = format!("Heading{n}");
            if names.iter().any(|(id, _)| *id == ours) {
                continue;
            }
            if let Some((id, _)) = names.iter().find(|(_, name)| name.eq_ignore_ascii_case(&format!("heading {n}"))) {
                out = out.replace(&format!("<w:pStyle w:val=\"{ours}\"/>"), &format!("<w:pStyle w:val=\"{}\"/>", esc(id)));
            }
        }
        out
    }
}

fn plain_missing_table_styles(body: &str, have: &[String]) -> String {
    let mut out = String::with_capacity(body.len());
    let mut rest = body;
    const OPEN: &str = "<w:tblStyle w:val=\"";
    while let Some(at) = rest.find(OPEN) {
        out.push_str(&rest[..at + OPEN.len()]);
        rest = &rest[at + OPEN.len()..];
        let end = rest.find('"').unwrap_or(rest.len());
        let id = &rest[..end];
        out.push_str(if have.iter().any(|h| h == id) { id } else { "TableGrid" });
        rest = &rest[end..];
    }
    out.push_str(rest);
    out
}

/// A file's own styles, with those Docs writes and the file lacks (code, footnotes, quotes, a plain table) added.
fn with_our_styles(theirs: &str) -> String {
    let Some(end) = theirs.rfind("</w:styles>") else { return STYLES.to_owned() };
    let have: Vec<String> = style_names(theirs).into_iter().map(|(id, _)| id).collect();
    let mut added = String::new();
    for piece in STYLES.split("<w:style ").skip(1) {
        let element = format!("<w:style {}", piece.split("</w:style>").next().unwrap_or_default());
        let id = element.split("w:styleId=\"").nth(1).and_then(|r| r.split('"').next()).unwrap_or_default();
        if !id.is_empty() && !have.iter().any(|h| h == id) {
            added.push_str(&element);
            added.push_str("</w:style>");
        }
    }
    format!("{}{added}{}", &theirs[..end], &theirs[end..])
}

// ---- Word to Markdown ----

/// A Word file read as Markdown, with the pictures it holds (each a name and its bytes, linked from the Markdown as
/// `<files>/<name>` with spaces written `%20`).
pub struct Imported {
    pub markdown: String,
    pub pictures: Vec<(String, Vec<u8>)>,
    /// The comments people left in Word, in the order their words come in the document.
    pub comments: Vec<WordComment>,
}

/// A comment from a Word file: the words it is about, what was said, who said it and when (0 when Word did not say).
#[derive(Debug, Clone, PartialEq)]
pub struct WordComment {
    pub quote: String,
    pub text: String,
    pub by: String,
    pub when_ms: u64,
    /// For a reply: the place in the same list of the comment that started its thread.
    pub reply_to: Option<usize>,
    /// Whether its thread is marked as done.
    pub resolved: bool,
}

/// The id Word knows a comment's last paragraph by (`w14:paraId`), which is how replies and "done" point at it.
fn para_id(comment: usize) -> String {
    format!("{:08X}", 0x0C00_0000 + comment)
}

/// `2026-12-01T10:00:00Z` in milliseconds since 1970 (the time zone, if any, is left as written).
fn iso_ms(text: &str) -> Option<u64> {
    let num = |from: usize, to: usize| text.get(from..to)?.parse::<i64>().ok();
    let (y, m, d) = (num(0, 4)?, num(5, 7)?, num(8, 10)?);
    let (h, min, sec) = (num(11, 13).unwrap_or(0), num(14, 16).unwrap_or(0), num(17, 19).unwrap_or(0));
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    // Days from the civil date (Howard Hinnant's algorithm).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468;
    u64::try_from(((days * 24 + h) * 60 + min) * 60 + sec).ok().map(|s| s * 1000)
}

/// Comments' words by id (`word/comments.xml`): who, when, and what was said, its paragraphs on lines of their own.
fn read_comments(xml: &[u8]) -> HashMap<String, (String, u64, String, String)> {
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut now: Option<(String, String, u64, String)> = None;
    let mut in_text = false;
    // The id of the comment's last paragraph, which Word's thread part points at.
    let mut para = String::new();
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) | XmlEvent::Empty(e) if local(e.name()) == "p" => {
                if let Some(id) = attr(&e, "w14:paraId") {
                    para = id.to_uppercase();
                }
            }
            XmlEvent::Start(e) if local(e.name()) == "comment" => {
                para.clear();
                now = attr(&e, "w:id").map(|id| (id, attr(&e, "w:author").unwrap_or_default(), attr(&e, "w:date").and_then(|d| iso_ms(&d)).unwrap_or(0), String::new()));
            }
            XmlEvent::Start(e) if local(e.name()) == "t" => in_text = true,
            XmlEvent::End(e) if local(e.name()) == "t" => in_text = false,
            XmlEvent::End(e) if local(e.name()) == "p" => {
                if let Some(c) = now.as_mut() {
                    c.3.push('\n');
                }
            }
            XmlEvent::Text(t) if in_text => {
                if let Some(c) = now.as_mut() {
                    c.3.push_str(&t.decode().map(|c| c.into_owned()).unwrap_or_default());
                }
            }
            XmlEvent::GeneralRef(r) if in_text => {
                if let Some(c) = now.as_mut() {
                    let named = r.decode().map(|n| n.into_owned()).unwrap_or_default();
                    c.3.push_str(match named.as_str() { "amp" => "&", "lt" => "<", "gt" => ">", "quot" => "\"", "apos" => "'", _ => "" });
                }
            }
            XmlEvent::End(e) if local(e.name()) == "comment" => {
                if let Some((id, by, when, text)) = now.take() {
                    out.insert(id, (by, when, text.trim().to_owned(), std::mem::take(&mut para)));
                }
            }
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// Word's thread part (`word/commentsExtended.xml`): by a comment's paragraph id, the one it answers and whether it is done.
fn read_threads(xml: &[u8]) -> HashMap<String, (Option<String>, bool)> {
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Empty(e) | XmlEvent::Start(e) if local(e.name()) == "commentEx" => {
                if let Some(id) = attr(&e, "w15:paraId") {
                    let done = attr(&e, "w15:done").is_some_and(|d| d == "1" || d == "true");
                    out.insert(id.to_uppercase(), (attr(&e, "w15:paraIdParent").map(|p| p.to_uppercase()), done));
                }
            }
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

pub(crate) fn part(archive: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str, budget: &mut u64) -> Option<Vec<u8>> {
    let file = archive.by_name(name).ok()?;
    let size = file.size();
    if size > *budget {
        return None;
    }
    *budget -= size;
    let mut out = Vec::with_capacity(size as usize);
    file.take(size).read_to_end(&mut out).ok()?;
    Some(out)
}

pub(crate) fn local(name: QName<'_>) -> String {
    String::from_utf8_lossy(name.local_name().as_ref()).into_owned()
}

pub(crate) fn attr(e: &quick_xml::events::BytesStart<'_>, wanted: &str) -> Option<String> {
    // The prefix as written first (`w:val`), else the same local name under any prefix.
    let short = wanted.rsplit(':').next().unwrap_or(wanted).as_bytes();
    let all: Vec<_> = e.attributes().filter_map(Result::ok).collect();
    let found = all.iter().find(|a| a.key.as_ref() == wanted.as_bytes()).or_else(|| all.iter().find(|a| a.key.local_name().as_ref() == short))?;
    found.unescape_value().ok().map(|v| v.into_owned())
}

/// Relationship ids to their targets (a picture's place in the file, a link's address).
fn read_rels(xml: &[u8]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Empty(e) | XmlEvent::Start(e) if local(e.name()) == "Relationship" => {
                if let (Some(id), Some(target)) = (attr(&e, "Id"), attr(&e, "Target")) {
                    out.insert(id, target);
                }
            }
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// Footnotes' words by id: each one's text, its paragraphs run together (Word's separators left out).
fn read_footnotes(xml: &[u8]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut now: Option<(String, String)> = None;
    let mut in_text = false;
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) if local(e.name()) == "footnote" => {
                let real = attr(&e, "w:type").is_none_or(|t| t == "normal");
                now = attr(&e, "w:id").filter(|_| real).map(|id| (id, String::new()));
            }
            XmlEvent::Start(e) if local(e.name()) == "t" => in_text = true,
            XmlEvent::End(e) if local(e.name()) == "t" => in_text = false,
            XmlEvent::End(e) if local(e.name()) == "p" => {
                if let Some((_, text)) = now.as_mut().filter(|(_, t)| !t.ends_with(' ')) {
                    text.push(' ');
                }
            }
            XmlEvent::Text(t) if in_text => {
                if let Some((_, text)) = now.as_mut() {
                    text.push_str(&t.decode().map(|c| c.into_owned()).unwrap_or_default());
                }
            }
            XmlEvent::GeneralRef(r) if in_text => {
                if let Some((_, text)) = now.as_mut() {
                    let named = r.decode().map(|n| n.into_owned()).unwrap_or_default();
                    text.push_str(match named.as_str() { "amp" => "&", "lt" => "<", "gt" => ">", "quot" => "\"", "apos" => "'", _ => "" });
                }
            }
            XmlEvent::End(e) if local(e.name()) == "footnote" => {
                if let Some((id, text)) = now.take() {
                    out.insert(id, text.split_whitespace().collect::<Vec<_>>().join(" "));
                }
            }
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// Style ids to the heading level they stand for (Title as 1), from their names (`heading 2`), which every language
/// of Word keeps in English.
fn read_heading_styles(xml: &[u8]) -> HashMap<String, usize> {
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut id: Option<String> = None;
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) if local(e.name()) == "style" => id = attr(&e, "w:styleId"),
            XmlEvent::Empty(e) if local(e.name()) == "name" => {
                if let (Some(i), Some(name)) = (id.as_ref(), attr(&e, "w:val")) {
                    let name = name.to_lowercase();
                    let level = if name == "title" { Some(1) } else { name.strip_prefix("heading ").and_then(|n| n.trim().parse::<usize>().ok()).filter(|n| (1..=6).contains(n)) };
                    if let Some(level) = level {
                        out.insert(i.clone(), level);
                    }
                }
            }
            XmlEvent::End(e) if local(e.name()) == "style" => id = None,
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// The look every run has unless it says otherwise: the document defaults, then the Normal style over them.
#[derive(Default)]
struct Defaults {
    font: Option<String>,
    colour: Option<[u8; 3]>,
    size: Option<u16>,
}

fn read_defaults(xml: &[u8]) -> Defaults {
    let mut out = Defaults::default();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    // Inside the document defaults, or the Normal paragraph style.
    let (mut in_defaults, mut in_normal) = (false, false);
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) | XmlEvent::Empty(e) => match local(e.name()).as_str() {
                "rPrDefault" => in_defaults = true,
                "style" => in_normal = attr(&e, "w:default").is_some_and(|v| v == "1" || v == "true") && attr(&e, "w:type").as_deref() == Some("paragraph"),
                "rFonts" if in_defaults || in_normal => {
                    if let Some(f) = attr(&e, "w:ascii") {
                        out.font = Some(f);
                    }
                }
                "color" if in_defaults || in_normal => {
                    if let Some(c) = attr(&e, "w:val").and_then(|v| hex_rgb(&v)) {
                        out.colour = Some(c);
                    }
                }
                "sz" if in_defaults || in_normal => {
                    if let Some(h) = attr(&e, "w:val").and_then(|v| v.parse().ok()) {
                        out.size = Some(h);
                    }
                }
                _ => {}
            },
            XmlEvent::End(e) => match local(e.name()).as_str() {
                "rPrDefault" => in_defaults = false,
                "style" => in_normal = false,
                _ => {}
            },
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// One level of a Word list: its label (None for bullets) and the number it starts at.
#[derive(Clone)]
struct LevelIn {
    label: Option<ListLabel>,
    start: u32,
}

/// Numbering ids to their levels, with each id's own start numbers (`w:startOverride`) applied.
fn read_numbering(xml: &[u8]) -> HashMap<String, Vec<LevelIn>> {
    let plain = || vec![LevelIn { label: None, start: 1 }; 9];
    let mut abstracts: HashMap<String, Vec<LevelIn>> = HashMap::new();
    // Numbering id to its abstract numbering and the starts it overrides.
    let mut nums: HashMap<String, (String, Vec<(usize, u32)>)> = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let (mut abs, mut num, mut level): (Option<String>, Option<String>, usize) = (None, None, 0);
    // The level being read: its format and text, set when the level ends.
    let (mut fmt, mut text) = (String::new(), String::new());
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) => match local(e.name()).as_str() {
                "abstractNum" => abs = attr(&e, "w:abstractNumId"),
                "num" => num = attr(&e, "w:numId"),
                "lvl" => {
                    level = attr(&e, "w:ilvl").and_then(|l| l.parse().ok()).unwrap_or(0).min(8);
                    (fmt, text) = (String::new(), String::new());
                }
                "lvlOverride" => level = attr(&e, "w:ilvl").and_then(|l| l.parse().ok()).unwrap_or(0).min(8),
                _ => {}
            },
            XmlEvent::Empty(e) => match local(e.name()).as_str() {
                "numFmt" if abs.is_some() => fmt = attr(&e, "w:val").unwrap_or_default(),
                "lvlText" if abs.is_some() => text = attr(&e, "w:val").unwrap_or_default(),
                "start" => {
                    if let Some(a) = abs.as_ref() {
                        let n = attr(&e, "w:val").and_then(|v| v.parse::<u32>().ok()).unwrap_or(1);
                        abstracts.entry(a.clone()).or_insert_with(plain)[level].start = n;
                    }
                }
                "abstractNumId" => {
                    if let (Some(n), Some(a)) = (num.as_ref(), attr(&e, "w:val")) {
                        nums.entry(n.clone()).or_default().0 = a;
                    }
                }
                "startOverride" => {
                    if let (Some(n), Some(v)) = (num.as_ref(), attr(&e, "w:val").and_then(|v| v.parse::<u32>().ok())) {
                        nums.entry(n.clone()).or_default().1.push((level, v));
                    }
                }
                _ => {}
            },
            XmlEvent::End(e) => match local(e.name()).as_str() {
                "lvl" => {
                    if let Some(a) = abs.as_ref() {
                        abstracts.entry(a.clone()).or_insert_with(plain)[level].label = ListLabel::from_word(&fmt, &text, level);
                    }
                }
                "abstractNum" => abs = None,
                "num" => num = None,
                _ => {}
            },
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    nums.into_iter()
        .filter_map(|(n, (a, starts))| {
            let mut levels = abstracts.get(&a)?.clone();
            for (level, start) in starts {
                levels[level].start = start;
            }
            Some((n, levels))
        })
        .collect()
}

/// Paragraph styles that number their paragraphs (Word's List Number, List Bullet): style id to numbering id and level.
fn read_style_numbering(xml: &[u8]) -> HashMap<String, (String, usize)> {
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut id: Option<String> = None;
    let (mut num, mut level): (Option<String>, usize) = (None, 0);
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) if local(e.name()) == "style" => (id, num, level) = (attr(&e, "w:styleId"), None, 0),
            XmlEvent::Empty(e) if id.is_some() => match local(e.name()).as_str() {
                "ilvl" => level = attr(&e, "w:val").and_then(|v| v.parse().ok()).unwrap_or(0usize).min(8),
                "numId" => num = attr(&e, "w:val").filter(|v| v != "0"),
                _ => {}
            },
            XmlEvent::End(e) if local(e.name()) == "style" => {
                if let (Some(i), Some(n)) = (id.take(), num.take()) {
                    out.insert(i, (n, level));
                }
            }
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// Counting a document's lists as they are read: each numbering id's count at each level, and how wide each level's
/// last marker was (a list inside sits under its words).
#[derive(Default)]
struct ListCount {
    counts: HashMap<String, [u32; 9]>,
    widths: [usize; 9],
}

/// Markdown's own characters written so they read as text.
fn md_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if matches!(c, '\\' | '*' | '_' | '`' | '[' | ']' | '<' | '>' | '|' | '~' | '^') {
            out.push('\\');
        }
        out.push(c);
    }
    // Two in a row would read as Docs' highlight or underline.
    out.replace("==", "=\\=").replace("++", "+\\+")
}

#[derive(Default, Clone, PartialEq)]
struct RunLook {
    bold: bool,
    italic: bool,
    strike: bool,
    code: bool,
    underline: bool,
    highlight: bool,
    /// Raised (1) or lowered (-1).
    shift: i8,
    /// A tracked change: added (1) or removed (-1) words, kept as a suggestion (`{++ ++}`, `{-- --}`).
    change: i8,
    /// Its own colour, font and size, where they differ from the document's.
    look: Look,
}

#[derive(Default)]
struct ParaIn {
    heading: Option<usize>,
    quote: bool,
    code: bool,
    list: Option<(String, usize)>,
    /// Centred, right or justified in Word (`w:jc`), as Docs' word for it.
    align: Option<&'static str>,
    /// Pieces as (look, link, text-or-markdown, is-markdown already).
    pieces: Vec<(RunLook, Option<String>, String, bool)>,
    /// In Word's Caption style.
    caption: bool,
    /// In a table's cell, which is one line in the page.
    in_cell: bool,
    /// Its pictures, each a piece of its own (its number between two `PICTURE`s): how it is linked and shown.
    pictures: Vec<(String, PictureLook)>,
}

/// Stands for a picture among a paragraph's pieces, with its number, then this again. (A control character, which no Word
/// file's words hold.)
const PICTURE: char = '\u{5}';

/// The number of the picture a piece stands for.
fn picture_at(piece: &str) -> Option<usize> {
    piece.strip_prefix(PICTURE)?.strip_suffix(PICTURE)?.parse().ok()
}

impl ParaIn {
    /// Takes off the pictures before the paragraph's first words, and those after its last: they stand on lines of their
    /// own in the page. One in the middle of a line stays there.
    fn stand_alone(&mut self) -> (Vec<String>, Vec<String>) {
        let align = match self.align {
            Some("center") => Some(Place::Center),
            Some("right") => Some(Place::Right),
            _ => None,
        };
        let block = |text: &str, pictures: &[(String, PictureLook)]| -> Option<String> {
            let (link, look) = pictures.get(picture_at(text)?)?;
            let look = PictureLook { place: look.place.or(align), ..look.clone() };
            Some(look.line().map_or_else(|| link.clone(), |line| format!("{line}\n{link}")))
        };
        let blank = |text: &str| text.trim().is_empty() || text == "\\\n";
        let (mut before, mut after) = (Vec::new(), Vec::new());
        // A picture placed on the page goes above the words it is beside, wherever its anchor is among them.
        let pictures = std::mem::take(&mut self.pictures);
        self.pieces.retain(|p| {
            let placed = picture_at(&p.2).and_then(|n| pictures.get(n)).is_some_and(|(_, l)| l.beside().is_some());
            if placed {
                before.extend(block(&p.2, &pictures));
            }
            !placed
        });
        while let Some(at) = self.pieces.iter().position(|p| !blank(&p.2)).filter(|at| self.pieces[*at].2.starts_with(PICTURE)) {
            before.extend(block(&self.pieces[at].2, &pictures));
            self.pieces.drain(..=at);
        }
        while let Some(at) = self.pieces.iter().rposition(|p| !blank(&p.2)).filter(|at| self.pieces[*at].2.starts_with(PICTURE)) {
            after.insert(0, block(&self.pieces[at].2, &pictures).unwrap_or_default());
            self.pieces.truncate(at);
        }
        // The line breaks that parted them from the words go too.
        if !before.is_empty() || !after.is_empty() {
            let words = self.pieces.iter().position(|p| !blank(&p.2)).unwrap_or(self.pieces.len());
            self.pieces.drain(..words);
            while self.pieces.last().is_some_and(|p| blank(&p.2)) {
                self.pieces.pop();
            }
        }
        self.pictures = pictures;
        (before, after)
    }

    fn text(&self) -> String {
        let text = self.words();
        if self.pictures.is_empty() {
            return text;
        }
        // Every other part, from the second, is a picture's number.
        let mut out = String::with_capacity(text.len());
        for (i, part) in text.split(PICTURE).enumerate() {
            let Some((link, look)) = (i % 2 == 1).then(|| part.parse::<usize>().ok()).flatten().and_then(|n| self.pictures.get(n)) else {
                out.push_str(part);
                continue;
            };
            // A comment at the start of a line would take the whole line for itself in Markdown.
            let inside = !out.trim_end_matches([' ', '\t']).is_empty() && !out.ends_with('\n');
            if let Some(line) = look.line().filter(|_| inside || self.in_cell) {
                out.push_str(&line);
            }
            out.push_str(link);
        }
        out
    }

    fn words(&self) -> String {
        let mut out = String::new();
        let mut i = 0;
        while i < self.pieces.len() {
            let (look, link) = (self.pieces[i].0.clone(), self.pieces[i].1.clone());
            let mut joined = String::new();
            while i < self.pieces.len() && self.pieces[i].0 == look && self.pieces[i].1 == link {
                let (_, _, t, ready) = &self.pieces[i];
                // A code block holds no marks, so words removed from one are simply gone.
                if self.code && look.change < 0 {
                    i += 1;
                    continue;
                }
                joined.push_str(&if *ready || look.code || self.code { t.clone() } else { md_escape(t) });
                i += 1;
            }
            let piece = wrap(&joined, &look, self.code);
            match link {
                Some(url) => out.push_str(&format!("[{piece}]({})", url.replace(' ', "%20").replace(')', "%29"))),
                None => out.push_str(&piece),
            }
        }
        out
    }
}

fn wrap(text: &str, look: &RunLook, in_code: bool) -> String {
    if in_code || text.trim().is_empty() {
        return text.to_owned();
    }
    if look.change != 0 {
        // The suggestion's marks go outside every other mark, as the editor writes them.
        let inner = wrap(text, &RunLook { change: 0, ..look.clone() }, in_code);
        let lead = &inner[..inner.len() - inner.trim_start().len()];
        let trail = &inner[inner.trim_end().len()..];
        let (open, close) = if look.change > 0 { ("{++", "++}") } else { ("{--", "--}") };
        return format!("{lead}{open}{}{close}{trail}", inner.trim());
    }
    // Marks go inside the spaces around words, as Markdown needs.
    let lead = &text[..text.len() - text.trim_start().len()];
    let trail = &text[text.trim_end().len()..];
    let mut core = text.trim().to_owned();
    if look.code {
        let ticks = if core.contains('`') { "``" } else { "`" };
        return format!("{lead}{ticks}{core}{ticks}{trail}");
    }
    if look.shift != 0 && !core.contains(char::is_whitespace) {
        core = if look.shift > 0 { format!("^{core}^") } else { format!("~{core}~") };
    }
    if look.strike {
        core = format!("~~{core}~~");
    }
    if look.underline {
        core = format!("++{core}++");
    }
    if look.highlight {
        core = format!("=={core}==");
    }
    if look.italic {
        core = format!("*{core}*");
    }
    if look.bold {
        core = format!("**{core}**");
    }
    if let Some(open) = look.look.span() {
        core = format!("{open}{core}</span>");
    }
    format!("{lead}{core}{trail}")
}

/// Where in a picture's place on the page the reader is (`wp:positionH`, and the words in it).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Placing {
    None,
    Across,
    Align,
    Offset,
}

/// A picture's description as it can stand in a link, without what Word adds to those it wrote itself.
fn alt_text(said: &str) -> String {
    let mut words = said.split_whitespace().collect::<Vec<_>>().join(" ").replace(['[', ']', '|', '`', '\\'], "");
    for added in ["Description automatically generated with medium confidence", "Description automatically generated with low confidence", "Description automatically generated", "AI-generated content may be incorrect."] {
        words = words.replace(added, "");
    }
    words.trim().chars().take(300).collect()
}

/// A Word file as Markdown. Pictures in it are named `<stem>-<n>.<ext>` and linked under `files` (the page's files
/// folder name, as it appears in a link).
pub fn docx_to_markdown(bytes: &[u8], files: &str) -> Result<Imported, String> {
    if bytes.len() > MAX_DOCX {
        return Err("that Word file is too big (50 MB at most)".into());
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "that is not a Word file (.docx)".to_owned())?;
    let mut budget = MAX_UNPACKED;
    let document = part(&mut archive, "word/document.xml", &mut budget).ok_or("that is not a Word file (.docx)")?;
    let rels = part(&mut archive, "word/_rels/document.xml.rels", &mut budget).map(|x| read_rels(&x)).unwrap_or_default();
    let styles_xml = part(&mut archive, "word/styles.xml", &mut budget);
    let headings = styles_xml.as_deref().map(read_heading_styles).unwrap_or_default();
    // The document's own font, colour and size: runs that only repeat them come in plain.
    let defaults = styles_xml.as_deref().map(read_defaults).unwrap_or_default();
    let numbering = part(&mut archive, "word/numbering.xml", &mut budget).map(|x| read_numbering(&x)).unwrap_or_default();
    let style_lists = styles_xml.as_deref().map(read_style_numbering).unwrap_or_default();
    let mut counting = ListCount::default();
    let footnotes = part(&mut archive, "word/footnotes.xml", &mut budget).map(|x| read_footnotes(&x)).unwrap_or_default();
    let said = part(&mut archive, "word/comments.xml", &mut budget).map(|x| read_comments(&x)).unwrap_or_default();
    let headers: Vec<String> = archive.file_names().filter(|n| n.starts_with("word/header") && n.ends_with(".xml")).map(str::to_owned).collect();
    let watermark = headers.iter().find_map(|n| part(&mut archive, n, &mut budget).and_then(|x| read_watermark(&x)));
    // Comments whose words are being read (by Word's id), and those read, in the document's order.
    let mut quoting: Vec<(String, String)> = Vec::new();
    let threads = part(&mut archive, "word/commentsExtended.xml", &mut budget).map(|x| read_threads(&x)).unwrap_or_default();
    let mut ranged: Vec<String> = Vec::new();
    let mut comments: Vec<WordComment> = Vec::new();
    // Word's id of each comment read, beside `comments`.
    let mut met: Vec<String> = Vec::new();
    // Footnotes as they are met: Word's id, numbered from 1 here.
    let mut notes_met: Vec<String> = Vec::new();

    // Each section's properties, in order: the breaks inside the body end one section, the body's own is the last.
    let sections: Vec<(SectionStart, bool, u8)> = {
        let text = String::from_utf8_lossy(&document);
        let mut found = Vec::new();
        let mut from = 0;
        while let Some(at) = text[from..].find("<w:sectPr").map(|a| from + a) {
            let open = text[at..].find('>').map_or(text.len(), |e| at + e);
            let end = if text[..open].ends_with('/') { open } else { text[at..].find("</w:sectPr>").map_or(text.len(), |e| at + e) };
            found.push(SectionBreak::from_word(&text[at..end]));
            from = end.max(at + 1);
        }
        found
    };
    let mut section_at = 0usize;
    let mut ends_section = false;
    let mut out: Vec<String> = Vec::new();
    let mut pictures: Vec<(String, Vec<u8>)> = Vec::new();
    let mut taken: HashMap<String, (String, Option<(u32, u32)>)> = HashMap::new();
    let mut reader = Reader::from_reader(document.as_slice());
    let mut buf = Vec::new();
    let mut para: Option<ParaIn> = None;
    let mut look = RunLook::default();
    let mut in_run_props = false;
    let mut in_text = false;
    // An equation (`m:oMath`) being read, as LaTeX, and whether it stands on its own line (`m:oMathPara`).
    let mut math = crate::docx_math::MathReader::default();
    let mut math_para = false;
    // Inside a tracked change: words someone added (1) or removed (-1), not yet accepted.
    let mut tracked = 0i8;
    let mut link: Option<String> = None;
    // Tables: rows of cells, each cell its paragraphs' text.
    let mut tables: Vec<Vec<Vec<String>>> = Vec::new();
    // Each open table's grid (column widths in twips) and table style, for its look (`TableLook`).
    let mut table_looks: Vec<(Vec<u32>, Option<String>)> = Vec::new();
    // Beside it: each row's cells' fills, and the table's own lines (top, left, bottom, right, insideH, insideV).
    let mut table_shades: Vec<Vec<Vec<Option<[u8; 3]>>>> = Vec::new();
    let mut table_lines: Vec<[Option<bool>; 6]> = Vec::new();
    let mut cell_fill: Option<[u8; 3]> = None;
    let (mut in_cell_props, mut in_table_lines) = (false, false);
    let mut cell: Option<Vec<String>> = None;
    // Paragraphs a text box is placed in, while its own are read; and the picture being read.
    let mut outer: Vec<ParaIn> = Vec::new();
    let mut drawing: Option<DrawingIn> = None;
    let mut placing = Placing::None;
    let (room, tall, margin) = {
        let text = String::from_utf8_lossy(&document);
        text.find("<w:sectPr").map_or_else(|| text_box(""), |at| text_box(text[at..].split("</w:sectPr>").next().unwrap_or_default()))
    };
    let mut depth_skip = 0usize;
    let mut last_list: Option<String> = None;

    let finish_words = |p: ParaIn, out: &mut Vec<String>, tables: &mut [Vec<Vec<String>>], cell: &mut Option<Vec<String>>, last_list: &mut Option<String>, counting: &mut ListCount| {
        let text = p.text();
        if let Some(c) = cell.as_mut().filter(|_| !tables.is_empty()) {
            if !text.trim().is_empty() {
                c.push(text.trim().replace('\n', " "));
            }
            return;
        }
        let line = if let Some(level) = p.heading {
            if text.trim().is_empty() {
                return;
            }
            match p.align {
                Some(align) => format!("<!-- align: {align} -->\n{} {}", "#".repeat(level), text.trim()),
                None => format!("{} {}", "#".repeat(level), text.trim()),
            }
        } else if let Some((num, level)) = &p.list {
            let levels = numbering.get(num);
            let here = levels.and_then(|l| l.get(*level));
            let count = counting.counts.entry(num.clone()).or_insert([0; 9]);
            count[*level] += 1;
            count[*level + 1..].iter_mut().for_each(|c| *c = 0);
            // Numbered items carry their real number, so a list that goes on after a paragraph goes on counting.
            let marker = match here.filter(|l| l.label.is_some()) {
                Some(l) => format!("{}.", (l.start.max(1) + count[*level] - 1).min(999_999_999)),
                None => "-".to_owned(),
            };
            let indent: usize = counting.widths[..*level].iter().sum();
            counting.widths[*level] = (marker.len() + 1).max(3);
            let item = format!("{}{marker} {}", " ".repeat(indent), text.trim());
            // A numbered list that starts here keeps its labels on a line above it, when they are not Docs' own.
            let starts = *level == 0 && last_list.as_ref() != Some(num);
            let labels: Vec<ListLabel> = levels.map(|l| l.iter().take(3).map(|l| l.label.clone().unwrap_or_else(ListLabel::plain)).collect()).unwrap_or_default();
            match ListLabel::line(&labels).filter(|_| starts && here.is_some_and(|l| l.label.is_some())) {
                Some(head) => format!("{head}\n{item}"),
                None => item,
            }
        } else if p.code {
            format!("```\n{text}\n```")
        } else if p.quote {
            if text.trim().is_empty() {
                return;
            }
            format!("> {}", text.trim())
        } else {
            if text.trim().is_empty() {
                *last_list = None;
                return;
            }
            match p.align {
                // A caption keeps its number in the words, as Word shows it; Docs numbers them again as they move.
                _ if p.caption && cell.is_none() && caption_head(text.trim()).is_some() => format!("{CAPTION_MARK}\n{}", text.trim()),
                Some(align) => format!("<!-- align: {align} -->\n{}", text.trim()),
                None => text.trim().to_owned(),
            }
        };
        // List items sit together, unless a new list starts (another numbering at the outer level); everything else is
        // its own block.
        let together = match (&p.list, last_list.as_ref()) {
            (Some((num, level)), Some(root)) => *level > 0 || num == root,
            _ => false,
        };
        if !together && !out.is_empty() {
            out.push(String::new());
        }
        match &p.list {
            Some((num, 0)) => *last_list = Some(num.clone()),
            Some(_) => {}
            None => *last_list = None,
        }
        out.push(line);
    };
    let finish_para = |mut p: ParaIn, out: &mut Vec<String>, tables: &mut [Vec<Vec<String>>], cell: &mut Option<Vec<String>>, last_list: &mut Option<String>, counting: &mut ListCount| {
        // Pictures round the words stand on lines of their own, but in a table or a list they stay with their item.
        let apart = !p.pictures.is_empty() && !p.code && p.list.is_none() && (cell.is_none() || tables.is_empty());
        let (before, after) = if apart { p.stand_alone() } else { Default::default() };
        let alone = |lines: Vec<String>, out: &mut Vec<String>, last_list: &mut Option<String>| {
            for line in lines {
                if !out.is_empty() {
                    out.push(String::new());
                }
                out.push(line);
                *last_list = None;
            }
        };
        alone(before, out, last_list);
        finish_words(p, out, tables, cell, last_list, counting);
        alone(after, out, last_list);
    };

    loop {
        let event = reader.read_event_into(&mut buf).map_err(|_| "that Word file could not be read".to_owned())?;
        if depth_skip > 0 {
            match &event {
                XmlEvent::Start(_) => depth_skip += 1,
                XmlEvent::End(_) => depth_skip -= 1,
                XmlEvent::Eof => break,
                _ => {}
            }
            buf.clear();
            continue;
        }
        if math.reading() || matches!(&event, XmlEvent::Start(e) if local(e.name()) == "oMath") {
            let done = match &event {
                XmlEvent::Start(e) => {
                    math.start(&local(e.name()), attr(e, "m:val"), false);
                    None
                }
                XmlEvent::Empty(e) => {
                    math.start(&local(e.name()), attr(e, "m:val"), true);
                    None
                }
                XmlEvent::Text(t) => {
                    math.text(&t.decode().map(|c| c.into_owned()).unwrap_or_default());
                    None
                }
                XmlEvent::GeneralRef(r) => {
                    let named = r.decode().map(|n| n.into_owned()).unwrap_or_default();
                    let text = match r.resolve_char_ref() {
                        Ok(Some(c)) => c.to_string(),
                        _ => match named.as_str() {
                            "amp" => "&".into(),
                            "lt" => "<".into(),
                            "gt" => ">".into(),
                            "quot" => "\"".into(),
                            "apos" => "'".into(),
                            _ => String::new(),
                        },
                    };
                    math.text(&text);
                    None
                }
                XmlEvent::End(_) => math.end(),
                XmlEvent::Eof => break,
                _ => None,
            };
            // Docs keeps an equation as LaTeX; one Word built up comes back as the LaTeX for it.
            if let Some(tex) = done.map(|t| t.replace('$', "\\$")).filter(|t| !t.trim().is_empty()) {
                if let Some(p) = para.as_mut() {
                    let piece = if math_para { format!("$$\n{}\n$$", tex.trim()) } else { format!("${}$", tex.trim()) };
                    p.pieces.push((RunLook::default(), None, piece, true));
                }
            }
            buf.clear();
            continue;
        }
        // Pictures. Word writes most of these with something inside them (`<a:blip …><a:extLst>`), so an element counts the
        // same whether it is empty or not.
        match &event {
            XmlEvent::Start(e) | XmlEvent::Empty(e) => match local(e.name()).as_str() {
                name @ ("inline" | "anchor") if drawing.is_none() => drawing = Some(DrawingIn { anchored: name == "anchor", ..DrawingIn::default() }),
                "pict" | "object" if drawing.is_none() => drawing = Some(DrawingIn::default()),
                name @ ("extent" | "docPr" | "positionH" | "wrapSquare" | "wrapTight" | "wrapThrough" | "srcRect" | "shape" | "imagedata" | "blip" | "align" | "posOffset") => {
                    if let Some(d) = drawing.as_mut() {
                        match name {
                            "extent" => d.cx = attr(e, "cx").and_then(|v| v.parse().ok()).unwrap_or(0),
                            "docPr" => d.alt = attr(e, "descr").unwrap_or_default(),
                            "positionH" => {
                                d.from = attr(e, "relativeFrom").unwrap_or_default();
                                placing = Placing::Across;
                            }
                            "align" if placing == Placing::Across => placing = Placing::Align,
                            "posOffset" if placing == Placing::Across => placing = Placing::Offset,
                            "srcRect" => d.crop = crop_of(["l", "t", "r", "b"].map(|side| attr(e, side))),
                            "wrapSquare" | "wrapTight" | "wrapThrough" => d.wrapped = true,
                            "shape" => {
                                d.cx = attr(e, "style").and_then(|s| style_width(&s)).unwrap_or(0);
                                d.alt = attr(e, "alt").unwrap_or_default();
                            }
                            "blip" | "imagedata" => {
                                let target = attr(e, if name == "blip" { "r:embed" } else { "r:id" }).and_then(|id| rels.get(&id).cloned());
                                if let Some(target) = target {
                                    let inside = target.trim_start_matches('/');
                                    let inside = if inside.starts_with("word/") { inside.to_owned() } else { format!("word/{inside}") };
                                    let got = match taken.get(&inside) {
                                        Some(n) => Some(n.clone()),
                                        None => part(&mut archive, &inside, &mut budget).and_then(|b| {
                                            let ext = picture_ext(&b)?;
                                            let got = (format!("picture-{}.{}", pictures.len() + 1, if ext == "jpeg" { "jpg" } else { ext }), picture_size(&b));
                                            pictures.push((got.0.clone(), b));
                                            taken.insert(inside.clone(), got.clone());
                                            Some(got)
                                        }),
                                    };
                                    d.pictures.extend(got);
                                }
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            },
            XmlEvent::Text(t) if matches!(placing, Placing::Align | Placing::Offset) => {
                if let Some(d) = drawing.as_mut() {
                    let said = t.decode().map(|c| c.trim().to_owned()).unwrap_or_default();
                    if placing == Placing::Align {
                        d.align = Some(said);
                    } else {
                        d.offset = said.parse().ok();
                    }
                }
            }
            XmlEvent::End(e) => match local(e.name()).as_str() {
                "positionH" => placing = Placing::None,
                "inline" | "anchor" | "pict" | "object" => {
                    if let (Some(d), Some(p)) = (drawing.take(), para.as_mut()) {
                        // Its share of the text, or of its cell in a table (whose columns are given in the table's grid).
                        let room = match table_looks.last().filter(|_| p.in_cell) {
                            Some((grid, _)) => {
                                let col = tables.last().and_then(|t| t.last()).map_or(0, Vec::len);
                                let all: u64 = grid.iter().map(|w| u64::from(*w)).sum();
                                let share = grid.get(col).filter(|_| all > 0).map_or((1, grid.len().max(1) as u64), |w| (u64::from(*w), all));
                                cell_room(room, share)
                            }
                            None => room,
                        };
                        let alt = alt_text(&d.alt);
                        for (name, size) in &d.pictures {
                            // Pictures grouped into one have a size only together.
                            let look = if d.pictures.len() == 1 { d.look(*size, room, tall, margin) } else { PictureLook::default() };
                            let look = if p.in_cell { PictureLook { place: None, ..look } } else { look };
                            p.pieces.push((RunLook::default(), None, format!("{PICTURE}{}{PICTURE}", p.pictures.len()), true));
                            p.pictures.push((format!("![{alt}]({}/{name})", files.replace(' ', "%20")), look));
                        }
                    }
                }
                _ => {}
            },
            _ => {}
        }
        match event {
            XmlEvent::Start(e) => match local(e.name()).as_str() {
                // Field codes and text boxes' fallbacks are not the document's words.
                "instrText" | "Fallback" => depth_skip = 1,
                // Tracked changes stay suggestions: added words, and removed ones (moved words count as both).
                "ins" | "moveTo" => tracked = 1,
                "del" | "moveFrom" => tracked = -1,
                "p" => {
                    // A text box's paragraphs come inside the one it is placed in, which goes on after them.
                    outer.extend(para.take());
                    para = Some(ParaIn { in_cell: cell.is_some(), ..ParaIn::default() });
                }
                // A section ends with this paragraph; what is in its properties was read above.
                "sectPr" if para.is_some() && cell.is_none() => {
                    ends_section = true;
                    depth_skip = 1;
                }
                "rPr" => in_run_props = true,
                "r" => look = RunLook { change: tracked, ..RunLook::default() },
                "t" | "delText" => in_text = true,
                "oMathPara" => math_para = true,
                "hyperlink" => {
                    link = attr(&e, "r:id").and_then(|id| rels.get(&id).cloned()).filter(|u| u.starts_with("http://") || u.starts_with("https://") || u.starts_with("mailto:"));
                }
                "tbl" => {
                    tables.push(Vec::new());
                    table_looks.push((Vec::new(), None));
                    table_shades.push(Vec::new());
                    table_lines.push([None; 6]);
                }
                "tcPr" => in_cell_props = true,
                "tblBorders" => in_table_lines = true,
                "tr" => {
                    if let Some(t) = table_shades.last_mut() {
                        t.push(Vec::new());
                    }
                    if let Some(t) = tables.last_mut() {
                        t.push(Vec::new());
                    }
                }
                "tc" => {
                    cell = Some(Vec::new());
                    cell_fill = None;
                }
                _ => {}
            },
            XmlEvent::Empty(e) => match local(e.name()).as_str() {
                "tblStyle" => {
                    if let Some(t) = table_looks.last_mut().filter(|t| t.1.is_none()) {
                        t.1 = attr(&e, "w:val");
                    }
                }
                "shd" if in_cell_props => {
                    cell_fill = attr(&e, "w:fill").and_then(|f| hex_rgb(&f)).filter(|_| attr(&e, "w:val").as_deref() != Some("nil"));
                }
                side @ ("top" | "left" | "start" | "bottom" | "right" | "end" | "insideH" | "insideV") if in_table_lines => {
                    let at = match side {
                        "top" => 0,
                        "left" | "start" => 1,
                        "bottom" => 2,
                        "right" | "end" => 3,
                        "insideH" => 4,
                        _ => 5,
                    };
                    if let Some(t) = table_lines.last_mut() {
                        t[at] = Some(!matches!(attr(&e, "w:val").as_deref(), Some("nil" | "none") | None));
                    }
                }
                "gridCol" => {
                    if let Some(t) = table_looks.last_mut() {
                        t.0.push(attr(&e, "w:w").and_then(|v| v.parse::<f64>().ok()).map_or(0, |v| v.max(0.0) as u32));
                    }
                }
                // A comment is about the words between its two marks.
                "commentRangeStart" => {
                    if let Some(id) = attr(&e, "w:id").filter(|id| said.contains_key(id)) {
                        ranged.push(id.clone());
                        quoting.push((id, String::new()));
                    }
                }
                // A comment with its mark alone (no words marked) is about no words in particular.
                "commentReference" => {
                    if let Some((id, (by, when_ms, text, _))) = attr(&e, "w:id").filter(|id| !ranged.contains(id)).and_then(|id| said.get(&id).map(|c| (id, c))).filter(|(_, c)| !c.2.is_empty()) {
                        comments.push(WordComment { quote: String::new(), text: text.clone(), by: by.clone(), when_ms: *when_ms, reply_to: None, resolved: false });
                        met.push(id);
                    }
                }
                "commentRangeEnd" => {
                    if let Some(at) = attr(&e, "w:id").and_then(|id| quoting.iter().position(|q| q.0 == id)) {
                        let (id, quote) = quoting.remove(at);
                        if let Some((by, when_ms, text, _)) = said.get(&id).filter(|c| !c.2.is_empty()) {
                            let quote: String = quote.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(240).collect();
                            comments.push(WordComment { quote, text: text.clone(), by: by.clone(), when_ms: *when_ms, reply_to: None, resolved: false });
                            met.push(id);
                        }
                    }
                }
                // A footnote's mark: `[^1]` here, and its words under the document.
                "footnoteReference" => {
                    if let (Some(p), Some(id)) = (para.as_mut(), attr(&e, "w:id")) {
                        let n = notes_met.iter().position(|x| *x == id).unwrap_or_else(|| { notes_met.push(id.clone()); notes_met.len() - 1 }) + 1;
                        p.pieces.push((RunLook::default(), None, format!("[^{n}]"), true));
                    }
                }
                "pStyle" => {
                    if let (Some(p), Some(style)) = (para.as_mut(), attr(&e, "w:val")) {
                        let lower = style.to_lowercase();
                        p.heading = headings.get(&style).copied().or_else(|| lower.strip_prefix("heading").and_then(|n| n.parse().ok()).filter(|n| (1..=6).contains(n))).or_else(|| (lower == "title").then_some(1));
                        p.quote = lower.contains("quote");
                        p.caption = lower == "caption";
                        p.code = lower == "code" || lower.contains("htmlpreformatted") || lower.contains("sourcecode");
                        // A style that numbers its paragraphs makes a list item, unless the paragraph says otherwise.
                        if p.list.is_none() {
                            p.list = style_lists.get(&style).cloned();
                        }
                    }
                }
                // Alignment set on the paragraph itself (one that comes from a style is the style's to keep).
                "jc" => {
                    if let (Some(p), Some(val)) = (para.as_mut(), attr(&e, "w:val")) {
                        p.align = match val.as_str() {
                            "center" => Some("center"),
                            "right" | "end" => Some("right"),
                            "both" | "distribute" => Some("justify"),
                            _ => None,
                        };
                    }
                }
                "ilvl" => {
                    if let Some(p) = para.as_mut() {
                        let level = attr(&e, "w:val").and_then(|v| v.parse().ok()).unwrap_or(0usize).min(8);
                        p.list = Some((p.list.take().map(|l| l.0).unwrap_or_default(), level));
                    }
                }
                "numId" => {
                    if let (Some(p), Some(num)) = (para.as_mut(), attr(&e, "w:val")) {
                        let level = p.list.as_ref().map_or(0, |l| l.1);
                        // numId 0 means "no numbering".
                        p.list = (num != "0").then_some((num, level));
                    }
                }
                "b" if in_run_props => look.bold = attr(&e, "w:val").is_none_or(|v| v != "0" && v != "false"),
                "i" if in_run_props => look.italic = attr(&e, "w:val").is_none_or(|v| v != "0" && v != "false"),
                "strike" | "dstrike" if in_run_props => look.strike = attr(&e, "w:val").is_none_or(|v| v != "0" && v != "false"),
                "u" if in_run_props => look.underline = attr(&e, "w:val").is_some_and(|v| v != "none"),
                "highlight" if in_run_props => look.highlight = attr(&e, "w:val").is_some_and(|v| v != "none"),
                "vertAlign" if in_run_props => {
                    look.shift = match attr(&e, "w:val").as_deref() {
                        Some("superscript") => 1,
                        Some("subscript") => -1,
                        _ => 0,
                    }
                }
                "rStyle" if in_run_props => look.code = attr(&e, "w:val").is_some_and(|v| v.to_lowercase().contains("code") || v.to_lowercase().contains("verbatim")),
                "rFonts" if in_run_props => {
                    let face = attr(&e, "w:ascii");
                    // A code font is code, unless Docs wrote it as the words' own font (then it names hAnsi too).
                    if face.as_deref().is_some_and(|f| ["consolas", "courier new", "courier", "menlo", "monaco", "cascadia code", "cascadia mono"].contains(&f.to_lowercase().as_str())) && attr(&e, "w:hAnsi").is_none() {
                        look.code = true;
                    } else if let Some(f) = face.filter(|f| !defaults.font.as_deref().is_some_and(|d| d.eq_ignore_ascii_case(f))) {
                        look.look.font = FONTS.iter().position(|x| x.eq_ignore_ascii_case(&f)).map(|i| i as u8);
                    }
                }
                "color" if in_run_props => {
                    look.look.colour = attr(&e, "w:val").and_then(|v| hex_rgb(&v)).filter(|c| *c != [0, 0, 0] && Some(*c) != defaults.colour);
                }
                "sz" if in_run_props => {
                    look.look.size = attr(&e, "w:val").and_then(|v| v.parse::<u16>().ok()).filter(|h| (8..=192).contains(h) && Some(*h) != defaults.size);
                }
                "tab" if !in_run_props => {
                    if let Some(p) = para.as_mut() {
                        p.pieces.push((look.clone(), link.clone(), " ".into(), false));
                    }
                }
                // A page break: the paragraph so far, the break on a line of its own, then the rest of it.
                "br" if attr(&e, "w:type").as_deref() == Some("page") && cell.is_none() => {
                    if let Some(p) = para.take() {
                        let carry = ParaIn { heading: p.heading, quote: p.quote, code: p.code, list: p.list.clone(), align: p.align, caption: p.caption, ..ParaIn::default() };
                        finish_para(p, &mut out, &mut tables, &mut cell, &mut last_list, &mut counting);
                        if !out.is_empty() {
                            out.push(String::new());
                        }
                        out.push(PAGE_BREAK.to_owned());
                        last_list = None;
                        para = Some(carry);
                    }
                }
                "br" | "cr" => {
                    if let Some(p) = para.as_mut() {
                        p.pieces.push((RunLook::default(), None, if p.code { "\n".into() } else if p.in_cell { "<br>".into() } else { "\\\n".into() }, true));
                    }
                }
                _ => {}
            },
            XmlEvent::Text(t) if in_text => {
                if let Some(p) = para.as_mut() {
                    let text = t.decode().map(|c| c.into_owned()).unwrap_or_default();
                    for q in &mut quoting {
                        q.1.push_str(&text);
                    }
                    p.pieces.push((look.clone(), link.clone(), text, false));
                }
            }
            // `&amp;` and the like arrive on their own.
            XmlEvent::GeneralRef(r) if in_text => {
                if let Some(p) = para.as_mut() {
                    let named = r.decode().map(|n| n.into_owned()).unwrap_or_default();
                    let text = match r.resolve_char_ref() {
                        Ok(Some(c)) => c.to_string(),
                        _ => match named.as_str() {
                            "amp" => "&".into(),
                            "lt" => "<".into(),
                            "gt" => ">".into(),
                            "quot" => "\"".into(),
                            "apos" => "'".into(),
                            _ => String::new(),
                        },
                    };
                    p.pieces.push((look.clone(), link.clone(), text, false));
                }
            }
            XmlEvent::End(e) => match local(e.name()).as_str() {
                "t" | "delText" => in_text = false,
                "oMathPara" => math_para = false,
                "ins" | "moveTo" | "del" | "moveFrom" => tracked = 0,
                "rPr" => in_run_props = false,
                "hyperlink" => link = None,
                "p" => {
                    for q in &mut quoting {
                        q.1.push(' ');
                    }
                    if let Some(p) = para.take() {
                        finish_para(p, &mut out, &mut tables, &mut cell, &mut last_list, &mut counting);
                    }
                    para = outer.pop();
                    if std::mem::take(&mut ends_section) {
                        section_at += 1;
                        if let Some(&(start, landscape, columns)) = sections.get(section_at) {
                            let own = sections.first().is_some_and(|s| s.1);
                            let line = SectionBreak { start, landscape: (landscape != own).then_some(landscape), columns }.line();
                            if !out.is_empty() {
                                out.push(String::new());
                            }
                            out.push(line);
                            last_list = None;
                        }
                    }
                }
                "tcPr" => in_cell_props = false,
                "tblBorders" => in_table_lines = false,
                "tc" => {
                    if let Some(row) = table_shades.last_mut().and_then(|t| t.last_mut()) {
                        row.push(cell_fill.take());
                    }
                    if let (Some(c), Some(row)) = (cell.take(), tables.last_mut().and_then(|t| t.last_mut())) {
                        row.push(c.join("<br>"));
                    }
                }
                "tbl" => {
                    let (grid, style) = table_looks.pop().unwrap_or_default();
                    let shades = table_shades.pop().unwrap_or_default();
                    let lines = table_lines.pop().unwrap_or_default();
                    if let Some(rows) = tables.pop() {
                        let width = rows.iter().map(Vec::len).max().unwrap_or(0);
                        let mut look = TableLook::from_word(&grid, style);
                        // A row's fill, when its cells are all shaded alike; the table's lines, when it says all six.
                        look.fills = shades.iter().take(MAX_FILLS).map(|row| row.first().copied().flatten().filter(|f| row.iter().all(|c| *c == Some(*f)))).collect();
                        while look.fills.last() == Some(&None) {
                            look.fills.pop();
                        }
                        if lines.iter().all(Option::is_some) {
                            let on = lines.map(|l| l == Some(true));
                            look.borders = TABLE_BORDERS.iter().find(|(_, b)| *b == on).map(|(name, _)| *name);
                        }
                        if look.widths.len() != width {
                            look.widths.clear();
                        }
                        let table = table_markdown(&rows);
                        let table = match look.line() {
                            Some(line) if !table.is_empty() => format!("{line}\n{table}"),
                            _ => table,
                        };
                        if !table.is_empty() {
                            if let Some(c) = cell.as_mut() {
                                // A table inside a cell: its words only.
                                c.push(rows.iter().flatten().cloned().collect::<Vec<_>>().join(" "));
                            } else {
                                if !out.is_empty() {
                                    out.push(String::new());
                                }
                                out.push(table);
                                last_list = None;
                            }
                        }
                    }
                }
                _ => {}
            },
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    if !notes_met.is_empty() {
        out.push(String::new());
        for (i, id) in notes_met.iter().enumerate() {
            // A blank line between, as Docs writes them.
            if i > 0 {
                out.push(String::new());
            }
            out.push(format!("[^{}]: {}", i + 1, md_escape(footnotes.get(id).map_or("", String::as_str))));
        }
    }
    // A watermark in any header: Docs' watermark line, at the end, as Docs keeps it.
    if let Some(words) = &watermark {
        if !out.is_empty() {
            out.push(String::new());
        }
        out.push(format!("{WATERMARK_MARK} {} -->", words.replace("--", "–")));
    }
    let mut markdown = out.join("\n");
    // Code paragraphs that follow each other become one block.
    markdown = markdown.replace("\n```\n\n```\n", "\n");
    markdown.push('\n');
    // Threads: a reply points at the comment that started its thread, takes its words, and is done when it is.
    let para_of = |i: usize| said.get(&met[i]).map(|c| c.3.as_str()).filter(|p| !p.is_empty());
    let parent_of = |i: usize| -> Option<usize> {
        let parent = threads.get(para_of(i)?)?.0.as_deref()?;
        (0..met.len()).find(|j| *j != i && para_of(*j) == Some(parent))
    };
    for i in 0..comments.len() {
        let mut root = parent_of(i);
        // A reply to a reply belongs to the same thread (Word keeps them flat; this is for files that do not).
        for _ in 0..8 {
            match root.and_then(parent_of) {
                Some(up) if Some(up) != root => root = Some(up),
                _ => break,
            }
        }
        let head = root.unwrap_or(i);
        comments[i].resolved = para_of(head).and_then(|p| threads.get(p)).is_some_and(|t| t.1);
        if let Some(r) = root {
            comments[i].reply_to = Some(r);
            comments[i].quote = comments[r].quote.clone();
        }
    }
    Ok(Imported { markdown, pictures, comments })
}

fn table_markdown(rows: &[Vec<String>]) -> String {
    let width = rows.iter().map(Vec::len).max().unwrap_or(0);
    if width == 0 {
        return String::new();
    }
    let line = |cells: &[String]| {
        let mut all: Vec<String> = cells.iter().map(|c| c.replace('|', "\\|")).collect();
        all.resize(width, String::new());
        format!("| {} |", all.join(" | "))
    };
    // A heading row Word shows bold reads as plain headings.
    let head: Vec<String> = rows[0].iter().map(|c| c.strip_prefix("**").and_then(|c| c.strip_suffix("**")).filter(|c| !c.contains("**")).unwrap_or(c).to_owned()).collect();
    let mut out = vec![line(&head), format!("|{}", " --- |".repeat(width))];
    out.extend(rows[1..].iter().map(|r| line(r)));
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read_part(docx: &[u8], name: &str) -> String {
        let mut a = zip::ZipArchive::new(Cursor::new(docx)).unwrap();
        let mut s = String::new();
        a.by_name(name).unwrap().read_to_string(&mut s).unwrap();
        s
    }

    const PNG_1X1: &[u8] = &[
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x03, 0x20, 0, 0, 0x01, 0x90, 8, 6, 0, 0, 0,
    ];

    #[test]
    fn a_document_goes_to_word_with_its_headings_marks_lists_quote_code_table_link_and_picture() {
        let md = "# Plan\n\nWe **ship** on *Friday* with ~~no~~ `cargo`.\n\n- one\n- two\n  1. nested\n\n1. first\n2. second\n\n- [x] done\n\n> Quoted & 2 < 3\n\n```\nfn a() {}\nlet b;\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n[site](https://example.com) and [doc](Other.md)\n\n---\n\n![a chart](Plan%20files/chart.png)\n";
        let docx = markdown_to_docx(md, "Plan", &PageLook::default(), &|url| (url == "Plan%20files/chart.png").then(|| PNG_1X1.to_vec())).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:pStyle w:val=\"Heading1\"/></w:pPr><w:r><w:t xml:space=\"preserve\">Plan</w:t>"), "{doc}");
        assert!(doc.contains("<w:rPr><w:b/></w:rPr><w:t xml:space=\"preserve\">ship</w:t>"));
        assert!(doc.contains("<w:rPr><w:i/></w:rPr><w:t xml:space=\"preserve\">Friday</w:t>"));
        assert!(doc.contains("<w:strike/>") && doc.contains("CodeChar"));
        assert!(doc.contains("<w:numPr><w:ilvl w:val=\"1\"/>"), "the nested item is a level down");
        assert!(doc.contains("☒ "));
        assert!(doc.contains("<w:pStyle w:val=\"Quote\"/>"), "{doc}");
        assert!(doc.contains("Quoted &amp; 2 ") && doc.contains(">&lt;<"));
        assert_eq!(doc.matches("<w:pStyle w:val=\"Code\"/>").count(), 2, "one paragraph per line of code");
        assert!(doc.contains("<w:tbl>") && doc.contains("<w:tblHeader/>"));
        assert!(doc.contains("<w:hyperlink r:id=\"rId10\">"), "only the web link is a link");
        assert!(doc.contains(">doc</w:t>"), "a workspace link keeps its words");
        assert!(doc.contains("<w:bottom w:val=\"single\""), "the divider");
        assert!(doc.contains("<wp:extent cx=\"5731510\" cy=\"2865755\"/>"), "800x400 drawn as wide as the text: {doc}");
        let rels = read_part(&docx, "word/_rels/document.xml.rels");
        assert!(rels.contains("Target=\"https://example.com\" TargetMode=\"External\"") && rels.contains("Target=\"media/image1.png\""));
        let numbering = read_part(&docx, "word/numbering.xml");
        assert!(numbering.contains("<w:num w:numId=\"3\"><w:abstractNumId w:val=\"1\"/><w:lvlOverride"), "the second numbered list starts at 1 again: {numbering}");
        assert!(read_part(&docx, "docProps/core.xml").contains("<dc:title>Plan</dc:title>"));
        assert!(!read_part(&docx, "word/document.xml").is_empty());
    }

    #[test]
    fn a_word_file_made_here_reads_back_as_the_same_markdown() {
        let md = "# Plan\n\nWe **ship** on *Friday*, see [site](https://example.com).\n\n- one\n- two\n   - nested\n\n1. first\n2. second\n\n> A quote\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![a chart](Plan%20files/chart.png)\n";
        let docx = markdown_to_docx(md, "Plan", &PageLook::default(), &|_| Some(PNG_1X1.to_vec())).unwrap();
        let back = docx_to_markdown(&docx, "Imported files").unwrap();
        assert_eq!(
            back.markdown,
            "# Plan\n\nWe **ship** on *Friday*, see [site](https://example.com).\n\n- one\n- two\n   - nested\n\n1. first\n2. second\n\n> A quote\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![a chart](Imported%20files/picture-1.png)\n"
        );
        assert_eq!(back.pictures.len(), 1);
        assert_eq!(back.pictures[0].0, "picture-1.png");
    }

    #[test]
    fn markdown_characters_in_a_word_file_stay_text_and_junk_is_refused() {
        let md = "Prices *in* 2026: 3 \\* 4 \\[x\\]\n";
        let docx = markdown_to_docx(md, "T", &PageLook::default(), &|_| None).unwrap();
        let back = docx_to_markdown(&docx, "T files").unwrap();
        assert_eq!(back.markdown, "Prices *in* 2026: 3 \\* 4 \\[x\\]\n");
        assert!(docx_to_markdown(b"not a zip", "x").is_err());
        assert_eq!(picture_size(PNG_1X1), Some((800, 400)));
    }

    #[test]
    fn highlight_underline_raised_and_lowered_words_and_page_breaks_go_to_word_and_come_back() {
        let md = "Pack ==the passports== and ++call++ first.\n\nH~2~O at 10^3^ and `a == b` stays code, as does a == b.\n\n<!-- page break -->\n\nAfter the break.\n";
        let docx = markdown_to_docx(md, "Trip", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:highlight w:val=\"yellow\"/></w:rPr><w:t xml:space=\"preserve\">the passports</w:t>"), "{doc}");
        assert!(doc.contains("<w:u w:val=\"single\"/></w:rPr><w:t xml:space=\"preserve\">call</w:t>"), "{doc}");
        assert!(doc.contains("<w:vertAlign w:val=\"subscript\"/></w:rPr><w:t xml:space=\"preserve\">2</w:t>"), "{doc}");
        assert!(doc.contains("<w:vertAlign w:val=\"superscript\"/></w:rPr><w:t xml:space=\"preserve\">3</w:t>"), "{doc}");
        assert!(doc.contains(">a == b</w:t>") && doc.contains("as does a == b."), "code and spaced == stay as written: {doc}");
        assert!(doc.contains("<w:br w:type=\"page\"/>"), "{doc}");
        assert!(!doc.contains("page break"), "the comment itself is not words: {doc}");
        let back = docx_to_markdown(&docx, "T files").unwrap();
        assert_eq!(back.markdown, "Pack ==the passports== and ++call++ first.\n\nH~2~O at 10^3^ and `a == b` stays code, as does a =\\= b.\n\n<!-- page break -->\n\nAfter the break.\n");
    }

    #[test]
    fn words_colour_font_and_size_go_to_word_and_come_back() {
        let md = "Plain, <span style=\"color:#c00000\">red</span>, **<span style=\"color:#1f4e79; font-family:Georgia; font-size:14pt\">big blue serif</span>** and <span style=\"font-family:Courier New; font-size:10.5pt\">typed</span>.\n";
        let docx = markdown_to_docx(md, "Look", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:rPr><w:color w:val=\"C00000\"/></w:rPr><w:t xml:space=\"preserve\">red</w:t>"), "{doc}");
        assert!(doc.contains("<w:rPr><w:rFonts w:ascii=\"Georgia\" w:hAnsi=\"Georgia\" w:cs=\"Georgia\"/><w:b/><w:color w:val=\"1F4E79\"/><w:sz w:val=\"28\"/><w:szCs w:val=\"28\"/></w:rPr>"), "{doc}");
        assert!(doc.contains("<w:sz w:val=\"21\"/>"), "half points: {doc}");
        let back = docx_to_markdown(&docx, "L files").unwrap();
        // A font Docs wrote as the words' own font is not taken for code.
        assert_eq!(back.markdown, "Plain, <span style=\"color:#c00000\">red</span>, <span style=\"color:#1f4e79; font-family:Georgia; font-size:14pt\">**big blue serif**</span> and <span style=\"font-family:Courier New; font-size:10.5pt\">typed</span>.\n");
        // A span Docs does not know a part of keeps the rest; an unknown font, colour or size is dropped.
        assert_eq!(Look::from_span("<span style=\"color: #00FF00; font-family: 'Comic Sans'; font-size: 300pt\">"), Look { colour: Some([0, 255, 0]), font: None, size: None });
    }

    #[test]
    fn a_word_files_own_font_colour_and_size_come_in_plain_and_its_changes_keep_theirs() {
        let docx = markdown_to_docx("x\n", "Look", &PageLook::default(), &|_| None).unwrap();
        // Calibri 11 pt everywhere, as Word writes it: only the run that differs keeps a look.
        let body = "<w:p><w:r><w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\"/><w:sz w:val=\"22\"/><w:color w:val=\"000000\"/></w:rPr><w:t>Normal words </w:t></w:r><w:r><w:rPr><w:rFonts w:ascii=\"Garamond\" w:hAnsi=\"Garamond\"/><w:color w:val=\"2E74B5\"/><w:sz w:val=\"32\"/></w:rPr><w:t>stand out</w:t></w:r><w:r><w:rPr><w:rFonts w:ascii=\"Wingdings\"/></w:rPr><w:t> odd font</w:t></w:r></w:p>";
        let styles = "<w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\"/><w:sz w:val=\"22\"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/></w:style></w:styles>";
        let file = with_body(&docx, body, &[("word/styles.xml", styles)]);
        let back = docx_to_markdown(&file, "L files").unwrap();
        assert_eq!(back.markdown, "Normal words <span style=\"color:#2e74b5; font-family:Garamond; font-size:16pt\">stand out</span> odd font\n");
    }

    /// A picture as Word itself writes one: the `a:blip` has something inside it, and sizes stand before it.
    fn word_picture(place: &str, extent: (u64, u64), crop: &str) -> String {
        let (open, wrap, close) = match place {
            "" => ("<wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\">".to_owned(), "", "</wp:inline>"),
            across => (format!("<wp:anchor behindDoc=\"0\"><wp:simplePos x=\"0\" y=\"0\"/><wp:positionH relativeFrom=\"column\">{across}</wp:positionH><wp:positionV relativeFrom=\"paragraph\"><wp:posOffset>5</wp:posOffset></wp:positionV>"), "<wp:wrapSquare wrapText=\"bothSides\"/>", "</wp:anchor>"),
        };
        format!("<w:r><w:rPr><w:noProof/></w:rPr><w:drawing>{open}<wp:extent cx=\"{}\" cy=\"{}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/>{wrap}<wp:docPr id=\"1\" name=\"Picture 1\" descr=\"A sled [red]&#10;&#10;Description automatically generated\"><a:extLst xmlns:a=\"a\"/></wp:docPr><a:graphic xmlns:a=\"a\"><a:graphicData><pic:pic xmlns:pic=\"p\"><pic:blipFill><a:blip r:embed=\"rId50\"><a:extLst><a:ext uri=\"x\"/></a:extLst></a:blip>{crop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic>{close}</w:drawing></w:r>", extent.0, extent.1)
    }

    fn with_pictures(body: &str) -> Imported {
        let docx = markdown_to_docx("x\n", "Look", &PageLook { letter: true, ..PageLook::default() }, &|_| None).unwrap();
        let body = format!("{body}<w:sectPr><w:pgSz w:w=\"12240\" w:h=\"15840\"/><w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\"/></w:sectPr>");
        let rels = "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId50\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/image1.png\"/></Relationships>";
        let mut files = vec![("word/_rels/document.xml.rels", rels.as_bytes().to_vec()), ("word/media/image1.png", PNG_1X1.to_vec())];
        let document = read_part(&with_body(&docx, &body, &[]), "word/document.xml");
        files.push(("word/document.xml", document.into_bytes()));
        let refs: Vec<(&str, &[u8])> = files.iter().map(|(n, d)| (*n, d.as_slice())).collect();
        docx_to_markdown(&zip_of(&refs), "P files").unwrap()
    }

    const TEXT_WIDE: u64 = 5_943_600;

    #[test]
    fn pictures_word_wrote_come_in_with_their_size_crop_place_and_description() {
        let half = (TEXT_WIDE / 2, TEXT_WIDE / 4);
        // On a line of its own, centered; its natural size when it is the one Docs would show it at anyway.
        let read = with_pictures(&format!(
            "<w:p><w:r><w:t>Before</w:t></w:r></w:p><w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr>{}</w:p><w:p>{}</w:p>",
            word_picture("", half, "<a:srcRect l=\"10000\" t=\"5500\" b=\"20000\"/>"),
            word_picture("", (TEXT_WIDE, TEXT_WIDE / 2), ""),
        ));
        assert_eq!(read.markdown, "Before\n\n<!-- picture: width 50; crop 10 5.5 0 20; center -->\n![A sled red](P%20files/picture-1.png)\n\n![A sled red](P%20files/picture-1.png)\n");
        assert_eq!(read.pictures.len(), 1, "one file, shown twice");
    }

    #[test]
    fn a_picture_with_words_beside_it_stands_over_them_and_goes_back_to_word_at_their_side() {
        let right = word_picture("<wp:posOffset>4000000</wp:posOffset>", (TEXT_WIDE / 4, TEXT_WIDE / 8), "");
        let read = with_pictures(&format!("<w:p><w:r><w:t xml:space=\"preserve\">The sled </w:t></w:r>{right}<w:r><w:t>ran twice.</w:t></w:r></w:p><w:p><w:r><w:t>After</w:t></w:r></w:p>"));
        let page = "<!-- picture: width 25; beside right -->\n![A sled red](P%20files/picture-1.png)\n\nThe sled ran twice.\n\nAfter\n";
        assert_eq!(read.markdown, page);
        let docx = markdown_to_docx(page, "P", &PageLook { letter: true, ..PageLook::default() }, &|_| Some(PNG_1X1.to_vec())).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:p><w:r><w:drawing><wp:anchor") && doc.contains("<wp:align>right</wp:align>") && doc.contains("<wp:wrapSquare"), "{doc}");
        assert_eq!(doc.matches("<w:p>").count(), 2, "the picture is in the paragraph beside it, not in one of its own: {doc}");
        assert_eq!(docx_to_markdown(&docx, "P files").unwrap().markdown, page);
    }

    #[test]
    fn a_pictures_look_goes_to_word_and_comes_back() {
        let page = "# Plan\n\n<!-- picture: width 33.3; crop 10 0 5.5 20; center -->\n![Sled](P%20files/picture-1.png)\n\nWords <!-- picture: width 5 -->![Icon](P%20files/picture-1.png) go on.\n\n| A | B |\n| --- | --- |\n| <!-- picture: width 40 -->![Logo](P%20files/picture-1.png) | one<br>two |\n\n<!-- picture: width 20; beside left -->\n![Last](P%20files/picture-1.png)\n";
        let docx = markdown_to_docx(page, "Plan", &PageLook::default(), &|_| Some(PNG_1X1.to_vec())).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<a:srcRect l=\"10000\" r=\"5500\" b=\"20000\"/>") && doc.contains("<w:jc w:val=\"center\"/>"), "{doc}");
        assert_eq!(docx_to_markdown(&docx, "P files").unwrap().markdown, page);
    }

    #[test]
    fn a_paragraph_keeps_its_words_round_a_text_box_and_an_old_picture_comes_in() {
        let read = with_pictures(
            "<w:p><w:r><w:t xml:space=\"preserve\">Before the box, </w:t></w:r><w:r><mc:AlternateContent xmlns:mc=\"m\"><mc:Choice><w:drawing><wp:anchor><wp:extent cx=\"900\" cy=\"900\"/><wps:txbx xmlns:wps=\"s\"><w:txbxContent><w:p><w:r><w:t>In the box</w:t></w:r></w:p></w:txbxContent></wps:txbx></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent></w:r><w:r><w:t>and after it.</w:t></w:r></w:p><w:p><w:r><w:pict><v:shape xmlns:v=\"v\" style=\"width:117pt;height:58pt\"><v:imagedata r:id=\"rId50\" o:title=\"\" xmlns:o=\"o\"/></v:shape></w:pict></w:r></w:p>",
        );
        assert_eq!(read.markdown, "In the box\n\nBefore the box, and after it.\n\n<!-- picture: width 25 -->\n![](P%20files/picture-1.png)\n");
    }

    /// A Word file made here with its body swapped for `body` (as Word would write it) and other parts added.
    fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        {
            let mut to = zip::ZipWriter::new(&mut out);
            for (name, data) in files {
                to.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                to.write_all(data).unwrap();
            }
            to.finish().unwrap();
        }
        out.into_inner()
    }

    /// A Word file as a firm would send it: its own font and German heading names, Letter paper with wide margins, a
    /// first page of its own, a header with the firm's logo and a footer with the page number.
    fn firms_file() -> Vec<u8> {
        const W: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
        let png: &[u8] = &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, b'I', b'H', b'D', b'R', 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0];
        let document = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document {W}><w:body><w:p><w:pPr><w:pStyle w:val=\"berschrift1\"/></w:pPr><w:r><w:t>Angebot</w:t></w:r></w:p><w:p><w:r><w:t>Wir bieten an.</w:t></w:r></w:p><w:sectPr><w:headerReference w:type=\"default\" r:id=\"rId8\"/><w:footerReference w:type=\"default\" r:id=\"rId9\"/><w:pgSz w:w=\"12240\" w:h=\"15840\"/><w:pgMar w:top=\"1440\" w:right=\"1800\" w:bottom=\"1440\" w:left=\"1800\" w:header=\"720\" w:footer=\"720\" w:gutter=\"0\"/><w:titlePg/><w:printerSettings r:id=\"rId10\"/></w:sectPr></w:body></w:document>");
        let styles = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:styles {W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Garamond\" w:hAnsi=\"Garamond\"/><w:sz w:val=\"24\"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Standard\"><w:name w:val=\"Normal\"/></w:style><w:style w:type=\"paragraph\" w:styleId=\"berschrift1\"><w:name w:val=\"heading 1\"/><w:basedOn w:val=\"Standard\"/><w:pPr><w:outlineLvl w:val=\"0\"/></w:pPr><w:rPr><w:color w:val=\"1F3864\"/><w:sz w:val=\"36\"/></w:rPr></w:style></w:styles>");
        let rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/><Relationship Id=\"rId7\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme\" Target=\"theme/theme1.xml\"/><Relationship Id=\"rId8\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header1.xml\"/><Relationship Id=\"rId9\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer\" Target=\"footer1.xml\"/><Relationship Id=\"rId10\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/printerSettings\" Target=\"printerSettings/printerSettings1.bin\"/></Relationships>";
        let header = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:hdr {W}><w:p><w:r><w:t>Acme GmbH · Vertraulich</w:t></w:r><w:r><w:drawing><a:blip xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" r:embed=\"rId1\"/></w:drawing></w:r></w:p></w:hdr>");
        let header_rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/image1.png\"/></Relationships>";
        let footer = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:ftr {W}><w:p><w:r><w:instrText> PAGE </w:instrText></w:r></w:p></w:ftr>");
        zip_of(&[
            ("[Content_Types].xml", b"<?xml version=\"1.0\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"/>"),
            ("word/document.xml", document.as_bytes()),
            ("word/styles.xml", styles.as_bytes()),
            ("word/_rels/document.xml.rels", rels.as_bytes()),
            ("word/theme/theme1.xml", b"<a:theme xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" name=\"Acme\"/>"),
            ("word/header1.xml", header.as_bytes()),
            ("word/_rels/header1.xml.rels", header_rels.as_bytes()),
            ("word/footer1.xml", footer.as_bytes()),
            ("word/media/image1.png", png),
            ("word/printerSettings/printerSettings1.bin", b"printer"),
        ])
    }

    #[test]
    fn a_tables_own_widths_and_style_go_to_the_page_and_back_to_word() {
        const W: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
        let cell = |t: &str, w: u32| format!("<w:tc><w:tcPr><w:tcW w:w=\"{w}\" w:type=\"dxa\"/></w:tcPr><w:p><w:r><w:t>{t}</w:t></w:r></w:p></w:tc>");
        let row = |a: &str, b: &str, c: &str| format!("<w:tr>{}{}{}</w:tr>", cell(a, 1800), cell(b, 4800), cell(c, 2760));
        let document = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document {W}><w:body><w:tbl><w:tblPr><w:tblStyle w:val=\"GridTable4-Accent1\"/><w:tblW w:w=\"0\" w:type=\"auto\"/></w:tblPr><w:tblGrid><w:gridCol w:w=\"1800\"/><w:gridCol w:w=\"4800\"/><w:gridCol w:w=\"2760\"/></w:tblGrid>{}{}</w:tbl><w:tbl><w:tblPr><w:tblStyle w:val=\"TableGrid\"/></w:tblPr><w:tblGrid><w:gridCol w:w=\"4680\"/><w:gridCol w:w=\"4680\"/></w:tblGrid><w:tr>{}{}</w:tr></w:tbl><w:sectPr/></w:body></w:document>", row("Item", "What", "Cost"), row("1", "Chairs", "400"), cell("a", 4680), cell("b", 4680));
        let styles = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:styles {W}><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/></w:style><w:style w:type=\"table\" w:styleId=\"GridTable4-Accent1\"><w:name w:val=\"Grid Table 4 Accent 1\"/></w:style></w:styles>");
        let rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>";
        let file = zip_of(&[
            ("[Content_Types].xml", b"<?xml version=\"1.0\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"/>"),
            ("word/document.xml", document.as_bytes()),
            ("word/styles.xml", styles.as_bytes()),
            ("word/_rels/document.xml.rels", rels.as_bytes()),
        ]);
        let read = docx_to_markdown(&file, "files").unwrap();
        // The first table's widths (as shares) and style ride on a comment line; the plain even one has none.
        assert!(read.markdown.starts_with("<!-- table: widths 19 51 29; style GridTable4-Accent1 -->\n| Item | What | Cost |"), "{}", read.markdown);
        assert_eq!(read.markdown.matches("<!-- table:").count(), 1, "{}", read.markdown);
        // Back to Word in the file's own look: its style, a grid in those shares and each cell's width.
        let look = read_look(&keep_look(&file).expect("a look")).expect("read back");
        let out = markdown_to_docx_keeping(&read.markdown, "Costs", &PageLook::default(), &|_| None, &[], Some(&look)).unwrap();
        let doc = read_part(&out, "word/document.xml");
        assert!(doc.contains("<w:tblStyle w:val=\"GridTable4-Accent1\"/><w:tblW w:w=\"5000\" w:type=\"pct\"/>"), "{doc}");
        assert!(doc.contains("<w:gridCol w:w=\"1796\"/><w:gridCol w:w=\"4821\"/><w:gridCol w:w=\"2741\"/>"), "{doc}");
        assert!(doc.contains("<w:tcW w:w=\"2575\" w:type=\"pct\"/>"), "{doc}");
        assert!(!doc.contains("&lt;!-- table"), "{doc}");
        // Without the file's styles the style is Docs' plain grid; a column added in Docs drops the widths.
        let plain = markdown_to_docx_with(&read.markdown, "Costs", &PageLook::default(), &|_| None, &[]).unwrap();
        let doc = read_part(&plain, "word/document.xml");
        assert!(doc.contains("<w:tblStyle w:val=\"TableGrid\"/><w:tblW w:w=\"5000\""), "{doc}");
        let wider = read.markdown.replacen("| Item | What | Cost |\n| --- | --- | --- |", "| Item | What | Cost | Note |\n| --- | --- | --- | --- |", 1);
        let doc = read_part(&markdown_to_docx_with(&wider, "Costs", &PageLook::default(), &|_| None, &[]).unwrap(), "word/document.xml");
        assert!(!doc.contains("w:type=\"pct\"") && doc.matches("<w:gridCol w:w=\"2256\"/>").count() == 4, "even columns again: {doc}");
        assert_eq!(TableLook::parse("<!-- table: widths 30 70 -->").and_then(|l| l.line()).as_deref(), Some("<!-- table: widths 30 70 -->"));
        assert_eq!(TableLook::parse("<!-- table: style <bad> -->"), None);
    }

    #[test]
    fn a_word_files_own_look_goes_back_with_it_styles_page_headers_and_footers() {
        let firm = firms_file();
        let kept = keep_look(&firm).expect("a look to keep");
        let look = read_look(&kept).expect("the look read back");
        let read = docx_to_markdown(&firm, "files").unwrap();
        assert!(read.markdown.contains("# Angebot"), "{}", read.markdown);
        let edited = format!("{}\nUnd noch etwas.\n", read.markdown);
        let out = markdown_to_docx_keeping(&edited, "Angebot", &PageLook::default(), &|_| None, &[], Some(&look)).unwrap();
        let document = read_part(&out, "word/document.xml");
        // Its page: Letter, its margins, a first page of its own, its header and footer; never its printer settings.
        assert!(document.contains("<w:pgSz w:w=\"12240\" w:h=\"15840\"/>"), "{document}");
        assert!(document.contains("w:left=\"1800\""));
        assert!(document.contains("<w:titlePg/>"));
        assert!(document.contains("<w:headerReference w:type=\"default\" r:id=\"rIdLook1\"/>"));
        assert!(document.contains("<w:footerReference w:type=\"default\" r:id=\"rIdLook2\"/>"));
        assert!(!document.contains("printerSettings"));
        // Its headings in its own heading style, and the words added in Docs there too.
        assert!(document.contains("<w:pStyle w:val=\"berschrift1\"/>"));
        assert!(document.contains("Und noch etwas."));
        assert!(read_part(&out, "word/header1.xml").contains("Acme GmbH · Vertraulich"));
        assert!(read_part(&out, "word/_rels/header1.xml.rels").contains("Target=\"media/look-image1.png\""));
        assert!(read_part(&out, "word/footer1.xml").contains("PAGE"));
        let mut a = zip::ZipArchive::new(Cursor::new(out.as_slice())).unwrap();
        assert!(a.by_name("word/media/look-image1.png").is_ok());
        assert!(a.by_name("word/theme/theme1.xml").is_ok());
        drop(a);
        let rels = read_part(&out, "word/_rels/document.xml.rels");
        assert!(rels.contains("Id=\"rIdLook1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header1.xml\""));
        assert!(rels.contains("relationships/theme\" Target=\"theme/theme1.xml\""));
        let types = read_part(&out, "[Content_Types].xml");
        assert!(types.contains("PartName=\"/word/header1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\""));
        assert!(types.contains("PartName=\"/word/footer1.xml\""));
        // Its styles, with Docs' own added where it has none (code, footnotes), and its font as the default.
        let styles = read_part(&out, "word/styles.xml");
        assert!(styles.contains("Garamond") && styles.contains("w:styleId=\"berschrift1\""));
        assert!(styles.contains("w:styleId=\"Code\"") && styles.contains("w:styleId=\"FootnoteText\""));
        assert_eq!(styles.matches("w:styleId=\"berschrift1\"").count(), 1);
        // And it reads back as it went.
        let back = docx_to_markdown(&out, "files").unwrap();
        assert!(back.markdown.contains("# Angebot") && back.markdown.contains("Und noch etwas."), "{}", back.markdown);
    }

    #[test]
    fn a_header_that_points_at_more_than_pictures_is_left_out_and_so_is_its_reference() {
        let firm = firms_file();
        let mut a = zip::ZipArchive::new(Cursor::new(firm.as_slice())).unwrap();
        let mut files: Vec<(String, Vec<u8>)> = Vec::new();
        for i in 0..a.len() {
            let mut f = a.by_index(i).unwrap();
            let mut data = Vec::new();
            f.read_to_end(&mut data).unwrap();
            files.push((f.name().to_owned(), data));
        }
        drop(a);
        for (name, data) in &mut files {
            if name == "word/_rels/header1.xml.rels" {
                *data = b"<?xml version=\"1.0\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject\" Target=\"embeddings/thing.bin\"/></Relationships>".to_vec();
            }
        }
        let list: Vec<(&str, &[u8])> = files.iter().map(|(n, d)| (n.as_str(), d.as_slice())).collect();
        let look = read_look(&keep_look(&zip_of(&list)).unwrap()).unwrap();
        let out = markdown_to_docx_keeping("Words\n", "x", &PageLook::default(), &|_| None, &[], Some(&look)).unwrap();
        let document = read_part(&out, "word/document.xml");
        assert!(!document.contains("headerReference"), "{document}");
        assert!(document.contains("<w:footerReference w:type=\"default\" r:id=\"rIdLook1\"/>"));
        // A file with nothing of its own goes out as Docs writes it.
        let plain = markdown_to_docx("Words\n", "x", &PageLook::default(), &|_| None).unwrap();
        assert!(keep_look(&plain).is_some());
        assert!(keep_look(b"not a zip").is_none());
    }

    fn with_body(docx: &[u8], body: &str, parts: &[(&str, &str)]) -> Vec<u8> {
        let made = read_part(docx, "word/document.xml");
        let start = made.find("<w:body>").unwrap() + "<w:body>".len();
        let end = made.find("<w:sectPr").unwrap();
        let swapped = format!("{}{body}{}", &made[..start], &made[end..]);
        let mut out = Cursor::new(Vec::new());
        {
            let mut from = zip::ZipArchive::new(Cursor::new(docx)).unwrap();
            let mut to = zip::ZipWriter::new(&mut out);
            for i in 0..from.len() {
                let mut f = from.by_index(i).unwrap();
                let name = f.name().to_owned();
                // A part given in `parts` takes the place of the one made here.
                if parts.iter().any(|(n, _)| *n == name) {
                    continue;
                }
                let mut data = Vec::new();
                f.read_to_end(&mut data).unwrap();
                to.start_file(name.as_str(), zip::write::SimpleFileOptions::default()).unwrap();
                to.write_all(if name == "word/document.xml" { swapped.as_bytes() } else { &data }).unwrap();
            }
            for (name, text) in parts {
                to.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                to.write_all(text.as_bytes()).unwrap();
            }
            to.finish().unwrap();
        }
        out.into_inner()
    }

    #[test]
    fn suggestions_go_to_word_as_tracked_changes_and_tracked_changes_come_back_as_suggestions() {
        let md = "# Plan\n\nWe ship in {--March--}{++**April**++}, ++underlined++ as before.";
        let bytes = markdown_to_docx(md, "Plan", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&bytes, "word/document.xml");
        assert!(doc.contains("<w:del w:id=\"9001\" w:author=\"Mobius Docs\"><w:r><w:delText xml:space=\"preserve\">March</w:delText></w:r></w:del>"), "{doc}");
        assert!(doc.contains("<w:ins w:id=\"9002\" w:author=\"Mobius Docs\"><w:r><w:rPr><w:b/></w:rPr><w:t xml:space=\"preserve\">April</w:t></w:r></w:ins>"), "{doc}");
        assert!(doc.contains("<w:u w:val=\"single\"/>"), "{doc}");
        assert_eq!(docx_to_markdown(&bytes, "Plan files").unwrap().markdown.trim_end(), md);
        // As Word writes them: an author and a date, moved words, and a removal inside a link's run.
        let word = "<w:p><w:r><w:t xml:space=\"preserve\">Due </w:t></w:r><w:del w:id=\"1\" w:author=\"Priya\" w:date=\"2026-12-01T10:00:00Z\"><w:r><w:rPr><w:i/></w:rPr><w:delText>Friday</w:delText></w:r></w:del><w:ins w:id=\"2\" w:author=\"Priya\" w:date=\"2026-12-01T10:00:00Z\"><w:r><w:t>Monday</w:t></w:r></w:ins><w:r><w:t xml:space=\"preserve\"> at </w:t></w:r><w:moveFrom w:id=\"3\" w:author=\"Priya\"><w:r><w:t>noon</w:t></w:r></w:moveFrom><w:r><w:t>.</w:t></w:r></w:p>";
        let swapped = with_body(&bytes, word, &[]);
        assert_eq!(docx_to_markdown(&swapped, "Plan files").unwrap().markdown.trim_end(), "Due {--*Friday*--}{++Monday++} at {--noon--}.");
    }

    #[test]
    fn comments_in_a_word_file_come_in_with_their_words_who_and_when() {
        let comments = "<w:comments xmlns:w=\"x\"><w:comment w:id=\"4\" w:author=\"Priya Shah\" w:date=\"2026-12-01T10:00:00Z\"><w:p><w:r><w:t>Is this &amp; that right?</w:t></w:r></w:p><w:p><w:r><w:t>Check with Sam.</w:t></w:r></w:p></w:comment><w:comment w:id=\"5\" w:author=\"Sam\"><w:p><w:r><w:t>Yes.</w:t></w:r></w:p></w:comment></w:comments>";
        let said = read_comments(comments.as_bytes());
        assert_eq!(said["4"], ("Priya Shah".to_owned(), 1_796_119_200_000, "Is this & that right?\nCheck with Sam.".to_owned(), String::new()));
        assert_eq!(said["5"].1, 0);
        assert_eq!(iso_ms("1970-01-02T00:00:01"), Some(86_401_000));
        assert_eq!(iso_ms("soon"), None);
        // In a document: each comment is about the words between its marks; one with no words said is left out.
        let bytes = markdown_to_docx("# Plan", "Plan", &PageLook::default(), &|_| None).unwrap();
        let body = "<w:p><w:r><w:t xml:space=\"preserve\">We ship in </w:t></w:r><w:commentRangeStart w:id=\"4\"/><w:r><w:rPr><w:b/></w:rPr><w:t>early</w:t></w:r><w:r><w:t xml:space=\"preserve\"> April</w:t></w:r><w:commentRangeEnd w:id=\"4\"/><w:r><w:commentReference w:id=\"4\"/></w:r><w:commentRangeStart w:id=\"5\"/><w:r><w:t>.</w:t></w:r><w:commentRangeEnd w:id=\"5\"/></w:p>";
        let read = docx_to_markdown(&with_body(&bytes, body, &[("word/comments.xml", comments)]), "Plan files").unwrap();
        assert_eq!(read.markdown.trim_end(), "We ship in **early** April.");
        assert_eq!(read.comments.len(), 2);
        assert_eq!((read.comments[0].quote.as_str(), read.comments[0].by.as_str()), ("early April", "Priya Shah"));
        assert_eq!((read.comments[1].quote.as_str(), read.comments[1].text.as_str()), (".", "Yes."));
    }

    #[test]
    fn replies_and_resolved_threads_go_to_word_and_come_back() {
        let c = |quote: &str, text: &str, by: &str, reply_to: Option<usize>, resolved: bool| WordComment { quote: quote.to_owned(), text: text.to_owned(), by: by.to_owned(), when_ms: 0, reply_to, resolved };
        let comments = vec![
            c("early April", "Which week?", "Sam", None, false),
            c("early April", "The first.\nI checked.", "Priya Shah", Some(0), false),
            c("ship", "Or launch?", "Ann", None, true),
            c("ship", "Ship is fine.", "Sam", Some(2), true),
        ];
        let md = "We ship in early April.";
        let bytes = markdown_to_docx_with(md, "Plan", &PageLook::default(), &|_| None, &comments).unwrap();
        let doc = read_part(&bytes, "word/document.xml");
        // A reply sits around the same words as the comment it answers.
        assert!(doc.contains("<w:commentRangeStart w:id=\"1\"/><w:commentRangeStart w:id=\"2\"/><w:r><w:t xml:space=\"preserve\">early April</w:t></w:r><w:commentRangeEnd w:id=\"1\"/><w:r><w:commentReference w:id=\"1\"/></w:r><w:commentRangeEnd w:id=\"2\"/>"), "{doc}");
        let said = read_part(&bytes, "word/comments.xml");
        assert!(said.contains("<w:p><w:r><w:t xml:space=\"preserve\">The first.</w:t></w:r></w:p><w:p w14:paraId=\"0C000002\">"), "{said}");
        let threads = read_part(&bytes, "word/commentsExtended.xml");
        assert!(threads.contains("<w15:commentEx w15:paraId=\"0C000001\" w15:done=\"0\"/><w15:commentEx w15:paraId=\"0C000002\" w15:paraIdParent=\"0C000001\" w15:done=\"0\"/>"), "{threads}");
        assert!(threads.contains("<w15:commentEx w15:paraId=\"0C000004\" w15:paraIdParent=\"0C000003\" w15:done=\"1\"/>"), "{threads}");
        assert!(read_part(&bytes, "[Content_Types].xml").contains("/word/commentsExtended.xml") && read_part(&bytes, "word/_rels/document.xml.rels").contains("commentsExtended.xml"));
        // Back in, in the document's order: the thread about "ship" first, each reply under its comment.
        let read = docx_to_markdown(&bytes, "Plan files").unwrap();
        let got: Vec<(&str, &str, Option<usize>, bool)> = read.comments.iter().map(|c| (c.quote.as_str(), c.text.as_str(), c.reply_to, c.resolved)).collect();
        assert_eq!(got, vec![("ship", "Or launch?", None, true), ("ship", "Ship is fine.", Some(0), true), ("early April", "Which week?", None, false), ("early April", "The first.\nI checked.", Some(2), false)]);
        // Word's own shape: lower-case ids, a reply with no words marked, and a part with no "done".
        let word_said = "<w:comments xmlns:w=\"x\" xmlns:w14=\"y\"><w:comment w:id=\"0\" w:author=\"Sam\"><w:p w14:paraId=\"1a2b3c4d\"><w:r><w:t>Sure?</w:t></w:r></w:p></w:comment><w:comment w:id=\"1\" w:author=\"Ann\"><w:p w14:paraId=\"00000001\"><w:r><w:t>Yes,</w:t></w:r></w:p><w:p w14:paraId=\"1A2B3C4E\"><w:r><w:t>sure.</w:t></w:r></w:p></w:comment></w:comments>";
        let word_threads = "<w15:commentsEx xmlns:w15=\"z\"><w15:commentEx w15:paraId=\"1A2B3C4D\" w15:done=\"1\"/><w15:commentEx w15:paraId=\"1A2B3C4E\" w15:paraIdParent=\"1A2B3C4D\"/></w15:commentsEx>";
        let body = "<w:p><w:commentRangeStart w:id=\"0\"/><w:r><w:t>Done</w:t></w:r><w:commentRangeEnd w:id=\"0\"/><w:r><w:commentReference w:id=\"0\"/></w:r><w:r><w:commentReference w:id=\"1\"/></w:r></w:p>";
        let plain = markdown_to_docx("# Plan", "Plan", &PageLook::default(), &|_| None).unwrap();
        let read = docx_to_markdown(&with_body(&plain, body, &[("word/comments.xml", word_said), ("word/commentsExtended.xml", word_threads)]), "Plan files").unwrap();
        assert_eq!(read.comments[1], WordComment { quote: "Done".to_owned(), text: "Yes,\nsure.".to_owned(), by: "Ann".to_owned(), when_ms: 0, reply_to: Some(0), resolved: true });
        assert!(read.comments[0].resolved && read.comments[0].reply_to.is_none());
    }

    #[test]
    fn comments_go_to_word_around_their_words_and_come_back_the_same() {
        let c = |quote: &str, text: &str, by: &str, when_ms: u64| WordComment { quote: quote.to_owned(), text: text.to_owned(), by: by.to_owned(), when_ms, reply_to: None, resolved: false };
        let comments = vec![
            // Inside one run, across two runs with different marks, on a link's words, and words that are gone.
            c("ship", "Or launch?", "Priya Shah", 1_796_119_200_000),
            c("early April", "Which week?\nBefore the 10th?", "Sam", 0),
            c("the plan", "Link the new one.", "You", 1_796_119_260_000),
            c("words no longer here", "Still worth a look.", "Ann", 0),
        ];
        let md = "# Plan\n\nWe ship in **early** April, see [the plan](https://example.com/plan) & more.";
        let bytes = markdown_to_docx_with(md, "Plan", &PageLook::default(), &|_| None, &comments).unwrap();
        let doc = read_part(&bytes, "word/document.xml");
        assert!(doc.contains("<w:t xml:space=\"preserve\">We </w:t></w:r><w:commentRangeStart w:id=\"1\"/><w:r><w:t xml:space=\"preserve\">ship</w:t></w:r><w:commentRangeEnd w:id=\"1\"/><w:r><w:commentReference w:id=\"1\"/></w:r><w:r><w:t xml:space=\"preserve\"> in </w:t></w:r>"), "{doc}");
        assert!(doc.contains("<w:commentRangeStart w:id=\"2\"/><w:r><w:rPr><w:b/></w:rPr><w:t xml:space=\"preserve\">early</w:t></w:r>"), "{doc}");
        assert!(doc.contains("<w:t xml:space=\"preserve\"> April</w:t></w:r><w:commentRangeEnd w:id=\"2\"/>"), "{doc}");
        assert!(doc.contains("<w:hyperlink r:id=\"rId7\"><w:commentRangeStart w:id=\"3\"/>") || doc.contains("\"><w:commentRangeStart w:id=\"3\"/><w:r><w:rPr><w:rStyle w:val=\"Hyperlink\"/></w:rPr>"), "{doc}");
        // The one whose words are gone keeps its mark at the end of the last paragraph.
        assert!(doc.contains("<w:r><w:commentReference w:id=\"4\"/></w:r></w:p><w:sectPr"), "{doc}");
        let part = read_part(&bytes, "word/comments.xml");
        assert!(part.contains("<w:comment w:id=\"1\" w:author=\"Priya Shah\" w:date=\"2026-12-01T10:00:00Z\" w:initials=\"PS\">"), "{part}");
        assert!(read_part(&bytes, "[Content_Types].xml").contains("/word/comments.xml") && read_part(&bytes, "word/_rels/document.xml.rels").contains("comments.xml"));
        // Back in: the same words, in the document's order; the lost one comes back about no words in particular.
        let read = docx_to_markdown(&bytes, "Plan files").unwrap();
        assert_eq!(read.markdown.trim_end(), md.replace(" & ", " & "));
        assert_eq!(read.comments[..3], comments[..3]);
        assert_eq!((read.comments[3].quote.as_str(), read.comments[3].text.as_str()), ("", "Still worth a look."));
        // No comments, no part.
        let plain = markdown_to_docx(md, "Plan", &PageLook::default(), &|_| None).unwrap();
        assert!(!read_part(&plain, "[Content_Types].xml").contains("comments"));
        assert_eq!(iso_of(86_401_000), "1970-01-02T00:00:01Z");
    }

    #[test]
    fn centred_right_and_justified_paragraphs_go_to_word_and_come_back() {
        let md = "<!-- align: center -->\n# Offsite plan\n\n<!-- align: center -->\n**Lisbon**, 13 to 15 May\n\nLeft as ever.\n\n<!-- align: right -->\nAna Sousa\n\n<!-- align: justify -->\nA long paragraph, set to both edges,\nwritten over two lines.\n\n```\n<!-- align: center -->\ncode stays code\n```\n";
        let docx = markdown_to_docx(md, "Plan", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:pPr><w:pStyle w:val=\"Heading1\"/><w:jc w:val=\"center\"/></w:pPr><w:r><w:t xml:space=\"preserve\">Offsite plan</w:t>"), "{doc}");
        assert!(doc.contains("<w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:r><w:rPr><w:b/>"), "{doc}");
        assert!(doc.contains("<w:p><w:r><w:t xml:space=\"preserve\">Left as ever.</w:t></w:r></w:p>"), "{doc}");
        assert!(doc.contains("<w:jc w:val=\"right\"/></w:pPr><w:r><w:t xml:space=\"preserve\">Ana Sousa</w:t>"), "{doc}");
        assert!(doc.contains("<w:jc w:val=\"both\"/>") && doc.contains("written over two lines.</w:t>"), "{doc}");
        // No comment and no mark is left in the words, and code is as it was typed.
        assert_eq!(doc.matches("align:").count(), 1, "{doc}");
        assert!(doc.contains("&lt;!-- align: center --&gt;") && !doc.contains(ALIGN_MARK), "{doc}");
        let back = docx_to_markdown(&docx, "Plan files").unwrap().markdown;
        assert_eq!(back, "<!-- align: center -->\n# Offsite plan\n\n<!-- align: center -->\n**Lisbon**, 13 to 15 May\n\nLeft as ever.\n\n<!-- align: right -->\nAna Sousa\n\n<!-- align: justify -->\nA long paragraph, set to both edges, written over two lines.\n\n```\n<!-- align: center -->\ncode stays code\n```\n");
    }

    #[test]
    fn footnotes_go_to_word_at_the_foot_of_the_page_and_come_back() {
        let md = "The bridge opened in 1932[^1] and was widened later[^w].\n\nIt carries **eight** lanes[^1].\n\n[^1]: Harbour Trust, *History*, p. 4.\n[^w]: Council minutes & notes, 1988.\n";
        let docx = markdown_to_docx(md, "Bridge", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:footnoteReference w:id=\"1\"/>") && doc.contains("<w:footnoteReference w:id=\"2\"/>"), "{doc}");
        assert!(!doc.contains("Harbour Trust"), "the footnote's words are not in the text: {doc}");
        let notes = read_part(&docx, "word/footnotes.xml");
        assert!(notes.contains("w:type=\"separator\" w:id=\"-1\""), "{notes}");
        assert!(notes.contains("<w:footnote w:id=\"1\"><w:p><w:pPr><w:pStyle w:val=\"FootnoteText\"/></w:pPr><w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteRef/>"), "{notes}");
        assert!(notes.contains(">History</w:t>") && notes.contains("Council minutes &amp; notes, 1988."), "{notes}");
        assert!(read_part(&docx, "[Content_Types].xml").contains("/word/footnotes.xml"));
        assert!(read_part(&docx, "word/_rels/document.xml.rels").contains("footnotes.xml"));
        assert!(read_part(&docx, "word/settings.xml").contains("<w:footnotePr>"));
        let back = docx_to_markdown(&docx, "B files").unwrap();
        assert_eq!(back.markdown, "The bridge opened in 1932[^1] and was widened later[^2].\n\nIt carries **eight** lanes[^1].\n\n[^1]: Harbour Trust, History, p. 4.\n\n[^2]: Council minutes & notes, 1988.\n");
        // A document with none has no footnotes part.
        let plain = markdown_to_docx("Hi [^x] there\n", "Hi", &PageLook::default(), &|_| None).unwrap();
        assert!(!read_part(&plain, "[Content_Types].xml").contains("footnotes"));
    }

    #[test]
    fn equations_go_to_word_as_its_maths_and_come_back_as_latex() {
        let md = "Energy is $E = mc^2$ and costs $5 or $6.\n\n$$\n\\frac{a}{b} < 1\n$$\n\nAfter.\n";
        let docx = markdown_to_docx(md, "Maths", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<m:sSup><m:e><m:r><m:t xml:space=\"preserve\">c</m:t></m:r></m:e><m:sup><m:r><m:t xml:space=\"preserve\">2</m:t></m:r></m:sup></m:sSup>"), "{doc}");
        assert!(doc.contains("<m:oMathPara><m:oMath><m:f><m:num>"), "{doc}");
        assert_eq!(doc.matches("<m:oMath>").count(), 2, "money is not maths: {doc}");
        let back = docx_to_markdown(&docx, "M files").unwrap();
        assert_eq!(back.markdown, "Energy is $E=mc^2$ and costs $5 or $6.\n\n$$\n\\frac{a}{b}<1\n$$\n\nAfter.\n");
    }

    #[test]
    fn captions_go_to_word_numbered_by_word_and_come_back() {
        let md = "![Team](team.png)\n\n<!-- caption -->\nFigure 1: The team, *Lisbon*\n\n<!-- caption -->\nTable 1: Costs\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nFigure 2 was taken later.\n";
        let docx = markdown_to_docx(md, "Trip", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:pStyle w:val=\"Caption\"/></w:pPr><w:r><w:t xml:space=\"preserve\">Figure </w:t></w:r><w:fldSimple w:instr=\" SEQ Figure \\* ARABIC \"><w:r><w:t>1</w:t></w:r></w:fldSimple><w:r><w:t xml:space=\"preserve\">: The team, </w:t></w:r>"), "{doc}");
        assert!(doc.contains("w:instr=\" SEQ Table \\* ARABIC \""), "{doc}");
        assert_eq!(doc.matches("w:val=\"Caption\"").count(), 2, "words that only start like a caption stay words: {doc}");
        assert!(read_part(&docx, "word/styles.xml").contains("w:styleId=\"Caption\""));
        let back = docx_to_markdown(&docx, "T files").unwrap().markdown;
        assert!(back.contains("<!-- caption -->\nFigure 1: The team, *Lisbon*\n\n<!-- caption -->\nTable 1: Costs\n"), "{back}");
        assert!(back.contains("\n\nFigure 2 was taken later.\n"), "{back}");
    }

    #[test]
    fn a_watermark_goes_behind_every_page_in_word_and_comes_back() {
        let md = "# Plan\n\nHi\n\n<!-- watermark: DRAFT & private -->\n";
        let docx = markdown_to_docx(md, "Plan", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:headerReference w:type=\"default\" r:id=\"rId3\"/>") && !doc.contains("watermark"), "{doc}");
        let header = read_part(&docx, "word/header1.xml");
        assert!(header.contains("xmlns:v=\"urn:schemas-microsoft-com:vml\"") && header.contains("string=\"DRAFT &amp; private\"") && header.contains("rotation:315"), "{header}");
        // A4 less two inches: about 451 points wide.
        assert!(header.contains("width:451pt"), "{header}");
        assert_eq!(docx_to_markdown(&docx, "P files").unwrap().markdown, md);
        // On a title page with no number, the watermark still goes behind it (a first-page header of its own).
        let look = PageLook { numbers: Numbers::Bottom, skip_first: true, ..PageLook::default() };
        let titled = markdown_to_docx(md, "Plan", &look, &|_| None).unwrap();
        let doc = read_part(&titled, "word/document.xml");
        assert!(doc.contains("<w:headerReference w:type=\"first\" r:id=\"rIdMark\"/>") && doc.contains("<w:titlePg/>"), "{doc}");
        assert!(read_part(&titled, "word/header-first.xml").contains("DRAFT &amp; private"));
        assert!(read_part(&titled, "[Content_Types].xml").contains("/word/header-first.xml"));
        assert!(!read_part(&titled, "word/footer1.xml").contains("DRAFT"));
        // None: no header at all.
        let plain = markdown_to_docx("# Plan\n", "Plan", &PageLook::default(), &|_| None).unwrap();
        assert!(!read_part(&plain, "word/document.xml").contains("headerReference"));
    }

    #[test]
    fn the_page_setup_goes_to_word_with_page_numbers_and_the_title_at_the_top() {
        let plain = markdown_to_docx("Hi\n", "Trip", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&plain, "word/document.xml");
        assert!(doc.contains("<w:pgSz w:w=\"11906\" w:h=\"16838\"/>") && !doc.contains("footerReference"), "{doc}");
        assert!(zip::ZipArchive::new(Cursor::new(plain.as_slice())).unwrap().by_name("word/footer1.xml").is_err());

        let look = PageLook::from_json(&serde_json::json!({ "paper": "letter", "orientation": "landscape", "margins": "narrow", "numbers": "corner", "title": true, "skipFirst": true }));
        assert_eq!(look, PageLook { letter: true, landscape: true, side: 0.5, top: 0.5, numbers: Numbers::Corner, title_on_top: true, skip_first: true, drawn: HashMap::new() });
        let docx = markdown_to_docx("Hi\n", "Trip & plan", &look, &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:pgSz w:w=\"15840\" w:h=\"12240\" w:orient=\"landscape\"/>"), "{doc}");
        assert!(doc.contains("<w:pgMar w:top=\"720\" w:right=\"720\" w:bottom=\"720\" w:left=\"720\""), "{doc}");
        assert!(doc.contains("<w:headerReference w:type=\"default\" r:id=\"rId3\"/><w:footerReference w:type=\"default\" r:id=\"rId4\"/>") && doc.contains("<w:titlePg/>"), "{doc}");
        let footer = read_part(&docx, "word/footer1.xml");
        assert!(footer.contains("<w:jc w:val=\"right\"/>") && footer.contains(" PAGE "), "{footer}");
        assert!(read_part(&docx, "word/header1.xml").contains(">Trip &amp; plan</w:t>"));
        let rels = read_part(&docx, "word/_rels/document.xml.rels");
        assert!(rels.contains("Target=\"header1.xml\"") && rels.contains("Target=\"footer1.xml\""));
        assert!(read_part(&docx, "[Content_Types].xml").contains("/word/footer1.xml"));
        // Read back, the header and footer are left behind (the title is the document's own heading).
        assert_eq!(docx_to_markdown(&docx, "T files").unwrap().markdown, "Hi\n");
    }

    #[test]
    fn list_labels_read_and_write_their_comment_line() {
        let labels = ListLabel::parse_line("<!-- list: 1. a) (i) -->").unwrap();
        assert_eq!(labels.iter().map(|l| l.fmt).collect::<Vec<_>>(), ["decimal", "lowerLetter", "lowerRoman"]);
        assert_eq!(labels[2].level_text(2), "(%3)");
        assert_eq!(ListLabel::line(&labels).unwrap(), "<!-- list: 1. a) (i) -->");
        assert_eq!(ListLabel::line(&[ListLabel::plain(), ListLabel::plain()]), None, "Docs' own 1. needs no line");
        assert!(ListLabel::parse_line("<!-- list: 1. <b> -->").is_none(), "only counting marks");
        assert_eq!(ListLabel::from_word("upperRoman", "%1.", 0).unwrap().token(), "I.");
        assert_eq!(ListLabel::from_word("decimal", "%1.%2.", 1).unwrap().token(), "1.", "only this level's number");
        assert_eq!(ListLabel::from_word("ordinal", "%1", 0).unwrap().token(), "1", "a style Docs cannot show counts 1, 2, 3");
        assert!(ListLabel::from_word("bullet", "\u{2022}", 0).is_none());
    }

    #[test]
    fn a_list_keeps_its_own_numbering_through_word() {
        let md = "<!-- list: 1) a. i. -->\n4. four\n5. five\n   1. inside\n   2. again\n\nBetween.\n\n- dot\n";
        let docx = markdown_to_docx(md, "Steps", &PageLook::default(), &|_| None).unwrap();
        let numbering = read_part(&docx, "word/numbering.xml");
        assert!(numbering.contains("<w:abstractNum w:abstractNumId=\"2\">"), "{numbering}");
        assert!(numbering.contains("<w:numFmt w:val=\"decimal\"/><w:lvlText w:val=\"%1)\"/>"), "{numbering}");
        assert!(numbering.contains("<w:numFmt w:val=\"lowerLetter\"/><w:lvlText w:val=\"%2.\"/>"), "{numbering}");
        assert!(numbering.contains("<w:num w:numId=\"1\"><w:abstractNumId w:val=\"2\"/><w:lvlOverride w:ilvl=\"0\"><w:startOverride w:val=\"4\"/>"), "starts at 4: {numbering}");
        assert!(numbering.contains("<w:num w:numId=\"2\"><w:abstractNumId w:val=\"3\"/><w:lvlOverride w:ilvl=\"1\"><w:startOverride w:val=\"1\"/>"), "the list inside counts by the same labels: {numbering}");
        let back = docx_to_markdown(&docx, "Imported files").unwrap();
        assert_eq!(back.markdown, "<!-- list: 1) a. i. -->\n4. four\n5. five\n   1. inside\n   2. again\n\nBetween.\n\n- dot\n");
    }

    #[test]
    fn table_fills_and_lines_read_and_write_their_comment_line() {
        let look = TableLook::parse("<!-- table: style X; fills 1f4e79 - F2F2F2 - -; borders rows -->").unwrap();
        assert_eq!(look.fills, vec![Some([0x1F, 0x4E, 0x79]), None, Some([0xF2, 0xF2, 0xF2])]);
        assert_eq!(look.borders, Some("rows"));
        assert_eq!(look.line().unwrap(), "<!-- table: style X; fills 1F4E79 - F2F2F2; borders rows -->");
        assert_eq!(TableLook::parse("<!-- table: borders sideways -->"), None);
    }

    #[test]
    fn table_fills_and_lines_go_to_word_and_back() {
        let md = "<!-- table: fills 1F4E79 - EDF2F9; borders rows -->\n| Region | Sales |\n| --- | --- |\n| North | 40 |\n| South | 55 |\n";
        let docx = markdown_to_docx(md, "Sales", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"auto\"/><w:left w:val=\"nil\"/>"), "{doc}");
        assert_eq!(doc.matches("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"1F4E79\"/>").count(), 2, "the header row's two cells: {doc}");
        assert_eq!(doc.matches("w:fill=\"EDF2F9\"").count(), 2, "{doc}");
        let back = docx_to_markdown(&docx, "Imported files").unwrap();
        assert_eq!(back.markdown, md);
    }

    #[test]
    fn a_word_table_keeps_its_row_shading_and_lines() {
        const W: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
        let cell = |t: &str, fill: Option<&str>| format!("<w:tc><w:tcPr><w:tcW w:w=\"4680\" w:type=\"dxa\"/>{}</w:tcPr><w:p><w:r><w:t>{t}</w:t></w:r></w:p></w:tc>", fill.map_or_else(String::new, |f| format!("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{f}\"/>")));
        // The header shaded, the first row shaded in one cell only, the last shaded alike; lines outside only.
        let rows = [cell("Item", Some("D9E2F3")) + &cell("Cost", Some("D9E2F3")), cell("Chairs", Some("FFF2CC")) + &cell("400", None), cell("Desks", Some("auto")) + &cell("900", Some("auto")), cell("Total", Some("E2EFD9")) + &cell("1300", Some("E2EFD9"))];
        let rows: String = rows.iter().map(|r| format!("<w:tr>{r}</w:tr>")).collect();
        let lines = "<w:tblBorders><w:top w:val=\"single\" w:sz=\"8\"/><w:left w:val=\"single\" w:sz=\"8\"/><w:bottom w:val=\"single\" w:sz=\"8\"/><w:right w:val=\"single\" w:sz=\"8\"/><w:insideH w:val=\"none\"/><w:insideV w:val=\"nil\"/></w:tblBorders>";
        let document = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document {W}><w:body><w:tbl><w:tblPr><w:tblStyle w:val=\"TableGrid\"/>{lines}<w:shd w:val=\"clear\" w:fill=\"FF0000\"/></w:tblPr><w:tblGrid><w:gridCol w:w=\"4680\"/><w:gridCol w:w=\"4680\"/></w:tblGrid>{rows}</w:tbl><w:sectPr/></w:body></w:document>");
        let docx = zip_of(&[("word/document.xml", document.as_bytes())]);
        let back = docx_to_markdown(&docx, "Imported files").unwrap();
        assert_eq!(back.markdown, "<!-- table: fills D9E2F3 - - E2EFD9; borders outside -->\n| Item | Cost |\n| --- | --- |\n| Chairs | 400 |\n| Desks | 900 |\n| Total | 1300 |\n");
    }

    #[test]
    fn section_breaks_read_and_write_their_comment_line() {
        assert_eq!(SectionBreak::parse_line("<!-- section break -->"), Some(SectionBreak { columns: 1, ..SectionBreak::default() }));
        let b = SectionBreak::parse_line("<!-- section break: Continuous; landscape; 2 columns; sideways -->").unwrap();
        assert_eq!(b, SectionBreak { start: SectionStart::Continuous, landscape: Some(true), columns: 2 });
        assert_eq!(b.line(), "<!-- section break: continuous; landscape; 2 columns -->");
        assert_eq!(SectionBreak::parse_line("<!-- section break: 9 columns -->").unwrap().columns, 4);
        assert_eq!(SectionBreak::parse_line("<!-- page break -->"), None);
        assert_eq!(SectionBreak::parse_line("<!-- section breaks -->"), None);
    }

    #[test]
    fn section_breaks_go_to_word_and_back() {
        let md = "Upright.\n\n<!-- section break: landscape -->\n\nA wide table goes here.\n\n<!-- section break: continuous; 2 columns -->\n\nTwo columns.\n\n<!-- section break -->\n\nUpright again.\n";
        let docx = markdown_to_docx(md, "Report", &PageLook::default(), &|_| None).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        let sects: Vec<&str> = doc.split("<w:sectPr>").skip(1).map(|s| &s[..s.find("</w:sectPr>").unwrap()]).collect();
        assert_eq!(sects.len(), 4, "{doc}");
        // Each break's paragraph holds the section it ends; the body's own is the last.
        assert!(sects[0].contains("<w:pgSz w:w=\"11906\" w:h=\"16838\"/>") && !sects[0].contains("w:type"), "{}", sects[0]);
        assert!(sects[1].contains("<w:pgSz w:w=\"16838\" w:h=\"11906\" w:orient=\"landscape\"/>"), "{}", sects[1]);
        assert!(sects[2].contains("<w:type w:val=\"continuous\"/>") && sects[2].contains("<w:cols w:num=\"2\" w:space=\"708\"/>"), "{}", sects[2]);
        assert!(sects[3].contains("<w:pgSz w:w=\"11906\" w:h=\"16838\"/>") && !sects[3].contains("w:cols"), "{}", sects[3]);
        assert!(doc.contains("<w:p><w:pPr><w:sectPr>"), "{doc}");
        let back = docx_to_markdown(&docx, "Imported files").unwrap();
        assert_eq!(back.markdown, md);
    }

    #[test]
    fn a_landscape_page_keeps_upright_sections_when_its_look_is_kept() {
        // A Word file whose own page is upright, with a landscape section last.
        const W: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
        let document = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document {W}><w:body><w:p><w:r><w:t>Letter.</w:t></w:r></w:p><w:p><w:pPr><w:sectPr><w:pgSz w:w=\"12240\" w:h=\"15840\"/><w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\" w:header=\"720\" w:footer=\"720\" w:gutter=\"0\"/></w:sectPr></w:pPr></w:p><w:p><w:r><w:t>Wide.</w:t></w:r></w:p><w:sectPr><w:type w:val=\"oddPage\"/><w:pgSz w:w=\"15840\" w:h=\"12240\" w:orient=\"landscape\"/><w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\" w:header=\"720\" w:footer=\"720\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>");
        let docx = zip_of(&[("word/document.xml", document.as_bytes()), ("word/_rels/document.xml.rels", b"<?xml version=\"1.0\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"></Relationships>")]);
        let back = docx_to_markdown(&docx, "Imported files").unwrap();
        assert_eq!(back.markdown, "Letter.\n\n<!-- section break: odd page; landscape -->\n\nWide.\n");
        let kept = read_look(&keep_look(&docx).unwrap()).unwrap();
        let sect = kept.sect.clone().unwrap();
        assert!(sect.contains("<w:pgSz w:w=\"12240\" w:h=\"15840\"/>") && !sect.contains("w:type"), "the page's own is the first section's: {sect}");
        let out = read_part(&markdown_to_docx_keeping(&back.markdown, "Wide", &PageLook::default(), &|_| None, &[], Some(&kept)).unwrap(), "word/document.xml");
        assert!(out.contains("<w:p><w:pPr><w:sectPr><w:pgSz w:w=\"12240\" w:h=\"15840\"/>"), "{out}");
        assert!(out.contains("<w:sectPr><w:type w:val=\"oddPage\"/><w:pgSz w:w=\"15840\" w:h=\"12240\" w:orient=\"landscape\"/>"), "{out}");
    }

    #[test]
    fn a_word_list_goes_on_counting_after_a_paragraph_and_keeps_its_letters() {
        // Word's own shape: one numbering, a paragraph between its items, and a style that numbers its paragraphs.
        let numbering = r#"<w:numbering xmlns:w="w"><w:abstractNum w:abstractNumId="7"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerRoman"/><w:lvlText w:val="(%2)"/></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="7"/></w:num><w:num w:numId="6"><w:abstractNumId w:val="7"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="10"/></w:lvlOverride></w:num></w:numbering>"#;
        let styles = r#"<w:styles xmlns:w="w"><w:style w:type="paragraph" w:styleId="ListNumber"><w:name w:val="List Number"/><w:pPr><w:numPr><w:numId w:val="6"/></w:numPr></w:pPr></w:style></w:styles>"#;
        let item = |num: u32, level: u32, t: &str| format!(r#"<w:p><w:pPr><w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="{num}"/></w:numPr></w:pPr><w:r><w:t>{t}</w:t></w:r></w:p>"#);
        let body = [
            item(5, 0, "Alpha"),
            item(5, 1, "Inner"),
            r#"<w:p><w:r><w:t>Said between.</w:t></w:r></w:p>"#.to_owned(),
            item(5, 0, "Beta"),
            r#"<w:p><w:pPr><w:pStyle w:val="ListNumber"/></w:pPr><w:r><w:t>Styled</w:t></w:r></w:p>"#.to_owned(),
        ]
        .concat();
        let document = format!(r#"<w:document xmlns:w="w"><w:body>{body}</w:body></w:document>"#);
        let docx = zip_of(&[("word/document.xml", document.as_bytes()), ("word/numbering.xml", numbering.as_bytes()), ("word/styles.xml", styles.as_bytes())]);
        let back = docx_to_markdown(&docx, "Imported files").unwrap();
        assert_eq!(back.markdown, "<!-- list: A. (i) -->\n1. Alpha\n   1. Inner\n\nSaid between.\n\n<!-- list: A. (i) -->\n2. Beta\n\n<!-- list: A. (i) -->\n10. Styled\n");
    }
}
