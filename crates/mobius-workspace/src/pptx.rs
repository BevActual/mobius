//! PowerPoint decks (.pptx) to and from Slides' own decks (Markdown, slides-format.ts in the window), so a deck goes
//! to someone on PowerPoint or Keynote and a PowerPoint file opens in Slides.
//!
//! Out: the window sends each slide as drawn (its colours worked out from the deck's theme),
//! and every slide becomes one PowerPoint slide: its words in one text box, its picture, its boxes and shapes, its
//! presenter notes, whether it is skipped and how it moves on. A chart goes as PowerPoint's own (pptx_chart.rs).
//!
//! In: each slide's title, its body text as bullets, other text boxes as Slides boxes (kept where they were, with their
//! text colour and size), rectangles, ellipses and lines as Slides shapes with their colours (the file's theme
//! colours worked out), tables, charts, clips, its first picture, its notes and whether it is hidden. A slide's background
//! (its own, its layout's or its master's) picks the nearest palette and slide style, the file's fonts pick the
//! deck's, and how a slide moves on is kept. Other animations and SmartArt are left behind.
use std::collections::HashMap;
use std::io::{Cursor, Write};

use crate::docx_picture::{crop_from_json, crop_of, src_rect};
use quick_xml::events::Event as XmlEvent;
use quick_xml::reader::Reader;
use serde_json::Value;

use crate::docx::{attr, esc, local, part, picture_size};
use crate::pptx_chart::{chart_parts, read_chart, ChartLook};

pub const MAX_PPTX: usize = 100 * 1024 * 1024;
const MAX_UNPACKED: u64 = 400 * 1024 * 1024;
const MAX_SLIDES: usize = 500;
/// Pictures a deck brings in, and boxes a slide holds, at most.
const MAX_PICTURES: usize = 500;
const MAX_BOXES: usize = 60;
/// What Slides calls a picture in a box of its own in the file, apart from the slide's own picture ("Picture 3").
const PICTURE_BOX: &str = "Picture box";
/// 16:9 at 13.333 by 7.5 inches, PowerPoint's own widescreen, in EMU.
const SLIDE_W: i64 = 12_192_000;
const SLIDE_H: i64 = 6_858_000;
/// The slide's body text size: 1.5% of its width, as slides.css draws it (14.4 pt on a 13.333 inch slide).
const EM_PT: f64 = 14.4;
/// A chart's words: 22 of the slide's 1600 units (Slides.tsx `SlideChart`), on a slide 960 pt wide.
const CHART_PT: f64 = 13.2;
const CHART_URI: &str = "http://schemas.openxmlformats.org/drawingml/2006/chart";

fn hex(v: &Value) -> Option<String> {
    let s = v.as_str()?.trim();
    let h = s.strip_prefix('#')?;
    (h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit())).then(|| h.to_uppercase())
}
fn text_of(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or_default().to_owned()
}
fn num(v: &Value, key: &str, or: f64) -> f64 {
    v.get(key).and_then(Value::as_f64).filter(|n| n.is_finite()).unwrap_or(or)
}
/// Percent of the slide's width or height, in EMU.
fn emu_x(pct: f64) -> i64 {
    (pct / 100.0 * SLIDE_W as f64).round() as i64
}
fn emu_y(pct: f64) -> i64 {
    (pct / 100.0 * SLIDE_H as f64).round() as i64
}
fn pt100(pt: f64) -> i64 {
    (pt * 100.0).round().clamp(100.0, 400_000.0) as i64
}

/// Words as runs, each bold or italic or plain, from Markdown marks (`**bold**`, `*italic*`), by the rules
/// `apps/desktop/src/apps/slides/slides-marks.ts` reads them: a mark opens only before a letter that is not a space and closes
/// only after one, and a mark left open at the end is only its stars.
pub fn word_runs(text: &str) -> Vec<(String, bool, bool)> {
    // Pieces: plain words, or a mark (bold or not) that opens or closes.
    let mut pieces: Vec<(String, Option<(bool, bool)>)> = Vec::new();
    let (mut open_b, mut open_i): (Option<usize>, Option<usize>) = (None, None);
    let chars: Vec<char> = text.chars().collect();
    let mut plain = String::new();
    let mut at = 0;
    let space = |c: Option<&char>| c.is_none_or(|c| c.is_whitespace());
    while at < chars.len() {
        if chars[at] != '*' {
            plain.push(chars[at]);
            at += 1;
            continue;
        }
        let bold = chars.get(at + 1) == Some(&'*');
        let len = if bold { 2 } else { 1 };
        let before = at.checked_sub(1).and_then(|i| chars.get(i));
        let after = chars.get(at + len);
        let open = if bold { &mut open_b } else { &mut open_i };
        if open.is_some() && !space(before) {
            pieces.push((std::mem::take(&mut plain), None));
            pieces.push(("*".repeat(len), Some((bold, false))));
            *open = None;
        } else if open.is_none() && !space(after) {
            pieces.push((std::mem::take(&mut plain), None));
            *open = Some(pieces.len());
            pieces.push(("*".repeat(len), Some((bold, true))));
        } else {
            plain.push_str(&"*".repeat(len));
        }
        at += len;
    }
    pieces.push((plain, None));
    for left in [open_b, open_i].into_iter().flatten() {
        pieces[left].1 = None;
    }
    let mut runs: Vec<(String, bool, bool)> = Vec::new();
    let (mut b, mut i) = (false, false);
    for (words, mark) in pieces {
        match mark {
            Some((true, opens)) => b = opens,
            Some((false, opens)) => i = opens,
            None if words.is_empty() => {}
            None => match runs.last_mut() {
                Some(last) if last.1 == b && last.2 == i => last.0.push_str(&words),
                _ => runs.push((words, b, i)),
            },
        }
    }
    runs
}

/// Where a bold or italic run's words start and end while a slide is read (taken out again before they are used).
const BOLD: &str = "\u{2}";
const ITALIC: &str = "\u{3}";

fn unmarked(p: &str) -> String {
    p.replace([BOLD.chars().next().unwrap_or('\u{2}'), ITALIC.chars().next().unwrap_or('\u{3}')], "")
}

/// A paragraph read with BOLD and ITALIC markers round its runs, as words with Markdown marks: each run's spaces go
/// outside its marks, and runs alike are joined.
fn marks_of(p: &str) -> String {
    let mut runs: Vec<(String, bool, bool)> = Vec::new();
    let (mut b, mut i) = (false, false);
    for c in p.chars() {
        match c {
            '\u{2}' => b = !b,
            '\u{3}' => i = !i,
            c => match runs.last_mut() {
                Some(last) if last.1 == b && last.2 == i => last.0.push(c),
                _ => runs.push((c.to_string(), b, i)),
            },
        }
    }
    runs.iter()
        .map(|(words, b, i)| {
            let mark = match (b, i) {
                (true, true) => "***",
                (true, false) => "**",
                (false, true) => "*",
                _ => "",
            };
            let core = words.trim();
            if mark.is_empty() || core.is_empty() {
                return words.clone();
            }
            let lead = &words[..words.len() - words.trim_start().len()];
            let trail = &words[words.trim_end().len()..];
            format!("{lead}{mark}{core}{mark}{trail}")
        })
        .collect()
}

/// Words with their bold and italic marks as PowerPoint runs, in the slide's look.
fn marked_runs(words: &str, pt: f64, colour: &str, font: &str) -> String {
    word_runs(words).iter().map(|(w, b, i)| run_as(w, pt, *b, *i, colour, font, None)).collect()
}

/// A run of words in the slide's look: size in points, its colour (`RRGGBB`), and how much of it shows.
fn run(words: &str, pt: f64, bold: bool, colour: &str, font: &str, alpha: Option<u32>) -> String {
    run_as(words, pt, bold, false, colour, font, alpha)
}

fn run_as(words: &str, pt: f64, bold: bool, italic: bool, colour: &str, font: &str, alpha: Option<u32>) -> String {
    let fill = match alpha {
        Some(a) => format!("<a:solidFill><a:srgbClr val=\"{colour}\"><a:alpha val=\"{a}\"/></a:srgbClr></a:solidFill>"),
        None => format!("<a:solidFill><a:srgbClr val=\"{colour}\"/></a:solidFill>"),
    };
    let font = esc(font);
    format!(
        "<a:r><a:rPr lang=\"en-US\" sz=\"{}\" b=\"{}\"{} dirty=\"0\">{fill}<a:latin typeface=\"{font}\"/><a:cs typeface=\"{font}\"/></a:rPr><a:t>{}</a:t></a:r>",
        pt100(pt),
        u8::from(bold),
        if italic { " i=\"1\"" } else { "" },
        esc(words)
    )
}

struct Shapes {
    xml: String,
    next_id: u32,
}
impl Shapes {
    fn id(&mut self) -> u32 {
        self.next_id += 1;
        self.next_id
    }
}

/// One text box at (x, y, w, h) EMU with these paragraphs, its words in the middle of it top to bottom when `middle`.
fn text_shape(s: &mut Shapes, name: &str, (x, y, w, h): (i64, i64, i64, i64), paragraphs: &str, middle: bool, geometry: Option<(&str, &str)>) {
    placeholder_shape(s, name, (x, y, w, h), paragraphs, middle, geometry, "");
}

/// `text_shape`, as one of PowerPoint's placeholders when `ph` is one (`<p:ph type="title"/>`), so the title shows in
/// PowerPoint's outline and is read out as the slide's title.
fn placeholder_shape(s: &mut Shapes, name: &str, (x, y, w, h): (i64, i64, i64, i64), paragraphs: &str, middle: bool, geometry: Option<(&str, &str)>, ph: &str) -> u32 {
    let id = s.id();
    let (prst, fill) = geometry.unwrap_or(("rect", "<a:noFill/>"));
    let anchor = if middle { "ctr" } else { "t" };
    s.xml.push_str(&format!(
        "<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"{} {id}\"/><p:cNvSpPr txBox=\"{}\"/><p:nvPr>{ph}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"{x}\" y=\"{y}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm><a:prstGeom prst=\"{prst}\"><a:avLst/></a:prstGeom>{fill}<a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap=\"square\" lIns=\"45720\" tIns=\"22860\" rIns=\"45720\" bIns=\"22860\" anchor=\"{anchor}\"><a:normAutofit/></a:bodyPr><a:lstStyle/>{paragraphs}</p:txBody></p:sp>",
        esc(name),
        u8::from(geometry.is_none() && ph.is_empty()),
        w.max(1),
        h.max(1)
    ));
    id
}

/// The `a:srcRect` that crops a picture of `size` pixels to fill a w x h frame, as `object-fit: cover` does.
fn cover_crop(size: Option<(u32, u32)>, w: i64, h: i64) -> String {
    match size {
        Some((pw, ph)) if pw > 0 && ph > 0 && w > 0 && h > 0 => {
            let (pic, frame) = (pw as f64 / ph as f64, w as f64 / h as f64);
            if pic > frame {
                let cut = ((1.0 - frame / pic) / 2.0 * 100_000.0).round() as i64;
                format!("<a:srcRect l=\"{cut}\" r=\"{cut}\"/>")
            } else {
                let cut = ((1.0 - pic / frame) / 2.0 * 100_000.0).round() as i64;
                format!("<a:srcRect t=\"{cut}\" b=\"{cut}\"/>")
            }
        }
        _ => String::new(),
    }
}

/// A picture, `rel` its relationship, filling (x, y, w, h) EMU, with its crop (an `a:srcRect`) when it has one.
fn picture_shape(s: &mut Shapes, rel: &str, (x, y, w, h): (i64, i64, i64, i64), crop: String) {
    let id = s.id();
    s.xml.push_str(&format!(
        "<p:pic><p:nvPicPr><p:cNvPr id=\"{id}\" name=\"Picture {id}\"/><p:cNvPicPr><a:picLocks noChangeAspect=\"1\"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed=\"{rel}\"/>{crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x=\"{x}\" y=\"{y}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></p:spPr></p:pic>",
        w.max(1),
        h.max(1)
    ));
}

/// The file kind a clip goes into PowerPoint as, from its link: MP4 (and M4V, which is MP4) or QuickTime. WebM
/// and others PowerPoint does not play everywhere, so they go as their picture.
fn video_ext(link: &str) -> Option<&'static str> {
    match link.rsplit_once('.')?.1.to_ascii_lowercase().as_str() {
        "mp4" | "m4v" => Some("mp4"),
        "mov" => Some("mov"),
        _ => None,
    }
}

/// A clip as PowerPoint keeps one: a picture (its poster frame) that links the video and embeds the media, playing
/// when clicked. Gives the shape's id.
fn video_shape(s: &mut Shapes, poster: &str, embed: &str, link: &str, (x, y, w, h): (i64, i64, i64, i64)) -> u32 {
    let id = s.id();
    s.xml.push_str(&format!(
        "<p:pic><p:nvPicPr><p:cNvPr id=\"{id}\" name=\"Video {id}\"><a:hlinkClick r:id=\"\" action=\"ppaction://media\"/></p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect=\"1\"/></p:cNvPicPr><p:nvPr><a:videoFile r:link=\"{link}\"/><p:extLst><p:ext uri=\"{{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}}\"><p14:media xmlns:p14=\"http://schemas.microsoft.com/office/powerpoint/2010/main\" r:embed=\"{embed}\"/></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed=\"{poster}\"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x=\"{x}\" y=\"{y}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></p:spPr></p:pic>",
        w.max(1),
        h.max(1)
    ));
    id
}

/// A slide's timing: each clip waits to be clicked, as PowerPoint sets a clip put in by hand; and on a slide that
/// builds, `build` (the body's shape id and how many bullets lead it) brings each bullet in with a fade on a click,
/// as Slides' Play does, with the body in the build list so PowerPoint shows it as "By paragraph".
fn slide_timing(clips: &[u32], build: Option<(u32, usize)>) -> String {
    let build = build.filter(|b| b.1 > 0);
    if clips.is_empty() && build.is_none() {
        return String::new();
    }
    let mut next = 1u32;
    let mut id = || {
        next += 1;
        next
    };
    let mut nodes = String::new();
    if let Some((spid, count)) = build {
        let seq = id();
        let mut steps = String::new();
        for k in 0..count {
            let (a, b, c, d, e) = (id(), id(), id(), id(), id());
            let target = format!("<p:tgtEl><p:spTgt spid=\"{spid}\"><p:txEl><p:pRg st=\"{k}\" end=\"{k}\"/></p:txEl></p:spTgt></p:tgtEl>");
            steps.push_str(&format!(
                "<p:par><p:cTn id=\"{a}\" fill=\"hold\"><p:stCondLst><p:cond delay=\"indefinite\"/></p:stCondLst><p:childTnLst><p:par><p:cTn id=\"{b}\" fill=\"hold\"><p:stCondLst><p:cond delay=\"0\"/></p:stCondLst><p:childTnLst><p:par><p:cTn id=\"{c}\" presetID=\"10\" presetClass=\"entr\" presetSubtype=\"0\" fill=\"hold\" grpId=\"0\" nodeType=\"clickEffect\"><p:stCondLst><p:cond delay=\"0\"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id=\"{d}\" dur=\"1\" fill=\"hold\"><p:stCondLst><p:cond delay=\"0\"/></p:stCondLst></p:cTn>{target}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val=\"visible\"/></p:to></p:set><p:animEffect transition=\"in\" filter=\"fade\"><p:cBhvr><p:cTn id=\"{e}\" dur=\"400\"/>{target}</p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>"
            ));
        }
        nodes.push_str(&format!("<p:seq concurrent=\"1\" nextAc=\"seek\"><p:cTn id=\"{seq}\" dur=\"indefinite\" nodeType=\"mainSeq\"><p:childTnLst>{steps}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt=\"onPrev\" delay=\"0\"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt=\"onNext\" delay=\"0\"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>"));
    }
    for spid in clips {
        let n = id();
        nodes.push_str(&format!("<p:video><p:cMediaNode vol=\"80000\"><p:cTn id=\"{n}\" fill=\"hold\" display=\"0\"><p:stCondLst><p:cond delay=\"indefinite\"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid=\"{spid}\"/></p:tgtEl></p:cMediaNode></p:video>"));
    }
    let builds = build.map(|(spid, _)| format!("<p:bldLst><p:bldP spid=\"{spid}\" grpId=\"0\" build=\"p\"/></p:bldLst>")).unwrap_or_default();
    format!("<p:timing><p:tnLst><p:par><p:cTn id=\"1\" dur=\"indefinite\" restart=\"never\" nodeType=\"tmRoot\"><p:childTnLst>{nodes}</p:childTnLst></p:cTn></p:par></p:tnLst>{builds}</p:timing>")
}

/// A Slides table as a PowerPoint table: its columns share the box's width, its rows its height; the header row
/// (when it has one) bold on a tint of the box's fill or the words' colour, hairlines under each row.
fn table_shape(s: &mut Shapes, (x, y, w, h): (i64, i64, i64, i64), b: &Value, ink: &str, font: &str, size: f64) {
    let rows: Vec<Vec<String>> = b
        .pointer("/table/rows")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .take(20)
        .map(|r| r.as_array().into_iter().flatten().take(10).map(|c| c.as_str().unwrap_or_default().to_owned()).collect())
        .collect();
    let width = rows.iter().map(Vec::len).max().unwrap_or(0);
    if width == 0 {
        return;
    }
    let header = b.pointer("/table/header").and_then(Value::as_bool).unwrap_or(true);
    let colour = b.get("color").and_then(hex).unwrap_or_else(|| ink.to_owned());
    let tint = match b.get("fill").and_then(hex) {
        Some(f) => format!("<a:solidFill><a:srgbClr val=\"{f}\"><a:alpha val=\"30000\"/></a:srgbClr></a:solidFill>"),
        None => format!("<a:solidFill><a:srgbClr val=\"{colour}\"><a:alpha val=\"10000\"/></a:srgbClr></a:solidFill>"),
    };
    let pt = 0.9 * EM_PT * size;
    let (col_w, row_h) = (w.max(1) / width as i64, h.max(1) / rows.len() as i64);
    let id = s.id();
    let mut xml = format!(
        "<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id=\"{id}\" name=\"Table {id}\"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp=\"1\"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x=\"{x}\" y=\"{y}\"/><a:ext cx=\"{}\" cy=\"{}\"/></p:xfrm><a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/table\"><a:tbl><a:tblPr firstRow=\"{}\"/><a:tblGrid>",
        col_w * width as i64,
        row_h * rows.len() as i64,
        u8::from(header)
    );
    for _ in 0..width {
        xml.push_str(&format!("<a:gridCol w=\"{col_w}\"/>"));
    }
    xml.push_str("</a:tblGrid>");
    for (r, row) in rows.iter().enumerate() {
        let head = header && r == 0;
        xml.push_str(&format!("<a:tr h=\"{row_h}\">"));
        for c in 0..width {
            let words = row.get(c).map(String::as_str).unwrap_or_default();
            let para = if words.is_empty() { format!("<a:p><a:endParaRPr lang=\"en-US\" sz=\"{}\"/></a:p>", pt100(pt)) } else { format!("<a:p>{}</a:p>", run(words, pt, head, &colour, font, None)) };
            let line = format!("<a:lnB w=\"{}\"><a:solidFill><a:srgbClr val=\"{colour}\"><a:alpha val=\"{}\"/></a:srgbClr></a:solidFill></a:lnB>", if head { 19_050 } else { 9_525 }, if head { 45_000 } else { 22_000 });
            let fill = if head { tint.as_str() } else { "<a:noFill/>" };
            xml.push_str(&format!("<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>{para}</a:txBody><a:tcPr><a:lnL><a:noFill/></a:lnL><a:lnR><a:noFill/></a:lnR><a:lnT><a:noFill/></a:lnT>{line}{fill}</a:tcPr></a:tc>"));
        }
        xml.push_str("</a:tr>");
    }
    xml.push_str("</a:tbl></a:graphicData></a:graphic></p:graphicFrame>");
    s.xml.push_str(&xml);
}

fn media_ext(bytes: &[u8]) -> Option<&'static str> {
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

const NS: &str = "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\"";
const XML_HEAD: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>";
const REL_NS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

fn theme_xml(heading: &str, body: &str) -> String {
    let (heading, body) = (esc(heading), esc(body));
    let fills = "<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>";
    let line = "<a:ln w=\"12700\"><a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill></a:ln>";
    format!(
        "{XML_HEAD}<a:theme xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" name=\"Mobius\"><a:themeElements><a:clrScheme name=\"Mobius\"><a:dk1><a:srgbClr val=\"1D1A2E\"/></a:dk1><a:lt1><a:srgbClr val=\"FFFFFF\"/></a:lt1><a:dk2><a:srgbClr val=\"2C2A6E\"/></a:dk2><a:lt2><a:srgbClr val=\"FFF8F0\"/></a:lt2><a:accent1><a:srgbClr val=\"5856D6\"/></a:accent1><a:accent2><a:srgbClr val=\"0A84FF\"/></a:accent2><a:accent3><a:srgbClr val=\"30A46C\"/></a:accent3><a:accent4><a:srgbClr val=\"F76B15\"/></a:accent4><a:accent5><a:srgbClr val=\"E5484D\"/></a:accent5><a:accent6><a:srgbClr val=\"12A594\"/></a:accent6><a:hlink><a:srgbClr val=\"0A84FF\"/></a:hlink><a:folHlink><a:srgbClr val=\"AF52DE\"/></a:folHlink></a:clrScheme><a:fontScheme name=\"Mobius\"><a:majorFont><a:latin typeface=\"{heading}\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/></a:majorFont><a:minorFont><a:latin typeface=\"{body}\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/></a:minorFont></a:fontScheme><a:fmtScheme name=\"Mobius\"><a:fillStyleLst>{fills}{fills}{fills}</a:fillStyleLst><a:lnStyleLst>{line}{line}{line}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>{fills}{fills}{fills}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>"
    )
}

/// A deck as a PowerPoint file. `deck` is what the window sends: `{ title, slides: [{ bg: { from, to, angle }, ink,
/// heading, body, kicker, title, bullets, text, notes, picture, fit, skip, transition, boxes }] }`, and `picture`
/// gives a picture's bytes from its link in the deck.
pub fn deck_to_pptx(deck: &Value, picture: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Vec<u8>, String> {
    let slides = deck.get("slides").and_then(Value::as_array).ok_or("there are no slides to save")?;
    if slides.is_empty() || slides.len() > MAX_SLIDES {
        return Err("there are no slides to save".into());
    }
    let title = text_of(deck, "title");
    let mut media: Vec<(String, Vec<u8>)> = Vec::new();
    let mut parts: Vec<(String, String)> = Vec::new();
    // Each chart: its part, and the workbook its numbers are edited in.
    let mut charts: Vec<(String, Vec<u8>)> = Vec::new();
    let chart_colours: Vec<String> = deck.get("chartColours").and_then(Value::as_array).into_iter().flatten().filter_map(hex).collect();
    for (i, slide) in slides.iter().enumerate() {
        let n = i + 1;
        let ink = slide.get("ink").and_then(hex).unwrap_or_else(|| "1D1A2E".into());
        let heading = slide.get("heading").and_then(Value::as_str).unwrap_or("Arial").to_owned();
        let body_font = slide.get("body").and_then(Value::as_str).unwrap_or("Arial").to_owned();
        let mut rels: Vec<String> = vec![format!("<Relationship Id=\"rId1\" Type=\"{REL_NS}/slideLayout\" Target=\"../slideLayouts/slideLayout1.xml\"/>")];
        let add_media = |bytes: Vec<u8>, rels: &mut Vec<String>, media: &mut Vec<(String, Vec<u8>)>| -> Option<String> {
            let ext = media_ext(&bytes)?;
            let name = format!("image{}.{ext}", media.len() + 1);
            let rel = format!("rId{}", rels.len() + 1);
            rels.push(format!("<Relationship Id=\"{rel}\" Type=\"{REL_NS}/image\" Target=\"../media/{name}\"/>"));
            media.push((name, bytes));
            Some(rel)
        };
        let mut shapes = Shapes { xml: String::new(), next_id: 1 };
        // Clips on this slide, by their shape's id, for the slide's timing (each plays when clicked).
        let mut clips: Vec<u32> = Vec::new();
        // On a slide that builds: the body's shape id and its bullets' count, for the timing.
        let mut build: Option<(u32, usize)> = None;

        // The background: a colour, or two blended along the slide's angle (CSS degrees from the top, turned to
        // DrawingML's from the left).
        let bg = slide.get("bg").cloned().unwrap_or(Value::Null);
        let from = bg.get("from").and_then(hex).unwrap_or_else(|| "FFF8F0".into());
        let background = match bg.get("to").and_then(hex) {
            Some(to) => {
                let angle = ((num(&bg, "angle", 160.0) - 90.0).rem_euclid(360.0) * 60_000.0).round() as i64;
                format!("<p:bg><p:bgPr><a:gradFill rotWithShape=\"1\"><a:gsLst><a:gs pos=\"0\"><a:srgbClr val=\"{from}\"/></a:gs><a:gs pos=\"100000\"><a:srgbClr val=\"{to}\"/></a:gs></a:gsLst><a:lin ang=\"{angle}\" scaled=\"0\"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>")
            }
            None => format!("<p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"{from}\"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>"),
        };
        // A picture behind the whole slide takes the colour's place, cropped to fill it as the slide draws it.
        let backdrop = text_of(slide, "background");
        let background = match (!backdrop.is_empty()).then(|| picture(&backdrop)).flatten() {
            Some(bytes) => {
                let crop = cover_crop(picture_size(&bytes), SLIDE_W, SLIDE_H);
                match add_media(bytes, &mut rels, &mut media) {
                    Some(rel) => format!("<p:bg><p:bgPr><a:blipFill dpi=\"0\" rotWithShape=\"1\"><a:blip r:embed=\"{rel}\"/>{crop}<a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>"),
                    None => background,
                }
            }
            None => background,
        };

        let fit = text_of(slide, "fit");
        let picture_link = text_of(slide, "picture");
        if !picture_link.is_empty() {
            if let Some(bytes) = picture(&picture_link) {
                let size = picture_size(&bytes);
                if let Some(rel) = add_media(bytes, &mut rels, &mut media) {
                    // Beside the words: the right column, 4:3, or whole when it is twice as wide as it is tall (a
                    // diagram, which a crop would cut the ends off); filling a slide with no words: all of it.
                    let wide = size.filter(|(pw, ph)| *ph > 0 && *pw >= ph.saturating_mul(2));
                    let (frame, crop) = if fit == "full" {
                        ((0, 0, SLIDE_W, SLIDE_H), cover_crop(size, SLIDE_W, SLIDE_H))
                    } else {
                        let w = emu_x(40.0);
                        let h = wide.map_or(w * 3 / 4, |(pw, ph)| w * i64::from(ph) / i64::from(pw));
                        ((emu_x(52.0), (SLIDE_H - h) / 2, w, h), if wide.is_some() { String::new() } else { cover_crop(size, w, h) })
                    };
                    picture_shape(&mut shapes, &rel, frame, crop);
                }
            }
        }

        // The words of the layout, stacked down the middle as the slide draws them: the kicker, the title (PowerPoint's
        // title placeholder) and the bullets and text (its body placeholder, text without bullets). Each block's height
        // is guessed from its words, so the stack can be centred.
        let kicker = text_of(slide, "kicker");
        let heading_text = text_of(slide, "title");
        let bullets: Vec<&str> = slide.get("bullets").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).filter(|b| !b.trim().is_empty()).collect();
        let text = text_of(slide, "text");
        let side = fit == "side";
        let (left, width) = (emu_x(8.0), emu_x(if side { 40.0 } else { 84.0 }));
        let width_pt = width as f64 / 12_700.0;
        // Lines a paragraph of `words` takes at `pt`, an average letter being about half its size wide.
        let lines = |words: &str, pt: f64, indent: f64| ((words.chars().count() as f64 * pt * 0.52) / (width_pt - indent).max(20.0)).ceil().max(1.0);
        let mut blocks: Vec<(&str, String, f64, &str)> = Vec::new();
        if !kicker.trim().is_empty() {
            let pt = 1.2 * EM_PT;
            blocks.push(("Kicker", format!("<a:p>{}</a:p>", run(&kicker, pt, true, &ink, &heading, Some(75_000)).replacen("<a:rPr ", "<a:rPr cap=\"all\" ", 1)), lines(&kicker, pt, 0.0) * pt * 1.2, ""));
        }
        if !heading_text.trim().is_empty() {
            let pt = 3.2 * EM_PT;
            blocks.push(("Title", format!("<a:p><a:pPr><a:lnSpc><a:spcPct val=\"100000\"/></a:lnSpc></a:pPr>{}</a:p>", run(&heading_text, pt, true, &ink, &heading, None)), lines(&heading_text, pt, 0.0) * pt * 1.15, "<p:ph type=\"title\"/>"));
        }
        let mut body = String::new();
        let mut body_h = 0.0;
        for bullet in &bullets {
            let pt = 1.7 * EM_PT;
            body.push_str(&format!("<a:p><a:pPr marL=\"342900\" indent=\"-342900\"><a:lnSpc><a:spcPct val=\"120000\"/></a:lnSpc><a:buFont typeface=\"Arial\"/><a:buChar char=\"•\"/></a:pPr>{}</a:p>", marked_runs(bullet, pt, &ink, &body_font)));
            body_h += lines(bullet, pt, 27.0) * pt * 1.45;
        }
        for line in text.trim().lines() {
            let pt = 1.5 * EM_PT;
            if line.trim().is_empty() {
                body.push_str(&format!("<a:p><a:pPr marL=\"0\" indent=\"0\"><a:buNone/></a:pPr><a:endParaRPr lang=\"en-US\" sz=\"{}\"/></a:p>", pt100(pt)));
            } else {
                body.push_str(&format!("<a:p><a:pPr marL=\"0\" indent=\"0\"><a:lnSpc><a:spcPct val=\"120000\"/></a:lnSpc><a:buNone/></a:pPr>{}</a:p>", marked_runs(line, pt, &ink, &body_font)));
            }
            body_h += lines(line, pt, 0.0) * pt * 1.45;
        }
        if !body.is_empty() {
            blocks.push(("Body", body, body_h, "<p:ph type=\"body\" idx=\"1\"/>"));
        }
        if !blocks.is_empty() {
            let gap = 0.6 * EM_PT;
            // Text boxes carry a little padding; heights get some room so PowerPoint's own line heights still fit.
            let heights: Vec<f64> = blocks.iter().map(|b| b.2 * 1.08 + 4.0).collect();
            let total_pt = heights.iter().sum::<f64>() + gap * (blocks.len() - 1) as f64;
            let area = (emu_y(6.0) as f64 / 12_700.0, emu_y(88.0) as f64 / 12_700.0);
            let at_top = slide.get("top").and_then(Value::as_bool).unwrap_or(false);
            let mut top = if at_top { area.0 } else { area.0 + ((area.1 - total_pt) / 2.0).max(0.0) };
            let builds = slide.get("build").and_then(Value::as_bool).unwrap_or(false);
            for (block, h) in blocks.iter().zip(heights) {
                let frame = (left, (top * 12_700.0).round() as i64, width, (h * 12_700.0).round() as i64);
                let id = placeholder_shape(&mut shapes, block.0, frame, &block.1, false, None, block.3);
                if builds && block.0 == "Body" {
                    build = Some((id, bullets.len()));
                }
                top += h + gap;
            }
        }

        // Boxes, back to front.
        for b in slide.get("boxes").and_then(Value::as_array).into_iter().flatten() {
            let kind = text_of(b, "kind");
            let (x, y, w, h) = (num(b, "x", 10.0), num(b, "y", 10.0), num(b, "w", 30.0), num(b, "h", 15.0));
            let frame = (emu_x(x), emu_y(y), emu_x(w), emu_y(h));
            let colour = b.get("color").and_then(hex).unwrap_or_else(|| ink.clone());
            let size = num(b, "size", 1.0).clamp(0.3, 12.0);
            // Its words' own font, or the deck's.
            let own_font = b.get("font").and_then(Value::as_str).unwrap_or(&body_font);
            let words: String = text_of(b, "text")
                .lines()
                .map(|l| {
                    let algn = if kind == "text" { "l" } else { "ctr" };
                    if l.is_empty() {
                        format!("<a:p><a:pPr algn=\"{algn}\"/><a:endParaRPr lang=\"en-US\" sz=\"{}\"/></a:p>", pt100(1.5 * EM_PT * size))
                    } else {
                        format!("<a:p><a:pPr algn=\"{algn}\"/>{}</a:p>", marked_runs(l, 1.5 * EM_PT * size, &colour, own_font))
                    }
                })
                .collect();
            let words = if words.is_empty() { "<a:p><a:endParaRPr lang=\"en-US\"/></a:p>".to_owned() } else { words };
            match kind.as_str() {
                "text" => text_shape(&mut shapes, "Text box", frame, &words, false, None),
                "rect" | "ellipse" => {
                    let fill = match b.get("fill").and_then(hex) {
                        Some(f) => format!("<a:solidFill><a:srgbClr val=\"{f}\"/></a:solidFill>"),
                        None => format!("<a:solidFill><a:srgbClr val=\"{ink}\"><a:alpha val=\"16000\"/></a:srgbClr></a:solidFill>"),
                    };
                    let prst = if kind == "rect" { "roundRect" } else { "ellipse" };
                    text_shape(&mut shapes, if kind == "rect" { "Rectangle" } else { "Ellipse" }, frame, &words, true, Some((prst, &fill)));
                }
                "line" => {
                    let id = shapes.id();
                    let stroke = b.get("fill").and_then(hex).unwrap_or_else(|| ink.clone());
                    let flip = if b.get("flip").and_then(Value::as_bool).unwrap_or(false) { " flipV=\"1\"" } else { "" };
                    shapes.xml.push_str(&format!(
                        "<p:cxnSp><p:nvCxnSpPr><p:cNvPr id=\"{id}\" name=\"Line {id}\"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm{flip}><a:off x=\"{}\" y=\"{}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm><a:prstGeom prst=\"line\"><a:avLst/></a:prstGeom><a:ln w=\"{}\"><a:solidFill><a:srgbClr val=\"{stroke}\"/></a:solidFill></a:ln></p:spPr></p:cxnSp>",
                        frame.0,
                        frame.1,
                        frame.2.max(0),
                        frame.3.max(0),
                        (0.15 * EM_PT * 12_700.0).round() as i64
                    ));
                }
                "table" => table_shape(&mut shapes, frame, b, &ink, own_font, size),
                "video" => {
                    // A clip goes in whole (PowerPoint plays MP4 and QuickTime), shown by the frame the window drew.
                    let link = text_of(b, "src");
                    let kind = video_ext(&link);
                    let clip = kind.and_then(|_| picture(&link));
                    let png = b.get("png").and_then(Value::as_str).and_then(crate::notes::from_base64);
                    let Some(poster) = png.and_then(|bytes| add_media(bytes, &mut rels, &mut media)) else { continue };
                    match (kind, clip) {
                        (Some(ext), Some(bytes)) => {
                            let name = format!("media{}.{ext}", media.len() + 1);
                            let embed = format!("rId{}", rels.len() + 1);
                            rels.push(format!("<Relationship Id=\"{embed}\" Type=\"http://schemas.microsoft.com/office/2007/relationships/media\" Target=\"../media/{name}\"/>"));
                            let link_rel = format!("rId{}", rels.len() + 1);
                            rels.push(format!("<Relationship Id=\"{link_rel}\" Type=\"{REL_NS}/video\" Target=\"../media/{name}\"/>"));
                            media.push((name, bytes));
                            clips.push(video_shape(&mut shapes, &poster, &embed, &link_rel, frame));
                        }
                        // A clip PowerPoint can't play (or one that is gone) stays as its picture.
                        _ => picture_shape(&mut shapes, &poster, frame, String::new()),
                    }
                }
                "picture" => {
                    // A picture in a box of its own: whole inside its box, as Slides shows it.
                    let Some(bytes) = picture(&text_of(b, "src")) else { continue };
                    let crop = b.get("crop").map(crop_from_json).unwrap_or_default();
                    let fitted = match picture_size(&bytes) {
                        Some((pw, ph)) if pw > 0 && ph > 0 && frame.2 > 0 && frame.3 > 0 => {
                            // What is left of it after its crop.
                            let (pw, ph) = (f64::from(pw) * f64::from(1000 - crop[0] - crop[2]), f64::from(ph) * f64::from(1000 - crop[1] - crop[3]));
                            let scale = (frame.2 as f64 / pw).min(frame.3 as f64 / ph);
                            let (w, h) = ((pw * scale).round() as i64, (ph * scale).round() as i64);
                            (frame.0 + (frame.2 - w) / 2, frame.1 + (frame.3 - h) / 2, w, h)
                        }
                        _ => frame,
                    };
                    if let Some(rel) = add_media(bytes, &mut rels, &mut media) {
                        picture_shape(&mut shapes, &rel, fitted, src_rect(crop));
                        // Named apart from the slide's own picture, so it comes back as a box in its place.
                        let id = shapes.next_id;
                        shapes.xml = shapes.xml.replace(&format!("name=\"Picture {id}\""), &format!("name=\"{PICTURE_BOX} {id}\""));
                    }
                }
                "chart" => {
                    let look = ChartLook { colours: &chart_colours, ink: &colour, font: &body_font, pt: CHART_PT };
                    if let Some(made) = b.get("chart").and_then(|c| chart_parts(c, &look)) {
                        charts.push(made);
                        let rel = format!("rId{}", rels.len() + 1);
                        rels.push(format!("<Relationship Id=\"{rel}\" Type=\"{REL_NS}/chart\" Target=\"../charts/chart{}.xml\"/>", charts.len()));
                        let id = shapes.id();
                        shapes.xml.push_str(&format!(
                            "<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id=\"{id}\" name=\"Chart {id}\"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x=\"{}\" y=\"{}\"/><a:ext cx=\"{}\" cy=\"{}\"/></p:xfrm><a:graphic><a:graphicData uri=\"{CHART_URI}\"><c:chart xmlns:c=\"{CHART_URI}\" r:id=\"{rel}\"/></a:graphicData></a:graphic></p:graphicFrame>",
                            frame.0,
                            frame.1,
                            frame.2.max(1),
                            frame.3.max(1)
                        ));
                    }
                }
                _ => {}
            }
        }

        let transition = match text_of(slide, "transition").as_str() {
            "none" => "",
            "push" => "<p:transition spd=\"med\"><p:push dir=\"u\"/></p:transition>",
            "move-in" => "<p:transition spd=\"med\"><p:cover dir=\"l\"/></p:transition>",
            _ => "<p:transition spd=\"med\"><p:fade/></p:transition>",
        };
        let show = if slide.get("skip").and_then(Value::as_bool).unwrap_or(false) { " show=\"0\"" } else { "" };
        parts.push((
            format!("ppt/slides/slide{n}.xml"),
            format!(
                "{XML_HEAD}<p:sld {NS}{show}><p:cSld>{background}<p:spTree><p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"0\" cy=\"0\"/><a:chOff x=\"0\" y=\"0\"/><a:chExt cx=\"0\" cy=\"0\"/></a:xfrm></p:grpSpPr>{}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>{transition}{}</p:sld>",
                shapes.xml,
                slide_timing(&clips, build)
            ),
        ));

        // Presenter notes, as the notes page under the slide.
        let notes = text_of(slide, "notes");
        if !notes.trim().is_empty() {
            rels.push(format!("<Relationship Id=\"rId{}\" Type=\"{REL_NS}/notesSlide\" Target=\"../notesSlides/notesSlide{n}.xml\"/>", rels.len() + 1));
            let paras: String = notes.lines().map(|l| if l.is_empty() { "<a:p><a:endParaRPr lang=\"en-US\"/></a:p>".to_owned() } else { format!("<a:p><a:r><a:rPr lang=\"en-US\" dirty=\"0\"/><a:t>{}</a:t></a:r></a:p>", esc(l)) }).collect();
            parts.push((
                format!("ppt/notesSlides/notesSlide{n}.xml"),
                format!(
                    "{XML_HEAD}<p:notes {NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"Slide Image\"/><p:cNvSpPr><a:spLocks noGrp=\"1\" noRot=\"1\" noChangeAspect=\"1\"/></p:cNvSpPr><p:nvPr><p:ph type=\"sldImg\"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id=\"3\" name=\"Notes\"/><p:cNvSpPr><a:spLocks noGrp=\"1\"/></p:cNvSpPr><p:nvPr><p:ph type=\"body\" idx=\"1\"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>{paras}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>"
                ),
            ));
            parts.push((
                format!("ppt/notesSlides/_rels/notesSlide{n}.xml.rels"),
                format!("{XML_HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{REL_NS}/notesMaster\" Target=\"../notesMasters/notesMaster1.xml\"/><Relationship Id=\"rId2\" Type=\"{REL_NS}/slide\" Target=\"../slides/slide{n}.xml\"/></Relationships>"),
            ));
        }
        parts.push((format!("ppt/slides/_rels/slide{n}.xml.rels"), format!("{XML_HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{}</Relationships>", rels.concat())));
    }
    let has_notes = parts.iter().any(|(n, _)| n.starts_with("ppt/notesSlides/notesSlide"));

    let count = slides.len();
    let empty_tree = "<p:spTree><p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>";
    let clr_map = "bg1=\"lt1\" tx1=\"dk1\" bg2=\"lt2\" tx2=\"dk2\" accent1=\"accent1\" accent2=\"accent2\" accent3=\"accent3\" accent4=\"accent4\" accent5=\"accent5\" accent6=\"accent6\" hlink=\"hlink\" folHlink=\"folHlink\"";
    let mut presentation = format!("{XML_HEAD}<p:presentation {NS} saveSubsetFonts=\"1\"><p:sldMasterIdLst><p:sldMasterId id=\"2147483648\" r:id=\"rId1\"/></p:sldMasterIdLst>");
    if has_notes {
        presentation.push_str(&format!("<p:notesMasterIdLst><p:notesMasterId r:id=\"rId{}\"/></p:notesMasterIdLst>", count + 3));
    }
    presentation.push_str("<p:sldIdLst>");
    let mut pres_rels = format!("{XML_HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{REL_NS}/slideMaster\" Target=\"slideMasters/slideMaster1.xml\"/>");
    for i in 0..count {
        presentation.push_str(&format!("<p:sldId id=\"{}\" r:id=\"rId{}\"/>", 256 + i, i + 2));
        pres_rels.push_str(&format!("<Relationship Id=\"rId{}\" Type=\"{REL_NS}/slide\" Target=\"slides/slide{}.xml\"/>", i + 2, i + 1));
    }
    pres_rels.push_str(&format!("<Relationship Id=\"rId{}\" Type=\"{REL_NS}/theme\" Target=\"theme/theme1.xml\"/>", count + 2));
    if has_notes {
        pres_rels.push_str(&format!("<Relationship Id=\"rId{}\" Type=\"{REL_NS}/notesMaster\" Target=\"notesMasters/notesMaster1.xml\"/>", count + 3));
    }
    pres_rels.push_str("</Relationships>");
    presentation.push_str(&format!("</p:sldIdLst><p:sldSz cx=\"{SLIDE_W}\" cy=\"{SLIDE_H}\"/><p:notesSz cx=\"6858000\" cy=\"9144000\"/><p:defaultTextStyle/></p:presentation>"));

    let master = format!("{XML_HEAD}<p:sldMaster {NS}><p:cSld><p:bg><p:bgRef idx=\"1001\"><a:schemeClr val=\"bg1\"/></p:bgRef></p:bg>{empty_tree}</p:cSld><p:clrMap {clr_map}/><p:sldLayoutIdLst><p:sldLayoutId id=\"2147483649\" r:id=\"rId1\"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>");
    let master_rels = format!("{XML_HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{REL_NS}/slideLayout\" Target=\"../slideLayouts/slideLayout1.xml\"/><Relationship Id=\"rId2\" Type=\"{REL_NS}/theme\" Target=\"../theme/theme1.xml\"/></Relationships>");
    let layout = format!("{XML_HEAD}<p:sldLayout {NS} type=\"blank\" preserve=\"1\"><p:cSld name=\"Blank\">{empty_tree}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>");
    let layout_rels = format!("{XML_HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{REL_NS}/slideMaster\" Target=\"../slideMasters/slideMaster1.xml\"/></Relationships>");
    let notes_master = format!("{XML_HEAD}<p:notesMaster {NS}><p:cSld><p:bg><p:bgRef idx=\"1001\"><a:schemeClr val=\"bg1\"/></p:bgRef></p:bg>{empty_tree}</p:cSld><p:clrMap {clr_map}/></p:notesMaster>");
    let notes_master_rels = format!("{XML_HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{REL_NS}/theme\" Target=\"../theme/theme2.xml\"/></Relationships>");

    let mut types = format!("{XML_HEAD}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpeg\" ContentType=\"image/jpeg\"/><Default Extension=\"gif\" ContentType=\"image/gif\"/><Default Extension=\"mp4\" ContentType=\"video/mp4\"/><Default Extension=\"mov\" ContentType=\"video/quicktime\"/><Default Extension=\"xlsx\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\"/><Override PartName=\"/ppt/presentation.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml\"/><Override PartName=\"/ppt/slideMasters/slideMaster1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml\"/><Override PartName=\"/ppt/slideLayouts/slideLayout1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml\"/><Override PartName=\"/ppt/theme/theme1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.theme+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>");
    if has_notes {
        types.push_str("<Override PartName=\"/ppt/notesMasters/notesMaster1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml\"/><Override PartName=\"/ppt/theme/theme2.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.theme+xml\"/>");
    }
    for (name, _) in &parts {
        if name.ends_with(".rels") {
            continue;
        }
        let kind = if name.starts_with("ppt/slides/") { "slide" } else { "notesSlide" };
        types.push_str(&format!("<Override PartName=\"/{name}\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.{kind}+xml\"/>"));
    }
    for n in 1..=charts.len() {
        types.push_str(&format!("<Override PartName=\"/ppt/charts/chart{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.drawingml.chart+xml\"/>"));
    }
    types.push_str("</Types>");
    let root_rels = format!("{XML_HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{REL_NS}/officeDocument\" Target=\"ppt/presentation.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>");
    let core = format!("{XML_HEAD}<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{}</dc:title><dc:creator>Mobius</dc:creator></cp:coreProperties>", esc(&title));

    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut put = |name: &str, bytes: &[u8]| -> Result<(), String> {
        zip.start_file(name, opts).map_err(|e| e.to_string())?;
        zip.write_all(bytes).map_err(|e| e.to_string())
    };
    put("[Content_Types].xml", types.as_bytes())?;
    put("_rels/.rels", root_rels.as_bytes())?;
    put("docProps/core.xml", core.as_bytes())?;
    put("ppt/presentation.xml", presentation.as_bytes())?;
    put("ppt/_rels/presentation.xml.rels", pres_rels.as_bytes())?;
    put("ppt/slideMasters/slideMaster1.xml", master.as_bytes())?;
    put("ppt/slideMasters/_rels/slideMaster1.xml.rels", master_rels.as_bytes())?;
    put("ppt/slideLayouts/slideLayout1.xml", layout.as_bytes())?;
    put("ppt/slideLayouts/_rels/slideLayout1.xml.rels", layout_rels.as_bytes())?;
    // The theme names the deck's fonts (the first slide's), so the file reads back with them.
    let font_of = |key: &str| slides.first().and_then(|s| s.get(key)).and_then(Value::as_str).unwrap_or("Arial").to_owned();
    let theme = theme_xml(&font_of("heading"), &font_of("body"));
    put("ppt/theme/theme1.xml", theme.as_bytes())?;
    if has_notes {
        put("ppt/notesMasters/notesMaster1.xml", notes_master.as_bytes())?;
        put("ppt/notesMasters/_rels/notesMaster1.xml.rels", notes_master_rels.as_bytes())?;
        put("ppt/theme/theme2.xml", theme.as_bytes())?;
    }
    for (name, xml) in &parts {
        put(name, xml.as_bytes())?;
    }
    for (name, bytes) in &media {
        put(&format!("ppt/media/{name}"), bytes)?;
    }
    for (i, (xml, book)) in charts.iter().enumerate() {
        let (n, workbook) = (i + 1, format!("Microsoft_Excel_Worksheet{}.xlsx", i + 1));
        put(&format!("ppt/charts/chart{n}.xml"), xml.as_bytes())?;
        put(&format!("ppt/charts/_rels/chart{n}.xml.rels"), format!("{XML_HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{REL_NS}/package\" Target=\"../embeddings/{workbook}\"/></Relationships>").as_bytes())?;
        put(&format!("ppt/embeddings/{workbook}"), book)?;
    }
    Ok(zip.finish().map_err(|e| e.to_string())?.into_inner())
}

// ---- in ---------------------------------------------------------------------------------------------------------

/// A slide read from a PowerPoint file, in Slides' terms.
#[derive(Default, Debug, PartialEq)]
pub struct SlideIn {
    pub kicker: String,
    pub title: String,
    pub bullets: Vec<String>,
    pub text: String,
    pub notes: String,
    pub skip: bool,
    /// Its bullets come in one at a time (the body is animated by paragraph).
    pub build: bool,
    /// The first picture: its name in the page's files folder.
    pub picture: Option<String>,
    /// A picture behind the whole slide (its own, its layout's or its master's): its name in the files folder.
    pub background: Option<String>,
    /// Text boxes as Slides' box lines' JSON.
    pub boxes: Vec<Value>,
    /// Its slide style when not light: `dark`, `warm` or `accent`, from its background.
    pub style: String,
    /// How it moves on when not a dissolve: `none`, `push` or `move-in`.
    pub transition: String,
}

/// A PowerPoint file read: its slides, and the pictures to put in the page's files folder by name.
pub struct DeckIn {
    pub slides: Vec<SlideIn>,
    pub pictures: Vec<(String, Vec<u8>)>,
    /// The deck's theme line (`<!-- theme: {…} -->`), or nothing for the default look.
    pub theme: String,
}

impl DeckIn {
    /// The deck's Markdown, its theme line first.
    pub fn markdown(&self, files: &str) -> String {
        let slides = deck_markdown(&self.slides, files);
        if self.theme.is_empty() { slides } else { format!("{}\n\n{slides}", self.theme) }
    }
}

/// The first colour of each palette's light, dark, warm and accent slides (slides-theme.ts).
const PALETTES: [(&str, [&str; 4]); 6] = [
    ("classic", ["fff8f0", "1d1a2e", "f2c29a", "5856d6"]),
    ("paper", ["ffffff", "1f2328", "f6f1e7", "0f62fe"]),
    ("ocean", ["f2f8fb", "0b2533", "7fd1c7", "0077b6"]),
    ("forest", ["f5f3ea", "1b2a20", "d8c690", "2d6a4f"]),
    ("ember", ["fff6ef", "24120e", "ffb37a", "e85d2a"]),
    ("mono", ["fafafa", "111111", "e5e5e5", "404040"]),
];
const STYLES: [&str; 4] = ["", "dark", "warm", "accent"];
/// How far apart two colours may be and still be one of the palette's own.
const NEAR: f64 = 48.0;

fn rgb(hex: &str) -> [f64; 3] {
    let at = |i: usize| hex.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok()).map_or(255.0, f64::from);
    [at(0), at(2), at(4)]
}
fn apart(a: &str, b: &str) -> f64 {
    let (a, b) = (rgb(a), rgb(b));
    (0..3).map(|i| (a[i] - b[i]).powi(2)).sum::<f64>().sqrt()
}

/// The deck's look from its slides' backgrounds: the palette they sit nearest, each slide's style in it, and an
/// accent colour when a slide has a strong colour no palette has. A slide with no background of its own is white.
fn look_of(backgrounds: &[Option<String>]) -> (&'static str, Vec<&'static str>, Option<String>) {
    let colours: Vec<&str> = backgrounds.iter().map(|b| b.as_deref().unwrap_or("ffffff")).collect();
    let nearest = |styles: &[&str; 4], c: &str| (0..4).map(|i| (apart(styles[i], c), i)).fold((f64::MAX, 0), |best, d| if d.0 < best.0 { d } else { best });
    let strong = |c: &str| {
        let [r, g, b] = rgb(c);
        r.max(g).max(b) - r.min(g).min(b) >= 70.0 && (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0 < 0.8
    };
    // The palette is chosen by the plain slides (against its light and dark); by every slide when none is plain.
    let plain: Vec<&str> = colours.iter().copied().filter(|c| !strong(c)).collect();
    let mut palette = 0;
    let mut least = f64::MAX;
    for (i, (_, styles)) in PALETTES.iter().enumerate() {
        let total: f64 = if plain.is_empty() { colours.iter().map(|c| nearest(styles, c).0.min(120.0)).sum() } else { plain.iter().map(|c| apart(styles[0], c).min(apart(styles[1], c)).min(120.0)).sum() };
        if total < least - 1e-9 {
            (palette, least) = (i, total);
        }
    }
    let (name, styles) = PALETTES[palette];
    let mut accent: Option<String> = None;
    let picked = colours
        .iter()
        .map(|c| {
            let (far, style) = nearest(&styles, c);
            if far <= NEAR {
                return STYLES[style];
            }
            let [r, g, b] = rgb(c);
            let light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0;
            if strong(c) {
                // A strong colour of the file's own: an accent slide, in that colour (the first one names it).
                if accent.is_none() {
                    accent = Some(format!("#{c}"));
                }
                "accent"
            } else if light < 0.4 {
                "dark"
            } else {
                ""
            }
        })
        .collect();
    (name, picked, accent)
}

/// Slides' font for one of the file's: serif, mono, or sans for the rest.
fn font_kind(name: &str) -> &'static str {
    let n = name.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| n.contains(w));
    if has(&["courier", "consolas", "mono", "menlo", "cascadia", "lucida console"]) {
        "mono"
    } else if !n.contains("sans") && has(&["georgia", "times", "palatino", "garamond", "cambria", "serif", "iowan", "antiqua", "baskerville", "didot", "constantia", "century", "bodoni", "rockwell", "charter"]) {
        "serif"
    } else {
        "sans"
    }
}

/// The theme's heading and body fonts (the Latin face of its major and minor fonts).
fn theme_fonts(xml: &[u8]) -> (Option<String>, Option<String>) {
    let (mut major, mut minor) = (None, None);
    let mut inside = "";
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "majorFont" => inside = "major",
                "minorFont" => inside = "minor",
                "latin" => {
                    let face = attr(&e, "typeface").filter(|f| !f.is_empty() && !f.starts_with('+'));
                    match inside {
                        "major" if major.is_none() => major = face,
                        "minor" if minor.is_none() => minor = face,
                        _ => {}
                    }
                }
                _ => {}
            },
            Ok(XmlEvent::End(e)) if local(e.name()) == "fontScheme" => break,
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    (major, minor)
}

/// The colour of a slide's, layout's or master's own background (`p:bg`): a plain one, a blend's first, or the
/// theme colour it names. Nothing when it has none, or a picture.
fn background_of(xml: &[u8], theme: &HashMap<String, String>) -> Option<String> {
    let mut inside = false;
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => {
                let name = local(e.name());
                match name.as_str() {
                    "bg" => inside = true,
                    "spTree" => return None,
                    "blipFill" if inside => return None,
                    "srgbClr" | "sysClr" | "schemeClr" if inside => {
                        let colour = match name.as_str() {
                            "srgbClr" => attr(&e, "val"),
                            "sysClr" => attr(&e, "lastClr"),
                            _ => attr(&e, "val").and_then(|slot| theme.get(&slot).cloned()),
                        };
                        if let Some(c) = colour.filter(|c| c.len() == 6 && c.chars().all(|ch| ch.is_ascii_hexdigit())) {
                            return Some(c.to_lowercase());
                        }
                    }
                    _ => {}
                }
            }
            Ok(XmlEvent::End(e)) if local(e.name()) == "bg" => return None,
            Ok(XmlEvent::Eof) | Err(_) => return None,
            _ => {}
        }
        buf.clear();
    }
}

/// A slide's, layout's or master's background picture (`p:bg` filled with a picture): `None` when the part has no
/// background of its own (so its layout's or master's shows), `Some(None)` when it has one that is not a picture,
/// and `Some(Some(rel))` naming the picture's relationship.
fn backdrop_of(xml: &[u8]) -> Option<Option<String>> {
    let mut inside = false;
    let mut found = None;
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "bg" => {
                    inside = true;
                    found = Some(None);
                }
                "spTree" => return found,
                "blip" if inside => return Some(attr(&e, "r:embed")),
                _ => {}
            },
            Ok(XmlEvent::End(e)) if local(e.name()) == "bg" => return found,
            Ok(XmlEvent::Eof) | Err(_) => return found,
            _ => {}
        }
        buf.clear();
    }
}

/// How a slide moves on, in Slides' terms: nothing said is no move; a push and a cover are Slides' own; any other
/// move is a dissolve (said as nothing, the deck's default).
fn transition_of(xml: &[u8]) -> &'static str {
    let mut inside = false;
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Empty(e)) if !inside && local(e.name()) == "transition" => return "none",
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => {
                let name = local(e.name());
                if inside {
                    return match name.as_str() {
                        "push" => "push",
                        "cover" | "pull" => "move-in",
                        _ => "",
                    };
                }
                inside = name == "transition";
            }
            Ok(XmlEvent::End(e)) if inside && local(e.name()) == "transition" => return "none",
            Ok(XmlEvent::Eof) | Err(_) => return "none",
            _ => {}
        }
        buf.clear();
    }
}

fn rels_of(archive: &mut zip::ZipArchive<Cursor<&[u8]>>, part_name: &str, budget: &mut u64) -> HashMap<String, (String, String)> {
    // `ppt/slides/slide1.xml` keeps its relationships in `ppt/slides/_rels/slide1.xml.rels`, targets relative to it.
    let (dir, file) = part_name.rsplit_once('/').unwrap_or(("", part_name));
    let Some(xml) = part(archive, &format!("{dir}/_rels/{file}.rels"), budget) else { return HashMap::new() };
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) if local(e.name()) == "Relationship" => {
                if let (Some(id), Some(target), Some(kind)) = (attr(&e, "Id"), attr(&e, "Target"), attr(&e, "Type")) {
                    out.insert(id, (resolve(dir, &target), kind.rsplit('/').next().unwrap_or_default().to_owned()));
                }
            }
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// `../media/image1.png` from `ppt/slides` is `ppt/media/image1.png`.
fn resolve(dir: &str, target: &str) -> String {
    if let Some(abs) = target.strip_prefix('/') {
        return abs.to_owned();
    }
    let mut parts: Vec<&str> = dir.split('/').filter(|p| !p.is_empty()).collect();
    for piece in target.split('/') {
        match piece {
            ".." => {
                parts.pop();
            }
            "." | "" => {}
            p => parts.push(p),
        }
    }
    parts.join("/")
}

#[derive(Default)]
struct ShapeIn {
    /// Its id on the slide (`p:cNvPr id`), which the slide's timing names.
    id: u32,
    name: String,
    placeholder: Option<String>,
    paragraphs: Vec<String>,
    /// The same paragraphs with their bold and italic words marked (`**bold**`, `*italic*`).
    marked: Vec<String>,
    /// Paragraphs marked as having no bullet (`<a:buNone/>`), by index.
    plain: Vec<bool>,
    at: Option<(i64, i64, i64, i64)>,
    picture: Option<String>,
    /// What is cropped from its left, top, right and bottom, in tenths of a percent.
    crop: [u32; 4],
    /// A clip's relationship: the embedded media (`p14:media`), else the linked video (`a:videoFile`).
    video: Option<String>,
    /// A table's cells, row by row, and whether its first row is a header.
    table: Option<(Vec<Vec<String>>, bool)>,
    /// A chart's relationship.
    chart: Option<String>,
    /// Its preset geometry (`rect`, `ellipse`, `line`...), and whether it is a connector (always a line).
    geom: String,
    line: bool,
    /// Flipped top to bottom: a line that runs up to the right.
    flip: bool,
    /// Its solid fill, outline and first words' colour as `rrggbb`, and those words' size in points.
    fill: Option<String>,
    stroke: Option<String>,
    ink: Option<String>,
    pt: Option<f64>,
    no_fill: bool,
}

/// Where a colour found in a shape belongs.
#[derive(Clone, Copy, PartialEq)]
enum Paint {
    None,
    Fill,
    Stroke,
    Ink,
    /// The shape's style: what it takes when it names no fill, or no text colour, of its own.
    StyleFill,
    StyleInk,
}

/// The file's theme colours by the names shapes use (`accent1`, `tx1`, `bg1`...), as `rrggbb`.
pub(crate) fn theme_colours(xml: &[u8]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut slot: Option<String> = None;
    let mut inside = false;
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => {
                let name = local(e.name());
                match name.as_str() {
                    "clrScheme" => inside = true,
                    "dk1" | "lt1" | "dk2" | "lt2" | "accent1" | "accent2" | "accent3" | "accent4" | "accent5" | "accent6" | "hlink" | "folHlink" if inside => slot = Some(name),
                    "srgbClr" | "sysClr" if inside => {
                        let colour = if name == "srgbClr" { attr(&e, "val") } else { attr(&e, "lastClr") };
                        if let (Some(slot), Some(c)) = (slot.take(), colour.filter(|c| c.len() == 6 && c.chars().all(|ch| ch.is_ascii_hexdigit()))) {
                            out.insert(slot, c.to_lowercase());
                        }
                    }
                    _ => {}
                }
            }
            Ok(XmlEvent::End(e)) if local(e.name()) == "clrScheme" => break,
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    // Shapes say text and background; the theme says dark and light.
    for (alias, slot) in [("tx1", "dk1"), ("bg1", "lt1"), ("tx2", "dk2"), ("bg2", "lt2")] {
        if let Some(c) = out.get(slot).cloned() {
            out.insert(alias.into(), c);
        }
    }
    out
}

/// The shapes a slide's animations bring in a paragraph at a time (`p:bldP build="p"`), by id.
fn built_by_paragraph(xml: &[u8]) -> Vec<u32> {
    let mut out = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) if local(e.name()) == "bldP" => {
                if attr(&e, "build").as_deref() == Some("p") {
                    out.extend(attr(&e, "spid").and_then(|v| v.parse::<u32>().ok()));
                }
            }
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// A group of shapes: where it lies, and the space its own shapes are measured in.
#[derive(Default)]
struct Group {
    off: (i64, i64),
    ext: (i64, i64),
    inner_off: (i64, i64),
    inner_ext: (i64, i64),
}

impl Group {
    /// A place in the group's own space, as one in the space the group lies in.
    fn place(&self, (x, y, w, h): (i64, i64, i64, i64)) -> (i64, i64, i64, i64) {
        let scale = |outer: i64, inner: i64| if outer > 0 && inner > 0 { outer as f64 / inner as f64 } else { 1.0 };
        let (sx, sy) = (scale(self.ext.0, self.inner_ext.0), scale(self.ext.1, self.inner_ext.1));
        let by = |v: i64, s: f64| (v as f64 * s).round() as i64;
        (self.off.0 + by(x - self.inner_off.0, sx), self.off.1 + by(y - self.inner_off.1, sy), by(w, sx), by(h, sy))
    }
}

/// The shapes of a slide or notes part, in order, each with its words by paragraph.
fn shapes_of(xml: &[u8], theme: &HashMap<String, String>) -> Vec<ShapeIn> {
    let mut out = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut shape: Option<ShapeIn> = None;
    let mut para: Option<String> = None;
    let mut para_plain = false;
    // The run being read is bold or italic: its words go into `para` between BOLD and ITALIC markers.
    let (mut run_bold, mut run_italic) = (false, false);
    let mut in_t = false;
    // The groups the shape being read is in, the outermost first.
    let mut groups: Vec<Group> = Vec::new();
    let mut in_xfrm = false;
    let mut off = (0i64, 0i64);
    // Inside a table: the cell being read, its paragraphs joined by new lines.
    let mut cell: Option<String> = None;
    // Where the colour being read belongs, and the part of the shape being read (its own look, its outline, its style).
    let mut paint = Paint::None;
    let (mut in_look, mut in_ln, mut in_run_look, mut in_style) = (false, false, false, false);
    loop {
        let event = reader.read_event_into(&mut buf);
        // A shape's look: its geometry, its fill, outline and first words' colour and size, read whether the element
        // is written open or closed.
        if let (Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)), Some(s)) = (&event, shape.as_mut().filter(|s| s.table.is_none())) {
            let opened = matches!(event, Ok(XmlEvent::Start(_)));
            match local(e.name()).as_str() {
                "spPr" => in_look = opened,
                "ln" if in_look => {
                    in_ln = opened;
                }
                "style" => in_style = opened,
                "rPr" | "defRPr" | "endParaRPr" => {
                    in_run_look = opened;
                    if local(e.name()) == "rPr" {
                        let on = |name: &str| attr(e, name).is_some_and(|v| v == "1" || v == "true");
                        (run_bold, run_italic) = (on("b"), on("i"));
                    }
                    if s.pt.is_none() {
                        s.pt = attr(e, "sz").and_then(|v| v.parse::<f64>().ok()).filter(|v| *v > 0.0).map(|v| v / 100.0);
                    }
                }
                "prstGeom" if in_look => s.geom = attr(e, "prst").unwrap_or_default(),
                "xfrm" if in_look => s.flip = attr(e, "flipV").is_some_and(|v| v == "1" || v == "true"),
                "noFill" if in_look && !in_ln => s.no_fill = true,
                "fillRef" if in_style => paint = Paint::StyleFill,
                "fontRef" if in_style => paint = Paint::StyleInk,
                "lnRef" | "effectRef" if in_style => paint = Paint::None,
                "solidFill" | "gradFill" => {
                    paint = if in_ln { Paint::Stroke } else if in_look { Paint::Fill } else if in_run_look { Paint::Ink } else { Paint::None };
                }
                "srgbClr" | "schemeClr" => {
                    let colour = match local(e.name()).as_str() {
                        "srgbClr" => attr(e, "val").filter(|c| c.len() == 6 && c.chars().all(|ch| ch.is_ascii_hexdigit())).map(|c| c.to_lowercase()),
                        _ => attr(e, "val").and_then(|name| theme.get(&name).cloned()),
                    };
                    if let Some(c) = colour {
                        let slot = match paint { Paint::Fill | Paint::StyleFill => Some(&mut s.fill), Paint::Stroke => Some(&mut s.stroke), Paint::Ink | Paint::StyleInk => Some(&mut s.ink), Paint::None => None };
                        // The first colour of each kind is the shape's (a gradient's first stop, the first run's ink).
                        if let Some(slot) = slot.filter(|slot| slot.is_none()) {
                            *slot = Some(c);
                        }
                    }
                }
                // A fill that is mostly see-through is Slides' own soft fill: no colour of its own.
                "alpha" if paint == Paint::Fill => {
                    if attr(e, "val").and_then(|v| v.parse::<u32>().ok()).is_some_and(|a| a < 50_000) {
                        s.fill = None;
                    }
                }
                _ => {}
            }
        }
        // PowerPoint writes these with something inside them as often as not (`<a:blip …><a:extLst>`, `<a:br><a:rPr/></a:br>`).
        if let (Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)), Some(s)) = (&event, shape.as_mut()) {
            match local(e.name()).as_str() {
                "ph" => s.placeholder = Some(attr(e, "type").unwrap_or_else(|| "body".into())),
                "chart" => s.chart = attr(e, "r:id"),
                "blip" => s.picture = attr(e, "r:embed"),
                "srcRect" => s.crop = crop_of(["l", "t", "r", "b"].map(|side| attr(e, side))),
                "media" => s.video = attr(e, "r:embed").or(s.video.take()),
                "videoFile" if s.video.is_none() => s.video = attr(e, "r:link"),
                "buNone" if para.is_some() => para_plain = true,
                "br" => {
                    if let Some(p) = para.as_mut() {
                        p.push('\n');
                    }
                }
                _ => {}
            }
        }
        // A group's shapes are measured in the group's own space: where that lies on the slide.
        if let (Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)), None, Some(group)) = (&event, shape.as_ref(), groups.last_mut()) {
            let pair = |a: &str, b: &str| (attr(e, a).and_then(|v| v.parse().ok()).unwrap_or(0i64), attr(e, b).and_then(|v| v.parse().ok()).unwrap_or(0i64));
            match local(e.name()).as_str() {
                "off" => group.off = pair("x", "y"),
                "ext" if attr(e, "cx").is_some() => group.ext = pair("cx", "cy"),
                "chOff" => group.inner_off = pair("x", "y"),
                "chExt" => group.inner_ext = pair("cx", "cy"),
                _ => {}
            }
        }
        match event {
            Ok(XmlEvent::Start(e)) => {
                let name = local(e.name());
                match name.as_str() {
                    "sp" | "pic" | "cxnSp" if shape.is_none() => {
                        shape = Some(ShapeIn { line: name == "cxnSp", ..ShapeIn::default() });
                        paint = Paint::None;
                        (in_look, in_ln, in_run_look, in_style) = (false, false, false, false);
                    }
                    "xfrm" if shape.is_some() => in_xfrm = true,
                    "p" if shape.is_some() => {
                        para = Some(String::new());
                        para_plain = false;
                    }
                    "cNvPr" => {
                        if let Some(s) = shape.as_mut().filter(|s| s.name.is_empty()) {
                            s.name = attr(&e, "name").unwrap_or_default();
                            s.id = attr(&e, "id").and_then(|v| v.parse().ok()).unwrap_or(0);
                        }
                    }
                    "r" => (run_bold, run_italic) = (false, false),
                    "t" if para.is_some() => {
                        in_t = true;
                        if let Some(p) = para.as_mut() {
                            p.push_str(&format!("{}{}", if run_bold { BOLD } else { "" }, if run_italic { ITALIC } else { "" }));
                        }
                    }
                    // A table is read as a table.
                    "tbl" if shape.is_some() => {
                        if let Some(s) = shape.as_mut() {
                            s.table = Some((Vec::new(), true));
                        }
                    }
                    "tr" => {
                        if let Some((rows, _)) = shape.as_mut().and_then(|s| s.table.as_mut()) {
                            rows.push(Vec::new());
                        }
                    }
                    "tc" if shape.as_ref().is_some_and(|s| s.table.is_some()) => cell = Some(String::new()),
                    "tblPr" => {
                        if let Some((_, header)) = shape.as_mut().and_then(|s| s.table.as_mut()) {
                            *header = attr(&e, "firstRow").is_some_and(|v| v == "1" || v == "true");
                        }
                    }
                    "graphicFrame" if shape.is_none() => {
                        shape = Some(ShapeIn::default());
                    }
                    "grpSp" if shape.is_none() => groups.push(Group::default()),
                    _ => {}
                }
            }
            Ok(XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "cNvPr" => {
                    if let Some(s) = shape.as_mut().filter(|s| s.name.is_empty()) {
                        s.name = attr(&e, "name").unwrap_or_default();
                        s.id = attr(&e, "id").and_then(|v| v.parse().ok()).unwrap_or(0);
                    }
                }
                "tblPr" => {
                    if let Some((_, header)) = shape.as_mut().and_then(|s| s.table.as_mut()) {
                        *header = attr(&e, "firstRow").is_some_and(|v| v == "1" || v == "true");
                    }
                }
                "tc" => {
                    if let Some(row) = shape.as_mut().and_then(|s| s.table.as_mut()).and_then(|(rows, _)| rows.last_mut()) {
                        row.push(String::new());
                    }
                }
                "off" if in_xfrm => {
                    off = (attr(&e, "x").and_then(|v| v.parse().ok()).unwrap_or(0), attr(&e, "y").and_then(|v| v.parse().ok()).unwrap_or(0));
                }
                "ext" if in_xfrm => {
                    if let Some(s) = shape.as_mut() {
                        s.at = Some((off.0, off.1, attr(&e, "cx").and_then(|v| v.parse().ok()).unwrap_or(0), attr(&e, "cy").and_then(|v| v.parse().ok()).unwrap_or(0)));
                    }
                }
                _ => {}
            },
            Ok(XmlEvent::Text(t)) if in_t => {
                if let Some(p) = para.as_mut() {
                    p.push_str(&t.decode().unwrap_or_default());
                }
            }
            Ok(XmlEvent::GeneralRef(r)) if in_t => {
                if let Some(p) = para.as_mut() {
                    let text = match r.resolve_char_ref() {
                        Ok(Some(c)) => c.to_string(),
                        _ => match r.decode().unwrap_or_default().as_ref() {
                            "amp" => "&".into(),
                            "lt" => "<".into(),
                            "gt" => ">".into(),
                            "quot" => "\"".into(),
                            "apos" => "'".into(),
                            _ => String::new(),
                        },
                    };
                    p.push_str(&text);
                }
            }
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "t" => {
                    if in_t {
                        if let Some(p) = para.as_mut() {
                            p.push_str(&format!("{}{}", if run_italic { ITALIC } else { "" }, if run_bold { BOLD } else { "" }));
                        }
                    }
                    in_t = false;
                }
                "xfrm" => in_xfrm = false,
                "spPr" => {
                    in_look = false;
                    paint = Paint::None;
                }
                "ln" => {
                    in_ln = false;
                    paint = Paint::None;
                }
                "rPr" | "defRPr" | "endParaRPr" => {
                    in_run_look = false;
                    paint = Paint::None;
                }
                "style" => in_style = false,
                "solidFill" | "gradFill" | "fillRef" | "fontRef" => paint = Paint::None,
                "p" => {
                    if let (Some(c), Some(p)) = (cell.as_mut(), para.as_ref()) {
                        if !c.is_empty() {
                            c.push('\n');
                        }
                        c.push_str(unmarked(p).trim());
                        para = None;
                    } else if let (Some(s), Some(p)) = (shape.as_mut(), para.take()) {
                        s.marked.push(marks_of(&p));
                        s.paragraphs.push(unmarked(&p));
                        s.plain.push(para_plain);
                    }
                }
                "tc" => {
                    if let (Some(c), Some(row)) = (cell.take(), shape.as_mut().and_then(|s| s.table.as_mut()).and_then(|(rows, _)| rows.last_mut())) {
                        row.push(c);
                    }
                }
                "sp" | "pic" | "cxnSp" | "graphicFrame" => {
                    if let Some(mut s) = shape.take() {
                        s.at = s.at.map(|at| groups.iter().rev().fold(at, |at, g| g.place(at)));
                        out.push(s);
                    }
                }
                "grpSp" => {
                    groups.pop();
                }
                _ => {}
            },
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// A PowerPoint file's slides. Pictures are named for the page's files folder `files` (as `<files>/<name>` links).
pub fn pptx_to_deck(bytes: &[u8]) -> Result<DeckIn, String> {
    if bytes.len() > MAX_PPTX {
        return Err("that PowerPoint file is too big (100 MB at most)".into());
    }
    let not_pptx = || "that is not a PowerPoint file (.pptx)".to_owned();
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| not_pptx())?;
    let mut budget = MAX_UNPACKED;
    let presentation = part(&mut archive, "ppt/presentation.xml", &mut budget).ok_or_else(not_pptx)?;
    let rels = rels_of(&mut archive, "ppt/presentation.xml", &mut budget);
    let (mut size_w, mut size_h) = (SLIDE_W, SLIDE_H);
    let mut order: Vec<String> = Vec::new();
    let mut reader = Reader::from_reader(presentation.as_slice());
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "sldId" => {
                    if let Some((target, _)) = attr(&e, "r:id").and_then(|id| rels.get(&id)) {
                        order.push(target.clone());
                    }
                }
                "sldSz" => {
                    size_w = attr(&e, "cx").and_then(|v| v.parse().ok()).filter(|v: &i64| *v > 0).unwrap_or(SLIDE_W);
                    size_h = attr(&e, "cy").and_then(|v| v.parse().ok()).filter(|v: &i64| *v > 0).unwrap_or(SLIDE_H);
                }
                _ => {}
            },
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    if order.is_empty() {
        return Err("that PowerPoint file has no slides".into());
    }
    let pct = |v: i64, of: i64| (v as f64 / of as f64 * 10_000.0).round() / 100.0;
    // The theme the first master uses: the colours shapes name by role.
    let theme_part = rels.values().find(|(_, kind)| kind == "theme").and_then(|(t, _)| part(&mut archive, t, &mut budget)).or_else(|| part(&mut archive, "ppt/theme/theme1.xml", &mut budget)).unwrap_or_default();
    let theme = theme_colours(&theme_part);
    // Each slide's background colour, and those of layouts and masters already read (by their part).
    let mut backgrounds: Vec<Option<String>> = Vec::new();
    let mut behind: HashMap<String, Option<String>> = HashMap::new();
    // Each layout's background picture (its own or its master's), by the layout's part.
    let mut backdrops: HashMap<String, Option<String>> = HashMap::new();
    let mut slides = Vec::new();
    let mut pictures: Vec<(String, Vec<u8>)> = Vec::new();
    let mut taken: HashMap<String, String> = HashMap::new();
    for path in order.into_iter().take(MAX_SLIDES) {
        let Some(xml) = part(&mut archive, &path, &mut budget) else { continue };
        let slide_rels = rels_of(&mut archive, &path, &mut budget);
        let mut slide = SlideIn { skip: String::from_utf8_lossy(&xml[..xml.len().min(2000)]).contains(" show=\"0\""), ..SlideIn::default() };
        slide.transition = transition_of(&xml).to_owned();
        // The slide's own background, or its layout's, or its master's.
        let mut background = background_of(&xml, &theme);
        if background.is_none() {
            if let Some(layout) = slide_rels.values().find(|(_, kind)| kind == "slideLayout").map(|(t, _)| t.clone()) {
                background = match behind.get(&layout) {
                    Some(known) => known.clone(),
                    None => {
                        let mut found = part(&mut archive, &layout, &mut budget).and_then(|x| background_of(&x, &theme));
                        if found.is_none() {
                            let master = rels_of(&mut archive, &layout, &mut budget).into_values().find(|(_, kind)| kind == "slideMaster").map(|(t, _)| t);
                            found = master.and_then(|m| part(&mut archive, &m, &mut budget)).and_then(|x| background_of(&x, &theme));
                        }
                        behind.insert(layout, found.clone());
                        found
                    }
                };
            }
        }
        backgrounds.push(background);
        // A picture behind the slide: its own, else its layout's, else its master's (each part's link read by its
        // own relationships).
        let mut backdrop: Option<String> = None;
        match backdrop_of(&xml) {
            Some(rel) => backdrop = rel.and_then(|r| slide_rels.get(&r).map(|(t, _)| t.clone())),
            None => {
                if let Some(layout) = slide_rels.values().find(|(_, kind)| kind == "slideLayout").map(|(t, _)| t.clone()) {
                    backdrop = match backdrops.get(&layout) {
                        Some(known) => known.clone(),
                        None => {
                            let layout_rels = rels_of(&mut archive, &layout, &mut budget);
                            let mut found = part(&mut archive, &layout, &mut budget).and_then(|x| backdrop_of(&x)).map(|r| r.and_then(|r| layout_rels.get(&r).map(|(t, _)| t.clone())));
                            if found.is_none() {
                                if let Some(master) = layout_rels.values().find(|(_, kind)| kind == "slideMaster").map(|(t, _)| t.clone()) {
                                    let master_rels = rels_of(&mut archive, &master, &mut budget);
                                    found = part(&mut archive, &master, &mut budget).and_then(|x| backdrop_of(&x)).map(|r| r.and_then(|r| master_rels.get(&r).map(|(t, _)| t.clone())));
                                }
                            }
                            let found = found.flatten();
                            backdrops.insert(layout, found.clone());
                            found
                        }
                    };
                }
            }
        }
        if let Some(target) = backdrop {
            slide.background = match taken.get(&target) {
                Some(name) => Some(name.clone()),
                None if pictures.len() < MAX_PICTURES => part(&mut archive, &target, &mut budget).and_then(|bytes| {
                    let ext = media_ext(&bytes)?;
                    let name = format!("slide background {}.{}", pictures.iter().filter(|(n, _)| n.starts_with("slide background")).count() + 1, if ext == "jpeg" { "jpg" } else { ext });
                    taken.insert(target.clone(), name.clone());
                    pictures.push((name.clone(), bytes));
                    Some(name)
                }),
                None => None,
            };
        }
        let built = built_by_paragraph(&xml);
        for shape in shapes_of(&xml, &theme) {
            let words: Vec<String> = shape.paragraphs.iter().map(|p| p.trim().to_owned()).collect();
            let marked: Vec<String> = shape.marked.iter().map(|p| p.trim().to_owned()).collect();
            let has_words = words.iter().any(|w| !w.is_empty());
            if let Some((rows, header)) = &shape.table {
                // A table keeps its place and its cells, as a Slides table (at most 20 rows of 10).
                let rows: Vec<Vec<String>> = rows.iter().filter(|r| !r.is_empty()).take(20).map(|r| r.iter().take(10).map(|c| c.chars().take(200).collect()).collect()).collect();
                if let (false, Some((x, y, w, h))) = (rows.is_empty(), shape.at) {
                    slide.boxes.push(serde_json::json!({ "kind": "table", "x": pct(x, size_w), "y": pct(y, size_h), "w": pct(w, size_w), "h": pct(h, size_h), "table": { "rows": rows, "header": header } }));
                }
                continue;
            }
            if let Some(rel) = &shape.chart {
                let Some((target, _)) = slide_rels.get(rel).filter(|(_, kind)| kind == "chart") else { continue };
                let Some((chart, title)) = part(&mut archive, target, &mut budget).and_then(|xml| read_chart(&xml)) else { continue };
                // One in a layout's place says no place of its own: it goes where a new chart does.
                let (x, y, w, h) = shape.at.filter(|a| a.2 > 0 && a.3 > 0).map_or((20.0, 22.0, 60.0, 64.0), |(x, y, w, h)| (pct(x, size_w), pct(y, size_h), pct(w, size_w), pct(h, size_h)));
                // A Slides chart has no title: its words stay over it, in a text box.
                let over = if title.is_empty() { 0.0 } else { (h * 0.2).min(8.0) };
                if over > 0.0 {
                    slide.boxes.push(serde_json::json!({ "kind": "text", "x": x, "y": y, "w": w, "h": over, "text": title }));
                }
                slide.boxes.push(serde_json::json!({ "kind": "chart", "x": x, "y": y + over, "w": w, "h": h - over, "chart": chart }));
                continue;
            }
            match shape.placeholder.as_deref() {
                Some("title" | "ctrTitle") if slide.title.is_empty() && has_words => slide.title = words.iter().filter(|w| !w.is_empty()).cloned().collect::<Vec<_>>().join(" "),
                Some("body" | "subTitle" | "obj") if has_words => {
                    let before = slide.bullets.len();
                    // Paragraphs without a bullet are the slide's text; the rest its bullets.
                    for (w, plain) in marked.into_iter().zip(shape.plain.iter().copied().chain(std::iter::repeat(false))) {
                        if w.is_empty() {
                            continue;
                        }
                        if plain {
                            if !slide.text.is_empty() {
                                slide.text.push('\n');
                            }
                            slide.text.push_str(&w);
                        } else {
                            slide.bullets.push(w.replace('\n', " "));
                        }
                    }
                    if slide.bullets.len() > before && built.contains(&shape.id) {
                        slide.build = true;
                    }
                }
                // The kicker over a title, as Slides saves it.
                None if shape.name.starts_with("Kicker") && slide.kicker.is_empty() && has_words => slide.kicker = words.join(" ").trim().to_owned(),
                Some("sldNum" | "dt" | "ftr" | "hdr") => {}
                // A clip in the file comes back as a Video box in its place; one linked outside the file is left out.
                _ if shape.video.is_some() => {
                    let Some((target, _)) = shape.video.as_ref().and_then(|id| slide_rels.get(id)) else { continue };
                    let Some(ext) = target.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).filter(|e| matches!(e.as_str(), "mp4" | "m4v" | "mov" | "webm")) else { continue };
                    let Some((x, y, w, h)) = shape.at.filter(|a| a.2 > 0 && a.3 > 0) else { continue };
                    let name = match taken.get(target) {
                        Some(name) => name.clone(),
                        None => {
                            let Some(bytes) = part(&mut archive, target, &mut budget) else { continue };
                            let name = format!("slide video {}.{ext}", pictures.iter().filter(|(n, _)| n.starts_with("slide video")).count() + 1);
                            taken.insert(target.clone(), name.clone());
                            pictures.push((name.clone(), bytes));
                            name
                        }
                    };
                    slide.boxes.push(serde_json::json!({ "kind": "video", "x": pct(x, size_w), "y": pct(y, size_h), "w": pct(w, size_w), "h": pct(h, size_h), "src": name }));
                }
                // The first large picture is the slide's own (Slides lays it out beside the words); each one after it
                // comes in as a Picture box where it was.
                _ if shape.picture.is_some() => {
                    let Some((target, _)) = shape.picture.as_ref().and_then(|id| slide_rels.get(id)) else { continue };
                    let name = match taken.get(target) {
                        Some(name) => name.clone(),
                        None => {
                            if pictures.len() >= MAX_PICTURES {
                                continue;
                            }
                            let Some(bytes) = part(&mut archive, target, &mut budget) else { continue };
                            let Some(ext) = media_ext(&bytes) else { continue };
                            let name = format!("slide picture {}.{}", pictures.len() + 1, if ext == "jpeg" { "jpg" } else { ext });
                            taken.insert(target.clone(), name.clone());
                            pictures.push((name.clone(), bytes));
                            name
                        }
                    };
                    // A small one (a logo, an icon) or a cropped one is no slide's main picture; a low one that has the
                    // right side to itself (a wide diagram beside the words) is.
                    let main = shape.crop == [0; 4]
                        && shape.at.is_none_or(|(x, _, w, h)| {
                            let (left, wide) = (x as f64 / size_w as f64, w as f64 / size_w as f64);
                            wide * (h as f64 / size_h as f64) >= 0.1 || (left >= 0.5 && wide >= 0.35)
                        });
                    if slide.picture.is_none() && main && !shape.name.starts_with(PICTURE_BOX) {
                        slide.picture = Some(name);
                    } else if let Some((x, y, w, h)) = shape.at.filter(|a| a.2 > 0 && a.3 > 0) {
                        if slide.boxes.len() < MAX_BOXES {
                            let mut b = serde_json::json!({ "kind": "picture", "x": pct(x, size_w), "y": pct(y, size_h), "w": pct(w, size_w), "h": pct(h, size_h), "src": name });
                            if shape.crop != [0; 4] {
                                b["crop"] = serde_json::json!(shape.crop.map(|v| f64::from(v) / 10.0));
                            }
                            slide.boxes.push(b);
                        }
                    }
                }
                // A line, a rectangle or an ellipse comes in as that Slides shape, with its colours and its words.
                _ if shape.at.is_some() && shape_kind(&shape, has_words).is_some_and(|k| k != "text") => {
                    let (Some(kind), Some((x, y, w, h))) = (shape_kind(&shape, has_words), shape.at) else { continue };
                    if (kind == "line" && w <= 0 && h <= 0) || (kind != "line" && (w <= 0 || h <= 0)) {
                        continue;
                    }
                    let mut b = serde_json::json!({ "kind": kind, "x": pct(x, size_w), "y": pct(y, size_h), "w": pct(w, size_w), "h": pct(h, size_h) });
                    let fill = if kind == "line" { shape.stroke.as_ref().or(shape.fill.as_ref()) } else { shape.fill.as_ref().filter(|_| !shape.no_fill) };
                    if let Some(f) = fill {
                        b["fill"] = Value::String(format!("#{f}"));
                    }
                    if kind == "line" && shape.flip {
                        b["flip"] = Value::Bool(true);
                    }
                    if kind != "line" && has_words {
                        b["text"] = Value::String(marked.join("\n").trim().chars().take(2000).collect());
                        words_look(&shape, &mut b);
                    }
                    slide.boxes.push(b);
                }
                _ if has_words => match shape.at {
                    // A text box keeps its place on the slide, as a Slides text box, with its words' colour and size.
                    Some((x, y, w, h)) if w > 0 && h > 0 => {
                        let mut b = serde_json::json!({ "kind": "text", "x": pct(x, size_w), "y": pct(y, size_h), "w": pct(w, size_w), "h": pct(h, size_h), "text": marked.join("\n").chars().take(2000).collect::<String>() });
                        words_look(&shape, &mut b);
                        slide.boxes.push(b);
                    }
                    _ => {
                        if !slide.text.is_empty() {
                            slide.text.push('\n');
                        }
                        slide.text.push_str(&marked.join("\n"));
                    }
                },
                _ => {}
            }
        }
        if let Some(notes_path) = slide_rels.values().find(|(_, kind)| kind == "notesSlide").map(|(t, _)| t.clone()) {
            if let Some(notes_xml) = part(&mut archive, &notes_path, &mut budget) {
                let notes: Vec<String> = shapes_of(&notes_xml, &theme).into_iter().filter(|s| s.placeholder.as_deref() == Some("body")).flat_map(|s| s.paragraphs).collect();
                slide.notes = notes.join("\n").trim().to_owned();
            }
        }
        slides.push(slide);
    }
    if slides.is_empty() {
        return Err("that PowerPoint file has no slides".into());
    }
    // The look: a palette and a style a slide from the backgrounds, fonts from the theme. A deck Mobius wrote names
    // its accent by its slides alone; another's theme gives its first accent colour.
    let (palette, styles, mut accent) = look_of(&backgrounds);
    for (slide, style) in slides.iter_mut().zip(styles) {
        slide.style = style.to_owned();
    }
    let ours = String::from_utf8_lossy(&theme_part[..theme_part.len().min(400)]).contains("name=\"Mobius\"");
    if accent.is_none() && !ours {
        accent = theme.get("accent1").map(|c| format!("#{c}"));
    }
    let (heading, body) = theme_fonts(&theme_part);
    let mut look: Vec<String> = Vec::new();
    if palette != "classic" {
        look.push(format!("\"palette\":\"{palette}\""));
    }
    for (key, font) in [("heading", heading), ("body", body)] {
        let kind = font.as_deref().map_or("sans", font_kind);
        if kind != "sans" {
            look.push(format!("\"{key}\":\"{kind}\""));
        }
    }
    if let Some(accent) = accent {
        look.push(format!("\"accent\":\"{accent}\""));
    }
    let theme = if look.is_empty() { String::new() } else { format!("<!-- theme: {{{}}} -->", look.join(",")) };
    Ok(DeckIn { slides, pictures, theme })
}

/// Which Slides box a PowerPoint shape is: a connector or a line is a line; an ellipse an ellipse; a rectangle (or any
/// other outline) with a fill of its own a rectangle; words alone a text box; nothing to show, nothing.
fn shape_kind(shape: &ShapeIn, has_words: bool) -> Option<&'static str> {
    let filled = shape.fill.is_some() && !shape.no_fill;
    if shape.line || matches!(shape.geom.as_str(), "line" | "straightConnector1") {
        Some("line")
    } else if shape.geom == "ellipse" && (filled || shape.stroke.is_some() || has_words) {
        Some("ellipse")
    } else if filled || (matches!(shape.geom.as_str(), "roundRect") && (shape.stroke.is_some() || has_words) && !shape.no_fill) {
        Some("rect")
    } else if has_words {
        Some("text")
    } else {
        None
    }
}

/// A box's words in their own colour and size, where the file gives them (the size as Slides counts it: 1 is the
/// slide's body text).
fn words_look(shape: &ShapeIn, b: &mut Value) {
    if let Some(ink) = &shape.ink {
        b["color"] = Value::String(format!("#{ink}"));
    }
    if let Some(size) = shape.pt.map(|pt| (pt / (1.5 * EM_PT) * 100.0).round() / 100.0).filter(|s| (s - 1.0).abs() > 0.02) {
        b["size"] = serde_json::json!(size.clamp(0.3, 12.0));
    }
}

/// Slides read from PowerPoint as a deck's Markdown (slides-format.ts), pictures linked in `files`.
pub fn deck_markdown(slides: &[SlideIn], files: &str) -> String {
    let link = |name: &str| format!("{}/{}", files, name).replace(' ', "%20");
    let one_line = |s: &str| s.replace('\n', " ").trim().to_owned();
    let chunks: Vec<String> = slides
        .iter()
        .map(|s| {
            let mut lines: Vec<String> = Vec::new();
            if !s.style.is_empty() {
                lines.push(format!("<!-- style: {} -->", s.style));
            }
            if s.skip {
                lines.push("<!-- skip -->".into());
            }
            if !s.transition.is_empty() {
                lines.push(format!("<!-- transition: {} -->", s.transition));
            }
            if s.build && !s.bullets.is_empty() {
                lines.push("<!-- build -->".into());
            }
            if let Some(b) = &s.background {
                lines.push(format!("<!-- background: {} -->", link(b)));
            }
            if !s.kicker.trim().is_empty() {
                lines.push(format!("### {}", one_line(&s.kicker)));
            }
            if !s.title.trim().is_empty() {
                lines.push(format!("## {}", one_line(&s.title)));
            }
            for b in &s.bullets {
                lines.push(format!("- {}", one_line(b)));
            }
            if let Some(p) = &s.picture {
                lines.push(String::new());
                lines.push(format!("![]({})", link(p)));
            }
            let text: Vec<String> = s
                .text
                .lines()
                .map(|l| {
                    let t = l.trim_end();
                    let risky = t.trim() == "---" || t.trim_start().starts_with('#') || t.trim_start().starts_with("<!--") || t.trim_start().to_lowercase().starts_with("notes:") || t.trim_start().starts_with("![") || t.trim_start().starts_with("- ");
                    // A zero-width space in front keeps such a line as words, not a deck line (split, notes, bullet).
                    if risky { format!("\u{200b}{}", t.trim_start()) } else { t.to_owned() }
                })
                .collect();
            let text = text.join("\n").trim().to_owned();
            if !text.is_empty() {
                lines.push(String::new());
                lines.push(text);
            }
            if !s.boxes.is_empty() {
                lines.push(String::new());
                for b in &s.boxes {
                    // A clip's box names its file; in the deck it links it in the files folder, as a picture is.
                    let mut b = b.clone();
                    if b["kind"] == "video" || b["kind"] == "picture" {
                        if let Some(name) = b["src"].as_str().map(str::to_owned) {
                            b["src"] = Value::String(link(&name));
                        }
                    }
                    lines.push(format!("<!-- box: {} -->", b.to_string().replace("--", "-\\u002d")));
                }
            }
            if !s.notes.trim().is_empty() {
                lines.push(String::new());
                lines.push("Notes:".into());
                lines.push(s.notes.trim().to_owned());
            }
            if lines.is_empty() { "<!-- slide -->".to_owned() } else { lines.join("\n") }
        })
        .collect();
    format!("{}\n", chunks.join("\n\n---\n\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tiny_png() -> Vec<u8> {
        // A 4x3 PNG header is all picture_size and the media check read.
        let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        b.extend_from_slice(&4u32.to_be_bytes());
        b.extend_from_slice(&3u32.to_be_bytes());
        b.extend_from_slice(&[8, 6, 0, 0, 0]);
        b
    }

    #[test]
    fn a_deck_goes_to_powerpoint_and_back() {
        let deck = json!({ "title": "Offsite", "slides": [
            { "bg": { "from": "#5856d6", "to": "#2c2a6e", "angle": 160 }, "ink": "#ffffff", "heading": "Georgia", "body": "Arial", "kicker": "Offsite 2027", "title": "Lisbon, together", "bullets": [], "text": "", "notes": "Welcome everyone.\nThirty seconds.", "picture": "", "fit": "", "skip": false, "transition": "push", "boxes": [] },
            { "bg": { "from": "#fff8f0" }, "ink": "#1d1a2e", "heading": "Arial", "body": "Arial", "kicker": "", "title": "Plan & budget", "bullets": ["Three days", "Eight <people>"], "text": "Doors at 9", "notes": "", "picture": "Deck files/photo.png", "fit": "side", "skip": true, "transition": "dissolve",
              "boxes": [ { "kind": "text", "x": 10, "y": 70, "w": 40, "h": 12, "text": "Bring shoes", "size": 2, "font": "Georgia" }, { "kind": "rect", "x": 60, "y": 20, "w": 30, "h": 30, "fill": "#ffcc00" }, { "kind": "line", "x": 5, "y": 5, "w": 20, "h": 0, "flip": true }, { "kind": "table", "x": 10, "y": 30, "w": 50, "h": 30, "fill": "#0a84ff", "table": { "header": true, "rows": [["Day", "Where"], ["Mon", "Lisbon & <Porto>"], ["", "Faro"]] } } ] },
        ] });
        let png = tiny_png();
        let bytes = deck_to_pptx(&deck, &|link| (link == "Deck files/photo.png").then(|| png.clone())).expect("written");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_slice())).expect("a zip");
        let mut second = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("ppt/slides/slide2.xml").expect("slide 2"), &mut second).expect("text");
        assert!(second.contains(" show=\"0\""), "a skipped slide is hidden");
        assert!(second.contains("Plan &amp; budget") && second.contains("Eight &lt;people&gt;"));
        assert!(second.contains("prst=\"roundRect\"") && second.contains("FFCC00"));
        assert!(second.contains("typeface=\"Georgia\""), "the box in its own font");
        assert!(second.contains("<a:srcRect"), "the picture is cropped to fill its 4:3 frame");
        assert!(archive.by_name("ppt/media/image1.png").is_ok());
        assert!(archive.by_name("ppt/notesSlides/notesSlide1.xml").is_ok());
        assert!(archive.by_name("ppt/notesSlides/notesSlide2.xml").is_err(), "no notes, no notes page");

        let back = pptx_to_deck(&bytes).expect("read back");
        assert_eq!(back.slides.len(), 2);
        assert_eq!(back.slides[0].notes, "Welcome everyone.\nThirty seconds.");
        assert!(!back.slides[0].skip && back.slides[1].skip);
        assert_eq!(back.pictures.len(), 1);
        assert_eq!(back.slides[1].picture.as_deref(), Some("slide picture 1.png"));
        // The layout's words come back as the kicker, title, bullets and text; the box keeps its place.
        assert_eq!((back.slides[0].kicker.as_str(), back.slides[0].title.as_str()), ("Offsite 2027", "Lisbon, together"));
        let second = &back.slides[1];
        assert_eq!((second.title.as_str(), second.bullets.clone(), second.text.as_str()), ("Plan & budget", vec!["Three days".to_owned(), "Eight <people>".to_owned()], "Doors at 9"));
        assert_eq!(second.boxes.len(), 4, "{:?}", second.boxes);
        // The table comes back as a table, its cells and header row kept.
        assert_eq!(second.boxes[3]["kind"], "table");
        assert_eq!(second.boxes[3]["table"], serde_json::json!({ "rows": [["Day", "Where"], ["Mon", "Lisbon & <Porto>"], ["", "Faro"]], "header": true }));
        assert_eq!((second.boxes[3]["x"].as_f64(), second.boxes[3]["y"].as_f64()), (Some(10.0), Some(30.0)));
        // The text box keeps its place, its words' size and the colour they were drawn in.
        assert_eq!(second.boxes[0], json!({ "kind": "text", "x": 10.0, "y": 70.0, "w": 40.0, "h": 12.0, "text": "Bring shoes", "size": 2.0, "color": "#1d1a2e" }));
        // The shapes come back as shapes: the rectangle with its fill, the line running up, in the colour it was drawn.
        assert_eq!(second.boxes[1], json!({ "kind": "rect", "x": 60.0, "y": 20.0, "w": 30.0, "h": 30.0, "fill": "#ffcc00" }));
        assert_eq!(second.boxes[2], json!({ "kind": "line", "x": 5.0, "y": 5.0, "w": 20.0, "h": 0.0, "fill": "#1d1a2e", "flip": true }));
        // The look comes back: the accent slide and its push, the serif headings; the plain slide stays plain.
        assert_eq!((back.slides[0].style.as_str(), back.slides[0].transition.as_str(), back.slides[1].style.as_str(), back.slides[1].transition.as_str()), ("accent", "push", "", ""));
        assert_eq!(back.theme, "<!-- theme: {\"heading\":\"serif\"} -->");
        assert!(back.markdown("Deck files").starts_with("<!-- theme: {\"heading\":\"serif\"} -->\n\n<!-- style: accent -->\n<!-- transition: push -->\n### Offsite 2027"));
        assert!(deck_markdown(&back.slides, "Deck files").starts_with("<!-- style: accent -->\n<!-- transition: push -->\n### Offsite 2027\n## Lisbon, together\n\nNotes:\nWelcome everyone.\nThirty seconds.\n\n---\n\n<!-- skip -->\n## Plan & budget\n- Three days\n- Eight <people>\n\n![](Deck%20files/slide%20picture%201.png)\n\nDoors at 9\n\n<!-- box: "));
    }

    #[test]
    fn powerpoints_own_shapes_come_in_with_their_colours() {
        let theme: HashMap<String, String> = theme_colours(b"<a:theme><a:themeElements><a:clrScheme name=\"Office\"><a:dk1><a:sysClr val=\"windowText\" lastClr=\"000000\"/></a:dk1><a:lt1><a:sysClr val=\"window\" lastClr=\"FFFFFF\"/></a:lt1><a:accent1><a:srgbClr val=\"4472C4\"/></a:accent1><a:accent2><a:srgbClr val=\"ED7D31\"/></a:accent2></a:clrScheme><a:fontScheme><a:srgbClr val=\"123456\"/></a:fontScheme></a:themeElements></a:theme>");
        assert_eq!((theme["accent1"].as_str(), theme["tx1"].as_str(), theme["bg1"].as_str(), theme.len()), ("4472c4", "000000", "ffffff", 6));
        let frame = "<a:xfrm><a:off x=\"1219200\" y=\"685800\"/><a:ext cx=\"2438400\" cy=\"1371600\"/></a:xfrm>";
        let style = "<p:style><a:lnRef idx=\"2\"><a:schemeClr val=\"accent2\"><a:shade val=\"50000\"/></a:schemeClr></a:lnRef><a:fillRef idx=\"1\"><a:schemeClr val=\"accent1\"/></a:fillRef><a:effectRef idx=\"0\"><a:schemeClr val=\"accent2\"/></a:effectRef><a:fontRef idx=\"minor\"><a:schemeClr val=\"lt1\"/></a:fontRef></p:style>";
        let words = |text: &str, look: &str| format!("<p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang=\"en-US\" {look}</a:rPr><a:t>{text}</a:t></a:r></a:p></p:txBody>");
        let xml = format!(
            "<p:sld><p:cSld><p:spTree>\
             <p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"Oval 1\"/></p:nvSpPr><p:spPr>{frame}<a:prstGeom prst=\"ellipse\"><a:avLst/></a:prstGeom></p:spPr>{style}{}</p:sp>\
             <p:sp><p:nvSpPr><p:cNvPr id=\"3\" name=\"Rectangle 2\"/></p:nvSpPr><p:spPr>{frame}<a:prstGeom prst=\"rect\"/><a:gradFill><a:gsLst><a:gs pos=\"0\"><a:schemeClr val=\"accent2\"/></a:gs><a:gs pos=\"100000\"><a:srgbClr val=\"000000\"/></a:gs></a:gsLst></a:gradFill><a:ln><a:solidFill><a:srgbClr val=\"FF0000\"/></a:solidFill></a:ln></p:spPr></p:sp>\
             <p:sp><p:nvSpPr><p:cNvPr id=\"4\" name=\"TextBox 3\"/><p:cNvSpPr txBox=\"1\"/></p:nvSpPr><p:spPr>{frame}<a:prstGeom prst=\"rect\"/><a:noFill/></p:spPr>{}</p:sp>\
             <p:cxnSp><p:nvCxnSpPr><p:cNvPr id=\"5\" name=\"Connector 4\"/></p:nvCxnSpPr><p:spPr><a:xfrm flipV=\"1\"><a:off x=\"0\" y=\"0\"/><a:ext cx=\"1219200\" cy=\"685800\"/></a:xfrm><a:prstGeom prst=\"straightConnector1\"/><a:ln w=\"12700\"><a:solidFill><a:schemeClr val=\"tx1\"/></a:solidFill></a:ln></p:spPr>{style}</p:cxnSp>\
             <p:sp><p:nvSpPr><p:cNvPr id=\"6\" name=\"Outline only\"/></p:nvSpPr><p:spPr>{frame}<a:prstGeom prst=\"rect\"/><a:noFill/></p:spPr></p:sp>\
             <p:sp><p:nvSpPr><p:cNvPr id=\"7\" name=\"Soft\"/></p:nvSpPr><p:spPr>{frame}<a:prstGeom prst=\"roundRect\"/><a:solidFill><a:srgbClr val=\"1D1A2E\"><a:alpha val=\"16000\"/></a:srgbClr></a:solidFill></p:spPr>{}</p:sp>\
             </p:spTree></p:cSld></p:sld>",
            words("Go", "sz=\"2400\">"),
            words("Plain words", "sz=\"2160\"><a:solidFill><a:srgbClr val=\"C00000\"/></a:solidFill>"),
            words("Soft", "dirty=\"0\">")
        );
        let got = shapes_of(xml.as_bytes(), &theme);
        let kinds: Vec<Option<&str>> = got.iter().map(|s| shape_kind(s, s.paragraphs.iter().any(|p| !p.trim().is_empty()))).collect();
        assert_eq!(kinds, vec![Some("ellipse"), Some("rect"), Some("text"), Some("line"), None, Some("rect")]);
        // The oval takes its fill and its words' colour from its style (the theme's accent and light), not the outline's.
        assert_eq!((got[0].fill.as_deref(), got[0].ink.as_deref(), got[0].pt, got[0].stroke.as_deref()), (Some("4472c4"), Some("ffffff"), Some(24.0), None));
        // A gradient gives its first stop; the outline's colour stays the outline's.
        assert_eq!((got[1].fill.as_deref(), got[1].stroke.as_deref()), (Some("ed7d31"), Some("ff0000")));
        // A text box: no fill, its words' own colour, and a size that is Slides' own 1.
        let mut b = json!({});
        words_look(&got[2], &mut b);
        assert_eq!((got[2].no_fill, b), (true, json!({ "color": "#c00000" })));
        // The connector is a line running up, in its outline's colour (not its style's fill).
        assert_eq!((got[3].line, got[3].flip, got[3].stroke.as_deref()), (true, true, Some("000000")));
        // A see-through fill is Slides' soft fill: a rectangle with no colour of its own.
        assert_eq!((got[5].fill.as_deref(), got[5].no_fill), (None, false));
    }

    #[test]
    fn bold_and_italic_marks_read_as_runs_by_the_same_rules_as_the_editor() {
        let r = |t: &str| word_runs(t).into_iter().map(|(w, b, i)| format!("{}{w}{}", if b { "B:" } else { "" }, if i { ":I" } else { "" })).collect::<Vec<_>>();
        assert_eq!(r("Sales **up** by *a lot*"), ["Sales ", "B:up", " by ", "a lot:I"]);
        assert_eq!(r("***both*** then"), ["B:both:I", " then"]);
        assert_eq!(r("2 * 3 * 4 and a ** b"), ["2 * 3 * 4 and a ** b"]);
        assert_eq!(r("**left open"), ["**left open"]);
        assert_eq!(r("**a*b*c**"), ["B:a", "B:b:I", "B:c"]);
        assert_eq!(marks_of("Sales \u{2}up \u{2}\u{2}now\u{2} by \u{3}a lot\u{3}"), "Sales **up now** by *a lot*");
        assert_eq!(marks_of("\u{2}\u{3}both\u{3}\u{2} and \u{2}\u{2}"), "***both*** and ");
    }

    #[test]
    fn bold_and_italic_words_go_to_powerpoint_as_runs_and_back() {
        let deck = json!({ "title": "Talk", "slides": [
            { "bg": { "from": "#ffffff" }, "ink": "#1d1a2e", "title": "Results", "bullets": ["Sales **up** by *a lot*", "Plain one"], "text": "Ask **why**", "boxes": [
                { "kind": "text", "x": 10, "y": 70, "w": 40, "h": 10, "text": "A ***key*** note" } ] },
        ] });
        let bytes = deck_to_pptx(&deck, &|_| None).expect("written");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_slice())).expect("a zip");
        let mut slide = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("ppt/slides/slide1.xml").expect("slide 1"), &mut slide).expect("text");
        assert!(slide.contains("b=\"1\" dirty=\"0\"><a:solidFill><a:srgbClr val=\"1D1A2E\"/></a:solidFill><a:latin typeface=") || slide.contains("b=\"1\" dirty"), "{slide}");
        assert!(slide.contains("<a:t>up</a:t>") && slide.contains("i=\"1\""), "{slide}");
        assert!(!slide.contains("**") && !slide.contains("*a lot*"), "no marks left in the words: {slide}");
        let back = pptx_to_deck(&bytes).expect("read back");
        let s = &back.slides[0];
        assert_eq!(s.title, "Results", "the title's own bold is its look, not marks");
        assert_eq!(s.bullets, ["Sales **up** by *a lot*", "Plain one"]);
        assert_eq!(s.text, "Ask **why**");
        assert_eq!(s.boxes[0]["text"], "A ***key*** note");
    }

    #[test]
    fn a_slide_that_builds_brings_its_bullets_in_one_click_at_a_time_and_back() {
        let deck = json!({ "title": "Talk", "slides": [
            { "bg": { "from": "#ffffff" }, "ink": "#1d1a2e", "title": "Three things", "bullets": ["One", "Two", "Three"], "text": "Then questions", "build": true, "boxes": [] },
            { "bg": { "from": "#ffffff" }, "ink": "#1d1a2e", "title": "Still", "bullets": ["All at once"], "boxes": [] },
        ] });
        let bytes = deck_to_pptx(&deck, &|_| None).expect("written");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_slice())).expect("a zip");
        let mut first = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("ppt/slides/slide1.xml").expect("slide 1"), &mut first).expect("text");
        // One fade on a click for each bullet (not the text after them), the body animated by paragraph.
        assert_eq!(first.matches("nodeType=\"clickEffect\"").count(), 3);
        assert!(first.contains("<p:pRg st=\"0\" end=\"0\"/>") && first.contains("<p:pRg st=\"2\" end=\"2\"/>") && !first.contains("st=\"3\""));
        assert!(first.contains("filter=\"fade\"") && first.contains("build=\"p\""));
        let spid = first.split("<p:bldP spid=\"").nth(1).and_then(|r| r.split('"').next()).expect("a build");
        assert!(first.contains(&format!("<p:cNvPr id=\"{spid}\" name=\"Body {spid}\"/>")), "the build names the body");
        // Every timing node has its own id.
        let ids: Vec<&str> = first.split("<p:cTn id=\"").skip(1).filter_map(|r| r.split('"').next()).collect();
        assert_eq!(ids.len(), ids.iter().collect::<std::collections::HashSet<_>>().len());
        let mut second = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("ppt/slides/slide2.xml").expect("slide 2"), &mut second).expect("text");
        assert!(!second.contains("<p:timing>"));

        let back = pptx_to_deck(&bytes).expect("read back");
        assert!(back.slides[0].build && !back.slides[1].build);
        assert!(deck_markdown(&back.slides, "Deck files").starts_with("<!-- build -->\n## Three things\n- One"));
    }

    #[test]
    fn every_picture_goes_to_powerpoint_and_comes_back_in_its_place() {
        let deck = serde_json::json!({ "title": "Pictures", "slides": [
            { "title": "Two views", "picture": "Deck files/photo.png", "fit": "side", "boxes": [
                { "kind": "picture", "x": 10, "y": 50, "w": 40, "h": 40, "src": "Deck files/logo.png" },
                { "kind": "picture", "x": 60, "y": 5, "w": 10, "h": 10, "src": "Deck files/gone.png" } ] },
            { "title": "Only a box", "boxes": [ { "kind": "picture", "x": 5, "y": 20, "w": 90, "h": 60, "src": "Deck files/logo.png" } ] } ] });
        let png = tiny_png();
        let bytes = deck_to_pptx(&deck, &|link| matches!(link, "Deck files/photo.png" | "Deck files/logo.png").then(|| png.clone())).expect("written");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_slice())).unwrap();
        let mut one = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("ppt/slides/slide1.xml").unwrap(), &mut one).unwrap();
        // The slide's own picture, then the one in a box, named apart; the one whose file is gone is left out.
        assert_eq!(one.matches("<p:pic>").count(), 2, "{one}");
        assert!(one.contains("name=\"Picture box ") && one.contains("name=\"Picture 2\""), "{one}");
        let back = pptx_to_deck(&bytes).expect("read");
        assert!(back.slides[0].picture.is_some());
        let boxes: Vec<&Value> = back.slides[0].boxes.iter().filter(|b| b["kind"] == "picture").collect();
        assert_eq!(boxes.len(), 1);
        // The test picture is 4 by 3: whole in the middle of its 40 by 40 box, it is 30 wide on a 16:9 slide.
        let near = |v: &Value, want: f64| (v.as_f64().unwrap() - want).abs() < 0.2;
        assert!(near(&boxes[0]["x"], 15.0) && near(&boxes[0]["y"], 50.0) && near(&boxes[0]["w"], 30.0) && near(&boxes[0]["h"], 40.0), "{}", boxes[0]);
        assert!(boxes[0]["src"].as_str().is_some_and(|n| n.starts_with("slide picture ")));
        // A slide whose only picture is in a box keeps it in a box, where it was.
        assert!(back.slides[1].picture.is_none());
        assert_eq!(back.slides[1].boxes.iter().filter(|b| b["kind"] == "picture").count(), 1);
        let md = deck_markdown(&back.slides, "Deck files");
        assert!(md.contains("\"kind\":\"picture\"") && md.contains("\"src\":\"Deck"), "{md}");
        assert!(!back.pictures.is_empty());
    }

    #[test]
    fn a_background_picture_goes_behind_the_slide_and_comes_back_as_one() {
        let deck = serde_json::json!({ "title": "Backdrops", "slides": [
            { "title": "Over a photo", "bg": { "from": "#1d1a2e" }, "background": "Deck files/sky.png" },
            { "title": "Gone", "bg": { "from": "#1d1a2e" }, "background": "Deck files/gone.png" },
            { "title": "Plain", "bg": { "from": "#fff8f0" } } ] });
        let png = tiny_png();
        let bytes = deck_to_pptx(&deck, &|link| (link == "Deck files/sky.png").then(|| png.clone())).expect("written");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_slice())).unwrap();
        let read = |archive: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str| {
            let mut out = String::new();
            std::io::Read::read_to_string(&mut archive.by_name(name).unwrap(), &mut out).unwrap();
            out
        };
        let one = read(&mut archive, "ppt/slides/slide1.xml");
        // The 4:3 picture fills the 16:9 slide, its top and bottom cut, in place of the colour; no shape is added.
        assert!(one.contains("<p:bg><p:bgPr><a:blipFill dpi=\"0\" rotWithShape=\"1\"><a:blip r:embed=\"rId2\"/><a:srcRect t=\""), "{one}");
        assert!(!one.contains("<p:pic>") && !one.contains("solidFill><a:srgbClr val=\"1D1A2E\"/></a:solidFill><a:effectLst/></p:bgPr>"), "{one}");
        // A picture whose file is gone leaves the slide its colour.
        assert!(read(&mut archive, "ppt/slides/slide2.xml").contains("<p:bg><p:bgPr><a:solidFill>"));
        let back = pptx_to_deck(&bytes).expect("read");
        assert_eq!(back.slides[0].background.as_deref(), Some("slide background 1.png"));
        assert_eq!((back.slides[1].background.as_deref(), back.slides[2].background.as_deref()), (None, None));
        assert_eq!(back.pictures.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>(), vec!["slide background 1.png"]);
        let md = deck_markdown(&back.slides, "Deck files");
        assert!(md.contains("<!-- background: Deck%20files/slide%20background%201.png -->\n## Over a photo"), "{md}");
    }

    #[test]
    fn a_background_is_its_own_or_left_to_the_layout() {
        let ns = "xmlns:p=\"p\" xmlns:a=\"a\" xmlns:r=\"r\"";
        let none = format!("<p:sld {ns}><p:cSld><p:spTree/></p:cSld></p:sld>");
        let colour = format!("<p:sld {ns}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"112233\"/></a:solidFill></p:bgPr></p:bg><p:spTree/></p:cSld></p:sld>");
        let picture = format!("<p:sld {ns}><p:cSld><p:bg><p:bgPr><a:blipFill><a:blip r:embed=\"rId4\"/></a:blipFill></p:bgPr></p:bg><p:spTree><p:pic><p:blipFill><a:blip r:embed=\"rId9\"/></p:blipFill></p:pic></p:spTree></p:cSld></p:sld>");
        let shape_only = format!("<p:sld {ns}><p:cSld><p:spTree><p:pic><p:blipFill><a:blip r:embed=\"rId9\"/></p:blipFill></p:pic></p:spTree></p:cSld></p:sld>");
        assert_eq!(backdrop_of(none.as_bytes()), None);
        assert_eq!(backdrop_of(colour.as_bytes()), Some(None));
        assert_eq!(backdrop_of(picture.as_bytes()), Some(Some("rId4".into())));
        // A picture on the slide is not its background.
        assert_eq!(backdrop_of(shape_only.as_bytes()), None);
    }

    #[test]
    fn a_clip_goes_in_whole_with_its_poster_and_plays_when_clicked() {
        let poster = crate::photos::base64_encode(&tiny_png());
        let deck = serde_json::json!({ "title": "Clips", "slides": [
            { "title": "Watch", "boxes": [
                { "kind": "video", "x": 10, "y": 10, "w": 40, "h": 40, "src": "Deck files/demo.mp4", "png": poster },
                { "kind": "video", "x": 55, "y": 10, "w": 40, "h": 40, "src": "Deck files/web.webm", "png": poster },
                { "kind": "video", "x": 10, "y": 55, "w": 40, "h": 40, "src": "Deck files/gone.mp4", "png": poster },
                { "kind": "video", "x": 55, "y": 55, "w": 40, "h": 40, "src": "Deck files/demo.mp4" } ] } ] });
        let clip = b"\0\0\0\x18ftypmp42".to_vec();
        let bytes = deck_to_pptx(&deck, &|link| match link {
            "Deck files/demo.mp4" | "Deck files/web.webm" => Some(clip.clone()),
            _ => None,
        })
        .expect("written");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_slice())).expect("a zip");
        let read = |archive: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str| {
            let mut out = String::new();
            std::io::Read::read_to_string(&mut archive.by_name(name).expect(name), &mut out).expect("text");
            out
        };
        let slide = read(&mut archive, "ppt/slides/slide1.xml");
        let rels = read(&mut archive, "ppt/slides/_rels/slide1.xml.rels");
        // Only the MP4 that is there goes in as a clip; the WebM and the missing one stay as pictures; no poster, nothing.
        assert_eq!(slide.matches("<a:videoFile").count(), 1);
        assert_eq!(slide.matches("<p:pic>").count(), 3);
        assert!(slide.contains("<p:timing>") && slide.contains("<p:cMediaNode"));
        assert!(rels.contains("relationships/video\" Target=\"../media/media2.mp4\"") && rels.contains("2007/relationships/media\" Target=\"../media/media2.mp4\""));
        assert!(archive.by_name("ppt/media/media2.mp4").is_ok());
        assert!(read(&mut archive, "[Content_Types].xml").contains("Extension=\"mp4\" ContentType=\"video/mp4\""));
        assert!(slide_timing(&[], None).is_empty());

        // Read back, the clip is a Video box in its place, its file named for the deck's files folder.
        let back = pptx_to_deck(&bytes).expect("read back");
        let videos: Vec<&Value> = back.slides[0].boxes.iter().filter(|b| b["kind"] == "video").collect();
        assert_eq!(videos.len(), 1);
        assert_eq!((videos[0]["x"].as_f64(), videos[0]["w"].as_f64(), videos[0]["src"].as_str()), (Some(10.0), Some(40.0), Some("slide video 1.mp4")));
        assert!(back.pictures.iter().any(|(n, b)| n == "slide video 1.mp4" && *b == clip));
        assert!(deck_markdown(&back.slides, "Deck files").contains("\"src\":\"Deck%20files/slide%20video%201.mp4\""));
    }

    #[test]
    fn powerpoint_placeholders_read_as_title_bullets_and_notes() {
        let ns = "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\"";
        let pres = format!("<p:presentation {ns}><p:sldIdLst><p:sldId id=\"256\" r:id=\"rId9\"/></p:sldIdLst><p:sldSz cx=\"9144000\" cy=\"6858000\"/></p:presentation>");
        let pres_rels = "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId9\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide\" Target=\"slides/first.xml\"/></Relationships>";
        let slide = format!("<p:sld {ns}><p:cSld><p:spTree>
            <p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"Title\"/><p:cNvSpPr/><p:nvPr><p:ph type=\"title\"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Q3 &amp; Q4</a:t></a:r></a:p></p:txBody></p:sp>
            <p:sp><p:nvSpPr><p:cNvPr id=\"3\" name=\"Body\"/><p:cNvSpPr/><p:nvPr><p:ph idx=\"1\"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Grow </a:t></a:r><a:r><a:rPr b=\"1\"/><a:t>sales</a:t></a:r></a:p><a:p><a:r><a:t>---</a:t></a:r></a:p></p:txBody></p:sp>
            <p:sp><p:nvSpPr><p:cNvPr id=\"4\" name=\"Number\"/><p:cNvSpPr/><p:nvPr><p:ph type=\"sldNum\"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>7</a:t></a:r></a:p></p:txBody></p:sp>
            <p:grpSp><p:sp><p:txBody><a:p><a:r><a:t>in a group</a:t></a:r></a:p></p:txBody></p:sp></p:grpSp>
        </p:spTree></p:cSld></p:sld>");
        let slide_rels = "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide\" Target=\"../notesSlides/n1.xml\"/></Relationships>";
        let notes = format!("<p:notes {ns}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type=\"body\" idx=\"1\"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Say the number.</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>");
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, text) in [("ppt/presentation.xml", pres.as_str()), ("ppt/_rels/presentation.xml.rels", pres_rels), ("ppt/slides/first.xml", slide.as_str()), ("ppt/slides/_rels/first.xml.rels", slide_rels), ("ppt/notesSlides/n1.xml", notes.as_str())] {
            zip.start_file(name, zip::write::SimpleFileOptions::default()).expect("start");
            zip.write_all(text.as_bytes()).expect("write");
        }
        let bytes = zip.finish().expect("zip").into_inner();
        let deck = pptx_to_deck(&bytes).expect("read");
        assert_eq!(deck.slides, vec![SlideIn { title: "Q3 & Q4".into(), bullets: vec!["Grow **sales**".into(), "---".into()], text: "in a group".into(), notes: "Say the number.".into(), transition: "none".into(), ..SlideIn::default() }]);
        assert_eq!(deck.theme, "<!-- theme: {\"palette\":\"paper\"} -->", "a white deck with no theme is Paper");
        let md = deck_markdown(&deck.slides, "Deck files");
        assert_eq!(md, "<!-- transition: none -->\n## Q3 & Q4\n- Grow **sales**\n- ---\n\nin a group\n\nNotes:\nSay the number.\n");
        assert!(pptx_to_deck(b"nope").is_err());
    }

    #[test]
    fn a_powerpoint_files_look_comes_in_as_a_palette_styles_fonts_and_an_accent() {
        let ns = "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\"";
        let rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        let rels = |items: &[(&str, &str, &str)]| format!("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{}</Relationships>", items.iter().map(|(id, kind, target)| format!("<Relationship Id=\"{id}\" Type=\"{rel}/{kind}\" Target=\"{target}\"/>")).collect::<String>());
        let pres = format!("<p:presentation {ns}><p:sldIdLst><p:sldId id=\"256\" r:id=\"rId1\"/><p:sldId id=\"257\" r:id=\"rId2\"/><p:sldId id=\"258\" r:id=\"rId3\"/><p:sldId id=\"259\" r:id=\"rId4\"/></p:sldIdLst></p:presentation>");
        let pres_rels = rels(&[("rId1", "slide", "slides/slide1.xml"), ("rId2", "slide", "slides/slide2.xml"), ("rId3", "slide", "slides/slide3.xml"), ("rId4", "slide", "slides/slide4.xml"), ("rId9", "theme", "theme/theme1.xml")]);
        let theme = "<a:theme xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" name=\"Office\"><a:themeElements><a:clrScheme name=\"Office\"><a:dk1><a:sysClr val=\"windowText\" lastClr=\"000000\"/></a:dk1><a:lt1><a:sysClr val=\"window\" lastClr=\"FFFFFF\"/></a:lt1><a:dk2><a:srgbClr val=\"1F2328\"/></a:dk2><a:lt2><a:srgbClr val=\"EEECE1\"/></a:lt2><a:accent1><a:srgbClr val=\"C0504D\"/></a:accent1></a:clrScheme><a:fontScheme name=\"Office\"><a:majorFont><a:latin typeface=\"Cambria\"/><a:ea typeface=\"\"/></a:majorFont><a:minorFont><a:latin typeface=\"Calibri\"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>";
        let title = |words: &str| format!("<p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"Title\"/><p:cNvSpPr/><p:nvPr><p:ph type=\"title\"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>{words}</a:t></a:r></a:p></p:txBody></p:sp>");
        // One slide takes its master's white, one names the theme's dark, one has a green of its own that wipes in,
        // one sits on a picture.
        let plain = format!("<p:sld {ns}><p:cSld><p:spTree>{}</p:spTree></p:cSld><p:transition spd=\"slow\"><p:push dir=\"u\"/></p:transition></p:sld>", title("Plain"));
        let dark = format!("<p:sld {ns}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val=\"tx2\"/></a:solidFill></p:bgPr></p:bg><p:spTree>{}</p:spTree></p:cSld></p:sld>", title("Dark"));
        let green = format!("<p:sld {ns}><p:cSld><p:bg><p:bgPr><a:gradFill><a:gsLst><a:gs pos=\"0\"><a:srgbClr val=\"1E8E3E\"/></a:gs><a:gs pos=\"100000\"><a:srgbClr val=\"000000\"/></a:gs></a:gsLst></a:gradFill></p:bgPr></p:bg><p:spTree>{}</p:spTree></p:cSld><p:transition><p:wipe/></p:transition></p:sld>", title("Green"));
        let photo = format!("<p:sld {ns}><p:cSld><p:bg><p:bgPr><a:blipFill><a:blip r:embed=\"rId7\"/></a:blipFill></p:bgPr></p:bg><p:spTree>{}</p:spTree></p:cSld></p:sld>", title("Photo"));
        let to_layout = rels(&[("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml")]);
        let layout = format!("<p:sldLayout {ns}><p:cSld><p:spTree/></p:cSld></p:sldLayout>");
        let layout_rels = rels(&[("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")]);
        let master = format!("<p:sldMaster {ns}><p:cSld><p:bg><p:bgRef idx=\"1001\"><a:schemeClr val=\"bg1\"/></p:bgRef></p:bg><p:spTree/></p:cSld></p:sldMaster>");
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, text) in [
            ("ppt/presentation.xml", pres.as_str()), ("ppt/_rels/presentation.xml.rels", pres_rels.as_str()), ("ppt/theme/theme1.xml", theme),
            ("ppt/slides/slide1.xml", plain.as_str()), ("ppt/slides/slide2.xml", dark.as_str()), ("ppt/slides/slide3.xml", green.as_str()), ("ppt/slides/slide4.xml", photo.as_str()),
            ("ppt/slides/_rels/slide1.xml.rels", to_layout.as_str()), ("ppt/slides/_rels/slide2.xml.rels", to_layout.as_str()), ("ppt/slides/_rels/slide3.xml.rels", to_layout.as_str()), ("ppt/slides/_rels/slide4.xml.rels", to_layout.as_str()),
            ("ppt/slideLayouts/slideLayout1.xml", layout.as_str()), ("ppt/slideLayouts/_rels/slideLayout1.xml.rels", layout_rels.as_str()), ("ppt/slideMasters/slideMaster1.xml", master.as_str()),
        ] {
            zip.start_file(name, zip::write::SimpleFileOptions::default()).expect("start");
            zip.write_all(text.as_bytes()).expect("write");
        }
        let bytes = zip.finish().expect("zip").into_inner();
        let deck = pptx_to_deck(&bytes).expect("read");
        let looks: Vec<(&str, &str)> = deck.slides.iter().map(|s| (s.style.as_str(), s.transition.as_str())).collect();
        assert_eq!(looks, vec![("", "push"), ("dark", "none"), ("accent", ""), ("", "none")]);
        // White and near-black are Paper's; the green is the deck's accent; Cambria is a serif, Calibri is not.
        assert_eq!(deck.theme, "<!-- theme: {\"palette\":\"paper\",\"heading\":\"serif\",\"accent\":\"#1e8e3e\"} -->");
        assert!(deck.markdown("Deck files").starts_with("<!-- theme: {\"palette\":\"paper\",\"heading\":\"serif\",\"accent\":\"#1e8e3e\"} -->\n\n<!-- transition: push -->\n## Plain\n\n---\n\n<!-- style: dark -->\n<!-- transition: none -->\n## Dark\n\n---\n\n<!-- style: accent -->\n## Green\n"));
    }

    #[test]
    fn every_palettes_own_slides_come_back_as_themselves() {
        for (palette, firsts) in PALETTES {
            let backgrounds: Vec<Option<String>> = firsts.iter().map(|c| Some((*c).to_owned())).collect();
            assert_eq!(look_of(&backgrounds), (palette, vec!["", "dark", "warm", "accent"], None), "{palette}");
        }
        // With no strong colour of its own, another's deck takes its theme's accent; fonts are told apart by name.
        assert_eq!(look_of(&[None, Some("203864".into())]), ("paper", vec!["", "dark"], None));
        assert_eq!((font_kind("Times New Roman"), font_kind("Gill Sans MT"), font_kind("Courier New"), font_kind("Calibri")), ("serif", "sans", "mono", "sans"));
    }

    #[test]
    fn paths_resolve_from_their_part() {
        assert_eq!(resolve("ppt/slides", "../media/image1.png"), "ppt/media/image1.png");
        assert_eq!(resolve("ppt", "slides/slide1.xml"), "ppt/slides/slide1.xml");
        assert_eq!(resolve("ppt/slides", "/ppt/media/x.png"), "ppt/media/x.png");
    }

    /// A deck with this as its one slide's shapes, a picture under `rId7`.
    fn slide_of(shapes: &str) -> DeckIn {
        let deck = serde_json::json!({ "slides": [ { "title": "x", "picture": "a.png" } ] });
        let made = deck_to_pptx(&deck, &|_| Some(tiny_png())).unwrap();
        let mut from = zip::ZipArchive::new(Cursor::new(made.as_slice())).unwrap();
        let mut out = Cursor::new(Vec::new());
        let mut to = zip::ZipWriter::new(&mut out);
        let names: Vec<String> = from.file_names().map(str::to_owned).collect();
        for name in names {
            let mut data = Vec::new();
            std::io::Read::read_to_end(&mut from.by_name(&name).unwrap(), &mut data).unwrap();
            if name == "ppt/slides/slide1.xml" {
                data = format!("<p:sld xmlns:a=\"a\" xmlns:r=\"r\" xmlns:p=\"p\"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>{shapes}</p:spTree></p:cSld></p:sld>").into_bytes();
            }
            if name == "ppt/slides/_rels/slide1.xml.rels" {
                data = String::from_utf8(data).unwrap().replace("</Relationships>", "<Relationship Id=\"rId7\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"../media/image1.png\"/></Relationships>").into_bytes();
            }
            to.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
            to.write_all(&data).unwrap();
        }
        to.finish().unwrap();
        pptx_to_deck(&out.into_inner()).unwrap()
    }

    fn picture_at(at: (i64, i64, i64, i64), crop: &str) -> String {
        format!("<p:pic><p:nvPicPr><p:cNvPr id=\"4\" name=\"Picture 3\"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed=\"rId7\"><a:extLst><a:ext uri=\"x\"/></a:extLst></a:blip>{crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x=\"{}\" y=\"{}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm><a:prstGeom prst=\"rect\"/></p:spPr></p:pic>", at.0, at.1, at.2, at.3)
    }

    #[test]
    fn pictures_and_line_breaks_as_powerpoint_writes_them_come_in() {
        let title = "<p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"Title 1\"/><p:cNvSpPr/><p:nvPr><p:ph type=\"title\"><p:extLst/></p:ph></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p><a:r><a:t>Two</a:t></a:r><a:br><a:rPr lang=\"en-US\"/></a:br><a:r><a:t>lines</a:t></a:r></a:p></p:txBody></p:sp>";
        // A logo in the corner stays in the corner, a cropped picture keeps its crop, and the large one is the slide's own.
        let slide = slide_of(&format!("{title}{}{}{}", picture_at((0, 0, SLIDE_W / 10, SLIDE_H / 10), ""), picture_at((0, 0, SLIDE_W / 2, SLIDE_H / 2), "<a:srcRect l=\"25000\" b=\"12500\"/>"), picture_at((0, 0, SLIDE_W / 2, SLIDE_H / 2), ""))).slides.remove(0);
        assert_eq!(slide.title, "Two\nlines");
        assert!(slide.picture.is_some());
        assert_eq!(slide.boxes.len(), 2, "{:?}", slide.boxes);
        assert_eq!((slide.boxes[0]["w"].as_f64(), slide.boxes[0].get("crop")), (Some(10.0), None));
        assert_eq!(slide.boxes[1]["crop"], serde_json::json!([25.0, 0.0, 0.0, 12.5]));
        // And the crop goes back to PowerPoint.
        let deck = serde_json::json!({ "slides": [ { "title": "x", "boxes": [ { "kind": "picture", "src": "a.png", "x": 0, "y": 0, "w": 50, "h": 50, "crop": [25, 0, 0, 12.5] } ] } ] });
        let made = deck_to_pptx(&deck, &|_| Some(tiny_png())).unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(made.as_slice())).unwrap();
        let mut one = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("ppt/slides/slide1.xml").unwrap(), &mut one).unwrap();
        assert!(one.contains("<a:srcRect l=\"25000\" b=\"12500\"/>"));
    }

    #[test]
    fn a_wide_diagram_beside_the_words_goes_whole_and_comes_back_as_the_slides_picture() {
        let mut wide = tiny_png();
        wide[16..24].copy_from_slice(&[0, 0, 0, 40, 0, 0, 0, 10]);
        let deck = json!({ "slides": [ { "title": "How we work", "bullets": ["One"], "picture": "a.png", "fit": "side" } ] });
        let made = deck_to_pptx(&deck, &|_| Some(wide.clone())).unwrap();
        let mut one = String::new();
        std::io::Read::read_to_string(&mut zip::ZipArchive::new(Cursor::new(made.as_slice())).unwrap().by_name("ppt/slides/slide1.xml").unwrap(), &mut one).unwrap();
        let w = emu_x(40.0);
        assert!(one.contains(&format!("cx=\"{w}\" cy=\"{}\"", w / 4)) && !one.contains("<a:srcRect"), "{one}");
        let back = pptx_to_deck(&made).unwrap().slides.remove(0);
        assert!(back.picture.is_some() && back.boxes.is_empty(), "{:?}", back.boxes);
    }

    #[test]
    fn a_groups_shapes_come_in_where_they_are_on_the_slide_with_their_words() {
        // The group lies in the slide's right half; its own space is 1000 wide and high.
        let shape = "<p:sp><p:nvSpPr><p:cNvPr id=\"6\" name=\"Box\"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"500\" y=\"0\"/><a:ext cx=\"500\" cy=\"1000\"/></a:xfrm><a:prstGeom prst=\"rect\"/><a:solidFill><a:srgbClr val=\"3A7BD5\"/></a:solidFill></p:spPr><p:txBody><a:p><a:r><a:t>Grouped</a:t></a:r></a:p></p:txBody></p:sp>";
        let group = format!("<p:grpSp><p:nvGrpSpPr><p:cNvPr id=\"5\" name=\"Group 4\"/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x=\"{}\" y=\"0\"/><a:ext cx=\"{}\" cy=\"{SLIDE_H}\"/><a:chOff x=\"0\" y=\"0\"/><a:chExt cx=\"1000\" cy=\"1000\"/></a:xfrm></p:grpSpPr>{shape}</p:grpSp>", SLIDE_W / 2, SLIDE_W / 2);
        let slide = slide_of(&group).slides.remove(0);
        let b = &slide.boxes[0];
        assert_eq!((b["kind"].as_str(), b["text"].as_str()), (Some("rect"), Some("Grouped")));
        assert_eq!((b["x"].as_f64(), b["w"].as_f64(), b["h"].as_f64()), (Some(75.0), Some(25.0), Some(100.0)));
    }
}
