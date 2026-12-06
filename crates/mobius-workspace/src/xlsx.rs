//! Excel workbooks (.xlsx) to and from Sheets' own workbooks (a folder of CSV sheets), so a workbook goes to someone
//! on Excel and an Excel file opens in Sheets. Cells, formulas and sheet names travel; dates come in as 2026-12-06.
//! Anything else in an Excel file (styles, merged cells, comments, charts, pivot tables) is left behind on the way in.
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

/// Functions Excel files keep under `_xlfn.`, since they came after Excel 2007.
const NEWER: [&str; 10] = ["IFS", "SWITCH", "TEXTJOIN", "XLOOKUP", "IFNA", "DAYS", "XOR", "CONCAT", "MAXIFS", "MINIFS"];

/// A workbook's sheets as typed (`cells`) and as worked out (`values`), in order.
pub struct Sheet {
    pub name: String,
    pub cells: Vec<Vec<String>>,
    pub values: Vec<Vec<String>>,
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
    for (i, sheet) in sheets.iter().enumerate() {
        let mut xml = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">");
        let width = sheet.cells.iter().map(Vec::len).max().unwrap_or(0);
        if width > 0 && !sheet.cells.is_empty() {
            xml.push_str(&format!("<dimension ref=\"A1:{}\"/>", cell_name(sheet.cells.len() - 1, width - 1)));
        }
        xml.push_str("<sheetData>");
        for (r, row) in sheet.cells.iter().enumerate() {
            if row.iter().all(String::is_empty) {
                continue;
            }
            xml.push_str(&format!("<row r=\"{}\">", r + 1));
            for (c, typed) in row.iter().enumerate() {
                if typed.is_empty() {
                    continue;
                }
                let at = cell_name(r, c);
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
        xml.push_str("</sheetData></worksheet>");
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
    let styles = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"1\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts><fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills><borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs><cellXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/></cellXfs><cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles></styleSheet>";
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
    let dates = part(&mut archive, "xl/styles.xml", &mut budget).map(|x| date_styles(&x)).unwrap_or_default();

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
    let mut cells_left = MAX_CELLS;
    for (name, path) in listed.into_iter().take(MAX_SHEETS) {
        // A chart sheet or a missing part is not a grid: it is left out.
        let Some(xml) = part(&mut archive, &path, &mut budget) else { continue };
        if !path.contains("worksheets/") {
            continue;
        }
        let (rows, short) = read_sheet(&xml, &strings, &dates, &mut cells_left);
        cut_short |= short;
        sheets.push((name, rows));
    }
    if sheets.is_empty() {
        return Err("that Excel file has no sheets with cells".into());
    }
    Ok(Opened { sheets, cut_short })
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

fn read_sheet(xml: &[u8], strings: &[String], dates: &[bool], cells_left: &mut usize) -> (Vec<Vec<String>>, bool) {
    let mut rows: Vec<Vec<String>> = Vec::new();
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
                    if let Some((r, c)) = attr(&e, "r").and_then(|r| parse_cell(&r)) {
                        col_next = c + 1;
                        row_at = r;
                    } else {
                        col_next += 1;
                    }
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
    (rows, cut_short)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows(r: &[&[&str]]) -> Vec<Vec<String>> {
        r.iter().map(|row| row.iter().map(|c| (*c).to_owned()).collect()).collect()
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
            Sheet { name: "Budget sheet".into(), cells: budget.clone(), values },
            Sheet { name: "People".into(), cells: people.clone(), values: rows(&[&["People", "8"], &["Each", "45"]]) },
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
