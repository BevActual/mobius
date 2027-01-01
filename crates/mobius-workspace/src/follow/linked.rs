//! A number in a document that remembers where it came from: a cell of a sheet, or a line a notebook printed
//! (docs/guide/numbers-that-keep-up.md). In the file it stands between two comments, so any other reader of Markdown
//! shows the number alone:
//!
//! `<!-- from: {"path":"sheets/P2 budget/Costs.csv","at":"C2","row":"Packs","col":"Cost"} -->9,000<!-- /from -->`
//!
//! The words beside the cell go with it, so it is still found once rows are put in or sorted; a notebook's number is
//! found by the words printed before it. Only read here: a document changes when the person keeps the change.
use std::fs;
use std::path::Path;

use serde_json::{Value, json};

use crate::sheets::Sheets;

const OPEN: &str = "<!-- from: ";
const CLOSE: &str = "<!-- /from -->";
/// How much of a printed line is kept before its number.
const NEAR: usize = 60;
/// Decimals shown for a number that had fewer before: a whole number that is now 9.80234 is not cut to 10.
const FINE: usize = 4;

/// A linked number in a document.
#[derive(Debug, Clone, PartialEq)]
pub struct Linked {
    pub from: Value,
    pub text: String,
    /// Its line, and the line as it is read, without the comments.
    pub line: usize,
    pub reads: String,
}

/// The linked numbers of a document, in its order. Code is left alone.
#[must_use]
pub fn linked(text: &str) -> Vec<Linked> {
    let mut out = vec![];
    if !text.contains(OPEN) {
        return out;
    }
    let mut fence = false;
    for (line, raw) in text.lines().enumerate() {
        if raw.trim_start().starts_with("```") || raw.trim_start().starts_with("~~~") {
            fence = !fence;
        }
        let mut rest = raw;
        while let Some((from, words, after)) = (!fence).then(|| next(rest)).flatten() {
            out.push(Linked { from, text: words.replace(['*', '\\'], "").trim().to_owned(), line, reads: plain(raw) });
            rest = after;
        }
    }
    out
}

/// The first linked words of a line: where from, what it says, and the rest.
fn next(line: &str) -> Option<(Value, &str, &str)> {
    let at = line.find(OPEN)? + OPEN.len();
    let end = at + line[at..].find(" -->")?;
    let start = end + 4;
    let close = start + line[start..].find(CLOSE)?;
    Some((serde_json::from_str(&line[at..end]).unwrap_or(Value::Null), &line[start..close], &line[close + CLOSE.len()..]))
}

/// The document without where its numbers came from, for a copy that leaves Mobius.
#[must_use]
pub fn plain(text: &str) -> String {
    let text: &str = &figures_plain(text);
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(OPEN) {
        let Some(end) = rest[at..].find("-->") else { break };
        out.push_str(&rest[..at]);
        rest = &rest[at + end + 3..];
    }
    out.push_str(rest);
    out.replace(CLOSE, "")
}

/// The same for its figures and charts: `<!-- picture: width 45; from notebooks/Lab/Fit.ipynb a 0 x1 -->` keeps only the
/// look.
fn figures_plain(text: &str) -> std::borrow::Cow<'_, str> {
    const PICTURE: &str = "<!-- picture: ";
    if !text.contains("from notebooks/") && !text.contains("from sheets/") {
        return text.into();
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(PICTURE) {
        let look = at + PICTURE.len();
        let Some(end) = rest[look..].find(" -->") else { break };
        let kept: Vec<&str> = rest[look..look + end].split(';').map(str::trim).filter(|p| !p.starts_with("from ")).collect();
        out.push_str(&rest[..at]);
        rest = &rest[look + end + 4..];
        if kept.is_empty() {
            rest = rest.strip_prefix('\n').unwrap_or(rest);
        } else {
            out.push_str(&format!("{PICTURE}{} -->", kept.join("; ")));
        }
    }
    out.push_str(rest);
    out.into()
}

/// A number in some words: where it is, its value and its decimals.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Figure {
    from: usize,
    to: usize,
    value: f64,
    places: usize,
    commas: bool,
    power: bool,
}

/// The numbers of a line. "P2" and "v1.2" hold none.
fn figures(s: &str) -> Vec<Figure> {
    let mut out = vec![];
    let c: Vec<(usize, char)> = s.char_indices().collect();
    let at = |i: usize| c.get(i).map_or('\0', |x| x.1);
    let byte = |i: usize| c.get(i).map_or(s.len(), |x| x.0);
    let mut i = 0;
    while i < c.len() {
        if !at(i).is_ascii_digit() || i > 0 && (at(i - 1).is_alphanumeric() || at(i - 1) == '_') {
            i += 1;
            continue;
        }
        let start = i;
        let (mut commas, mut places, mut power) = (false, 0, false);
        while at(i).is_ascii_digit() || at(i) == ',' && (1..=3).all(|k| at(i + k).is_ascii_digit()) && !at(i + 4).is_ascii_digit() {
            commas |= at(i) == ',';
            i += 1;
        }
        if at(i) == '.' && at(i + 1).is_ascii_digit() {
            i += 1;
            while at(i).is_ascii_digit() {
                places += 1;
                i += 1;
            }
        }
        if matches!(at(i), 'e' | 'E') {
            let digits = i + 1 + usize::from(matches!(at(i + 1), '-' | '+'));
            if at(digits).is_ascii_digit() {
                power = true;
                i = digits;
                while at(i).is_ascii_digit() {
                    i += 1;
                }
            }
        }
        // "3-4" is no minus 4, and "- 4" is a list's.
        let minus = start > 0 && matches!(at(start - 1), '-' | '−') && (start < 2 || !at(start - 2).is_alphanumeric());
        // "-$90": the minus stands before the sign.
        let before = start > 1 && matches!(at(start - 1), '$' | '€' | '£' | '¥') && matches!(at(start - 2), '-' | '−');
        let from = byte(if minus { start - 1 } else if before { start - 2 } else { start });
        let to = byte(i);
        if let Ok(value) = s[byte(start)..to].replace(',', "").parse::<f64>() {
            out.push(Figure { from, to, value: if minus || before { -value } else { value }, places, commas, power });
        }
    }
    out
}

/// What cells say when they hold one number and nothing but its sign: "$9,000", "12%", "9.80 kg" too.
fn only_figure(s: &str) -> Option<Figure> {
    match figures(s).as_slice() {
        [one] => Some(*one),
        _ => None,
    }
}

fn with_commas(digits: &str) -> String {
    let (whole, rest) = digits.split_once('.').map_or((digits, None), |(w, r)| (w, Some(r)));
    let mut out = String::new();
    for (i, c) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    rest.map_or(out.clone(), |r| format!("{out}.{r}"))
}

/// What the source says now, written as the document writes it: its decimals, its commas, its signs.
#[must_use]
pub fn written_as(said: &str, was: &str, now: &str) -> String {
    let now = now.trim();
    let (Some(old), Some(new)) = (only_figure(said), only_figure(now)) else { return now.to_owned() };
    let mut value = new.value;
    match (said.contains('%'), now.contains('%')) {
        (true, false) => value *= 100.0,
        (false, true) => value /= 100.0,
        _ => {}
    }
    // Written with fewer places than the source had: the person rounded it, and it stays so.
    let rounded = only_figure(was).is_some_and(|w| w.places.saturating_sub(if said.contains('%') && !was.contains('%') { 2 } else { 0 }) > old.places || w.power != old.power);
    let own = if new.power || said.contains('%') != now.contains('%') { crate::formula::show_number(value).split_once('.').map_or(0, |(_, d)| d.len()) } else { new.places };
    let places = if rounded { old.places } else { old.places.max(own.min(FINE)) };
    // Money with cents has two of them.
    let places = if places == 1 && said.contains(['$', '€', '£']) { 2 } else { places };
    let digits = if old.power { format!("{:.places$e}", value.abs()) } else { format!("{:.places$}", value.abs()) };
    let digits = if old.commas { with_commas(&digits) } else { digits };
    let zero = !digits.contains(|c: char| ('1'..='9').contains(&c));
    let head = said[..old.to].trim_end_matches(|c: char| c.is_ascii_digit() || matches!(c, ',' | '.' | 'e' | 'E' | '+') || old.power && c == '-');
    let mark = if head.contains('−') { "−" } else { "-" };
    let head = head.replace(['-', '−'], "");
    format!("{}{head}{digits}{}", if value < 0.0 && !zero { mark } else { "" }, &said[old.to..])
}

/// A printed line up to its number, with the numbers in it taken out: those may change too.
fn near(line: &str, upto: usize) -> String {
    let mut out = String::new();
    let mut from = 0;
    for f in figures(line).iter().filter(|f| f.to <= upto) {
        out.push_str(&line[from..f.from]);
        out.push('#');
        from = f.to;
    }
    out.push_str(&line[from..upto]);
    let out = out.split_whitespace().collect::<Vec<_>>().join(" ");
    out.chars().skip(out.chars().count().saturating_sub(NEAR)).collect()
}

/// What each cell of a notebook printed: its id and its lines.
fn printed(file: &Path) -> Option<Vec<(String, Vec<String>)>> {
    let book: Value = serde_json::from_str(&fs::read_to_string(file).ok()?).ok()?;
    let joined = |v: &Value| match v {
        Value::Array(a) => a.iter().filter_map(Value::as_str).collect::<String>(),
        v => v.as_str().unwrap_or_default().to_owned(),
    };
    Some(
        book["cells"]
            .as_array()?
            .iter()
            .map(|c| {
                let said: Vec<String> = c["outputs"].as_array().into_iter().flatten().flat_map(|o| [joined(&o["text"]), joined(&o["data"]["text/plain"])]).filter(|t| !t.is_empty()).collect();
                (c["id"].as_str().unwrap_or_default().to_owned(), said.iter().flat_map(|t| t.lines().map(str::to_owned)).collect())
            })
            .collect(),
    )
}

fn inside(path: &str) -> bool {
    !path.contains('\\') && !path.split('/').any(|p| p.is_empty() || p.starts_with('.'))
}

/// "sheets/P2 budget/Costs.csv": its workbook and its sheet.
fn sheet_in(path: &str) -> Option<(&str, &str)> {
    path.strip_prefix("sheets/")?.strip_suffix(".csv")?.split_once('/').filter(|_| inside(path))
}

fn at_of(cell: &str) -> Option<(usize, usize)> {
    let letters = cell.chars().take_while(char::is_ascii_uppercase).count();
    let col = cell[..letters].bytes().fold(0usize, |n, b| n.saturating_mul(26).saturating_add(usize::from(b - b'A') + 1));
    let row: usize = cell[letters..].parse().ok()?;
    Some((row.checked_sub(1)?, col.checked_sub(1)?))
}

/// What names a cell's row (the first words to its left) and its column (the first row's).
fn labels(rows: &[Vec<String>], r: usize, c: usize) -> (String, String) {
    let cell = |r: usize, c: usize| rows.get(r).and_then(|x| x.get(c)).map_or("", |s| s.trim());
    let row = (0..c).map(|k| cell(r, k)).find(|s| s.chars().any(char::is_alphabetic)).unwrap_or_default();
    let col = if r > 0 && cell(0, c).chars().any(char::is_alphabetic) { cell(0, c) } else { "" };
    (row.to_owned(), col.to_owned())
}

/// Where a number is now, as a link keeps it: a sheet's cell (`{ path, at }`), or a number of a line a notebook's cell
/// printed (`{ path, cell, line, start }`, `start` in characters).
pub fn source(sheets: &Sheets, asked: &Value) -> Result<Value, String> {
    let path = asked["path"].as_str().unwrap_or_default();
    if let Some((book, sheet)) = sheet_in(path) {
        let at = asked["at"].as_str().unwrap_or_default();
        let (r, c) = at_of(at).ok_or("a cell is needed")?;
        let rows = sheets.values(book)?.into_iter().find(|s| s.0 == sheet).ok_or("that sheet is not there")?.1;
        let (row, col) = labels(&rows, r, c);
        let was = rows.get(r).and_then(|x| x.get(c)).cloned().unwrap_or_default();
        return Ok(json!({ "path": path, "at": at, "row": row, "col": col, "was": was }));
    }
    if !path.starts_with("notebooks/") || !inside(path) {
        return Err("that is no sheet or notebook".into());
    }
    let line = asked["line"].as_str().unwrap_or_default();
    let start = line.char_indices().nth(usize::try_from(asked["start"].as_u64().unwrap_or(0)).unwrap_or(0)).map_or(line.len(), |x| x.0);
    let f = figures(line).into_iter().find(|f| f.to > start).ok_or("there is no number there")?;
    Ok(json!({ "path": path, "cell": asked["cell"], "near": near(line, f.from), "was": line[f.from..f.to] }))
}

/// What a link's source says now: none when it is no longer there.
fn now(workspace: &Path, sheets: &Sheets, from: &Value) -> Option<(String, Value)> {
    let path = from["path"].as_str()?;
    if let Some((book, sheet)) = sheet_in(path) {
        let rows = sheets.values(book).ok()?.into_iter().find(|s| s.0 == sheet)?.1;
        let (r, c) = at_of(from["at"].as_str()?)?;
        let want = (from["row"].as_str().unwrap_or_default(), from["col"].as_str().unwrap_or_default());
        let fits = |r: usize, c: usize| { let l = labels(&rows, r, c); (l.0 == want.0, l.1 == want.1) };
        let here = fits(r, c);
        let mut place = (r, c);
        if here != (true, true) {
            // Moved: the one other cell with both its names. Renamed: the same place, with one of them.
            let mut found = (0..rows.len()).flat_map(|r| (0..rows[r].len()).map(move |c| (r, c))).filter(|(r, c)| (*c == place.1 || !want.1.is_empty()) && (*r == place.0 || !want.0.is_empty()) && fits(*r, *c) == (true, true));
            match (found.next(), found.next()) {
                (Some(one), None) => place = one,
                _ if here.0 && !want.0.is_empty() || here.1 && !want.1.is_empty() => {}
                _ => return None,
            }
        }
        let said = rows.get(place.0)?.get(place.1)?.trim().to_owned();
        let title = if sheet == "Sheet 1" { book } else { sheet };
        return (!said.is_empty()).then(|| (said, json!({ "in": "cell", "app": "sheets", "workbook": book, "sheet": sheet, "row": place.0 + 1, "title": title, "day": null })));
    }
    if !path.starts_with("notebooks/") || !inside(path) {
        return None;
    }
    let cells = printed(&workspace.join(path))?;
    let want = from["near"].as_str()?;
    let number = |lines: &[String]| lines.iter().find_map(|l| figures(l).into_iter().find(|f| near(l, f.from) == want).map(|f| l[f.from..f.to].to_owned()));
    let own = cells.iter().find(|(id, _)| Some(id.as_str()) == from["cell"].as_str());
    // A cell made again has another id: the words before the number say which it was.
    let said = own.and_then(|(_, l)| number(l)).or_else(|| (!want.is_empty()).then(|| cells.iter().find_map(|(_, l)| number(l))).flatten())?;
    let title = Path::new(path).file_stem()?.to_string_lossy().into_owned();
    Some((said, json!({ "in": "notebook", "path": path.strip_prefix("notebooks/")?, "title": title, "day": null })))
}

/// Each number held against its source: `to` when it says something else now, `gone` when it can't be found.
#[must_use]
pub fn held(workspace: &Path, sheets: &Sheets, from: &Value, text: &str) -> Value {
    let Some((said, source)) = now(workspace, sheets, from) else { return json!({ "gone": true }) };
    let to = written_as(text, from["was"].as_str().unwrap_or_default(), &said);
    if to == text { json!({ "source": source }) } else { json!({ "to": to, "source": source }) }
}

/// For Second look: the document's numbers that are not what their source says.
#[must_use]
pub fn moved(workspace: &Path, sheets: &Sheets, text: &str) -> Vec<Value> {
    linked(text)
        .iter()
        .filter_map(|l| {
            let held = held(workspace, sheets, &l.from, &l.text);
            Some(json!({ "kind": "moved", "words": l.text, "to": held["to"].as_str()?, "line": l.line, "text": l.reads, "from": held["source"] }))
        })
        .collect()
}

#[cfg(test)]
mod tests;
