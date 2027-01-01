//! Sheets: each workbook is a folder in `<workspace>/sheets`, each of its sheets a CSV file (`Budget.csv`), so any
//! spreadsheet app can open them and the agent can read them as text. A cell starting with `=` is a formula, worked out
//! by [`crate::formula`]. The order of the sheets is kept in `.order` inside the folder, and the workbook's charts in
//! `.charts.json`: each one on a sheet, drawn from a range of it, placed at a cell. Its conditional formatting is in
//! `.rules.json`: each rule colours the cells of a range on a sheet that meet it (Excel's and Sheets' highlight rules).
//!
//! As with notes and tasks, a checkpoint is taken before the agent changes a workbook, so it can be put back.
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};

use serde_json::{Value, json};

use crate::checkpoints::Checkpoints;
use crate::formula::{Names, cell_name, parse_cell};
use crate::sheet_refs::{Shift, renamed};
use crate::notes::file_name_for;
use crate::workbook::Workbook;

pub mod what_if;

type Res<T> = Result<T, String>;

pub const FOLDER: &str = "sheets";
const ORDER: &str = ".order";
const MAX_FILE: usize = 4 * 1024 * 1024;
pub(crate) const MAX_ROWS: usize = 10_000;
const MAX_COLS: usize = 200;
const MAX_CELL: usize = 10_000;
const MAX_WRITE: usize = 2_000;
const CHARTS: &str = ".charts.json";
const MAX_CHARTS: usize = 20;
/// The workbook's conditional formatting: each rule on a sheet colours the cells of a range that meet it.
const RULES: &str = ".rules.json";
const MAX_RULES: usize = 50;
const RULE_WHEN: [&str; 9] = ["gt", "lt", "between", "eq", "neq", "contains", "blank", "notBlank", "scale"];
const RULE_TONES: [&str; 10] = ["red", "amber", "yellow", "green", "teal", "blue", "violet", "pink", "stone", "ink"];
/// The workbook's cell styles, by sheet then cell (A1): bold, italic, underline, a fill and a text colour (the rules'
/// colours), and how the text lines up.
const STYLES: &str = ".styles.json";
const MAX_STYLED: usize = 20_000;
/// How each sheet is shown, kept with the workbook so it is the same on every device and for everyone it is shared
/// with, and goes to Excel: by sheet, `formats` (column from 0 → number, currency, percent or date), `widths` (column
/// → pixels), `header` (the first row is a header) and `freeze` (the first column stays in place).
const VIEW: &str = ".view.json";
/// The workbook's named cells and ranges ("Rate" is Budget!B2): `[{ "name", "sheet", "range" }]`, used by formulas and
/// the Name box, and kept through Excel as defined names.
const NAMES: &str = ".names.json";
const MAX_NAMES: usize = 200;
const VIEW_FORMATS: [&str; 4] = ["number", "currency", "percent", "date"];

/// One sheet's view, checked: only the known fields, each of the right kind; nothing kept for what is not set.
fn clean_view(want: &Value) -> Res<serde_json::Map<String, Value>> {
    let o = want.as_object().ok_or("a sheet's view is an object, such as {\"formats\": {\"1\": \"currency\"}}")?;
    let column = |k: &str| k.parse::<usize>().ok().filter(|c| *c < MAX_COLS).ok_or_else(|| format!("{k} is not a column; columns count from 0"));
    let mut out = serde_json::Map::new();
    for (k, v) in o {
        match k.as_str() {
            "formats" => {
                let mut kept = serde_json::Map::new();
                for (c, f) in v.as_object().ok_or("formats is an object: column to number, currency, percent or date")? {
                    let f = f.as_str().ok_or("a column's format is a word")?;
                    if f == "auto" {
                        continue;
                    }
                    if !VIEW_FORMATS.contains(&f) {
                        return Err(format!("{f} is not a number format; use {}", VIEW_FORMATS.join(", ")));
                    }
                    kept.insert(column(c)?.to_string(), json!(f));
                }
                if !kept.is_empty() {
                    out.insert(k.clone(), Value::Object(kept));
                }
            }
            "widths" => {
                let mut kept = serde_json::Map::new();
                for (c, w) in v.as_object().ok_or("widths is an object: column to pixels")? {
                    let w = w.as_f64().ok_or("a column's width is a number of pixels")?;
                    kept.insert(column(c)?.to_string(), json!(w.round().clamp(44.0, 640.0) as u32));
                }
                if !kept.is_empty() {
                    out.insert(k.clone(), Value::Object(kept));
                }
            }
            // `header` is kept either way: false says the first row is not a header, where Sheets would guess it is.
            "header" => {
                out.insert(k.clone(), json!(v.as_bool().ok_or("header is true or false")?));
            }
            "freeze" => {
                if v.as_bool().ok_or("freeze is true or false")? {
                    out.insert(k.clone(), json!(true));
                }
            }
            // A protected sheet's cells can't be changed until it is unprotected (Data › Protect sheet).
            "protect" => {
                if v.as_bool().ok_or("protect is true or false")? {
                    out.insert(k.clone(), json!(true));
                }
            }
            "heights" => {
                let mut kept = serde_json::Map::new();
                for (r, h) in v.as_object().ok_or("heights is an object: row (from 0) to pixels")? {
                    let h = h.as_f64().ok_or("a row's height is a number of pixels")?;
                    let row = r.parse::<usize>().ok().filter(|r| *r < MAX_ROWS).ok_or_else(|| format!("{r} is not a row; rows count from 0"))?;
                    if kept.len() < crate::xlsx::MAX_HEIGHTS {
                        kept.insert(row.to_string(), json!(h.round().clamp(16.0, 400.0) as u32));
                    }
                }
                if !kept.is_empty() {
                    out.insert(k.clone(), Value::Object(kept));
                }
            }
            // Merged blocks, such as "A1:C1": ones that overlap an earlier block are left out.
            "merges" => {
                let mut found = Vec::new();
                for m in v.as_array().ok_or("merges is a list of blocks, such as [\"A1:C1\"]")? {
                    let text = m.as_str().ok_or("a merged block is written like A1:C1")?;
                    let block = crate::xlsx::parse_merge(text).ok_or_else(|| format!("{text} is not a block of two or more cells, such as A1:C1"))?;
                    if block.1 .0 >= MAX_ROWS || block.1 .1 >= MAX_COLS {
                        return Err(format!("{text} reaches past the sheet"));
                    }
                    found.push(block);
                }
                let kept = crate::xlsx::apart(found);
                if !kept.is_empty() {
                    out.insert(k.clone(), json!(kept.iter().map(crate::xlsx::merge_name).collect::<Vec<_>>()));
                }
            }
            other => return Err(format!("{other} is not part of a sheet's view; use formats, widths, heights, header, freeze, merges, protect")),
        }
    }
    Ok(out)
}
const STYLE_ALIGNS: [&str; 3] = ["left", "center", "right"];
const CHART_KINDS: [&str; 4] = ["column", "bar", "line", "area"];

/// One cell's style, checked: only the known fields, each of the right kind; plain values left out.
fn clean_style(want: &Value) -> Res<serde_json::Map<String, Value>> {
    let o = want.as_object().ok_or("a cell's style is an object, such as {\"b\": true}")?;
    let mut out = serde_json::Map::new();
    for (k, v) in o {
        match k.as_str() {
            "b" | "i" | "u" => {
                if v.as_bool().ok_or_else(|| format!("{k} is true or false"))? {
                    out.insert(k.clone(), json!(true));
                }
            }
            "fill" | "ink" => {
                let t = v.as_str().ok_or_else(|| format!("{k} is a colour name"))?;
                if !RULE_TONES.contains(&t) {
                    return Err(format!("{t} is not a colour; use {}", RULE_TONES.join(", ")));
                }
                out.insert(k.clone(), json!(t));
            }
            "align" => {
                let t = v.as_str().ok_or("align is left, center or right")?;
                if !STYLE_ALIGNS.contains(&t) {
                    return Err(format!("{t} is not an alignment; use left, center or right"));
                }
                out.insert(k.clone(), json!(t));
            }
            "border" => {
                let t = v.as_str().ok_or("border is the sides that have a line: t, r, b, l, such as \"tb\" or \"trbl\"")?;
                if let Some(bad) = t.chars().find(|c| !"trbl".contains(*c)) {
                    return Err(format!("{bad} is not a side; border uses t, r, b and l"));
                }
                let sides = border_sides(t);
                if !sides.is_empty() {
                    out.insert(k.clone(), json!(sides));
                }
            }
            // A dropdown: the cell is chosen from these (Google Sheets' dropdown chips, Excel's list validation).
            "pick" => {
                let list = v.as_array().ok_or("pick is a list of choices, such as [\"To do\", \"Done\"]")?;
                let mut choices: Vec<String> = Vec::new();
                for c in list {
                    let t = c.as_str().ok_or("each choice in pick is text")?.trim();
                    if t.is_empty() || choices.iter().any(|x| x == t) {
                        continue;
                    }
                    if t.chars().count() > MAX_CHOICE {
                        return Err(format!("a choice is at most {MAX_CHOICE} characters"));
                    }
                    choices.push(t.to_owned());
                }
                if choices.len() > MAX_CHOICES {
                    return Err(format!("a dropdown has at most {MAX_CHOICES} choices"));
                }
                if !choices.is_empty() {
                    out.insert(k.clone(), json!(choices));
                }
            }
            // A checkbox: the cell is TRUE or FALSE, shown as a box to tick.
            "check" => {
                if v.as_bool().ok_or("check is true or false")? {
                    out.insert(k.clone(), json!(true));
                }
            }
            // Still filled in while the sheet is protected (Excel's Locked, taken off the cell).
            "open" => {
                if v.as_bool().ok_or("open is true or false")? {
                    out.insert(k.clone(), json!(true));
                }
            }
            other => return Err(format!("{other} is not a cell style; use {}", STYLE_KEYS.join(", "))),
        }
    }
    // A cell is a dropdown or a checkbox, not both.
    if out.contains_key("pick") && out.contains_key("check") {
        return Err("a cell is a dropdown (pick) or a checkbox (check), not both".into());
    }
    Ok(out)
}

/// The fields a cell style can have.
const STYLE_KEYS: [&str; 10] = ["b", "i", "u", "fill", "ink", "align", "border", "pick", "check", "open"];
/// The most choices a dropdown holds, and the longest choice.
const MAX_CHOICES: usize = 50;
const MAX_CHOICE: usize = 100;

/// A cell's bordered sides in one order (top, right, bottom, left), each once.
fn border_sides(t: &str) -> String {
    "trbl".chars().filter(|c| t.contains(*c)).collect()
}

/// A kept cell style as an Excel cell's look.
/// "B2" or "B2:C10" as its corners.
fn block_of(range: &str) -> Option<((usize, usize), (usize, usize))> {
    let (a, b) = range.split_once(':').unwrap_or((range, range));
    let (a, b) = (parse_cell(a.trim())?, parse_cell(b.trim())?);
    Some(((a.0.min(b.0), a.1.min(b.1)), (a.0.max(b.0), a.1.max(b.1))))
}

/// Names, rules or charts after a row or column is put in or taken out: each `range` on that sheet moves along, and one
/// taken out whole goes. A chart's corner stays on the sheet.
fn pieces_moved(pieces: &[Value], moved: Shift<'_>) -> Vec<Value> {
    pieces.iter().filter_map(|piece| {
        let mut piece = piece.clone();
        if piece["sheet"] == moved.sheet {
            if let Some(range) = piece["range"].as_str() {
                piece["range"] = json!(moved.block(range)?);
            }
            if let Some(at) = piece["at"].as_str() {
                piece["at"] = json!(moved.block(at).unwrap_or_else(|| at.to_owned()));
            }
        }
        Some(piece)
    }).collect()
}

/// The kept names as formulas read them.
fn names_of(kept: &[Value]) -> Names {
    kept.iter().filter_map(|v| {
        let (from, to) = block_of(v["range"].as_str()?)?;
        Some((v["name"].as_str()?.to_lowercase(), (v["sheet"].as_str()?.to_owned(), from, to)))
    }).collect()
}

fn look_of(style: &Value) -> crate::xlsx::Look {
    let on = |k: &str| style.get(k).and_then(Value::as_bool).unwrap_or(false);
    let text = |k: &str| style.get(k).and_then(Value::as_str).map(str::to_owned);
    crate::xlsx::Look { b: on("b"), i: on("i"), u: on("u"), fill: text("fill"), ink: text("ink"), align: text("align").filter(|a| STYLE_ALIGNS.contains(&a.as_str())), border: text("border").map(|b| border_sides(&b)).filter(|b| !b.is_empty()), num: None, open: on("open") }
}

/// An Excel cell's look as a kept cell style (only what is set).
fn style_of(look: &crate::xlsx::Look) -> Value {
    let mut out = serde_json::Map::new();
    for (k, on) in [("b", look.b), ("i", look.i), ("u", look.u), ("open", look.open)] {
        if on {
            out.insert(k.into(), json!(true));
        }
    }
    for (k, v) in [("fill", &look.fill), ("ink", &look.ink), ("align", &look.align), ("border", &look.border)] {
        if let Some(v) = v {
            out.insert(k.into(), json!(v));
        }
    }
    Value::Object(out)
}

// ---- CSV ------------------------------------------------------------------------------------------------------------

/// RFC 4180: commas between cells, quotes around cells with commas, quotes or line breaks, doubled quotes inside.
pub fn parse_csv(text: &str) -> Vec<Vec<String>> {
    parse_separated(text, ',')
}

/// What stands between the cells of a list from elsewhere: a comma, a semicolon or a tab, whichever its first line has
/// most of outside quotes.
fn separator_of(text: &str) -> char {
    let mut quoted = false;
    let line: String = text.lines().next().unwrap_or("").chars().filter(|c| { quoted ^= *c == '"'; !quoted }).collect();
    let count = |sep: char| line.matches(sep).count();
    if count('\t') > count(',').max(count(';')) { '\t' } else if count(';') > count(',') { ';' } else { ',' }
}

fn parse_separated(text: &str, separator: char) -> Vec<Vec<String>> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if quoted {
            match c {
                '"' if chars.peek() == Some(&'"') => {
                    cell.push('"');
                    chars.next();
                }
                '"' => quoted = false,
                c => cell.push(c),
            }
            continue;
        }
        match c {
            '"' if cell.is_empty() => quoted = true,
            c if c == separator => row.push(std::mem::take(&mut cell)),
            '\r' => {}
            '\n' => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
            }
            c => cell.push(c),
        }
    }
    if !cell.is_empty() || !row.is_empty() {
        row.push(cell);
        rows.push(row);
    }
    rows
}

pub fn write_csv(rows: &[Vec<String>]) -> String {
    let mut out = String::new();
    for row in rows {
        let cells: Vec<String> = row
            .iter()
            .map(|c| if c.contains([',', '"', '\n', '\r']) || c.starts_with(' ') || c.ends_with(' ') { format!("\"{}\"", c.replace('"', "\"\"")) } else { c.clone() })
            .collect();
        out.push_str(&cells.join(","));
        out.push('\n');
    }
    out
}

/// Trailing empty cells and rows are not kept, so the file stays as small as what is in it.
pub(crate) fn trim(rows: &mut Vec<Vec<String>>) {
    for row in rows.iter_mut() {
        while row.last().is_some_and(String::is_empty) {
            row.pop();
        }
    }
    while rows.last().is_some_and(Vec::is_empty) {
        rows.pop();
    }
}

fn version_of(text: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x100_0000_01b3);
    }
    format!("{h:016x}")
}

fn name_ok(name: &str) -> bool {
    !name.is_empty() && name == file_name_for(name) && !name.starts_with('.')
}

// ---- the store ------------------------------------------------------------------------------------------------------

pub struct Sheets {
    root: PathBuf,
    checkpoints: Checkpoints,
    workspace: PathBuf,
    /// The workbooks used last, worked out, the latest at the end.
    kept: Mutex<Vec<Kept>>,
    /// The workspace whose `Exports` folder copies are saved in, when it is not this one (a way being tried, ways.rs).
    exports_in: Option<PathBuf>,
}

/// A workbook worked out from its files, and what those files held then: it is used only while they still hold it, so
/// a change from another app, another window or a sync is never missed.
struct Kept {
    workbook: String,
    /// Each sheet in its order: its name, its file's text and that text's version.
    files: Vec<(String, String, String)>,
    named: Vec<Value>,
    book: Workbook,
}
const MAX_KEPT: usize = 3;
/// Beside the latest one, workbooks are kept only up to this many cells together.
const MAX_KEPT_CELLS: usize = 500_000;

/// What setting cells comes to.
pub enum Changed {
    /// Only the cells it reached, for a window that has the rest.
    Part(Value),
    Whole(Value),
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![
        json!({ "name": "sheets.list", "capability": "sheets.read",
            "description": "List the person's workbooks in the Sheets app and the sheets in each.",
            "input_schema": { "type": "object", "properties": {} } }),
        json!({ "name": "sheets.read", "capability": "sheets.read", "resource_arg": "workbook",
            "description": "Read a sheet in the Sheets app: every cell that is not empty, by its address (A1), with its value worked out and, for a formula, the formula. Answer from these values, never estimate, and say which cells an answer used.",
            "input_schema": { "type": "object", "properties": {
                "workbook": { "type": "string" }, "sheet": { "type": "string", "description": "Leave out for the first sheet." } }, "required": ["workbook"] } }),
        json!({ "name": "sheets.write", "capability": "sheets.write", "resource_arg": "workbook",
            "description": "Set cells, and add or change charts, in a sheet of the Sheets app, making the workbook or sheet if it is not there. When the change depends on what the sheet holds (a total, a new row, a fix), read it with sheets.read first, for the right cells. A value starting with = is a formula (Excel's usual functions: SUM, AVERAGE, COUNT, ROUND, IF, IFS, IFERROR, AND, OR, SUMIF(S), COUNTIF(S), AVERAGEIF(S), SUMPRODUCT, MEDIAN, STDEV, T.TEST, F.TEST, CHISQ.TEST, CORREL, VLOOKUP, HLOOKUP, XLOOKUP, INDEX, MATCH, LEFT, MID, FIND, SUBSTITUTE, TEXTJOIN, DATE, TODAY, YEAR, MONTH, DAY, WEEKDAY, EDATE, DAYS, PMT, PV, FV, NPER, RATE, NPV, IRR and more; dates are serial numbers; other sheets as Sheet!A1 or 'My sheet'!A1). Prefer a formula to a typed number when a value depends on other cells, so it stays right when they change. An empty value clears a cell.",
            "input_schema": { "type": "object", "properties": {
                "workbook": { "type": "string" }, "sheet": { "type": "string", "description": "Leave out for the first sheet (or Sheet 1 in a new workbook)." },
                "cells": { "type": "object", "description": "Address to value, such as {\"E1\": \"Per person\", \"E2\": \"=D2/People!B1\"}.", "additionalProperties": { "type": "string" } },
                "charts": { "type": "array", "description": "Charts on this sheet, each drawn from a range whose first column names the categories, first row names the series, and other cells are numbers. One placed at a cell where a chart already is replaces it; remove: true takes it away.",
                    "items": { "type": "object", "properties": {
                        "kind": { "type": "string", "enum": ["column", "bar", "line", "area"], "description": "bar for one column of numbers by name (cost by item), drawn as a row each; column for several columns side by side; line or area over time." }, "range": { "type": "string", "description": "Such as A1:C7." },
                        "title": { "type": "string" }, "at": { "type": "string", "description": "The cell its top left corner sits on, such as E2." },
                        "remove": { "type": "boolean" } }, "required": ["at"] } },
                "rules": { "type": "array", "description": "Conditional formatting on this sheet: each rule colours the cells of its range that meet it (fill the cell, ink the text). when: gt, lt (value a number, or a date such as 2026-12-06), between (value and value2), eq, neq, contains (value a word or number), blank, notBlank, or scale (a colour scale: the larger the number, the stronger the fill). Colours: red, amber, yellow, green, teal, blue, violet, pink, stone, ink. A rule with the id of one already there replaces it; remove: true takes it away. Later rules win where two colour a cell.",
                    "items": { "type": "object", "properties": {
                        "id": { "type": "string", "description": "Leave out for a new rule." }, "range": { "type": "string", "description": "Such as B2:B20." },
                        "when": { "type": "string", "enum": ["gt", "lt", "between", "eq", "neq", "contains", "blank", "notBlank", "scale"] },
                        "value": { "type": "string" }, "value2": { "type": "string" },
                        "fill": { "type": "string" }, "ink": { "type": "string" }, "remove": { "type": "boolean" } } } },
                "styles": { "type": "object", "description": "Cell styles, by cell or range (such as {\"A1:D1\": {\"b\": true, \"fill\": \"yellow\"}, \"D2:D9\": {\"align\": \"right\"}}): b, i, u (true or false), fill and ink (red, amber, yellow, green, teal, blue, violet, pink, stone, ink; an empty string takes it away), align (left, center, right; an empty string takes it away), border (the sides with a thin line: t, r, b, l, such as \"b\" under a header or \"trbl\" all round; an empty string takes it away), pick (a dropdown: the list of choices the cell is picked from, such as [\"To do\", \"Doing\", \"Done\"]; [] takes it away), check (true: a checkbox, the cell TRUE or FALSE), open (true: the cell can still be changed while the sheet is protected). What is left out stays as it was; plain: true clears a cell's style first. Use them sparingly, as a person would: a bold header row, a total, a highlight.",
                    "additionalProperties": { "type": "object", "properties": {
                        "b": { "type": "boolean" }, "i": { "type": "boolean" }, "u": { "type": "boolean" },
                        "fill": { "type": "string" }, "ink": { "type": "string" }, "align": { "type": "string" }, "border": { "type": "string" },
                        "pick": { "type": "array", "items": { "type": "string" } }, "check": { "type": "boolean" }, "open": { "type": "boolean" }, "plain": { "type": "boolean" } } } } },
                "required": ["workbook"] } }),
    ]
}

/// What a rule can compare with: a number, a day or a time.
fn amount(value: &str) -> bool {
    value.parse::<f64>().is_ok() || crate::when::read(value).is_some()
}

pub fn is_sheet_tool(name: &str) -> bool {
    tool_descriptions().iter().any(|d| d["name"] == name)
}

impl Sheets {
    pub fn new(workspace: impl Into<PathBuf>, checkpoint_store: impl Into<PathBuf>) -> Sheets {
        let workspace = workspace.into();
        Sheets { root: workspace.join(FOLDER), checkpoints: Checkpoints::new(checkpoint_store), workspace, kept: Mutex::new(Vec::new()), exports_in: None }
    }

    /// Copies made from these workbooks go in another workspace's `Exports` folder.
    pub fn exporting_to(mut self, workspace: &std::path::Path) -> Sheets {
        self.exports_in = Some(workspace.to_path_buf());
        self
    }

    fn folder(&self, workbook: &str) -> Res<PathBuf> {
        if !name_ok(workbook) {
            return Err("that is not a workbook".into());
        }
        let dir = self.root.join(workbook);
        if dir.exists() {
            let real = fs::canonicalize(&dir).map_err(|e| e.to_string())?;
            let root = fs::canonicalize(&self.root).map_err(|e| e.to_string())?;
            if real.parent() != Some(root.as_path()) || !real.is_dir() {
                return Err("that is not a workbook".into());
            }
        }
        Ok(dir)
    }

    fn file(&self, workbook: &str, sheet: &str) -> Res<PathBuf> {
        if !name_ok(sheet) {
            return Err("that is not a sheet".into());
        }
        Ok(self.folder(workbook)?.join(format!("{sheet}.csv")))
    }

    /// The sheets of a workbook in their order: as `.order` says, then any others by name.
    pub fn sheets_of(&self, workbook: &str) -> Res<Vec<String>> {
        let dir = self.folder(workbook)?;
        let mut found: Vec<String> = fs::read_dir(&dir)
            .map_err(|_| "that workbook is not there".to_owned())?
            .filter_map(Result::ok)
            .filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".csv")).map(str::to_owned))
            .filter(|n| name_ok(n))
            .collect();
        found.sort_by_key(|n| n.to_lowercase());
        let order: Vec<String> = mobius_save::read_json(&dir.join(ORDER)).unwrap_or_default();
        let mut out: Vec<String> = order.into_iter().filter(|n| found.contains(n)).collect();
        let rest: Vec<String> = found.into_iter().filter(|n| !out.contains(n)).collect();
        out.extend(rest);
        Ok(out)
    }

    fn set_order(&self, workbook: &str, order: &[String]) -> Res<()> {
        mobius_save::whole(self.folder(workbook)?.join(ORDER), json!(order).to_string()).map_err(|e| e.to_string())
    }

    fn text(&self, workbook: &str, sheet: &str) -> Res<String> {
        let text = fs::read_to_string(self.file(workbook, sheet)?).map_err(|_| "that sheet is not there".to_owned())?;
        if text.len() > MAX_FILE {
            return Err("that sheet is too big".into());
        }
        Ok(text)
    }
    fn load(&self, workbook: &str, sheet: &str) -> Res<Vec<Vec<String>>> {
        Ok(parse_csv(&self.text(workbook, sheet)?))
    }

    /// The workbook worked out, taken from the ones kept when its files still hold the same; whether it was. Give it
    /// back with [`Sheets::keep`].
    fn opened(&self, workbook: &str) -> Res<(Kept, bool)> {
        let texts: Vec<(String, String)> = self.sheets_of(workbook)?.into_iter().map(|s| self.text(workbook, &s).map(|t| (s, t))).collect::<Res<_>>()?;
        let named = self.names(workbook);
        let held = {
            let mut kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
            kept.iter().position(|k| k.workbook == workbook).map(|i| kept.remove(i))
        };
        if let Some(mut held) = held {
            if held.named == named && held.files.len() == texts.len() && held.files.iter().zip(&texts).all(|(f, t)| f.0 == t.0 && f.1 == t.1) {
                held.book.catch_up();
                return Ok((held, true));
            }
        }
        let book = Workbook::new(texts.iter().map(|(n, t)| { let mut rows = parse_csv(t); trim(&mut rows); (n.clone(), rows) }).collect(), names_of(&named));
        let files = texts.into_iter().map(|(n, t)| { let v = version_of(&t); (n, t, v) }).collect();
        Ok((Kept { workbook: workbook.to_owned(), files, named, book }, false))
    }
    fn keep(&self, held: Kept) {
        let mut kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        kept.retain(|k| k.workbook != held.workbook);
        kept.push(held);
        while kept.len() > MAX_KEPT || (kept.len() > 1 && kept.iter().rev().skip(1).map(|k| k.book.size()).sum::<usize>() > MAX_KEPT_CELLS) {
            kept.remove(0);
        }
    }

    /// Writes a sheet's file; its text as written.
    fn store(&self, workbook: &str, sheet: &str, rows: &[Vec<String>]) -> Res<String> {
        let file = self.file(workbook, sheet)?;
        let text = write_csv(rows);
        mobius_save::whole(&file, &text).map_err(|e| e.to_string())?;
        Ok(text)
    }

    /// Every workbook with its sheets, by name.
    pub fn list(&self) -> Res<Value> {
        let Ok(dir) = fs::read_dir(&self.root) else { return Ok(json!([])) };
        let mut names: Vec<String> = dir.filter_map(Result::ok).filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).filter_map(|e| e.file_name().to_str().map(str::to_owned)).filter(|n| name_ok(n)).collect();
        names.sort_by_key(|n| n.to_lowercase());
        Ok(Value::Array(names.into_iter().filter_map(|n| self.sheets_of(&n).ok().map(|s| json!({ "name": n, "sheets": s }))).collect()))
    }

    /// A sheet as typed (`cells`) and as worked out (`values`), with the version to send back with a change.
    pub fn read(&self, workbook: &str, sheet: &str) -> Res<Value> {
        let (held, _) = self.opened(workbook)?;
        let got = self.as_read(&held, sheet);
        self.keep(held);
        got
    }

    fn as_read(&self, held: &Kept, sheet: &str) -> Res<Value> {
        let workbook = held.workbook.as_str();
        let version = held.files.iter().find(|f| f.0 == sheet).map(|f| f.2.as_str());
        let (Some(rows), Some(version)) = (held.book.typed(sheet), version) else { return Err("that sheet is not there".into()) };
        let values = held.book.shown(sheet);
        let charts: Vec<Value> = self.charts(workbook).into_iter().filter(|c| c["sheet"] == sheet).collect();
        let rules: Vec<Value> = self.rules(workbook).into_iter().filter(|c| c["sheet"] == sheet).collect();
        let styles = self.styles(workbook).remove(sheet).unwrap_or_else(|| json!({}));
        let mut out = json!({ "workbook": workbook, "sheet": sheet, "sheets": held.book.sheets().collect::<Vec<_>>(), "cells": rows, "values": values, "version": version, "charts": charts, "rules": rules, "styles": styles, "names": held.named });
        // The sheet's view, when the workbook keeps one (a window with none falls back to what this device remembers).
        if let Some(view) = self.views(workbook).remove(sheet) {
            out["view"] = view;
        }
        Ok(out)
    }

    /// Goal Seek: the number for `changing` (a cell name like "B3") that makes `target`'s formula come to `want`.
    /// Nothing is written; the window writes the answer as an ordinary, undoable change.
    pub fn goal_seek(&self, workbook: &str, sheet: &str, target: &str, want: f64, changing: &str) -> Res<Value> {
        let at = |name: &str| crate::formula::parse_cell(name.trim()).ok_or_else(|| format!("{} is not a cell.", name.trim()));
        let (t, c) = (at(target)?, at(changing)?);
        let (held, _) = self.opened(workbook)?;
        let found = crate::formula::goal_seek(&held.book.book(), held.book.names(), sheet, t, want, c);
        self.keep(held);
        let value = found.map_err(str::to_owned)?;
        Ok(json!({ "value": value, "text": crate::formula::show_number(value) }))
    }

    /// What a sheet's cells come to while the window's filters hide some of its rows, each `(first, last)`, or some of
    /// the workbook's other sheets': only the cells that differ for it (SUBTOTAL and what looks at one), with the
    /// version they were worked out from. Nothing is written, and nothing else that reads the workbook sees it.
    pub fn filtered(&self, workbook: &str, sheet: &str, hidden: &[(usize, usize)], others: &crate::workbook::Filters) -> Res<Value> {
        let (mut held, _) = self.opened(workbook)?;
        let version = held.files.iter().find(|f| f.0 == sheet).map(|f| f.2.clone());
        let values = held.book.filtered(sheet, hidden, others);
        self.keep(held);
        let version = version.ok_or("that sheet is not there")?;
        Ok(json!({ "version": version, "values": values }))
    }

    /// Each sheet's worked-out values, in tab order (SQL on a workbook reads these).
    pub fn values(&self, workbook: &str) -> Res<Vec<(String, Vec<Vec<String>>)>> {
        let (held, _) = self.opened(workbook)?;
        let values = held.book.sheets().map(|n| (n.to_owned(), held.book.shown(n))).collect();
        self.keep(held);
        Ok(values)
    }

    /// Every chart in a workbook, each with the sheet it is on.
    pub fn charts(&self, workbook: &str) -> Vec<Value> {
        self.folder(workbook).ok().and_then(|d| mobius_save::read_json::<Vec<Value>>(&d.join(CHARTS))).unwrap_or_default()
    }

    fn set_charts(&self, workbook: &str, charts: &[Value]) -> Res<()> {
        let file = self.folder(workbook)?.join(CHARTS);
        if charts.is_empty() {
            return match fs::remove_file(&file) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()), _ => Ok(()) };
        }
        mobius_save::whole(file, serde_json::to_string_pretty(charts).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }

    /// Every sheet's view in a workbook: sheet name → { "formats": { "1": "currency" }, "widths": { "0": 180 }, ... }.
    pub fn views(&self, workbook: &str) -> serde_json::Map<String, Value> {
        self.folder(workbook).ok().and_then(|d| mobius_save::read_json::<serde_json::Map<String, Value>>(&d.join(VIEW))).unwrap_or_default()
    }

    fn set_views(&self, workbook: &str, views: &serde_json::Map<String, Value>) -> Res<()> {
        let file = self.folder(workbook)?.join(VIEW);
        let kept: serde_json::Map<String, Value> = views.iter().filter(|(_, v)| v.as_object().is_some_and(|o| !o.is_empty())).map(|(k, v)| (k.clone(), v.clone())).collect();
        if kept.is_empty() {
            return match fs::remove_file(&file) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()), _ => Ok(()) };
        }
        mobius_save::whole(file, serde_json::to_string_pretty(&Value::Object(kept)).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }

    /// Whether a sheet is protected (its view says `protect`).
    pub fn is_protected(&self, workbook: &str, sheet: &str) -> bool {
        self.views(workbook).get(sheet).and_then(|v| v.get("protect")).and_then(Value::as_bool).unwrap_or(false)
    }

    /// Refuses a change to a protected sheet's cells unless every one of them was left open, naming the first that was not.
    fn open_to(&self, workbook: &str, sheet: &str, cells: &mut dyn Iterator<Item = (usize, usize)>) -> Res<()> {
        if !self.is_protected(workbook, sheet) {
            return Ok(());
        }
        let styles = self.styles(workbook);
        let open = |at: &str| styles.get(sheet).and_then(|s| s.get(at)).and_then(|s| s.get("open")).and_then(Value::as_bool).unwrap_or(false);
        match cells.map(|(r, c)| cell_name(r, c)).find(|at| !open(at)) {
            Some(at) if styles.get(sheet).and_then(Value::as_object).is_some_and(|s| s.values().any(|v| v.get("open") == Some(&json!(true)))) => {
                Err(format!("{sheet} is protected and {at} can't be changed; only the cells left open can (their style has open: true)"))
            }
            Some(_) => self.unprotected(workbook, sheet),
            None => Ok(()),
        }
    }

    /// Refuses a change to a protected sheet, saying how to unprotect it.
    fn unprotected(&self, workbook: &str, sheet: &str) -> Res<()> {
        if self.is_protected(workbook, sheet) {
            return Err(format!("{sheet} is protected, so its cells can't be changed; unprotect it first (Data › Protect sheet)"));
        }
        Ok(())
    }

    /// Sets how a sheet is shown (its columns' number formats and widths, its header row, its frozen first column),
    /// the whole of it at once. It is kept with the workbook, so it syncs and goes to Excel.
    pub fn set_sheet_view(&self, workbook: &str, sheet: &str, view: &Value) -> Res<Value> {
        if !self.sheets_of(workbook)?.iter().any(|s| s == sheet) {
            return Err("that sheet is not there".into());
        }
        let clean = clean_view(view)?;
        let mut all = self.views(workbook);
        all.insert(sheet.to_owned(), Value::Object(clean.clone()));
        self.set_views(workbook, &all)?;
        Ok(json!({ "workbook": workbook, "sheet": sheet, "view": clean }))
    }

    /// Every sheet's cell styles in a workbook: sheet name → { "A1": { "b": true, "fill": "yellow", ... } }.
    pub fn styles(&self, workbook: &str) -> serde_json::Map<String, Value> {
        self.folder(workbook).ok().and_then(|d| mobius_save::read_json::<serde_json::Map<String, Value>>(&d.join(STYLES))).unwrap_or_default()
    }

    fn set_styles(&self, workbook: &str, styles: &serde_json::Map<String, Value>) -> Res<()> {
        let file = self.folder(workbook)?.join(STYLES);
        let kept: serde_json::Map<String, Value> = styles.iter().filter(|(_, v)| v.as_object().is_some_and(|o| !o.is_empty())).map(|(k, v)| (k.clone(), v.clone())).collect();
        if kept.is_empty() {
            return match fs::remove_file(&file) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()), _ => Ok(()) };
        }
        mobius_save::whole(file, serde_json::to_string_pretty(&Value::Object(kept)).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }

    /// The person's cell styles for one sheet from the Sheets window, all of them (what is left out is plain), each
    /// checked before anything is kept; then the sheet as it is now.
    pub fn set_sheet_styles(&self, workbook: &str, sheet: &str, asked: &Value) -> Res<Value> {
        self.file(workbook, sheet)?;
        self.unprotected(workbook, sheet)?;
        let cells = asked.as_object().ok_or("styles are an object of cells, such as {\"A1\": {\"b\": true}}")?;
        if cells.len() > MAX_STYLED {
            return Err(format!("a sheet holds styles for at most {MAX_STYLED} cells"));
        }
        let mut out = serde_json::Map::new();
        for (cell, want) in cells {
            let (r, c) = parse_cell(cell).ok_or_else(|| format!("{cell} is not a cell address"))?;
            if r >= MAX_ROWS || c >= MAX_COLS {
                return Err(format!("{cell} is outside the sheet"));
            }
            let style = clean_style(want)?;
            if !style.is_empty() {
                out.insert(cell_name(r, c), Value::Object(style));
            }
        }
        let mut all = self.styles(workbook);
        all.insert(sheet.to_owned(), Value::Object(out));
        self.set_styles(workbook, &all)?;
        self.read(workbook, sheet)
    }

    /// The agent's style changes to a sheet, by cell or range: each field given is set (false, an empty string or null takes it away),
    /// the rest of a cell's style stays; `plain` clears it first. All checked before anything is kept. Gives the
    /// sheet's styles as they are now.
    fn change_styles(&self, workbook: &str, sheet: &str, asked: &serde_json::Map<String, Value>) -> Res<serde_json::Map<String, Value>> {
        self.file(workbook, sheet)?;
        self.unprotected(workbook, sheet)?;
        let mut all = self.styles(workbook);
        let mut cells = all.get(sheet).and_then(Value::as_object).cloned().unwrap_or_default();
        let mut touched = 0usize;
        for (range, want) in asked {
            let want = want.as_object().ok_or_else(|| format!("the style for {range} is an object, such as {{\"b\": true}}"))?;
            let upper = range.trim().to_uppercase();
            let (from, to) = upper.split_once(':').unwrap_or((&upper, &upper));
            let ((r1, c1), (r2, c2)) = (parse_cell(from).ok_or_else(|| format!("{from} is not a cell address"))?, parse_cell(to).ok_or_else(|| format!("{to} is not a cell address"))?);
            if r2 < r1 || c2 < c1 {
                return Err(format!("{range} runs backwards; write it top left to bottom right"));
            }
            if r2 >= MAX_ROWS || c2 >= MAX_COLS {
                return Err(format!("{range} reaches outside the sheet"));
            }
            touched += (r2 - r1 + 1) * (c2 - c1 + 1);
            if touched > MAX_STYLED {
                return Err(format!("styles reach at most {MAX_STYLED} cells at once"));
            }
            let plain = match want.get("plain") {
                None => false,
                Some(v) => v.as_bool().ok_or("plain is true or false")?,
            };
            // Fields set (checked as a person's are) and fields taken away (false or null).
            let off = |v: &Value| v.is_null() || *v == json!(false) || *v == json!("") || *v == json!([]);
            let set: serde_json::Map<String, Value> = want.iter().filter(|(k, v)| *k != "plain" && !off(v)).map(|(k, v)| (k.clone(), v.clone())).collect();
            let set = clean_style(&Value::Object(set))?;
            let gone: Vec<&String> = want.iter().filter(|(k, v)| *k != "plain" && off(v)).map(|(k, _)| k).collect();
            for k in &gone {
                if !STYLE_KEYS.contains(&k.as_str()) {
                    return Err(format!("{k} is not a cell style; use {}", STYLE_KEYS.join(", ")));
                }
            }
            for r in r1..=r2 {
                for c in c1..=c2 {
                    let at = cell_name(r, c);
                    let mut style = if plain { serde_json::Map::new() } else { cells.get(&at).and_then(Value::as_object).cloned().unwrap_or_default() };
                    for k in &gone {
                        style.remove(k.as_str());
                    }
                    // Setting a dropdown takes a checkbox away, and the other way round.
                    if set.contains_key("pick") {
                        style.remove("check");
                    }
                    if set.contains_key("check") {
                        style.remove("pick");
                    }
                    style.extend(set.clone());
                    if style.is_empty() {
                        cells.remove(&at);
                    } else {
                        cells.insert(at, Value::Object(style));
                    }
                }
            }
        }
        if cells.len() > MAX_STYLED {
            return Err(format!("a sheet holds styles for at most {MAX_STYLED} cells"));
        }
        all.insert(sheet.to_owned(), Value::Object(cells.clone()));
        self.set_styles(workbook, &all)?;
        Ok(cells)
    }

    /// A sheet's styles moved with a row or column put in or taken out: those past it move by one, those on a
    /// taken-out line go with it.
    fn shift_styles(&self, workbook: &str, sheet: &str, what: &str, at: usize, insert: bool) -> Res<()> {
        let mut all = self.styles(workbook);
        let Some(cells) = all.get(sheet).and_then(Value::as_object).cloned() else { return Ok(()) };
        let mut out = serde_json::Map::new();
        for (cell, v) in cells {
            let Some((r, c)) = parse_cell(&cell) else { continue };
            let n = if what == "row" { r } else { c };
            let moved = match (n.cmp(&at), insert) {
                (std::cmp::Ordering::Less, _) => Some(n),
                (_, true) => Some(n + 1),
                (std::cmp::Ordering::Equal, false) => None,
                (std::cmp::Ordering::Greater, false) => Some(n - 1),
            };
            if let Some(m) = moved {
                let (r2, c2) = if what == "row" { (m, c) } else { (r, m) };
                if r2 < MAX_ROWS && c2 < MAX_COLS {
                    out.insert(cell_name(r2, c2), v);
                }
            }
        }
        all.insert(sheet.to_owned(), Value::Object(out));
        self.set_styles(workbook, &all)
    }

    /// The workbook's named cells and ranges, as kept: `[{ "name": "Rate", "sheet": "Budget", "range": "B2" }]`.
    pub fn names(&self, workbook: &str) -> Vec<Value> {
        self.folder(workbook).ok().and_then(|d| mobius_save::read_json::<Vec<Value>>(&d.join(NAMES))).unwrap_or_default()
    }

    fn set_names(&self, workbook: &str, names: &[Value]) -> Res<()> {
        let file = self.folder(workbook)?.join(NAMES);
        if names.is_empty() {
            return match fs::remove_file(&file) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()), _ => Ok(()) };
        }
        mobius_save::whole(file, serde_json::to_string_pretty(names).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }

    /// Names a cell or range, or changes where a name points (`{ name, sheet, range }`), or takes a name away
    /// (`{ name, remove: true }`); then the sheet as it is now. Names are not case sensitive.
    pub fn change_names(&self, workbook: &str, sheet: &str, asked: &[Value]) -> Res<Value> {
        self.put_names(workbook, sheet, asked)?;
        self.read(workbook, sheet)
    }

    fn put_names(&self, workbook: &str, sheet: &str, asked: &[Value]) -> Res<()> {
        let sheets = self.sheets_of(workbook)?;
        let mut names = self.names(workbook);
        for a in asked {
            let name = a.get("name").and_then(Value::as_str).map(str::trim).unwrap_or_default();
            if !crate::formula::is_name(name) {
                return Err(format!("\"{name}\" cannot be a name: start with a letter, use letters, digits, _ and ., and don't use a cell's name like B2."));
            }
            let same = |v: &Value| v["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(name));
            if a.get("remove").and_then(Value::as_bool) == Some(true) {
                names.retain(|v| !same(v));
                continue;
            }
            let on = a.get("sheet").and_then(Value::as_str).unwrap_or(sheet);
            if !sheets.iter().any(|s| s == on) {
                return Err("that sheet is not there".into());
            }
            let range = a.get("range").and_then(Value::as_str).map(|r| r.trim().replace('$', "").to_ascii_uppercase()).unwrap_or_default();
            if block_of(&range).is_none() {
                return Err(format!("{range} is not a cell or block of cells, such as B2 or B2:B10"));
            }
            let entry = json!({ "name": name, "sheet": on, "range": range });
            let full = names.len() >= MAX_NAMES;
            match names.iter_mut().find(|v| same(v)) {
                Some(v) => *v = entry,
                None if full => return Err(format!("a workbook holds at most {MAX_NAMES} names")),
                None => names.push(entry),
            }
        }
        names.sort_by_key(|v| v["name"].as_str().unwrap_or_default().to_lowercase());
        self.set_names(workbook, &names)
    }

    /// Every conditional formatting rule in a workbook, each with the sheet it is on, in the order they apply.
    pub fn rules(&self, workbook: &str) -> Vec<Value> {
        self.folder(workbook).ok().and_then(|d| mobius_save::read_json::<Vec<Value>>(&d.join(RULES))).unwrap_or_default()
    }

    fn set_rules(&self, workbook: &str, rules: &[Value]) -> Res<()> {
        let file = self.folder(workbook)?.join(RULES);
        if rules.is_empty() {
            return match fs::remove_file(&file) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()), _ => Ok(()) };
        }
        mobius_save::whole(file, serde_json::to_string_pretty(rules).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }

    /// The person's own conditional formatting change from the Sheets window, then the sheet as it is now.
    pub fn set_sheet_rules(&self, workbook: &str, sheet: &str, asked: &[Value]) -> Res<Value> {
        self.change_rules(workbook, sheet, asked)?;
        self.read(workbook, sheet)
    }

    /// Adds, replaces (by its id) or removes rules on one sheet, each checked before anything is kept. A rule without
    /// an id is new and gets one.
    fn change_rules(&self, workbook: &str, sheet: &str, asked: &[Value]) -> Res<Vec<Value>> {
        let mut rules = self.rules(workbook);
        for want in asked {
            let text = |k: &str| want.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
            let id = match text("id") {
                Some(id) if id.len() <= 20 && id.chars().all(|c| c.is_ascii_alphanumeric()) => id.to_owned(),
                Some(id) => return Err(format!("{id} is not a rule id")),
                None => (1..).map(|n| format!("r{n}")).find(|c| !rules.iter().any(|r| r["id"] == c.as_str())).unwrap_or_default(),
            };
            let at = rules.iter().position(|r| r["sheet"] == sheet && r["id"] == id.as_str());
            if want.get("remove").and_then(Value::as_bool).unwrap_or(false) {
                if let Some(i) = at {
                    rules.remove(i);
                }
                continue;
            }
            let range = text("range").ok_or("each rule needs range, such as B2:B20")?.to_uppercase();
            let (from, to) = range.split_once(':').unwrap_or((&range, &range));
            let ((r1, c1), (r2, c2)) = (parse_cell(from).ok_or_else(|| format!("{from} is not a cell address"))?, parse_cell(to).ok_or_else(|| format!("{to} is not a cell address"))?);
            if r2 < r1 || c2 < c1 {
                return Err(format!("{range} runs backwards; write it top left to bottom right"));
            }
            let when = text("when").ok_or("each rule needs when: gt, lt, between, eq, neq, contains, blank, notBlank or scale")?;
            if !RULE_WHEN.contains(&when) {
                return Err(format!("{when} is not a rule; use gt, lt, between, eq, neq, contains, blank, notBlank or scale"));
            }
            let value = want.get("value").map(|v| match v { Value::String(s) => s.trim().to_owned(), other => other.to_string() }).filter(|v| !v.is_empty());
            let value2 = want.get("value2").map(|v| match v { Value::String(s) => s.trim().to_owned(), other => other.to_string() }).filter(|v| !v.is_empty());
            if matches!(when, "gt" | "lt" | "between") && value.as_deref().is_none_or(|v| !amount(v)) {
                return Err(format!("a {when} rule needs value, a number or a date"));
            }
            if when == "between" && value2.as_deref().is_none_or(|v| !amount(v)) {
                return Err("a between rule needs value2, a number or a date".into());
            }
            if matches!(when, "eq" | "neq" | "contains") && value.is_none() {
                return Err(format!("a {when} rule needs value"));
            }
            let tone = |k: &str| -> Res<Option<String>> {
                match text(k) {
                    Some(t) if RULE_TONES.contains(&t) => Ok(Some(t.to_owned())),
                    Some(t) => Err(format!("{t} is not a colour; use {}", RULE_TONES.join(", "))),
                    None => Ok(None),
                }
            };
            let (fill, ink) = (tone("fill")?, tone("ink")?);
            let mut rule = json!({ "sheet": sheet, "id": id, "range": if from == to { from.to_owned() } else { range.clone() }, "when": when, "fill": fill.unwrap_or_else(|| if when == "scale" { "green".into() } else { "red".into() }) });
            if let Some(v) = value.filter(|_| !matches!(when, "blank" | "notBlank" | "scale")) {
                rule["value"] = json!(v.chars().take(200).collect::<String>());
            }
            if let Some(v) = value2.filter(|_| when == "between") {
                rule["value2"] = json!(v);
            }
            if let Some(i) = ink.filter(|_| when != "scale") {
                rule["ink"] = json!(i);
            }
            match at {
                Some(i) => rules[i] = rule,
                None => rules.push(rule),
            }
        }
        if rules.len() > MAX_RULES {
            return Err(format!("a workbook holds at most {MAX_RULES} rules"));
        }
        self.set_rules(workbook, &rules)?;
        Ok(rules.into_iter().filter(|c| c["sheet"] == sheet).collect())
    }

    /// The person's own chart change from the Sheets window (Insert › Chart, the Chart tab): the same rules as
    /// Mobius's, then the sheet as it is now.
    pub fn set_sheet_charts(&self, workbook: &str, sheet: &str, asked: &[Value]) -> Res<Value> {
        self.change_charts(workbook, sheet, asked)?;
        self.read(workbook, sheet)
    }

    /// Adds, replaces (by the cell it is placed at) or removes charts on one sheet, checked before anything is kept.
    fn change_charts(&self, workbook: &str, sheet: &str, asked: &[Value]) -> Res<Vec<Value>> {
        let mut charts = self.charts(workbook);
        for want in asked {
            let text = |k: &str| want.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
            let at = text("at").ok_or("each chart needs at, the cell it is placed at")?.to_uppercase();
            parse_cell(&at).ok_or_else(|| format!("{at} is not a cell address"))?;
            charts.retain(|c| !(c["sheet"] == sheet && c["at"] == at.as_str()));
            if want.get("remove").and_then(Value::as_bool).unwrap_or(false) {
                continue;
            }
            let kind = text("kind").unwrap_or("column");
            if !CHART_KINDS.contains(&kind) {
                return Err(format!("{kind} is not a chart kind; use column, bar, line or area"));
            }
            let range = text("range").ok_or("each chart needs range, such as A1:C7")?.to_uppercase();
            let (from, to) = range.split_once(':').ok_or_else(|| format!("{range} is not a range such as A1:C7"))?;
            let ((r1, c1), (r2, c2)) = (parse_cell(from).ok_or_else(|| format!("{from} is not a cell address"))?, parse_cell(to).ok_or_else(|| format!("{to} is not a cell address"))?);
            if r2 <= r1 || c2 <= c1 {
                return Err(format!("{range} needs a row of names and a column of categories, and at least one value"));
            }
            let mut chart = json!({ "sheet": sheet, "kind": kind, "range": range, "at": at });
            if let Some(title) = text("title") {
                chart["title"] = json!(title.chars().take(200).collect::<String>());
            }
            charts.push(chart);
        }
        if charts.len() > MAX_CHARTS {
            return Err(format!("a workbook holds at most {MAX_CHARTS} charts"));
        }
        self.set_charts(workbook, &charts)?;
        Ok(charts.into_iter().filter(|c| c["sheet"] == sheet).collect())
    }

    /// Sets cells, each `(row, column, text)`. Refused when the sheet changed since `expect` (its version when read),
    /// so a change made elsewhere is never overwritten. The sheet as it is after.
    pub fn set_cells(&self, workbook: &str, sheet: &str, changes: &[(usize, usize, String)], expect: Option<&str>) -> Res<Value> {
        match self.change_cells(workbook, sheet, changes, expect, false)? {
            Changed::Part(v) | Changed::Whole(v) => Ok(v),
        }
    }

    /// As [`Sheets::set_cells`], but with `part` only what the change reached, when the workbook was as it was left:
    /// `{ workbook, sheet, version, rows, cols, values: [[row, column, shown], ...] }`.
    pub fn change_cells(&self, workbook: &str, sheet: &str, changes: &[(usize, usize, String)], expect: Option<&str>, part: bool) -> Res<Changed> {
        let _turn = crate::saving::turn();
        let (mut held, known) = self.opened(workbook)?;
        let Some(at) = held.files.iter().position(|f| f.0 == sheet) else { return Err("that sheet is not there".into()) };
        if expect.is_some_and(|e| e != held.files[at].2) {
            self.keep(held);
            return Err("changed elsewhere".into());
        }
        self.open_to(workbook, sheet, &mut changes.iter().map(|(r, c, _)| (*r, *c)))?;
        if changes.len() > MAX_WRITE {
            return Err(format!("at most {MAX_WRITE} cells at once"));
        }
        for (r, c, text) in changes {
            if *r >= MAX_ROWS || *c >= MAX_COLS {
                return Err(format!("a sheet has at most {MAX_ROWS} rows and {MAX_COLS} columns"));
            }
            if text.chars().count() > MAX_CELL {
                return Err("that is too much for one cell".into());
            }
        }
        let changes: Vec<(usize, usize, String)> = changes.iter().map(|(r, c, t)| (*r, *c, t.replace("\r\n", "\n"))).collect();
        let reached = held.book.set(sheet, &changes).ok_or("that sheet is not there")?;
        let text = self.store(workbook, sheet, held.book.typed(sheet).unwrap_or_default())?;
        let version = version_of(&text);
        held.files[at] = (sheet.to_owned(), text, version.clone());
        let out = if part && known {
            Ok(Changed::Part(json!({ "workbook": workbook, "sheet": sheet, "version": version, "rows": reached.rows, "cols": reached.cols, "values": reached.values })))
        } else {
            self.as_read(&held, sheet).map(Changed::Whole)
        };
        self.keep(held);
        out
    }

    /// Puts a row (or column) in before `at`, or takes it out. Formulas are not moved with it.
    /// Formulas on every sheet, names, conditional formatting and charts go on pointing at the same cells. When one was
    /// taken out, the answer's `lost` is what can't be told from the cells left; given as `back` when it is put in
    /// again (Undo), that is as it was.
    pub fn shift(&self, workbook: &str, sheet: &str, what: &str, at: usize, insert: bool, back: Option<&Value>) -> Res<Value> {
        let mut rows = self.load(workbook, sheet)?;
        self.unprotected(workbook, sheet)?;
        match (what, insert) {
            ("row", true) if at <= rows.len() => rows.insert(at, Vec::new()),
            ("row", false) if at < rows.len() => {
                rows.remove(at);
            }
            ("column", true) => rows.iter_mut().filter(|r| r.len() > at).for_each(|r| r.insert(at, String::new())),
            ("column", false) => rows.iter_mut().filter(|r| r.len() > at).for_each(|r| {
                r.remove(at);
            }),
            ("row", _) => {}
            _ => return Err("a row or a column".into()),
        }
        let moved = Shift { sheet, rows: what == "row", at, insert };
        let mut lost: Vec<Value> = Vec::new();
        self.each_formula(workbook, Some((sheet, &mut rows)), &mut |on, r, c, text| {
            let now = moved.formula(on, text);
            let then = moved.back().formula(on, &now);
            if !insert && then != text {
                // Where it stands once the row or column is back, and what it says then, if nothing else changes it.
                let (r, c) = if on != sheet { (r, c) } else if moved.rows { (r + usize::from(r >= at), c) } else { (r, c + usize::from(c >= at)) };
                lost.push(json!({ "sheet": on, "row": r, "col": c, "was": text, "then": then }));
            }
            now
        })?;
        trim(&mut rows);
        self.store(workbook, sheet, &rows)?;
        self.shift_styles(workbook, sheet, what, at, insert)?;
        let mut kept = serde_json::Map::new();
        for (part, was) in self.pieces(workbook) {
            let now = pieces_moved(&was, moved);
            let then = pieces_moved(&now, moved.back());
            if !insert && then != was {
                kept.insert(part.to_owned(), json!({ "was": was, "then": then }));
            }
            if now != was {
                self.set_piece(workbook, part, &now)?;
            }
        }
        if let Some(back) = back {
            self.put_back(workbook, back)?;
        }
        let mut read = self.read(workbook, sheet)?;
        if !lost.is_empty() || !kept.is_empty() {
            read["lost"] = json!({ "cells": lost, "pieces": kept });
        }
        Ok(read)
    }

    /// Goes over every formula of a workbook and writes the sheets where `change` makes one another. The sheet in
    /// `open` is changed in place of its file, for whoever is about to write it.
    fn each_formula(&self, workbook: &str, mut open: Option<(&str, &mut Vec<Vec<String>>)>, change: &mut dyn FnMut(&str, usize, usize, &str) -> String) -> Res<()> {
        for on in self.sheets_of(workbook)? {
            let mut go = |rows: &mut Vec<Vec<String>>| {
                let mut any = false;
                for (r, row) in rows.iter_mut().enumerate() {
                    for (c, text) in row.iter_mut().enumerate().filter(|(_, t)| t.starts_with('=')) {
                        let now = change(&on, r, c, text);
                        if now != *text {
                            *text = now;
                            any = true;
                        }
                    }
                }
                any
            };
            match &mut open {
                Some((sheet, rows)) if *sheet == on => {
                    go(rows);
                }
                _ => {
                    let mut rows = self.load(workbook, &on)?;
                    if go(&mut rows) {
                        self.store(workbook, &on, &rows)?;
                    }
                }
            }
        }
        Ok(())
    }

    /// What a workbook keeps that stands at cells: its names, conditional formatting and charts.
    fn pieces(&self, workbook: &str) -> [(&'static str, Vec<Value>); 3] {
        [("names", self.names(workbook)), ("rules", self.rules(workbook)), ("charts", self.charts(workbook))]
    }
    fn set_piece(&self, workbook: &str, part: &str, now: &[Value]) -> Res<()> {
        match part {
            "names" => self.set_names(workbook, now),
            "rules" => self.set_rules(workbook, now),
            _ => self.set_charts(workbook, now),
        }
    }

    /// Undo of a row or column taken out: the references it broke, as [`Sheets::shift`] told them, where they still
    /// stand as it left them.
    fn put_back(&self, workbook: &str, back: &Value) -> Res<()> {
        let mut by_sheet: HashMap<&str, Vec<&Value>> = HashMap::new();
        for cell in back["cells"].as_array().into_iter().flatten() {
            by_sheet.entry(cell["sheet"].as_str().unwrap_or_default()).or_default().push(cell);
        }
        let there = self.sheets_of(workbook)?;
        for (sheet, cells) in by_sheet.into_iter().filter(|(s, _)| there.iter().any(|t| t == s)) {
            let mut rows = self.load(workbook, sheet)?;
            for cell in cells {
                let at = |k: &str| cell[k].as_u64().and_then(|n| usize::try_from(n).ok());
                let (Some(r), Some(c), Some(was)) = (at("row"), at("col"), cell["was"].as_str()) else { continue };
                if let Some(text) = rows.get_mut(r).and_then(|row| row.get_mut(c)).filter(|t| cell["then"] == **t) {
                    was.clone_into(text);
                }
            }
            self.store(workbook, sheet, &rows)?;
        }
        for (part, now) in self.pieces(workbook) {
            let kept = &back["pieces"][part];
            if let Some(was) = kept["was"].as_array().filter(|_| kept["then"] == json!(now)) {
                self.set_piece(workbook, part, was)?;
            }
        }
        Ok(())
    }

    pub fn create_workbook(&self, name: &str) -> Res<Value> {
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let base = file_name_for(name.trim());
        let mut chosen = base.clone();
        let mut n = 2;
        while self.root.join(&chosen).exists() {
            chosen = format!("{base} {n}");
            n += 1;
        }
        fs::create_dir(self.root.join(&chosen)).map_err(|e| e.to_string())?;
        self.store(&chosen, "Sheet 1", &[])?;
        self.set_order(&chosen, &["Sheet 1".to_owned()])?;
        Ok(json!({ "name": chosen, "sheet": "Sheet 1" }))
    }

    /// Gives a workbook another name. Its folder moves whole, so its sheets, charts, looks and comments go with it.
    pub fn rename_workbook(&self, workbook: &str, name: &str) -> Res<Value> {
        let order = self.sheets_of(workbook)?;
        if name.trim().is_empty() {
            return Err("a name is needed".into());
        }
        let name = file_name_for(name.trim());
        // Names differing only in case are one folder on Windows, so they are one name here too; a workbook's own name in
        // another case is not in its way.
        let taken = |e: fs::DirEntry| e.file_name().to_str().is_some_and(|n| n != workbook && n.eq_ignore_ascii_case(&name));
        if fs::read_dir(&self.root).map_err(|e| e.to_string())?.flatten().any(taken) {
            return Err("there is already a workbook with that name".into());
        }
        if name != workbook {
            fs::rename(self.root.join(workbook), self.root.join(&name)).map_err(|e| e.to_string())?;
        }
        Ok(json!({ "name": name, "sheet": order.first() }))
    }

    /// A CSV or tab-separated file's text as a new workbook of one sheet, both named after it, as Excel opens one.
    /// Lists from Excel in much of Europe have semicolons between their cells. What is past Sheets' limits is `cut`.
    pub fn import_csv(&self, name: &str, text: &str) -> Res<Value> {
        let leaf = name.rsplit(['/', '\\']).next().unwrap_or("");
        let stem = leaf.rsplit_once('.').filter(|(_, ext)| ["csv", "tsv"].iter().any(|e| ext.eq_ignore_ascii_case(e))).map_or(leaf, |(s, _)| s).trim();
        let stem = if stem.is_empty() { "Workbook" } else { stem };
        let mut rows = parse_separated(text, separator_of(text));
        let mut cut = rows.len() > MAX_ROWS;
        rows.truncate(MAX_ROWS);
        for row in &mut rows {
            cut |= row.len() > MAX_COLS;
            row.truncate(MAX_COLS);
            for cell in row.iter_mut().filter(|c| c.chars().count() > MAX_CELL) {
                *cell = cell.chars().take(MAX_CELL).collect();
                cut = true;
            }
        }
        while write_csv(&rows).len() > MAX_FILE && !rows.is_empty() {
            rows.truncate(rows.len() * 9 / 10);
            cut = true;
        }
        let made = self.create_workbook(stem)?;
        let workbook = made["name"].as_str().ok_or("the workbook could not be made")?.to_owned();
        self.store(&workbook, "Sheet 1", &rows)?;
        Ok(json!({ "name": workbook, "sheet": "Sheet 1", "sheets": ["Sheet 1"], "cut": cut }))
    }

    /// An Excel file (base64) as a new workbook named after it, each of its sheets a sheet. Sheets past Sheets' own
    /// limits (10,000 rows, 200 columns) keep what fits, and `cut` says so.
    pub fn import_xlsx(&self, name: &str, base64: &str) -> Res<Value> {
        if base64.len() > crate::xlsx::MAX_XLSX / 3 * 4 + 4 {
            return Err("that Excel file is too big (50 MB at most)".into());
        }
        let bytes = crate::notes::from_base64(base64).ok_or("that file could not be read")?;
        let mut opened = crate::xlsx::xlsx_to_sheets(&bytes)?;
        let mut charts_in = std::mem::take(&mut opened.charts).into_iter();
        let mut notes_in = std::mem::take(&mut opened.notes).into_iter();
        let mut merges_in = std::mem::take(&mut opened.merges).into_iter();
        let mut heights_in = std::mem::take(&mut opened.heights).into_iter();
        let mut protected_in = std::mem::take(&mut opened.protected).into_iter();
        let mut notes: Vec<(String, Vec<crate::xlsx::Note>)> = Vec::new();
        let mut charts: Vec<(String, Vec<crate::xlsx::Chart>)> = Vec::new();
        let leaf = name.rsplit(['/', '\\']).next().unwrap_or("");
        let stem = leaf.rsplit_once('.').filter(|(_, ext)| ext.eq_ignore_ascii_case("xlsx") || ext.eq_ignore_ascii_case("xlsm")).map_or(leaf, |(s, _)| s);
        let made = self.create_workbook(if stem.trim().is_empty() { "Workbook" } else { stem })?;
        let workbook = made["name"].as_str().ok_or("the workbook could not be made")?.to_owned();
        let mut cut = opened.cut_short;
        let mut order: Vec<String> = Vec::new();
        let mut styles = serde_json::Map::new();
        let mut views = serde_json::Map::new();
        let mut rules: Vec<(String, Vec<crate::xlsx::Rule>)> = Vec::new();
        let mut renamed: Vec<(String, String)> = Vec::new();
        let defined = std::mem::take(&mut opened.names);
        for ((((((sheet, mut rows), looks), lists), widths), frozen), sheet_rules) in opened.sheets.into_iter().zip(opened.looks).zip(opened.lists).zip(opened.widths).zip(opened.frozen).zip(opened.rules) {
            let charts_here = charts_in.next().unwrap_or_default();
            let notes_here = notes_in.next().unwrap_or_default();
            let merges_here: Vec<String> = merges_in.next().unwrap_or_default().iter().filter(|m| m.1 .0 < MAX_ROWS && m.1 .1 < MAX_COLS).map(crate::xlsx::merge_name).collect();
            let base = file_name_for(sheet.trim());
            let mut chosen = base.clone();
            let mut n = 2;
            while order.iter().any(|s| s.eq_ignore_ascii_case(&chosen)) {
                chosen = format!("{base} {n}");
                n += 1;
            }
            if rows.len() > MAX_ROWS {
                rows.truncate(MAX_ROWS);
                cut = true;
            }
            for row in &mut rows {
                if row.len() > MAX_COLS {
                    row.truncate(MAX_COLS);
                    cut = true;
                }
                for cell in row.iter_mut().filter(|c| c.chars().count() > MAX_CELL) {
                    *cell = cell.chars().take(MAX_CELL).collect();
                    cut = true;
                }
            }
            while write_csv(&rows).len() > MAX_FILE && !rows.is_empty() {
                rows.truncate(rows.len() * 9 / 10);
                cut = true;
            }
            // Excel formats numbers cell by cell, Sheets by column: a column takes the format most of its numbers have.
            let mut formats = serde_json::Map::new();
            for c in 0..rows.iter().map(Vec::len).max().unwrap_or(0).min(MAX_COLS) {
                let numbers = rows.iter().filter(|row| row.get(c).is_some_and(|v| v.starts_with('=') || v.trim().parse::<f64>().is_ok())).count();
                let best = VIEW_FORMATS.iter().map(|f| (looks.iter().filter(|((r, lc), l)| *lc == c && l.num.as_deref() == Some(*f) && rows.get(*r).and_then(|row| row.get(c)).is_some_and(|v| !v.is_empty())).count(), *f)).max_by_key(|(n, _)| *n);
                if let Some((_, f)) = best.filter(|(n, _)| *n > 0 && *n * 2 >= numbers) {
                    formats.insert(c.to_string(), json!(f));
                }
            }
            // Money or a percentage in a column of another kind says so in the cell, and so does another country's
            // money: without this a share among sums would read 0.12, and euros would show as dollars.
            for ((r, c), look) in &looks {
                let Some(num) = look.num.as_deref().filter(|n| formats.get(&c.to_string()).and_then(Value::as_str) != Some(*n)) else { continue };
                if let Some(cell) = rows.get_mut(*r).and_then(|row| row.get_mut(*c)) {
                    if let Some(typed) = crate::xlsx::typed_as(cell, num) {
                        *cell = typed;
                    }
                }
            }
            self.store(&workbook, &chosen, &rows)?;
            // Sheets keeps the look of a cell without its number format, which belongs to the column (below).
            let plain = crate::xlsx::Look::default();
            let mut kept: serde_json::Map<String, Value> = looks.iter().filter(|((r, c), l)| *r < MAX_ROWS && *c < MAX_COLS && (crate::xlsx::Look { num: None, ..(*l).clone() }) != plain).take(MAX_STYLED).map(|((r, c), l)| (cell_name(*r, *c), style_of(l))).collect();
            let mut view = serde_json::Map::new();
            if !formats.is_empty() {
                view.insert("formats".into(), Value::Object(formats));
            }
            let widths: serde_json::Map<String, Value> = widths.iter().filter(|(c, _)| *c < MAX_COLS).map(|(c, px)| (c.to_string(), json!((*px).clamp(44, 640)))).collect();
            if !widths.is_empty() {
                view.insert("widths".into(), Value::Object(widths));
            }
            // A frozen top row is Sheets' header row; a frozen first column is its frozen column.
            if frozen.0 {
                view.insert("header".into(), json!(true));
            }
            if frozen.1 {
                view.insert("freeze".into(), json!(true));
            }
            if protected_in.next().unwrap_or(false) {
                view.insert("protect".into(), json!(true));
            }
            if !merges_here.is_empty() {
                view.insert("merges".into(), json!(merges_here));
            }
            let heights: serde_json::Map<String, Value> = heights_in.next().unwrap_or_default().into_iter().filter(|(r, _)| *r < MAX_ROWS).map(|(r, px)| (r.to_string(), json!(px.clamp(16, 400)))).collect();
            if !heights.is_empty() {
                view.insert("heights".into(), Value::Object(heights));
            }
            if !view.is_empty() {
                views.insert(chosen.clone(), Value::Object(view));
            }
            rules.push((chosen.clone(), sheet_rules));
            charts.push((chosen.clone(), charts_here));
            notes.push((chosen.clone(), notes_here));
            // Excel's list validation comes in as dropdowns, beside the cells' looks.
            for ((r, c), choices) in lists.iter().filter(|((r, c), _)| *r < MAX_ROWS && *c < MAX_COLS) {
                let at = cell_name(*r, *c);
                if kept.len() >= MAX_STYLED && !kept.contains_key(&at) {
                    break;
                }
                let Ok(pick) = clean_style(&json!({ "pick": choices })) else { continue };
                let style = kept.entry(at).or_insert_with(|| json!({}));
                if let (Some(o), Some(p)) = (style.as_object_mut(), pick.get("pick")) {
                    o.insert("pick".into(), p.clone());
                }
            }
            if !kept.is_empty() {
                styles.insert(chosen.clone(), Value::Object(kept));
            }
            renamed.push((sheet.clone(), chosen.clone()));
            order.push(chosen);
        }
        // The empty first sheet a new workbook starts with goes, unless the file had a sheet by that name.
        if !order.iter().any(|s| s == "Sheet 1") {
            let _ = fs::remove_file(self.file(&workbook, "Sheet 1")?);
        }
        self.set_order(&workbook, &order)?;
        self.set_styles(&workbook, &styles)?;
        self.set_views(&workbook, &views)?;
        // Excel's conditional formatting becomes Sheets' rules, each checked as one a person made; one that does not
        // fit (a range outside the sheet, past the most a workbook holds) is left behind.
        for (sheet, sheet_rules) in rules {
            for r in sheet_rules {
                let mut want = json!({ "range": r.range, "when": r.when });
                for (k, v) in [("value", r.value), ("value2", r.value2), ("fill", r.fill), ("ink", r.ink)] {
                    if let Some(v) = v {
                        want[k] = json!(v);
                    }
                }
                let _ = self.change_rules(&workbook, &sheet, &[want]);
            }
        }
        // Excel's defined names that point at one block of a sheet become the workbook's names.
        let asked: Vec<Value> = defined.into_iter().filter_map(|d| {
            let sheet = renamed.iter().find(|(from, _)| from.eq_ignore_ascii_case(&d.sheet))?.1.clone();
            Some(json!({ "name": d.name, "sheet": sheet, "range": d.range }))
        }).collect();
        for want in asked.iter().take(MAX_NAMES) {
            if let Some(sheet) = want["sheet"].as_str() {
                let _ = self.put_names(&workbook, sheet, std::slice::from_ref(want));
            }
        }
        // Its charts that Sheets draws, each checked as one a person made.
        for (sheet, sheet_charts) in charts {
            for c in sheet_charts {
                let mut want = json!({ "at": c.at, "kind": c.kind, "range": c.range });
                if let Some(title) = c.title {
                    want["title"] = json!(title);
                }
                let _ = self.change_charts(&workbook, &sheet, &[want]);
            }
        }
        // Excel's notes become comments on their cells, kept for people (Mobius reads a comment only when asked).
        let comments = crate::comments::Comments::new(&self.workspace);
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
        for (i, (sheet, sheet_notes)) in notes.into_iter().enumerate() {
            if sheet_notes.is_empty() {
                continue;
            }
            let rows = self.load(&workbook, &sheet).unwrap_or_default();
            let threads: Vec<Value> = sheet_notes.into_iter().enumerate().map(|(k, n)| {
                let cell = cell_name(n.at.0, n.at.1);
                let context = rows.get(n.at.0).and_then(|r| r.get(n.at.1)).cloned().unwrap_or_default();
                json!({ "id": format!("xl{}-{}", i + 1, k + 1), "anchor": { "id": cell, "label": cell }, "text": n.text, "context": context.chars().take(4000).collect::<String>(), "by": if n.by.is_empty() { "Excel".to_owned() } else { n.by }, "whenMs": now, "state": "note" })
            }).collect();
            let _ = comments.set("sheets", &format!("{workbook}/{sheet}"), &Value::Array(threads));
        }
        Ok(json!({ "name": workbook, "sheet": order.first().cloned().unwrap_or_default(), "sheets": order, "cut": cut }))
    }

    /// A workbook as an Excel file in the workspace's Exports folder, every sheet with its formulas and their values.
    pub fn export_xlsx(&self, workbook: &str) -> Res<Value> {
        let bytes = self.xlsx_bytes(workbook)?;
        let folder = self.exports_in.as_ref().unwrap_or(&self.workspace).join(crate::notes::EXPORTS);
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let name = crate::notes::write_fresh(&folder, &file_name_for(workbook), "xlsx", &bytes)?;
        Ok(json!({ "workbook": workbook, "saved": format!("{}/{name}", crate::notes::EXPORTS), "name": name }))
    }

    /// The same as a file to hand on, its name and its bytes: nothing is left in Exports.
    pub fn excel_copy(&self, workbook: &str) -> Res<(String, Vec<u8>)> {
        Ok((format!("{}.xlsx", file_name_for(workbook)), self.xlsx_bytes(workbook)?))
    }

    fn xlsx_bytes(&self, workbook: &str) -> Res<Vec<u8>> {
        let (held, _) = self.opened(workbook)?;
        let styles = self.styles(workbook);
        let looks_of = |n: &str| -> Vec<((usize, usize), crate::xlsx::Look)> {
            styles.get(n).and_then(Value::as_object).map(|cells| cells.iter().filter_map(|(at, v)| Some((parse_cell(at)?, look_of(v)))).collect()).unwrap_or_default()
        };
        // Dropdowns go out as Excel's list validation; checkboxes stay TRUE and FALSE.
        let lists_of = |n: &str| -> Vec<((usize, usize), Vec<String>)> {
            styles.get(n).and_then(Value::as_object).map(|cells| cells.iter().filter_map(|(at, v)| Some((parse_cell(at)?, v.get("pick")?.as_array()?.iter().filter_map(|x| x.as_str().map(str::to_owned)).collect()))).collect()).unwrap_or_default()
        };
        let views = self.views(workbook);
        let all_rules = self.rules(workbook);
        let all_charts = self.charts(workbook);
        // Comments on cells go out as Excel's notes (a resolved one is done with and stays behind); Mobius's answer
        // goes under the words it answers.
        let comments = crate::comments::Comments::new(&self.workspace);
        let notes_of = |n: &str| -> Vec<crate::xlsx::Note> {
            let threads = comments.list("sheets", &format!("{workbook}/{n}")).unwrap_or(Value::Null);
            let mut notes: Vec<crate::xlsx::Note> = Vec::new();
            for t in threads.as_array().map(Vec::as_slice).unwrap_or_default() {
                let (Some(at), Some(text)) = (t["anchor"]["id"].as_str().and_then(parse_cell), t["text"].as_str()) else { continue };
                if t["state"] == "resolved" {
                    continue;
                }
                let by = t["by"].as_str().filter(|b| *b != "you").unwrap_or_default();
                let said = match t["reply"].as_str().filter(|r| !r.trim().is_empty()) {
                    Some(reply) => format!("{}\n\nMobius: {}", text.trim(), reply.trim()),
                    None => text.trim().to_owned(),
                };
                // Excel keeps one note a cell: a second comment on the cell joins the first.
                match notes.iter_mut().find(|n| n.at == at) {
                    Some(first) => first.text = format!("{}\n\n{said}", first.text),
                    None => notes.push(crate::xlsx::Note { at, by: by.to_owned(), text: said }),
                }
            }
            notes
        };
        let sheets: Vec<crate::xlsx::Sheet> = held.book.sheets().map(|n| {
            let values = held.book.shown(n);
            let mut looks = looks_of(n);
            let view = views.get(n);
            let columns = |key: &str| -> Vec<(usize, &Value)> { view.and_then(|v| v.get(key)).and_then(Value::as_object).map(|o| o.iter().filter_map(|(c, v)| Some((c.parse().ok()?, v))).collect()).unwrap_or_default() };
            // A column's number format goes on each of its cells that holds a number, beside the cell's own look.
            for (c, format) in columns("formats") {
                let Some(format) = format.as_str().filter(|f| VIEW_FORMATS.contains(f)) else { continue };
                for (r, row) in values.iter().enumerate() {
                    if row.get(c).is_none_or(|v| v.trim().parse::<f64>().is_err()) {
                        continue;
                    }
                    match looks.iter_mut().find(|(at, _)| *at == (r, c)) {
                        Some((_, look)) => look.num = Some(format.to_owned()),
                        None => looks.push(((r, c), crate::xlsx::Look { num: Some(format.to_owned()), ..Default::default() })),
                    }
                }
            }
            let widths = columns("widths").into_iter().filter_map(|(c, w)| Some((c, u32::try_from(w.as_u64()?).ok()?))).collect();
            let on = |key: &str| view.and_then(|v| v.get(key)).and_then(Value::as_bool).unwrap_or(false);
            let text = |r: &Value, k: &str| r.get(k).and_then(Value::as_str).filter(|v| !v.is_empty()).map(str::to_owned);
            let rules = all_rules.iter().filter(|r| r["sheet"] == n).map(|r| crate::xlsx::Rule { range: text(r, "range").unwrap_or_default(), when: text(r, "when").unwrap_or_default(), value: text(r, "value"), value2: text(r, "value2"), fill: text(r, "fill"), ink: text(r, "ink") }).collect();
            let charts = all_charts.iter().filter(|c| c["sheet"] == n).map(|c| crate::xlsx::Chart { kind: text(c, "kind").unwrap_or_default(), range: text(c, "range").unwrap_or_default(), at: text(c, "at").unwrap_or_default(), title: text(c, "title") }).collect();
            let merges = crate::xlsx::apart(view.and_then(|v| v.get("merges")).and_then(Value::as_array).into_iter().flatten().filter_map(|m| crate::xlsx::parse_merge(m.as_str()?)));
            let heights = view.and_then(|v| v.get("heights")).and_then(Value::as_object).map(|o| o.iter().filter_map(|(r, h)| Some((r.parse().ok()?, u32::try_from(h.as_u64()?).ok()?))).collect()).unwrap_or_default();
            crate::xlsx::Sheet { name: n.to_owned(), cells: held.book.typed(n).unwrap_or_default().to_vec(), values, looks, lists: lists_of(n), widths, frozen: (on("header"), on("freeze")), rules, charts, notes: notes_of(n), merges, heights, protected: on("protect") }
        }).collect();
        let defined: Vec<crate::xlsx::DefinedName> = held.named.iter().filter_map(|n| Some(crate::xlsx::DefinedName { name: n["name"].as_str()?.to_owned(), sheet: n["sheet"].as_str()?.to_owned(), range: n["range"].as_str()?.to_owned() })).collect();
        self.keep(held);
        crate::xlsx::named_sheets_to_xlsx(&sheets, workbook, &defined)
    }

    pub fn add_sheet(&self, workbook: &str, name: &str) -> Res<Value> {
        let mut order = self.sheets_of(workbook)?;
        let base = file_name_for(name.trim());
        let mut chosen = base.clone();
        let mut n = 2;
        while order.iter().any(|s| s.eq_ignore_ascii_case(&chosen)) {
            chosen = format!("{base} {n}");
            n += 1;
        }
        self.store(workbook, &chosen, &[])?;
        order.push(chosen.clone());
        self.set_order(workbook, &order)?;
        Ok(json!({ "workbook": workbook, "sheet": chosen }))
    }

    pub fn rename_sheet(&self, workbook: &str, sheet: &str, name: &str) -> Res<Value> {
        let name = file_name_for(name.trim());
        let mut order = self.sheets_of(workbook)?;
        if order.iter().any(|s| s.eq_ignore_ascii_case(&name) && s != sheet) {
            return Err("there is already a sheet with that name".into());
        }
        fs::rename(self.file(workbook, sheet)?, self.file(workbook, &name)?).map_err(|e| e.to_string())?;
        for s in &mut order {
            if s == sheet {
                s.clone_from(&name);
            }
        }
        self.set_order(workbook, &order)?;
        self.each_formula(workbook, None, &mut |_, _, _, text| renamed(text, sheet, &name))?;
        let mut charts = self.charts(workbook);
        if charts.iter().any(|c| c["sheet"] == sheet) {
            for c in &mut charts {
                if c["sheet"] == sheet {
                    c["sheet"] = json!(name);
                }
            }
            self.set_charts(workbook, &charts)?;
        }
        let mut styles = self.styles(workbook);
        if let Some(v) = styles.remove(sheet) {
            styles.insert(name.clone(), v);
            self.set_styles(workbook, &styles)?;
        }
        let mut views = self.views(workbook);
        if let Some(v) = views.remove(sheet) {
            views.insert(name.clone(), v);
            self.set_views(workbook, &views)?;
        }
        let mut rules = self.rules(workbook);
        if rules.iter().any(|c| c["sheet"] == sheet) {
            for c in &mut rules {
                if c["sheet"] == sheet {
                    c["sheet"] = json!(name);
                }
            }
            self.set_rules(workbook, &rules)?;
        }
        let mut names = self.names(workbook);
        if names.iter().any(|c| c["sheet"] == sheet) {
            for c in &mut names {
                if c["sheet"] == sheet {
                    c["sheet"] = json!(name);
                }
            }
            self.set_names(workbook, &names)?;
        }
        Ok(json!({ "workbook": workbook, "sheet": name }))
    }

    /// Copies a sheet, its charts too, into a new tab just after it: "Budget copy", then "Budget copy 2".
    pub fn duplicate_sheet(&self, workbook: &str, sheet: &str) -> Res<Value> {
        let mut order = self.sheets_of(workbook)?;
        let at = order.iter().position(|s| s == sheet).ok_or("that sheet is not there")?;
        let rows = self.load(workbook, sheet)?;
        let base = file_name_for(&format!("{sheet} copy"));
        let mut chosen = base.clone();
        let mut n = 2;
        while order.iter().any(|s| s.eq_ignore_ascii_case(&chosen)) {
            chosen = format!("{base} {n}");
            n += 1;
        }
        self.store(workbook, &chosen, &rows)?;
        order.insert(at + 1, chosen.clone());
        self.set_order(workbook, &order)?;
        let mut charts = self.charts(workbook);
        let copies: Vec<Value> = charts.iter().filter(|c| c["sheet"] == sheet).cloned().map(|mut c| {
            c["sheet"] = json!(chosen);
            c
        }).collect();
        if !copies.is_empty() {
            charts.extend(copies);
            self.set_charts(workbook, &charts)?;
        }
        let mut rules = self.rules(workbook);
        let copies: Vec<Value> = rules.iter().filter(|c| c["sheet"] == sheet).cloned().map(|mut c| {
            c["sheet"] = json!(chosen);
            c
        }).collect();
        if !copies.is_empty() {
            rules.extend(copies);
            self.set_rules(workbook, &rules)?;
        }
        let mut views = self.views(workbook);
        if let Some(v) = views.get(sheet).cloned() {
            views.insert(chosen.clone(), v);
            self.set_views(workbook, &views)?;
        }
        Ok(json!({ "workbook": workbook, "sheet": chosen }))
    }

    /// Moves a tab to place `to` (from 0) among the workbook's sheets; past the end puts it last.
    pub fn move_sheet(&self, workbook: &str, sheet: &str, to: usize) -> Res<Value> {
        let mut order = self.sheets_of(workbook)?;
        let from = order.iter().position(|s| s == sheet).ok_or("that sheet is not there")?;
        let name = order.remove(from);
        order.insert(to.min(order.len()), name);
        self.set_order(workbook, &order)?;
        Ok(json!({ "workbook": workbook, "sheet": sheet, "sheets": order }))
    }

    /// Deletes a sheet, after a checkpoint, so it can be brought back. A workbook keeps at least one.
    pub fn remove_sheet(&self, workbook: &str, sheet: &str) -> Res<Value> {
        let mut order = self.sheets_of(workbook)?;
        if order.len() <= 1 {
            return Err("a workbook keeps at least one sheet".into());
        }
        let _ = self.checkpoints.snapshot(&self.workspace, &format!("before deleting the sheet {workbook}/{sheet}"));
        fs::remove_file(self.file(workbook, sheet)?).map_err(|e| e.to_string())?;
        order.retain(|s| s != sheet);
        self.set_order(workbook, &order)?;
        let mut charts = self.charts(workbook);
        let before = charts.len();
        charts.retain(|c| c["sheet"] != sheet);
        if charts.len() != before {
            self.set_charts(workbook, &charts)?;
        }
        let mut styles = self.styles(workbook);
        if styles.remove(sheet).is_some() {
            self.set_styles(workbook, &styles)?;
        }
        let mut views = self.views(workbook);
        if views.remove(sheet).is_some() {
            self.set_views(workbook, &views)?;
        }
        let mut names = self.names(workbook);
        let before = names.len();
        names.retain(|c| c["sheet"] != sheet);
        if names.len() != before {
            self.set_names(workbook, &names)?;
        }
        let mut rules = self.rules(workbook);
        let before = rules.len();
        rules.retain(|c| c["sheet"] != sheet);
        if rules.len() != before {
            self.set_rules(workbook, &rules)?;
        }
        Ok(json!({ "workbook": workbook, "removed": sheet }))
    }

    /// The agent's tools. A change is checkpointed first, so it can be reviewed and put back.
    pub fn run(&self, tool: &str, args: &Value) -> Res<String> {
        let text = |k: &str| args.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
        let result = match tool {
            "sheets.list" => self.list()?,
            "sheets.read" => {
                let workbook = text("workbook").ok_or("which workbook?")?;
                let sheet = match text("sheet") {
                    Some(s) => s.to_owned(),
                    None => self.sheets_of(workbook)?.into_iter().next().ok_or("that workbook has no sheets")?,
                };
                let got = self.read(workbook, &sheet)?;
                let mut cells = Vec::new();
                let typed = got["cells"].as_array().cloned().unwrap_or_default();
                for (r, row) in typed.iter().enumerate() {
                    for (c, raw) in row.as_array().into_iter().flatten().enumerate() {
                        let raw = raw.as_str().unwrap_or("");
                        if raw.is_empty() {
                            continue;
                        }
                        let value = got["values"][r][c].as_str().unwrap_or("");
                        let mut cell = json!({ "cell": cell_name(r, c), "value": value });
                        if raw.starts_with('=') {
                            cell["formula"] = json!(raw);
                        }
                        cells.push(cell);
                    }
                }
                // Where a new row goes, said outright: a total was once put in row 100 of a table of 13.
                let next = typed.iter().rposition(|row| row.as_array().into_iter().flatten().any(|v| v.as_str().is_some_and(|v| !v.is_empty()))).map_or(1, |r| r + 2);
                json!({ "workbook": workbook, "sheet": sheet, "sheets": got["sheets"], "cells": cells, "next_empty_row": next })
            }
            "sheets.write" => {
                let workbook = file_name_for(text("workbook").ok_or("which workbook?")?);
                let empty = serde_json::Map::new();
                let charts = args.get("charts").and_then(Value::as_array);
                let rules = args.get("rules").and_then(Value::as_array);
                let styles = match args.get("styles") {
                    Some(v) => Some(v.as_object().ok_or("styles is an object of cell or range to style, such as {\"A1:C1\": {\"b\": true}}")?),
                    None => None,
                };
                let cells = match args.get("cells") {
                    Some(c) => c.as_object().ok_or(NO_CELLS)?,
                    None if charts.is_some() || rules.is_some() || styles.is_some() => &empty,
                    None => return Err(NO_CELLS.into()),
                };
                let mut changes = Vec::new();
                for (address, value) in cells {
                    let (r, c) = parse_cell(address).ok_or_else(|| format!("{address} is not a cell address"))?;
                    let value = match value {
                        Value::String(s) => s.clone(),
                        Value::Null => String::new(),
                        other => other.to_string(),
                    };
                    changes.push((r, c, value));
                }
                self.checkpoint(&format!("before the agent changed the workbook {workbook}"));
                if !self.root.join(&workbook).is_dir() {
                    self.create_workbook(&workbook)?;
                }
                let sheets = self.sheets_of(&workbook)?;
                let sheet = match text("sheet") {
                    Some(s) if !sheets.iter().any(|x| x == s) => self.add_sheet(&workbook, s)?["sheet"].as_str().unwrap_or(s).to_owned(),
                    Some(s) => s.to_owned(),
                    None => sheets.into_iter().next().ok_or("that workbook has no sheets")?,
                };
                let mut out = json!({ "workbook": workbook, "sheet": sheet });
                // Charts first: they are checked whole before anything is kept, so a wrong one changes nothing.
                if let Some(charts) = charts {
                    out["charts"] = json!(self.change_charts(&workbook, &sheet, charts)?);
                }
                if let Some(rules) = rules {
                    out["rules"] = json!(self.change_rules(&workbook, &sheet, rules)?);
                }
                if let Some(styles) = styles {
                    out["styles"] = Value::Object(self.change_styles(&workbook, &sheet, styles)?);
                }
                if !changes.is_empty() {
                    let before = self.problems(&workbook, &sheet);
                    let after = self.set_cells(&workbook, &sheet, &changes, None)?;
                    if let Some(said) = crate::sheet_check::after_change(&before, &self.problems(&workbook, &sheet)) {
                        out["check"] = json!(said);
                    }
                    if let Some(said) = over_nothing(&changes, &after["cells"]) {
                        out["empty"] = json!(said);
                    }
                    if let Some(said) = far_below(&changes, &after["cells"]) {
                        out["gap"] = json!(said);
                    }
                    // What the changed cells came to, so the agent can check its formulas.
                    let shown: serde_json::Map<String, Value> = changes.iter().map(|(r, c, _)| (cell_name(*r, *c), after["values"][*r][*c].clone())).collect();
                    out["values"] = Value::Object(shown);
                }
                out
            }
            _ => return Err("unknown tool".into()),
        };
        Ok(result.to_string())
    }

    /// What a careful read of one sheet finds wrong (errors, broken patterns, totals that miss rows).
    pub fn problems(&self, workbook: &str, sheet: &str) -> Vec<crate::sheet_check::Problem> {
        let Ok((held, _)) = self.opened(workbook) else { return Vec::new() };
        let found = held.book.typed(sheet).map(|raw| crate::sheet_check::check(raw, &held.book.shown(sheet)));
        self.keep(held);
        found.unwrap_or_default()
    }

    fn checkpoint(&self, why: &str) {
        let _ = self.checkpoints.snapshot(&self.workspace, why);
    }
}

/// Said to a write with no cells in it, with what one looks like: told only what was missing, a small model sent the
/// same empty call again until it was stopped.
const NO_CELLS: &str = "cells is missing, or is not a list of addresses: give it the address and value of each cell to fill, such as \"cells\": {\"A2\": \"Pens\", \"B2\": \"4\", \"B3\": \"=SUM(B2:B2)\"}. Nothing was written.";

/// What to say when a total just written adds up only empty cells: the rows were left out, as a small model does.
fn over_nothing(changes: &[(usize, usize, String)], cells: &Value) -> Option<String> {
    let mut found: Vec<String> = changes.iter().filter_map(|(r, c, value)| {
        let range = value.trim().strip_prefix('=').and_then(|f| f.trim().split_once('(')).filter(|(name, _)| matches!(name.to_ascii_uppercase().as_str(), "SUM" | "AVERAGE" | "MIN" | "MAX" | "COUNT"))?.1.strip_suffix(')')?;
        let (from, to) = range.split_once(':')?;
        let ((r1, c1), (r2, c2)) = (parse_cell(&from.replace('$', ""))?, parse_cell(&to.replace('$', ""))?);
        let filled = cells.as_array()?.iter().take(r2 + 1).skip(r1).any(|row| row.as_array().is_some_and(|row| row.iter().take(c2 + 1).skip(c1).any(|v| v.as_str().is_some_and(|v| !v.trim().is_empty()))));
        (!filled).then(|| format!("{} counts {range}, and those cells are all empty", cell_name(*r, *c)))
    }).collect();
    found.truncate(3);
    (!found.is_empty()).then(|| format!("{}; if they should hold something, or the range is wrong, put it right now", found.join("; ")))
}

/// What to say when a change filled a row with more than five empty rows between it and what the sheet already held: a
/// total meant for the bottom of a table, far below it. Nothing for a sheet that was empty.
fn far_below(changes: &[(usize, usize, String)], cells: &Value) -> Option<String> {
    let filled = |ours: bool| {
        cells.as_array().into_iter().flatten().enumerate().filter(move |(r, row)| {
            row.as_array().into_iter().flatten().enumerate().any(|(c, v)| v.as_str().is_some_and(|v| !v.is_empty()) && changes.iter().any(|(cr, cc, _)| cr == r && *cc == c) == ours)
        })
    };
    let top = filled(true).map(|(r, _)| r).next()?;
    let above = filled(false).map(|(r, _)| r).last()?;
    let empty = top.checked_sub(above + 1)?;
    (empty > 5).then(|| format!("row {} is {empty} empty rows below the last filled row, {}; if it belongs to that table, write it in row {} and clear it here, now", top + 1, above + 1, above + 2))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Sheets) {
        let dir = tempfile::tempdir().unwrap();
        let s = Sheets::new(dir.path().join("workspace"), dir.path().join("checkpoints"));
        (dir, s)
    }

    #[test]
    fn the_agent_styles_cells_and_ranges_keeping_what_it_leaves_out() {
        let (_d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Month", "B1": "Spend", "A2": "Jan", "B2": "10" } })).unwrap();
        s.set_sheet_styles("Trip", "Sheet 1", &json!({ "A1": { "fill": "yellow" }, "B2": { "ink": "red", "i": true } })).unwrap();
        let wrote: Value = serde_json::from_str(&s.run("sheets.write", &json!({ "workbook": "Trip", "styles": { "a1:b1": { "b": true, "border": "lbb" }, "B2": { "ink": "", "align": "right" } } })).unwrap()).unwrap();
        let want = json!({ "A1": { "b": true, "fill": "yellow", "border": "bl" }, "B1": { "b": true, "border": "bl" }, "B2": { "i": true, "align": "right" } });
        assert_eq!(wrote["styles"], want);
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["styles"], want);
        s.run("sheets.write", &json!({ "workbook": "Trip", "styles": { "A1": { "plain": true, "u": true }, "B1": { "b": false, "border": "" } } })).unwrap();
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["styles"], json!({ "A1": { "u": true }, "B2": { "i": true, "align": "right" } }));
        // A wrong entry anywhere changes nothing.
        for bad in [json!({ "A1": { "fill": "plaid" } }), json!({ "B2:A1": { "b": true } }), json!({ "A1": { "font": null } }), json!({ "A1:A20000": { "b": true } }), json!({ "A1": "bold" }), json!({ "A1": { "plain": "yes" } }), json!({ "A1": { "border": "x" } })] {
            assert!(s.run("sheets.write", &json!({ "workbook": "Trip", "styles": bad.clone(), "cells": { "C1": "x" } })).is_err(), "{bad}");
        }
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["styles"], json!({ "A1": { "u": true }, "B2": { "i": true, "align": "right" } }));
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["cells"][0].as_array().map(Vec::len), Some(2));
    }

    #[test]
    fn dropdowns_and_checkboxes_are_cell_styles_one_at_a_time() {
        let (_d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Plan", "cells": { "A1": "Task", "B1": "Status", "C1": "Done" } })).unwrap();
        let wrote: Value = serde_json::from_str(&s.run("sheets.write", &json!({ "workbook": "Plan", "styles": { "B2:B3": { "pick": [" To do", "Done", "Done", ""] }, "C2": { "check": true } } })).unwrap()).unwrap();
        assert_eq!(wrote["styles"], json!({ "B2": { "pick": ["To do", "Done"] }, "B3": { "pick": ["To do", "Done"] }, "C2": { "check": true } }));
        // One takes the other's place; [] and false take them away.
        s.run("sheets.write", &json!({ "workbook": "Plan", "styles": { "B3": { "check": true }, "C2": { "pick": ["Yes"] } } })).unwrap();
        assert_eq!(s.read("Plan", "Sheet 1").unwrap()["styles"], json!({ "B2": { "pick": ["To do", "Done"] }, "B3": { "check": true }, "C2": { "pick": ["Yes"] } }));
        s.run("sheets.write", &json!({ "workbook": "Plan", "styles": { "B2": { "pick": [] }, "B3": { "check": false } } })).unwrap();
        assert_eq!(s.read("Plan", "Sheet 1").unwrap()["styles"], json!({ "C2": { "pick": ["Yes"] } }));
        for bad in [json!({ "A1": { "pick": "Yes" } }), json!({ "A1": { "pick": [1] } }), json!({ "A1": { "pick": ["a"], "check": true } }), json!({ "A1": { "check": "yes" } })] {
            assert!(s.run("sheets.write", &json!({ "workbook": "Plan", "styles": bad.clone() })).is_err(), "{bad}");
        }
        assert!(s.set_sheet_styles("Plan", "Sheet 1", &json!({ "A1": { "pick": (0..60).map(|i| format!("c{i}")).collect::<Vec<_>>() } })).is_err());
    }

    #[test]
    fn a_list_from_elsewhere_opens_as_a_workbook_whatever_stands_between_its_cells() {
        let (_d, s) = store();
        for (name, text, workbook) in [("list.csv", "\u{feff}Item,Price\r\n\"Bracket, steel\",12\r\n", "list"), ("prix.csv", "Item;Price\n\"Bracket, steel\";12\n", "prix"), ("../tab.tsv", "Item\tPrice\nBracket, steel\t12\n", "tab"), ("list.csv", "Item,Price\n\"Bracket, steel\",12", "list 2")] {
            let made = s.import_csv(name, text).unwrap();
            assert_eq!((made["name"].as_str(), made["cut"].as_bool()), (Some(workbook), Some(false)));
            assert_eq!(s.load(workbook, "Sheet 1").unwrap(), vec![vec!["Item", "Price"], vec!["Bracket, steel", "12"]], "{name}");
        }
        let long = "a\n".repeat(MAX_ROWS + 5);
        assert_eq!(s.import_csv("long.csv", &long).unwrap()["cut"], true);
    }

    #[test]
    fn named_cells_work_in_formulas_follow_their_sheet_and_go_through_excel() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Loan", "cells": { "A1": "Rate", "B1": "6%", "A2": "Cost", "B2": "100", "B3": "250", "C1": "=SUM(Costs)*(1+rate)" } })).unwrap();
        assert_eq!(s.read("Loan", "Sheet 1").unwrap()["values"][0][2], "#NAME?");
        let read = s.change_names("Loan", "Sheet 1", &[json!({ "name": "Rate", "range": "$b$1" }), json!({ "name": "Costs", "range": "B2:B3" })]).unwrap();
        assert_eq!(read["values"][0][2], "371");
        assert_eq!(read["names"], json!([{ "name": "Costs", "sheet": "Sheet 1", "range": "B2:B3" }, { "name": "Rate", "sheet": "Sheet 1", "range": "B1" }]));
        // A name points somewhere else; a cell's name, a bad block or a missing sheet is refused.
        assert_eq!(s.change_names("Loan", "Sheet 1", &[json!({ "name": "rate", "range": "B2" })]).unwrap()["values"][0][2], "35350");
        for bad in [json!({ "name": "B2", "range": "B1" }), json!({ "name": "Two words", "range": "B1" }), json!({ "name": "Ok", "range": "B1:" }), json!({ "name": "Ok", "sheet": "Nope", "range": "B1" })] {
            assert!(s.change_names("Loan", "Sheet 1", &[bad.clone()]).is_err(), "{bad}");
        }
        // Through Excel as defined names, and back.
        let saved = s.export_xlsx("Loan").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Loan again.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        let back = s.read(made["name"].as_str().unwrap(), "Sheet 1").unwrap();
        assert_eq!(back["names"], json!([{ "name": "Costs", "sheet": "Sheet 1", "range": "B2:B3" }, { "name": "rate", "sheet": "Sheet 1", "range": "B2" }]));
        assert_eq!(back["values"][0][2], "35350");
        // Renaming the sheet takes its names along; removing it takes them away.
        s.add_sheet("Loan", "Other").unwrap();
        s.rename_sheet("Loan", "Sheet 1", "Money").unwrap();
        assert_eq!(s.names("Loan")[0]["sheet"], "Money");
        s.remove_sheet("Loan", "Money").unwrap();
        assert!(s.names("Loan").is_empty());
        let removed = s.change_names("Loan", "Other", &[json!({ "name": "Gone", "range": "A1" })]).unwrap();
        assert_eq!(removed["names"].as_array().unwrap().len(), 1);
        assert!(s.change_names("Loan", "Other", &[json!({ "name": "gone", "remove": true })]).unwrap()["names"].as_array().unwrap().is_empty());
    }

    #[test]
    fn formulas_names_rules_and_charts_follow_a_row_a_column_and_a_new_name() {
        let (_d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "sheet": "Costs", "cells": { "A1": "Item", "B1": "Cost", "A2": "Hotel", "B2": "10", "A3": "Lunch", "B3": "4", "A4": "Taxi", "B4": "6", "A5": "Total", "B5": "=SUM(B2:B4)", "C2": "=B2*Rate" },
            "charts": [{ "kind": "column", "range": "A1:B4", "at": "D2" }], "rules": [{ "range": "B2:B4", "when": "gt", "value": "5", "fill": "red" }] })).unwrap();
        s.run("sheets.write", &json!({ "workbook": "Trip", "sheet": "Sum", "cells": { "A1": "=Costs!B5", "A2": "=Costs!B3+1", "A3": "2" } })).unwrap();
        s.change_names("Trip", "Sum", &[json!({ "name": "Rate", "range": "A3" }), json!({ "name": "Meals", "sheet": "Costs", "range": "B3" })]).unwrap();
        let all = || (s.load("Trip", "Costs").unwrap(), s.load("Trip", "Sum").unwrap(), json!([s.names("Trip"), s.rules("Trip"), s.charts("Trip")]));
        let was = all();
        // A row in: everything points where it did, and works out to the same.
        let got = s.shift("Trip", "Costs", "row", 2, true, None).unwrap();
        assert_eq!((got["cells"][5][1].clone(), got["values"][5][1].clone(), got.get("lost")), (json!("=SUM(B2:B5)"), json!("20"), None));
        assert_eq!(s.read("Trip", "Sum").unwrap()["cells"], json!([["=Costs!B6"], ["=Costs!B4+1"], ["2"]]));
        assert_eq!((s.charts("Trip")[0]["range"].clone(), s.rules("Trip")[0]["range"].clone()), (json!("A1:B5"), json!("B2:B5")));
        s.shift("Trip", "Costs", "row", 2, false, None).unwrap();
        assert_eq!(all(), was);
        // Lunch goes: what looked at it says so, and Undo has every formula and name again.
        let got = s.shift("Trip", "Costs", "row", 2, false, None).unwrap();
        assert_eq!(got["values"][3][1], "16");
        let sum = s.read("Trip", "Sum").unwrap();
        assert_eq!((sum["values"][0][0].clone(), sum["cells"][1][0].clone(), sum["values"][1][0].clone()), (json!("16"), json!("=#REF!+1"), json!("#REF!")));
        assert_eq!(s.names("Trip").len(), 1);
        s.shift("Trip", "Costs", "row", 2, true, Some(&got["lost"])).unwrap();
        s.set_cells("Trip", "Costs", &[(2, 0, "Lunch".into()), (2, 1, "4".into())], None).unwrap();
        assert_eq!(all(), was);
        // The last row of a sum taken out and put back is in it again; a formula changed meanwhile keeps its change.
        let got = s.shift("Trip", "Costs", "row", 3, false, None).unwrap();
        s.set_cells("Trip", "Sum", &[(1, 0, "=1".into())], None).unwrap();
        s.shift("Trip", "Costs", "row", 3, true, Some(&got["lost"])).unwrap();
        assert_eq!(s.load("Trip", "Costs").unwrap()[4][1], "=SUM(B2:B4)");
        assert_eq!(s.load("Trip", "Sum").unwrap()[1][0], "=1");
        s.shift("Trip", "Costs", "column", 0, true, None).unwrap();
        assert_eq!(s.load("Trip", "Sum").unwrap()[0][0], "=Costs!C5");
        s.rename_sheet("Trip", "Costs", "What we spent").unwrap();
        assert_eq!(s.load("Trip", "Sum").unwrap()[0][0], "='What we spent'!C5");
    }

    #[test]
    fn dropdowns_go_out_to_excel_and_come_back_in() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Plan", "cells": { "A1": "Status", "A2": "Booked" }, "styles": { "A2:A3": { "pick": ["Booked", "Waiting"], "b": true }, "B2": { "check": true } } })).unwrap();
        let saved = s.export_xlsx("Plan").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Plan again.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        let styles = s.read(made["name"].as_str().unwrap(), "Sheet 1").unwrap()["styles"].clone();
        assert_eq!(styles["A2"], json!({ "b": true, "pick": ["Booked", "Waiting"] }));
        assert_eq!(styles["A3"]["pick"], json!(["Booked", "Waiting"]));
        // Excel has no checkbox to go with: the box is left behind, its value kept.
        assert!(styles.get("B2").is_none());
    }

    #[test]
    fn money_shares_and_dates_mixed_in_a_column_come_back_from_excel_as_they_were() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Hotel", "B1": "€1,200.50", "A2": "Deposit", "B2": "12%", "A3": "Due", "B3": "2026-12-06", "A4": "Nights", "B4": "3", "A5": "Zip", "B5": "01234" } })).unwrap();
        let saved = s.export_xlsx("Trip").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Trip copy.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        let (name, sheet) = (made["name"].as_str().unwrap(), "Sheet 1");
        assert_eq!(s.load(name, sheet).unwrap(), s.load("Trip", sheet).unwrap());
    }

    #[test]
    fn cell_styles_go_out_to_excel_and_come_back_in() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Month", "B1": "Spend", "A2": "Jan", "B2": "10" } })).unwrap();
        let looks = json!({ "A1": { "b": true, "fill": "yellow" }, "B2": { "align": "right", "ink": "red", "i": true }, "D5": { "fill": "teal", "border": "trbl" } });
        s.set_sheet_styles("Trip", "Sheet 1", &looks).unwrap();
        let saved = s.export_xlsx("Trip").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Trip copy.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        let name = made["name"].as_str().unwrap();
        assert_eq!(s.styles(name).get("Sheet 1"), Some(&looks));
        assert_eq!(s.read(name, "Sheet 1").unwrap()["styles"], looks);
    }

    #[test]
    fn conditional_formatting_goes_out_to_excel_and_comes_back_as_rules() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Item", "B1": "Cost", "A2": "Hotel", "B2": "320" } })).unwrap();
        s.set_sheet_rules("Trip", "Sheet 1", &[json!({ "range": "B2:B20", "when": "gt", "value": "300", "fill": "red", "ink": "red" }), json!({ "range": "A2:A20", "when": "contains", "value": "otel", "fill": "yellow" }), json!({ "range": "B2:B20", "when": "scale", "fill": "blue" })]).unwrap();
        let before = s.read("Trip", "Sheet 1").unwrap()["rules"].clone();
        assert_eq!(before.as_array().map(Vec::len), Some(3));
        let saved = s.export_xlsx("Trip").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Trip copy.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        assert_eq!(s.read(made["name"].as_str().unwrap(), "Sheet 1").unwrap()["rules"], before);
    }

    #[test]
    fn charts_go_out_to_excel_and_come_back_in() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Day", "B1": "Cost", "C1": "Plan", "A2": "Mon", "B2": "320", "C2": "300", "A3": "Tue", "B3": "=B2/2", "C3": "200" } })).unwrap();
        s.set_sheet_charts("Trip", "Sheet 1", &[json!({ "at": "E2", "kind": "line", "range": "A1:C3", "title": "Cost against plan" }), json!({ "at": "E20", "kind": "column", "range": "A1:B3" })]).unwrap();
        let before = s.read("Trip", "Sheet 1").unwrap()["charts"].clone();
        assert_eq!(before.as_array().map(Vec::len), Some(2));
        let saved = s.export_xlsx("Trip").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Trip copy.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        assert_eq!(s.read(made["name"].as_str().unwrap(), "Sheet 1").unwrap()["charts"], before);
    }

    #[test]
    fn comments_on_cells_go_to_excel_as_notes_and_come_back_as_comments() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Item", "B1": "Cost", "A2": "Hotel", "B2": "320" } })).unwrap();
        let comments = crate::comments::Comments::new(d.path().join("workspace"));
        comments.set("sheets", "Trip/Sheet 1", &json!([
            { "id": "c1", "anchor": { "id": "B2", "label": "B2" }, "text": "Is this for two nights?\nAsk <Ana> & Ben.", "context": "320", "by": "Priya", "whenMs": 5, "state": "note" },
            { "id": "c2", "anchor": { "id": "B2", "label": "B2" }, "text": "Check the rate", "state": "sent", "reply": "It is the weekend rate." },
            { "id": "c3", "anchor": { "id": "A2", "label": "A2" }, "text": "Done with", "state": "resolved" },
            { "id": "c4", "anchor": { "id": "A1", "label": "A1" }, "text": "Rename this column", "state": "open" },
        ])).unwrap();
        let saved = s.export_xlsx("Trip").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        // In the file: a comments part with its writers, and the boxes Excel draws notes in.
        let opened = crate::xlsx::xlsx_to_sheets(&bytes).unwrap();
        let note = |at, by: &str, text: &str| crate::xlsx::Note { at, by: by.into(), text: text.into() };
        assert_eq!(opened.notes, vec![vec![note((1, 1), "Priya", "Is this for two nights?\nAsk <Ana> & Ben.\n\nCheck the rate\n\nMobius: It is the weekend rate."), note((0, 0), "", "Rename this column")]]);
        let text = String::from_utf8_lossy(&bytes).into_owned();
        assert!(text.contains("xl/comments1.xml") && text.contains("xl/drawings/vmlDrawing1.vml"));
        // Back in Sheets: comments on the same cells, kept for people, with what the cell holds.
        let made = s.import_xlsx("Trip copy.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        let back = comments.list("sheets", &format!("{}/Sheet 1", made["name"].as_str().unwrap())).unwrap();
        let got: Vec<(&str, &str, &str, &str, &str)> = back.as_array().unwrap().iter().map(|t| (t["anchor"]["id"].as_str().unwrap(), t["by"].as_str().unwrap(), t["state"].as_str().unwrap(), t["context"].as_str().unwrap(), t["text"].as_str().unwrap())).collect();
        assert_eq!(got, vec![("B2", "Priya", "note", "320", "Is this for two nights?\nAsk <Ana> & Ben.\n\nCheck the rate\n\nMobius: It is the weekend rate."), ("A1", "Excel", "note", "Item", "Rename this column")]);
    }

    #[test]
    fn a_sheets_view_is_kept_with_the_workbook_and_goes_to_excel_and_back() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Item", "B1": "Cost", "C1": "Share", "A2": "Hotel", "B2": "320", "C2": "0.4", "A3": "Flights", "B3": "=B2*1.5", "C3": "0.6" } })).unwrap();
        // Checked whole: known fields only, Automatic and an unfrozen column are simply not kept, widths stay in range.
        let got = s.set_sheet_view("Trip", "Sheet 1", &json!({ "formats": { "1": "currency", "2": "percent", "0": "auto" }, "widths": { "0": 180.4, "1": 9000 }, "header": true, "freeze": false })).unwrap();
        let view = json!({ "formats": { "1": "currency", "2": "percent" }, "widths": { "0": 180, "1": 640 }, "header": true });
        assert_eq!(got["view"], view);
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["view"], view);
        for bad in [json!({ "formats": { "1": "money" } }), json!({ "formats": { "x": "number" } }), json!({ "widths": { "1": "wide" } }), json!({ "zoom": 2 }), json!({ "header": "yes" }), json!([1])] {
            assert!(s.set_sheet_view("Trip", "Sheet 1", &bad).is_err(), "{bad}");
        }
        assert!(s.set_sheet_view("Trip", "Nope", &view).is_err());
        // To Excel and back: the columns' formats (from their cells), the widths, and the header as a frozen top row.
        let saved = s.export_xlsx("Trip").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Trip copy.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        let name = made["name"].as_str().unwrap().to_owned();
        assert_eq!(s.read(&name, "Sheet 1").unwrap()["view"], view);
        // A number format alone leaves no cell style behind.
        assert!(s.styles(&name).is_empty());
        // The view follows its sheet when it is renamed or copied, and goes with it; an empty view leaves no file.
        s.rename_sheet("Trip", "Sheet 1", "Costs").unwrap();
        assert_eq!(s.read("Trip", "Costs").unwrap()["view"], view);
        let copy = s.duplicate_sheet("Trip", "Costs").unwrap()["sheet"].as_str().unwrap().to_owned();
        assert_eq!(s.read("Trip", &copy).unwrap()["view"], view);
        s.remove_sheet("Trip", &copy).unwrap();
        assert!(!s.views("Trip").contains_key(&copy));
        // Merged blocks: kept as written, one that overlaps an earlier block left out, and through Excel and back.
        let got = s.set_sheet_view("Trip", "Costs", &json!({ "merges": ["A1:C1", "b1:b2", "$C$3:A2"], "heights": { "0": 44.4, "6": 1000 } })).unwrap();
        assert_eq!(got["view"], json!({ "merges": ["A1:C1", "A2:C3"], "heights": { "0": 44, "6": 400 } }));
        assert!(s.set_sheet_view("Trip", "Costs", &json!({ "heights": { "x": 30 } })).is_err());
        for bad in [json!({ "merges": ["A1"] }), json!({ "merges": "A1:B1" }), json!({ "merges": ["A1:ZZZZ1"] })] {
            assert!(s.set_sheet_view("Trip", "Costs", &bad).is_err(), "{bad}");
        }
        let saved = s.export_xlsx("Trip").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Trip merged.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        let back = s.read(made["name"].as_str().unwrap(), "Costs").unwrap();
        assert_eq!((&back["view"]["merges"], &back["view"]["heights"]), (&json!(["A1:C1", "A2:C3"]), &json!({ "0": 44, "6": 400 })));
        s.set_sheet_view("Trip", "Costs", &json!({})).unwrap();
        assert!(!s.folder("Trip").unwrap().join(VIEW).exists());
        assert!(s.read("Trip", "Costs").unwrap().get("view").is_none());
    }

    #[test]
    fn a_protected_sheet_refuses_changes_to_its_cells_and_goes_through_excel() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Month", "B1": "Spend", "A2": "Jan", "B2": "10" } })).unwrap();
        assert_eq!(s.set_sheet_view("Trip", "Sheet 1", &json!({ "protect": true, "freeze": true })).unwrap()["view"], json!({ "protect": true, "freeze": true }));
        assert!(s.is_protected("Trip", "Sheet 1"));
        let said = s.set_cells("Trip", "Sheet 1", &[(1, 1, "20".into())], None).unwrap_err();
        assert!(said.contains("protected"), "{said}");
        assert!(s.shift("Trip", "Sheet 1", "row", 0, true, None).is_err());
        assert!(s.set_sheet_styles("Trip", "Sheet 1", &json!({ "A1": { "b": true } })).is_err());
        assert!(s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "B2": "30" } })).is_err());
        assert!(s.run("sheets.write", &json!({ "workbook": "Trip", "styles": { "A1": { "b": true } } })).is_err());
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["cells"][1][1], "10");
        // Through Excel and back it stays protected.
        let saved = s.export_xlsx("Trip").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Trip locked.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        let name = made["name"].as_str().unwrap().to_owned();
        assert!(s.is_protected(&name, "Sheet 1"));
        assert_eq!(s.read(&name, "Sheet 1").unwrap()["cells"][1][1], "10");
        // Unprotected, it takes changes again.
        s.set_sheet_view("Trip", "Sheet 1", &json!({ "protect": false })).unwrap();
        s.set_cells("Trip", "Sheet 1", &[(1, 1, "20".into())], None).unwrap();
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["cells"][1][1], "20");
    }

    #[test]
    fn cells_left_open_on_a_protected_sheet_still_change_and_go_through_excel() {
        let (d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Month", "B1": "Spend", "A2": "Jan", "B2": "10" }, "styles": { "B2:B3": { "open": true } } })).unwrap();
        s.set_sheet_view("Trip", "Sheet 1", &json!({ "protect": true })).unwrap();
        // The person, and Mobius, can fill those in, and nothing beside them; one write is all or nothing.
        s.set_cells("Trip", "Sheet 1", &[(1, 1, "20".into())], None).unwrap();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "B3": "30" } })).unwrap();
        let said = s.set_cells("Trip", "Sheet 1", &[(1, 1, "40".into()), (1, 0, "Feb".into())], None).unwrap_err();
        assert!(said.contains("A2"), "{said}");
        assert!(s.run("sheets.write", &json!({ "workbook": "Trip", "styles": { "A2": { "open": true } } })).is_err(), "what is open cannot be widened while it is protected");
        assert!(s.shift("Trip", "Sheet 1", "row", 0, true, None).is_err());
        let now = s.read("Trip", "Sheet 1").unwrap();
        assert_eq!((&now["cells"][1], &now["cells"][2][1]), (&json!(["Jan", "20"]), &json!("30")));
        // Excel keeps the same cells unlocked, an empty one too.
        s.set_cells("Trip", "Sheet 1", &[(2, 1, String::new())], None).unwrap();
        let saved = s.export_xlsx("Trip").unwrap();
        let bytes = fs::read(d.path().join("workspace").join(saved["saved"].as_str().unwrap())).unwrap();
        let made = s.import_xlsx("Trip open.xlsx", &crate::photos::base64_encode(&bytes)).unwrap();
        let name = made["name"].as_str().unwrap();
        assert_eq!(s.read(name, "Sheet 1").unwrap()["styles"], json!({ "B2": { "open": true }, "B3": { "open": true } }));
        s.set_cells(name, "Sheet 1", &[(2, 1, "5".into())], None).unwrap();
        assert!(s.set_cells(name, "Sheet 1", &[(0, 0, "x".into())], None).is_err());
    }

    #[test]
    fn cell_styles_are_kept_per_sheet_checked_whole_and_move_with_rows_columns_and_the_sheet() {
        let (_d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Month", "B1": "Spend", "A2": "Jan", "B2": "10" } })).unwrap();
        let got = s.set_sheet_styles("Trip", "Sheet 1", &json!({ "a1": { "b": true, "fill": "yellow" }, "B2": { "i": false, "align": "right", "ink": "red" }, "C3": { "u": false } })).unwrap();
        assert_eq!(got["styles"], json!({ "A1": { "b": true, "fill": "yellow" }, "B2": { "align": "right", "ink": "red" } }));
        for bad in [json!({ "A1": { "b": "yes" } }), json!({ "A1": { "fill": "plaid" } }), json!({ "A1": { "align": "justify" } }), json!({ "A1": { "font": "Arial" } }), json!({ "nope": { "b": true } }), json!([1])] {
            assert!(s.set_sheet_styles("Trip", "Sheet 1", &bad).is_err(), "{bad}");
        }
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["styles"]["A1"]["b"], true);
        // A row put in above moves them down; a column taken out takes its styles with it.
        let got = s.shift("Trip", "Sheet 1", "row", 0, true, None).unwrap();
        assert_eq!(got["styles"], json!({ "A2": { "b": true, "fill": "yellow" }, "B3": { "align": "right", "ink": "red" } }));
        let got = s.shift("Trip", "Sheet 1", "column", 0, false, None).unwrap();
        assert_eq!(got["styles"], json!({ "A3": { "align": "right", "ink": "red" } }));
        // Renamed with the sheet, and gone with it.
        s.run("sheets.write", &json!({ "workbook": "Trip", "sheet": "Other", "cells": { "A1": "x" } })).unwrap();
        s.rename_sheet("Trip", "Sheet 1", "Costs").unwrap();
        assert_eq!(s.read("Trip", "Costs").unwrap()["styles"]["A3"]["ink"], "red");
        s.remove_sheet("Trip", "Costs").unwrap();
        assert!(s.styles("Trip").is_empty());
        // Nothing styled leaves no file.
        s.set_sheet_styles("Trip", "Other", &json!({})).unwrap();
        assert!(!s.folder("Trip").unwrap().join(STYLES).exists());
    }

    #[test]
    fn charts_are_set_by_where_they_sit_moved_with_their_sheet_and_checked_before_anything_is_kept() {
        let (_d, s) = store();
        let wrote: Value = serde_json::from_str(&s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Month", "B1": "Spend", "A2": "Jan", "B2": "10", "A3": "Feb", "B3": "12" },
            "charts": [{ "kind": "line", "range": "a1:b3", "title": "Spend by month", "at": "d2" }] })).unwrap()).unwrap();
        assert_eq!(wrote["charts"], json!([{ "sheet": "Sheet 1", "kind": "line", "range": "A1:B3", "at": "D2", "title": "Spend by month" }]));
        assert_eq!(wrote["values"]["B3"], "12");
        // Read back with the sheet; another at the same cell replaces it; charts alone need no cells.
        s.run("sheets.write", &json!({ "workbook": "Trip", "charts": [{ "range": "A1:B3", "at": "D2" }] })).unwrap();
        let read = s.read("Trip", "Sheet 1").unwrap();
        assert_eq!(read["charts"], json!([{ "sheet": "Sheet 1", "kind": "column", "range": "A1:B3", "at": "D2" }]));
        // Conditional formatting: added with an id, replaced by it, kept per sheet, checked whole.
        let wrote: Value = serde_json::from_str(&s.run("sheets.write", &json!({ "workbook": "Trip", "rules": [
            { "range": "b2:b3", "when": "gt", "value": 100, "fill": "red" },
            { "range": "B2:B3", "when": "scale" } ] })).unwrap()).unwrap();
        assert_eq!(wrote["rules"], json!([
            { "sheet": "Sheet 1", "id": "r1", "range": "B2:B3", "when": "gt", "value": "100", "fill": "red" },
            { "sheet": "Sheet 1", "id": "r2", "range": "B2:B3", "when": "scale", "fill": "green" } ]));
        s.set_sheet_rules("Trip", "Sheet 1", &[json!({ "id": "r1", "range": "B2", "when": "contains", "value": "Hotel", "fill": "yellow", "ink": "ink" }), json!({ "id": "r2", "remove": true })]).unwrap();
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["rules"], json!([{ "sheet": "Sheet 1", "id": "r1", "range": "B2", "when": "contains", "value": "Hotel", "fill": "yellow", "ink": "ink" }]));
        for bad in [json!({ "range": "B2", "when": "gt" }), json!({ "range": "B2", "when": "soon" }), json!({ "range": "B2", "when": "blank", "fill": "plaid" }), json!({ "range": "C3:B2", "when": "blank" }), json!({ "range": "B2", "when": "between", "value": 1 })] {
            assert!(s.set_sheet_rules("Trip", "Sheet 1", &[bad.clone()]).is_err(), "{bad}");
        }
        assert_eq!(s.rules("Trip").len(), 1);
        // A wrong chart changes nothing, cells included.
        for bad in [json!({ "range": "A1:B3" }), json!({ "kind": "pie", "range": "A1:B3", "at": "D9" }), json!({ "range": "A1:A3", "at": "D9" }), json!({ "range": "B3", "at": "D9" })] {
            assert!(s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "B2": "99" }, "charts": [bad] })).is_err());
        }
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["values"][1][1], "10");
        // Renaming the sheet carries its charts; removing them leaves no file.
        s.add_sheet("Trip", "Notes").unwrap();
        s.rename_sheet("Trip", "Sheet 1", "Spend").unwrap();
        assert_eq!(s.read("Trip", "Spend").unwrap()["charts"].as_array().unwrap().len(), 1);
        assert_eq!(s.read("Trip", "Notes").unwrap()["charts"], json!([]));
        s.run("sheets.write", &json!({ "workbook": "Trip", "sheet": "Spend", "charts": [{ "at": "D2", "remove": true }] })).unwrap();
        assert!(!s.root.join("Trip").join(CHARTS).exists());
        assert!(s.run("sheets.write", &json!({ "workbook": "Trip" })).is_err());
    }

    #[test]
    fn the_person_adds_changes_and_removes_a_chart_and_gets_the_sheet_back() {
        let (_d, s) = store();
        s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Month", "B1": "Spend", "A2": "Jan", "B2": "10" } })).unwrap();
        let got = s.set_sheet_charts("Trip", "Sheet 1", &[json!({ "kind": "column", "range": "A1:B2", "at": "D2" })]).unwrap();
        assert_eq!(got["charts"], json!([{ "sheet": "Sheet 1", "kind": "column", "range": "A1:B2", "at": "D2" }]));
        assert_eq!(got["cells"][1][1], "10");
        let got = s.set_sheet_charts("Trip", "Sheet 1", &[json!({ "kind": "line", "range": "A1:B2", "at": "D2", "title": "Spend" })]).unwrap();
        assert_eq!(got["charts"][0]["kind"], "line");
        assert!(s.set_sheet_charts("Trip", "Sheet 1", &[json!({ "kind": "pie", "range": "A1:B2", "at": "D2" })]).is_err());
        let got = s.set_sheet_charts("Trip", "Sheet 1", &[json!({ "at": "D2", "remove": true })]).unwrap();
        assert_eq!(got["charts"], json!([]));
    }

    #[test]
    fn csv_keeps_commas_quotes_and_line_breaks() {
        let rows = vec![vec!["Item".into(), "Note".into()], vec!["Hotel, Lisbon".into(), "He said \"yes\"\nthen left".into()], vec!["=SUM(A1:A2)".into()]];
        let text = write_csv(&rows);
        assert_eq!(text, "Item,Note\n\"Hotel, Lisbon\",\"He said \"\"yes\"\"\nthen left\"\n=SUM(A1:A2)\n");
        assert_eq!(parse_csv(&text), rows);
        assert_eq!(parse_csv("a,b\r\nc,d"), vec![vec!["a", "b"], vec!["c", "d"]]);
    }

    #[test]
    fn workbooks_hold_sheets_in_order_and_cells_are_worked_out() {
        let (_d, s) = store();
        let made = s.create_workbook("Offsite budget").unwrap();
        assert_eq!(made["sheet"], "Sheet 1");
        s.rename_sheet("Offsite budget", "Sheet 1", "Budget").unwrap();
        s.add_sheet("Offsite budget", "People").unwrap();
        assert_eq!(s.sheets_of("Offsite budget").unwrap(), vec!["Budget", "People"]);
        s.set_cells("Offsite budget", "People", &[(0, 0, "People".into()), (0, 1, "8".into())], None).unwrap();
        let read = s.read("Offsite budget", "Budget").unwrap();
        let v = read["version"].as_str().unwrap().to_owned();
        let after = s.set_cells("Offsite budget", "Budget", &[(0, 0, "Total".into()), (0, 1, "6000".into()), (1, 0, "Each".into()), (1, 1, "=B1/People!B1".into())], Some(&v)).unwrap();
        assert_eq!(after["values"][1][1], "750");
        assert!(s.set_cells("Offsite budget", "Budget", &[(0, 0, "x".into())], Some(&v)).unwrap_err().contains("changed elsewhere"));
        s.shift("Offsite budget", "Budget", "row", 0, true, None).unwrap();
        assert_eq!(s.read("Offsite budget", "Budget").unwrap()["cells"][1][0], "Total");
        assert!(s.remove_sheet("Offsite budget", "People").is_ok());
        assert!(s.remove_sheet("Offsite budget", "Budget").is_err(), "one sheet stays");
        // A copy lands just after its sheet, with its charts; a move takes a tab to a place.
        s.run("sheets.write", &json!({ "workbook": "Offsite budget", "sheet": "Budget", "charts": [{ "range": "A2:B3", "at": "D2" }] })).unwrap();
        assert_eq!(s.add_sheet("Offsite budget", "People").unwrap()["sheet"], "People");
        assert_eq!(s.duplicate_sheet("Offsite budget", "Budget").unwrap()["sheet"], "Budget copy");
        assert_eq!(s.duplicate_sheet("Offsite budget", "Budget").unwrap()["sheet"], "Budget copy 2");
        assert_eq!(s.sheets_of("Offsite budget").unwrap(), vec!["Budget", "Budget copy 2", "Budget copy", "People"]);
        let copy = s.read("Offsite budget", "Budget copy").unwrap();
        assert_eq!(copy["cells"][1][0], "Total");
        assert_eq!(copy["charts"][0]["sheet"], "Budget copy");
        assert_eq!(s.read("Offsite budget", "Budget").unwrap()["charts"].as_array().unwrap().len(), 1);
        assert_eq!(s.move_sheet("Offsite budget", "People", 0).unwrap()["sheets"], json!(["People", "Budget", "Budget copy 2", "Budget copy"]));
        s.move_sheet("Offsite budget", "Budget", 99).unwrap();
        assert_eq!(s.sheets_of("Offsite budget").unwrap(), vec!["People", "Budget copy 2", "Budget copy", "Budget"]);
        assert!(s.move_sheet("Offsite budget", "Nope", 0).is_err());
        assert!(s.duplicate_sheet("Offsite budget", "Nope").is_err());
        assert!(s.read("../x", "Budget").is_err());
    }

    #[test]
    fn a_workbook_takes_another_name_with_all_that_is_in_it() {
        let (_d, s) = store();
        s.create_workbook("Workbook").unwrap();
        s.create_workbook("Trip").unwrap();
        s.set_cells("Workbook", "Sheet 1", &[(0, 1, "Cost".into()), (1, 0, "Hotel".into()), (1, 1, "320".into())], None).unwrap();
        s.run("sheets.write", &json!({ "workbook": "Workbook", "sheet": "Sheet 1", "charts": [{ "range": "A1:B2", "at": "D2" }] })).unwrap();
        assert!(s.rename_workbook("Workbook", "trip").unwrap_err().contains("already"));
        assert!(s.rename_workbook("Workbook", "  ").is_err());
        assert!(s.rename_workbook("Nope", "Other").is_err());
        assert!(s.rename_workbook("../x", "Other").is_err());
        assert_eq!(s.rename_workbook("Workbook", "Lisbon costs").unwrap(), json!({ "name": "Lisbon costs", "sheet": "Sheet 1" }));
        let read = s.read("Lisbon costs", "Sheet 1").unwrap();
        assert_eq!(read["cells"][1][1], "320");
        assert_eq!(read["charts"].as_array().unwrap().len(), 1);
        assert!(s.read("Workbook", "Sheet 1").is_err());
        assert_eq!(s.rename_workbook("Lisbon costs", "Lisbon Costs").unwrap()["name"], "Lisbon Costs");
    }

    #[test]
    fn the_agent_reads_values_with_their_formulas_and_writes_cells() {
        let (_d, s) = store();
        let wrote: Value = serde_json::from_str(&s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "A1": "Hotel", "B1": "320", "A2": "Nights", "B2": "2", "B3": "=B1*B2" } })).unwrap()).unwrap();
        assert_eq!(wrote["values"]["B3"], "640");
        let read: Value = serde_json::from_str(&s.run("sheets.read", &json!({ "workbook": "Trip" })).unwrap()).unwrap();
        assert_eq!(read["sheet"], "Sheet 1");
        assert!(read["cells"].as_array().unwrap().contains(&json!({ "cell": "B3", "value": "640", "formula": "=B1*B2" })));
        s.run("sheets.write", &json!({ "workbook": "Trip", "sheet": "Flights", "cells": { "A1": "=Sheet 1!B3" } })).unwrap_or_default();
        let listed: Value = serde_json::from_str(&s.run("sheets.list", &json!({})).unwrap()).unwrap();
        assert_eq!(listed[0]["sheets"], json!(["Sheet 1", "Flights"]));
        assert!(s.run("sheets.write", &json!({ "workbook": "Trip", "cells": { "nope": "1" } })).is_err());
    }

    #[test]
    fn a_change_tells_only_what_it_reached_and_never_misses_one_made_elsewhere() {
        let (dir, s) = store();
        s.create_workbook("Trip").unwrap();
        let cell = |r: usize, c: usize, t: &str| (r, c, t.to_owned());
        let first = s.set_cells("Trip", "Sheet 1", &[cell(0, 0, "2"), cell(1, 0, "3"), cell(2, 0, "=SUM(A1:A2)"), cell(0, 1, "=A1*10"), cell(5, 1, "far")], None).unwrap();
        let version = |v: &Value| v["version"].as_str().unwrap().to_owned();
        let Changed::Part(got) = s.change_cells("Trip", "Sheet 1", &[cell(1, 0, "4")], Some(&version(&first)), true).unwrap() else { panic!("the whole sheet came back") };
        assert_eq!(got["values"], json!([[1, 0, "4"], [2, 0, "6"]]));
        assert_eq!((got["rows"].as_u64(), got["cols"].as_u64()), (Some(6), Some(2)));
        // Another app writes the file: the workbook kept is not used, and a change on top of the old one is refused.
        fs::write(dir.path().join("workspace/sheets/Trip/Sheet 1.csv"), "7,=A1*10\n3\n=SUM(A1:A2)\n").unwrap();
        assert!(matches!(s.change_cells("Trip", "Sheet 1", &[cell(1, 0, "4")], Some(&version(&got)), true), Err(e) if e == "changed elsewhere"));
        let now = s.read("Trip", "Sheet 1").unwrap();
        assert_eq!(now["values"], json!([["7", "70"], ["3", ""], ["10", ""]]));
        // Unread since the file changed, the whole sheet comes back: the window may not have the rest.
        fs::write(dir.path().join("workspace/sheets/Trip/Sheet 1.csv"), "8,=A1*10\n").unwrap();
        let Changed::Whole(whole) = s.change_cells("Trip", "Sheet 1", &[cell(1, 0, "1")], None, true).unwrap() else { panic!("only a part came back") };
        assert_eq!(whole["values"], json!([["8", "80"], ["1", ""]]));
        // A name pointed elsewhere counts too.
        s.set_cells("Trip", "Sheet 1", &[cell(2, 0, "=Rate")], None).unwrap();
        s.change_names("Trip", "Sheet 1", &[json!({ "name": "Rate", "range": "A1" })]).unwrap();
        assert_eq!(s.read("Trip", "Sheet 1").unwrap()["values"][2][0], "8");
    }

    #[test]
    fn a_row_far_below_the_table_is_told_so() {
        let (_d, s) = store();
        let run = |tool: &str, args: Value| -> Value { serde_json::from_str(&s.run(tool, &args).unwrap()).unwrap() };
        assert!(run("sheets.write", json!({ "workbook": "Costs", "cells": { "A1": "Item", "B1": "Cost", "A2": "Pens", "B2": "4" } })).get("gap").is_none());
        assert_eq!(run("sheets.read", json!({ "workbook": "Costs" }))["next_empty_row"], 3);
        let far = run("sheets.write", json!({ "workbook": "Costs", "cells": { "A100": "Total", "B100": "=SUM(B2:B2)" } }));
        assert!(far["gap"].as_str().unwrap().starts_with("row 100 is 97 empty rows below the last filled row, 2"), "{far}");
        assert!(run("sheets.write", json!({ "workbook": "Costs", "cells": { "A100": "", "B100": "", "A3": "Total", "B3": "=SUM(B2:B2)" } })).get("gap").is_none());
        // A second table with a little room above it is as it should be.
        assert!(run("sheets.write", json!({ "workbook": "Costs", "cells": { "A6": "People" } })).get("gap").is_none());
    }

    #[test]
    fn a_total_over_empty_cells_and_a_write_with_no_cells_are_told_so() {
        let (_d, s) = store();
        let run = |cells: Value| serde_json::from_str::<Value>(&s.run("sheets.write", &json!({ "workbook": "Owed", "cells": cells })).unwrap()).unwrap();
        let bare = run(json!({ "A1": "Who", "B1": "Amount", "A5": "Total", "D5": "=SUM(B2:B4)", "E5": "=sum($B$2:$B$4)" }));
        assert!(bare["empty"].as_str().unwrap().starts_with("D5 counts B2:B4, and those cells are all empty; E5 counts"), "{bare}");
        assert!(run(json!({ "A2": "Birch", "B3": "385.5", "B5": "=SUM(B2:B4)", "C5": "=B2+B3", "C6": "=SUM(Sheet 1!B2:B4)" })).get("empty").is_none());
        let said = s.run("sheets.write", &json!({ "workbook": "Owed" })).unwrap_err();
        assert!(said.contains("\"A2\"") && said.ends_with("Nothing was written."), "{said}");
    }

    #[test]
    fn a_write_that_breaks_the_sheet_is_told_so() {
        let (_d, s) = store();
        let ok: Value = serde_json::from_str(&s.run("sheets.write", &json!({ "workbook": "Costs", "cells": { "A1": "Item", "B1": "Cost", "A2": "Pens", "B2": "4", "A3": "Ink", "B3": "20", "A4": "Tape", "B4": "3", "A5": "Total", "B5": "=SUM(B2:B4)" } })).unwrap()).unwrap();
        assert!(ok.get("check").is_none(), "{ok}");
        let bad: Value = serde_json::from_str(&s.run("sheets.write", &json!({ "workbook": "Costs", "cells": { "A5": "Glue", "B5": "2", "A6": "Total", "B6": "=SUM(B2:B4)", "C2": "=B2/0" } })).unwrap()).unwrap();
        let said = bad["check"].as_str().unwrap();
        assert!(said.contains("B6") && said.contains("C2"), "{said}");
    }
}
