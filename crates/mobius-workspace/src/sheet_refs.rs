//! The cells formulas name, kept pointing at the same things: when a row or column is put in or taken out, and when a
//! sheet gets another name. Only the text of the references changes, so a formula stays as the person wrote it.
use crate::formula::parse_cell;

/// A row or column put in or taken out of a sheet, at a place from 0.
#[derive(Debug, Clone, Copy)]
pub struct Shift<'a> {
    pub sheet: &'a str,
    pub rows: bool,
    pub at: usize,
    pub insert: bool,
}

impl Shift<'_> {
    /// The other way about, as Undo does it.
    #[must_use]
    pub fn back(self) -> Self {
        Shift { insert: !self.insert, ..self }
    }

    /// Where the first and last of a run of rows (or columns) go; `None` when nothing is left of it.
    fn run(self, first: usize, last: usize) -> Option<(usize, usize)> {
        if self.insert {
            return Some((first + usize::from(first >= self.at), last + usize::from(last >= self.at)));
        }
        if first == last && first == self.at {
            return None;
        }
        Some((first - usize::from(first > self.at), last - usize::from(last >= self.at)))
    }

    /// A block such as `B2:D9`, or one cell, moved along; `None` when it is taken out whole.
    #[must_use]
    pub fn block(self, range: &str) -> Option<String> {
        let (a, b) = range.split_once(':').map_or((range, None), |(a, b)| (a, Some(b)));
        self.refs(a, b)
    }

    /// One cell, or the two corners of a block, as written (with their `$`).
    fn refs(self, a: &str, b: Option<&str>) -> Option<String> {
        let place = |cell: &str| parse_cell(cell).map(|(r, c)| if self.rows { r } else { c });
        let (Some(x), Some(y)) = (place(a), place(b.unwrap_or(a))) else { return Some(b.map_or_else(|| a.to_owned(), |b| format!("{a}:{b}"))) };
        let (first, last) = self.run(x.min(y), x.max(y))?;
        let (x, y) = if x <= y { (first, last) } else { (last, first) };
        Some(match b {
            None => self.at_place(a, x),
            Some(b) => format!("{}:{}", self.at_place(a, x), self.at_place(b, y)),
        })
    }

    /// A cell as written, in another row or column.
    fn at_place(self, cell: &str, n: usize) -> String {
        let digits = cell.find(|c: char| c.is_ascii_digit()).unwrap_or(cell.len());
        // `$B$2`: the second `$` goes with the row.
        let split = if cell[..digits].ends_with('$') { digits - 1 } else { digits };
        let (column, row) = cell.split_at(split);
        let fixed = |part: &str| if part.starts_with('$') { "$" } else { "" };
        if self.rows {
            format!("{column}{}{}", fixed(row), n + 1)
        } else {
            let name = crate::formula::column_name(n);
            let lower = column.chars().any(|c| c.is_ascii_lowercase());
            format!("{}{}{row}", fixed(column), if lower { name.to_ascii_lowercase() } else { name })
        }
    }

    /// A formula on `here` once this is done: the same when it names nothing that moved.
    #[must_use]
    pub fn formula(self, here: &str, text: &str) -> String {
        rewrite(text, &mut |sheet, a, b, _| {
            sheet.map_or(here, |s| s.1).eq_ignore_ascii_case(self.sheet).then(|| match self.refs(a, b) {
                Some(now) => format!("{}{now}", sheet.map_or("", |s| s.0)),
                None => "#REF!".to_owned(),
            })
        })
    }
}

/// A formula once the sheet `was` is called `now`.
#[must_use]
pub fn renamed(text: &str, was: &str, now: &str) -> String {
    rewrite(text, &mut |sheet, _, _, cells| sheet.filter(|s| s.1.eq_ignore_ascii_case(was)).map(|_| format!("{}{cells}", prefix(now))))
}

/// A sheet's name as a formula writes it before a cell: `Sales!`, or `'My sales'!` where it needs its quotes.
fn prefix(name: &str) -> String {
    let plain = name.chars().all(|c| c.is_alphanumeric() || c == '_') && !name.starts_with(|c: char| c.is_ascii_digit()) && parse_cell(name).is_none();
    if plain && !name.is_empty() { format!("{name}!") } else { format!("'{}'!", name.replace('\'', "''")) }
}

/// What to put in place of a reference, given its sheet (as written with its `!`, and by name), its corners and the
/// cells as written; `None` leaves it.
type Change<'c> = dyn FnMut(Option<(&str, &str)>, &str, Option<&str>, &str) -> Option<String> + 'c;

/// Goes over the references in a formula, outside quoted text, and changes those that `change` answers.
fn rewrite(text: &str, change: &mut Change<'_>) -> String {
    if !text.starts_with('=') {
        return text.to_owned();
    }
    let word_end = |from: usize| text[from..].find(|c: char| !(c.is_alphanumeric() || matches!(c, '_' | '$' | '.'))).map_or(text.len(), |n| from + n);
    let mut out = String::with_capacity(text.len() + 8);
    let mut i = 0;
    while let Some(c) = text[i..].chars().next() {
        let start = i;
        if c == '"' {
            i = text[i + 1..].find('"').map_or(text.len(), |n| i + n + 2);
            out.push_str(&text[start..i]);
            continue;
        }
        // A sheet in quotes, with any `'` in its name written twice.
        let mut quoted = None;
        if c == '\'' {
            let mut end = i + 1;
            while let Some(n) = text[end..].find('\'') {
                end += n + 1;
                if !text[end..].starts_with('\'') {
                    break;
                }
                end += 1;
            }
            if !text[end..].starts_with('!') {
                out.push_str(&text[start..]);
                break;
            }
            quoted = Some(text[start + 1..end - 1].replace("''", "'"));
            i = end + 1;
        } else if !(c.is_alphanumeric() || matches!(c, '_' | '$')) {
            i += c.len_utf8();
            out.push_str(&text[start..i]);
            continue;
        }
        let mut cells = i;
        let mut end = word_end(i);
        let sheet = match quoted {
            Some(name) => Some(name),
            None if text[end..].starts_with('!') => {
                let name = text[i..end].to_owned();
                cells = end + 1;
                end = word_end(cells);
                Some(name)
            }
            None => None,
        };
        let a = &text[cells..end];
        // `LOG10(` is a function, not a cell.
        let is_cell = |w: &str, end: usize| parse_cell(w).is_some() && !text[end..].starts_with('(');
        i = end;
        if !is_cell(a, end) {
            out.push_str(&text[start..i]);
            continue;
        }
        let mut b = None;
        if text[end..].starts_with(':') {
            let to = word_end(end + 1);
            if is_cell(&text[end + 1..to], to) {
                b = Some(&text[end + 1..to]);
                i = to;
            }
        }
        let named = sheet.as_deref().map(|name| (&text[start..cells], name));
        match change(named, a, b, &text[cells..i]) {
            Some(now) => out.push_str(&now),
            None => out.push_str(&text[start..i]),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROW_IN: Shift<'static> = Shift { sheet: "Costs", rows: true, at: 2, insert: true };

    #[test]
    fn references_follow_a_row_or_column() {
        let on = |s: Shift, t: &str| s.formula("Costs", t);
        assert_eq!(on(ROW_IN, "=SUM(B2:B4)+B2-$C$3*c9"), "=SUM(B2:B5)+B2-$C$4*c10");
        assert_eq!(on(ROW_IN.back(), "=SUM(B2:B5)+B2-$C$4*c10"), "=SUM(B2:B4)+B2-$C$3*c9");
        // A block loses the row; one that was all of it, and a cell in it, are gone.
        assert_eq!(on(ROW_IN.back(), "=SUM(A3:A5)+SUM(A1:A3)+SUM(A3:C3)+A3+A5:A2"), "=SUM(A3:A4)+SUM(A1:A2)+SUM(#REF!)+#REF!+A4:A2");
        let column = Shift { sheet: "Costs", rows: false, at: 1, insert: true };
        assert_eq!(on(column, "=A1+B1+$b$2+SUM(A1:Z1)+LOG10(B1)"), "=A1+C1+$c$2+SUM(A1:AA1)+LOG10(C1)");
        assert_eq!(on(column.back(), "=A1+B1+C1"), "=A1+#REF!+B1");
    }

    #[test]
    fn only_the_sheet_it_happened_on_moves() {
        assert_eq!(ROW_IN.formula("Other", "=B5+Costs!B5+'costs'!B5:B9&\"Costs!B5\"&'It''s'!B5+Costs.B5+Rate"), "=B5+Costs!B6+'costs'!B6:B10&\"Costs!B5\"&'It''s'!B5+Costs.B5+Rate");
        assert_eq!(ROW_IN.back().formula("Other", "=Costs!B3*2"), "=#REF!*2");
        assert_eq!(ROW_IN.formula("Costs", "B5 is text"), "B5 is text");
        assert_eq!(ROW_IN.formula("Costs", "=\"open B5"), "=\"open B5");
        assert_eq!(ROW_IN.formula("Costs", "='open B5"), "='open B5");
        assert_eq!(ROW_IN.formula("Costs", "=\u{e9}t\u{e9}!B5+B5&\"\u{20ac}\""), "=\u{e9}t\u{e9}!B5+B6&\"\u{20ac}\"");
    }

    #[test]
    fn a_new_name_is_written_as_it_must_be() {
        assert_eq!(renamed("=Costs!B2+SUM('Costs'!A1:$B$9)+Rest!A1&\"Costs!A1\"", "Costs", "Spend"), "=Spend!B2+SUM(Spend!A1:$B$9)+Rest!A1&\"Costs!A1\"");
        assert_eq!(renamed("=costs!B2", "Costs", "What we spent"), "='What we spent'!B2");
        assert_eq!(renamed("='A b'!B2", "A b", "Ann's"), "='Ann''s'!B2");
        assert_eq!(renamed("=Costs!B2", "Costs", "2026"), "='2026'!B2");
        assert_eq!(renamed("=Costs!B2", "Costs", "Q1"), "='Q1'!B2");
    }

    #[test]
    fn a_block_moves_or_goes() {
        assert_eq!(ROW_IN.block("B2:B9").as_deref(), Some("B2:B10"));
        assert_eq!(ROW_IN.back().block("A3"), None);
        assert_eq!(ROW_IN.back().block("A3:A4").as_deref(), Some("A3:A3"));
    }
}
