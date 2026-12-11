//! Excel workbooks (.xlsx) to and from Sheets' own workbooks (a folder of CSV sheets), so a workbook goes to someone
//! on Excel and an Excel file opens in Sheets. Cells, formulas, sheet names, cell looks, dropdowns, number formats
//! (Number, Currency, Percentage, Date), column widths, a frozen top row or first column and conditional formatting travel; dates come in as
//! 2026-12-06. Anything else in an Excel file (merged cells, comments, charts, pivot tables) is left behind on the way in.
use std::collections::HashMap;
use std::io::{Cursor, Write};

use quick_xml::events::Event as XmlEvent;
use quick_xml::reader::Reader;

use crate::docx::{attr, esc, local, part};
use crate::formula::{cell_name, parse_cell};

/// The most an Excel file may be, and the most its unpacked parts may add up to (so a small file cannot unpack huge).
pub const MAX_XLSX: usize = 50 * 1024 * 1024;
const MAX_UNPACKED: u64 = 300 * 1024 * 1024;
/// The most cells a sheet brings in; past this the rest is left behind, and the import says so.
const MAX_CELLS: usize = 2_000_000;
const MAX_SHEETS: usize = 200;
/// Excel's own limit on a sheet name's length.
const MAX_SHEET_NAME: usize = 31;
/// Styled cells read from one sheet at most (Sheets keeps fewer still).
const MAX_LOOKS: usize = 20_000;

/// Functions Excel files keep under `_xlfn.`, since they came after Excel 2007.
const NEWER: [&str; 10] = ["IFS", "SWITCH", "TEXTJOIN", "XLOOKUP", "IFNA", "DAYS", "XOR", "CONCAT", "MAXIFS", "MINIFS"];

/// A workbook's sheets as typed (`cells`) and as worked out (`values`), in order.
#[derive(Default)]
pub struct Sheet {
    pub name: String,
    pub cells: Vec<Vec<String>>,
    pub values: Vec<Vec<String>>,
    /// Cells' own looks (row, column), as Sheets keeps them; none for a database table.
    pub looks: Vec<((usize, usize), Look)>,
    /// Cells picked from a list (Sheets' dropdowns, Excel's list validation), with their choices.
    pub lists: Vec<((usize, usize), Vec<String>)>,
    /// Columns (from 0) with a width of their own, in pixels as Sheets draws them.
    pub widths: Vec<(usize, u32)>,
    /// Whether the top row, and the first column, stay in place while the rest scrolls.
    pub frozen: (bool, bool),
    /// Conditional formatting, in Sheets' order (a later rule wins where two colour a cell).
    pub rules: Vec<Rule>,
}

/// One conditional-formatting rule as Sheets keeps it: the cells of `range` that meet `when` (gt, lt, between, eq,
/// neq, contains, blank, notBlank, or scale) take the fill and the text colour, both tone names.
#[derive(Clone, Default, PartialEq, Eq, Debug)]
pub struct Rule {
    pub range: String,
    pub when: String,
    pub value: Option<String>,
    pub value2: Option<String>,
    pub fill: Option<String>,
    pub ink: Option<String>,
}

/// A rule's value as Excel writes it in a formula: a number bare, words in quotes.
fn rule_operand(value: &str) -> String {
    if plain_number(value) { value.to_owned() } else { format!("\"{}\"", value.replace('"', "\"\"")) }
}

/// And back: the quotes off, doubled quotes single; a formula that is neither a number nor quoted words is not ours.
fn rule_value(formula: &str) -> Option<String> {
    let f = formula.trim();
    if plain_number(f) {
        return Some(f.to_owned());
    }
    let inner = f.strip_prefix('"')?.strip_suffix('"')?;
    Some(inner.replace("\"\"", "\""))
}

/// The sheet's conditional formatting as Excel's, and the colours each rule needs (a `dxf` in the styles part, numbered
/// from `first`). Excel lets the rule with the lowest priority number win, so Sheets' last rule is number 1.
fn rules_xml(rules: &[Rule], first: usize) -> (String, Vec<(Option<String>, Option<String>)>) {
    let mut xml = String::new();
    let mut looks = Vec::new();
    let known: Vec<&Rule> = rules.iter().filter(|r| !r.range.is_empty() && r.range.chars().all(|c| c.is_ascii_alphanumeric() || c == ':')).take(MAX_RULES).collect();
    for (i, r) in known.iter().enumerate() {
        let priority = known.len() - i;
        let corner = r.range.split(':').next().unwrap_or("A1");
        let value = r.value.as_deref().unwrap_or("");
        if r.when == "scale" {
            let top = r.fill.as_deref().and_then(|t| tone_rgb(t, false)).unwrap_or(0x3B_A55C);
            xml.push_str(&format!("<conditionalFormatting sqref=\"{}\"><cfRule type=\"colorScale\" priority=\"{priority}\"><colorScale><cfvo type=\"min\"/><cfvo type=\"max\"/><color rgb=\"FFFFFFFF\"/><color rgb=\"FF{top:06X}\"/></colorScale></cfRule></conditionalFormatting>", r.range));
            continue;
        }
        let body = match r.when.as_str() {
            "gt" | "lt" | "eq" | "neq" if !value.is_empty() => {
                let op = match r.when.as_str() { "gt" => "greaterThan", "lt" => "lessThan", "eq" => "equal", _ => "notEqual" };
                format!("type=\"cellIs\" operator=\"{op}\"><formula>{}</formula>", esc(&rule_operand(value)))
            }
            "between" => match r.value2.as_deref().filter(|v| !v.is_empty() && !value.is_empty()) {
                Some(v2) => format!("type=\"cellIs\" operator=\"between\"><formula>{}</formula><formula>{}</formula>", esc(&rule_operand(value)), esc(&rule_operand(v2))),
                None => continue,
            },
            "contains" if !value.is_empty() => format!("type=\"containsText\" operator=\"containsText\" text=\"{}\"><formula>NOT(ISERROR(SEARCH({},{corner})))</formula>", esc(value), esc(&format!("\"{}\"", value.replace('"', "\"\"")))),
            "blank" => format!("type=\"containsBlanks\"><formula>LEN(TRIM({corner}))=0</formula>"),
            "notBlank" => format!("type=\"notContainsBlanks\"><formula>LEN(TRIM({corner}))&gt;0</formula>"),
            _ => continue,
        };
        let look = (r.fill.clone(), r.ink.clone());
        let dxf = match looks.iter().position(|l| *l == look) {
            Some(at) => at,
            None => {
                looks.push(look);
                looks.len() - 1
            }
        };
        xml.push_str(&format!("<conditionalFormatting sqref=\"{}\"><cfRule dxfId=\"{}\" priority=\"{priority}\" {body}</cfRule></conditionalFormatting>", r.range, first + dxf));
    }
    (xml, looks)
}
const MAX_RULES: usize = 50;

/// The styles part's differential formats (what conditional formatting colours with): each one's fill and text colour.
fn dxf_looks(xml: &[u8]) -> Vec<(Option<String>, Option<String>)> {
    let mut out: Vec<(Option<String>, Option<String>)> = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let (mut in_dxfs, mut in_font, mut in_fill) = (false, false, false);
    loop {
        let event = reader.read_event_into(&mut buf);
        let opened = matches!(event, Ok(XmlEvent::Start(_)));
        match event {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "dxfs" => in_dxfs = opened,
                "dxf" if in_dxfs => out.push((None, None)),
                "font" if in_dxfs => in_font = opened,
                "fill" if in_dxfs => in_fill = opened,
                "color" if in_font => {
                    if let (Some(d), Some(rgb)) = (out.last_mut(), attr(&e, "rgb")) {
                        d.1 = nearest_tone(&rgb, false);
                    }
                }
                // Excel writes a conditional fill as the pattern's background; others use the foreground.
                "bgColor" | "fgColor" if in_fill => {
                    if let (Some(d), Some(rgb)) = (out.last_mut(), attr(&e, "rgb")) {
                        if d.0.is_none() {
                            d.0 = nearest_tone(&rgb, true);
                        }
                    }
                }
                _ => {}
            },
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "dxfs" => in_dxfs = false,
                "font" => in_font = false,
                "fill" => in_fill = false,
                _ => {}
            },
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// A sheet's conditional formatting as Sheets' rules, in Sheets' order (Excel's highest priority number first). Rules
/// of kinds Sheets has no match for (icon sets, data bars, formulas of their own) are left behind.
fn sheet_rules(xml: &[u8], dxfs: &[(Option<String>, Option<String>)]) -> Vec<Rule> {
    let mut out: Vec<(i64, Rule)> = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut range = String::new();
    // The rule being read: its kind, operator, text, colours, formulas, and a colour scale's last colour.
    let mut now: Option<(String, String, String, Option<usize>, i64, Vec<String>, Option<String>)> = None;
    let mut in_formula = false;
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e)) => match local(e.name()).as_str() {
                "conditionalFormatting" => range = attr(&e, "sqref").and_then(|s| s.split_whitespace().next().map(str::to_uppercase)).unwrap_or_default(),
                "cfRule" => {
                    let text = |k: &str| attr(&e, k).unwrap_or_default();
                    now = Some((text("type"), text("operator"), text("text"), attr(&e, "dxfId").and_then(|v| v.parse().ok()), attr(&e, "priority").and_then(|v| v.parse().ok()).unwrap_or(0), Vec::new(), None));
                }
                "formula" => {
                    in_formula = true;
                    if let Some(n) = now.as_mut() {
                        n.5.push(String::new());
                    }
                }
                _ => {}
            },
            Ok(XmlEvent::Empty(e)) if local(e.name()) == "color" => {
                if let (Some(n), Some(rgb)) = (now.as_mut(), attr(&e, "rgb")) {
                    n.6 = Some(rgb);
                }
            }
            Ok(XmlEvent::Text(t)) if in_formula => {
                if let Some(f) = now.as_mut().and_then(|n| n.5.last_mut()) {
                    f.push_str(&t.decode().map(|c| c.into_owned()).unwrap_or_default());
                }
            }
            Ok(XmlEvent::GeneralRef(r)) if in_formula => {
                if let Some(f) = now.as_mut().and_then(|n| n.5.last_mut()) {
                    f.push_str(&entity(&r));
                }
            }
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "formula" => in_formula = false,
                "cfRule" => {
                    let Some((kind, op, text, dxf, priority, formulas, last_colour)) = now.take() else { continue };
                    if range.is_empty() || !range.chars().all(|c| c.is_ascii_alphanumeric() || c == ':') || out.len() >= MAX_RULES {
                        continue;
                    }
                    let (fill, ink) = dxf.and_then(|i| dxfs.get(i)).cloned().unwrap_or_default();
                    let value = |i: usize| formulas.get(i).and_then(|f| rule_value(f));
                    let (when, v, v2) = match (kind.as_str(), op.as_str()) {
                        ("cellIs", "greaterThan") => ("gt", value(0), None),
                        ("cellIs", "lessThan") => ("lt", value(0), None),
                        ("cellIs", "equal") => ("eq", value(0), None),
                        ("cellIs", "notEqual") => ("neq", value(0), None),
                        ("cellIs", "between") => ("between", value(0), value(1)),
                        ("containsText", _) => ("contains", Some(text).filter(|t| !t.is_empty()), None),
                        ("containsBlanks", _) => ("blank", None, None),
                        ("notContainsBlanks", _) => ("notBlank", None, None),
                        ("colorScale", _) => ("scale", None, None),
                        _ => continue,
                    };
                    // A rule that compares with something Sheets cannot hold (another cell, a formula) is left behind.
                    if (matches!(when, "gt" | "lt" | "eq" | "neq" | "between" | "contains") && v.is_none()) || (when == "between" && v2.is_none()) {
                        continue;
                    }
                    let fill = if when == "scale" { last_colour.as_deref().and_then(|c| nearest_tone(c, false)) } else { fill };
                    out.push((priority, Rule { range: range.clone(), when: when.to_owned(), value: v, value2: v2, fill, ink }));
                }
                _ => {}
            },
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    // Stable, so rules Excel gave one priority keep the file's order.
    out.sort_by_key(|(p, _)| std::cmp::Reverse(*p));
    out.into_iter().map(|(_, r)| r).collect()
}

/// A column's width in Excel's units (characters of the default font) from Sheets' pixels, and back.
fn excel_width(px: u32) -> f64 {
    ((f64::from(px) - 5.0) / 7.0).max(1.0)
}
fn px_width(width: f64) -> u32 {
    (width * 7.0 + 5.0).round().clamp(20.0, 2000.0) as u32
}

/// What goes before a sheet's cells: its frozen top row or first column, and its columns' widths.
fn view_xml(sheet: &Sheet) -> String {
    let mut xml = String::new();
    let (row, col) = sheet.frozen;
    if row || col {
        let split = format!("{}{}", if col { " xSplit=\"1\"" } else { "" }, if row { " ySplit=\"1\"" } else { "" });
        let (corner, pane) = match (row, col) { (true, true) => ("B2", "bottomRight"), (true, false) => ("A2", "bottomLeft"), _ => ("B1", "topRight") };
        xml.push_str(&format!("<sheetViews><sheetView workbookViewId=\"0\"><pane{split} topLeftCell=\"{corner}\" activePane=\"{pane}\" state=\"frozen\"/></sheetView></sheetViews>"));
    }
    let mut widths: Vec<(usize, u32)> = sheet.widths.iter().copied().filter(|(c, _)| *c < 16_384).collect();
    widths.sort_unstable();
    widths.dedup_by_key(|w| w.0);
    if !widths.is_empty() {
        xml.push_str("<cols>");
        for (c, px) in widths {
            xml.push_str(&format!("<col min=\"{n}\" max=\"{n}\" width=\"{:.2}\" customWidth=\"1\"/>", excel_width(px), n = c + 1));
        }
        xml.push_str("</cols>");
    }
    xml
}

/// A sheet's own widths (columns from 0, in pixels) and whether its top row and first column are frozen.
fn sheet_view(xml: &[u8]) -> (Vec<(usize, u32)>, (bool, bool)) {
    let mut widths = Vec::new();
    let mut frozen = (false, false);
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "pane" => {
                    if attr(&e, "state").is_some_and(|s| s.starts_with("frozen")) {
                        let split = |k: &str| attr(&e, k).and_then(|v| v.parse::<f64>().ok()).is_some_and(|n| n >= 1.0);
                        frozen = (split("ySplit"), split("xSplit"));
                    }
                }
                "col" => {
                    let num = |k: &str| attr(&e, k).and_then(|v| v.parse::<usize>().ok());
                    let custom = attr(&e, "customWidth").is_some_and(|v| v != "0" && v != "false");
                    if let (true, Some(min), Some(max), Some(width)) = (custom, num("min"), num("max"), attr(&e, "width").and_then(|v| v.parse::<f64>().ok())) {
                        // A width given to every column at once is the sheet's default, not a column's own.
                        if min >= 1 && max >= min && max - min < 50 {
                            for c in min..=max {
                                if widths.len() < MAX_WIDTHS {
                                    widths.push((c - 1, px_width(width)));
                                }
                            }
                        }
                    }
                }
                // Both come before the cells.
                "sheetData" => break,
                _ => {}
            },
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    (widths, frozen)
}
const MAX_WIDTHS: usize = 200;

/// The most cells a list validation reaches, read or written, and the longest inline list Excel takes.
const MAX_LISTED: usize = 20_000;
const MAX_LIST_TEXT: usize = 255;

/// A sheet's dropdowns as Excel's `<dataValidations>`: cells with the same choices in one rule, an inline list
/// (`"a,b,c"`). Choices with a comma or a quote, or a list longer than Excel's 255 characters, cannot be written inline
/// and are left out (the cells keep their values).
fn validations_xml(lists: &[((usize, usize), Vec<String>)]) -> String {
    let mut groups: Vec<(&Vec<String>, Vec<String>)> = Vec::new();
    for ((r, c), choices) in lists.iter().take(MAX_LISTED) {
        let text = choices.join(",");
        if choices.is_empty() || text.chars().count() > MAX_LIST_TEXT || choices.iter().any(|x| x.contains([',', '"'])) {
            continue;
        }
        match groups.iter_mut().find(|(c, _)| *c == choices) {
            Some((_, cells)) => cells.push(cell_name(*r, *c)),
            None => groups.push((choices, vec![cell_name(*r, *c)])),
        }
    }
    if groups.is_empty() {
        return String::new();
    }
    let rules: String = groups.iter().map(|(choices, cells)| format!("<dataValidation type=\"list\" allowBlank=\"1\" showErrorMessage=\"0\" sqref=\"{}\"><formula1>{}</formula1></dataValidation>", cells.join(" "), esc(&format!("\"{}\"", choices.join(","))))).collect();
    format!("<dataValidations count=\"{}\">{rules}</dataValidations>", groups.len())
}

/// A sheet's list validations with inline lists, each cell with its choices; lists that point at a range are left out.
fn list_validations(xml: &[u8]) -> Vec<((usize, usize), Vec<String>)> {
    let mut out = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let (mut rule, mut in_formula, mut text): (Option<String>, bool, String) = (None, false, String::new());
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e)) => match local(e.name()).as_str() {
                "dataValidation" => rule = (attr(&e, "type").as_deref() == Some("list")).then(|| attr(&e, "sqref").unwrap_or_default()),
                "formula1" if rule.is_some() => { in_formula = true; text.clear(); }
                _ => {}
            },
            Ok(XmlEvent::Text(t)) if in_formula => text.push_str(&t.decode().unwrap_or_default()),
            Ok(XmlEvent::GeneralRef(r)) if in_formula => text.push_str(&entity(&r)),
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "formula1" => in_formula = false,
                "dataValidation" => {
                    if let Some(sqref) = rule.take() {
                        let inner = text.trim().strip_prefix('"').and_then(|t| t.strip_suffix('"'));
                        if let Some(inner) = inner {
                            let mut choices: Vec<String> = Vec::new();
                            for c in inner.split(',').map(str::trim).filter(|c| !c.is_empty()) {
                                if !choices.iter().any(|x| x == c) {
                                    choices.push(c.to_owned());
                                }
                            }
                            for range in sqref.split_whitespace() {
                                let (from, to) = range.split_once(':').unwrap_or((range, range));
                                let (Some((r1, c1)), Some((r2, c2))) = (parse_cell(from), parse_cell(to)) else { continue };
                                for r in r1.min(r2)..=r1.max(r2) {
                                    for c in c1.min(c2)..=c1.max(c2) {
                                        if out.len() >= MAX_LISTED || choices.is_empty() {
                                            break;
                                        }
                                        out.push(((r, c), choices.clone()));
                                    }
                                }
                            }
                        }
                    }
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

/// A cell's look as Sheets keeps it (bold, italic, underline, a fill and a text colour by tone name, alignment).
#[derive(Clone, Default, PartialEq, Eq, Hash, Debug)]
pub struct Look {
    pub b: bool,
    pub i: bool,
    pub u: bool,
    pub fill: Option<String>,
    pub ink: Option<String>,
    pub align: Option<String>,
    /// Sides with a thin line, in the order t, r, b, l (such as "tb").
    pub border: Option<String>,
    /// How a number shows: number, currency, percent or date (Sheets keeps this by column, Excel by cell).
    pub num: Option<String>,
}

/// Excel's built-in number format for each of Sheets' (4 is 1,234.50; 7 the region's currency; 10 is 12.50%; 14 a date).
fn num_fmt_id(num: Option<&str>) -> u32 {
    match num { Some("number") => 4, Some("currency") => 7, Some("percent") => 10, Some("date") => 14, _ => 0 }
}

/// Which of Sheets' number formats an Excel format is: by its built-in id, else by what its pattern holds.
fn num_kind(id: u32, code: Option<&str>) -> Option<String> {
    let kind = match (id, code) {
        (2..=4 | 37..=41 | 43, _) => "number",
        (5..=8 | 42 | 44, _) => "currency",
        (9 | 10, _) => "percent",
        (_, Some(code)) => {
            if code.contains('%') {
                "percent"
            } else if code.replace("[$-", "[").contains(['$', '€', '£', '¥']) {
                // `[$-409]` alone names a region (dates carry it); `[$€-407]` or a bare sign is money.
                "currency"
            } else if code.contains("#,##") || code.contains("0.0") {
                "number"
            } else {
                return None;
            }
        }
        _ => return None,
    };
    Some(kind.to_owned())
}

/// Sheets' colours as Excel's: each tone's full colour (for text), and the light wash Sheets shows as a fill (28% of
/// the tone over white).
const TONES: [(&str, u32); 10] = [("red", 0xD9_3F3F), ("amber", 0xEE_8A2E), ("yellow", 0xE8_B90E), ("green", 0x3B_A55C), ("teal", 0x2B_A3A3), ("blue", 0x3A_7BD5), ("violet", 0x8B_5CF6), ("pink", 0xE8_5D9A), ("stone", 0x8E_8E8E), ("ink", 0x1A_1A1A)];

fn wash(rgb: u32) -> u32 {
    let mix = |shift: u32| ((rgb >> shift) & 0xFF) * 28 / 100 + 255 * 72 / 100;
    (mix(16) << 16) | (mix(8) << 8) | mix(0)
}

fn tone_rgb(name: &str, fill: bool) -> Option<u32> {
    TONES.iter().find(|(n, _)| *n == name).map(|(_, rgb)| if fill { wash(*rgb) } else { *rgb })
}

/// The Sheets tone nearest an Excel colour (`FFRRGGBB` or `RRGGBB`): a fill is matched against the washes and the
/// full colours. White fills and black text are Sheets' plain look, so they give none.
fn nearest_tone(argb: &str, fill: bool) -> Option<String> {
    let hex = argb.trim();
    let hex = if hex.len() == 8 { &hex[2..] } else { hex };
    if hex.len() != 6 {
        return None;
    }
    let rgb = u32::from_str_radix(hex, 16).ok()?;
    let part = |v: u32, s: u32| i64::from((v >> s) & 0xFF);
    let dist = |a: u32, b: u32| (0..3).map(|i| (part(a, i * 8) - part(b, i * 8)).pow(2)).sum::<i64>();
    if (fill && dist(rgb, 0xFF_FFFF) < 300) || (!fill && dist(rgb, 0) < 3000) {
        return None;
    }
    TONES
        .iter()
        .flat_map(|(n, c)| [(*n, *c), (*n, if fill { wash(*c) } else { *c })])
        .min_by_key(|(_, c)| dist(rgb, *c))
        .map(|(n, _)| n.to_owned())
}

/// The styles part of a workbook with these looks: one cellXfs entry for each, after the plain one (index 0).
fn styles_xml(looks: &[Look], dxfs: &[(Option<String>, Option<String>)]) -> String {
    let mut fonts: Vec<(bool, bool, bool, Option<String>)> = vec![(false, false, false, None)];
    let mut fills: Vec<Option<String>> = vec![None, None];
    let mut borders: Vec<String> = vec![String::new()];
    let mut xfs = String::from("<xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>");
    for l in looks {
        let f = (l.b, l.i, l.u, l.ink.clone());
        let font = match fonts.iter().position(|x| *x == f) {
            Some(i) => i,
            None => {
                fonts.push(f);
                fonts.len() - 1
            }
        };
        let fill = match &l.fill {
            Some(t) => match fills.iter().position(|x| x.as_deref() == Some(t.as_str())) {
                Some(i) => i,
                None => {
                    fills.push(Some(t.clone()));
                    fills.len() - 1
                }
            },
            None => 0,
        };
        let sides = l.border.clone().unwrap_or_default();
        let border = match borders.iter().position(|x| *x == sides) {
            Some(i) => i,
            None => {
                borders.push(sides);
                borders.len() - 1
            }
        };
        let num = num_fmt_id(l.num.as_deref());
        let apply = format!("{}{}{}{}", if num > 0 { " applyNumberFormat=\"1\"" } else { "" }, if font > 0 { " applyFont=\"1\"" } else { "" }, if fill > 0 { " applyFill=\"1\"" } else { "" }, if border > 0 { " applyBorder=\"1\"" } else { "" });
        match l.align.as_deref() {
            Some(a) => xfs.push_str(&format!("<xf numFmtId=\"{num}\" fontId=\"{font}\" fillId=\"{fill}\" borderId=\"{border}\" xfId=\"0\"{apply} applyAlignment=\"1\"><alignment horizontal=\"{a}\"/></xf>")),
            None => xfs.push_str(&format!("<xf numFmtId=\"{num}\" fontId=\"{font}\" fillId=\"{fill}\" borderId=\"{border}\" xfId=\"0\"{apply}/>")),
        }
    }
    // What conditional formatting colours with: the text colour, and the fill as the pattern's background.
    let dxf_xml = if dxfs.is_empty() {
        String::new()
    } else {
        let each: String = dxfs
            .iter()
            .map(|(fill, ink)| {
                let font = ink.as_deref().and_then(|t| tone_rgb(t, false)).map(|c| format!("<font><color rgb=\"FF{c:06X}\"/></font>")).unwrap_or_default();
                let fill = fill.as_deref().and_then(|t| tone_rgb(t, true)).map(|c| format!("<fill><patternFill><bgColor rgb=\"FF{c:06X}\"/></patternFill></fill>")).unwrap_or_default();
                format!("<dxf>{font}{fill}</dxf>")
            })
            .collect();
        format!("<dxfs count=\"{}\">{each}</dxfs>", dxfs.len())
    };
    let font_xml: String = fonts
        .iter()
        .map(|(b, i, u, ink)| {
            let colour = ink.as_deref().and_then(|t| tone_rgb(t, false)).map(|c| format!("<color rgb=\"FF{c:06X}\"/>")).unwrap_or_default();
            format!("<font>{}{}{}<sz val=\"11\"/>{colour}<name val=\"Calibri\"/></font>", if *b { "<b/>" } else { "" }, if *i { "<i/>" } else { "" }, if *u { "<u/>" } else { "" })
        })
        .collect();
    let fill_xml: String = fills
        .iter()
        .enumerate()
        .map(|(i, t)| match (i, t.as_deref().and_then(|t| tone_rgb(t, true))) {
            (1, _) => "<fill><patternFill patternType=\"gray125\"/></fill>".to_owned(),
            (i, Some(c)) if i > 1 => format!("<fill><patternFill patternType=\"solid\"><fgColor rgb=\"FF{c:06X}\"/><bgColor indexed=\"64\"/></patternFill></fill>"),
            _ => "<fill><patternFill patternType=\"none\"/></fill>".to_owned(),
        })
        .collect();
    // Excel's order inside a border: left, right, top, bottom, diagonal.
    let border_xml: String = borders
        .iter()
        .map(|sides| {
            let side = |tag: &str, c: char| if sides.contains(c) { format!("<{tag} style=\"thin\"><color rgb=\"FF1A1A1A\"/></{tag}>") } else { format!("<{tag}/>") };
            format!("<border>{}{}{}{}<diagonal/></border>", side("left", 'l'), side("right", 'r'), side("top", 't'), side("bottom", 'b'))
        })
        .collect();
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"{}\">{font_xml}</fonts><fills count=\"{}\">{fill_xml}</fills><borders count=\"{}\">{border_xml}</borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs><cellXfs count=\"{}\">{xfs}</cellXfs><cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles>{dxf_xml}</styleSheet>",
        fonts.len(),
        fills.len(),
        borders.len(),
        looks.len() + 1
    )
}

/// Each cellXfs entry's look, from an Excel file's styles part: its font (bold, italic, underline, colour), its solid
/// fill and its horizontal alignment, colours mapped to Sheets' nearest tone. None for an entry that looks plain.
fn xf_looks(xml: &[u8]) -> Vec<Option<Look>> {
    let mut fonts: Vec<Look> = Vec::new();
    let mut fills: Vec<Option<String>> = Vec::new();
    let mut borders: Vec<String> = Vec::new();
    // The file's own number formats, by id (they come before the cell styles that use them).
    let mut codes: HashMap<u32, String> = HashMap::new();
    let mut out: Vec<Look> = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let (mut in_fonts, mut in_fills, mut in_xfs, mut in_xf, mut in_borders) = (false, false, false, false, false);
    loop {
        let event = reader.read_event_into(&mut buf);
        let opened = matches!(event, Ok(XmlEvent::Start(_)));
        match event {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => {
                let name = local(e.name());
                match name.as_str() {
                    "numFmt" => {
                        if let (Some(id), Some(code)) = (attr(&e, "numFmtId").and_then(|v| v.parse().ok()), attr(&e, "formatCode")) {
                            codes.insert(id, code);
                        }
                    }
                    "fonts" => in_fonts = opened,
                    "fills" => in_fills = opened,
                    "cellXfs" => in_xfs = opened,
                    "borders" => in_borders = opened,
                    "border" if in_borders => borders.push(String::new()),
                    "left" | "right" | "top" | "bottom" if in_borders => {
                        if attr(&e, "style").is_some_and(|s| s != "none") {
                            if let Some(b) = borders.last_mut() {
                                b.push(match name.as_str() { "left" => 'l', "right" => 'r', "top" => 't', _ => 'b' });
                            }
                        }
                    }
                    "font" if in_fonts => fonts.push(Look::default()),
                    "b" | "i" | "u" if in_fonts => {
                        let on = attr(&e, "val").is_none_or(|v| v != "0" && v != "false" && v != "none");
                        if let Some(f) = fonts.last_mut() {
                            match name.as_str() {
                                "b" => f.b = on,
                                "i" => f.i = on,
                                _ => f.u = on,
                            }
                        }
                    }
                    "color" if in_fonts => {
                        if let (Some(f), Some(rgb)) = (fonts.last_mut(), attr(&e, "rgb")) {
                            f.ink = nearest_tone(&rgb, false);
                        }
                    }
                    "fill" if in_fills => fills.push(None),
                    "fgColor" if in_fills => {
                        if let (Some(f), Some(rgb)) = (fills.last_mut(), attr(&e, "rgb")) {
                            *f = nearest_tone(&rgb, true);
                        }
                    }
                    "xf" if in_xfs => {
                        let font = attr(&e, "fontId").and_then(|v| v.parse::<usize>().ok()).and_then(|i| fonts.get(i)).cloned().unwrap_or_default();
                        let fill = attr(&e, "fillId").and_then(|v| v.parse::<usize>().ok()).and_then(|i| fills.get(i)).cloned().flatten();
                        let border = attr(&e, "borderId").and_then(|v| v.parse::<usize>().ok()).and_then(|i| borders.get(i)).map(|b| "trbl".chars().filter(|c| b.contains(*c)).collect::<String>()).filter(|b| !b.is_empty());
                        let id: u32 = attr(&e, "numFmtId").and_then(|v| v.parse().ok()).unwrap_or(0);
                        out.push(Look { fill, border, num: num_kind(id, codes.get(&id).map(String::as_str)), ..font });
                        in_xf = opened;
                    }
                    "alignment" if in_xf => {
                        if let (Some(l), Some(h)) = (out.last_mut(), attr(&e, "horizontal")) {
                            l.align = ["left", "center", "right"].contains(&h.as_str()).then_some(h);
                        }
                    }
                    _ => {}
                }
            }
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "fonts" => in_fonts = false,
                "fills" => in_fills = false,
                "cellXfs" => in_xfs = false,
                "borders" => in_borders = false,
                "xf" => in_xf = false,
                _ => {}
            },
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    out.into_iter().map(|l| (l != Look::default()).then_some(l)).collect()
}

/// A plain number as Excel keeps one: no currency, grouping or percent sign (those stay text, as typed).
fn plain_number(text: &str) -> bool {
    let t = text.trim();
    t == text && !t.is_empty() && t.parse::<f64>().is_ok_and(f64::is_finite) && t.chars().all(|c| c.is_ascii_digit() || matches!(c, '-' | '+' | '.' | 'e' | 'E'))
}

/// Function names outside quoted text, each with where it starts, as `(start, name)`.
fn function_names(formula: &str) -> Vec<(usize, String)> {
    let mut out = Vec::new();
    let bytes = formula.as_bytes();
    let mut i = 0;
    let mut quote: Option<u8> = None;
    while i < bytes.len() {
        let b = bytes[i];
        if let Some(q) = quote {
            if b == q {
                quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'"' || b == b'\'' {
            quote = Some(b);
            i += 1;
            continue;
        }
        if b.is_ascii_alphabetic() || b == b'_' {
            let start = i;
            while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || matches!(bytes[i], b'_' | b'.')) {
                i += 1;
            }
            let joined = start > 0 && (bytes[start - 1].is_ascii_alphanumeric() || bytes[start - 1] == b'_');
            if !joined && bytes.get(i) == Some(&b'(') {
                out.push((start, formula[start..i].to_owned()));
            }
            continue;
        }
        i += 1;
    }
    out
}

/// A formula as Excel files keep it: no `=`, and the newer functions under `_xlfn.`.
fn formula_out(formula: &str) -> String {
    let body = formula.strip_prefix('=').unwrap_or(formula);
    let mut out = String::with_capacity(body.len() + 8);
    let mut last = 0;
    for (at, name) in function_names(body) {
        if NEWER.contains(&name.to_uppercase().as_str()) {
            out.push_str(&body[last..at]);
            out.push_str("_xlfn.");
            last = at;
        }
    }
    out.push_str(&body[last..]);
    out
}

/// A formula from an Excel file as Sheets keeps it: with its `=`, without the `_xlfn.` and `_xlws.` marks.
fn formula_in(formula: &str) -> String {
    let mut out = String::from("=");
    let mut last = 0;
    for (at, name) in function_names(formula) {
        for mark in ["_xlfn.", "_xlws."] {
            if name.len() > mark.len() && name[..mark.len()].eq_ignore_ascii_case(mark) {
                out.push_str(&formula[last..at]);
                last = at + mark.len();
            }
        }
    }
    out.push_str(&formula[last..]);
    out
}

/// The cell references of a formula moved by `rows` and `cols`, except the parts fixed with `$`, as a shared formula
/// in an Excel file means for each cell after the first.
fn moved(formula: &str, rows: i64, cols: i64) -> String {
    let mut out = String::with_capacity(formula.len());
    let mut word = String::new();
    let mut quote: Option<char> = None;
    let mut before: Option<char> = None;
    let mut word_before: Option<char> = None;
    let flush = |word: &mut String, out: &mut String, next: Option<char>, word_before: Option<char>| {
        if word.is_empty() {
            return;
        }
        let joined = word_before.is_some_and(|c| c.is_alphanumeric() || c == '_');
        match (!joined && next != Some('(')).then(|| shift_ref(word, rows, cols)).flatten() {
            Some(s) => out.push_str(&s),
            None => out.push_str(word),
        }
        word.clear();
    };
    for c in formula.chars() {
        if let Some(q) = quote {
            out.push(c);
            if c == q {
                quote = None;
            }
            before = Some(c);
            continue;
        }
        if c.is_ascii_alphanumeric() || matches!(c, '$' | '_' | '.') && !(word.is_empty() && c == '.') {
            if word.is_empty() {
                word_before = before;
            }
            word.push(c);
        } else {
            flush(&mut word, &mut out, Some(c), word_before);
            if c == '"' || c == '\'' {
                quote = Some(c);
            }
            out.push(c);
        }
        before = Some(c);
    }
    flush(&mut word, &mut out, None, word_before);
    out
}

/// One reference (`B2`, `$B2`, `B$2`) moved, or None when the word is not a cell reference.
fn shift_ref(word: &str, rows: i64, cols: i64) -> Option<String> {
    let b = word.as_bytes();
    let mut i = 0;
    let col_fixed = b.first() == Some(&b'$');
    if col_fixed {
        i += 1;
    }
    let letters = i;
    while i < b.len() && b[i].is_ascii_alphabetic() {
        i += 1;
    }
    if i == letters || i - letters > 3 {
        return None;
    }
    let row_fixed = b.get(i) == Some(&b'$');
    let digits = if row_fixed { i + 1 } else { i };
    if digits >= b.len() || !b[digits..].iter().all(u8::is_ascii_digit) {
        return None;
    }
    let (row, col) = parse_cell(&word.replace('$', ""))?;
    let new_col = if col_fixed { col as i64 } else { col as i64 + cols };
    let new_row = if row_fixed { row as i64 } else { row as i64 + rows };
    if new_col < 0 || new_row < 0 {
        return Some("#REF!".to_owned());
    }
    let name = cell_name(new_row as usize, new_col as usize);
    let split = name.find(|c: char| c.is_ascii_digit()).unwrap_or(name.len());
    Some(format!("{}{}{}{}", if col_fixed { "$" } else { "" }, &name[..split], if row_fixed { "$" } else { "" }, &name[split..]))
}

/// A sheet name Excel takes: at most 31 characters, none of `[]:*?/\`, and not the same as another (any case).
fn excel_name(name: &str, taken: &mut Vec<String>) -> String {
    let cleaned: String = name.chars().map(|c| if "[]:*?/\\".contains(c) { ' ' } else { c }).collect();
    let cleaned = cleaned.trim().trim_matches('\'').to_owned();
    let base: String = if cleaned.is_empty() { "Sheet".to_owned() } else { cleaned.chars().take(MAX_SHEET_NAME).collect() };
    let mut chosen = base.clone();
    let mut n = 2;
    while taken.iter().any(|t| t.eq_ignore_ascii_case(&chosen)) {
        let tail = format!(" {n}");
        chosen = format!("{}{tail}", base.chars().take(MAX_SHEET_NAME - tail.len()).collect::<String>());
        n += 1;
    }
    taken.push(chosen.clone());
    chosen
}

/// A workbook as an Excel file. Formulas go with their last worked-out value, so Excel and viewers that do not work
/// formulas out (previews, phones) show the same numbers.
pub fn sheets_to_xlsx(sheets: &[Sheet], title: &str) -> Result<Vec<u8>, String> {
    workbook_xlsx(sheets, title, false)
}

/// Rows of plain values (a database table, say) as a workbook: text that starts with `=` stays text, never a formula.
pub fn values_to_xlsx(sheets: &[Sheet], title: &str) -> Result<Vec<u8>, String> {
    workbook_xlsx(sheets, title, true)
}

fn workbook_xlsx(sheets: &[Sheet], title: &str, literal: bool) -> Result<Vec<u8>, String> {
    let mut taken = Vec::new();
    let names: Vec<String> = sheets.iter().map(|s| excel_name(&s.name, &mut taken)).collect();
    let mut parts: Vec<(String, String)> = Vec::new();
    // Every look in the workbook once, in first-seen order; a cell's style index is its place here plus one.
    let mut unique: Vec<Look> = Vec::new();
    for sheet in sheets {
        for (_, l) in &sheet.looks {
            if *l != Look::default() && !unique.contains(l) {
                unique.push(l.clone());
            }
        }
    }
    let mut dxfs: Vec<(Option<String>, Option<String>)> = Vec::new();
    for (i, sheet) in sheets.iter().enumerate() {
        let styled: HashMap<(usize, usize), usize> = sheet.looks.iter().filter_map(|(at, l)| unique.iter().position(|u| u == l).map(|i| (*at, i + 1))).collect();
        let look_rows = sheet.looks.iter().map(|((r, _), _)| r + 1).max().unwrap_or(0);
        let mut xml = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">");
        let width = sheet.cells.iter().map(Vec::len).max().unwrap_or(0);
        if width > 0 && !sheet.cells.is_empty() {
            xml.push_str(&format!("<dimension ref=\"A1:{}\"/>", cell_name(sheet.cells.len() - 1, width - 1)));
        }
        xml.push_str(&view_xml(sheet));
        xml.push_str("<sheetData>");
        let none: Vec<String> = Vec::new();
        for r in 0..sheet.cells.len().max(look_rows) {
            let row = sheet.cells.get(r).unwrap_or(&none);
            let mut cols: Vec<usize> = (0..row.len()).filter(|c| !row[*c].is_empty()).collect();
            cols.extend(styled.keys().filter(|(lr, lc)| *lr == r && row.get(*lc).is_none_or(String::is_empty)).map(|(_, c)| *c));
            if cols.is_empty() {
                continue;
            }
            cols.sort_unstable();
            xml.push_str(&format!("<row r=\"{}\">", r + 1));
            for c in cols {
                let typed = row.get(c).map_or("", String::as_str);
                let at = cell_name(r, c);
                let at = match styled.get(&(r, c)) {
                    Some(s) => format!("{at}\" s=\"{s}"),
                    None => at,
                };
                if typed.is_empty() {
                    xml.push_str(&format!("<c r=\"{at}\"/>"));
                    continue;
                }
                let value = sheet.values.get(r).and_then(|v| v.get(c)).map_or("", String::as_str);
                if !literal && typed.starts_with('=') && typed.len() > 1 {
                    let f = esc(&formula_out(typed));
                    if value.starts_with('#') {
                        xml.push_str(&format!("<c r=\"{at}\" t=\"e\"><f>{f}</f><v>{}</v></c>", esc(value)));
                    } else if plain_number(value) {
                        xml.push_str(&format!("<c r=\"{at}\"><f>{f}</f><v>{value}</v></c>"));
                    } else if value == "TRUE" || value == "FALSE" {
                        xml.push_str(&format!("<c r=\"{at}\" t=\"b\"><f>{f}</f><v>{}</v></c>", u8::from(value == "TRUE")));
                    } else {
                        xml.push_str(&format!("<c r=\"{at}\" t=\"str\"><f>{f}</f><v>{}</v></c>", esc(value)));
                    }
                } else if plain_number(typed) {
                    xml.push_str(&format!("<c r=\"{at}\"><v>{typed}</v></c>"));
                } else {
                    let keep = if typed.starts_with(' ') || typed.ends_with(' ') { " xml:space=\"preserve\"" } else { "" };
                    xml.push_str(&format!("<c r=\"{at}\" t=\"inlineStr\"><is><t{keep}>{}</t></is></c>", esc(typed)));
                }
            }
            xml.push_str("</row>");
        }
        xml.push_str("</sheetData>");
        // Conditional formatting comes before list validation in a sheet.
        let (rules, looks) = rules_xml(&sheet.rules, dxfs.len());
        xml.push_str(&rules);
        dxfs.extend(looks);
        xml.push_str(&validations_xml(&sheet.lists));
        xml.push_str("</worksheet>");
        parts.push((format!("xl/worksheets/sheet{}.xml", i + 1), xml));
    }
    let mut workbook = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets>");
    let mut rels = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">");
    let mut types = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>");
    for (i, name) in names.iter().enumerate() {
        let n = i + 1;
        workbook.push_str(&format!("<sheet name=\"{}\" sheetId=\"{n}\" r:id=\"rId{n}\"/>", esc(name)));
        rels.push_str(&format!("<Relationship Id=\"rId{n}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{n}.xml\"/>"));
        types.push_str(&format!("<Override PartName=\"/xl/worksheets/sheet{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"));
    }
    // Excel works every formula out again on opening, so a TODAY() or a changed sheet is never stale.
    workbook.push_str("</sheets><calcPr calcId=\"191029\" fullCalcOnLoad=\"1\"/></workbook>");
    rels.push_str(&format!("<Relationship Id=\"rId{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>", names.len() + 1));
    types.push_str("</Types>");
    let root_rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>";
    let styles = styles_xml(&unique, &dxfs);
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
    put("xl/workbook.xml", workbook.as_bytes())?;
    put("xl/_rels/workbook.xml.rels", rels.as_bytes())?;
    put("xl/styles.xml", styles.as_bytes())?;
    for (name, xml) in &parts {
        put(name, xml.as_bytes())?;
    }
    Ok(zip.finish().map_err(|e| e.to_string())?.into_inner())
}

/// An Excel file's sheets, as typed cells, and whether some cells were left behind for size.
pub struct Opened {
    pub sheets: Vec<(String, Vec<Vec<String>>)>,
    /// Each sheet's styled cells (row, column) and their looks, in the same order as `sheets`.
    pub looks: Vec<Vec<((usize, usize), Look)>>,
    /// Each sheet's dropdown cells and their choices, in the same order as `sheets`.
    pub lists: Vec<Vec<((usize, usize), Vec<String>)>>,
    /// Each sheet's own column widths (column from 0, pixels), and whether its top row and first column are frozen.
    pub widths: Vec<Vec<(usize, u32)>>,
    pub frozen: Vec<(bool, bool)>,
    /// Each sheet's conditional formatting, in Sheets' order.
    pub rules: Vec<Vec<Rule>>,
    pub cut_short: bool,
}

/// Text of the `<t>` parts inside each `<si>` of sharedStrings.xml (rich text runs joined, phonetic hints left out).
fn shared_strings(xml: &[u8]) -> Vec<String> {
    let mut out = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let (mut current, mut in_t, mut in_phonetic) = (String::new(), false, false);
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e)) => match local(e.name()).as_str() {
                "si" => current.clear(),
                "t" => in_t = true,
                "rPh" => in_phonetic = true,
                _ => {}
            },
            Ok(XmlEvent::Empty(e)) if local(e.name()) == "si" => out.push(String::new()),
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "si" => out.push(std::mem::take(&mut current)),
                "t" => in_t = false,
                "rPh" => in_phonetic = false,
                _ => {}
            },
            Ok(XmlEvent::Text(t)) if in_t && !in_phonetic => current.push_str(&t.decode().unwrap_or_default()),
            Ok(XmlEvent::GeneralRef(r)) if in_t && !in_phonetic => current.push_str(&entity(&r)),
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

fn entity(r: &quick_xml::events::BytesRef<'_>) -> String {
    match r.resolve_char_ref() {
        Ok(Some(c)) => c.to_string(),
        _ => match r.decode().unwrap_or_default().as_ref() {
            "amp" => "&".into(),
            "lt" => "<".into(),
            "gt" => ">".into(),
            "quot" => "\"".into(),
            "apos" => "'".into(),
            _ => String::new(),
        },
    }
}

/// Which cell styles (by index in cellXfs) show dates, from styles.xml: Excel's built-in date formats (14-22, 45-47)
/// and custom formats with days, months or years in them.
fn date_styles(xml: &[u8]) -> Vec<bool> {
    let mut custom: HashMap<u32, bool> = HashMap::new();
    let mut out = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut in_cell_xfs = false;
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "numFmt" => {
                    if let (Some(id), Some(code)) = (attr(&e, "numFmtId").and_then(|v| v.parse().ok()), attr(&e, "formatCode")) {
                        // Quoted text and [colours] are not part of the date pattern.
                        let bare: String = code.split('"').step_by(2).collect::<String>().split('[').map(|p| p.split_once(']').map_or(p, |(_, rest)| rest)).collect();
                        let lower = bare.to_lowercase();
                        custom.insert(id, lower.contains('y') || lower.contains('d') || (lower.contains('m') && !lower.contains('h') && !lower.contains('s')));
                    }
                }
                "cellXfs" => in_cell_xfs = true,
                "xf" if in_cell_xfs => {
                    let id: u32 = attr(&e, "numFmtId").and_then(|v| v.parse().ok()).unwrap_or(0);
                    out.push(matches!(id, 14..=17 | 22) || custom.get(&id).copied().unwrap_or(false));
                }
                _ => {}
            },
            Ok(XmlEvent::End(e)) if local(e.name()) == "cellXfs" => in_cell_xfs = false,
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// A date serial as `2026-12-06` (with the time when it has one), as Sheets' date functions read it.
fn serial_text(serial: f64) -> String {
    let days = serial.floor() as i64;
    // Excel counts 1900 as a leap year: serials from 61 on are one day ahead of the real calendar.
    let (y, m, d) = crate::formula::civil_from_serial(if days < 61 { days + 1 } else { days });
    let secs = ((serial - serial.floor()) * 86_400.0).round() as i64;
    if secs == 0 || secs >= 86_400 {
        format!("{y:04}-{m:02}-{d:02}")
    } else {
        format!("{y:04}-{m:02}-{d:02} {:02}:{:02}", secs / 3600, secs / 60 % 60)
    }
}

/// The sheets of an Excel file, in the workbook's order.
pub fn xlsx_to_sheets(bytes: &[u8]) -> Result<Opened, String> {
    if bytes.len() > MAX_XLSX {
        return Err("that Excel file is too big (50 MB at most)".into());
    }
    let not_excel = || "that is not an Excel workbook (.xlsx)".to_owned();
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| not_excel())?;
    let mut budget = MAX_UNPACKED;
    let workbook = part(&mut archive, "xl/workbook.xml", &mut budget).ok_or_else(not_excel)?;
    let rels = part(&mut archive, "xl/_rels/workbook.xml.rels", &mut budget).unwrap_or_default();
    let strings = part(&mut archive, "xl/sharedStrings.xml", &mut budget).map(|x| shared_strings(&x)).unwrap_or_default();
    let style_part = part(&mut archive, "xl/styles.xml", &mut budget).unwrap_or_default();
    let dates = date_styles(&style_part);
    let xfs = xf_looks(&style_part);
    let dxfs = dxf_looks(&style_part);

    let mut targets: HashMap<String, String> = HashMap::new();
    let mut reader = Reader::from_reader(rels.as_slice());
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) if local(e.name()) == "Relationship" => {
                if let (Some(id), Some(target)) = (attr(&e, "Id"), attr(&e, "Target")) {
                    let path = match target.strip_prefix('/') {
                        Some(abs) => abs.to_owned(),
                        None => format!("xl/{target}"),
                    };
                    targets.insert(id, path);
                }
            }
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    let mut listed: Vec<(String, String)> = Vec::new();
    let mut reader = Reader::from_reader(workbook.as_slice());
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) if local(e.name()) == "sheet" => {
                if let (Some(name), Some(id)) = (attr(&e, "name"), attr(&e, "r:id")) {
                    if let Some(path) = targets.get(&id) {
                        listed.push((name, path.clone()));
                    }
                }
            }
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    if listed.is_empty() {
        return Err(not_excel());
    }
    let mut cut_short = listed.len() > MAX_SHEETS;
    let mut sheets = Vec::new();
    let mut looks = Vec::new();
    let mut lists = Vec::new();
    let mut widths = Vec::new();
    let mut frozen = Vec::new();
    let mut rules = Vec::new();
    let mut cells_left = MAX_CELLS;
    for (name, path) in listed.into_iter().take(MAX_SHEETS) {
        // A chart sheet or a missing part is not a grid: it is left out.
        let Some(xml) = part(&mut archive, &path, &mut budget) else { continue };
        if !path.contains("worksheets/") {
            continue;
        }
        let (rows, short, styled) = read_sheet(&xml, &strings, &dates, &mut cells_left);
        cut_short |= short;
        sheets.push((name, rows));
        looks.push(styled.into_iter().filter_map(|(at, s)| xfs.get(s).cloned().flatten().map(|l| (at, l))).take(MAX_LOOKS).collect());
        lists.push(list_validations(&xml));
        let (w, f) = sheet_view(&xml);
        widths.push(w);
        frozen.push(f);
        rules.push(sheet_rules(&xml, &dxfs));
    }
    if sheets.is_empty() {
        return Err("that Excel file has no sheets with cells".into());
    }
    Ok(Opened { sheets, looks, lists, widths, frozen, rules, cut_short })
}

#[derive(Default)]
struct CellIn {
    at: Option<(usize, usize)>,
    kind: String,
    style: usize,
    formula: Option<String>,
    shared: Option<(String, Option<String>)>,
    value: String,
    inline: String,
}

/// A sheet's typed cells, whether some were left behind, and the style index of each cell that has one.
fn read_sheet(xml: &[u8], strings: &[String], dates: &[bool], cells_left: &mut usize) -> (Vec<Vec<String>>, bool, Vec<((usize, usize), usize)>) {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut styled: Vec<((usize, usize), usize)> = Vec::new();
    let mut cut_short = false;
    // Shared formulas: their first cell's formula and place, by `si`.
    let mut shared: HashMap<String, (String, usize, usize)> = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut cell: Option<CellIn> = None;
    let (mut in_v, mut in_f, mut in_t) = (false, false, false);
    let (mut row_at, mut col_next) = (0usize, 0usize);
    let mut put = |rows: &mut Vec<Vec<String>>, r: usize, c: usize, text: String, cut_short: &mut bool| {
        if text.is_empty() {
            return;
        }
        if *cells_left == 0 || r >= 1_048_576 || c >= 16_384 {
            *cut_short = true;
            return;
        }
        *cells_left -= 1;
        if rows.len() <= r {
            rows.resize_with(r + 1, Vec::new);
        }
        if rows[r].len() <= c {
            rows[r].resize(c + 1, String::new());
        }
        rows[r][c] = text;
    };
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e)) => match local(e.name()).as_str() {
                "row" => {
                    row_at = attr(&e, "r").and_then(|v| v.parse::<usize>().ok()).map_or(row_at, |r| r.saturating_sub(1));
                    col_next = 0;
                }
                "c" => {
                    let at = attr(&e, "r").and_then(|r| parse_cell(&r)).or(Some((row_at, col_next)));
                    cell = Some(CellIn { at, kind: attr(&e, "t").unwrap_or_default(), style: attr(&e, "s").and_then(|v| v.parse().ok()).unwrap_or(0), ..CellIn::default() });
                }
                "v" => in_v = true,
                "f" => {
                    in_f = true;
                    if let Some(c) = cell.as_mut() {
                        c.formula = Some(String::new());
                        if attr(&e, "t").as_deref() == Some("shared") {
                            c.shared = attr(&e, "si").map(|si| (si, attr(&e, "ref")));
                        }
                    }
                }
                "t" => in_t = true,
                _ => {}
            },
            Ok(XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "c" => {
                    let at = attr(&e, "r").and_then(|r| parse_cell(&r)).unwrap_or((row_at, col_next));
                    if let Some(s) = attr(&e, "s").and_then(|v| v.parse::<usize>().ok()).filter(|s| *s > 0) {
                        if styled.len() < MAX_LOOKS && at.0 < 1_048_576 && at.1 < 16_384 {
                            styled.push((at, s));
                        }
                    }
                    (row_at, col_next) = (at.0, at.1 + 1);
                }
                "f" => {
                    if let (Some(c), Some(si)) = (cell.as_mut(), attr(&e, "si")) {
                        if attr(&e, "t").as_deref() == Some("shared") {
                            c.shared = Some((si, None));
                        }
                    }
                }
                _ => {}
            },
            Ok(XmlEvent::Text(t)) => {
                if let Some(c) = cell.as_mut() {
                    let text = t.decode().unwrap_or_default();
                    if in_f {
                        c.formula.get_or_insert_with(String::new).push_str(&text);
                    } else if in_v {
                        c.value.push_str(&text);
                    } else if in_t {
                        c.inline.push_str(&text);
                    }
                }
            }
            Ok(XmlEvent::GeneralRef(r)) => {
                if let Some(c) = cell.as_mut() {
                    let text = entity(&r);
                    if in_f {
                        c.formula.get_or_insert_with(String::new).push_str(&text);
                    } else if in_v {
                        c.value.push_str(&text);
                    } else if in_t {
                        c.inline.push_str(&text);
                    }
                }
            }
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "v" => in_v = false,
                "f" => in_f = false,
                "t" => in_t = false,
                "row" => row_at += 1,
                "c" => {
                    let Some(c) = cell.take() else { continue };
                    let Some((r, col)) = c.at else { continue };
                    col_next = col + 1;
                    if c.style > 0 && styled.len() < MAX_LOOKS {
                        styled.push(((r, col), c.style));
                    }
                    let formula = match (&c.shared, c.formula.as_deref()) {
                        (Some((si, _)), Some(f)) if !f.is_empty() => {
                            shared.insert(si.clone(), (f.to_owned(), r, col));
                            Some(f.to_owned())
                        }
                        (Some((si, _)), _) => shared.get(si).map(|(f, r0, c0)| moved(f, r as i64 - *r0 as i64, col as i64 - *c0 as i64)),
                        (None, Some(f)) if !f.is_empty() => Some(f.to_owned()),
                        _ => None,
                    };
                    let text = if let Some(f) = formula {
                        formula_in(&f)
                    } else {
                        match c.kind.as_str() {
                            "s" => c.value.trim().parse::<usize>().ok().and_then(|i| strings.get(i)).cloned().unwrap_or_default(),
                            "inlineStr" => c.inline,
                            "b" => if c.value.trim() == "1" { "TRUE".into() } else { "FALSE".into() },
                            "str" | "e" => c.value,
                            _ => match c.value.trim().parse::<f64>() {
                                Ok(n) if dates.get(c.style).copied().unwrap_or(false) && n >= 1.0 => serial_text(n),
                                // Floating-point noise from Excel (0.1+0.2 kept as 0.30000000000000004) reads cleanly.
                                Ok(n) => crate::formula::show_number(n),
                                Err(_) => c.value,
                            },
                        }
                    };
                    // A value that would read as a formula is kept as text.
                    let text = if c.formula.is_none() && c.shared.is_none() && text.starts_with('=') { format!("'{text}") } else { text };
                    put(&mut rows, r, col, text, &mut cut_short);
                }
                _ => {}
            },
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    (rows, cut_short, styled)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows(r: &[&[&str]]) -> Vec<Vec<String>> {
        r.iter().map(|row| row.iter().map(|c| (*c).to_owned()).collect()).collect()
    }

    #[test]
    fn dropdowns_go_to_excel_as_list_validation_and_back() {
        let cells = vec![vec!["Status".to_owned()], vec!["Booked".to_owned()], vec![String::new()]];
        let yes = vec!["Booked".to_owned(), "Waiting".to_owned()];
        let odd = vec!["A, B".to_owned()];
        let sheet = Sheet { name: "Plan".into(), cells: cells.clone(), values: cells, looks: Vec::new(), lists: vec![((1, 0), yes.clone()), ((2, 0), yes.clone()), ((1, 1), odd)], ..Sheet::default() };
        let bytes = sheets_to_xlsx(&[sheet], "Plan").unwrap();
        let back = xlsx_to_sheets(&bytes).unwrap();
        // One rule for the two cells with the same choices; the choice with a comma cannot go inline, so it is left out.
        assert_eq!(back.lists[0], vec![((1, 0), yes.clone()), ((2, 0), yes)]);
        let xml = br#"<worksheet><sheetData/><dataValidations count="2"><dataValidation type="list" sqref="B2:B3 D1"><formula1>"Low,High, Low"</formula1></dataValidation><dataValidation type="list" sqref="C1"><formula1>$F$1:$F$4</formula1></dataValidation></dataValidations></worksheet>"#;
        let low = vec!["Low".to_owned(), "High".to_owned()];
        assert_eq!(list_validations(xml), vec![((1, 1), low.clone()), ((2, 1), low.clone()), ((0, 3), low)]);
    }

    #[test]
    fn cell_looks_go_to_excel_and_back() {
        let bold = Look { b: true, fill: Some("yellow".into()), ..Look::default() };
        let quiet = Look { i: true, u: true, ink: Some("blue".into()), align: Some("right".into()), border: Some("tb".into()), ..Look::default() };
        let cells = rows(&[&["Item", "Cost"], &["Hotel", "320"]]);
        let sheet = Sheet { name: "Styled".into(), cells: cells.clone(), values: cells, looks: vec![((0, 0), bold.clone()), ((0, 1), bold.clone()), ((1, 1), quiet.clone()), ((3, 2), quiet.clone())], lists: Vec::new(), ..Sheet::default() };
        let xlsx = sheets_to_xlsx(&[sheet], "Styled").unwrap();
        let back = xlsx_to_sheets(&xlsx).unwrap();
        let mut looks = back.looks[0].clone();
        looks.sort_by_key(|(at, _)| *at);
        assert_eq!(looks, vec![((0, 0), bold.clone()), ((0, 1), bold), ((1, 1), quiet.clone()), ((3, 2), quiet)]);
        // A styled empty cell keeps its look without becoming a cell with text.
        assert_eq!(back.sheets[0].1, rows(&[&["Item", "Cost"], &["Hotel", "320"]]));
    }

    #[test]
    fn number_formats_widths_and_frozen_panes_go_to_excel_and_back() {
        let cells = rows(&[&["Item", "Cost", "Share"], &["Hotel", "320", "0.4"]]);
        let money = Look { num: Some("currency".into()), b: true, ..Look::default() };
        let share = Look { num: Some("percent".into()), ..Look::default() };
        let sheet = Sheet { name: "Costs".into(), cells: cells.clone(), values: cells, looks: vec![((1, 1), money.clone()), ((1, 2), share.clone())], widths: vec![(0, 180), (2, 61)], frozen: (true, true), ..Sheet::default() };
        let xlsx = sheets_to_xlsx(&[sheet], "Costs").unwrap();
        let part = |name: &str| { let mut a = zip::ZipArchive::new(Cursor::new(xlsx.as_slice())).unwrap(); let mut out = String::new(); std::io::Read::read_to_string(&mut a.by_name(name).unwrap(), &mut out).unwrap(); out };
        let sheet_xml = part("xl/worksheets/sheet1.xml");
        assert!(sheet_xml.contains("<sheetViews><sheetView workbookViewId=\"0\"><pane xSplit=\"1\" ySplit=\"1\" topLeftCell=\"B2\" activePane=\"bottomRight\" state=\"frozen\"/></sheetView></sheetViews><cols><col min=\"1\" max=\"1\" width=\"25.00\" customWidth=\"1\"/><col min=\"3\" max=\"3\" width=\"8.00\" customWidth=\"1\"/></cols><sheetData>"), "{sheet_xml}");
        let styles = part("xl/styles.xml");
        assert!(styles.contains("<xf numFmtId=\"7\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyNumberFormat=\"1\" applyFont=\"1\"/>") && styles.contains("<xf numFmtId=\"10\""), "{styles}");
        let back = xlsx_to_sheets(&xlsx).unwrap();
        let mut looks = back.looks[0].clone();
        looks.sort_by_key(|(at, _)| *at);
        assert_eq!(looks, vec![((1, 1), money), ((1, 2), share)]);
        assert_eq!((back.widths[0].clone(), back.frozen[0]), (vec![(0, 180), (2, 61)], (true, true)));
        // Excel's own patterns: money by its sign or a currency in brackets, a region alone is not money, dates are not numbers.
        assert_eq!(num_kind(164, Some("\"$\"#,##0.00")).as_deref(), Some("currency"));
        assert_eq!(num_kind(165, Some("[$€-407]#,##0.00")).as_deref(), Some("currency"));
        assert_eq!(num_kind(166, Some("[$-409]d-mmm-yy")), None);
        assert_eq!(num_kind(167, Some("0.0%")).as_deref(), Some("percent"));
        assert_eq!(num_kind(168, Some("#,##0")).as_deref(), Some("number"));
        assert_eq!((num_kind(14, None), num_kind(0, None), num_kind(44, None).as_deref()), (None, None, Some("currency")));
        // A width given to all 16,384 columns is the sheet's default; only the top row frozen.
        let (widths, frozen) = sheet_view(b"<worksheet><sheetViews><sheetView><pane ySplit=\"1\" state=\"frozenSplit\"/></sheetView></sheetViews><cols><col min=\"1\" max=\"16384\" width=\"12\" customWidth=\"1\"/><col min=\"2\" max=\"3\" width=\"20\" customWidth=\"1\"/><col min=\"5\" max=\"5\" width=\"30\"/></cols><sheetData/></worksheet>");
        assert_eq!((widths, frozen), (vec![(1, 145), (2, 145)], (true, false)));
    }

    #[test]
    fn conditional_formatting_goes_to_excel_and_back() {
        let cells = rows(&[&["Item", "Cost"], &["Hotel", "320"]]);
        let rule = |range: &str, when: &str, value: Option<&str>, value2: Option<&str>, fill: &str, ink: Option<&str>| Rule { range: range.into(), when: when.into(), value: value.map(str::to_owned), value2: value2.map(str::to_owned), fill: Some(fill.into()), ink: ink.map(str::to_owned) };
        let rules = vec![
            rule("B2:B20", "gt", Some("300"), None, "red", Some("red")),
            rule("B2:B20", "between", Some("10"), Some("20.5"), "yellow", None),
            rule("A2:A20", "eq", Some("Say \"hi\" & go"), None, "green", None),
            rule("A2:A20", "contains", Some("otel"), None, "red", Some("red")),
            rule("A2:A20", "blank", None, None, "stone", None),
            rule("C2", "notBlank", None, None, "teal", None),
            rule("B2:B20", "scale", None, None, "blue", None),
            rule("B2:B20", "lt", Some("-5"), None, "amber", None),
            rule("B2:B20", "neq", Some("0"), None, "violet", None),
        ];
        let sheet = Sheet { name: "Costs".into(), cells: cells.clone(), values: cells, rules: rules.clone(), lists: vec![((1, 0), vec!["Hotel".into(), "Flat".into()])], ..Sheet::default() };
        let xlsx = sheets_to_xlsx(&[sheet], "Costs").unwrap();
        let part = |name: &str| { let mut a = zip::ZipArchive::new(Cursor::new(xlsx.as_slice())).unwrap(); let mut out = String::new(); std::io::Read::read_to_string(&mut a.by_name(name).unwrap(), &mut out).unwrap(); out };
        let sheet_xml = part("xl/worksheets/sheet1.xml");
        // The last rule wins in Sheets, so it is Excel's priority 1; the rules sit between the cells and the dropdowns.
        assert!(sheet_xml.contains("</sheetData><conditionalFormatting sqref=\"B2:B20\"><cfRule dxfId=\"0\" priority=\"9\" type=\"cellIs\" operator=\"greaterThan\"><formula>300</formula></cfRule></conditionalFormatting>"), "{sheet_xml}");
        assert!(sheet_xml.contains("<formula>&quot;Say &quot;&quot;hi&quot;&quot; &amp; go&quot;</formula>") && sheet_xml.contains("text=\"otel\"><formula>NOT(ISERROR(SEARCH(&quot;otel&quot;,A2)))</formula>"), "{sheet_xml}");
        assert!(sheet_xml.contains("priority=\"1\" type=\"cellIs\" operator=\"notEqual\"><formula>0</formula></cfRule></conditionalFormatting><dataValidations"), "{sheet_xml}");
        // Two rules with the same colours share one format.
        let styles = part("xl/styles.xml");
        assert!(styles.contains("</cellStyles><dxfs count=\"7\"><dxf><font><color rgb=\"FFD93F3F\"/></font><fill><patternFill><bgColor rgb=\"FF"), "{styles}");
        let back = xlsx_to_sheets(&xlsx).unwrap();
        assert_eq!(back.rules[0], rules);
        // Excel's own: a rule against another cell, an icon set and a data bar are left behind; no priorities keeps the order.
        let theirs = b"<worksheet><sheetData/><conditionalFormatting sqref=\"a1:a9 C1:C9\"><cfRule type=\"cellIs\" dxfId=\"0\" priority=\"2\" operator=\"greaterThan\"><formula>$B$1</formula></cfRule><cfRule type=\"iconSet\" priority=\"3\"><iconSet><cfvo type=\"percent\" val=\"0\"/></iconSet></cfRule><cfRule type=\"cellIs\" dxfId=\"0\" priority=\"1\" operator=\"lessThan\"><formula>5</formula></cfRule></conditionalFormatting></worksheet>";
        assert_eq!(sheet_rules(theirs, &[(Some("red".into()), None)]), vec![rule("A1:A9", "lt", Some("5"), None, "red", None)]);
    }

    #[test]
    fn excel_colours_map_to_the_nearest_tone() {
        assert_eq!(nearest_tone("FFFF0000", false).as_deref(), Some("red"));
        assert_eq!(nearest_tone("FF000000", false), None);
        assert_eq!(nearest_tone("FFFFFFFF", true), None);
        assert_eq!(nearest_tone("FFFFFF00", true).as_deref(), Some("yellow"));
        assert_eq!(nearest_tone("FF4472C4", false).as_deref(), Some("blue"));
        assert_eq!(nearest_tone("theme", true), None);
        // A plain style part gives no looks; xf 0 is plain.
        assert_eq!(xf_looks(styles_xml(&[], &[]).as_bytes()), vec![None]);
    }

    #[test]
    fn a_workbook_goes_to_excel_and_back() {
        let budget = rows(&[
            &["Item", "Cost", "Due"],
            &["Hotel <& co>", "320", "2026-12-06"],
            &["Lunch", "$40", ""],
            &["Total", "=SUM(B2:B3)", "=XLOOKUP(\"Lunch\",A2:A3,B2:B3,\"none\")"],
            &[" padded ", "", "=IF(B4>300,TRUE,FALSE)"],
        ]);
        let values = rows(&[&["Item", "Cost", "Due"], &["Hotel <& co>", "320", "2026-12-06"], &["Lunch", "$40", ""], &["Total", "360", "40"], &[" padded ", "", "TRUE"]]);
        let people = rows(&[&["People", "8"], &["Each", "='Budget sheet'!B4/B1"]]);
        let book = [
            Sheet { name: "Budget sheet".into(), cells: budget.clone(), values, looks: Vec::new(), lists: Vec::new(), ..Sheet::default() },
            Sheet { name: "People".into(), cells: people.clone(), values: rows(&[&["People", "8"], &["Each", "45"]]), looks: Vec::new(), lists: Vec::new(), ..Sheet::default() },
        ];
        let bytes = sheets_to_xlsx(&book, "Trip").expect("written");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_slice())).expect("a zip");
        let mut budget_xml = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("xl/worksheets/sheet1.xml").expect("sheet 1"), &mut budget_xml).expect("text");
        assert!(budget_xml.contains("<c r=\"B4\"><f>SUM(B2:B3)</f><v>360</v></c>"), "{budget_xml}");
        assert!(budget_xml.contains("_xlfn.XLOOKUP("), "newer functions are marked for Excel");
        assert!(budget_xml.contains("<c r=\"B2\"><v>320</v></c>"));
        assert!(budget_xml.contains("Hotel &lt;&amp; co&gt;"));

        let back = xlsx_to_sheets(&bytes).expect("read back");
        assert!(!back.cut_short);
        assert_eq!(back.sheets.len(), 2);
        assert_eq!(back.sheets[0].0, "Budget sheet");
        // Empty cells at a row's end are not written, so compare without them.
        let trimmed = |r: &[Vec<String>]| r.iter().map(|row| { let mut row = row.clone(); while row.last().is_some_and(String::is_empty) { row.pop(); } row }).collect::<Vec<_>>();
        assert_eq!(trimmed(&back.sheets[0].1), trimmed(&budget));
        assert_eq!(back.sheets[1].1, people);
    }

    #[test]
    fn excel_files_read_with_shared_strings_shared_formulas_and_dates() {
        let workbook = r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Q1 &amp; Q2" sheetId="1" r:id="rId7"/></sheets></workbook>"#;
        let rels = r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/data.xml"/></Relationships>"#;
        let strings = r#"<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Month</t></si><si><r><t>Sa</t></r><r><rPr><b/></rPr><t>les</t></r></si><si><t>Jan</t><rPh><t>x</t></rPh></si></sst>"#;
        let styles = r#"<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="d mmm yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="14"/></cellXfs></styleSheet>"#;
        let sheet = r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
            <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>
            <row r="2"><c r="A2" s="1"><v>46362</v></c><c r="B2"><v>0.30000000000000004</v></c><c r="C2"><f t="shared" ref="C2:C4" si="0">B2*$B$2+_xlfn.IFS(A2&gt;0,1)</f><v>1</v></c></row>
            <row r="3"><c r="A3" s="2"><v>46363.5</v></c><c r="B3" t="b"><v>1</v></c><c r="C3"><f t="shared" si="0"/><v>2</v></c></row>
            <row r="5"><c r="B5" t="inlineStr"><is><t>=not a formula</t></is></c><c r="C5" t="e"><v>#N/A</v></c></row>
        </sheetData></worksheet>"#;
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, text) in [("xl/workbook.xml", workbook), ("xl/_rels/workbook.xml.rels", rels), ("xl/sharedStrings.xml", strings), ("xl/styles.xml", styles), ("xl/worksheets/data.xml", sheet)] {
            zip.start_file(name, zip::write::SimpleFileOptions::default()).expect("start");
            zip.write_all(text.as_bytes()).expect("write");
        }
        let bytes = zip.finish().expect("zip").into_inner();
        let opened = xlsx_to_sheets(&bytes).expect("opened");
        let (name, grid) = &opened.sheets[0];
        assert_eq!(name, "Q1 & Q2");
        assert_eq!(grid[0], ["Month", "Sales", "Jan"]);
        assert_eq!(grid[1], ["2026-12-06", "0.3", "=B2*$B$2+IFS(A2>0,1)"]);
        assert_eq!(grid[2], ["2026-12-07 12:00", "TRUE", "=B3*$B$2+IFS(A3>0,1)"]);
        assert!(grid[3].iter().all(String::is_empty));
        assert_eq!(grid[4], ["", "'=not a formula", "#N/A"]);
        assert!(xlsx_to_sheets(b"not a zip").is_err());
    }

    #[test]
    fn references_move_as_shared_formulas_mean() {
        assert_eq!(moved("A1+$B1+C$1+$D$1+SUM(E1:E3)", 2, 1), "B3+$B3+D$1+$D$1+SUM(F3:F5)");
        assert_eq!(moved("\"A1\"&'My A1'!A1&LOG10(A1)", 1, 0), "\"A1\"&'My A1'!A2&LOG10(A2)");
        assert_eq!(moved("\"café\"&A1", 1, 0), "\"café\"&A2");
        assert_eq!(formula_out("=TEXTJOIN(\",\",TRUE,A1:A3)&IF(1,\"IFS(\")"), "_xlfn.TEXTJOIN(\",\",TRUE,A1:A3)&IF(1,\"IFS(\")");
        let mut taken = vec![];
        assert_eq!(excel_name("a/b", &mut taken), "a b");
        assert_eq!(excel_name("A B", &mut taken), "A B 2");
        assert_eq!(excel_name(&"x".repeat(40), &mut taken).len(), 31);
    }
}
