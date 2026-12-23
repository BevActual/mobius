//! What an Excel file says in a roundabout way, worked out on the way in: colors named by the workbook's theme, tables
//! (whose columns formulas name instead of cells), and dropdowns whose choices are in cells.
use std::collections::HashMap;

use quick_xml::events::{BytesStart, Event as XmlEvent};
use quick_xml::reader::Reader;

use crate::docx::{attr, local};
use crate::formula::{cell_name, parse_cell};
use crate::xlsx::{entity, sheet_ref};

type Cell = (usize, usize);

/// Excel's 56 fixed colors, which older files name by number (from 8; 0 to 7 are the first eight again).
const INDEXED: [u32; 56] = [
    0x00_0000, 0xFF_FFFF, 0xFF_0000, 0x00_FF00, 0x00_00FF, 0xFF_FF00, 0xFF_00FF, 0x00_FFFF, 0x80_0000, 0x00_8000, 0x00_0080, 0x80_8000, 0x80_0080, 0x00_8080, 0xC0_C0C0, 0x80_8080, 0x99_99FF, 0x99_3366, 0xFF_FFCC,
    0xCC_FFFF, 0x66_0066, 0xFF_8080, 0x00_66CC, 0xCC_CCFF, 0x00_0080, 0xFF_00FF, 0xFF_FF00, 0x00_FFFF, 0x80_0080, 0x80_0000, 0x00_8080, 0x00_00FF, 0x00_CCFF, 0xCC_FFFF, 0xCC_FFCC, 0xFF_FF99, 0x99_CCFF, 0xFF_99CC,
    0xCC_99FF, 0xFF_CC99, 0x33_66FF, 0x33_CCCC, 0x99_CC00, 0xFF_CC00, 0xFF_9900, 0xFF_6600, 0x66_6699, 0x96_9696, 0x00_3366, 0x33_9966, 0x00_3300, 0x33_3300, 0x99_3300, 0x99_3366, 0x33_3399, 0x33_3333,
];

/// The workbook's theme colors, in the order cells number them: light, dark, light 2, dark 2, six accents, two links.
pub(crate) struct Palette([u32; 12]);

impl Palette {
    /// From the theme part's colors by name; what a file leaves out is as in Office's own theme.
    pub(crate) fn new(theme: &HashMap<String, String>) -> Palette {
        const OFFICE: [(&str, u32); 12] = [
            ("lt1", 0xFF_FFFF), ("dk1", 0x00_0000), ("lt2", 0xE7_E6E6), ("dk2", 0x44_546A), ("accent1", 0x44_72C4), ("accent2", 0xED_7D31),
            ("accent3", 0xA5_A5A5), ("accent4", 0xFF_C000), ("accent5", 0x5B_9BD5), ("accent6", 0x70_AD47), ("hlink", 0x05_63C1), ("folHlink", 0x95_4F72),
        ];
        Palette(OFFICE.map(|(name, usual)| theme.get(name).and_then(|c| u32::from_str_radix(c, 16).ok()).unwrap_or(usual)))
    }

    /// The color a `<color>`, `<fgColor>` or `<bgColor>` names, as `RRGGBB`: written out, by the theme (lighter or
    /// darker by its tint), or by number. None for the one Excel picks by itself.
    pub(crate) fn of(&self, e: &BytesStart<'_>) -> Option<String> {
        let rgb = if let Some(rgb) = attr(e, "rgb") {
            let hex = if rgb.len() == 8 { rgb.get(2..)? } else { rgb.as_str() };
            u32::from_str_radix(hex, 16).ok()?
        } else if let Some(n) = attr(e, "theme") {
            *self.0.get(n.parse::<usize>().ok()?)?
        } else {
            let n = attr(e, "indexed")?.parse::<usize>().ok()?;
            *INDEXED.get(if n < 8 { n } else { n - 8 })?
        };
        let tint = attr(e, "tint").and_then(|t| t.parse::<f64>().ok()).filter(|t| t.is_finite()).unwrap_or(0.0);
        Some(format!("{:06X}", tinted(rgb, tint.clamp(-1.0, 1.0))))
    }

    /// The color a table's named style paints its header row in; None when that style leaves the row plain.
    pub(crate) fn table_header(&self, style: &str) -> Option<String> {
        let n: usize = style.strip_prefix("TableStyleMedium").or_else(|| style.strip_prefix("TableStyleDark"))?.parse().ok()?;
        // Seven to a row in Excel's list: the first in the text's color, then one for each accent.
        let rgb = match n.checked_sub(1)? % 7 { 0 => 0x8E_8E8E, accent => self.0[3 + accent] };
        Some(format!("{rgb:06X}"))
    }
}

/// A color lighter (`tint` over 0) or darker (under 0) as Excel does it: by its lightness, keeping its hue.
fn tinted(rgb: u32, tint: f64) -> u32 {
    if tint == 0.0 {
        return rgb;
    }
    let part = |shift: u32| f64::from((rgb >> shift) & 0xFF) / 255.0;
    let (r, g, b) = (part(16), part(8), part(0));
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let light = (max + min) / 2.0;
    let spread = 1.0 - (2.0 * light - 1.0).abs();
    let strength = if spread <= f64::EPSILON { 0.0 } else { (max - min) / spread };
    let now = if tint < 0.0 { light * (1.0 + tint) } else { light * (1.0 - tint) + tint };
    let reach = (1.0 - (2.0 * now - 1.0).abs()) * strength;
    let channel = |v: f64| {
        let along = if max - min <= f64::EPSILON { 0.0 } else { (v - min) / (max - min) };
        ((now - reach / 2.0 + along * reach) * 255.0).round().clamp(0.0, 255.0) as u32
    };
    (channel(r) << 16) | (channel(g) << 8) | channel(b)
}

/// A table on a sheet: its block, how many of its rows are its header and its totals, and its columns' names.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Table {
    pub name: String,
    pub sheet: String,
    pub from: Cell,
    pub to: Cell,
    pub header: usize,
    pub totals: usize,
    pub columns: Vec<String>,
    pub style: String,
}

/// A table's part (`xl/tables/table1.xml`).
pub(crate) fn read_table(xml: &[u8], sheet: &str) -> Option<Table> {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut table: Option<Table> = None;
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) => match local(e.name()).as_str() {
                "table" => {
                    let block = attr(&e, "ref")?;
                    let (from, to) = block.split_once(':').unwrap_or((&block, &block));
                    let count = |k: &str, usual: usize| attr(&e, k).and_then(|v| v.parse().ok()).unwrap_or(usual);
                    table = Some(Table {
                        name: attr(&e, "displayName").or_else(|| attr(&e, "name"))?,
                        sheet: sheet.to_owned(),
                        from: parse_cell(from)?,
                        to: parse_cell(to)?,
                        header: count("headerRowCount", 1),
                        totals: count("totalsRowCount", 0),
                        columns: Vec::new(),
                        style: String::new(),
                    });
                }
                "tableColumn" => {
                    if let Some(t) = table.as_mut() {
                        // A line break in a column's name is written this way.
                        t.columns.push(attr(&e, "name").unwrap_or_default().replace("_x000a_", "\n"));
                    }
                }
                "tableStyleInfo" => {
                    if let Some(t) = table.as_mut() {
                        t.style = attr(&e, "name").unwrap_or_default();
                    }
                }
                _ => {}
            },
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    table.filter(|t| t.from.0 <= t.to.0 && t.from.1 <= t.to.1)
}

/// The cells a table's brackets name (`Amount`, `[#Headers],[Amount]`, `[First]:[Last]`, or nothing for all of its
/// rows), for a formula on row `row`. None when they name nothing the table has.
fn table_cells(table: &Table, inside: &str, row: usize) -> Option<(Cell, Cell)> {
    let mut rows: Option<(usize, usize)> = None;
    let mut columns: Vec<usize> = Vec::new();
    let body = (table.from.0 + table.header, table.to.0.checked_sub(table.totals)?);
    let mut take = |said: &str| -> Option<()> {
        let said = said.trim();
        let part = match said.to_ascii_lowercase().as_str() {
            "#all" => Some((table.from.0, table.to.0)),
            "#data" => Some(body),
            "#headers" if table.header > 0 => Some((table.from.0, table.from.0 + table.header - 1)),
            "#totals" if table.totals > 0 => Some((table.to.0 + 1 - table.totals, table.to.0)),
            "#this row" => Some((row, row)),
            s if s.starts_with('#') => return None,
            _ => None,
        };
        match part {
            // Two together (`[#Headers],[#Data]`) are the rows of both.
            Some((a, b)) => rows = Some(rows.map_or((a, b), |(c, d)| (a.min(c), b.max(d)))),
            None => columns.push(table.columns.iter().position(|c| c.eq_ignore_ascii_case(said))?),
        }
        Some(())
    };
    let trimmed = inside.trim();
    if trimmed.starts_with('[') || trimmed.starts_with('@') {
        // `@` is this row, as people type it.
        let mut rest = trimmed;
        if let Some(after) = rest.strip_prefix('@') {
            take("#This Row")?;
            rest = after;
        }
        if !rest.is_empty() && !rest.starts_with('[') {
            take(&unquoted(rest))?;
        } else {
            for piece in pieces(rest) {
                take(&piece)?;
            }
        }
    } else if !trimmed.is_empty() {
        take(&unquoted(inside))?;
    }
    let (top, bottom) = rows.unwrap_or(body);
    let first = columns.iter().min().copied().unwrap_or(0);
    let last = columns.iter().max().copied().unwrap_or(table.to.1 - table.from.1);
    (top <= bottom).then_some(((top, table.from.1 + first), (bottom, table.from.1 + last)))
}

/// Each bracketed name in `[#This Row],[Amount]`.
fn pieces(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut now: Option<String> = None;
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        match (c, now.as_mut()) {
            ('[', None) => now = Some(String::new()),
            (']', Some(_)) => out.extend(now.take()),
            // A quote mark before a bracket, a `#` or another quote mark makes it part of the name.
            ('\'', Some(name)) => name.extend(chars.next()),
            (c, Some(name)) => name.push(c),
            _ => {}
        }
    }
    out
}

fn unquoted(text: &str) -> String {
    let mut chars = text.chars();
    let mut out = String::new();
    while let Some(c) = chars.next() {
        if c == '\'' { out.extend(chars.next()) } else { out.push(c) }
    }
    out
}

/// A formula with the tables it names written as the cells they are (`Costs[Amount]` is `C2:C9`), for the cell at
/// `at` of `sheet`: Sheets has cells and names, not tables. What cannot be worked out stays as it was.
pub(crate) fn without_tables(formula: &str, tables: &[Table], sheet: &str, at: Cell) -> String {
    if tables.is_empty() {
        return formula.to_owned();
    }
    let chars: Vec<char> = formula.chars().collect();
    let mut out = String::with_capacity(formula.len());
    let mut i = 0;
    let word = |c: char| c.is_alphanumeric() || matches!(c, '_' | '.' | '\\');
    while i < chars.len() {
        let c = chars[i];
        if c == '"' || c == '\'' {
            // Words in quotes, and sheet names, are passed over whole.
            let end = chars[i + 1..].iter().position(|x| *x == c).map_or(chars.len(), |n| i + 2 + n);
            out.extend(&chars[i..end]);
            i = end;
            continue;
        }
        if !(word(c) || c == '[') {
            out.push(c);
            i += 1;
            continue;
        }
        let start = i;
        while i < chars.len() && word(chars[i]) {
            i += 1;
        }
        let name: String = chars[start..i].iter().collect();
        let after = chars.get(i).copied();
        let bracket = after == Some('[');
        let mut end = i;
        if bracket {
            let mut depth = 0;
            while end < chars.len() {
                match chars[end] {
                    '\'' => end += 1,
                    '[' => depth += 1,
                    ']' => depth -= 1,
                    _ => {}
                }
                end += 1;
                if depth == 0 {
                    break;
                }
            }
            end = end.min(chars.len());
        }
        // Brackets alone (`[@Amount]`) are the table the formula is in.
        let table = if name.is_empty() {
            tables.iter().find(|t| t.sheet == sheet && (t.from.0..=t.to.0).contains(&at.0) && (t.from.1..=t.to.1).contains(&at.1))
        } else if matches!(after, Some('(' | '!')) || (start > 0 && matches!(chars[start - 1], '!' | '$')) {
            None
        } else {
            tables.iter().find(|t| t.name.eq_ignore_ascii_case(&name))
        };
        let inside: String = if bracket && end >= i + 2 { chars[i + 1..end - 1].iter().collect() } else { String::new() };
        match table.and_then(|t| table_cells(t, &inside, at.0).map(|cells| (t, cells))) {
            Some((t, (from, to))) => {
                if t.sheet != sheet {
                    out.push_str(&sheet_ref(&t.sheet));
                    out.push('!');
                }
                out.push_str(&cell_name(from.0, from.1));
                if from != to {
                    out.push(':');
                    out.push_str(&cell_name(to.0, to.1));
                }
            }
            None => out.extend(&chars[start..end]),
        }
        i = end;
    }
    out
}

/// A dropdown rule: the cells it is on (`A2:A9 C2`), and what its list is (`"a,b"`, `$D$1:$D$5`, or a name).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ListRule {
    pub cells: String,
    pub list: String,
}

/// A sheet's dropdown rules, also those newer Excel keeps apart since their list is on another sheet.
pub(crate) fn list_rules(xml: &[u8]) -> Vec<ListRule> {
    let mut out = Vec::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut rule: Option<ListRule> = None;
    let (mut in_formula, mut in_cells) = (false, false);
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(XmlEvent::Start(e)) => match local(e.name()).as_str() {
                "dataValidation" => rule = (attr(&e, "type").as_deref() == Some("list")).then(|| ListRule { cells: attr(&e, "sqref").unwrap_or_default(), list: String::new() }),
                "formula1" => in_formula = true,
                "sqref" => in_cells = true,
                _ => {}
            },
            Ok(XmlEvent::Text(t)) => add(rule.as_mut(), in_formula, in_cells, &t.decode().unwrap_or_default()),
            Ok(XmlEvent::GeneralRef(r)) => add(rule.as_mut(), in_formula, in_cells, &entity(&r)),
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "formula1" => in_formula = false,
                "sqref" => in_cells = false,
                "dataValidation" => out.extend(rule.take().filter(|r| !r.list.trim().is_empty())),
                _ => {}
            },
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

fn add(rule: Option<&mut ListRule>, in_formula: bool, in_cells: bool, text: &str) {
    if let Some(r) = rule {
        if in_formula { r.list.push_str(text) } else if in_cells { r.cells.push_str(text) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn costs() -> Vec<Table> {
        let xml = br#"<table xmlns="x" id="1" name="Costs" displayName="Costs" ref="A1:C5" totalsRowCount="1"><autoFilter ref="A1:C4"/><tableColumns count="3"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Each [$]"/><tableColumn id="3" name="How many"/></tableColumns><tableStyleInfo name="TableStyleMedium2"/></table>"#;
        vec![read_table(xml, "Trip").unwrap()]
    }

    #[test]
    fn a_formula_that_names_a_table_names_its_cells() {
        let t = costs();
        let on = |f: &str, sheet: &str| without_tables(f, &t, sheet, (2, 3));
        assert_eq!(on("SUM(Costs[How many])", "Trip"), "SUM(C2:C4)");
        assert_eq!(on("SUM(Costs[How many])", "Total"), "SUM('Trip'!C2:C4)");
        assert_eq!(on("Costs[[#This Row],[Each '[$']]]*Costs[[#This Row],[How many]]", "Trip"), "B3*C3");
        assert_eq!(on("COUNTA(costs[#Headers])+ROWS(Costs)", "Trip"), "COUNTA(A1:C1)+ROWS(A2:C4)");
        assert_eq!(on("SUM(Costs[[#All],[Item]:[How many]])&\"Costs[Item]\"", "Trip"), "SUM(A1:C5)&\"Costs[Item]\"");
        assert_eq!(on("Costs[[#Totals],[How many]]", "Trip"), "C5");
        // In the table itself its name is left out.
        assert_eq!(without_tables("[@[How many]]*2", &t, "Trip", (3, 1)), "C4*2");
        // What it does not have, other files and functions stay as they were.
        for same in ["SUM(Costs[Gone])", "[1]Other!A1", "Costs(1)", "'Costs'!A1", "SUM(A1:B2)"] {
            assert_eq!(on(same, "Total"), same);
        }
    }

    #[test]
    fn theme_colors_come_out_as_excel_shows_them() {
        let palette = Palette::new(&HashMap::new());
        let of = |text: &str| palette.of(&BytesStart::from_content(text, 5));
        assert_eq!(of("color theme=\"4\"").as_deref(), Some("4472C4"));
        // Accent 1, 80% lighter and 25% darker, as Excel's own list of colors has them.
        assert_eq!(of("color theme=\"4\" tint=\"0.79998168889431442\"").as_deref(), Some("DAE3F3"));
        assert_eq!(of("color theme=\"4\" tint=\"-0.249977111117893\"").as_deref(), Some("2F5597"));
        assert_eq!(of("color theme=\"0\" tint=\"-0.149998474074526\"").as_deref(), Some("D9D9D9"));
        assert_eq!(of("color indexed=\"10\"").as_deref(), Some("FF0000"));
        assert_eq!(of("color rgb=\"FF00B050\"").as_deref(), Some("00B050"));
        assert_eq!(of("color indexed=\"64\""), None);
        assert_eq!(of("color auto=\"1\""), None);
    }

    #[test]
    fn dropdown_rules_are_read_wherever_their_list_is() {
        let xml = br#"<worksheet><dataValidations><dataValidation type="list" sqref="B2:B4 D2"><formula1>$F$1:$F$3</formula1></dataValidation><dataValidation type="whole" sqref="C2"><formula1>1</formula1></dataValidation></dataValidations><extLst><ext><x14:dataValidations><x14:dataValidation type="list"><x14:formula1><xm:f>'R&amp;D'!$A$1:$A$2</xm:f></x14:formula1><xm:sqref>E2</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst></worksheet>"#;
        let rule = |cells: &str, list: &str| ListRule { cells: cells.into(), list: list.into() };
        assert_eq!(list_rules(xml), vec![rule("B2:B4 D2", "$F$1:$F$3"), rule("E2", "'R&D'!$A$1:$A$2")]);
    }
}
