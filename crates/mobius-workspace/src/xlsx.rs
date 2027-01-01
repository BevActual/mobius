//! Excel workbooks (.xlsx) to and from Sheets' own workbooks (a folder of CSV sheets), so a workbook goes to someone
//! on Excel and an Excel file opens in Sheets. Cells, formulas, sheet names, cell looks, dropdowns, number formats
//! (Number, Currency, Percentage, Date), column widths, a frozen top row or first column, conditional formatting and
//! column, line and area charts travel, and comments on cells as Excel's notes; dates come in as 2026-12-06. Anything
//! else in an Excel file (other charts, pictures, pivot tables) is left behind on the way in.
use std::collections::HashMap;
use std::io::{Cursor, Write};

use quick_xml::events::Event as XmlEvent;
use quick_xml::reader::Reader;

use crate::docx::{attr, esc, local, part};
use crate::formula::{cell_name, parse_cell};
use crate::xlsx_in::{list_rules, read_table, without_tables, ListRule, Palette, Table};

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
const NEWER: [&str; 27] = [
    "IFS", "SWITCH", "TEXTJOIN", "XLOOKUP", "IFNA", "DAYS", "XOR", "CONCAT", "MAXIFS", "MINIFS", "ISOWEEKNUM", "STDEV.S", "STDEV.P", "VAR.S", "VAR.P", "PERCENTILE.INC", "QUARTILE.INC", "T.TEST", "F.TEST",
    "CHISQ.TEST", "CONFIDENCE.T", "BETA.INV", "T.DIST.2T", "T.DIST.RT", "T.INV.2T", "F.DIST.RT", "CHISQ.DIST.RT",
];

const RELS_HEAD: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">";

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
    /// The sheet's charts, each drawn from a range of it.
    pub charts: Vec<Chart>,
    /// Notes on cells (Excel's comments): the cell, who wrote it, and what it says.
    pub notes: Vec<Note>,
    /// Merged cells: each block's first and last cell (row, column), shown as one cell.
    pub merges: Vec<Merge>,
    /// Rows (from 0) with a height of their own, in pixels as Sheets draws them.
    pub heights: Vec<(usize, u32)>,
    /// Whether the sheet is protected (Excel's Protect Sheet, without a password): its cells can't be changed.
    pub protected: bool,
}

/// The most rows with their own height kept on a sheet.
pub const MAX_HEIGHTS: usize = 2000;

/// A row's height in Excel's points from Sheets' pixels, and back (a point is 4/3 of a pixel on screen).
fn excel_height(px: u32) -> f64 {
    f64::from(px) * 0.75
}
fn px_height(pt: f64) -> u32 {
    (pt / 0.75).round().clamp(12.0, 600.0) as u32
}

/// Rows Excel gives a height of their own (`customHeight`), row from 0 and pixels.
fn sheet_heights(xml: &[u8]) -> Vec<(usize, u32)> {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut found = Vec::new();
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) | XmlEvent::Empty(e) if local(e.name()) == "row" => {
                let custom = attr(&e, "customHeight").is_some_and(|v| v == "1" || v == "true");
                let at = attr(&e, "r").and_then(|r| r.parse::<usize>().ok()).filter(|r| *r >= 1);
                let ht = attr(&e, "ht").and_then(|h| h.parse::<f64>().ok()).filter(|h| h.is_finite() && *h > 0.0);
                if let (true, Some(r), Some(ht)) = (custom, at, ht) {
                    if found.len() < MAX_HEIGHTS {
                        found.push((r - 1, px_height(ht)));
                    }
                }
            }
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    found
}

/// A block of cells shown as one: its top-left and bottom-right cells (row, column, from 0).
pub type Merge = ((usize, usize), (usize, usize));

/// The most merged blocks kept on a sheet.
pub const MAX_MERGES: usize = 1000;

/// A block as Excel and Sheets write it, such as `A1:C2`.
pub fn merge_name(m: &Merge) -> String {
    format!("{}:{}", cell_name(m.0 .0, m.0 .1), cell_name(m.1 .0, m.1 .1))
}

/// A block from `A1:C2` (either way round); None for one cell or what is not a block.
pub fn parse_merge(text: &str) -> Option<Merge> {
    let (a, b) = text.trim().split_once(':')?;
    let (a, b) = (parse_cell(&a.replace('$', ""))?, parse_cell(&b.replace('$', ""))?);
    let m = ((a.0.min(b.0), a.1.min(b.1)), (a.0.max(b.0), a.1.max(b.1)));
    (m.0 != m.1).then_some(m)
}

/// Blocks that do not overlap one already kept, at most `MAX_MERGES`, in the order given.
pub fn apart(merges: impl IntoIterator<Item = Merge>) -> Vec<Merge> {
    let mut kept: Vec<Merge> = Vec::new();
    for m in merges {
        if kept.len() >= MAX_MERGES {
            break;
        }
        if !kept.iter().any(|k| m.0 .0 <= k.1 .0 && k.0 .0 <= m.1 .0 && m.0 .1 <= k.1 .1 && k.0 .1 <= m.1 .1) {
            kept.push(m);
        }
    }
    kept
}

/// A sheet's merged blocks as Excel's `<mergeCells>`.
fn merges_xml(merges: &[Merge]) -> String {
    if merges.is_empty() {
        return String::new();
    }
    let cells: String = merges.iter().map(|m| format!("<mergeCell ref=\"{}\"/>", merge_name(m))).collect();
    format!("<mergeCells count=\"{}\">{cells}</mergeCells>", merges.len())
}

/// A sheet's merged blocks from Excel's `<mergeCells>`.
fn sheet_merges(xml: &[u8]) -> Vec<Merge> {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut found = Vec::new();
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) | XmlEvent::Empty(e) if local(e.name()) == "mergeCell" => {
                if let Some(m) = attr(&e, "ref").as_deref().and_then(parse_merge) {
                    found.push(m);
                }
            }
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    apart(found)
}

/// A note on a cell: Sheets' comment on it, Excel's comment (a "note" in newer Excel).
#[derive(Clone, Default, PartialEq, Eq, Debug)]
pub struct Note {
    pub at: (usize, usize),
    pub by: String,
    pub text: String,
}

/// The most notes a sheet takes to or from Excel (the most comments a Sheets sheet keeps).
const MAX_NOTES: usize = 200;
const MAX_NOTE_TEXT: usize = 4000;

/// A sheet's notes as Excel's comments part: the writers once each, then a comment a cell.
fn comments_xml(notes: &[Note]) -> String {
    let mut authors: Vec<&str> = Vec::new();
    let mut list = String::new();
    for note in notes {
        let author = authors.iter().position(|a| *a == note.by).unwrap_or_else(|| {
            authors.push(&note.by);
            authors.len() - 1
        });
        list.push_str(&format!("<comment ref=\"{}\" authorId=\"{author}\"><text><t xml:space=\"preserve\">{}</t></text></comment>", cell_name(note.at.0, note.at.1), esc(&note.text)));
    }
    let authors: String = authors.iter().map(|a| format!("<author>{}</author>", esc(a))).collect();
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><comments xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><authors>{authors}</authors><commentList>{list}</commentList></comments>")
}

/// The boxes Excel draws the notes in (it shows none without them): one hidden box beside each cell, in the legacy
/// drawing format Excel still uses for notes. `sheet` (from 1) keeps the shapes' ids apart across sheets.
fn notes_vml(notes: &[Note], sheet: usize) -> String {
    let mut shapes = String::new();
    for (k, note) in notes.iter().enumerate() {
        let (r, c) = note.at;
        shapes.push_str(&format!(
            "<v:shape id=\"_x0000_s{}\" type=\"#_x0000_t202\" style=\"position:absolute;margin-left:60pt;margin-top:2pt;width:144pt;height:80pt;z-index:{};visibility:hidden\" fillcolor=\"#ffffe1\" o:insetmode=\"auto\"><v:fill color2=\"#ffffe1\"/><v:shadow on=\"t\" color=\"black\" obscured=\"t\"/><v:path o:connecttype=\"none\"/><v:textbox style=\"mso-direction-alt:auto\"><div style=\"text-align:left\"></div></v:textbox><x:ClientData ObjectType=\"Note\"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>{}, 15, {}, 2, {}, 15, {}, 4</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>{r}</x:Row><x:Column>{c}</x:Column></x:ClientData></v:shape>",
            sheet * 1024 + k + 1,
            k + 1,
            c + 1,
            r,
            c + 3,
            r + 4
        ));
    }
    format!("<xml xmlns:v=\"urn:schemas-microsoft-com:vml\" xmlns:o=\"urn:schemas-microsoft-com:office:office\" xmlns:x=\"urn:schemas-microsoft-com:office:excel\"><o:shapelayout v:ext=\"edit\"><o:idmap v:ext=\"edit\" data=\"{sheet}\"/></o:shapelayout><v:shapetype id=\"_x0000_t202\" coordsize=\"21600,21600\" o:spt=\"202\" path=\"m,l,21600r21600,l21600,xe\"><v:stroke joinstyle=\"miter\"/><v:path gradientshapeok=\"t\" o:connecttype=\"rect\"/></v:shapetype>{shapes}</xml>")
}

/// What a note says, from Excel's text. A comment thread from newer Excel reaches older readers as one note that
/// opens with a warning; that goes, and the comment and its replies stay.
fn note_text(text: &str) -> String {
    let text = text.replace("\r\n", "\n");
    let said = match text.strip_prefix("[Threaded comment]") {
        Some(rest) => {
            let body = rest.find("Comment:\n").map_or(rest, |at| &rest[at + "Comment:\n".len()..]);
            body.lines().map(str::trim).collect::<Vec<_>>().join("\n")
        }
        None => text,
    };
    said.trim().chars().take(MAX_NOTE_TEXT).collect()
}

/// A sheet's notes from its comments part (found through the sheet's relationships: `comments1.xml` as Excel
/// names it, `comments/comment1.xml` as some other writers do; a thread's own part is not one).
fn sheet_notes(archive: &mut zip::ZipArchive<Cursor<&[u8]>>, path: &str, budget: &mut u64) -> Vec<Note> {
    let mut out: Vec<Note> = Vec::new();
    let found: Vec<String> = part_rels(archive, path, budget).into_values().filter(|t| t.rsplit('/').next().is_some_and(|f| f.starts_with("comment") && f.ends_with(".xml"))).collect();
    for comments in found {
        let Some(xml) = part(archive, &comments, budget) else { continue };
        let mut authors: Vec<String> = Vec::new();
        let mut reader = Reader::from_reader(xml.as_slice());
        let mut buf = Vec::new();
        let (mut in_author, mut in_t, mut in_phonetic) = (false, false, false);
        let mut text = String::new();
        let mut current: Option<((usize, usize), usize)> = None;
        loop {
            match reader.read_event_into(&mut buf) {
                Ok(XmlEvent::Start(e)) => match local(e.name()).as_str() {
                    "author" => { in_author = true; authors.push(String::new()); }
                    "comment" => {
                        text.clear();
                        current = attr(&e, "ref").and_then(|r| parse_cell(&r)).map(|at| (at, attr(&e, "authorId").and_then(|a| a.parse().ok()).unwrap_or(usize::MAX)));
                    }
                    "t" => in_t = true,
                    "rPh" => in_phonetic = true,
                    _ => {}
                },
                Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                    "author" => in_author = false,
                    "t" => in_t = false,
                    "rPh" => in_phonetic = false,
                    "comment" => {
                        if let Some((at, author)) = current.take() {
                            let said = note_text(&text);
                            // A thread's writer is named by an id only people's own Excel can read.
                            let by: String = authors.get(author).filter(|a| !a.starts_with("tc=")).map(|a| a.trim().chars().take(40).collect()).unwrap_or_default();
                            // Excel opens a note with its writer's name in bold; said once is enough.
                            let said = said.strip_prefix(&format!("{by}:")).filter(|_| !by.is_empty()).map_or(said.clone(), |rest| rest.trim().to_owned());
                            if !said.is_empty() && out.len() < MAX_NOTES && !out.iter().any(|n| n.at == at) {
                                out.push(Note { at, by, text: said });
                            }
                        }
                    }
                    _ => {}
                },
                Ok(XmlEvent::Text(t)) if in_author => { if let Some(a) = authors.last_mut() { a.push_str(&t.decode().unwrap_or_default()); } }
                Ok(XmlEvent::GeneralRef(r)) if in_author => { if let Some(a) = authors.last_mut() { a.push_str(&entity(&r)); } }
                Ok(XmlEvent::Text(t)) if in_t && !in_phonetic && current.is_some() => text.push_str(&t.decode().unwrap_or_default()),
                Ok(XmlEvent::GeneralRef(r)) if in_t && !in_phonetic && current.is_some() => text.push_str(&entity(&r)),
                Ok(XmlEvent::Eof) | Err(_) => break,
                _ => {}
            }
            buf.clear();
        }
    }
    out
}

/// A chart as Sheets keeps it: `kind` is column, line or area; `range` (A1:C7) has the categories down its first
/// column and the series' names along its first row; `at` is the cell its top left corner sits on.
#[derive(Clone, Default, PartialEq, Eq, Debug)]
pub struct Chart {
    pub kind: String,
    pub range: String,
    pub at: String,
    pub title: Option<String>,
}

/// The cells a chart takes up in Excel, across and down from where it is placed.
const CHART_SPAN: (usize, usize) = (8, 16);
const CHART_NS: &str = "xmlns:c=\"http://schemas.openxmlformats.org/drawingml/2006/chart\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";

/// A sheet's name as a formula writes it before `!`: in quotes, with a quote in it doubled.
pub(crate) fn sheet_ref(name: &str) -> String {
    format!("'{}'", name.replace('\'', "''"))
}

/// `$A$2:$A$7` for the cells from (r0, c0) to (r1, c1).
fn fixed_range(r0: usize, c0: usize, r1: usize, c1: usize) -> String {
    let fixed = |r: usize, c: usize| { let name = cell_name(r, c); let split = name.find(|ch: char| ch.is_ascii_digit()).unwrap_or(name.len()); format!("${}${}", &name[..split], &name[split..]) };
    if (r0, c0) == (r1, c1) { fixed(r0, c0) } else { format!("{}:{}", fixed(r0, c0), fixed(r1, c1)) }
}

/// One chart as Excel's chart part: a series for each column after the first, named by the range's first row, over
/// the categories in its first column. Excel reads the numbers from the cells, so none are kept here.
fn chart_xml(chart: &Chart, sheet: &str) -> Option<String> {
    let (from, to) = chart.range.split_once(':')?;
    let ((r0, c0), (r1, c1)) = (parse_cell(from)?, parse_cell(to)?);
    if r1 <= r0 || c1 <= c0 {
        return None;
    }
    let on = esc(&sheet_ref(sheet));
    let mut series = String::new();
    for (i, c) in (c0 + 1..=c1).enumerate() {
        // A line has no dots on it, as Sheets draws it.
        let marker = if chart.kind == "line" { "<c:marker><c:symbol val=\"none\"/></c:marker>" } else { "" };
        series.push_str(&format!(
            "<c:ser><c:idx val=\"{i}\"/><c:order val=\"{i}\"/><c:tx><c:strRef><c:f>{on}!{}</c:f></c:strRef></c:tx>{marker}<c:cat><c:strRef><c:f>{on}!{}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>{on}!{}</c:f></c:numRef></c:val></c:ser>",
            fixed_range(r0, c, r0, c), fixed_range(r0 + 1, c0, r1, c0), fixed_range(r0 + 1, c, r1, c)
        ));
    }
    let axes = "<c:axId val=\"1\"/><c:axId val=\"2\"/>";
    // Lying bars, the first name at the top as Sheets has it (Excel starts at the bottom), so the names are at the left.
    let bar = chart.kind == "bar";
    let (dir, order, names_at, sums_at) = if bar { ("bar", "maxMin", "l", "t") } else { ("col", "minMax", "b", "l") };
    let plot = match chart.kind.as_str() {
        "line" => format!("<c:lineChart><c:grouping val=\"standard\"/><c:varyColors val=\"0\"/>{series}<c:marker val=\"1\"/>{axes}</c:lineChart>"),
        "area" => format!("<c:areaChart><c:grouping val=\"standard\"/><c:varyColors val=\"0\"/>{series}{axes}</c:areaChart>"),
        _ => format!("<c:barChart><c:barDir val=\"{dir}\"/><c:grouping val=\"clustered\"/><c:varyColors val=\"0\"/>{series}<c:gapWidth val=\"80\"/>{axes}</c:barChart>"),
    };
    let title = match chart.title.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        Some(t) => format!("<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>{}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val=\"0\"/></c:title><c:autoTitleDeleted val=\"0\"/>", esc(t)),
        None => "<c:autoTitleDeleted val=\"1\"/>".to_owned(),
    };
    // One series needs no legend: its name is the title's to say.
    let legend = if c1 - c0 > 1 { "<c:legend><c:legendPos val=\"b\"/><c:overlay val=\"0\"/></c:legend>" } else { "" };
    Some(format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><c:chartSpace {CHART_NS}><c:chart>{title}<c:plotArea><c:layout/>{plot}<c:catAx><c:axId val=\"1\"/><c:scaling><c:orientation val=\"{order}\"/></c:scaling><c:delete val=\"0\"/><c:axPos val=\"{names_at}\"/><c:crossAx val=\"2\"/></c:catAx><c:valAx><c:axId val=\"2\"/><c:scaling><c:orientation val=\"minMax\"/></c:scaling><c:delete val=\"0\"/><c:axPos val=\"{sums_at}\"/><c:majorGridlines/><c:crossAx val=\"1\"/></c:valAx></c:plotArea>{legend}<c:plotVisOnly val=\"1\"/></c:chart></c:chartSpace>"
    ))
}

/// A sheet's drawing part: each chart (by its number among the workbook's) anchored at its cell.
fn drawing_xml(placed: &[(usize, usize)]) -> String {
    let mut xml = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><xdr:wsDr xmlns:xdr=\"http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\">");
    for (i, (r, c)) in placed.iter().enumerate() {
        let n = i + 1;
        xml.push_str(&format!(
            "<xdr:twoCellAnchor><xdr:from><xdr:col>{c}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>{r}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>{}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>{}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=\"\"><xdr:nvGraphicFramePr><xdr:cNvPr id=\"{}\" name=\"Chart {n}\"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"0\" cy=\"0\"/></xdr:xfrm><a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/chart\"><c:chart xmlns:c=\"http://schemas.openxmlformats.org/drawingml/2006/chart\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" r:id=\"rId{n}\"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>",
            c + CHART_SPAN.0, r + CHART_SPAN.1, n + 1
        ));
    }
    xml.push_str("</xdr:wsDr>");
    xml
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
    if let Some(w) = crate::when::read(value) {
        return crate::formula::plain(w.at);
    }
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
fn dxf_looks(xml: &[u8], palette: &Palette) -> Vec<(Option<String>, Option<String>)> {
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
                    if let (Some(d), Some(rgb)) = (out.last_mut(), palette.of(&e)) {
                        d.1 = nearest_tone(&rgb, false);
                    }
                }
                // Excel writes a conditional fill as the pattern's background; others use the foreground.
                "bgColor" | "fgColor" if in_fill => {
                    if let (Some(d), Some(rgb)) = (out.last_mut(), palette.of(&e)) {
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
fn sheet_rules(xml: &[u8], palette: &Palette, dxfs: &[(Option<String>, Option<String>)]) -> Vec<Rule> {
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
                "conditionalFormatting" => range = attr(&e, "sqref").map(|s| s.to_uppercase()).unwrap_or_default(),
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
                if let (Some(n), Some(rgb)) = (now.as_mut(), palette.of(&e)) {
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
                    // Excel can have one rule on several blocks; Sheets has a rule for each.
                    let blocks: Vec<&str> = range.split_whitespace().filter(|r| r.chars().all(|c| c.is_ascii_alphanumeric() || c == ':')).collect();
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
                    for block in blocks {
                        if out.len() < MAX_RULES {
                            out.push((priority, Rule { range: block.to_owned(), when: when.to_owned(), value: v.clone(), value2: v2.clone(), fill: fill.clone(), ink: ink.clone() }));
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

/// Whether a sheet is protected: its `<sheetProtection>` has `sheet` on (Excel leaves it out, or writes 0, when not).
fn sheet_protected(xml: &[u8]) -> bool {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) if local(e.name()) == "sheetProtection" => return attr(&e, "sheet").is_some_and(|v| v == "1" || v == "true"),
            Ok(XmlEvent::Eof) | Err(_) => return false,
            _ => {}
        }
        buf.clear();
    }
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

/// The hidden sheet that holds the choices a rule has no room for; it is not a sheet of the workbook when it comes back.
const LISTS_SHEET: &str = "Mobius lists";

/// Dropdowns' choices kept in cells, a column each.
struct ListsAside {
    name: String,
    lists: Vec<Vec<String>>,
}

impl ListsAside {
    fn new(name: String) -> ListsAside {
        ListsAside { name, lists: Vec::new() }
    }

    /// Where these choices are, as a rule points at them.
    fn at(&mut self, choices: &[String]) -> String {
        let c = self.lists.iter().position(|l| l == choices).unwrap_or_else(|| {
            self.lists.push(choices.to_vec());
            self.lists.len() - 1
        });
        format!("{}!{}", sheet_ref(&self.name), fixed_range(0, c, choices.len().saturating_sub(1), c))
    }

    /// The sheet itself, when it holds anything.
    fn sheet(self) -> Option<(String, String)> {
        let rows = self.lists.iter().map(Vec::len).max()?;
        let mut xml = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData>");
        for r in 0..rows {
            xml.push_str(&format!("<row r=\"{}\">", r + 1));
            for (c, list) in self.lists.iter().enumerate() {
                if let Some(said) = list.get(r) {
                    xml.push_str(&format!("<c r=\"{}\" t=\"inlineStr\"><is><t>{}</t></is></c>", cell_name(r, c), esc(said)));
                }
            }
            xml.push_str("</row>");
        }
        xml.push_str("</sheetData></worksheet>");
        Some((self.name, xml))
    }
}

/// A sheet's cells' looks, with a format of its own for each cell that is typed as a date, money or a percentage.
fn with_typed(sheet: &Sheet) -> Vec<((usize, usize), Look)> {
    let mut looks = sheet.looks.clone();
    let have: HashMap<(usize, usize), usize> = looks.iter().enumerate().map(|(i, (at, _))| (*at, i)).collect();
    for (r, row) in sheet.cells.iter().enumerate() {
        for (c, typed) in row.iter().enumerate() {
            // A formula that comes to a day or a time shows as one there too.
            let shown = if typed.starts_with('=') { sheet.values.get(r).and_then(|v| v.get(c)).and_then(|v| crate::when::read(v)).map(|w| if w.shown == "time" { "hours" } else { w.shown }) } else { typed_number(typed).map(|(_, shown)| shown) };
            let Some(shown) = shown else { continue };
            match have.get(&(r, c)) {
                Some(i) => { looks[*i].1.num.get_or_insert_with(|| shown.to_owned()); }
                None => looks.push(((r, c), Look { num: Some(shown.to_owned()), ..Look::default() })),
            }
        }
    }
    looks
}

/// A sheet's dropdowns as Excel's `<dataValidations>`: cells with the same choices in one rule, an inline list
/// (`"a,b,c"`). Choices with a comma or a quote, or a list longer than Excel's 255 characters, cannot be written inline
/// and are set aside in cells the rule points at.
fn validations_xml(lists: &[((usize, usize), Vec<String>)], aside: &mut ListsAside) -> String {
    let mut groups: Vec<(&Vec<String>, Vec<String>)> = Vec::new();
    for ((r, c), choices) in lists.iter().take(MAX_LISTED).filter(|(_, choices)| !choices.is_empty()) {
        match groups.iter_mut().find(|(c, _)| *c == choices) {
            Some((_, cells)) => cells.push(cell_name(*r, *c)),
            None => groups.push((choices, vec![cell_name(*r, *c)])),
        }
    }
    if groups.is_empty() {
        return String::new();
    }
    let rules: String = groups
        .iter()
        .map(|(choices, cells)| {
            let text = choices.join(",");
            let inline = text.chars().count() <= MAX_LIST_TEXT && !choices.iter().any(|x| x.contains([',', '"']));
            let list = if inline { format!("\"{text}\"") } else { aside.at(choices) };
            format!("<dataValidation type=\"list\" allowBlank=\"1\" showErrorMessage=\"0\" sqref=\"{}\"><formula1>{}</formula1></dataValidation>", cells.join(" "), esc(&list))
        })
        .collect();
    format!("<dataValidations count=\"{}\">{rules}</dataValidations>", groups.len())
}

/// A sheet's name and its cells as typed.
type Cells = (String, Vec<Vec<String>>);

/// Each dropdown cell of `sheet` with its choices: those written in the rule, or those in the cells it points at (a
/// block, on this sheet or another, or a name for one). A list worked out by a formula is left behind.
fn list_choices(rules: &[ListRule], sheet: &str, sheets: &[Cells], names: &[DefinedName]) -> Vec<((usize, usize), Vec<String>)> {
    let mut out = Vec::new();
    for rule in rules {
        let list = rule.list.trim();
        let said: Vec<String> = match list.strip_prefix('"').and_then(|t| t.strip_suffix('"')) {
            Some(inner) => inner.split(',').map(str::to_owned).collect(),
            None => match names.iter().find(|n| n.name.eq_ignore_ascii_case(list)) {
                Some(n) => cells_in(sheets, &n.sheet, &n.range),
                None => {
                    let named = if list.contains('!') { list.to_owned() } else { format!("{}!{list}", sheet_ref(sheet)) };
                    defined_reference(&named).map(|(on, range)| cells_in(sheets, &on, &range)).unwrap_or_default()
                }
            },
        };
        let mut choices: Vec<String> = Vec::new();
        for c in said.iter().map(|c| c.trim()).filter(|c| !c.is_empty()) {
            if !choices.iter().any(|x| x == c) {
                choices.push(c.to_owned());
            }
        }
        if choices.is_empty() {
            continue;
        }
        for range in rule.cells.split_whitespace() {
            let (from, to) = range.split_once(':').unwrap_or((range, range));
            let (Some((r1, c1)), Some((r2, c2))) = (parse_cell(from), parse_cell(to)) else { continue };
            for r in r1.min(r2)..=r1.max(r2) {
                for c in c1.min(c2)..=c1.max(c2) {
                    if out.len() >= MAX_LISTED {
                        return out;
                    }
                    out.push(((r, c), choices.clone()));
                }
            }
        }
    }
    out
}

/// The most cells looked through for one dropdown's choices.
const MAX_LIST_CELLS: usize = 2_000;

/// What is typed in a block of a sheet (cells with formulas are passed over: they are not worked out here).
fn cells_in(sheets: &[Cells], sheet: &str, range: &str) -> Vec<String> {
    let (from, to) = range.split_once(':').unwrap_or((range, range));
    let (Some(from), Some(to), Some((_, rows))) = (parse_cell(from), parse_cell(to), sheets.iter().find(|(n, _)| n.eq_ignore_ascii_case(sheet))) else { return Vec::new() };
    let block = rows.iter().skip(from.0).take((to.0 + 1).saturating_sub(from.0));
    block.flat_map(|row| row.iter().skip(from.1).take((to.1 + 1).saturating_sub(from.1))).filter(|c| !c.is_empty() && !c.starts_with('=')).take(MAX_LIST_CELLS).cloned().collect()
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
    /// Not locked: it can be changed while the sheet is protected.
    pub open: bool,
}

/// Excel's built-in number format for each of Sheets' (4 is 1,234.50; 7 the region's currency; 10 is 12.50%; 14 a date).
fn num_fmt_id(num: Option<&str>) -> u32 {
    match num {
        Some("number") => 4,
        Some("currency") => 7,
        Some("percent") => 10,
        Some("date") => 14,
        Some(own) => OWN_FORMATS.iter().position(|(n, _)| *n == own).map_or(0, |i| 164 + i as u32),
        None => 0,
    }
}

/// How a value shows that says so itself where it is typed (see `typed_number`), in Excel's patterns.
const OWN_FORMATS: [(&str, &str); 11] = [("time", "h:mm"), ("clock", "h:mm\\ AM/PM"), ("hours", "[h]:mm"), ("seconds", "[h]:mm:ss"), ("day", "yyyy\\-mm\\-dd"), ("moment", "yyyy\\-mm\\-dd\\ hh:mm"), ("month first", "m/d/yyyy"), ("day first", "d/m/yyyy"), ("euro", "\"€\"#,##0.00"), ("pound", "\"£\"#,##0.00"), ("yen", "\"¥\"#,##0")];

/// A number typed with its sign (`€1,200.50`, `12%`), for a cell that shows it in a way its column in Sheets does not.
pub fn typed_as(number: &str, num: &str) -> Option<String> {
    let n: f64 = number.trim().parse().ok().filter(|n: &f64| n.is_finite())?;
    if num == "percent" {
        return Some(format!("{}%", crate::formula::show_number(n * 100.0)));
    }
    let sign = match num { "currency" => '$', "euro" => '€', "pound" => '£', "yen" => '¥', _ => return None };
    let shown = crate::formula::show_number(n.abs());
    let (whole, part) = shown.split_once('.').unwrap_or((&shown, ""));
    let grouped: String = whole.chars().enumerate().flat_map(|(i, c)| (i > 0 && (whole.len() - i) % 3 == 0).then_some(',').into_iter().chain([c])).collect();
    let part = match part.len() { 0 => String::new(), 1 => format!(".{part}0"), _ => format!(".{part}") };
    Some(format!("{}{sign}{grouped}{part}", if n < 0.0 { "-" } else { "" }))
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
            } else if let Some((_, named)) = [('€', "euro"), ('£', "pound"), ('¥', "yen")].iter().find(|(sign, _)| code.contains(*sign)) {
                // Money of one country stays that country's; Sheets' own Currency is the region's.
                named
            } else if code.replace("[$-", "[").contains('$') {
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

/// The Sheets tone nearest an Excel colour (`FFRRGGBB` or `RRGGBB`): the one of its hue, however light or dark it is, or
/// a grey. White fills and black text are Sheets' plain look, so they give none; nor does white text, which Excel has
/// on a dark fill, since Sheets' fills are light.
fn nearest_tone(argb: &str, fill: bool) -> Option<String> {
    let hex = argb.trim();
    let hex = if hex.len() == 8 { hex.get(2..)? } else { hex };
    if hex.len() != 6 {
        return None;
    }
    let rgb = u32::from_str_radix(hex, 16).ok()?;
    let [r, g, b] = [16, 8, 0].map(|s| i64::from((rgb >> s) & 0xFF));
    let from = |v: i64| (r - v).pow(2) + (g - v).pow(2) + (b - v).pow(2);
    if from(255) < 300 || (!fill && from(0) < 3000) {
        return None;
    }
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let spread = max - min;
    // Greys: hardly any colour in it, for how light it is.
    if spread < 10 || spread * 8 < max.min(255 - min) {
        return Some(if fill && max < 70 || !fill && max < 60 { "ink" } else { "stone" }.to_owned());
    }
    let sixth = |a: i64, c: i64| (a - c) as f64 / spread as f64;
    let hue = 60.0 * if max == r { sixth(g, b).rem_euclid(6.0) } else if max == g { sixth(b, r) + 2.0 } else { sixth(r, g) + 4.0 };
    let tone = match hue as u32 {
        0..=13 | 350.. => "red",
        14..=38 => "amber",
        39..=69 => "yellow",
        70..=160 => "green",
        161..=194 => "teal",
        195..=240 => "blue",
        241..=290 => "violet",
        _ => "pink",
    };
    Some(tone.to_owned())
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
        // Excel's order inside: how it lines up, then whether it is locked.
        let inside = format!(
            "{}{}",
            l.align.as_deref().map(|a| format!("<alignment horizontal=\"{a}\"/>")).unwrap_or_default(),
            if l.open { "<protection locked=\"0\"/>" } else { "" }
        );
        let apply = format!("{apply}{}{}", if l.align.is_some() { " applyAlignment=\"1\"" } else { "" }, if l.open { " applyProtection=\"1\"" } else { "" });
        match inside.as_str() {
            "" => xfs.push_str(&format!("<xf numFmtId=\"{num}\" fontId=\"{font}\" fillId=\"{fill}\" borderId=\"{border}\" xfId=\"0\"{apply}/>")),
            inside => xfs.push_str(&format!("<xf numFmtId=\"{num}\" fontId=\"{font}\" fillId=\"{fill}\" borderId=\"{border}\" xfId=\"0\"{apply}>{inside}</xf>")),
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
    let own: Vec<(u32, &str)> = OWN_FORMATS.iter().filter(|(n, _)| looks.iter().any(|l| l.num.as_deref() == Some(*n))).map(|(n, code)| (num_fmt_id(Some(n)), *code)).collect();
    let num_xml = if own.is_empty() { String::new() } else { format!("<numFmts count=\"{}\">{}</numFmts>", own.len(), own.iter().map(|(id, code)| format!("<numFmt numFmtId=\"{id}\" formatCode=\"{}\"/>", esc(code))).collect::<String>()) };
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">{num_xml}<fonts count=\"{}\">{font_xml}</fonts><fills count=\"{}\">{fill_xml}</fills><borders count=\"{}\">{border_xml}</borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs><cellXfs count=\"{}\">{xfs}</cellXfs><cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles>{dxf_xml}</styleSheet>",
        fonts.len(),
        fills.len(),
        borders.len(),
        looks.len() + 1
    )
}

/// Each cellXfs entry's look, from an Excel file's styles part: its font (bold, italic, underline, colour), its solid
/// fill and its horizontal alignment, colours mapped to Sheets' nearest tone. None for an entry that looks plain.
fn xf_looks(xml: &[u8], palette: &Palette) -> Vec<Option<Look>> {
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
                        if let (Some(f), Some(rgb)) = (fonts.last_mut(), palette.of(&e)) {
                            f.ink = nearest_tone(&rgb, false);
                        }
                    }
                    "fill" if in_fills => fills.push(None),
                    "fgColor" if in_fills => {
                        if let (Some(f), Some(rgb)) = (fills.last_mut(), palette.of(&e)) {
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
                    "protection" if in_xf => {
                        if let Some(l) = out.last_mut() {
                            l.open = attr(&e, "locked").is_some_and(|v| v == "0" || v == "false");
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

/// What a cell typed as people type a date, a time, money or a percentage goes to Excel as: the number, and how it shows.
/// Text like that would neither sort nor add up there. None for anything else, which stays as it is.
fn typed_number(typed: &str) -> Option<(String, &'static str)> {
    if let Some(w) = crate::when::read(typed) {
        return Some((crate::formula::plain(w.at), w.shown));
    }
    if typed.trim() != typed || !typed.contains(['$', '€', '£', '¥', '%', ',']) {
        return None;
    }
    let bare = typed.trim_start_matches('-').trim_start_matches(['$', '€', '£', '¥']).trim_end_matches('%');
    // Commas only where thousands part, so `1,2` or a list of numbers is left alone.
    let whole = bare.split('.').next().unwrap_or("");
    let grouped = !bare.contains(',') || whole.split(',').enumerate().all(|(i, g)| g.chars().all(|c| c.is_ascii_digit()) && if i == 0 { (1..=3).contains(&g.len()) } else { g.len() == 3 });
    if !grouped || bare.is_empty() || !bare.chars().all(|c| c.is_ascii_digit() || matches!(c, ',' | '.')) {
        return None;
    }
    let n = crate::formula::number(typed)?;
    let shown = if typed.ends_with('%') { "percent" } else if typed.contains('€') { "euro" } else if typed.contains('£') { "pound" } else if typed.contains('¥') { "yen" } else if typed.contains('$') { "currency" } else { "number" };
    Some((crate::formula::show_number(n), shown))
}

/// A number that must stay as it is written: a code that starts with 0, or more digits than Excel keeps.
fn code_like(text: &str) -> bool {
    let digits = text.trim_start_matches(['-', '+']);
    (digits.len() > 1 && digits.starts_with('0') && digits.as_bytes()[1].is_ascii_digit()) || (digits.len() > 15 && digits.bytes().all(|b| b.is_ascii_digit()))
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
    workbook_xlsx(sheets, title, false, &[])
}

/// A named cell or range of a workbook (Excel's defined name): "Rate" is the cell B2 of "Budget".
#[derive(Debug, Clone, PartialEq)]
pub struct DefinedName {
    pub name: String,
    pub sheet: String,
    /// "B2" or "B2:B10".
    pub range: String,
}

/// A workbook with its named cells and ranges, which go to Excel as defined names.
pub fn named_sheets_to_xlsx(sheets: &[Sheet], title: &str, defined: &[DefinedName]) -> Result<Vec<u8>, String> {
    workbook_xlsx(sheets, title, false, defined)
}

/// `$B$2` or `$B$2:$B$10`, as a defined name's reference has it.
fn absolute(range: &str) -> Option<String> {
    let one = |cell: &str| {
        let cell = cell.trim().replace('$', "");
        let split = cell.find(|c: char| c.is_ascii_digit())?;
        let (letters, digits) = cell.split_at(split);
        (!letters.is_empty() && letters.chars().all(|c| c.is_ascii_alphabetic()) && digits.chars().all(|c| c.is_ascii_digit())).then(|| format!("${}${digits}", letters.to_ascii_uppercase()))
    };
    match range.split_once(':') {
        Some((a, b)) => Some(format!("{}:{}", one(a)?, one(b)?)),
        None => one(range),
    }
}

/// A defined name's reference read back: `'My sheet'!$B$2:$B$10` gives ("My sheet", "B2:B10"). Anything else (a
/// formula, a constant, several blocks, a whole column) is not a block Sheets can name.
fn defined_reference(text: &str) -> Option<(String, String)> {
    let text = text.trim().trim_start_matches('=');
    let (sheet, cells) = text.rsplit_once('!')?;
    let sheet = match sheet.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')) {
        Some(quoted) => quoted.replace("''", "'"),
        None => sheet.to_owned(),
    };
    let range = absolute(cells)?.replace('$', "");
    Some((sheet, range))
}

/// Rows of plain values (a database table, say) as a workbook: text that starts with `=` stays text, never a formula.
pub fn values_to_xlsx(sheets: &[Sheet], title: &str) -> Result<Vec<u8>, String> {
    workbook_xlsx(sheets, title, true, &[])
}

fn workbook_xlsx(sheets: &[Sheet], title: &str, literal: bool, defined: &[DefinedName]) -> Result<Vec<u8>, String> {
    let mut taken = Vec::new();
    let names: Vec<String> = sheets.iter().map(|s| excel_name(&s.name, &mut taken)).collect();
    let mut parts: Vec<(String, String)> = Vec::new();
    // Every look in the workbook once, in first-seen order; a cell's style index is its place here plus one.
    let mut unique: Vec<Look> = Vec::new();
    // A date or money typed as such shows that way in its cell, unless its column says otherwise.
    let looks: Vec<Vec<((usize, usize), Look)>> = sheets.iter().map(|sheet| if literal { sheet.looks.clone() } else { with_typed(sheet) }).collect();
    let mut set_aside = ListsAside::new(excel_name(LISTS_SHEET, &mut taken));
    for sheet in &looks {
        for (_, l) in sheet {
            if *l != Look::default() && !unique.contains(l) {
                unique.push(l.clone());
            }
        }
    }
    let mut dxfs: Vec<(Option<String>, Option<String>)> = Vec::new();
    let mut chart_count = 0;
    let mut more_types = String::new();
    let mut has_notes = false;
    for (i, sheet) in sheets.iter().enumerate() {
        let styled: HashMap<(usize, usize), usize> = looks[i].iter().filter_map(|(at, l)| unique.iter().position(|u| u == l).map(|i| (*at, i + 1))).collect();
        let look_rows = looks[i].iter().map(|((r, _), _)| r + 1).max().unwrap_or(0);
        let mut xml = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">");
        let width = sheet.cells.iter().map(Vec::len).max().unwrap_or(0);
        if width > 0 && !sheet.cells.is_empty() {
            xml.push_str(&format!("<dimension ref=\"A1:{}\"/>", cell_name(sheet.cells.len() - 1, width - 1)));
        }
        xml.push_str(&view_xml(sheet));
        xml.push_str("<sheetData>");
        let none: Vec<String> = Vec::new();
        let heights: HashMap<usize, u32> = sheet.heights.iter().copied().filter(|(r, _)| *r < 1_048_576).take(MAX_HEIGHTS).collect();
        let height_rows = heights.keys().max().map_or(0, |r| r + 1);
        for r in 0..sheet.cells.len().max(look_rows).max(height_rows) {
            let row = sheet.cells.get(r).unwrap_or(&none);
            let mut cols: Vec<usize> = (0..row.len()).filter(|c| !row[*c].is_empty()).collect();
            cols.extend(styled.keys().filter(|(lr, lc)| *lr == r && row.get(*lc).is_none_or(String::is_empty)).map(|(_, c)| *c));
            let height = heights.get(&r).map(|px| format!(" ht=\"{:.2}\" customHeight=\"1\"", excel_height(*px))).unwrap_or_default();
            if cols.is_empty() {
                // A row with nothing in it is written only for a height of its own.
                if !height.is_empty() {
                    xml.push_str(&format!("<row r=\"{}\"{height}/>", r + 1));
                }
                continue;
            }
            cols.sort_unstable();
            xml.push_str(&format!("<row r=\"{}\"{height}>", r + 1));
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
                    } else if let Some(w) = crate::when::read(value) {
                        xml.push_str(&format!("<c r=\"{at}\"><f>{f}</f><v>{}</v></c>", crate::formula::plain(w.at)));
                    } else if value == "TRUE" || value == "FALSE" {
                        xml.push_str(&format!("<c r=\"{at}\" t=\"b\"><f>{f}</f><v>{}</v></c>", u8::from(value == "TRUE")));
                    } else {
                        xml.push_str(&format!("<c r=\"{at}\" t=\"str\"><f>{f}</f><v>{}</v></c>", esc(value)));
                    }
                } else if plain_number(typed) && !code_like(typed) {
                    xml.push_str(&format!("<c r=\"{at}\"><v>{typed}</v></c>"));
                } else if let Some((n, _)) = (!literal).then(|| typed_number(typed)).flatten() {
                    xml.push_str(&format!("<c r=\"{at}\"><v>{n}</v></c>"));
                } else {
                    // The mark that keeps `=` from being a formula here is not needed there.
                    let typed = typed.strip_prefix('\'').filter(|t| !literal && t.starts_with('=')).unwrap_or(typed);
                    let keep = if typed.starts_with(' ') || typed.ends_with(' ') { " xml:space=\"preserve\"" } else { "" };
                    xml.push_str(&format!("<c r=\"{at}\" t=\"inlineStr\"><is><t{keep}>{}</t></is></c>", esc(typed)));
                }
            }
            xml.push_str("</row>");
        }
        xml.push_str("</sheetData>");
        // Protection comes straight after the cells (no password: it guards against slips, not people).
        if sheet.protected {
            xml.push_str("<sheetProtection sheet=\"1\" objects=\"1\" scenarios=\"1\"/>");
        }
        // Merged cells come before conditional formatting, which comes before list validation.
        xml.push_str(&merges_xml(&apart(sheet.merges.iter().copied())));
        let (rules, colors) = rules_xml(&sheet.rules, dxfs.len());
        xml.push_str(&rules);
        dxfs.extend(colors);
        xml.push_str(&validations_xml(&sheet.lists, &mut set_aside));
        // Charts: a drawing part for the sheet, with a chart part for each (numbered through the workbook).
        let mut placed = Vec::new();
        let mut drawing_rels = String::new();
        for chart in &sheet.charts {
            let (Some(at), Some(chart_part)) = (parse_cell(&chart.at), chart_xml(chart, &names[i])) else { continue };
            chart_count += 1;
            placed.push(at);
            drawing_rels.push_str(&format!("<Relationship Id=\"rId{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart\" Target=\"../charts/chart{chart_count}.xml\"/>", placed.len()));
            parts.push((format!("xl/charts/chart{chart_count}.xml"), chart_part));
            more_types.push_str(&format!("<Override PartName=\"/xl/charts/chart{chart_count}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.drawingml.chart+xml\"/>"));
        }
        let n = i + 1;
        let mut sheet_rels = String::new();
        if !placed.is_empty() {
            xml.push_str("<drawing r:id=\"rId1\"/>");
            sheet_rels.push_str(&format!("<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing\" Target=\"../drawings/drawing{n}.xml\"/>"));
            parts.push((format!("xl/drawings/drawing{n}.xml"), drawing_xml(&placed)));
            parts.push((format!("xl/drawings/_rels/drawing{n}.xml.rels"), format!("{RELS_HEAD}{drawing_rels}</Relationships>")));
            more_types.push_str(&format!("<Override PartName=\"/xl/drawings/drawing{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.drawing+xml\"/>"));
        }
        // Notes: a comments part, and the boxes Excel draws them in (after the charts' drawing in the sheet).
        let notes: Vec<Note> = sheet.notes.iter().filter(|n| !n.text.trim().is_empty()).take(MAX_NOTES).cloned().collect();
        if !notes.is_empty() {
            xml.push_str("<legacyDrawing r:id=\"rId2\"/>");
            sheet_rels.push_str(&format!("<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing\" Target=\"../drawings/vmlDrawing{n}.vml\"/><Relationship Id=\"rId3\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments\" Target=\"../comments{n}.xml\"/>"));
            parts.push((format!("xl/comments{n}.xml"), comments_xml(&notes)));
            parts.push((format!("xl/drawings/vmlDrawing{n}.vml"), notes_vml(&notes, n)));
            has_notes = true;
            more_types.push_str(&format!("<Override PartName=\"/xl/comments{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml\"/>"));
        }
        if !sheet_rels.is_empty() {
            parts.push((format!("xl/worksheets/_rels/sheet{n}.xml.rels"), format!("{RELS_HEAD}{sheet_rels}</Relationships>")));
        }
        xml.push_str("</worksheet>");
        parts.push((format!("xl/worksheets/sheet{}.xml", i + 1), xml));
    }
    let mut names = names;
    let shown = names.len();
    if let Some((name, xml)) = set_aside.sheet() {
        names.push(name);
        parts.push((format!("xl/worksheets/sheet{}.xml", names.len()), xml));
    }
    let mut workbook = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets>");
    let mut rels = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">");
    let mut types = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>");
    for (i, name) in names.iter().enumerate() {
        let n = i + 1;
        workbook.push_str(&format!("<sheet name=\"{}\" sheetId=\"{n}\"{} r:id=\"rId{n}\"/>", esc(name), if i < shown { "" } else { " state=\"hidden\"" }));
        rels.push_str(&format!("<Relationship Id=\"rId{n}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{n}.xml\"/>"));
        types.push_str(&format!("<Override PartName=\"/xl/worksheets/sheet{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"));
    }
    // Excel works every formula out again on opening, so a TODAY() or a changed sheet is never stale.
    workbook.push_str("</sheets>");
    // Named cells and ranges, on the sheet's name as it goes to Excel; one whose sheet or cells are gone is left out.
    let named: Vec<String> = defined.iter().filter_map(|d| {
        let i = sheets.iter().position(|s| s.name == d.sheet)?;
        let at = absolute(&d.range)?;
        Some(format!("<definedName name=\"{}\">'{}'!{at}</definedName>", esc(&d.name), esc(&names[i].replace('\'', "''"))))
    }).collect();
    if !named.is_empty() {
        workbook.push_str(&format!("<definedNames>{}</definedNames>", named.concat()));
    }
    workbook.push_str("<calcPr calcId=\"191029\" fullCalcOnLoad=\"1\"/></workbook>");
    rels.push_str(&format!("<Relationship Id=\"rId{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>", names.len() + 1));
    if has_notes {
        // The notes' boxes are a kind of file of their own; kinds by extension come before the named parts.
        types = types.replacen("<Override", "<Default Extension=\"vml\" ContentType=\"application/vnd.openxmlformats-officedocument.vmlDrawing\"/><Override", 1);
    }
    types.push_str(&more_types);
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

/// Charts read from one sheet at most.
const MAX_SHEET_CHARTS: usize = 20;

/// Where a relationship's target is in the package, from the part that names it (`xl/worksheets/sheet1.xml` and
/// `../drawings/drawing1.xml` give `xl/drawings/drawing1.xml`).
fn target_path(from: &str, target: &str) -> String {
    if let Some(abs) = target.strip_prefix('/') {
        return abs.to_owned();
    }
    let mut at: Vec<&str> = from.split('/').collect();
    at.pop();
    for piece in target.split('/') {
        match piece {
            ".." => { at.pop(); }
            "." | "" => {}
            p => at.push(p),
        }
    }
    at.join("/")
}

/// A part's relationships, by id, as paths in the package.
fn part_rels(archive: &mut zip::ZipArchive<Cursor<&[u8]>>, path: &str, budget: &mut u64) -> HashMap<String, String> {
    let (dir, file) = path.rsplit_once('/').unwrap_or(("", path));
    let Some(xml) = part(archive, &format!("{dir}/_rels/{file}.rels"), budget) else { return HashMap::new() };
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) if local(e.name()) == "Relationship" => {
                if let (Some(id), Some(target)) = (attr(&e, "Id"), attr(&e, "Target")) {
                    if attr(&e, "TargetMode").as_deref() != Some("External") {
                        out.insert(id, target_path(path, &target));
                    }
                }
            }
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// The cells a chart formula such as `'Offsite budget'!$A$2:$A$7` names, when they are on `sheet`.
fn chart_cells(formula: &str, sheet: &str) -> Option<((usize, usize), (usize, usize))> {
    let (on, cells) = formula.trim().rsplit_once('!')?;
    let on = on.trim_start_matches('=');
    let named = on.strip_prefix('\'').and_then(|n| n.strip_suffix('\'')).map_or_else(|| on.to_owned(), |n| n.replace("''", "'"));
    if !named.eq_ignore_ascii_case(sheet) {
        return None;
    }
    let cells = cells.replace('$', "");
    let (from, to) = cells.split_once(':').unwrap_or((cells.as_str(), cells.as_str()));
    Some((parse_cell(from)?, parse_cell(to)?))
}

/// One chart part as a Sheets chart, when it is one Sheets draws: columns (or bars), lines or an area, whose series
/// are the columns of one block of this sheet, named along its first row, over the categories down its first column.
fn read_chart(xml: &[u8], sheet: &str) -> Option<Chart> {
    // Columns that lie down (`<c:barDir val="bar"/>`, just after the chart's own start) are bars.
    let lying = |e: &quick_xml::events::BytesStart<'_>, kind: &mut Option<&'static str>| {
        if *kind == Some("column") && e.attributes().flatten().any(|a| a.key.as_ref() == b"val" && a.value.as_ref() == b"bar") {
            *kind = Some("bar");
        }
    };
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut kind: Option<&'static str> = None;
    // Where the reader is: in a series' name, categories or values; in an axis; in the chart's own title.
    let (mut slot, mut in_f, mut in_t, mut axis, mut title_depth) = ("", false, false, 0usize, 0usize);
    let (mut names, mut cats, mut vals): (Vec<String>, Vec<String>, Vec<String>) = (Vec::new(), Vec::new(), Vec::new());
    let mut title = String::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e)) => match local(e.name()).as_str() {
                "barChart" | "bar3DChart" => { kind.get_or_insert("column"); }
                "barDir" => lying(&e, &mut kind),
                "lineChart" | "line3DChart" => { kind.get_or_insert("line"); }
                "areaChart" | "area3DChart" => { kind.get_or_insert("area"); }
                // Kinds Sheets does not draw: the chart is left behind whole.
                "pieChart" | "pie3DChart" | "doughnutChart" | "scatterChart" | "bubbleChart" | "radarChart" | "stockChart" | "surfaceChart" | "ofPieChart" => return None,
                "catAx" | "valAx" | "dateAx" | "serAx" => axis += 1,
                "title" if axis == 0 => title_depth += 1,
                "tx" if title_depth == 0 => slot = "tx",
                "cat" => slot = "cat",
                "val" => slot = "val",
                "f" => {
                    in_f = true;
                    match slot { "tx" => names.push(String::new()), "cat" => cats.push(String::new()), "val" => vals.push(String::new()), _ => {} }
                }
                "t" if title_depth > 0 => in_t = true,
                _ => {}
            },
            Ok(XmlEvent::Empty(e)) if local(e.name()) == "barDir" => lying(&e, &mut kind),
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "catAx" | "valAx" | "dateAx" | "serAx" => axis = axis.saturating_sub(1),
                "title" if axis == 0 => title_depth = title_depth.saturating_sub(1),
                "tx" | "cat" | "val" => slot = "",
                "f" => in_f = false,
                "t" => in_t = false,
                _ => {}
            },
            Ok(ref now @ (XmlEvent::Text(_) | XmlEvent::GeneralRef(_))) if in_f || in_t => {
                // A sheet's name with a `&` in it comes in pieces.
                let text = match now { XmlEvent::Text(t) => t.decode().map(|c| c.into_owned()).unwrap_or_default(), XmlEvent::GeneralRef(r) => entity(r), _ => String::new() };
                let into = match (in_f, slot) { (true, "tx") => names.last_mut(), (true, "cat") => cats.last_mut(), (true, "val") => vals.last_mut(), (true, _) => None, _ => Some(&mut title) };
                if let Some(into) = into {
                    into.push_str(&text);
                }
            }
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    let kind = kind?;
    // Every series over the same categories: one column, the block's first.
    let ((r0, cc), (r1, cc1)) = chart_cells(cats.first()?, sheet)?;
    if cc != cc1 || r1 < r0 || r0 == 0 || cats.iter().any(|c| chart_cells(c, sheet) != Some(((r0, cc), (r1, cc)))) {
        return None;
    }
    // Its values: the columns just after, one each, over the same rows.
    let mut cols = Vec::new();
    for v in &vals {
        let ((a, c), (b, c1)) = chart_cells(v, sheet)?;
        if c != c1 || (a, b) != (r0, r1) {
            return None;
        }
        cols.push(c);
    }
    if cols.is_empty() || cols.iter().enumerate().any(|(i, c)| *c != cc + 1 + i) {
        return None;
    }
    // Its names: the cell above each column of values, where the file names them from cells.
    if names.len() != cols.len() || names.iter().zip(&cols).any(|(n, c)| chart_cells(n, sheet) != Some(((r0 - 1, *c), (r0 - 1, *c)))) {
        return None;
    }
    let title = title.trim().chars().take(200).collect::<String>();
    Some(Chart { kind: kind.to_owned(), range: format!("{}:{}", cell_name(r0 - 1, cc), cell_name(r1, cc + cols.len())), at: String::new(), title: (!title.is_empty()).then_some(title) })
}

/// The charts placed on a sheet: its drawing's anchors, each with the chart part it shows.
fn sheet_charts(archive: &mut zip::ZipArchive<Cursor<&[u8]>>, path: &str, sheet: &str, budget: &mut u64) -> Vec<Chart> {
    let mut out = Vec::new();
    let drawings: Vec<String> = part_rels(archive, path, budget).into_values().filter(|t| t.contains("drawings/") && t.ends_with(".xml")).collect();
    for drawing in drawings {
        let Some(xml) = part(archive, &drawing, budget) else { continue };
        let rels = part_rels(archive, &drawing, budget);
        // Each anchor: where it starts (column, row), and the chart it holds.
        let mut placed: Vec<((usize, usize), String)> = Vec::new();
        let mut reader = Reader::from_reader(xml.as_slice());
        let mut buf = Vec::new();
        let (mut in_from, mut field, mut at) = (false, "", (0usize, 0usize));
        loop {
            match reader.read_event_into(&mut buf) {
                Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                    "from" => { in_from = true; at = (0, 0); }
                    "col" if in_from => field = "col",
                    "row" if in_from => field = "row",
                    "chart" => {
                        if let Some(target) = attr(&e, "r:id").and_then(|id| rels.get(&id).cloned()) {
                            placed.push((at, target));
                        }
                    }
                    _ => {}
                },
                Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                    "from" => in_from = false,
                    "col" | "row" => field = "",
                    _ => {}
                },
                Ok(XmlEvent::Text(t)) if in_from && !field.is_empty() => {
                    let n = t.decode().ok().and_then(|v| v.trim().parse::<usize>().ok()).unwrap_or(0);
                    if field == "col" { at.1 = n } else { at.0 = n }
                }
                Ok(XmlEvent::Eof) | Err(_) => break,
                _ => {}
            }
            buf.clear();
        }
        for ((row, col), target) in placed {
            if out.len() >= MAX_SHEET_CHARTS {
                return out;
            }
            let Some(mut chart) = part(archive, &target, budget).and_then(|x| read_chart(&x, sheet)) else { continue };
            chart.at = cell_name(row, col);
            // Two at one cell would be one chart in Sheets: the first stays.
            if !out.iter().any(|c: &Chart| c.at == chart.at) {
                out.push(chart);
            }
        }
    }
    out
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
    /// Each sheet's charts that Sheets can draw (column, line and area charts over one block of the sheet's cells).
    pub charts: Vec<Vec<Chart>>,
    /// Each sheet's merged blocks.
    pub merges: Vec<Vec<Merge>>,
    /// Each sheet's rows with a height of their own (row from 0, pixels).
    pub heights: Vec<Vec<(usize, u32)>>,
    /// Each sheet's notes on cells (Excel's comments).
    pub notes: Vec<Vec<Note>>,
    /// Whether each sheet is protected (Excel's Protect Sheet).
    pub protected: Vec<bool>,
    /// The workbook's defined names that are one block of one sheet (names for one sheet only, hidden ones and
    /// Excel's own `_xlnm.` names are left out).
    pub names: Vec<DefinedName>,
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

pub(crate) fn entity(r: &quick_xml::events::BytesRef<'_>) -> String {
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

/// Whether a number format shows dates: it has days, months or years in it.
pub(crate) fn is_date_code(code: &str) -> bool {
    // Quoted text and [colours] are not part of the date pattern.
    let bare: String = code.split('"').step_by(2).collect::<String>().split('[').map(|p| p.split_once(']').map_or(p, |(_, rest)| rest)).collect();
    let lower = bare.to_lowercase();
    // [h], [m] and [s] are how long something took, not when it was.
    if ["[h", "[m", "[s"].iter().any(|long| code.to_lowercase().replace("[mag", "").contains(long)) {
        return false;
    }
    lower.contains('y') || lower.contains('d') || (lower.contains('m') && !lower.contains('h') && !lower.contains('s'))
}

/// What a cell style makes of a number: a day (with its time), a time, a time with AM or PM, or a number.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Shows { Number, Day, Time, Clock }

fn shows(code: &str) -> Shows {
    let bare = code.split('"').step_by(2).collect::<String>().to_lowercase();
    if is_date_code(code) {
        Shows::Day
    } else if bare.contains("am/pm") || bare.contains("a/p") {
        Shows::Clock
    } else if bare.contains("h:") || bare.contains("[h") || bare.contains("[m]") || bare.contains("[mm]") || bare.contains("m:s") {
        Shows::Time
    } else {
        Shows::Number
    }
}

/// Which cell styles (by index in cellXfs) show dates and times, from styles.xml: Excel's built-in date formats (14-22, 45-47)
/// and custom formats with days, months or years in them.
fn date_styles(xml: &[u8]) -> Vec<Shows> {
    let mut custom: HashMap<u32, Shows> = HashMap::new();
    let mut out = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut in_cell_xfs = false;
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "numFmt" => {
                    if let (Some(id), Some(code)) = (attr(&e, "numFmtId").and_then(|v| v.parse().ok()), attr(&e, "formatCode")) {
                        custom.insert(id, shows(&code));
                    }
                }
                "cellXfs" => in_cell_xfs = true,
                "xf" if in_cell_xfs => {
                    let id: u32 = attr(&e, "numFmtId").and_then(|v| v.parse().ok()).unwrap_or(0);
                    out.push(match id {
                        14..=17 | 22 => Shows::Day,
                        18 | 19 => Shows::Clock,
                        20 | 21 | 45..=47 => Shows::Time,
                        _ => custom.get(&id).copied().unwrap_or(Shows::Number),
                    });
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
pub(crate) fn serial_text(serial: f64) -> String {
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
    let theme = part(&mut archive, "xl/theme/theme1.xml", &mut budget).unwrap_or_default();
    let palette = Palette::new(&crate::pptx::theme_colours(&theme));
    let xfs = xf_looks(&style_part, &palette);
    let dxfs = dxf_looks(&style_part, &palette);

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
    let mut listed: Vec<(String, String, bool)> = Vec::new();
    let mut names: Vec<DefinedName> = Vec::new();
    let mut naming: Option<(String, String)> = None;
    let mut reader = Reader::from_reader(workbook.as_slice());
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e)) if local(e.name()) == "definedName" => {
                let name = attr(&e, "name").unwrap_or_default();
                let skip = name.starts_with("_xlnm.") || attr(&e, "localSheetId").is_some() || attr(&e, "hidden").is_some_and(|h| h == "1" || h == "true");
                naming = (!skip && !name.is_empty()).then(|| (name, String::new()));
            }
            Ok(XmlEvent::Text(t)) if naming.is_some() => {
                if let Some((_, text)) = naming.as_mut() {
                    text.push_str(&t.decode().unwrap_or_default());
                }
            }
            Ok(XmlEvent::GeneralRef(r)) if naming.is_some() => {
                if let Some((_, text)) = naming.as_mut() {
                    text.push_str(&entity(&r));
                }
            }
            Ok(XmlEvent::End(e)) if local(e.name()) == "definedName" => {
                if let Some((name, text)) = naming.take() {
                    if let Some((sheet, range)) = defined_reference(&text) {
                        names.push(DefinedName { name, sheet, range });
                    }
                }
            }
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) if local(e.name()) == "sheet" => {
                if let (Some(name), Some(id)) = (attr(&e, "name"), attr(&e, "r:id")) {
                    if let Some(path) = targets.get(&id) {
                        listed.push((name, path.clone(), attr(&e, "state").is_some_and(|s| s != "visible")));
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
    let mut rules_for_lists = Vec::new();
    let mut set_aside: Vec<Cells> = Vec::new();
    let mut widths = Vec::new();
    let mut frozen = Vec::new();
    let mut rules = Vec::new();
    let mut charts = Vec::new();
    let mut notes = Vec::new();
    let mut merges = Vec::new();
    let mut heights = Vec::new();
    let mut protected = Vec::new();
    let mut cells_left = MAX_CELLS;
    // Its tables first: a formula on any sheet can name one.
    let mut tables: Vec<Table> = Vec::new();
    for (name, path, _) in listed.iter().take(MAX_SHEETS) {
        for at in part_rels(&mut archive, path, &mut budget).into_values().filter(|t| t.contains("/tables/")) {
            tables.extend(part(&mut archive, &at, &mut budget).and_then(|x| read_table(&x, name)));
        }
    }
    for (name, path, hidden) in listed.into_iter().take(MAX_SHEETS) {
        // A chart sheet or a missing part is not a grid: it is left out.
        let Some(xml) = part(&mut archive, &path, &mut budget) else { continue };
        if !path.contains("worksheets/") {
            continue;
        }
        let (mut rows, short, styled) = read_sheet(&xml, &strings, &dates, &mut cells_left);
        if !tables.is_empty() {
            for (r, row) in rows.iter_mut().enumerate() {
                for (c, cell) in row.iter_mut().enumerate().filter(|(_, cell)| cell.starts_with('=')) {
                    *cell = without_tables(cell, &tables, &name, (r, c));
                }
            }
        }
        cut_short |= short;
        let mut looked: Vec<((usize, usize), Look)> = styled.into_iter().filter_map(|(at, s)| xfs.get(s).cloned().flatten().map(|l| (at, l))).take(MAX_LOOKS).collect();
        for t in tables.iter().filter(|t| t.sheet == name) {
            table_header(t, &palette, &mut looked);
        }
        if name == LISTS_SHEET && hidden {
            set_aside.push((name, rows));
            continue;
        }
        sheets.push((name, rows));
        looks.push(looked);
        rules_for_lists.push(list_rules(&xml));
        let (w, f) = sheet_view(&xml);
        widths.push(w);
        frozen.push(f);
        rules.push(sheet_rules(&xml, &palette, &dxfs));
        merges.push(sheet_merges(&xml));
        heights.push(sheet_heights(&xml));
        protected.push(sheet_protected(&xml));
        charts.push(sheet_charts(&mut archive, &path, &sheets.last().map(|s: &(String, Vec<Vec<String>>)| s.0.clone()).unwrap_or_default(), &mut budget));
        notes.push(sheet_notes(&mut archive, &path, &mut budget));
    }
    if sheets.is_empty() {
        return Err("that Excel file has no sheets with cells".into());
    }
    let count = sheets.len();
    sheets.append(&mut set_aside);
    let lists = rules_for_lists.iter().zip(&sheets).map(|(rules, (name, _))| list_choices(rules, name, &sheets, &names)).collect();
    sheets.truncate(count);
    Ok(Opened { sheets, looks, lists, widths, frozen, rules, charts, notes, merges, heights, protected, names, cut_short })
}

/// The header row of a table as its style shows it: Excel keeps that with the table, not with the cells. A cell keeps
/// what it says itself.
fn table_header(table: &Table, palette: &Palette, looks: &mut Vec<((usize, usize), Look)>) {
    if table.header == 0 || table.style.is_empty() {
        return;
    }
    let fill = palette.table_header(&table.style).and_then(|c| nearest_tone(&c, true));
    for c in table.from.1..=table.to.1 {
        let at = (table.from.0, c);
        match looks.iter_mut().find(|(have, _)| *have == at) {
            Some((_, look)) => {
                look.b = true;
                look.fill = look.fill.take().or_else(|| fill.clone());
            }
            None => looks.push((at, Look { b: true, fill: fill.clone(), ..Look::default() })),
        }
    }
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
fn read_sheet(xml: &[u8], strings: &[String], dates: &[Shows], cells_left: &mut usize) -> (Vec<Vec<String>>, bool, Vec<((usize, usize), usize)>) {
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
                                Ok(n) => match dates.get(c.style).copied().unwrap_or(Shows::Number) {
                                    Shows::Day if n >= 1.0 => serial_text(n),
                                    Shows::Time | Shows::Clock if n >= 0.0 => crate::when::typed_time(n, dates[c.style] == Shows::Clock),
                                    // Floating-point noise from Excel (0.1+0.2 kept as 0.30000000000000004) reads cleanly.
                                    _ => crate::formula::show_number(n),
                                },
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
    fn sheet_protection_is_written_and_read() {
        let cells = vec![vec!["Month".to_owned(), "Spend".to_owned()]];
        let sheet = Sheet { name: "Locked".into(), cells: cells.clone(), values: cells, protected: true, ..Sheet::default() };
        let xlsx = sheets_to_xlsx(&[sheet], "Locked").unwrap();
        assert_eq!(xlsx_to_sheets(&xlsx).unwrap().protected, vec![true]);
        assert!(sheet_protected(b"<worksheet><sheetData/><sheetProtection sheet=\"true\"/></worksheet>"));
        assert!(!sheet_protected(b"<worksheet><sheetData/><sheetProtection sheet=\"0\" objects=\"1\"/></worksheet>"));
        assert!(!sheet_protected(b"<worksheet><sheetData/></worksheet>"));
    }

    #[test]
    fn dates_money_and_codes_go_to_excel_as_what_they_are() {
        for (typed, want) in [
            ("2026-12-06", Some(("46362", "day"))),
            ("2026-12-06 09:30", Some(("46362.395833333336", "moment"))),
            ("12/6/2026", Some(("46362", "month first"))),
            ("31/12/2026", Some(("46387", "day first"))),
            ("2026-02-31", None),
            ("2026-12", None),
            ("$1,200.50", Some(("1200.5", "currency"))),
            ("-€40", Some(("-40", "euro"))),
            ("12%", Some(("0.12", "percent"))),
            ("1,200", Some(("1200", "number"))),
            ("1,2", None),
            ("$", None),
            ("call 555, ask", None),
        ] {
            assert_eq!(typed_number(typed), want.map(|(n, f)| (n.to_owned(), f)), "{typed}");
        }
        let cells = rows(&[&["When", "Cost", "Code", "Note"], &["2026-12-06", "€40", "01234", "'=not a sum"], &["2026-12-07 09:30", "$5", "4111111111111111", "5"]]);
        let sheet = Sheet { name: "Trip".into(), cells: cells.clone(), values: cells, looks: vec![((1, 0), Look { b: true, ..Look::default() })], ..Sheet::default() };
        let back = xlsx_to_sheets(&sheets_to_xlsx(&[sheet], "Trip").unwrap()).unwrap();
        assert_eq!(back.sheets[0].1, rows(&[&["When", "Cost", "Code", "Note"], &["2026-12-06", "40", "01234", "'=not a sum"], &["2026-12-07 09:30", "5", "4111111111111111", "5"]]));
        let num = |at: (usize, usize)| back.looks[0].iter().find(|(a, _)| *a == at).and_then(|(_, l)| l.num.clone());
        assert_eq!((num((1, 1)).as_deref(), num((2, 1)).as_deref()), (Some("euro"), Some("currency")));
        assert_eq!((typed_as("-1234567.5", "euro").as_deref(), typed_as("0.125", "percent").as_deref(), typed_as("40", "currency").as_deref(), typed_as("40", "number")), (Some("-€1,234,567.50"), Some("12.5%"), Some("$40"), None));
        assert!(back.looks[0].iter().any(|(at, l)| *at == (1, 0) && l.b));
    }

    #[test]
    fn times_go_to_excel_as_times_and_come_back() {
        let cells = rows(&[&["From", "To", "Worked"], &["9:30", "5:15 PM", "=B2-A2"], &["08:00:30", "42:30", "=A2+30"], &["2026-12-06", "", "=A4+30"]]);
        let values = rows(&[&["From", "To", "Worked"], &["9:30", "5:15 PM", "7:45"], &["08:00:30", "42:30", "720:00"], &["2026-12-06", "", "2027-01-05"]]);
        let file = sheets_to_xlsx(&[Sheet { name: "Week".into(), cells, values, ..Sheet::default() }], "Week").unwrap();
        let mut xml = String::new();
        std::io::Read::read_to_string(&mut zip::ZipArchive::new(Cursor::new(file.as_slice())).unwrap().by_name("xl/worksheets/sheet1.xml").unwrap(), &mut xml).unwrap();
        assert!(xml.contains("<v>0.3958333333333333</v>") && xml.contains("<f>A4+30</f><v>46392</v>"), "{xml}");
        let back = xlsx_to_sheets(&file).unwrap();
        assert_eq!(back.sheets[0].1, rows(&[&["From", "To", "Worked"], &["9:30", "5:15 PM", "=B2-A2"], &["8:00:30", "42:30", "=A2+30"], &["2026-12-06", "", "=A4+30"]]));
        assert_eq!([shows("h:mm;@"), shows("[$-409]h:mm\\ AM/PM;@"), shows("m/d/yy h:mm"), shows("mm:ss"), shows("[Magenta]d/m/yy"), shows("0.00"), shows("#,##0 \"hours\"")], [Shows::Time, Shows::Clock, Shows::Day, Shows::Time, Shows::Day, Shows::Number, Shows::Number]);
    }

    /// A workbook as Excel keeps one, with a table, theme colors, a dropdown and a rule on two blocks (made by
    /// openpyxl: `trip-table.xlsx` among the desktop app's test files).
    #[test]
    fn a_workbook_with_a_table_opens_with_its_sums_colors_and_dropdowns() {
        let book = xlsx_to_sheets(include_bytes!("../../../apps/desktop/e2e/fixtures/trip-table.xlsx")).unwrap();
        let (trip, people) = (&book.sheets[0].1, &book.sheets[1].1);
        assert_eq!((trip[1][3].as_str(), trip[0][7].as_str(), people[0][2].as_str()), ("=B2*C2", "=SUM(D2:D4)", "=SUM('R&D trip'!C2:C4)"));
        let look = |at: (usize, usize)| book.looks[0].iter().find(|(a, _)| *a == at).map(|(_, l)| (l.b, l.fill.as_deref(), l.ink.as_deref()));
        // The table's header row, a light orange, white on blue, and dark red words.
        assert_eq!(look((0, 1)), Some((true, Some("blue"), None)));
        assert_eq!((look((0, 6)), look((0, 7)), look((1, 6))), (Some((false, Some("amber"), None)), Some((true, Some("blue"), None)), Some((false, None, Some("red")))));
        assert_eq!(look((2, 1)), None);
        assert_eq!(book.lists[0].iter().map(|(at, _)| *at).collect::<Vec<_>>(), vec![(1, 4), (2, 4), (3, 4)]);
        assert_eq!(book.lists[0][0].1, vec!["Ada", "Ben", "Cy, the third"]);
        assert_eq!(book.rules[0].iter().map(|r| (r.range.as_str(), r.fill.as_deref())).collect::<Vec<_>>(), vec![("B2:B4", Some("red")), ("D2:D4", Some("red"))]);
        assert_eq!(book.charts[0].iter().map(|c| (c.range.as_str(), c.title.as_deref())).collect::<Vec<_>>(), vec![("A1:B4", Some("Costs & more"))]);
    }

    #[test]
    fn dropdowns_go_to_excel_as_list_validation_and_back() {
        let cells = vec![vec!["Status".to_owned()], vec!["Booked".to_owned()], vec![String::new()]];
        let yes = vec!["Booked".to_owned(), "Waiting".to_owned()];
        let odd = vec!["A, B".to_owned()];
        let sheet = Sheet { name: "Plan".into(), cells: cells.clone(), values: cells, looks: Vec::new(), lists: vec![((1, 0), yes.clone()), ((2, 0), yes.clone()), ((1, 1), odd.clone())], ..Sheet::default() };
        let bytes = sheets_to_xlsx(&[sheet], "Plan").unwrap();
        let back = xlsx_to_sheets(&bytes).unwrap();
        // One rule for the two cells with the same choices; the choice with a comma cannot go inline, so it goes on a
        // hidden sheet, which is not one of the workbook's when it comes back.
        assert_eq!(back.lists[0], vec![((1, 0), yes.clone()), ((2, 0), yes), ((1, 1), odd)]);
        assert_eq!(back.sheets.len(), 1);
        let xml = br#"<worksheet><sheetData/><dataValidations count="2"><dataValidation type="list" sqref="B2:B3 D1"><formula1>"Low,High, Low"</formula1></dataValidation><dataValidation type="list" sqref="C1"><formula1>$F$1:$F$4</formula1></dataValidation></dataValidations></worksheet>"#;
        let low = vec!["Low".to_owned(), "High".to_owned()];
        assert_eq!(list_choices(&list_rules(xml), "S", &[], &[]), vec![((1, 1), low.clone()), ((2, 1), low.clone()), ((0, 3), low)]);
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
        assert_eq!(num_kind(165, Some("[$€-407]#,##0.00")).as_deref(), Some("euro"));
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
        assert_eq!(sheet_rules(theirs, &Palette::new(&HashMap::new()), &[(Some("red".into()), None)]), vec![rule("A1:A9", "lt", Some("5"), None, "red", None), rule("C1:C9", "lt", Some("5"), None, "red", None)]);
    }

    #[test]
    fn charts_go_to_excel_and_back() {
        let cells = rows(&[&["Month", "Rent", "Food"], &["Jan", "1650", "520"], &["Feb", "1650", "498"], &["Mar", "1700", "530"]]);
        let chart = |kind: &str, range: &str, at: &str, title: Option<&str>| Chart { kind: kind.into(), range: range.into(), at: at.into(), title: title.map(str::to_owned) };
        let charts = vec![chart("column", "A1:C4", "E2", Some("Rent & food")), chart("line", "A1:B4", "E20", None), chart("bar", "A1:B4", "E38", None)];
        let first = Sheet { name: "Ana's budget".into(), cells: cells.clone(), values: cells.clone(), charts: charts.clone(), ..Sheet::default() };
        let second = Sheet { name: "Plain".into(), cells: cells.clone(), values: cells.clone(), ..Sheet::default() };
        let third = Sheet { name: "Area".into(), cells: cells.clone(), values: cells, charts: vec![chart("area", "A1:C4", "A6", Some("Area"))], ..Sheet::default() };
        let xlsx = sheets_to_xlsx(&[first, second, third], "Budget").unwrap();
        let part = |name: &str| { let mut a = zip::ZipArchive::new(Cursor::new(xlsx.as_slice())).unwrap(); let mut out = String::new(); std::io::Read::read_to_string(&mut a.by_name(name).unwrap(), &mut out).unwrap(); out };
        // The sheet names its drawing last; the drawing places each chart at its cell; each chart reads the sheet's cells.
        assert!(part("xl/worksheets/sheet1.xml").ends_with("<drawing r:id=\"rId1\"/></worksheet>"));
        assert!(!part("xl/worksheets/sheet2.xml").contains("<drawing"));
        assert!(part("xl/worksheets/_rels/sheet1.xml.rels").contains("Target=\"../drawings/drawing1.xml\""));
        let drawing = part("xl/drawings/drawing1.xml");
        assert!(drawing.contains("<xdr:from><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row>") && drawing.contains("<xdr:row>19</xdr:row>") && drawing.contains("r:id=\"rId2\""), "{drawing}");
        assert!(part("xl/drawings/_rels/drawing1.xml.rels").contains("Target=\"../charts/chart2.xml\"") && part("xl/drawings/_rels/drawing3.xml.rels").contains("Target=\"../charts/chart4.xml\""));
        let one = part("xl/charts/chart1.xml");
        assert!(one.contains("<a:t>Rent &amp; food</a:t>") && one.contains("<c:barChart><c:barDir val=\"col\"/>"), "{one}");
        assert!(one.contains("<c:ser><c:idx val=\"1\"/><c:order val=\"1\"/><c:tx><c:strRef><c:f>'Ana''s budget'!$C$1</c:f></c:strRef></c:tx><c:cat><c:strRef><c:f>'Ana''s budget'!$A$2:$A$4</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>'Ana''s budget'!$C$2:$C$4</c:f></c:numRef></c:val></c:ser>"), "{one}");
        assert!(one.contains("<c:legend>") && !part("xl/charts/chart2.xml").contains("<c:legend>") && part("xl/charts/chart2.xml").contains("<c:lineChart>") && part("xl/charts/chart4.xml").contains("<c:areaChart>"));
        let bars = part("xl/charts/chart3.xml");
        assert!(bars.contains("<c:barDir val=\"bar\"/>") && bars.contains("<c:orientation val=\"maxMin\"/>"), "{bars}");
        let types = part("[Content_Types].xml");
        assert!(types.contains("/xl/charts/chart3.xml") && types.contains("/xl/drawings/drawing3.xml") && !types.contains("drawing2.xml"), "{types}");
        let back = xlsx_to_sheets(&xlsx).unwrap();
        assert_eq!(back.charts, vec![charts, vec![], vec![chart("area", "A1:C4", "A6", Some("Area"))]]);
        // Excel's own: a pie, a chart of another sheet's cells, and series that skip a column are left behind; an axis
        // title is not the chart's.
        let ser = |name: &str, cat: &str, val: &str| format!("<c:ser><c:tx><c:strRef><c:f>{name}</c:f></c:strRef></c:tx><c:cat><c:numRef><c:f>{cat}</c:f></c:numRef></c:cat><c:val><c:numRef><c:f>{val}</c:f></c:numRef></c:val></c:ser>");
        let theirs = |plot: &str, sers: &str| format!("<c:chartSpace><c:chart><c:plotArea><c:{plot}>{sers}</c:{plot}><c:valAx><c:title><c:tx><c:rich><a:p><a:r><a:t>Euros</a:t></a:r></a:p></c:rich></c:tx></c:title></c:valAx></c:plotArea></c:chart></c:chartSpace>");
        let good = ser("Costs!$B$1", "Costs!$A$2:$A$9", "Costs!$B$2:$B$9");
        assert_eq!(read_chart(theirs("bar3DChart", &good).as_bytes(), "Costs"), Some(chart("column", "A1:B9", "", None)));
        assert_eq!(read_chart(theirs("pieChart", &good).as_bytes(), "Costs"), None);
        assert_eq!(read_chart(theirs("lineChart", &good).as_bytes(), "Other"), None);
        assert_eq!(read_chart(theirs("lineChart", &ser("Costs!$C$1", "Costs!$A$2:$A$9", "Costs!$C$2:$C$9")).as_bytes(), "Costs"), None);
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
        assert_eq!(xf_looks(styles_xml(&[], &[]).as_bytes(), &Palette::new(&HashMap::new())), vec![None]);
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
        // Money typed as `$40` is a number there, shown as money.
        let mut kept = budget.clone();
        kept[2][1] = "40".into();
        assert_eq!(trimmed(&back.sheets[0].1), trimmed(&kept));
        assert!(back.looks[0].iter().any(|(at, l)| *at == (2, 1) && l.num.as_deref() == Some("currency")));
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
        assert_eq!(formula_out("=T.TEST(A1:A3,B1:B3,2,3)+T.DIST.2T(1,2)"), "_xlfn.T.TEST(A1:A3,B1:B3,2,3)+_xlfn.T.DIST.2T(1,2)");
        assert_eq!(formula_in("_xlfn.STDEV.S(A1:A3)"), "=STDEV.S(A1:A3)");
        let mut taken = vec![];
        assert_eq!(excel_name("a/b", &mut taken), "a b");
        assert_eq!(excel_name("A B", &mut taken), "A B 2");
        assert_eq!(excel_name(&"x".repeat(40), &mut taken).len(), 31);
    }
    #[test]
    fn notes_from_excel_lose_the_writers_name_said_twice_and_a_threads_warning() {
        assert_eq!(note_text("Plain note\r\nsecond line "), "Plain note\nsecond line");
        assert_eq!(note_text("[Threaded comment]\n\nYour version of Excel allows you to read this threaded comment; however, any edits to it will get removed if the file is opened in a newer version of Excel. Learn more: https://go.microsoft.com/fwlink/?linkid=870924\n\nComment:\n    Is this right?\nReply:\n    Yes."), "Is this right?\nReply:\nYes.");
        // A file as Excel writes it: the writer's name in bold opens the note, and a thread's writer is an id.
        let sheet = "<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData><row r=\"1\"><c r=\"A1\"><v>1</v></c></row></sheetData></worksheet>";
        let comments = "<comments xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><authors><author>Ana Souza</author><author>tc={1B2C}</author></authors><commentList><comment ref=\"B2\" authorId=\"0\"><text><r><rPr><b/></rPr><t>Ana Souza:</t></r><r><t xml:space=\"preserve\">\nCheck &amp; sign</t></r></text></comment><comment ref=\"C3\" authorId=\"1\"><text><t>[Threaded comment]\n\nComment:\n    Late?</t></text></comment></commentList></comments>";
        let rels = format!("{RELS_HEAD}<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments\" Target=\"../comments1.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.microsoft.com/office/2017/10/relationships/threadedComment\" Target=\"../threadedComments/threadedComment1.xml\"/></Relationships>");
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, text) in [("xl/worksheets/sheet1.xml", sheet), ("xl/worksheets/_rels/sheet1.xml.rels", rels.as_str()), ("xl/comments1.xml", comments)] {
            zip.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        let bytes = zip.finish().unwrap().into_inner();
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_slice())).unwrap();
        let mut budget = MAX_UNPACKED;
        let notes = sheet_notes(&mut archive, "xl/worksheets/sheet1.xml", &mut budget);
        assert_eq!(notes, vec![Note { at: (1, 1), by: "Ana Souza".into(), text: "Check & sign".into() }, Note { at: (2, 2), by: String::new(), text: "Late?".into() }]);
    }


    #[test]
    fn merged_cells_go_to_excel_and_back() {
        let cells = rows(&[&["Trip costs", "", ""], &["Item", "Cost", "Who"], &["Hotel", "320", "Ana"], &["", "", ""]]);
        let merges = vec![((0, 0), (0, 2)), ((2, 2), (3, 2)), ((0, 1), (1, 1))];
        let sheet = Sheet { name: "Costs".into(), cells: cells.clone(), values: cells, merges, ..Sheet::default() };
        let xlsx = sheets_to_xlsx(&[sheet], "Costs").unwrap();
        let mut a = zip::ZipArchive::new(Cursor::new(xlsx.as_slice())).unwrap();
        let mut xml = String::new();
        std::io::Read::read_to_string(&mut a.by_name("xl/worksheets/sheet1.xml").unwrap(), &mut xml).unwrap();
        assert!(xml.contains("</sheetData><mergeCells count=\"2\"><mergeCell ref=\"A1:C1\"/><mergeCell ref=\"C3:C4\"/></mergeCells>"), "the block that overlaps one before it is left out: {xml}");
        assert_eq!(xlsx_to_sheets(&xlsx).unwrap().merges[0], vec![((0, 0), (0, 2)), ((2, 2), (3, 2))]);
        assert_eq!(parse_merge("$c$4:a1"), Some(((0, 0), (3, 2))), "either way round, with or without $");
        assert_eq!(parse_merge("B2:B2"), None, "one cell is not a block");
        assert_eq!(sheet_merges(b"<worksheet><mergeCells><mergeCell ref=\"A1:B1\"/><mergeCell ref=\"nope\"/></mergeCells></worksheet>"), vec![((0, 0), (0, 1))]);
    }

    #[test]
    fn row_heights_go_to_excel_and_back() {
        let cells = rows(&[&["Title"], &["a"]]);
        let sheet = Sheet { name: "Tall".into(), cells: cells.clone(), values: cells, heights: vec![(0, 40), (4, 28)], ..Sheet::default() };
        let xlsx = sheets_to_xlsx(&[sheet], "Tall").unwrap();
        let mut a = zip::ZipArchive::new(Cursor::new(xlsx.as_slice())).unwrap();
        let mut xml = String::new();
        std::io::Read::read_to_string(&mut a.by_name("xl/worksheets/sheet1.xml").unwrap(), &mut xml).unwrap();
        assert!(xml.contains("<row r=\"1\" ht=\"30.00\" customHeight=\"1\">") && xml.contains("<row r=\"2\">"), "{xml}");
        assert!(xml.contains("<row r=\"5\" ht=\"21.00\" customHeight=\"1\"/>"), "an empty row is written for its height: {xml}");
        assert_eq!(xlsx_to_sheets(&xlsx).unwrap().heights[0], vec![(0, 40), (4, 28)]);
        // Excel's own rows: only a height of the row's own is kept, not one Excel worked out from the font.
        assert_eq!(sheet_heights(b"<worksheet><sheetData><row r=\"1\" ht=\"15\"/><row r=\"3\" ht=\"45\" customHeight=\"1\"><c r=\"A3\"/></row></sheetData></worksheet>"), vec![(2, 60)]);
    }
}
