//! Mobius's check of a sheet it changed, the way a careful person reads one over: cells that came out as errors, a
//! formula that breaks the pattern of the ones above and below it, a typed number among formulas, a total whose SUM
//! stops short of the rows right above it, and a typed total that is not the sum of its column.
use crate::formula::{cell_name, parse_cell};

#[derive(Debug, Clone, PartialEq)]
pub struct Problem {
    pub cell: String,
    pub kind: &'static str,
    pub said: String,
}

const ERRORS: [&str; 7] = ["#DIV/0!", "#REF!", "#NAME?", "#VALUE!", "#NUM!", "#N/A", "#CYCLE!"];

fn at(rows: &[Vec<String>], r: usize, c: usize) -> &str {
    rows.get(r).and_then(|row| row.get(c)).map_or("", |s| s.trim())
}

fn is_formula(s: &str) -> bool {
    s.starts_with('=') && s.len() > 1
}

fn as_number(s: &str) -> Option<f64> {
    if s.is_empty() || is_formula(s) { None } else { crate::formula::number(s) }
}

/// A formula with each cell it names written relative to the cell it is in (`R[-1]C[0]`), so formulas copied down a
/// column read the same. `$` parts stay as written; text in quotes is left alone.
pub fn relative(formula: &str, row: usize, col: usize) -> String {
    let chars: Vec<char> = formula.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        let ch = chars[i];
        if ch == '"' {
            let start = i;
            i += 1;
            while i < chars.len() && chars[i] != '"' {
                i += 1;
            }
            i = (i + 1).min(chars.len());
            out.extend(&chars[start..i]);
            continue;
        }
        let boundary = i == 0 || !(chars[i - 1].is_ascii_alphanumeric() || chars[i - 1] == '_' || chars[i - 1] == '.');
        if boundary && (ch == '$' || ch.is_ascii_alphabetic()) {
            // [$]LETTERS[$]DIGITS, then not a letter, digit or "(".
            let mut j = i;
            let col_abs = chars.get(j) == Some(&'$');
            if col_abs {
                j += 1;
            }
            let l0 = j;
            while j < chars.len() && chars[j].is_ascii_alphabetic() && j - l0 < 3 {
                j += 1;
            }
            let letters: String = chars[l0..j].iter().collect();
            let row_abs = chars.get(j) == Some(&'$');
            let mut k = if row_abs { j + 1 } else { j };
            let d0 = k;
            while k < chars.len() && chars[k].is_ascii_digit() {
                k += 1;
            }
            let digits: String = chars[d0..k].iter().collect();
            let ends = chars.get(k).is_none_or(|n| !(n.is_ascii_alphanumeric() || *n == '(' || *n == '_'));
            if !letters.is_empty() && !digits.is_empty() && ends && let Some((r, c)) = parse_cell(&format!("{letters}{digits}")) {
                let rr = if row_abs { format!("R{}", r + 1) } else { format!("R[{}]", r as i64 - row as i64) };
                let cc = if col_abs { format!("C{}", c + 1) } else { format!("C[{}]", c as i64 - col as i64) };
                out.push_str(&rr);
                out.push_str(&cc);
                i = k;
                continue;
            }
            // Not a cell: copy the word whole, so its tail is not read as one.
            let mut w = i;
            while w < chars.len() && (chars[w].is_ascii_alphanumeric() || chars[w] == '$' || chars[w] == '_') {
                w += 1;
            }
            out.extend(&chars[i..w.max(i + 1)]);
            i = w.max(i + 1);
            continue;
        }
        out.push(ch.to_ascii_uppercase());
        i += 1;
    }
    out.split_whitespace().collect()
}

/// `=SUM(B2:B9)` in its own column: the rows it adds up.
fn sum_rows(formula: &str, col: usize) -> Option<(usize, usize)> {
    let f = formula.trim_start_matches('=').trim();
    let inner = f.strip_prefix("SUM(").or_else(|| f.strip_prefix("sum("))?.strip_suffix(')')?;
    let (a, b) = inner.split_once(':')?;
    let (a, b) = (parse_cell(a.trim())?, parse_cell(b.trim())?);
    (a.1 == col && b.1 == col).then_some((a.0.min(b.0), a.0.max(b.0)))
}

fn total_row(raw: &[Vec<String>], r: usize) -> bool {
    raw.get(r).is_some_and(|row| {
        row.iter().map(|c| c.trim()).find(|c| !c.is_empty() && as_number(c).is_none() && !is_formula(c)).is_some_and(|label| {
            let l = label.to_lowercase();
            ["total", "grand total", "sum", "subtotal", "totals"].iter().any(|t| l == *t || l.starts_with(&format!("{t} ")) || l.starts_with(&format!("{t}:")))
        })
    })
}

/// Every problem on a sheet, as typed (`raw`) and as worked out (`shown`).
pub fn check(raw: &[Vec<String>], shown: &[Vec<String>]) -> Vec<Problem> {
    let mut out = Vec::new();
    let width = raw.iter().map(Vec::len).max().unwrap_or(0);
    for r in 0..raw.len() {
        for c in 0..width {
            let (typed, value) = (at(raw, r, c), at(shown, r, c));
            let cell = cell_name(r, c);
            if is_formula(typed) && ERRORS.contains(&value) {
                let why = match value {
                    "#DIV/0!" => "divides by zero (an empty or 0 cell?)",
                    "#REF!" => "names a cell or sheet that is not there",
                    "#NAME?" => "uses a function or name Sheets does not know",
                    "#CYCLE!" => "refers back to itself",
                    "#N/A" => "found no match",
                    _ => "has a value of the wrong kind",
                };
                out.push(Problem { cell: cell.clone(), kind: "error", said: format!("{cell} ({typed}) shows {value}: it {why}.") });
                continue;
            }
            // Against the cells above and below, which agree with each other.
            if r == 0 || r + 1 >= raw.len() || total_row(raw, r) || total_row(raw, r + 1) {
                continue;
            }
            let (up, down) = (at(raw, r - 1, c), at(raw, r + 1, c));
            if !(is_formula(up) && is_formula(down)) {
                continue;
            }
            let (ru, rd) = (relative(up, r - 1, c), relative(down, r + 1, c));
            if ru != rd {
                continue;
            }
            if is_formula(typed) && relative(typed, r, c) != ru {
                out.push(Problem { cell: cell.clone(), kind: "breaks-pattern", said: format!("{cell} ({typed}) is not like the formulas above and below it ({} and {}): a copy that went wrong?", up, down) });
            } else if as_number(typed).is_some() {
                out.push(Problem { cell: cell.clone(), kind: "typed-over", said: format!("{cell} is a typed number ({typed}) where the cells above and below have formulas ({up}): it will not change with the rest.") });
            }
        }
    }
    // Totals.
    for r in 1..raw.len() {
        if !total_row(raw, r) {
            continue;
        }
        for c in 0..width {
            let typed = at(raw, r, c);
            let cell = cell_name(r, c);
            // The numbers right above, up to the first gap or heading.
            let mut top = r;
            while top > 0 && as_number(at(shown, top - 1, c)).is_some() && !total_row(raw, top - 1) {
                top -= 1;
            }
            if r - top < 2 {
                continue;
            }
            if let Some((a, b)) = sum_rows(typed, c) {
                if b + 1 < r && b + 1 >= top {
                    out.push(Problem { cell: cell.clone(), kind: "misses-rows", said: format!("{cell} ({typed}) stops at row {}, but rows {} to {} above the total have numbers too.", b + 1, b + 2, r) });
                } else if a > top {
                    out.push(Problem { cell: cell.clone(), kind: "misses-rows", said: format!("{cell} ({typed}) starts at row {}, but row {} above it has a number too.", a + 1, top + 1) });
                }
            } else if let Some(n) = as_number(typed) {
                let sum: f64 = (top..r).filter_map(|i| as_number(at(shown, i, c))).sum();
                if (sum - n).abs() > 0.005 * sum.abs().max(1.0) {
                    out.push(Problem { cell: cell.clone(), kind: "typed-total", said: format!("{cell} is a typed total ({typed}), but the {} numbers above it add up to {}. Use =SUM({}:{}).", r - top, crate::formula::show_number(sum), cell_name(top, c), cell_name(r - 1, c)) });
                }
            }
        }
    }
    out
}

/// After a change to a sheet: the problems it brought, as a line for the agent, or nothing.
pub fn after_change(before: &[Problem], now: &[Problem]) -> Option<String> {
    let new: Vec<&Problem> = now.iter().filter(|p| !before.iter().any(|b| b.cell == p.cell && b.kind == p.kind)).collect();
    if new.is_empty() {
        return None;
    }
    let lines: Vec<String> = new.iter().take(8).map(|p| p.said.clone()).collect();
    Some(format!("Mobius looked over the sheet after this change and found {}: {} Fix {} now, before you tell the person it is done.", if new.len() == 1 { "a problem".to_owned() } else { format!("{} problems", new.len()) }, lines.join(" "), if new.len() == 1 { "it" } else { "them" }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows(r: &[&[&str]]) -> Vec<Vec<String>> {
        r.iter().map(|row| row.iter().map(|c| (*c).to_owned()).collect()).collect()
    }

    fn shown(raw: &[Vec<String>]) -> Vec<Vec<String>> {
        let mut book = crate::formula::Book::new();
        book.insert("S", raw);
        crate::formula::compute(&book, "S")
    }

    #[test]
    fn formulas_read_the_same_when_copied_down() {
        assert_eq!(relative("=B2*C2", 1, 3), relative("=B3*C3", 2, 3));
        assert_ne!(relative("=B2*C2", 1, 3), relative("=B2*C3", 2, 3));
        assert_eq!(relative("=B2*$F$1", 1, 3), "=R[0]C[-2]*R1C6");
        assert_eq!(relative("=LOG10(A1)&\"B2\"", 0, 1), "=LOG10(R[0]C[-1])&\"B2\"");
    }

    #[test]
    fn a_sheet_is_read_over_like_a_careful_person_would() {
        let raw = rows(&[
            &["Item", "Qty", "Price", "Cost"],
            &["Pens", "4", "2", "=B2*C2"],
            &["Paper", "2", "5", "=B3*C2"],
            &["Ink", "1", "20", "=B4*C4"],
            &["Tape", "3", "1", "3"],
            &["Glue", "2", "4", "=B6*C6"],
            &["Labels", "1", "3", "=B7*C7"],
            &["Total", "", "", "=SUM(D2:D5)"],
            &["Per item", "", "", "=D8/B8"],
        ]);
        let found = check(&raw, &shown(&raw));
        let kinds: Vec<(&str, &str)> = found.iter().map(|p| (p.cell.as_str(), p.kind)).collect();
        assert!(kinds.contains(&("D3", "breaks-pattern")), "{found:#?}");
        assert!(kinds.contains(&("D5", "typed-over")), "{found:#?}");
        assert!(kinds.contains(&("D9", "error")), "{found:#?}");
        assert_eq!(found.len(), 4, "{found:#?}");
        assert!(kinds.iter().any(|k| k.1 == "misses-rows"), "{found:#?}");
    }

    #[test]
    fn a_tidy_sheet_has_nothing_to_say_and_typed_totals_must_add_up() {
        let raw = rows(&[&["Item", "Cost"], &["A", "10"], &["B", "20"], &["C", "5"], &["Total", "=SUM(B2:B4)"]]);
        assert!(check(&raw, &shown(&raw)).is_empty());
        let typed = rows(&[&["Item", "Cost"], &["A", "10"], &["B", "20"], &["C", "5"], &["Total", "40"]]);
        let found = check(&typed, &shown(&typed));
        assert_eq!(found.len(), 1);
        assert!(found[0].said.contains("add up to 35"), "{}", found[0].said);
        let fine = rows(&[&["Item", "Cost"], &["A", "10"], &["B", "20"], &["C", "5"], &["Total", "35"]]);
        assert!(check(&fine, &shown(&fine)).is_empty());
    }

    #[test]
    fn only_new_problems_are_told() {
        let p = |cell: &str| Problem { cell: cell.into(), kind: "error", said: format!("{cell} is wrong.") };
        assert!(after_change(&[p("A1")], &[p("A1")]).is_none());
        let said = after_change(&[p("A1")], &[p("A1"), p("B2")]).unwrap();
        assert!(said.contains("B2 is wrong.") && !said.contains("A1"), "{said}");
    }
}
