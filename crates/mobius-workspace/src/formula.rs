//! The formulas of Sheets: `=SUM(B2:B4)`, `=D2/People!B1`, `=IF(A1>0,"yes","no")`. A cell that starts with `=` is a
//! formula; anything else is a number if it reads as one, or text. Formulas are worked out here, once, so the window
//! and the agent see the same numbers.
use crate::stats;
use crate::when::{self, Kind, When};
use std::collections::HashMap;
use std::sync::Arc;

/// What a cell holds once worked out.
#[derive(Debug, Clone, PartialEq)]
pub enum Val {
    Empty,
    Num(f64),
    /// A day or a time of day: a number that reads as one (when.rs).
    When(Box<When>),
    Text(String),
    Bool(bool),
    Err(&'static str),
}

impl Val {
    /// A number that is a day or a time, where there is such a one.
    fn when(at: f64, kind: Option<Kind>) -> Val {
        kind.and_then(|k| when::said(at, k)).map_or(Val::Num(at), |w| Val::When(Box::new(w)))
    }
    fn kind(&self) -> Option<Kind> {
        if let Val::When(w) = self { Some(w.kind) } else { None }
    }
    /// What it adds to a sum over cells: words, empty cells and TRUE or FALSE add nothing.
    fn counts(&self) -> Option<f64> {
        match self {
            Val::Num(n) => Some(*n),
            Val::When(w) => Some(w.at),
            _ => None,
        }
    }
    /// Words that read as a day or a time, as that (`"2026-01-05"` written in a formula).
    fn read_when(self) -> Val {
        match self {
            Val::Text(t) => when::read(&t).map_or(Val::Text(t), |w| Val::When(Box::new(w))),
            v => v,
        }
    }
    pub fn show(&self) -> String {
        match self {
            Val::Empty => String::new(),
            Val::Num(n) => show_number(*n),
            Val::When(w) => w.text.clone(),
            Val::Text(t) => t.clone(),
            Val::Bool(b) => if *b { "TRUE".into() } else { "FALSE".into() },
            Val::Err(e) => (*e).to_owned(),
        }
    }
    fn num(&self) -> Result<f64, &'static str> {
        match self {
            Val::Empty => Ok(0.0),
            Val::Num(n) => Ok(*n),
            Val::When(w) => Ok(w.at),
            Val::Bool(b) => Ok(if *b { 1.0 } else { 0.0 }),
            Val::Text(t) => number(t).or_else(|| when::read(t).map(|w| w.at)).ok_or("#VALUE!"),
            Val::Err(e) => Err(e),
        }
    }
    fn truth(&self) -> Result<bool, &'static str> {
        match self {
            Val::Bool(b) => Ok(*b),
            Val::Text(t) if t.eq_ignore_ascii_case("true") => Ok(true),
            Val::Text(t) if t.eq_ignore_ascii_case("false") => Ok(false),
            Val::Err(e) => Err(e),
            other => other.num().map(|n| n != 0.0),
        }
    }
    fn text(&self) -> Result<String, &'static str> {
        match self {
            Val::Err(e) => Err(e),
            other => Ok(other.show()),
        }
    }
}

/// Up to ten decimal places, without trailing zeros, the way a spreadsheet shows a number by default.
pub fn show_number(n: f64) -> String {
    if !n.is_finite() {
        return "#NUM!".into();
    }
    // Never "-0": an empty sum is -0.0 in Rust, and a tiny negative rounds to it.
    let n = n + 0.0;
    if n == n.trunc() && n.abs() < 1e15 {
        return format!("{n:.0}");
    }
    let s = format!("{n:.10}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.to_owned() }
}

/// A number with all of its places, as a file keeps it: a time cut to ten would not come back to its second.
pub fn plain(n: f64) -> String {
    format!("{n}")
}

#[cfg(test)]
#[test]
fn no_negative_zero_is_shown() {
    assert_eq!(show_number(-0.0), "0");
    assert_eq!(show_number(std::iter::empty::<f64>().sum()), "0");
    assert_eq!(show_number(-1e-12), "0");
    assert_eq!(show_number(-2.5), "-2.5");
}

/// A number as people type one: `1,200.50`, `$40`, `12%`, `-3`. Text that is not a number is `None`.
pub fn number(text: &str) -> Option<f64> {
    let t = text.trim();
    if t.is_empty() {
        return None;
    }
    let (t, percent) = t.strip_suffix('%').map_or((t, false), |r| (r.trim_end(), true));
    let (negative, t) = t.strip_prefix('-').map_or((false, t), |r| (true, r.trim_start()));
    let t = t.strip_prefix(['$', '€', '£', '¥']).unwrap_or(t);
    let plain: String = t.chars().filter(|c| *c != ',').collect();
    if plain.is_empty() || !plain.chars().all(|c| c.is_ascii_digit() || c == '.' || c == 'e' || c == 'E' || c == '+' || c == '-') {
        return None;
    }
    let n: f64 = plain.parse().ok()?;
    let n = if negative { -n } else { n };
    Some(if percent { n / 100.0 } else { n })
}

/// `A1` → (row 0, column 0). Columns run A..Z, AA..ZZ and so on.
pub fn parse_cell(text: &str) -> Option<(usize, usize)> {
    let t = text.trim().trim_start_matches('$');
    let letters: String = t.chars().take_while(char::is_ascii_alphabetic).collect();
    let rest = t[letters.len()..].trim_start_matches('$');
    if letters.is_empty() || letters.len() > 3 || rest.is_empty() || !rest.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let col = letters.chars().fold(0usize, |acc, c| acc * 26 + (c.to_ascii_uppercase() as usize - 'A' as usize + 1)) - 1;
    let row: usize = rest.parse().ok()?;
    (row >= 1).then(|| (row - 1, col))
}

pub fn column_name(mut col: usize) -> String {
    let mut out = Vec::new();
    loop {
        out.push((b'A' + u8::try_from(col % 26).unwrap_or(0)) as char);
        if col < 26 {
            break;
        }
        col = col / 26 - 1;
    }
    out.iter().rev().collect()
}

pub fn cell_name(row: usize, col: usize) -> String {
    format!("{}{}", column_name(col), row + 1)
}

// ---- parsing ------------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq)]
enum Tok {
    Num(f64),
    Str(String),
    /// A name, a cell (`B2`), a range end, a function, or a sheet (`People!`).
    Word(String),
    Sheet(String),
    Op(char),
    Le,
    Ge,
    Ne,
    Colon,
    Comma,
    Open,
    Close,
}

fn tokens(text: &str) -> Result<Vec<Tok>, &'static str> {
    let chars: Vec<char> = text.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        match c {
            ' ' | '\t' => i += 1,
            '0'..='9' | '.' => {
                let start = i;
                while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                    i += 1;
                }
                if i < chars.len() && (chars[i] == 'e' || chars[i] == 'E') && chars.get(i + 1).is_some_and(|c| c.is_ascii_digit() || *c == '-' || *c == '+') {
                    i += 2;
                    while i < chars.len() && chars[i].is_ascii_digit() {
                        i += 1;
                    }
                }
                let s: String = chars[start..i].iter().collect();
                out.push(Tok::Num(s.parse().map_err(|_| "#VALUE!")?));
            }
            '"' => {
                let mut s = String::new();
                i += 1;
                loop {
                    match chars.get(i) {
                        None => return Err("#VALUE!"),
                        Some('"') if chars.get(i + 1) == Some(&'"') => {
                            s.push('"');
                            i += 2;
                        }
                        Some('"') => {
                            i += 1;
                            break;
                        }
                        Some(ch) => {
                            s.push(*ch);
                            i += 1;
                        }
                    }
                }
                out.push(Tok::Str(s));
            }
            '\'' => {
                // 'My sheet'!A1
                let mut s = String::new();
                i += 1;
                while i < chars.len() && (chars[i] != '\'' || chars.get(i + 1) == Some(&'\'')) {
                    s.push(chars[i]);
                    // A `'` in the name is written twice.
                    i += if chars[i] == '\'' { 2 } else { 1 };
                }
                if chars.get(i + 1) != Some(&'!') {
                    return Err("#REF!");
                }
                i += 2;
                out.push(Tok::Sheet(s));
            }
            '+' | '-' | '*' | '/' | '^' | '&' | '=' | '%' => {
                out.push(Tok::Op(c));
                i += 1;
            }
            '<' => {
                match chars.get(i + 1) {
                    Some('=') => out.push(Tok::Le),
                    Some('>') => out.push(Tok::Ne),
                    _ => {
                        out.push(Tok::Op('<'));
                        i += 1;
                        continue;
                    }
                }
                i += 2;
            }
            '>' => {
                if chars.get(i + 1) == Some(&'=') {
                    out.push(Tok::Ge);
                    i += 2;
                } else {
                    out.push(Tok::Op('>'));
                    i += 1;
                }
            }
            ':' => {
                out.push(Tok::Colon);
                i += 1;
            }
            ',' | ';' => {
                out.push(Tok::Comma);
                i += 1;
            }
            '(' => {
                out.push(Tok::Open);
                i += 1;
            }
            ')' => {
                out.push(Tok::Close);
                i += 1;
            }
            c if c.is_alphanumeric() || c == '_' || c == '$' => {
                let start = i;
                while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_' || chars[i] == '$' || chars[i] == '.') {
                    i += 1;
                }
                let word: String = chars[start..i].iter().collect();
                if chars.get(i) == Some(&'!') {
                    i += 1;
                    out.push(Tok::Sheet(word));
                } else {
                    out.push(Tok::Word(word));
                }
            }
            // What is left of a reference whose cells were taken out.
            '#' if chars[i..].starts_with(&['#', 'R', 'E', 'F', '!']) => return Err("#REF!"),
            _ => return Err("#NAME?"),
        }
    }
    Ok(out)
}

#[derive(Debug, Clone, PartialEq)]
enum Expr {
    Num(f64),
    Str(String),
    Bool(bool),
    Cell(Option<String>, usize, usize),
    Range(Option<String>, (usize, usize), (usize, usize)),
    Neg(Box<Expr>),
    Percent(Box<Expr>),
    Bin(&'static str, Box<Expr>, Box<Expr>),
    Call(String, Vec<Expr>),
}

struct Parser<'n> {
    toks: Vec<Tok>,
    at: usize,
    names: Option<&'n Names>,
}

impl Parser<'_> {
    fn peek(&self) -> Option<&Tok> {
        self.toks.get(self.at)
    }
    fn next(&mut self) -> Option<Tok> {
        let t = self.toks.get(self.at).cloned();
        self.at += 1;
        t
    }
    // comparison < concatenation < additive < multiplicative < power < unary < percent < primary
    fn compare(&mut self) -> Result<Expr, &'static str> {
        let mut left = self.concat()?;
        loop {
            let op = match self.peek() {
                Some(Tok::Op('=')) => "=",
                Some(Tok::Op('<')) => "<",
                Some(Tok::Op('>')) => ">",
                Some(Tok::Le) => "<=",
                Some(Tok::Ge) => ">=",
                Some(Tok::Ne) => "<>",
                _ => return Ok(left),
            };
            self.at += 1;
            left = Expr::Bin(op, Box::new(left), Box::new(self.concat()?));
        }
    }
    fn concat(&mut self) -> Result<Expr, &'static str> {
        let mut left = self.additive()?;
        while self.peek() == Some(&Tok::Op('&')) {
            self.at += 1;
            left = Expr::Bin("&", Box::new(left), Box::new(self.additive()?));
        }
        Ok(left)
    }
    fn additive(&mut self) -> Result<Expr, &'static str> {
        let mut left = self.multiplicative()?;
        loop {
            let op = match self.peek() {
                Some(Tok::Op('+')) => "+",
                Some(Tok::Op('-')) => "-",
                _ => return Ok(left),
            };
            self.at += 1;
            left = Expr::Bin(op, Box::new(left), Box::new(self.multiplicative()?));
        }
    }
    fn multiplicative(&mut self) -> Result<Expr, &'static str> {
        let mut left = self.power()?;
        loop {
            let op = match self.peek() {
                Some(Tok::Op('*')) => "*",
                Some(Tok::Op('/')) => "/",
                _ => return Ok(left),
            };
            self.at += 1;
            left = Expr::Bin(op, Box::new(left), Box::new(self.power()?));
        }
    }
    fn power(&mut self) -> Result<Expr, &'static str> {
        let base = self.unary()?;
        if self.peek() == Some(&Tok::Op('^')) {
            self.at += 1;
            return Ok(Expr::Bin("^", Box::new(base), Box::new(self.power()?)));
        }
        Ok(base)
    }
    fn unary(&mut self) -> Result<Expr, &'static str> {
        match self.peek() {
            Some(Tok::Op('-')) => {
                self.at += 1;
                Ok(Expr::Neg(Box::new(self.unary()?)))
            }
            Some(Tok::Op('+')) => {
                self.at += 1;
                self.unary()
            }
            _ => self.percent(),
        }
    }
    fn percent(&mut self) -> Result<Expr, &'static str> {
        let mut e = self.primary()?;
        while self.peek() == Some(&Tok::Op('%')) {
            self.at += 1;
            e = Expr::Percent(Box::new(e));
        }
        Ok(e)
    }
    fn reference(&mut self, sheet: Option<String>, word: &str) -> Result<Expr, &'static str> {
        let start = parse_cell(word).ok_or("#NAME?")?;
        if self.peek() == Some(&Tok::Colon) {
            self.at += 1;
            let end = match self.next() {
                Some(Tok::Word(w)) => parse_cell(&w).ok_or("#REF!")?,
                _ => return Err("#REF!"),
            };
            let (r0, r1) = (start.0.min(end.0), start.0.max(end.0));
            let (c0, c1) = (start.1.min(end.1), start.1.max(end.1));
            return Ok(Expr::Range(sheet, (r0, c0), (r1, c1)));
        }
        Ok(Expr::Cell(sheet, start.0, start.1))
    }
    fn primary(&mut self) -> Result<Expr, &'static str> {
        match self.next().ok_or("#VALUE!")? {
            Tok::Num(n) => Ok(Expr::Num(n)),
            Tok::Str(s) => Ok(Expr::Str(s)),
            Tok::Open => {
                let e = self.compare()?;
                if self.next() != Some(Tok::Close) {
                    return Err("#VALUE!");
                }
                Ok(e)
            }
            Tok::Sheet(sheet) => match self.next() {
                Some(Tok::Word(w)) => self.reference(Some(sheet), &w),
                _ => Err("#REF!"),
            },
            Tok::Word(w) => {
                if self.peek() == Some(&Tok::Open) {
                    self.at += 1;
                    let mut args = Vec::new();
                    if self.peek() == Some(&Tok::Close) {
                        self.at += 1;
                        return Ok(Expr::Call(w.to_ascii_uppercase(), args));
                    }
                    loop {
                        args.push(self.compare()?);
                        match self.next() {
                            Some(Tok::Comma) => {}
                            Some(Tok::Close) => break,
                            _ => return Err("#VALUE!"),
                        }
                    }
                    return Ok(Expr::Call(w.to_ascii_uppercase(), args));
                }
                match w.to_ascii_uppercase().as_str() {
                    "TRUE" => Ok(Expr::Bool(true)),
                    "FALSE" => Ok(Expr::Bool(false)),
                    _ if parse_cell(&w).is_none() => {
                        // A named cell or range ("Rate", "Costs"): the workbook's names say where it is.
                        let (sheet, from, to) = self.names.and_then(|n| n.get(&w.to_lowercase())).ok_or("#NAME?")?;
                        Ok(if from == to { Expr::Cell(Some(sheet.clone()), from.0, from.1) } else { Expr::Range(Some(sheet.clone()), *from, *to) })
                    }
                    _ => self.reference(None, &w),
                }
            }
            _ => Err("#VALUE!"),
        }
    }
}

fn parse(formula: &str, names: Option<&Names>) -> Result<Expr, &'static str> {
    let mut p = Parser { toks: tokens(formula)?, at: 0, names };
    let e = p.compare()?;
    if p.at != p.toks.len() {
        return Err("#VALUE!");
    }
    Ok(e)
}

// ---- working out --------------------------------------------------------------------------------------------------

/// A workbook's sheets, by name, as the text in their cells.
pub type Book<'a> = HashMap<&'a str, &'a [Vec<String>]>;

/// A workbook's named cells and ranges, by name in lower case (names are not case sensitive): the sheet and the
/// block's corners (one cell when they are the same).
pub type Names = HashMap<String, (String, (usize, usize), (usize, usize))>;

/// Whether `name` can name a cell or range, as Excel's rules have it: a letter or `_` first, then letters, digits,
/// `_` and `.`; not a cell's own name (`B2`, `TAX2026`), not TRUE or FALSE, at most 255 characters.
pub fn is_name(name: &str) -> bool {
    let mut chars = name.chars();
    let first_ok = chars.next().is_some_and(|c| c.is_alphabetic() || c == '_');
    first_ok
        && name.chars().count() <= 255
        && name.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '.')
        && parse_cell(name).is_none()
        && !name.eq_ignore_ascii_case("true")
        && !name.eq_ignore_ascii_case("false")
}

const MAX_DEPTH: usize = 200;
const MAX_RANGE: usize = 100_000;

/// A cell of a workbook: which sheet (as they are listed), its row and its column.
pub(crate) type At = (usize, usize, usize);

/// A formula as read: what to work out, and the cells it looks at.
#[derive(Debug)]
pub(crate) struct Formula {
    expr: Result<Expr, &'static str>,
    /// The blocks it looks at, `(sheet, first corner, last corner)`: one cell when the corners are the same.
    pub(crate) refs: Vec<(usize, (usize, usize), (usize, usize))>,
    /// It uses TODAY or NOW, so its value changes with nothing in the workbook changing.
    pub(crate) clock: bool,
    /// Whether it has a SUBTOTAL, which leaves out the rows a filter hides.
    pub(crate) subtotal: bool,
}

/// How far a cell is worked out.
#[derive(Debug, Clone, Default)]
pub(crate) enum Slot {
    #[default]
    Not,
    /// Its value is wanted, once the cells it looks at are worked out.
    Waiting,
    /// Being worked out now: meeting it again is a loop.
    Busy,
    Done(Val),
}

static EMPTY: Val = Val::Empty;
static NO_SHEET: Val = Val::Err("#REF!");
static LOOP: Val = Val::Err("#CYCLE!");

/// Works out cells of a workbook, remembering what it has worked out so each cell is done once.
pub struct Calc<'a> {
    sheets: Vec<(&'a str, &'a [Vec<String>])>,
    names: Option<&'a Names>,
    pub(crate) done: Vec<Vec<Vec<Slot>>>,
    pub(crate) read: HashMap<At, Arc<Formula>>,
    depth: usize,
    /// The cell being worked out, for ROW() and COLUMN().
    me: Option<(usize, usize)>,
    /// The rows filters hide, by sheet: SUBTOTAL leaves them out, and nothing else does.
    pub(crate) hidden: &'a [(usize, Vec<bool>)],
}

/// Which functions that need looking after a formula has.
#[derive(Default)]
struct Calls {
    clock: bool,
    subtotal: bool,
}

impl<'a> Calc<'a> {
    pub fn new(book: &'a Book<'a>) -> Calc<'a> {
        Calc::of(book, None)
    }
    /// With the workbook's named cells and ranges, so `=Rate*12` works.
    pub fn with_names(book: &'a Book<'a>, names: &'a Names) -> Calc<'a> {
        Calc::of(book, Some(names))
    }
    fn of(book: &'a Book<'a>, names: Option<&'a Names>) -> Calc<'a> {
        let mut sheets: Vec<(&str, &[Vec<String>])> = book.iter().map(|(n, r)| (*n, *r)).collect();
        sheets.sort_by_key(|s| s.0);
        Calc::kept(sheets, names, Vec::new(), HashMap::new())
    }
    /// Goes on from what was worked out and read before.
    pub(crate) fn kept(sheets: Vec<(&'a str, &'a [Vec<String>])>, names: Option<&'a Names>, mut done: Vec<Vec<Vec<Slot>>>, read: HashMap<At, Arc<Formula>>) -> Calc<'a> {
        done.resize(sheets.len(), Vec::new());
        for (sheet, (_, rows)) in done.iter_mut().zip(&sheets) {
            sheet.resize(rows.len(), Vec::new());
        }
        Calc { sheets, names, done, read, depth: 0, me: None, hidden: &[] }
    }

    fn sheet_at(&self, sheet: &str) -> Option<usize> {
        self.sheets.iter().position(|(n, _)| *n == sheet).or_else(|| self.sheets.iter().position(|(n, _)| n.eq_ignore_ascii_case(sheet)))
    }
    /// The sheet a reference is to: the one it names, or the one its formula is on.
    fn on(&self, here: usize, sheet: Option<&String>) -> Option<usize> {
        match sheet {
            Some(name) => self.sheet_at(name),
            None => (here < self.sheets.len()).then_some(here),
        }
    }
    fn rows_of(&self, sheet: Option<usize>) -> usize {
        sheet.map_or(0, |s| self.sheets[s].1.len())
    }
    fn raw(&self, (sheet, row, col): At) -> &'a str {
        self.sheets[sheet].1.get(row).and_then(|r| r.get(col)).map_or("", String::as_str)
    }

    fn understand(&self, here: usize, text: &str) -> Formula {
        let expr = parse(text, self.names);
        let (mut refs, mut calls) = (Vec::new(), Calls::default());
        if let Ok(e) = &expr {
            self.looks_at(here, e, &mut refs, &mut calls);
        }
        Formula { expr, refs, clock: calls.clock, subtotal: calls.subtotal }
    }
    fn looks_at(&self, here: usize, e: &Expr, refs: &mut Vec<(usize, (usize, usize), (usize, usize))>, calls: &mut Calls) {
        match e {
            Expr::Cell(sheet, r, c) => refs.extend(self.on(here, sheet.as_ref()).map(|s| (s, (*r, *c), (*r, *c)))),
            Expr::Range(sheet, from, to) => refs.extend(self.on(here, sheet.as_ref()).map(|s| (s, *from, *to))),
            Expr::Neg(x) | Expr::Percent(x) => self.looks_at(here, x, refs, calls),
            Expr::Bin(_, a, b) => {
                self.looks_at(here, a, refs, calls);
                self.looks_at(here, b, refs, calls);
            }
            Expr::Call(name, args) => {
                calls.clock |= matches!(name.as_str(), "TODAY" | "NOW");
                calls.subtotal |= name == "SUBTOTAL";
                args.iter().for_each(|a| self.looks_at(here, a, refs, calls));
            }
            Expr::Num(_) | Expr::Str(_) | Expr::Bool(_) => {}
        }
    }
    /// The formula in a cell as read, or `None` when the cell holds no formula.
    pub(crate) fn formula_in(&mut self, at: At) -> Option<Arc<Formula>> {
        let text = self.raw(at).strip_prefix('=')?;
        if let Some(f) = self.read.get(&at) {
            return Some(f.clone());
        }
        let f = Arc::new(self.understand(at.0, text));
        self.read.insert(at, f.clone());
        Some(f)
    }

    /// A formula that is in no cell, worked out as if it stood on `sheet`: `SUM(A1:A9)` or `=PMT(5%/12,360,-300000)`.
    pub fn formula(&mut self, sheet: &str, text: &str) -> Val {
        let text = text.trim();
        let here = self.sheet_at(sheet).unwrap_or(usize::MAX);
        let f = Arc::new(self.understand(here, text.strip_prefix('=').unwrap_or(text)));
        self.settle(f.clone());
        match &f.expr {
            Ok(e) => self.eval(here, e),
            Err(e) => Val::Err(e),
        }
    }

    pub fn cell(&mut self, sheet: &str, row: usize, col: usize) -> Val {
        let Some(sheet) = self.sheet_at(sheet) else { return NO_SHEET.clone() };
        self.work_out((sheet, row, col)).clone()
    }

    /// The next formula `f` looks at that is not worked out yet, going on from `seen`: how many of its blocks are done
    /// with, and where in the next one to go on.
    fn wanted(&self, f: &Formula, seen: &mut (usize, usize, usize)) -> Option<At> {
        while let Some((s, from, to)) = f.refs.get(seen.0) {
            let rows = self.sheets[*s].1;
            // A block too big to use is an error whatever its cells hold.
            let small = (to.0 - from.0 + 1).saturating_mul(to.1 - from.1 + 1) <= MAX_RANGE;
            let mut r = seen.1.max(from.0);
            let mut c = seen.2.max(from.1);
            while small && r <= to.0 && r < rows.len() {
                let done = &self.done[*s][r];
                while c <= to.1 && c < rows[r].len() {
                    if matches!(done.get(c), None | Some(Slot::Not)) && rows[r][c].starts_with('=') {
                        *seen = (seen.0, r, c + 1);
                        return Some((*s, r, c));
                    }
                    c += 1;
                }
                r += 1;
                c = from.1;
            }
            *seen = (seen.0 + 1, 0, 0);
        }
        None
    }

    /// Works out the cells `f` looks at, each after the ones it looks at itself, however long the chain between them is.
    fn settle(&mut self, f: Arc<Formula>) {
        let mut stack = vec![(None, f, (0, 0, 0))];
        while let Some((at, f, seen)) = stack.last_mut() {
            if let Some(next) = self.wanted(f, seen) {
                if let Some(f) = self.formula_in(next) {
                    if self.slot(next).is_some() {
                        self.put(next, Slot::Waiting);
                    }
                    stack.push((Some(next), f, (0, 0, 0)));
                }
                continue;
            }
            if let Some((s, r, c)) = *at {
                self.at(Some(s), r, c);
            }
            stack.pop();
        }
    }

    /// Works out one cell, and what it looks at before it.
    pub(crate) fn work_out(&mut self, at: At) -> &Val {
        if matches!(self.slot(at), Some(Slot::Not)) {
            if let Some(f) = self.formula_in(at) {
                self.put(at, Slot::Waiting);
                self.settle(f);
            }
        }
        self.at(Some(at.0), at.1, at.2)
    }

    /// `None` for a cell past the end of its row, which is empty.
    fn slot(&mut self, (sheet, row, col): At) -> Option<&Slot> {
        let width = self.sheets[sheet].1.get(row)?.len();
        let slots = &mut self.done[sheet][row];
        if slots.len() != width {
            slots.resize(width, Slot::Not);
        }
        slots.get(col)
    }
    fn put(&mut self, (sheet, row, col): At, slot: Slot) {
        self.done[sheet][row][col] = slot;
    }

    /// The value of a cell, worked out now if it is not yet.
    fn at(&mut self, sheet: Option<usize>, row: usize, col: usize) -> &Val {
        let Some(sheet) = sheet else { return &NO_SHEET };
        let at = (sheet, row, col);
        match self.slot(at) {
            None => return &EMPTY,
            Some(Slot::Busy) => return &LOOP,
            Some(Slot::Done(_)) => {}
            Some(Slot::Not | Slot::Waiting) => {
                let value = if let Some(f) = self.formula_in(at) {
                    if self.depth > MAX_DEPTH {
                        return &LOOP;
                    }
                    self.put(at, Slot::Busy);
                    self.depth += 1;
                    let before = self.me.replace((row, col));
                    let v = match &f.expr {
                        Ok(e) => self.eval(sheet, e),
                        Err(e) => Val::Err(e),
                    };
                    self.me = before;
                    self.depth -= 1;
                    v
                } else {
                    let raw = self.raw(at);
                    if raw.trim().is_empty() {
                        Val::Empty
                    } else if let Some(n) = number(raw) {
                        Val::Num(n)
                    } else if let Some(w) = when::read(raw.trim()) {
                        Val::When(Box::new(w))
                    } else {
                        Val::Text(raw.to_owned())
                    }
                };
                self.put(at, Slot::Done(value));
            }
        }
        match &self.done[sheet][row][col] {
            Slot::Done(v) => v,
            _ => &LOOP,
        }
    }

    fn range(&mut self, here: usize, sheet: Option<&String>, from: (usize, usize), to: (usize, usize)) -> Result<Vec<Val>, &'static str> {
        let mut out = Vec::new();
        self.each(here, sheet, from, to, &mut |v| {
            out.push(v.clone());
            Ok(())
        })?;
        Ok(out)
    }

    /// Goes over the cells of a range, row by row.
    fn each(&mut self, here: usize, sheet: Option<&String>, from: (usize, usize), to: (usize, usize), f: &mut dyn FnMut(&Val) -> Result<(), &'static str>) -> Result<(), &'static str> {
        if (to.0 - from.0 + 1).saturating_mul(to.1 - from.1 + 1) > MAX_RANGE {
            return Err("#REF!");
        }
        let on = self.on(here, sheet);
        // Only the rows the sheet has: a whole-column range like A1:A1000 stays cheap.
        for r in from.0..=to.0.min(self.rows_of(on).saturating_sub(1)) {
            for c in from.1..=to.1 {
                match on.and_then(|s| self.done[s].get(r)?.get(c)) {
                    Some(Slot::Done(v)) => f(v)?,
                    _ => f(self.at(on, r, c))?,
                }
            }
        }
        Ok(())
    }

    /// The values an argument stands for: a range gives all of its cells.
    fn values(&mut self, here: usize, e: &Expr) -> Result<Vec<Val>, &'static str> {
        match e {
            Expr::Range(sheet, from, to) => self.range(here, sheet.as_ref(), *from, *to),
            other => Ok(vec![self.eval(here, other)]),
        }
    }

    fn numbers(&mut self, here: usize, args: &[Expr]) -> Result<Vec<f64>, &'static str> {
        self.numbers_of(here, args).map(|(n, _)| n)
    }
    /// The numbers, and what they all are when every one is a day, or every one a time.
    fn numbers_of(&mut self, here: usize, args: &[Expr]) -> Result<(Vec<f64>, Option<Kind>), &'static str> {
        let mut out = Vec::new();
        let mut kind = Alike::default();
        for a in args {
            if let Expr::Range(sheet, from, to) = a {
                self.each(here, sheet.as_ref(), *from, *to, &mut |v| {
                    match v {
                        Val::Err(e) => return Err(e),
                        // In a range, text and empty cells are left out, as spreadsheets do.
                        v => if let Some(n) = v.counts() {
                            kind.with(v.kind());
                            out.push(n);
                        }
                    }
                    Ok(())
                })?;
            } else {
                let v = self.eval_inner(here, a)?.read_when();
                kind.with(v.kind());
                out.push(v.num()?);
            }
        }
        Ok((out, kind.of()))
    }

    fn eval(&mut self, here: usize, e: &Expr) -> Val {
        match self.eval_inner(here, e) {
            Ok(v) => v,
            Err(err) => Val::Err(err),
        }
    }

    fn eval_inner(&mut self, here: usize, e: &Expr) -> Result<Val, &'static str> {
        Ok(match e {
            Expr::Num(n) => Val::Num(*n),
            Expr::Str(s) => Val::Text(s.clone()),
            Expr::Bool(b) => Val::Bool(*b),
            Expr::Cell(sheet, r, c) => {
                let on = self.on(here, sheet.as_ref());
                match self.at(on, *r, *c) {
                    Val::Err(e) => return Err(e),
                    v => v.clone(),
                }
            }
            Expr::Range(..) => return Err("#VALUE!"),
            Expr::Neg(x) => Val::Num(-self.eval_inner(here, x)?.num()?),
            Expr::Percent(x) => Val::Num(self.eval_inner(here, x)?.num()? / 100.0),
            Expr::Bin(op, a, b) => {
                let (a, b) = (self.eval_inner(here, a)?, self.eval_inner(here, b)?);
                match *op {
                    "&" => Val::Text(a.text()? + &b.text()?),
                    "+" | "-" => {
                        let (a, b) = (a.read_when(), b.read_when());
                        let (minus, y) = (*op == "-", b.num()?);
                        let answer = a.num()? + if minus { -y } else { y };
                        Val::when(answer, when::together(a.kind(), b.kind(), minus, answer))
                    }
                    "*" => Val::Num(a.num()? * b.num()?),
                    "/" => {
                        let d = b.num()?;
                        if d == 0.0 {
                            return Err("#DIV/0!");
                        }
                        Val::Num(a.num()? / d)
                    }
                    "^" => Val::Num(a.num()?.powf(b.num()?)),
                    op => {
                        // A day beside words that read as one is told apart as days are.
                        let (a, b) = if a.kind().is_some() || b.kind().is_some() { (a.read_when(), b.read_when()) } else { (a, b) };
                        // An empty cell beside words is no words, as `A1=""` asks.
                        let nothing = Val::Text(String::new());
                        let (a, b) = match (&a, &b) {
                            (Val::Empty, Val::Text(_)) => (nothing, b),
                            (Val::Text(_), Val::Empty) => (a, nothing),
                            _ => (a, b),
                        };
                        let order = match (&a, &b) {
                            (Val::Text(x), Val::Text(y)) => x.to_lowercase().cmp(&y.to_lowercase()),
                            (Val::Text(_), _) => std::cmp::Ordering::Greater,
                            (_, Val::Text(_)) => std::cmp::Ordering::Less,
                            _ => a.num()?.partial_cmp(&b.num()?).unwrap_or(std::cmp::Ordering::Equal),
                        };
                        use std::cmp::Ordering::{Equal, Greater, Less};
                        Val::Bool(match op {
                            "=" => order == Equal,
                            "<>" => order != Equal,
                            "<" => order == Less,
                            ">" => order == Greater,
                            "<=" => order != Greater,
                            _ => order != Less,
                        })
                    }
                }
            }
            Expr::Call(name, args) => self.call(here, name, args)?,
        })
    }

    fn call(&mut self, here: usize, name: &str, args: &[Expr]) -> Result<Val, &'static str> {
        let want = |n: usize| if args.len() == n { Ok(()) } else { Err("#VALUE!") };
        Ok(match name {
            "SUM" => {
                // Times add up to a time (hours worked); days added up are no day.
                let (n, kind) = self.numbers_of(here, args)?;
                Val::when(n.iter().sum(), kind.filter(|k| *k == Kind::Time))
            }
            "AVERAGE" => {
                let (n, kind) = self.numbers_of(here, args)?;
                if n.is_empty() {
                    return Err("#DIV/0!");
                }
                Val::when(n.iter().sum::<f64>() / n.len() as f64, kind)
            }
            "MIN" | "MAX" => {
                let (n, kind) = self.numbers_of(here, args)?;
                Val::when(n.into_iter().reduce(if name == "MIN" { f64::min } else { f64::max }).unwrap_or(0.0), kind)
            }
            "COUNT" => {
                let mut n = 0;
                for a in args {
                    n += self.values(here, a)?.iter().filter(|v| v.counts().is_some()).count();
                }
                Val::Num(n as f64)
            }
            "COUNTA" => {
                let mut n = 0;
                for a in args {
                    n += self.values(here, a)?.iter().filter(|v| !matches!(v, Val::Empty)).count();
                }
                Val::Num(n as f64)
            }
            "ROUND" | "ROUNDUP" | "ROUNDDOWN" => {
                if args.is_empty() || args.len() > 2 {
                    return Err("#VALUE!");
                }
                let x = self.eval_inner(here, &args[0])?.num()?;
                let places = match args.get(1) {
                    Some(p) => self.eval_inner(here, p)?.num()?.trunc(),
                    None => 0.0,
                };
                let f = 10f64.powf(places);
                let scaled = x * f;
                let r = match name {
                    "ROUND" => (scaled + if scaled >= 0.0 { 1e-9 } else { -1e-9 }).round(),
                    "ROUNDUP" => if scaled >= 0.0 { scaled.ceil() } else { scaled.floor() },
                    _ => scaled.trunc(),
                };
                Val::Num(r / f)
            }
            "ABS" => {
                want(1)?;
                Val::Num(self.eval_inner(here, &args[0])?.num()?.abs())
            }
            "IF" => {
                if args.len() < 2 || args.len() > 3 {
                    return Err("#VALUE!");
                }
                if self.eval_inner(here, &args[0])?.truth()? {
                    self.eval_inner(here, &args[1])?
                } else {
                    match args.get(2) {
                        Some(e) => self.eval_inner(here, e)?,
                        None => Val::Bool(false),
                    }
                }
            }
            "AND" | "OR" => {
                let mut all = Vec::new();
                for a in args {
                    for v in self.values(here, a)? {
                        if !matches!(v, Val::Empty) {
                            all.push(v.truth()?);
                        }
                    }
                }
                Val::Bool(if name == "AND" { all.iter().all(|b| *b) } else { all.iter().any(|b| *b) })
            }
            "NOT" => {
                want(1)?;
                Val::Bool(!self.eval_inner(here, &args[0])?.truth()?)
            }
            "CONCAT" | "CONCATENATE" => {
                let mut s = String::new();
                for a in args {
                    for v in self.values(here, a)? {
                        s.push_str(&v.text()?);
                    }
                }
                Val::Text(s)
            }
            "LEN" => {
                want(1)?;
                Val::Num(self.eval_inner(here, &args[0])?.text()?.chars().count() as f64)
            }
            "UPPER" | "LOWER" | "TRIM" => {
                want(1)?;
                let t = self.eval_inner(here, &args[0])?.text()?;
                Val::Text(match name {
                    "UPPER" => t.to_uppercase(),
                    "LOWER" => t.to_lowercase(),
                    _ => t.split_whitespace().collect::<Vec<_>>().join(" "),
                })
            }
            "SUMIF" | "COUNTIF" => {
                if args.len() < 2 || args.len() > 3 {
                    return Err("#VALUE!");
                }
                let range = self.values(here, &args[0])?;
                let test = self.eval_inner(here, &args[1])?;
                let summed = match args.get(2) {
                    Some(r) => self.values(here, r)?,
                    None => range.clone(),
                };
                let picked: Vec<Option<&Val>> = range.iter().enumerate().filter(|(_, v)| matches_criterion(v, &test)).map(|(i, _)| summed.get(i)).collect();
                if name == "COUNTIF" {
                    Val::Num(picked.len() as f64)
                } else {
                    let (n, kind) = counted(picked.into_iter().flatten());
                    Val::when(n.iter().sum(), kind.filter(|k| *k == Kind::Time))
                }
            }
            _ => return self.call_more(here, name, args),
        })
    }
}

/// Whether numbers are all days, or all times.
#[derive(Default)]
struct Alike(Option<Option<Kind>>);
impl Alike {
    fn with(&mut self, kind: Option<Kind>) {
        self.0 = Some(match (self.0, kind) {
            (None, k) => k,
            (Some(a), b) if a == b => a,
            // Days with and without a time are all moments.
            (Some(Some(Kind::Day | Kind::Moment)), Some(Kind::Day | Kind::Moment)) => Some(Kind::Moment),
            _ => None,
        });
    }
    fn of(self) -> Option<Kind> {
        self.0.flatten()
    }
}
/// The numbers among cells, and what they all are.
fn counted<'v>(cells: impl Iterator<Item = &'v Val>) -> (Vec<f64>, Option<Kind>) {
    let mut kind = Alike::default();
    let numbers = cells.filter_map(|v| { let n = v.counts()?; kind.with(v.kind()); Some(n) }).collect();
    (numbers, kind.of())
}

/// Days from 1970-01-01 to a date, and back (Howard Hinnant's civil calendar), for the 1899-12-30 serial dates that
/// spreadsheets use: 1 is 31 December 1899, 45658 is 1 January 2025.
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}
fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}
/// 1970-01-01 as a spreadsheet date.
const UNIX_SERIAL: i64 = 25_569;
pub fn date_serial(y: i64, m: i64, d: i64) -> f64 {
    // Months past 12 (or below 1) roll into the years around, as DATE does.
    let (y, m) = (y + (m - 1).div_euclid(12), (m - 1).rem_euclid(12) + 1);
    (days_from_civil(y, m, 1) + d - 1 + UNIX_SERIAL) as f64
}
/// A day count in spreadsheet serials as (year, month, day).
pub fn civil_from_serial(days: i64) -> (i64, i64, i64) {
    civil_from_days(days - UNIX_SERIAL)
}
fn date_of(serial: f64) -> (i64, i64, i64) {
    civil_from_days(serial.floor() as i64 - UNIX_SERIAL)
}
/// A cell's value as a date serial: a number, or text like `2026-12-06` or `6/12/2026` (day first when it must be).
fn as_date(v: &Val) -> Result<f64, &'static str> {
    if let Val::Text(t) = v {
        let t = t.trim();
        let parts: Vec<i64> = t.split(['-', '/', '.']).map(|p| p.trim().parse::<i64>()).collect::<Result<_, _>>().map_err(|_| "#VALUE!")?;
        return match parts.as_slice() {
            [y, m, d] if *y > 31 => Ok(date_serial(*y, *m, *d)),
            [a, b, y] if *a > 12 => Ok(date_serial(*y, *b, *a)),
            [m, d, y] => Ok(date_serial(*y, *m, *d)),
            _ => Err("#VALUE!"),
        };
    }
    v.num()
}

impl Calc<'_> {
    /// A range argument as rows of values, with its shape (`rows`, `cols`). A single value is a 1×1 grid.
    fn grid(&mut self, here: usize, e: &Expr) -> Result<(Vec<Vec<Val>>, usize, usize), &'static str> {
        let Expr::Range(sheet, from, to) = e else {
            let v = self.eval_inner(here, e)?;
            return Ok((vec![vec![v]], 1, 1));
        };
        let (rows, cols) = (to.0 - from.0 + 1, to.1 - from.1 + 1);
        if rows * cols > MAX_RANGE {
            return Err("#REF!");
        }
        let on = self.on(here, sheet.as_ref());
        let have = self.rows_of(on);
        let mut out = Vec::new();
        // Rows past the sheet's end are empty: a whole-column range stays cheap.
        for r in from.0..=to.0.min(have.saturating_sub(1).max(from.0)) {
            out.push((from.1..=to.1).map(|c| self.at(on, r, c).clone()).collect());
        }
        Ok((out, rows, cols))
    }

    fn arg(&mut self, here: usize, args: &[Expr], i: usize) -> Result<Val, &'static str> {
        self.eval_inner(here, args.get(i).ok_or("#VALUE!")?)
    }
    fn num_arg(&mut self, here: usize, args: &[Expr], i: usize) -> Result<f64, &'static str> {
        self.arg(here, args, i)?.num()
    }
    fn text_arg(&mut self, here: usize, args: &[Expr], i: usize) -> Result<String, &'static str> {
        self.arg(here, args, i)?.text()
    }

    /// SUMIFS, COUNTIFS, AVERAGEIFS, MAXIFS and MINIFS: the cells of `values` (if any) whose row passes every (range, test) pair.
    fn passing(&mut self, here: usize, pairs: &[Expr]) -> Result<Vec<bool>, &'static str> {
        if pairs.is_empty() || pairs.len() % 2 != 0 {
            return Err("#VALUE!");
        }
        let mut pass: Option<Vec<bool>> = None;
        for pair in pairs.chunks(2) {
            let range = self.values(here, &pair[0])?;
            let test = self.eval_inner(here, &pair[1])?;
            let now: Vec<bool> = range.iter().map(|v| matches_criterion(v, &test)).collect();
            pass = Some(match pass {
                None => now,
                Some(before) => before.iter().zip(now.iter().chain(std::iter::repeat(&false))).map(|(a, b)| *a && *b).collect(),
            });
        }
        Ok(pass.unwrap_or_default())
    }

    /// Two ranges' numbers side by side, for the tests that go place by place: a place where either holds no number is
    /// left out, as in Excel. `#N/A` when they are not as long as each other.
    fn pairs(&mut self, here: usize, a: &Expr, b: &Expr) -> Result<Vec<(f64, f64)>, &'static str> {
        let size = |e: &Expr| if let Expr::Range(_, from, to) = e { (to.0 - from.0 + 1) * (to.1 - from.1 + 1) } else { 1 };
        if size(a) != size(b) {
            return Err("#N/A");
        }
        // Rows past a sheet's end are not among a range's values: they are empty, so they pair with nothing.
        let (a, b) = (self.values(here, a)?, self.values(here, b)?);
        if let Some(Val::Err(e)) = a.iter().chain(&b).find(|v| matches!(v, Val::Err(_))) {
            return Err(e);
        }
        Ok(a.iter().zip(&b).filter_map(|(x, y)| Some((x.counts()?, y.counts()?))).collect())
    }

    /// Where `wanted` is in a list: exactly (case not minding), or with `approximate` the last one not above it in a
    /// sorted list, as VLOOKUP's TRUE and MATCH's 1 do.
    fn find_in(list: &[Val], wanted: &Val, approximate: bool) -> Option<usize> {
        let same = |v: &Val| match (v, wanted) {
            (Val::Text(a), Val::Text(b)) => a.eq_ignore_ascii_case(b),
            (Val::Empty, _) => false,
            (a, b) => match (a.num(), b.num()) {
                (Ok(x), Ok(y)) if !matches!(a, Val::Text(_)) && !matches!(b, Val::Text(_)) => x == y,
                _ => a.show().eq_ignore_ascii_case(&b.show()),
            },
        };
        if !approximate {
            return list.iter().position(same);
        }
        let mut best = None;
        for (i, v) in list.iter().enumerate() {
            let below = match (v, wanted) {
                (Val::Text(a), Val::Text(b)) => a.to_lowercase() <= b.to_lowercase(),
                (Val::Empty, _) => continue,
                (a, b) => match (a.num(), b.num()) {
                    (Ok(x), Ok(y)) => x <= y,
                    _ => false,
                },
            };
            if below { best = Some(i) } else { break }
        }
        best
    }

    fn call_more(&mut self, here: usize, name: &str, args: &[Expr]) -> Result<Val, &'static str> {
        let n = args.len();
        let between = |lo: usize, hi: usize| if (lo..=hi).contains(&n) { Ok(()) } else { Err("#VALUE!") };
        Ok(match name {
            // ---- logic ----
            "IFERROR" | "IFNA" => {
                between(2, 2)?;
                match self.eval_inner(here, &args[0]) {
                    Ok(Val::Err(e)) | Err(e) if name == "IFERROR" || e == "#N/A" => self.arg(here, args, 1)?,
                    Ok(v) => v,
                    Err(e) => return Err(e),
                }
            }
            "IFS" => {
                if n < 2 || n % 2 != 0 {
                    return Err("#VALUE!");
                }
                for pair in args.chunks(2) {
                    if self.eval_inner(here, &pair[0])?.truth()? {
                        return self.eval_inner(here, &pair[1]);
                    }
                }
                return Err("#N/A");
            }
            "SWITCH" => {
                if n < 3 {
                    return Err("#VALUE!");
                }
                let v = self.arg(here, args, 0)?;
                let mut i = 1;
                while i + 1 < n {
                    let case = self.arg(here, args, i)?;
                    if Self::find_in(&[case], &v, false).is_some() {
                        return self.arg(here, args, i + 1);
                    }
                    i += 2;
                }
                if i < n { self.arg(here, args, i)? } else { return Err("#N/A") }
            }
            "XOR" => {
                let mut odd = false;
                for a in args {
                    for v in self.values(here, a)? {
                        if !matches!(v, Val::Empty) && v.truth()? {
                            odd = !odd;
                        }
                    }
                }
                Val::Bool(odd)
            }
            "ISBLANK" => { between(1, 1)?; Val::Bool(matches!(self.eval(here, &args[0]), Val::Empty)) }
            "ISNUMBER" => { between(1, 1)?; Val::Bool(self.eval(here, &args[0]).counts().is_some()) }
            "ISTEXT" => { between(1, 1)?; Val::Bool(matches!(self.eval(here, &args[0]), Val::Text(_))) }
            "ISERROR" => { between(1, 1)?; Val::Bool(matches!(self.eval(here, &args[0]), Val::Err(_))) }
            "NA" => return Err("#N/A"),
            // ---- conditional sums ----
            "AVERAGEIF" => {
                between(2, 3)?;
                let range = self.values(here, &args[0])?;
                let test = self.arg(here, args, 1)?;
                let averaged = match args.get(2) { Some(r) => self.values(here, r)?, None => range.clone() };
                let (picked, kind) = counted(range.iter().enumerate().filter(|(_, v)| matches_criterion(v, &test)).filter_map(|(i, _)| averaged.get(i)));
                if picked.is_empty() { return Err("#DIV/0!") }
                Val::when(picked.iter().sum::<f64>() / picked.len() as f64, kind)
            }
            "SUMIFS" | "AVERAGEIFS" | "MAXIFS" | "MINIFS" => {
                if n < 3 {
                    return Err("#VALUE!");
                }
                let values = self.values(here, &args[0])?;
                let pass = self.passing(here, &args[1..])?;
                let (picked, kind) = counted(values.iter().zip(pass.iter()).filter(|(_, p)| **p).map(|(v, _)| v));
                if name == "SUMIFS" {
                    Val::when(picked.iter().sum(), kind.filter(|k| *k == Kind::Time))
                } else if name == "MAXIFS" || name == "MINIFS" {
                    // As in Excel: 0 when no row passes.
                    let most = if name == "MAXIFS" { picked.iter().copied().fold(f64::NEG_INFINITY, f64::max) } else { picked.iter().copied().fold(f64::INFINITY, f64::min) };
                    Val::when(if picked.is_empty() { 0.0 } else { most }, kind)
                } else if picked.is_empty() {
                    return Err("#DIV/0!");
                } else {
                    Val::when(picked.iter().sum::<f64>() / picked.len() as f64, kind)
                }
            }
            "COUNTIFS" => Val::Num(self.passing(here, args)?.iter().filter(|p| **p).count() as f64),
            "COUNTBLANK" => {
                between(1, 1)?;
                Val::Num(self.values(here, &args[0])?.iter().filter(|v| matches!(v, Val::Empty) || matches!(v, Val::Text(t) if t.is_empty())).count() as f64)
            }
            "SUMPRODUCT" => {
                if n == 0 {
                    return Err("#VALUE!");
                }
                let mut lists = Vec::new();
                for a in args {
                    lists.push(self.values(here, a)?);
                }
                let len = lists[0].len();
                if lists.iter().any(|l| l.len() != len) {
                    return Err("#VALUE!");
                }
                Val::Num((0..len).map(|i| lists.iter().map(|l| l[i].counts().unwrap_or(0.0)).product::<f64>()).sum())
            }
            // ---- statistics ----
            // Excel's later names for the same.
            "STDEV.S" => return self.call(here, "STDEV", args),
            "STDEV.P" => return self.call(here, "STDEVP", args),
            "VAR.S" => return self.call(here, "VAR", args),
            "VAR.P" => return self.call(here, "VARP", args),
            "MEDIAN" | "STDEV" | "VAR" | "STDEVP" | "VARP" | "PRODUCT" | "LARGE" | "SMALL" => {
                let (mut nums, kind) = if matches!(name, "LARGE" | "SMALL") { between(2, 2)?; self.numbers_of(here, &args[..1])? } else { self.numbers_of(here, args)? };
                match name {
                    "PRODUCT" => Val::Num(nums.iter().product()),
                    "MEDIAN" => {
                        if nums.is_empty() { return Err("#NUM!") }
                        nums.sort_by(f64::total_cmp);
                        let m = nums.len() / 2;
                        Val::when(if nums.len() % 2 == 0 { (nums[m - 1] + nums[m]) / 2.0 } else { nums[m] }, kind)
                    }
                    "LARGE" | "SMALL" => {
                        let k = self.num_arg(here, args, 1)?.trunc() as usize;
                        if k == 0 || k > nums.len() { return Err("#NUM!") }
                        nums.sort_by(f64::total_cmp);
                        Val::when(if name == "SMALL" { nums[k - 1] } else { nums[nums.len() - k] }, kind)
                    }
                    _ => {
                        let sample = !name.ends_with('P');
                        let count = nums.len() as f64;
                        if count < if sample { 2.0 } else { 1.0 } { return Err("#DIV/0!") }
                        let mean = nums.iter().sum::<f64>() / count;
                        let var = nums.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / if sample { count - 1.0 } else { count };
                        Val::Num(if name.starts_with("STDEV") { var.sqrt() } else { var })
                    }
                }
            }
            "DEVSQ" => {
                let nums = self.numbers(here, args)?;
                if nums.is_empty() { return Err("#NUM!") }
                Val::Num(stats::squares(&nums))
            }
            "PERCENTILE" | "PERCENTILE.INC" | "QUARTILE" | "QUARTILE.INC" => {
                between(2, 2)?;
                let (mut nums, kind) = self.numbers_of(here, &args[..1])?;
                let part = self.num_arg(here, args, 1)?;
                let part = if name.starts_with('Q') { part.trunc() / 4.0 } else { part };
                if nums.is_empty() || !(0.0..=1.0).contains(&part) { return Err("#NUM!") }
                nums.sort_by(f64::total_cmp);
                let at = part * (nums.len() - 1) as f64;
                let (low, high) = (nums[at.floor() as usize], nums[at.ceil() as usize]);
                Val::when(low + (high - low) * at.fract(), kind)
            }
            // ---- comparing groups (stats.rs) ----
            "T.TEST" | "TTEST" => {
                between(4, 4)?;
                let (sides, kind) = (self.num_arg(here, args, 2)?.trunc(), self.num_arg(here, args, 3)?.trunc());
                if !(sides == 1.0 || sides == 2.0) || !(1.0..=3.0).contains(&kind) { return Err("#NUM!") }
                let found = if kind == 1.0 {
                    stats::paired(&self.pairs(here, &args[0], &args[1])?)
                } else {
                    let (a, b) = (self.numbers(here, &args[..1])?, self.numbers(here, &args[1..2])?);
                    if kind == 2.0 { stats::pooled(&a, &b) } else { stats::welch(&a, &b) }
                };
                Val::Num(found.ok_or("#DIV/0!")?.p * sides / 2.0)
            }
            "F.TEST" | "FTEST" => {
                between(2, 2)?;
                let (a, b) = (self.numbers(here, &args[..1])?, self.numbers(here, &args[1..])?);
                Val::Num(stats::spreads(&a, &b).ok_or("#DIV/0!")?)
            }
            "CHISQ.TEST" | "CHITEST" => {
                between(2, 2)?;
                let shape = |e: &Expr| if let Expr::Range(_, from, to) = e { ((to.0 - from.0 + 1) as f64, (to.1 - from.1 + 1) as f64) } else { (1.0, 1.0) };
                let (rows, cols) = shape(&args[0]);
                if (rows, cols) != shape(&args[1]) || rows * cols < 2.0 { return Err("#N/A") }
                let mut sum = 0.0;
                for (counted, expected) in self.pairs(here, &args[0], &args[1])? {
                    if expected < 0.0 || counted < 0.0 { return Err("#NUM!") }
                    if expected == 0.0 { return Err("#DIV/0!") }
                    sum += (counted - expected).powi(2) / expected;
                }
                Val::Num(stats::chi_above(sum, if rows > 1.0 && cols > 1.0 { (rows - 1.0) * (cols - 1.0) } else { rows * cols - 1.0 }))
            }
            "CORREL" | "PEARSON" | "RSQ" | "SLOPE" | "INTERCEPT" => {
                between(2, 2)?;
                // SLOPE, INTERCEPT and RSQ take what is explained first, then what explains it.
                let (y, x): (Vec<f64>, Vec<f64>) = self.pairs(here, &args[0], &args[1])?.into_iter().unzip();
                if x.is_empty() { return Err("#DIV/0!") }
                let (mx, my) = (stats::mean(&x), stats::mean(&y));
                let (across, up) = (stats::squares(&x), stats::squares(&y));
                let both: f64 = x.iter().zip(&y).map(|(x, y)| (x - mx) * (y - my)).sum();
                let steep = matches!(name, "SLOPE" | "INTERCEPT");
                if across == 0.0 || (up == 0.0 && !steep) { return Err("#DIV/0!") }
                Val::Num(match name {
                    "SLOPE" => both / across,
                    "INTERCEPT" => my - both / across * mx,
                    "RSQ" => both * both / (across * up),
                    _ => both / (across * up).sqrt(),
                })
            }
            "CONFIDENCE.T" => {
                between(3, 3)?;
                let (alpha, spread, count) = (self.num_arg(here, args, 0)?, self.num_arg(here, args, 1)?, self.num_arg(here, args, 2)?.trunc());
                if !(alpha > 0.0 && alpha < 1.0 && spread > 0.0 && count >= 1.0) { return Err("#NUM!") }
                if count == 1.0 { return Err("#DIV/0!") }
                Val::Num(stats::t_reach(alpha, count - 1.0) * spread / count.sqrt())
            }
            "BETA.INV" => {
                between(3, 3)?;
                let (p, a, b) = (self.num_arg(here, args, 0)?, self.num_arg(here, args, 1)?, self.num_arg(here, args, 2)?);
                if !(p > 0.0 && p < 1.0 && a > 0.0 && b > 0.0) { return Err("#NUM!") }
                Val::Num(stats::beta_inv(p, a, b))
            }
            // Excel drops what is past the point in degrees of freedom.
            "T.DIST.2T" | "T.DIST.RT" | "TDIST" | "T.INV.2T" | "TINV" => {
                if name == "TDIST" { between(3, 3)? } else { between(2, 2)? }
                let (v, df) = (self.num_arg(here, args, 0)?, self.num_arg(here, args, 1)?.trunc());
                if df < 1.0 { return Err("#NUM!") }
                Val::Num(match name {
                    "T.DIST.RT" => { let half = stats::t_both(v, df) / 2.0; if v < 0.0 { 1.0 - half } else { half } }
                    "T.INV.2T" | "TINV" => if v > 0.0 && v <= 1.0 { if v == 1.0 { 0.0 } else { stats::t_reach(v, df) } } else { return Err("#NUM!") },
                    _ => {
                        let sides = if name == "TDIST" { self.num_arg(here, args, 2)?.trunc() } else { 2.0 };
                        if v < 0.0 || !(sides == 1.0 || sides == 2.0) { return Err("#NUM!") }
                        stats::t_both(v, df) * sides / 2.0
                    }
                })
            }
            "F.DIST.RT" | "FDIST" => {
                between(3, 3)?;
                let (f, a, b) = (self.num_arg(here, args, 0)?, self.num_arg(here, args, 1)?.trunc(), self.num_arg(here, args, 2)?.trunc());
                if f < 0.0 || a < 1.0 || b < 1.0 { return Err("#NUM!") }
                Val::Num(stats::f_above(f, a, b))
            }
            "CHISQ.DIST.RT" | "CHIDIST" => {
                between(2, 2)?;
                let (x, df) = (self.num_arg(here, args, 0)?, self.num_arg(here, args, 1)?.trunc());
                if x < 0.0 || df < 1.0 { return Err("#NUM!") }
                Val::Num(stats::chi_above(x, df))
            }
            "SUBTOTAL" => {
                if n < 2 { return Err("#VALUE!") }
                let how = match self.num_arg(here, args, 0)? as i64 % 100 {
                    1 => "AVERAGE", 2 => "COUNT", 3 => "COUNTA", 4 => "MAX", 5 => "MIN", 6 => "PRODUCT", 7 => "STDEV", 8 => "STDEVP", 9 => "SUM", 10 => "VAR", 11 => "VARP",
                    _ => return Err("#VALUE!"),
                };
                // The subtotals among the cells are left out, so a grand total over them counts nothing twice.
                let mut cells = Vec::new();
                for a in &args[1..] {
                    let (sheet, from, to) = match a {
                        Expr::Range(sheet, from, to) => (sheet, *from, *to),
                        Expr::Cell(sheet, r, c) => (sheet, (*r, *c), (*r, *c)),
                        _ => return Err("#VALUE!"),
                    };
                    if (to.0 - from.0 + 1).saturating_mul(to.1 - from.1 + 1) > MAX_RANGE { return Err("#REF!") }
                    let on = self.on(here, sheet.as_ref());
                    let hidden = self.hidden.iter().find(|(s, _)| Some(*s) == on).map(|(_, rows)| rows);
                    for r in from.0..=to.0.min(self.rows_of(on).saturating_sub(1)) {
                        if hidden.is_some_and(|rows| rows.get(r) == Some(&true)) { continue }
                        for c in from.1..=to.1 {
                            if on.is_some_and(|s| self.raw((s, r, c)).to_ascii_uppercase().contains("SUBTOTAL(")) { continue }
                            cells.push(self.at(on, r, c).clone());
                        }
                    }
                }
                self.over(how, cells)?
            }
            // ---- maths ----
            "SQRT" => { between(1, 1)?; let x = self.num_arg(here, args, 0)?; if x < 0.0 { return Err("#NUM!") } Val::Num(x.sqrt()) }
            "POWER" => { between(2, 2)?; Val::Num(self.num_arg(here, args, 0)?.powf(self.num_arg(here, args, 1)?)) }
            "MOD" => {
                between(2, 2)?;
                let (a, b) = (self.num_arg(here, args, 0)?, self.num_arg(here, args, 1)?);
                if b == 0.0 { return Err("#DIV/0!") }
                Val::Num(a - b * (a / b).floor())
            }
            "INT" => { between(1, 1)?; Val::Num(self.num_arg(here, args, 0)?.floor()) }
            "CEILING" | "FLOOR" => {
                between(1, 2)?;
                let x = self.num_arg(here, args, 0)?;
                let step = if n == 2 { self.num_arg(here, args, 1)? } else { 1.0 };
                if step == 0.0 { return Ok(Val::Num(0.0)) }
                Val::Num(if name == "CEILING" { (x / step).ceil() * step } else { (x / step).floor() * step })
            }
            "PI" => { between(0, 0)?; Val::Num(std::f64::consts::PI) }
            "SIGN" => { between(1, 1)?; let x = self.num_arg(here, args, 0)?; Val::Num(if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { 0.0 }) }
            // ---- text ----
            "LEFT" | "RIGHT" => {
                between(1, 2)?;
                let t: Vec<char> = self.text_arg(here, args, 0)?.chars().collect();
                let k = if n == 2 { self.num_arg(here, args, 1)? } else { 1.0 };
                if k < 0.0 { return Err("#VALUE!") }
                let k = (k as usize).min(t.len());
                Val::Text(if name == "LEFT" { t[..k].iter().collect() } else { t[t.len() - k..].iter().collect() })
            }
            "MID" => {
                between(3, 3)?;
                let t: Vec<char> = self.text_arg(here, args, 0)?.chars().collect();
                let (start, len) = (self.num_arg(here, args, 1)?, self.num_arg(here, args, 2)?);
                if start < 1.0 || len < 0.0 { return Err("#VALUE!") }
                let from = (start as usize - 1).min(t.len());
                Val::Text(t[from..(from + len as usize).min(t.len())].iter().collect())
            }
            "FIND" | "SEARCH" => {
                between(2, 3)?;
                let (needle, hay) = (self.text_arg(here, args, 0)?, self.text_arg(here, args, 1)?);
                let start = if n == 3 { self.num_arg(here, args, 2)? as usize } else { 1 };
                let (needle, hay) = if name == "SEARCH" { (needle.to_lowercase(), hay.to_lowercase()) } else { (needle, hay) };
                let chars: Vec<char> = hay.chars().collect();
                if start == 0 || start > chars.len() + 1 { return Err("#VALUE!") }
                let rest: String = chars[start - 1..].iter().collect();
                match rest.find(&needle) {
                    Some(byte) => Val::Num((start + rest[..byte].chars().count()) as f64),
                    None => return Err("#VALUE!"),
                }
            }
            "SUBSTITUTE" => {
                between(3, 4)?;
                let (t, old, new) = (self.text_arg(here, args, 0)?, self.text_arg(here, args, 1)?, self.text_arg(here, args, 2)?);
                if old.is_empty() { return Ok(Val::Text(t)) }
                if n == 4 {
                    let which = self.num_arg(here, args, 3)? as usize;
                    match t.match_indices(&old).nth(which.saturating_sub(1)).filter(|_| which > 0) {
                        Some((at, _)) => Val::Text(format!("{}{new}{}", &t[..at], &t[at + old.len()..])),
                        None => Val::Text(t),
                    }
                } else {
                    Val::Text(t.replace(&old, &new))
                }
            }
            "PROPER" => {
                between(1, 1)?;
                let t = self.text_arg(here, args, 0)?;
                let mut out = String::new();
                let mut start = true;
                for c in t.chars() {
                    if c.is_alphabetic() { if start { out.extend(c.to_uppercase()) } else { out.extend(c.to_lowercase()) } start = false } else { out.push(c); start = true }
                }
                Val::Text(out)
            }
            "REPT" => {
                between(2, 2)?;
                let t = self.text_arg(here, args, 0)?;
                let k = self.num_arg(here, args, 1)?;
                if k < 0.0 || (t.len() as f64) * k > 32_767.0 { return Err("#VALUE!") }
                Val::Text(t.repeat(k as usize))
            }
            "TEXTJOIN" => {
                if n < 3 { return Err("#VALUE!") }
                let sep = self.text_arg(here, args, 0)?;
                let skip = self.arg(here, args, 1)?.truth()?;
                let mut parts = Vec::new();
                for a in &args[2..] {
                    for v in self.values(here, a)? {
                        let t = v.text()?;
                        if !(skip && t.is_empty()) { parts.push(t) }
                    }
                }
                Val::Text(parts.join(&sep))
            }
            "VALUE" => { between(1, 1)?; let v = self.arg(here, args, 0)?; Val::Num(match v { Val::Num(x) => x, other => other.num()? }) }
            "TEXT" => { between(2, 2)?; let v = self.arg(here, args, 0)?; match v.num() {
                Ok(x) => Val::Text(when::by_pattern(x, &self.text_arg(here, args, 1)?).ok_or("#VALUE!")?),
                Err(_) => Val::Text(v.text()?),
            } }
            "EXACT" => { between(2, 2)?; Val::Bool(self.text_arg(here, args, 0)? == self.text_arg(here, args, 1)?) }
            // ---- lookups ----
            "VLOOKUP" | "HLOOKUP" => {
                between(3, 4)?;
                let wanted = self.arg(here, args, 0)?;
                let (grid, _, _) = self.grid(here, &args[1])?;
                let index = self.num_arg(here, args, 2)?;
                if index < 1.0 { return Err("#VALUE!") }
                let index = index as usize - 1;
                // TRUE (the default) finds the nearest below in a sorted first column; FALSE wants it exactly.
                let approximate = if n == 4 { self.arg(here, args, 3)?.truth()? } else { true };
                if name == "VLOOKUP" {
                    let first: Vec<Val> = grid.iter().map(|r| r.first().cloned().unwrap_or(Val::Empty)).collect();
                    let row = Self::find_in(&first, &wanted, approximate).ok_or("#N/A")?;
                    grid[row].get(index).cloned().ok_or("#REF!")?
                } else {
                    let first = grid.first().cloned().unwrap_or_default();
                    let col = Self::find_in(&first, &wanted, approximate).ok_or("#N/A")?;
                    grid.get(index).and_then(|r| r.get(col)).cloned().unwrap_or(Val::Empty)
                }
            }
            // Where a cell is, or the formula's own cell; and how many rows or columns a block has.
            "ROW" | "COLUMN" => {
                between(0, 1)?;
                let (r, c) = match args.first() {
                    None => self.me.ok_or("#VALUE!")?,
                    Some(Expr::Cell(_, r, c)) => (*r, *c),
                    Some(Expr::Range(_, from, _)) => *from,
                    Some(_) => return Err("#VALUE!"),
                };
                Val::Num((if name == "ROW" { r } else { c }) as f64 + 1.0)
            }
            "ROWS" | "COLUMNS" => {
                between(1, 1)?;
                let (from, to) = match &args[0] {
                    Expr::Cell(_, r, c) => ((*r, *c), (*r, *c)),
                    Expr::Range(_, from, to) => (*from, *to),
                    _ => return Err("#VALUE!"),
                };
                Val::Num((if name == "ROWS" { to.0 - from.0 } else { to.1 - from.1 }) as f64 + 1.0)
            }
            "MATCH" => {
                between(2, 3)?;
                let wanted = self.arg(here, args, 0)?;
                let list = self.values(here, &args[1])?;
                let kind = if n == 3 { self.num_arg(here, args, 2)? } else { 1.0 };
                Val::Num(Self::find_in(&list, &wanted, kind != 0.0).ok_or("#N/A")? as f64 + 1.0)
            }
            "INDEX" => {
                between(2, 3)?;
                let (grid, rows, cols) = self.grid(here, &args[0])?;
                let r = self.num_arg(here, args, 1)? as usize;
                let c = if n == 3 { self.num_arg(here, args, 2)? as usize } else { 1 };
                // A single row takes its one index as the column.
                let (r, c) = if rows == 1 && n == 2 { (1, r) } else { (r, c) };
                if r == 0 || c == 0 || r > rows || c > cols { return Err("#REF!") }
                grid.get(r - 1).and_then(|row| row.get(c - 1)).cloned().unwrap_or(Val::Empty)
            }
            "XLOOKUP" => {
                between(3, 4)?;
                let wanted = self.arg(here, args, 0)?;
                let list = self.values(here, &args[1])?;
                let out = self.values(here, &args[2])?;
                match Self::find_in(&list, &wanted, false) {
                    Some(i) => out.get(i).cloned().unwrap_or(Val::Empty),
                    None if n == 4 => self.arg(here, args, 3)?,
                    None => return Err("#N/A"),
                }
            }
            // ---- dates (serial numbers, as every spreadsheet keeps them) ----
            "TODAY" | "NOW" => {
                between(0, 0)?;
                let now = chrono::Local::now().naive_local();
                let days = now.and_utc().timestamp().div_euclid(86_400) as f64 + UNIX_SERIAL as f64;
                if name == "TODAY" { Val::when(days.floor(), Some(Kind::Day)) } else { Val::when(days + f64::from(chrono::Timelike::num_seconds_from_midnight(&now)) / 86_400.0, Some(Kind::Moment)) }
            }
            "DATE" => {
                between(3, 3)?;
                let (y, m, d) = (self.num_arg(here, args, 0)? as i64, self.num_arg(here, args, 1)? as i64, self.num_arg(here, args, 2)? as i64);
                let y = if (0..1900).contains(&y) { y + 1900 } else { y };
                Val::when(date_serial(y, m, d), Some(Kind::Day))
            }
            "YEAR" | "MONTH" | "DAY" | "WEEKDAY" => {
                between(1, 2)?;
                let serial = as_date(&self.arg(here, args, 0)?)?;
                let (y, m, d) = date_of(serial);
                Val::Num(match name {
                    "YEAR" => y as f64,
                    "MONTH" => m as f64,
                    "DAY" => d as f64,
                    // Sunday is 1, as by default in every spreadsheet; type 2 counts from Monday.
                    _ => {
                        let sunday_first = (serial.floor() as i64 - 1).rem_euclid(7) + 1;
                        if n == 2 && self.num_arg(here, args, 1)? == 2.0 { ((sunday_first + 5) % 7 + 1) as f64 } else { sunday_first as f64 }
                    }
                })
            }
            "TIME" => {
                between(3, 3)?;
                let all = self.num_arg(here, args, 0)?.trunc() * 3600.0 + self.num_arg(here, args, 1)?.trunc() * 60.0 + self.num_arg(here, args, 2)?.trunc();
                if all < 0.0 { return Err("#NUM!") }
                Val::when(all.rem_euclid(86_400.0) / 86_400.0, Some(Kind::Time))
            }
            "HOUR" | "MINUTE" | "SECOND" => {
                between(1, 1)?;
                let at = as_date(&self.arg(here, args, 0)?)?;
                if at < 0.0 { return Err("#NUM!") }
                let of_day = (at * 86_400.0).round().rem_euclid(86_400.0);
                Val::Num(match name { "HOUR" => (of_day / 3600.0).floor(), "MINUTE" => (of_day / 60.0).floor() % 60.0, _ => of_day % 60.0 })
            }
            "DATEVALUE" => { between(1, 1)?; Val::when(as_date(&self.arg(here, args, 0)?)?.floor(), Some(Kind::Day)) }
            "TIMEVALUE" => { between(1, 1)?; Val::when(self.num_arg(here, args, 0)?.rem_euclid(1.0), Some(Kind::Time)) }
            "DATEDIF" => {
                between(3, 3)?;
                let (from, to) = (as_date(&self.arg(here, args, 0)?)?.floor(), as_date(&self.arg(here, args, 1)?)?.floor());
                if to < from { return Err("#NUM!") }
                let ((y0, m0, d0), (y1, m1, d1)) = (date_of(from), date_of(to));
                // Whole months between them: the last one counts once its day has come.
                let months = (y1 - y0) * 12 + m1 - m0 - i64::from(d1 < d0);
                Val::Num(match self.text_arg(here, args, 2)?.to_ascii_uppercase().as_str() {
                    "D" => to - from,
                    "M" => months as f64,
                    "Y" => (months / 12) as f64,
                    "YM" => (months % 12) as f64,
                    "MD" => to - date_serial(y0, m0 + months, d0),
                    _ => return Err("#NUM!"),
                })
            }
            "WEEKNUM" | "ISOWEEKNUM" => {
                between(1, 2)?;
                let serial = as_date(&self.arg(here, args, 0)?)?.floor();
                let kind = if name == "ISOWEEKNUM" { 21.0 } else if n == 2 { self.num_arg(here, args, 1)? } else { 1.0 };
                let (y, _, _) = date_of(serial);
                Val::Num(if kind == 21.0 {
                    // The week of its Thursday, in that Thursday's year.
                    let thursday = serial - (serial - 2.0).rem_euclid(7.0) + 3.0;
                    ((thursday - date_serial(date_of(thursday).0, 1, 1)) / 7.0).floor() + 1.0
                } else {
                    let first = date_serial(y, 1, 1);
                    let into = if kind == 2.0 { (first - 2.0).rem_euclid(7.0) } else { (first - 1.0).rem_euclid(7.0) };
                    ((serial - first + into) / 7.0).floor() + 1.0
                })
            }
            "DAYS" => { between(2, 2)?; Val::Num((as_date(&self.arg(here, args, 0)?)? - as_date(&self.arg(here, args, 1)?)?).floor()) }
            "EDATE" => {
                between(2, 2)?;
                let (y, m, d) = date_of(as_date(&self.arg(here, args, 0)?)?);
                let add = self.num_arg(here, args, 1)? as i64;
                let (ny, nm) = (y + (m - 1 + add).div_euclid(12), (m - 1 + add).rem_euclid(12) + 1);
                // The same day, or the month's last when it has fewer.
                let last = civil_from_days(days_from_civil(ny + nm / 12, nm % 12 + 1, 1) - 1).2;
                Val::when(date_serial(ny, nm, d.min(last)), Some(Kind::Day))
            }
            "EOMONTH" => {
                between(2, 2)?;
                let (y, m, _) = date_of(as_date(&self.arg(here, args, 0)?)?);
                let add = self.num_arg(here, args, 1)?.trunc() as i64;
                // Day 0 of the month after is the last day of this one.
                Val::when(date_serial(y, m + add + 1, 0), Some(Kind::Day))
            }
            "NETWORKDAYS" | "WORKDAY" => {
                between(2, 3)?;
                let start = as_date(&self.arg(here, args, 0)?)?.floor() as i64;
                let mut off = Vec::new();
                if n == 3 {
                    for v in self.values(here, &args[2])? {
                        match v {
                            Val::Empty => {}
                            Val::Err(e) => return Err(e),
                            v => off.push(as_date(&v)?.floor() as i64),
                        }
                    }
                }
                // Serial 1 is a Sunday; Saturday and Sunday are not work days.
                let works = |d: i64| !matches!((d - 1).rem_euclid(7), 0 | 6) && !off.contains(&d);
                if name == "NETWORKDAYS" {
                    let end = as_date(&self.arg(here, args, 1)?)?.floor() as i64;
                    let (a, b, sign) = if end >= start { (start, end, 1) } else { (end, start, -1) };
                    if b - a > 400_000 { return Err("#NUM!") }
                    Val::Num((sign * (a..=b).filter(|d| works(*d)).count() as i64) as f64)
                } else {
                    let mut left = self.num_arg(here, args, 1)?.trunc() as i64;
                    if left.abs() > 100_000 { return Err("#NUM!") }
                    let step = left.signum();
                    let mut d = start;
                    while left != 0 {
                        d += step;
                        if works(d) { left -= step }
                    }
                    Val::when(d as f64, Some(Kind::Day))
                }
            }
            // A little chart in the cell, as Google Sheets has it: the window draws it from the range; the cell's own value
            // is empty (so sums over it skip it). The kind ("line", "column" or "winloss") is checked here.
            "SPARKLINE" => {
                between(1, 2)?;
                self.numbers(here, &args[..1])?;
                if args.len() == 2 {
                    let kind = self.eval_inner(here, &args[1])?.text()?.to_lowercase();
                    if !matches!(kind.as_str(), "line" | "column" | "winloss") {
                        return Err("#VALUE!");
                    }
                }
                Val::Text(String::new())
            }
            // ---- money: Excel's signs (money paid out is negative), `type` 1 = paid at the start of each period ----
            "PMT" | "PV" | "FV" | "NPER" => {
                between(3, 5)?;
                let (a, b, c) = (self.num_arg(here, args, 0)?, self.num_arg(here, args, 1)?, self.num_arg(here, args, 2)?);
                let rest = if n > 3 { self.num_arg(here, args, 3)? } else { 0.0 };
                let start = if n > 4 { self.num_arg(here, args, 4)? != 0.0 } else { false };
                let v = match name {
                    "PMT" => money::pmt(a, b, c, rest, start),
                    "PV" => money::pv(a, b, c, rest, start),
                    "FV" => money::fv(a, b, c, rest, start),
                    _ => money::nper(a, b, c, rest, start),
                };
                Val::Num(v.ok_or("#NUM!")?)
            }
            "RATE" => {
                between(3, 6)?;
                let (periods, pmt, pv) = (self.num_arg(here, args, 0)?, self.num_arg(here, args, 1)?, self.num_arg(here, args, 2)?);
                let fv = if n > 3 { self.num_arg(here, args, 3)? } else { 0.0 };
                let start = if n > 4 { self.num_arg(here, args, 4)? != 0.0 } else { false };
                let guess = if n > 5 { self.num_arg(here, args, 5)? } else { 0.1 };
                Val::Num(money::rate(periods, pmt, pv, fv, start, guess).ok_or("#NUM!")?)
            }
            "NPV" => {
                if n < 2 {
                    return Err("#VALUE!");
                }
                let rate = self.num_arg(here, args, 0)?;
                let flows = self.numbers(here, &args[1..])?;
                Val::Num(money::npv(rate, &flows).ok_or("#NUM!")?)
            }
            "IRR" => {
                between(1, 2)?;
                let flows = self.numbers(here, &args[..1])?;
                let guess = if n > 1 { self.num_arg(here, args, 1)? } else { 0.1 };
                Val::Num(money::irr(&flows, guess).ok_or("#NUM!")?)
            }
            _ => return Err("#NAME?"),
        })
    }

    /// One of SUBTOTAL's functions over cells already picked.
    fn over(&mut self, how: &str, cells: Vec<Val>) -> Result<Val, &'static str> {
        if let Some(Val::Err(e)) = cells.iter().find(|v| matches!(v, Val::Err(_))) {
            return if how == "COUNT" || how == "COUNTA" { Ok(Val::Num(cells.iter().filter(|v| if how == "COUNT" { v.counts().is_some() } else { !matches!(v, Val::Empty) }).count() as f64)) } else { Err(e) };
        }
        if how == "COUNTA" {
            return Ok(Val::Num(cells.iter().filter(|v| !matches!(v, Val::Empty)).count() as f64));
        }
        let (numbers, kind) = counted(cells.iter());
        if how == "COUNT" {
            return Ok(Val::Num(numbers.len() as f64));
        }
        let args: Vec<Expr> = numbers.iter().map(|n| Expr::Num(*n)).collect();
        let v = if args.is_empty() && matches!(how, "SUM" | "MIN" | "MAX") { Val::Num(0.0) } else { self.call(usize::MAX, how, &args)? };
        let keeps = match how { "SUM" => kind.filter(|k| *k == Kind::Time), "AVERAGE" | "MIN" | "MAX" => kind, _ => None };
        Ok(Val::when(v.num()?, keeps))
    }
}

/// Loans and savings the way Excel works them out. `None` is Excel's #NUM!.
pub mod money {
    fn grow(rate: f64, periods: f64) -> f64 {
        (1.0 + rate).powf(periods)
    }
    fn when(rate: f64, start: bool) -> f64 {
        if start { 1.0 + rate } else { 1.0 }
    }
    fn finite(v: f64) -> Option<f64> {
        v.is_finite().then_some(v)
    }
    /// What is left at the end (Excel's FV), from what there is now (`pv`) and what is paid each period.
    pub fn fv(rate: f64, periods: f64, pmt: f64, pv: f64, start: bool) -> Option<f64> {
        if rate == 0.0 {
            return finite(-(pv + pmt * periods));
        }
        let g = grow(rate, periods);
        finite(-(pv * g + pmt * when(rate, start) * (g - 1.0) / rate))
    }
    /// What a run of payments is worth now (Excel's PV).
    pub fn pv(rate: f64, periods: f64, pmt: f64, fv: f64, start: bool) -> Option<f64> {
        if rate == 0.0 {
            return finite(-(fv + pmt * periods));
        }
        let g = grow(rate, periods);
        finite(-(fv + pmt * when(rate, start) * (g - 1.0) / rate) / g)
    }
    /// The payment each period that pays off `pv` (and leaves `fv`) (Excel's PMT).
    pub fn pmt(rate: f64, periods: f64, pv: f64, fv: f64, start: bool) -> Option<f64> {
        if periods == 0.0 {
            return None;
        }
        if rate == 0.0 {
            return finite(-(pv + fv) / periods);
        }
        let g = grow(rate, periods);
        finite(-(pv * g + fv) * rate / (when(rate, start) * (g - 1.0)))
    }
    /// How many periods it takes (Excel's NPER).
    pub fn nper(rate: f64, pmt: f64, pv: f64, fv: f64, start: bool) -> Option<f64> {
        if rate == 0.0 {
            return if pmt == 0.0 { None } else { finite(-(pv + fv) / pmt) };
        }
        let p = pmt * when(rate, start);
        let ratio = (p - fv * rate) / (p + pv * rate);
        if ratio <= 0.0 {
            return None;
        }
        finite(ratio.ln() / (1.0 + rate).ln())
    }
    /// The rate per period that makes the payments add up (Excel's RATE): Newton's method from `guess`.
    pub fn rate(periods: f64, pmt: f64, pv: f64, fv: f64, start: bool, guess: f64) -> Option<f64> {
        let t = if start { 1.0 } else { 0.0 };
        let f = |r: f64| {
            if r.abs() < 1e-12 {
                pv + pmt * periods + fv
            } else {
                let g = grow(r, periods);
                pv * g + pmt * (1.0 + r * t) * (g - 1.0) / r + fv
            }
        };
        solve(&f, guess)
    }
    /// What later amounts are worth now, the first a period from now (Excel's NPV).
    pub fn npv(rate: f64, flows: &[f64]) -> Option<f64> {
        if rate == -1.0 {
            return None;
        }
        finite(flows.iter().enumerate().map(|(i, v)| v / grow(rate, i as f64 + 1.0)).sum())
    }
    /// The rate at which the flows are worth nothing now, the first today (Excel's IRR).
    pub fn irr(flows: &[f64], guess: f64) -> Option<f64> {
        if !(flows.iter().any(|v| *v > 0.0) && flows.iter().any(|v| *v < 0.0)) {
            return None;
        }
        solve(&|r| flows.iter().enumerate().map(|(i, v)| v / grow(r, i as f64)).sum(), guess)
    }
    /// Where `f` is zero near `guess`: Newton steps with a numeric slope, as spreadsheets do (at most 100 tries).
    pub fn solve(f: &dyn Fn(f64) -> f64, guess: f64) -> Option<f64> {
        let mut x = guess;
        for _ in 0..100 {
            let y = f(x);
            if !y.is_finite() {
                return None;
            }
            if y.abs() < 1e-10 {
                return Some(x);
            }
            let h = 1e-6 * x.abs().max(1e-3);
            let slope = (f(x + h) - f(x - h)) / (2.0 * h);
            if slope == 0.0 || !slope.is_finite() {
                return None;
            }
            let next = x - y / slope;
            if (next - x).abs() < 1e-12 * x.abs().max(1.0) {
                return Some(next);
            }
            x = next;
        }
        (f(x).abs() < 1e-6).then_some(x)
    }
}

/// SUMIF's test: a value to equal, or `">10"`, `"<>done"` and the like.
fn matches_criterion(v: &Val, test: &Val) -> bool {
    let text = test.show();
    let (op, rest) = ["<=", ">=", "<>", "<", ">", "="].iter().find_map(|op| text.strip_prefix(op).map(|r| (*op, r))).unwrap_or(("=", text.as_str()));
    match (v.num().ok().filter(|_| !matches!(v, Val::Text(_) | Val::Empty)), number(rest).or_else(|| when::read(rest).map(|w| w.at))) {
        (Some(a), Some(b)) => match op {
            "<=" => a <= b,
            ">=" => a >= b,
            "<>" => a != b,
            "<" => a < b,
            ">" => a > b,
            _ => a == b,
        },
        _ => {
            let same = v.show().eq_ignore_ascii_case(rest);
            if op == "<>" { !same } else { op == "=" && same }
        }
    }
}

/// Every cell of a sheet worked out, as shown.
pub fn compute(book: &Book<'_>, sheet: &str) -> Vec<Vec<String>> {
    compute_named(book, &Names::new(), sheet)
}

/// Every cell of a sheet worked out, with the workbook's named cells and ranges.
pub fn compute_named(book: &Book<'_>, names: &Names, sheet: &str) -> Vec<Vec<String>> {
    let mut calc = Calc::with_names(book, names);
    let rows = book.get(sheet).map_or(0, |s| s.len());
    let width = book.get(sheet).map_or(0, |s| s.iter().map(Vec::len).max().unwrap_or(0));
    (0..rows).map(|r| (0..width).map(|c| calc.cell(sheet, r, c).show()).collect()).collect()
}

/// The same while filters hide rows: by sheet (from 0, in the order of their names), those that are true.
#[cfg(test)]
pub(crate) fn compute_hidden(book: &Book<'_>, names: &Names, sheet: &str, gone: &[(usize, Vec<bool>)]) -> Vec<Vec<String>> {
    let mut calc = Calc::with_names(book, names);
    calc.hidden = gone;
    let width = book[sheet].iter().map(Vec::len).max().unwrap_or(0);
    (0..book[sheet].len()).map(|r| (0..width).map(|c| calc.cell(sheet, r, c).show()).collect()).collect()
}

/// Excel's Goal Seek: the number for the `changing` cell that makes the formula in `target` come to `want`, both on
/// `sheet`. Nothing is written; `None` when no number does it (the formula does not depend on the cell, or it never
/// reaches the value). The changing cell must hold a value, not a formula.
pub fn goal_seek(book: &Book<'_>, names: &Names, sheet: &str, target: (usize, usize), want: f64, changing: (usize, usize)) -> Result<f64, &'static str> {
    let rows = *book.get(sheet).ok_or("That sheet is not in the workbook.")?;
    let held = rows.get(target.0).and_then(|r| r.get(target.1)).map_or("", String::as_str);
    if !held.starts_with('=') {
        return Err("The cell to set needs a formula.");
    }
    let now = rows.get(changing.0).and_then(|r| r.get(changing.1)).map_or("", String::as_str);
    if now.starts_with('=') {
        return Err("The cell to change needs a number, not a formula.");
    }
    let mut copy = rows.to_vec();
    if copy.len() <= changing.0 {
        copy.resize(changing.0 + 1, Vec::new());
    }
    if copy[changing.0].len() <= changing.1 {
        copy[changing.0].resize(changing.1 + 1, String::new());
    }
    let mut works = |x: f64| -> f64 {
        copy[changing.0][changing.1] = format!("{x}");
        let mut with: Book = book.clone();
        with.insert(sheet, copy.as_slice());
        match Calc::with_names(&with, names).cell(sheet, target.0, target.1) {
            Val::Num(n) => n - want,
            Val::Bool(b) => f64::from(u8::from(b)) - want,
            _ => f64::NAN,
        }
    };
    let start = number(now).unwrap_or(0.0);
    let before = works(start);
    let other = works(start + 1.0);
    if before.is_finite() && other.is_finite() && before == other && works(start * 2.0 + 10.0) == before {
        return Err("The formula does not change with that cell.");
    }
    let cell = std::cell::RefCell::new(works);
    let f = |x: f64| (cell.borrow_mut())(x);
    let close = 1e-7 * want.abs().max(1.0);
    for guess in [start, 0.0, 1.0, -1.0, 100.0, -100.0, 10_000.0] {
        if let Some(x) = money::solve(&f, guess) {
            if f(x).abs() <= close {
                return Ok(x);
            }
        }
    }
    // A formula with steps (ROUND, INT, IF) has no slope to follow: find two numbers either side of the value, going
    // out from where the cell is now, and halve the gap between them.
    let at_start = f(start);
    let mut reach = start.abs().max(1.0) * 0.01;
    for _ in 0..80 {
        for x in [start + reach, start - reach] {
            let y = f(x);
            if y.is_finite() && at_start.is_finite() && (y == 0.0 || (y < 0.0) != (at_start < 0.0)) {
                return halve(&f, start, at_start, x, y).filter(|x| f(*x).abs() <= 1e-3 * want.abs().max(1.0)).ok_or("No number in that cell gives that value.");
            }
        }
        reach *= 2.0;
    }
    Err("No number in that cell gives that value.")
}

/// Halving the gap between `a` and `b`, where `f` is on either side of zero, until it is zero or the gap is gone.
fn halve(f: &dyn Fn(f64) -> f64, mut a: f64, mut fa: f64, mut b: f64, mut fb: f64) -> Option<f64> {
    for _ in 0..200 {
        if fb == 0.0 {
            return Some(b);
        }
        let m = a + (b - a) / 2.0;
        if m == a || m == b {
            return Some(if fa.abs() < fb.abs() { a } else { b });
        }
        let fm = f(m);
        if !fm.is_finite() {
            return None;
        }
        if (fm < 0.0) == (fa < 0.0) && fm != 0.0 {
            a = m;
            fa = fm;
        } else {
            b = m;
            fb = fm;
        }
    }
    Some(b)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sheet(rows: &[&[&str]]) -> Vec<Vec<String>> {
        rows.iter().map(|r| r.iter().map(|c| (*c).to_owned()).collect()).collect()
    }

    #[test]
    fn numbers_and_names_read_as_people_write_them() {
        assert_eq!(number("1,200.50"), Some(1200.5));
        assert_eq!(number("$40"), Some(40.0));
        assert_eq!(number("12%"), Some(0.12));
        assert_eq!(number("-3"), Some(-3.0));
        assert_eq!(number("Hotel"), None);
        assert_eq!(parse_cell("B2"), Some((1, 1)));
        assert_eq!(parse_cell("$AA$10"), Some((9, 26)));
        assert_eq!(parse_cell("A0"), None);
        assert_eq!(column_name(0), "A");
        assert_eq!(column_name(27), "AB");
        assert_eq!(cell_name(1, 3), "D2");
        assert_eq!(show_number(0.1 + 0.2), "0.3");
        assert_eq!(show_number(1e20), "100000000000000000000");
    }

    #[test]
    fn the_budget_from_the_design_works_out() {
        let budget = sheet(&[
            &["Item", "Qty", "Unit", "Total", "Per person"],
            &["Hotel", "14", "320", "=B2*C2", "=ROUND(D2/People!$B$1,2)"],
            &["Terrace venue", "1", "620", "=B3*C3", "=ROUND(D3/People!B1,2)"],
            &["Lunch", "=People!B1", "$40", "=B4*C4", "=ROUND(D4/People!B1,2)"],
            &["Total", "", "", "=SUM(D2:D4)", "=SUM(E2:E4)"],
            &["Left", "", "", "=6000-D5", "=IF(D6<0,\"over\",\"within budget\")"],
        ]);
        let people = sheet(&[&["People", "8"]]);
        let book: Book = [("Budget", budget.as_slice()), ("People", people.as_slice())].into_iter().collect();
        let out = compute(&book, "Budget");
        assert_eq!(out[1][3], "4480");
        assert_eq!(out[3][3], "320");
        assert_eq!(out[4][3], "5420");
        assert_eq!(out[4][4], "677.5");
        assert_eq!(out[5][3], "580");
        assert_eq!(out[5][4], "within budget");
    }

    #[test]
    fn functions_errors_and_loops() {
        let s = sheet(&[
            &["3", "x", "", "=A1/C1", "=A1+B1"],
            &["5", "done", "=A3", "=C2", "=NOPE(1)"],
            &["=C2", "=AVERAGE(A1:A2)", "=COUNT(A1:B2)", "=COUNTA(A1:B2)", "=MAX(A1:A2)&\" max\""],
            &["=SUMIF(A1:A2,\">4\")", "=COUNTIF(B1:B2,\"done\")", "=AND(A1>1,A2>4)", "=OR(FALSE,0)", "=UPPER(B2)&LEN(B2)"],
            &["=2^3^2", "=-2^2", "=50%*10", "=\"a\"=\"A\"", "=ROUND(2.5)+ROUND(-2.5)"],
        ]);
        let book: Book = [("S", s.as_slice())].into_iter().collect();
        let out = compute(&book, "S");
        assert_eq!(out[0][3], "#DIV/0!");
        assert_eq!(out[0][4], "#VALUE!", "text in arithmetic");
        assert_eq!(out[1][2], "#CYCLE!");
        assert_eq!(out[2][0], "#CYCLE!");
        assert_eq!(out[1][4], "#NAME?");
        assert_eq!((out[2][1].as_str(), out[2][2].as_str(), out[2][3].as_str(), out[2][4].as_str()), ("4", "2", "4", "5 max"));
        assert_eq!((out[3][0].as_str(), out[3][1].as_str(), out[3][2].as_str(), out[3][3].as_str(), out[3][4].as_str()), ("5", "1", "TRUE", "FALSE", "DONE4"));
        assert_eq!((out[4][0].as_str(), out[4][1].as_str(), out[4][2].as_str(), out[4][3].as_str(), out[4][4].as_str()), ("512", "4", "5", "TRUE", "0"));
        let missing: Book = [("S", sheet(&[&["=Other!A1"]]).leak() as &[Vec<String>])].into_iter().collect();
        assert_eq!(compute(&missing, "S")[0][0], "#REF!");
    }

    #[test]
    fn lookups_conditions_text_and_dates() {
        let s = sheet(&[
            &["Fruit", "Price", "Kind", "Sold"],
            &["Apple", "3", "tree", "10"],
            &["Banana", "1", "plant", "40"],
            &["Cherry", "6", "tree", "5"],
            &["=VLOOKUP(\"banana\",A2:C4,2,FALSE)", "=VLOOKUP(4,B2:B4,1)", "=INDEX(A2:C4,3,1)", "=MATCH(\"Cherry\",A2:A4,0)", "=XLOOKUP(\"Kiwi\",A2:A4,B2:B4,\"none\")"],
            &["=SUMIFS(D2:D4,C2:C4,\"tree\",B2:B4,\">4\")", "=COUNTIFS(C2:C4,\"tree\")", "=IFERROR(1/0,\"oops\")", "=AVERAGEIF(C2:C4,\"tree\",D2:D4)", "=SUMPRODUCT(B2:B4,D2:D4)"],
            &["=LEFT(\"Mobius\",3)", "=MID(\"Mobius\",3,2)", "=FIND(\"b\",\"Mobius\")", "=SUBSTITUTE(\"a-b-c\",\"-\",\"+\",2)", "=TEXTJOIN(\", \",TRUE,A2:A4)"],
            &["=DATE(2026,12,6)", "=YEAR(\"2026-12-06\")", "=WEEKDAY(DATE(2026,12,6))", "=DAY(EDATE(DATE(2026,1,31),1))", "=DAYS(\"2026-12-25\",\"2026-12-06\")"],
            &["=MEDIAN(D2:D4)", "=ROUND(STDEV(2,4,4,4,5,5,7,9),3)", "=LARGE(D2:D4,2)", "=MOD(-3,5)", "=PROPER(\"hello wide world\")"],
            &["=IFS(B2>5,\"dear\",B2>2,\"fair\")", "=SWITCH(C3,\"tree\",1,\"plant\",2,0)", "=ISBLANK(Z9)", "=HLOOKUP(\"Kind\",A1:D4,2,FALSE)", "=VLOOKUP(\"Kiwi\",A2:B4,2,FALSE)"],
            &["=MAXIFS(D2:D4,C2:C4,\"tree\")", "=MINIFS(D2:D4,C2:C4,\"tree\")", "=MAXIFS(D2:D4,C2:C4,\"rock\")", "=MINIFS(B2:B4,D2:D4,\">5\")", "=AVERAGEIFS(B2:B4,C2:C4,\"tree\")"],
        ]);
        let book: Book = [("S", s.as_slice())].into_iter().collect();
        let out = compute(&book, "S");
        let row = |r: usize| out[r].iter().map(String::as_str).collect::<Vec<_>>();
        assert_eq!(row(4), ["1", "1", "Cherry", "3", "none"]);
        assert_eq!(row(5), ["5", "2", "oops", "7.5", "100"]);
        assert_eq!(row(6), ["Mob", "bi", "3", "a-b+c", "Apple, Banana, Cherry"]);
        assert_eq!(row(7), ["2026-12-06", "2026", "1", "28", "19"]);
        assert_eq!(row(8), ["10", "2.138", "10", "2", "Hello Wide World"]);
        assert_eq!(row(9), ["fair", "2", "TRUE", "tree", "#N/A"]);
        assert_eq!(row(10), ["10", "5", "0", "1", "4.5"]);
    }
    #[test]
    fn days_and_times_typed_in_cells_count() {
        let s = sheet(&[
            &["Due", "Paid", "Start", "End", "Hours"],
            &["2026-12-06", "2026-12-20", "9:00", "17:30", "=D2-C2"],
            &["2026-11-15", "1/5/2027", "9:30 AM", "6:15 PM", "=D3-C3"],
            &["=A2+30", "=B2-A2", "=MAX(A2:A3)", "=SUM(E2:E3)", "=SUM(E2:E3)*24"],
            &["=A2<DATE(2026,12,7)", "=IF(B3>\"2026-12-31\",\"next year\",\"this year\")", "=COUNTIF(A2:A3,\">\"&A3)", "=COUNT(A2:D3)", "=AVERAGE(C2:C3)"],
            &["=MONTH(B3)", "=\"Due \"&A2", "=TEXT(A2,\"d mmm yyyy\")", "=A2=DATE(2026,12,6)", "=VLOOKUP(DATE(2026,11,15),A2:B3,2,FALSE)"],
            &["=DATEDIF(\"2020-02-29\",A2,\"Y\")", "=HOUR(D3)&\":\"&MINUTE(D3)", "=TIME(8,45,0)+C2", "=A2+D2", "=C2-D2"],
            &["=ISNUMBER(A2)", "=ISTEXT(A2)", "=SUMIF(A2:A3,A2,E2:E3)", "=WEEKNUM(A2)", "=ISOWEEKNUM(\"2027-01-01\")"],
            &["=MAXIFS(A2:A3,A2:A3,\"<2026-12-01\")", "=EOMONTH(A2,0)", "=B2-1", "=A2*1", "=A2+0.5"],
        ]);
        let book: Book = [("S", s.as_slice())].into_iter().collect();
        let out = compute(&book, "S");
        let row = |r: usize| out[r].iter().map(String::as_str).collect::<Vec<_>>();
        assert_eq!((row(1)[4], row(2)[4]), ("8:30", "8:45"));
        assert_eq!(row(3), ["2027-01-05", "14", "2026-12-06", "17:15", "17.25"]);
        assert_eq!(row(4), ["TRUE", "next year", "1", "8", "9:15"]);
        assert_eq!(row(5), ["1", "Due 2026-12-06", "6 Dec 2026", "TRUE", "1/5/2027"]);
        assert_eq!(row(6), ["6", "18:15", "17:45", "2026-12-06 17:30", "-8:30"]);
        assert_eq!(row(7), ["TRUE", "FALSE", "8:30", "50", "53"]);
        assert_eq!(row(8), ["2026-11-15", "2026-12-31", "2026-12-19", "46362", "2026-12-06 12:00"]);
    }

    #[test]
    fn an_empty_cell_is_no_words_and_no_number() {
        let s = sheet(&[&["", "x", "0"]]);
        let book: Book = [("S", s.as_slice())].into_iter().collect();
        let mut calc = Calc::new(&book);
        for (f, want) in [("A1=\"\"", "TRUE"), ("\"\"=A1", "TRUE"), ("A1<>\"\"", "FALSE"), ("A9=\"\"", "TRUE"), ("B1=\"\"", "FALSE"), ("C1=\"\"", "FALSE"), ("A1=0", "TRUE"), ("A1<B1", "TRUE"), ("IF(A1=\"\",\"none\",A1)", "none")] {
            assert_eq!(calc.formula("S", f).show(), want, "{f}");
        }
    }

    #[test]
    fn a_lost_reference_and_a_sheet_with_an_apostrophe_read() {
        let s = sheet(&[&["4"]]);
        let book: Book = [("Ann's", s.as_slice())].into_iter().collect();
        let mut calc = Calc::new(&book);
        assert_eq!(calc.formula("Ann's", "'Ann''s'!A1*2").show(), "8");
        assert_eq!(calc.formula("Ann's", "SUM(#REF!)+A1").show(), "#REF!");
    }

    #[test]
    fn groups_compare_as_in_excel() {
        let s = sheet(&[
            &["Before", "After", "Yes", "No"], &["24", "30", "58", "35"], &["19", "35", "11", "25"], &["31", "29", "10", "23"], &["28", "38", "", ""], &["22", "33", "", ""], &["27", "41", "", ""], &["", "36", "n/a", ""],
            &["45.35185185", "47.64814815"], &["17.55555556", "18.44444444"], &["16.09259259", "16.90740741"],
        ]);
        let book: Book = [("S", s.as_slice())].into_iter().collect();
        let mut calc = Calc::new(&book);
        let mut near = |f: &str, want: f64| match calc.formula("S", f) {
            Val::Num(n) => assert!((n - want).abs() < 1e-7, "{f} is {n}, not {want}"),
            other => panic!("{f} is {other:?}, not {want}"),
        };
        near("T.TEST(A2:A8,B2:B8,2,3)", 0.002_577_912_2);
        near("TTEST(A2:A8,B2:B8,1,3)", 0.001_288_956_1);
        near("T.TEST(A2:A7,B2:B8,2,2)", 0.002_392_324_0);
        near("T.TEST(A2:A8,B2:B8,2,1)", 0.017_766_372_1);
        near("F.TEST(A2:A8,B2:B8)", 0.946_333_962_1);
        near("CHISQ.TEST(C2:D4,A9:B11)", 0.000_308_910_4);
        near("CONFIDENCE.T(0.05,STDEV.S(A2:A8),COUNT(A2:A8))", 4.570_369_523_1);
        near("CORREL(A2:A8,B2:B8)", -0.033_039_307_0);
        near("SLOPE(B2:B8,A2:A8)", -0.035_149_384_9);
        near("INTERCEPT(B2:B8,A2:A8)", 35.217_926_186_3);
        near("RSQ(B2:B8,A2:A8)", 0.001_091_595_8);
        near("DEVSQ(A2:A8)", 94.833_333_333_3);
        near("PERCENTILE(B2:B8,0.4)", 33.8);
        near("QUARTILE.INC(B2:B8,3)", 37.0);
        near("T.DIST.2T(2,10)", 0.073_388_034_8);
        near("TDIST(2,10,1)", 0.036_694_017_4);
        near("T.DIST.RT(-1.3,7)", 1.0 - 0.117_383_917_7);
        near("T.INV.2T(0.05,9.7)", 2.262_157_162_8);
        near("F.DIST.RT(3.2,2,15)", 0.069_595_497_4);
        near("CHISQ.DIST.RT(3.84,1)", 0.050_043_521_2);
        near("BETA.INV(0.05,2.5,0.5)", 0.430_741_468_1);
        let mut show = |f: &str| calc.formula("S", f).show();
        assert_eq!(show("T.TEST(A2:A7,B2:B8,2,1)"), "#N/A", "pairs of ranges not as long");
        assert_eq!(show("T.TEST(A2:A2,B2:B8,2,3)"), "#DIV/0!");
        assert_eq!(show("T.TEST(A2:A8,B2:B8,3,3)"), "#NUM!");
        assert_eq!(show("CHISQ.TEST(C2:D4,A9:B10)"), "#N/A");
        assert_eq!(show("CORREL(A2:A3,D7:D8)"), "#DIV/0!");
        assert_eq!(show("PERCENTILE(B2:B8,1.2)"), "#NUM!");
        // Whole columns, far past where the sheet ends.
        let top: Book = [("S", &s[..8])].into_iter().collect();
        assert_eq!(Calc::new(&top).formula("S", "ROUND(T.TEST(A2:A900,B2:B900,2,1),6)").show(), "0.017766");
    }

    #[test]
    fn subtotals_leave_each_other_out_and_a_formula_knows_its_place() {
        let s = sheet(&[
            &["2", "=ROW()", "=COLUMN()"],
            &["3", "=ROW(A9)", "=ROWS(A1:C4)*COLUMNS(A1:C4)"],
            &["=SUBTOTAL(9,A1:A2)", "=B1+ROW()", "=ROW()-ROW(A1)"],
            &["10", "word", ""],
            &["=SUBTOTAL(9,A4:A4)", "=SUBTOTAL(103,B4:C4)", "=SUBTOTAL(12,A1:A2)"],
            &["=SUBTOTAL(109,A1:A5)", "=SUBTOTAL(1,A1:A5)", "=SUBTOTAL(4,A1:A5)"],
        ]);
        let book: Book = [("S", s.as_slice())].into_iter().collect();
        let out = compute(&book, "S");
        let row = |r: usize| out[r].iter().map(String::as_str).collect::<Vec<_>>();
        assert_eq!(row(0), ["2", "1", "3"]);
        assert_eq!(row(1), ["3", "9", "12"]);
        assert_eq!(row(2), ["5", "4", "2"]);
        assert_eq!(row(4), ["10", "1", "#VALUE!"]);
        assert_eq!(row(5), ["15", "5", "10"]);
    }

    #[test]
    fn loans_and_savings_match_excel() {
        let money = sheet(&[
            &["=ROUND(PMT(5%/12,360,200000),4)", "=ROUND(FV(6%/12,10,-200,-500,1),4)", "=ROUND(PV(8%/12,240,500),2)"],
            &["=ROUND(NPER(1%,-100,-1000,10000,1),6)", "=ROUND(RATE(48,-200,8000),8)", "=ROUND(NPV(10%,-10000,3000,4200,6800),4)"],
            &["-70000", "12000", "15000", "18000", "21000", "26000", "=ROUND(IRR(A3:F3),6)", "=PMT(0,12,1200)", "=IRR(A4:B4)"],
            &["5", "6"],
        ]);
        let book: Book = [("Money", money.as_slice())].into_iter().collect();
        let out = compute(&book, "Money");
        assert_eq!(out[0][..3], ["-1073.6432", "2581.4034", "-59777.15"]);
        assert_eq!(out[1][..3], ["59.673866", "0.00770147", "1188.4434"]);
        assert_eq!(out[2][6..], ["0.086631", "-100", "#NUM!"]);
    }
    #[test]
    fn a_long_chain_of_formulas_is_worked_out_whichever_way_it_points() {
        let rows = 5_000;
        let down: Vec<Vec<String>> = (1..=rows).map(|r| vec!["1".to_owned(), if r == rows { format!("=A{r}") } else { format!("=B{}+A{r}", r + 1) }, format!("=SUM(C{}:C{})", r + 1, rows + 1)]).collect();
        let book: Book = [("S", down.as_slice())].into_iter().collect();
        let out = compute(&book, "S");
        assert_eq!((out[0][1].as_str(), out[rows - 1][1].as_str()), ("5000", "1"));
        assert_eq!(out[0][2], "0");
        let mut ring = down;
        ring[rows - 1][1] = "=B1".into();
        let book: Book = [("S", ring.as_slice())].into_iter().collect();
        assert!(compute(&book, "S").iter().all(|r| r[1] == "#CYCLE!"), "a loop, however long, is one");
    }
    #[test]
    fn a_sparkline_cell_is_empty_and_checks_its_kind() {
        let data = sheet(&[
            &["3", "5", "2", "8"],
            &["=SPARKLINE(A1:D1)", "=SPARKLINE(A1:D1,\"column\")", "=SPARKLINE(A1:D1,\"pie\")", "=SUM(A1:D1,A2:B2)"],
        ]);
        let book: Book = [("Data", data.as_slice())].into_iter().collect();
        let out = compute(&book, "Data");
        assert_eq!(out[1], ["", "", "#VALUE!", "18"]);
    }
    #[test]
    fn goal_seek_finds_the_number_that_gives_the_value() {
        let loan = sheet(&[
            &["Rate", "5%"],
            &["Years", "30"],
            &["Amount", "200000"],
            &["Payment", "=-PMT(B1/12,B2*12,B3)"],
            &["Square", "3", "=B6*B6"],
            &["", "", "=ROUND(-PMT(B1/12,B2*12,B3),2)"],
        ]);
        let book: Book = [("Loan", loan.as_slice())].into_iter().collect();
        // What can be borrowed for 1,500 a month?
        let amount = goal_seek(&book, &Names::new(), "Loan", (3, 1), 1500.0, (2, 1)).unwrap();
        assert_eq!(show_number((amount * 100.0).round() / 100.0), "279422.43");
        // Rounded to the cent, the formula has steps; the amount still comes out.
        let rounded = goal_seek(&book, &Names::new(), "Loan", (5, 2), 1500.0, (2, 1)).unwrap();
        assert!((rounded - 279_422.43).abs() < 1.0, "{rounded}");
        let rate = goal_seek(&book, &Names::new(), "Loan", (3, 1), 1200.0, (0, 1)).unwrap();
        assert!((rate - 0.060_07).abs() < 0.000_01, "{rate}");
        // B6 is empty: the square is 49 at 7 (or -7).
        let side = goal_seek(&book, &Names::new(), "Loan", (4, 2), 49.0, (5, 1)).unwrap();
        assert!((side.abs() - 7.0).abs() < 1e-6, "{side}");
        assert!(goal_seek(&book, &Names::new(), "Loan", (3, 1), 1500.0, (4, 1)).is_err(), "the payment does not use B5");
        assert!(goal_seek(&book, &Names::new(), "Loan", (2, 1), 1500.0, (0, 1)).is_err(), "B3 holds no formula");
        assert!(goal_seek(&book, &Names::new(), "Loan", (4, 2), -4.0, (5, 1)).is_err(), "no square is negative");
    }
    #[test]
    fn named_cells_and_ranges_work_in_formulas() {
        let budget = sheet(&[&["Item", "Cost"], &["Hotel", "4480"], &["Lunch", "320"], &["Total", "=SUM(Costs)*(1+Tax)"], &["Count", "=COUNT(costs)", "=Nobody"]]);
        let rates = sheet(&[&["Tax", "10%"]]);
        let book: Book = [("Budget", budget.as_slice()), ("Rates", rates.as_slice())].into_iter().collect();
        let names: Names = [("costs".to_owned(), ("Budget".to_owned(), (1, 1), (2, 1))), ("tax".to_owned(), ("Rates".to_owned(), (0, 1), (0, 1)))].into_iter().collect();
        let out = compute_named(&book, &names, "Budget");
        assert_eq!(out[3][1], "5280");
        assert_eq!(out[4][1], "2");
        assert_eq!(out[4][2], "#NAME?");
        assert_eq!(compute(&book, "Budget")[3][1], "#NAME?");
        assert!(is_name("Tax_rate") && is_name("_q.1") && is_name("Café"));
        assert!(!is_name("B2") && !is_name("TAX2026") && !is_name("true") && !is_name("2x") && !is_name("a b") && !is_name(""));
    }
}
