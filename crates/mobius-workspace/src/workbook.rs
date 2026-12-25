//! A workbook kept worked out, so a change works out only the cells it reaches: one number typed in a sheet of
//! thousands of formulas costs those that look at it, not all of them. [`crate::formula`] does the working out; this
//! knows which formulas look at which cells.
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use crate::formula::{At, Book, Calc, Formula, Names, Slot};

type Block = ((usize, usize), (usize, usize));

/// Ranges are filed by the rows they cover, this many to a drawer, so only a few are looked at for each cell.
const DRAWER: usize = 64;

/// Filters as the window keeps them: by sheet, each filtered column (from 0) with the values it hides.
pub type Filters = HashMap<String, HashMap<usize, HashSet<String>>>;
/// How a filter names the empty cells.
const BLANKS: &str = "(Blanks)";

/// Whether the last row adds up rows above it, so it is the table's total (`hasFooter` in sheets-view.ts).
fn has_footer(rows: &[Vec<String>]) -> bool {
    rows.len() > 2 && rows.last().is_some_and(|row| row.iter().any(|t| t.starts_with('=') && t.match_indices(':').any(|(i, _)| cell_ends(&t[..i]) && cell_starts(&t[i + 1..]))))
}
/// `...B2` just before a colon, and `D9...` just after it.
fn cell_ends(t: &str) -> bool {
    let letters = t.trim_end_matches(|c: char| c.is_ascii_digit());
    letters.len() < t.len() && letters.ends_with(|c: char| c.is_ascii_alphabetic())
}
fn cell_starts(t: &str) -> bool {
    let digits = t.trim_start_matches(|c: char| c.is_ascii_alphabetic());
    digits.len() < t.len() && digits.starts_with(|c: char| c.is_ascii_digit())
}

struct Sheet {
    name: String,
    rows: Vec<Vec<String>>,
    /// The ranges formulas use on this sheet, and who uses each.
    ranges: HashMap<Block, HashSet<At>>,
    drawers: Vec<HashSet<Block>>,
}

pub struct Workbook {
    sheets: Vec<Sheet>,
    names: Names,
    done: Vec<Vec<Vec<Slot>>>,
    read: HashMap<At, Arc<Formula>>,
    /// Who looks at one cell by itself.
    users: HashMap<At, HashSet<At>>,
    /// Formulas with TODAY or NOW.
    clocks: HashSet<At>,
    /// Formulas with SUBTOTAL.
    subtotals: HashSet<At>,
}

/// What a change came to on its own sheet.
#[derive(Debug, PartialEq)]
pub struct Reached {
    /// The sheet's size after it: how many rows, and the longest one.
    pub rows: usize,
    pub cols: usize,
    /// Each cell worked out again, with its value as shown.
    pub values: Vec<(usize, usize, String)>,
}

impl Workbook {
    pub fn new(sheets: Vec<(String, Vec<Vec<String>>)>, names: Names) -> Workbook {
        let sheets: Vec<Sheet> = sheets.into_iter().map(|(name, rows)| Sheet { name, rows, ranges: HashMap::new(), drawers: Vec::new() }).collect();
        let mut book = Workbook { sheets, names, done: Vec::new(), read: HashMap::new(), users: HashMap::new(), clocks: HashSet::new(), subtotals: HashSet::new() };
        let all: Vec<At> = book.sheets.iter().enumerate().flat_map(|(s, sheet)| sheet.rows.iter().enumerate().flat_map(move |(r, row)| (0..row.len()).map(move |c| (s, r, c)))).collect();
        book.work_out(&all, &[]);
        for at in all {
            book.file(at);
        }
        book
    }

    fn index(&self, sheet: &str) -> Option<usize> {
        self.sheets.iter().position(|s| s.name == sheet)
    }
    pub fn sheets(&self) -> impl Iterator<Item = &str> {
        self.sheets.iter().map(|s| s.name.as_str())
    }
    /// A sheet's cells as typed.
    pub fn typed(&self, sheet: &str) -> Option<&[Vec<String>]> {
        self.index(sheet).map(|s| self.sheets[s].rows.as_slice())
    }
    /// Every sheet as typed, for a sum worked out beside the workbook (Goal Seek).
    pub fn book(&self) -> Book<'_> {
        self.sheets.iter().map(|s| (s.name.as_str(), s.rows.as_slice())).collect()
    }
    pub fn names(&self) -> &Names {
        &self.names
    }
    /// How many cells it holds, to keep an eye on what is kept.
    pub fn size(&self) -> usize {
        self.sheets.iter().flat_map(|s| &s.rows).map(Vec::len).sum()
    }

    fn width(&self, s: usize) -> usize {
        self.sheets[s].rows.iter().map(Vec::len).max().unwrap_or(0)
    }
    fn shown_at(&self, (s, r, c): At) -> String {
        match self.done[s].get(r).and_then(|row| row.get(c)) {
            Some(Slot::Done(v)) => v.show(),
            _ => String::new(),
        }
    }
    /// Every cell of a sheet as shown, each row as long as the longest.
    pub fn shown(&self, sheet: &str) -> Vec<Vec<String>> {
        let Some(s) = self.index(sheet) else { return Vec::new() };
        let width = self.width(s);
        (0..self.sheets[s].rows.len()).map(|r| (0..width).map(|c| self.shown_at((s, r, c))).collect()).collect()
    }

    /// Works out what the clock has moved since: TODAY, NOW and what looks at them.
    pub fn catch_up(&mut self) {
        if !self.clocks.is_empty() {
            let reached = self.reached(self.clocks.iter().copied().collect(), &[]);
            self.again(&reached);
        }
    }

    /// Changes cells of a sheet, each `(row, column, text)`, and works out what they reach.
    pub fn set(&mut self, sheet: &str, changes: &[(usize, usize, String)]) -> Option<Reached> {
        let s = self.index(sheet)?;
        let mut changed: Vec<At> = Vec::new();
        let had = self.sheets[s].rows.len();
        for (r, c, text) in changes {
            let at = (s, *r, *c);
            self.forget(at);
            let rows = &mut self.sheets[s].rows;
            if rows.len() <= *r {
                rows.resize(r + 1, Vec::new());
            }
            if rows[*r].len() <= *c {
                rows[*r].resize(c + 1, String::new());
            }
            rows[*r][*c].clone_from(text);
            changed.push(at);
        }
        crate::sheets::trim(&mut self.sheets[s].rows);
        for (r, _, _) in changes {
            let width = self.sheets[s].rows.get(*r).map_or(0, Vec::len);
            if let Some(row) = self.done[s].get_mut(*r) {
                row.truncate(width);
            }
        }
        let now = self.sheets[s].rows.len();
        self.done[s].resize(now, Vec::new());
        // A range that goes on past the last row holds only the rows there are, so those change with the sheet's length.
        let longer: Vec<Block> = if had == now { Vec::new() } else { self.sheets[s].ranges.keys().filter(|(_, to)| to.0 >= had.min(now)).copied().collect() };
        let mut seeds = changed.clone();
        seeds.extend(self.clocks.iter().copied());
        seeds.extend(longer.iter().flat_map(|b| self.sheets[s].ranges[b].iter().copied()));
        let reached = self.reached(seeds, &changed);
        self.again(&reached);
        for at in &changed {
            self.file(*at);
        }
        let cols = self.width(s);
        let values = reached.into_iter().filter(|(on, r, c)| *on == s && *r < now && *c < cols).map(|(on, r, c)| (r, c, self.shown_at((on, r, c)))).collect();
        Some(Reached { rows: now, cols, values })
    }

    /// The cells to work out again when `seeds` change: they and every formula that looks at them, near or far.
    /// `changed` are the ones whose text changed, so what they looked at before is no longer known.
    fn reached(&self, seeds: Vec<At>, changed: &[At]) -> Vec<At> {
        let mut found: HashSet<At> = seeds.iter().copied().chain(changed.iter().copied()).collect();
        let mut next: Vec<At> = found.iter().copied().collect();
        let mut met: HashSet<(usize, Block)> = HashSet::new();
        while let Some(at) = next.pop() {
            let (s, r, c) = at;
            let sheet = &self.sheets[s];
            let ranges = sheet.drawers.get(r / DRAWER).into_iter().flatten().filter(|(from, to)| (from.0..=to.0).contains(&r) && (from.1..=to.1).contains(&c));
            let through = ranges.filter(|b| met.insert((s, **b))).filter_map(|b| sheet.ranges.get(b));
            for user in self.users.get(&at).into_iter().chain(through).flatten() {
                if found.insert(*user) {
                    next.push(*user);
                }
            }
        }
        // In the order a whole sheet is worked out, so the cells of a loop come to the same either way.
        let mut found: Vec<At> = found.into_iter().collect();
        found.sort_unstable();
        found
    }

    fn again(&mut self, cells: &[At]) {
        for at in cells {
            if let Some(slot) = self.slot(*at) {
                *slot = Slot::Not;
            }
        }
        self.work_out(cells, &[]);
    }

    /// What a sheet's cells come to while filters hide rows: the cells with a SUBTOTAL over those rows and the ones that
    /// look at them. `hidden` are this sheet's rows, as `(first, last)`; `others` are the filters of the workbook's
    /// other sheets, which this one may count. The workbook stays as it was, since a filter is only the window's.
    pub fn filtered(&mut self, sheet: &str, hidden: &[(usize, usize)], others: &Filters) -> Vec<(usize, usize, String)> {
        let Some(s) = self.index(sheet) else { return Vec::new() };
        let mut rows = vec![false; self.sheets[s].rows.len()];
        for (from, to) in hidden {
            rows.iter_mut().take(to.saturating_add(1)).skip(*from).for_each(|r| *r = true);
        }
        let mut gone = vec![(s, rows)];
        for (name, filter) in others {
            if let Some(on) = self.index(name).filter(|on| *on != s) {
                gone.push((on, self.hides(on, filter)));
            }
        }
        self.without(s, &gone)
    }

    /// The rows of a sheet a filter hides: the ones showing, in a filtered column, a value it hides. The window works
    /// out its own sheet's the same way (`hiddenRows` in sheets-view.ts), so keep them in step: the first row is the
    /// header, and a last row that adds up the rows above stays in view.
    fn hides(&self, s: usize, filter: &HashMap<usize, HashSet<String>>) -> Vec<bool> {
        let rows = &self.sheets[s].rows;
        let last = if has_footer(rows) { rows.len() - 1 } else { rows.len() };
        let hidden = |r: usize| {
            filter.iter().any(|(c, hide)| {
                let shown = self.shown_at((s, r, *c));
                hide.contains(if shown.trim().is_empty() { BLANKS } else { shown.trim() })
            })
        };
        (0..rows.len()).map(|r| r > 0 && r < last && hidden(r)).collect()
    }

    /// What sheet `s` comes to without the rows in `gone`, by sheet: the cells that may differ.
    fn without(&mut self, s: usize, gone: &[(usize, Vec<bool>)]) -> Vec<(usize, usize, String)> {
        let over = |f: &Formula| f.refs.iter().any(|(on, from, to)| gone.iter().any(|(g, rows)| g == on && rows.iter().take(to.0.saturating_add(1)).skip(from.0).any(|r| *r)));
        let seeds: Vec<At> = self.subtotals.iter().filter(|at| self.read.get(at).is_some_and(|f| over(f))).copied().collect();
        if seeds.is_empty() {
            return Vec::new();
        }
        let reached = self.reached(seeds, &[]);
        if !reached.iter().any(|at| at.0 == s) {
            return Vec::new();
        }
        let before: Vec<Option<Slot>> = reached.iter().map(|at| self.slot(*at).map(|slot| std::mem::replace(slot, Slot::Not))).collect();
        self.work_out(&reached, gone);
        let values = reached.iter().filter(|(on, _, _)| *on == s).map(|at| (at.1, at.2, self.shown_at(*at))).collect();
        for (at, slot) in reached.iter().zip(before) {
            if let (Some(now), Some(was)) = (self.slot(*at), slot) {
                *now = was;
            }
        }
        values
    }

    fn slot(&mut self, (s, r, c): At) -> Option<&mut Slot> {
        self.done[s].get_mut(r).and_then(|row| row.get_mut(c))
    }

    fn work_out(&mut self, cells: &[At], hidden: &[(usize, Vec<bool>)]) {
        let sheets = self.sheets.iter().map(|s| (s.name.as_str(), s.rows.as_slice())).collect();
        let mut calc = Calc::kept(sheets, Some(&self.names), std::mem::take(&mut self.done), std::mem::take(&mut self.read));
        calc.hidden = hidden;
        for at in cells {
            calc.work_out(*at);
        }
        self.done = calc.done;
        self.read = calc.read;
    }

    /// Notes what the formula in a cell looks at, if it holds one.
    fn file(&mut self, at: At) {
        let Some(f) = self.read.get(&at) else { return };
        if f.clock {
            self.clocks.insert(at);
        }
        if f.subtotal {
            self.subtotals.insert(at);
        }
        for (s, from, to) in &f.refs {
            if from == to {
                self.users.entry((*s, from.0, from.1)).or_default().insert(at);
                continue;
            }
            let sheet = &mut self.sheets[*s];
            let block = (*from, *to);
            let last = to.0.min(crate::sheets::MAX_ROWS) / DRAWER;
            if sheet.drawers.len() <= last {
                sheet.drawers.resize(last + 1, HashSet::new());
            }
            for drawer in sheet.drawers.iter_mut().take(last + 1).skip(from.0 / DRAWER) {
                drawer.insert(block);
            }
            sheet.ranges.entry(block).or_default().insert(at);
        }
    }

    fn forget(&mut self, at: At) {
        let Some(f) = self.read.remove(&at) else { return };
        self.clocks.remove(&at);
        self.subtotals.remove(&at);
        for (s, from, to) in &f.refs {
            if from == to {
                if let Some(users) = self.users.get_mut(&(*s, from.0, from.1)) {
                    users.remove(&at);
                }
                continue;
            }
            let sheet = &mut self.sheets[*s];
            let block = (*from, *to);
            if let Some(users) = sheet.ranges.get_mut(&block) {
                users.remove(&at);
                if users.is_empty() {
                    sheet.ranges.remove(&block);
                    for drawer in &mut sheet.drawers {
                        drawer.remove(&block);
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::formula::compute_named;

    /// Numbers that look random and are the same each time.
    struct Dice(u64);
    impl Dice {
        fn roll(&mut self, n: usize) -> usize {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            (self.0 % n as u64) as usize
        }
    }

    fn some_text(d: &mut Dice) -> String {
        let cell = |d: &mut Dice| crate::formula::cell_name(d.roll(14), d.roll(6));
        let range = |d: &mut Dice| format!("{}:{}", cell(d), cell(d));
        match d.roll(34).saturating_sub(12) {
            0 | 1 => String::new(),
            2..=5 => d.roll(50).to_string(),
            6 => "word".into(),
            7 => format!("={}+{}", cell(d), cell(d)),
            8 => format!("=SUM({})", range(d)),
            9 => format!("=IF({}>20,{},{})", cell(d), cell(d), cell(d)),
            10 => format!("=other!{}*2", cell(d)),
            11 => format!("=COUNTBLANK({})", range(d)),
            12 => format!("=SUMPRODUCT(A1:A9,Other!B{}:B{})", d.roll(5) + 1, d.roll(20) + 1),
            13 => format!("=IFERROR(VLOOKUP({},{},2,FALSE),Rate)", cell(d), range(d)),
            14 => format!("=SUM(Costs)+COUNTA({})", range(d)),
            15 => format!("2026-12-{:02}", d.roll(28) + 1),
            16 => format!("{}:30", d.roll(24)),
            17 => format!("={}-{}", cell(d), cell(d)),
            18 => format!("=SUBTOTAL(9,{}{})+ROW()", ["", "Other!", "Main!"][d.roll(3)], range(d)),
            19 => format!("=MAX({})", range(d)),
            20 => format!("=IF({}=\"\",T.TEST({},{},2,3),1)", cell(d), range(d), range(d)),
            _ => format!("=INDEX({},{},1)", range(d), d.roll(4) + 1),
        }
    }

    /// Whether any formula looks at itself, however far round.
    fn loops(book: &Workbook) -> bool {
        let mut left: HashMap<At, HashSet<At>> = book
            .read
            .iter()
            .map(|(at, f)| (*at, book.read.keys().filter(|(s, r, c)| f.refs.iter().any(|(on, from, to)| on == s && (from.0..=to.0).contains(r) && (from.1..=to.1).contains(c))).copied().collect()))
            .collect();
        loop {
            let free: Vec<At> = left.iter().filter(|(_, looks)| looks.is_empty()).map(|(at, _)| *at).collect();
            if free.is_empty() {
                return !left.is_empty();
            }
            for at in free {
                left.remove(&at);
                left.values_mut().for_each(|looks| { looks.remove(&at); });
            }
        }
    }

    #[test]
    fn a_change_comes_to_the_same_as_working_everything_out() {
        let mut compared = 0;
        for seed in 1..=240u64 {
            let mut d = Dice(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15));
            let names: Names = [("rate".to_owned(), ("Other".to_owned(), (1, 1), (1, 1))), ("costs".to_owned(), ("Main".to_owned(), (0, 1), (30, 1)))].into_iter().collect();
            let mut typed: Vec<(String, Vec<Vec<String>>)> = ["Main", "Other"].iter().map(|n| ((*n).to_owned(), Vec::new())).collect();
            let mut kept = Workbook::new(typed.clone(), names.clone());
            let mut window: Vec<Vec<String>> = Vec::new();
            for step in 0..60 {
                let on = usize::from(d.roll(4) == 0);
                let changes: Vec<(usize, usize, String)> = (0..d.roll(4) + 1).map(|_| (d.roll(14), d.roll(6), some_text(&mut d))).collect();
                let rows = &mut typed[on].1;
                for (r, c, text) in &changes {
                    if rows.len() <= *r { rows.resize(r + 1, Vec::new()) }
                    if rows[*r].len() <= *c { rows[*r].resize(c + 1, String::new()) }
                    rows[*r][*c].clone_from(text);
                }
                crate::sheets::trim(rows);
                let reached = kept.set(&typed[on].0, &changes).unwrap();
                // What the cells of a loop come to depends on where it is entered, so those are not compared.
                if loops(&kept) {
                    kept = Workbook::new(typed.clone(), names.clone());
                    window = kept.shown("Main");
                    continue;
                }
                compared += 1;
                let book: Book = typed.iter().map(|(n, r)| (n.as_str(), r.as_slice())).collect();
                for (name, rows) in &typed {
                    assert_eq!(kept.typed(name).unwrap(), rows.as_slice());
                    assert_eq!(kept.shown(name), compute_named(&book, &names, name), "seed {seed} step {step} {name}: {typed:#?}");
                }
                // With rows hidden it comes to the same as working everything out with them hidden, and the workbook is
                // as it was.
                let hidden: Vec<(usize, usize)> = (0..d.roll(3)).map(|_| { let r = d.roll(14); (r, r + d.roll(3)) }).collect();
                let was = (kept.shown("Main"), kept.shown("Other"));
                let gone = |d: &mut Dice, runs: &[(usize, usize)]| (0..20).map(|r| runs.iter().any(|(a, b)| (*a..=*b).contains(&r)) || d.roll(40) == 0).collect::<Vec<bool>>();
                let gone = [(0, gone(&mut d, &hidden)), (1, gone(&mut d, &[(3, 5)]))];
                let laid = kept.without(0, &gone);
                assert_eq!((kept.shown("Main"), kept.shown("Other")), was, "seed {seed} step {step}");
                let mut over = was.0.clone();
                laid.into_iter().for_each(|(r, c, v)| over[r][c] = v);
                assert_eq!(over, crate::formula::compute_hidden(&book, &names, "Main", &gone), "seed {seed} step {step} {hidden:?}: {typed:#?}");
                // The window puts what is told onto what it had, and has the sheet.
                if on == 0 {
                    window.resize(reached.rows, Vec::new());
                    window.iter_mut().for_each(|r| r.resize(reached.cols, String::new()));
                    for (r, c, v) in reached.values {
                        window[r][c] = v;
                    }
                } else {
                    window = kept.shown("Main");
                }
                assert_eq!(window, kept.shown("Main"), "seed {seed} step {step}");
            }
        }
        assert!(compared > 1000, "{compared} changes compared");
    }

    #[test]
    fn a_filter_changes_subtotals_and_what_looks_at_them_and_nothing_else() {
        let text = |rows: &[&[&str]]| rows.iter().map(|r| r.iter().map(|t| (*t).to_owned()).collect()).collect::<Vec<Vec<String>>>();
        let main = text(&[&["Item", "Cost"], &["Pen", "2"], &["Ink", "5"], &["Pen", "3"], &["=SUM(B2:B4)", "=SUBTOTAL(9,B2:B4)", "=SUBTOTAL(101,B2:B4)", "=B5*2", "=Other!A1", "=SUBTOTAL(9,B2:B2)"]]);
        let other = text(&[&["=SUBTOTAL(109,Main!B2:B4)+1"]]);
        let mut book = Workbook::new(vec![("Main".into(), main), ("Other".into(), other)], Names::new());
        let none = Filters::new();
        let was = book.shown("Main");
        assert_eq!(was[4], ["10", "10", "3.3333333333", "20", "11", "2"]);
        let some = |v: &[(usize, usize, &str)]| v.iter().map(|(r, c, t)| (*r, *c, (*t).to_owned())).collect::<Vec<_>>();
        assert_eq!(book.filtered("Main", &[(2, 2)], &none), some(&[(4, 1, "5"), (4, 2, "2.5"), (4, 3, "10"), (4, 4, "6")]));
        assert_eq!(book.shown("Main"), was);
        assert!(book.filtered("Main", &[], &none).is_empty() && book.filtered("Main", &[(9, 400)], &none).is_empty() && book.filtered("Gone", &[(1, 2)], &none).is_empty());
        // A formula taken away is no longer looked at.
        book.set("Main", &[(4, 1, "7".into()), (4, 2, String::new())]);
        assert_eq!(book.filtered("Main", &[(2, 2)], &none), some(&[(4, 4, "6")]));
    }

    #[test]
    fn a_sheet_counts_another_as_its_filter_leaves_it() {
        let text = |rows: &[&[&str]]| rows.iter().map(|r| r.iter().map(|t| (*t).to_owned()).collect()).collect::<Vec<Vec<String>>>();
        let sales = text(&[&["Region", "Sold"], &["North", "10"], &["South", "4"], &["", "6"], &["north", "3"], &["Total", "=SUBTOTAL(9,B2:B5)"]]);
        let report = text(&[&["=Sales!B6", "=SUBTOTAL(9,Sales!B2:B5)", "=SUM(Sales!B2:B5)", "=B1*2"]]);
        let mut book = Workbook::new(vec![("Report".into(), report), ("Sales".into(), sales)], Names::new());
        let hides = |sheet: &str, col: usize, values: &[&str]| Filters::from([(sheet.to_owned(), HashMap::from([(col, values.iter().map(|v| (*v).to_owned()).collect())]))]);
        let some = |v: &[(usize, usize, &str)]| v.iter().map(|(r, c, t)| (*r, *c, (*t).to_owned())).collect::<Vec<_>>();
        // North is hidden and north, written another way, is not, as in the window.
        assert_eq!(book.filtered("Report", &[], &hides("Sales", 0, &["North", "(Blanks)"])), some(&[(0, 0, "7"), (0, 1, "7"), (0, 3, "14")]));
        assert_eq!(book.shown("Report"), [["23", "23", "23", "46"]]);
        // The total row stays in view, whatever is hidden; a sheet's own filter comes as its rows, never by its name.
        assert_eq!(book.filtered("Report", &[], &hides("Sales", 0, &["Total"])), []);
        assert_eq!(book.filtered("Sales", &[], &hides("Sales", 0, &["North"])), []);
        assert_eq!(book.filtered("Sales", &[(1, 1)], &hides("Report", 0, &["23"])), some(&[(5, 1, "13")]));
        assert_eq!(book.filtered("Report", &[], &hides("Gone", 0, &["North"])), []);
    }

    #[test]
    #[ignore = "a measurement: cargo test --release -p mobius-workspace filter_on_a_large_sheet -- --ignored --nocapture"]
    fn a_filter_on_a_large_sheet_is_quick() {
        let mut rows: Vec<Vec<String>> = (1..=5000).map(|r| (0..11).map(|c| (r * c % 97).to_string()).chain([format!("=SUM(A{r}:K{r})")]).collect()).collect();
        rows.push((0..12).map(|c| format!("=SUBTOTAL(9,{0}1:{0}5000)", char::from(b'A' + c))).collect());
        let mut book = Workbook::new(vec![("S".into(), rows)], Names::new());
        let every_other: Vec<(usize, usize)> = (0..5000).step_by(2).map(|r| (r, r)).collect();
        let began = std::time::Instant::now();
        assert_eq!(book.filtered("S", &every_other, &Filters::new()).len(), 12);
        println!("a filter on 5,000 rows by 12 columns: {:?}", began.elapsed());
    }

    #[test]
    fn only_what_looks_at_a_cell_is_worked_out_again() {
        let rows: Vec<Vec<String>> = (1..=1000).map(|r| vec!["2".into(), format!("=A{r}*3"), if r == 1 { "=SUM(B1:B1000)".into() } else { String::new() }]).collect();
        let mut book = Workbook::new(vec![("S".into(), rows)], Names::new());
        let got = book.set("S", &[(9, 0, "5".into())]).unwrap();
        assert_eq!(got.values, [(0, 2, "6009".into()), (9, 0, "5".into()), (9, 1, "15".into())]);
    }
}
