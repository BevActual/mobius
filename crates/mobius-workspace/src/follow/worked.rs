//! What a document says that can be worked out again (docs/guide/second-look.md): the p value of a test, from the test
//! beside it. A second route to the same number, no model. It allows for rounding of everything written, and stays quiet
//! where the words say something that would change the answer (one-sided, corrected for many tests).
use serde_json::{Value, json};

use crate::stats::{chi_above, f_above, t_both};

/// More than this and the first few say enough.
const MOST: usize = 5;
/// What may stand between a test and its p value: "95% CI [0.2, 1.4], d = 0.98".
const BETWEEN: usize = 90;

#[derive(Debug, Clone, Copy, PartialEq)]
enum Test {
    T(f64),
    F(f64, f64),
    Chi(f64),
    Z,
    R(f64),
}

/// A test as written: "t(22) = 2.41", its value and half of its last place.
#[derive(Debug, Clone, Copy)]
struct Said {
    test: Test,
    value: f64,
    half: f64,
    from: usize,
    to: usize,
}

/// "= .012": how a p value is written, and where.
#[derive(Debug, Clone, Copy)]
struct Chance {
    sign: char,
    value: f64,
    places: usize,
    /// ".012", not "0.012".
    bare: bool,
    /// "1.2 × 10⁻⁵": read, but not written over.
    power: bool,
    from: usize,
    to: usize,
}

/// A line as it reads on the page: no emphasis, math marks or escapes. `math` says which characters stood in `$…$`.
struct Line {
    chars: Vec<char>,
    math: Vec<bool>,
}

impl Line {
    fn of(raw: &str) -> Line {
        let raw = raw.replace("&lt;", "<").replace("&gt;", ">").replace("\\times", "×").replace("\\chi", "χ").replace("\\leq", "≤").replace("\\lt", "<");
        let paired = raw.matches('$').count() >= 2;
        let (mut chars, mut math, mut inside) = (vec![], vec![], false);
        for c in raw.chars() {
            match c {
                '$' if paired => inside = !inside,
                '*' | '_' | '`' | '\\' | '{' | '}' | '$' => {}
                _ => {
                    chars.push(c);
                    math.push(inside);
                }
            }
        }
        Line { chars, math }
    }
    fn at(&self, i: usize) -> char {
        self.chars.get(i).copied().unwrap_or('\n')
    }
    fn text(&self, from: usize, to: usize) -> String {
        self.chars.get(from..to.min(self.chars.len())).into_iter().flatten().collect()
    }
    fn past_space(&self, mut i: usize) -> usize {
        while self.at(i) != '\n' && self.at(i).is_whitespace() {
            i += 1;
        }
        i
    }
    /// By itself: not the end of a longer word.
    fn starts(&self, i: usize) -> bool {
        i == 0 || !self.at(i - 1).is_alphanumeric()
    }
    /// A number: its value, how many places it is written to, whether it starts at the point, and where it ends.
    fn number(&self, from: usize) -> Option<(f64, usize, bool, usize)> {
        let mut i = from;
        let minus = matches!(self.at(i), '-' | '−' | '–');
        if minus {
            i = self.past_space(i + 1);
        }
        let start = i;
        while self.at(i).is_ascii_digit() {
            i += 1;
        }
        let whole = i - start;
        let mut places = 0;
        if self.at(i) == '.' && self.at(i + 1).is_ascii_digit() {
            i += 1;
            while self.at(i).is_ascii_digit() {
                i += 1;
                places += 1;
            }
        }
        if i == start {
            return None;
        }
        // "1,204" is one number, and "2,4" may be 2.4 where the writer is from: neither is read here.
        if self.at(i) == ',' && self.at(i + 1).is_ascii_digit() {
            return None;
        }
        let value: f64 = self.text(start, i).parse().ok()?;
        Some((if minus { -value } else { value }, places, whole == 0, i))
    }
}

/// The numbers of "(2, 27)" or "(1, N = 40)", from its text.
fn degrees(text: &str) -> Vec<f64> {
    text.split([',', ';']).map_while(|p| p.trim().trim_start_matches("df").trim_start_matches([' ', '=']).parse().ok()).collect()
}

fn test_at(l: &Line, i: usize) -> Option<Said> {
    if !l.starts(i) {
        return None;
    }
    let name = l.at(i);
    let mut j = i + 1;
    match name {
        't' | 'F' | 'z' | 'Z' | 'r' => {}
        'χ' | 'Χ' | 'X' => {
            if l.at(j) == '^' {
                j += 1;
            }
            if !matches!(l.at(j), '2' | '²') {
                return None;
            }
            j += 1;
        }
        _ => return None,
    }
    let mut dfs = vec![];
    let open = l.past_space(j);
    if l.at(open) == '(' {
        let close = (open..(open + 40).min(l.chars.len())).find(|k| l.at(*k) == ')')?;
        dfs = degrees(&l.text(open + 1, close));
        j = close + 1;
    } else if name == 'F' && l.at(j).is_ascii_digit() {
        // "F₂,₂₇ = 5.1", its small numbers written plain.
        let end = (j..).find(|k| !matches!(l.at(*k), '0'..='9' | ',' | '.' | ' ')).unwrap_or(j);
        dfs = degrees(&l.text(j, end));
        j = end;
    }
    let sign = l.past_space(j);
    if l.at(sign) != '=' {
        return None;
    }
    let (value, places, _, end) = l.number(l.past_space(sign + 1))?;
    let value = value.abs();
    let good = |d: f64| d > 0.0 && d.is_finite();
    let test = match (name, dfs.as_slice()) {
        ('t', [d]) if good(*d) => Test::T(*d),
        ('F', [a, b]) if good(*a) && good(*b) => Test::F(*a, *b),
        ('χ' | 'Χ' | 'X', [d, ..]) if good(*d) => Test::Chi(*d),
        ('z' | 'Z', []) => Test::Z,
        ('r', [d]) if good(*d) && value < 1.0 => Test::R(*d),
        _ => return None,
    };
    Some(Said { test, value, half: 0.5 * 0.1_f64.powi(i32::try_from(places).ok()?), from: i, to: end })
}

fn chance_at(l: &Line, i: usize) -> Option<Chance> {
    if !matches!(l.at(i), 'p' | 'P') || !l.starts(i) {
        return None;
    }
    let mut j = i + 1;
    if matches!(l.at(j), '-' | ' ') && l.text(j + 1, j + 6) == "value" {
        j += 6;
    }
    let from = l.past_space(j);
    let mut after = from + 1;
    let sign = match (l.at(from), l.at(after)) {
        ('=', _) => '=',
        ('<' | '≤', next) => {
            after += usize::from(next == '=');
            '<'
        }
        ('>' | '≥', next) => {
            after += usize::from(next == '=');
            '>'
        }
        _ => return None,
    };
    let (mut value, places, bare, mut to) = l.number(l.past_space(after))?;
    let mut power = false;
    let next = l.past_space(to);
    if matches!(l.at(next), '×' | 'x' | '·') || matches!(l.at(to), 'e' | 'E') {
        let mut k = to + 1;
        if !matches!(l.at(to), 'e' | 'E') {
            let ten = l.past_space(next + 1);
            if l.at(ten) != '1' || l.at(ten + 1) != '0' {
                return None;
            }
            k = ten + 2 + usize::from(l.at(ten + 2) == '^');
        }
        // "10⁻⁵" as well as "10^-5".
        let small = |c: char| match c { '⁻' | '−' | '–' => '-', '⁰' => '0', '¹' => '1', '²' => '2', '³' => '3', '⁴'..='⁹' => char::from_digit(c as u32 - '⁰' as u32, 10).unwrap_or(c), c => c };
        let end = (k..).find(|e| !matches!(small(l.at(*e)), '0'..='9' | '-')).unwrap_or(k);
        let exponent: i32 = l.text(k, end).chars().map(small).collect::<String>().parse().ok()?;
        value *= 10_f64.powi(exponent);
        (power, to) = (true, end);
    }
    // "p = 5%" and "p = 2.4 bar" are something else.
    ((0.0..=1.0).contains(&value) && l.at(l.past_space(to)) != '%').then_some(Chance { sign, value, places, bare, power, from, to })
}

impl Said {
    /// The chance by the test's own table, for a value this far out.
    fn chance(&self, value: f64) -> f64 {
        match self.test {
            Test::T(df) => t_both(value, df),
            Test::F(a, b) => f_above(value, a, b),
            Test::Chi(df) => chi_above(value, df),
            Test::Z => chi_above(value * value, 1.0),
            Test::R(df) => t_both(value * (df / (1.0 - value * value)).sqrt(), df),
        }
    }
    /// The least and most it can be, with the value rounded as written.
    fn reach(&self) -> (f64, f64) {
        let top = if matches!(self.test, Test::R(_)) { (self.value + self.half).min(0.999_999_9) } else { self.value + self.half };
        (self.chance(top), self.chance((self.value - self.half).max(0.0)))
    }
    fn has_sides(&self) -> bool {
        matches!(self.test, Test::T(_) | Test::Z | Test::R(_))
    }
}

impl Chance {
    fn fits(&self, (low, high): (f64, f64)) -> bool {
        const HAIR: f64 = 1e-9;
        match self.sign {
            '<' => low < self.value + HAIR,
            '>' => high > self.value - HAIR,
            _ if self.power => low <= self.value * 1.1 && high >= self.value * 0.9,
            _ => {
                let half = 0.5 * 0.1_f64.powi(i32::try_from(self.places).unwrap_or(9));
                low <= self.value + half + HAIR && high >= self.value - half - HAIR
            }
        }
    }
    /// The right one, written as this one is: "= .025", "< .001".
    fn written(&self, p: f64, spaced: bool) -> String {
        let places = self.places.max(3);
        let (sign, number) = if p < 0.001 { ('<', "0.001".to_owned()) } else { ('=', format!("{p:.places$}")) };
        let number = if self.bare { number.trim_start_matches('0') } else { &number };
        format!("{sign}{}{number}", if spaced { " " } else { "" })
    }
}

fn says(all: &str, words: &[&str]) -> bool {
    words.iter().any(|w| all.contains(w))
}

/// Whether what stands between a test and a p value lets them belong together.
fn together(l: &Line, from: usize, to: usize) -> bool {
    let between = l.text(from, to);
    let mut depth = 0;
    for c in between.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth -= 1,
            _ => {}
        }
        if depth < 0 {
            return false;
        }
    }
    to - from <= BETWEEN && !between.contains(". ") && between.split(|c: char| !c.is_alphabetic()).filter(|w| w.chars().count() > 3).count() <= 3
}

/// The p values that are not what their test gives.
#[must_use]
pub fn chances(text: &str) -> Vec<Value> {
    let low = text.to_lowercase();
    let one_sided = says(&low, &["one-tailed", "one tailed", "one-sided", "one sided", "1-tailed", "1-sided", "directional"]);
    let corrected = says(&low, &["bonferroni", "holm", "tukey", "benjamini", "false discovery", "fdr", "corrected", "adjusted", "greenhouse", "huynh", "scheff", "permutation", "bootstrap"]);
    let mut out = vec![];
    let mut fence: Option<&str> = None;
    for (n, raw) in text.lines().enumerate() {
        let start = raw.trim_start();
        if let Some(mark) = ["```", "~~~"].into_iter().find(|m| start.starts_with(m)) {
            fence = match fence { None => Some(mark), Some(open) if open == mark => None, open => open };
            continue;
        }
        // Someone else's words, code, and lines with nothing to read.
        if fence.is_some() || start.starts_with('>') || !raw.contains(['p', 'P']) || !raw.contains('=') {
            continue;
        }
        let l = Line::of(raw);
        let mut said: Option<Said> = None;
        let mut i = 0;
        while i < l.chars.len() {
            if let Some(t) = test_at(&l, i) {
                i = t.to;
                said = Some(t);
            } else if let Some(p) = chance_at(&l, i) {
                // One p value for each test, the first after it.
                if let Some(t) = said.take().filter(|t| together(&l, t.to, i)) {
                    out.extend(held(&l, &t, &p, one_sided, corrected).map(|mut found| {
                        found["line"] = json!(n);
                        found["text"] = json!(raw);
                        found
                    }));
                } else if let Some(t) = test_at(&l, l.past_space(p.to + 1)).filter(|_| matches!(l.at(p.to), ',' | ';')) {
                    // "p = .02, t(22) = 2.41": the p value came first, so the next one is not this test's.
                    i = t.to;
                    continue;
                }
                i = p.to;
            } else {
                i += 1;
            }
        }
    }
    out.truncate(MOST);
    out
}

fn held(l: &Line, t: &Said, p: &Chance, one_sided: bool, corrected: bool) -> Option<Value> {
    let (low, high) = t.reach();
    let right = t.chance(t.value);
    if !low.is_finite() || !high.is_finite() || p.fits((low, high)) || (corrected && p.value > right) {
        return None;
    }
    let half = t.has_sides() && p.fits((low / 2.0, high / 2.0));
    if half && one_sided {
        return None;
    }
    let words = l.text(p.from, p.to);
    let to = p.written(right, words.contains(char::is_whitespace));
    let once = l.chars.iter().collect::<String>().matches(&words).count() == 1;
    // Whether it reads as found or not found changes with it, by the usual line of .05.
    let found = match p.sign { '>' => p.value < 0.05, _ => p.value <= 0.05 };
    Some(json!({ "kind": "chance", "words": words, "to": to, "test": l.text(t.from, t.to), "half": half, "crosses": p.sign != '>' && found != (right <= 0.05) || p.sign == '>' && p.value >= 0.05 && right <= 0.05, "swap": once && !p.power && !l.math[p.from], "math": l.math[p.from] }))
}

#[cfg(test)]
mod tests;
