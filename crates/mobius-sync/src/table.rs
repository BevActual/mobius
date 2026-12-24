//! A sheet (a CSV file) as a CRDT, cell by cell. As one text, two people filling in the next two columns of a row add at
//! the same character, and one's cell lands under the other's heading. Here each row and column has a key of its own and
//! a cell is kept by both, so a cell typed at the same moment as another, or while someone inserts a row above it,
//! stays in its row and column. The same cell typed twice ends as one of the two, on every device.
//!
//! The keys live in two lists (the order of the rows and of the columns), and the cells in one map. All three are the
//! document's own, never made inside another value, so two devices that each start keeping a sheet this way at once
//! still fill the same ones.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use sha2::{Digest, Sha256};
use yrs::updates::decoder::Decode;
use yrs::{Any, Array, ArrayRef, Doc, Map, MapRef, Out, ReadTxn, Transact, TransactionMut};

use crate::Res;

/// Between a cell's row and column in its key.
const MARK: char = '\u{1f}';
/// A bigger sheet is kept as text: a key and a place for every cell would weigh more than the cells.
pub const MOST_CELLS: usize = 200_000;
/// How many pairs of rows (or columns) are weighed against each other to tell which became which.
const MOST_PAIRS: usize = 1_000_000;

pub type Rows = Vec<Vec<String>>;

pub struct Table {
    rows: ArrayRef,
    cols: ArrayRef,
    cells: MapRef,
    /// `on`: whether the sheet is kept here, or (false, or not said) as text.
    meta: MapRef,
}

/// A sheet's rows with nothing empty at their ends, which a sheet doesn't keep (as `mobius_workspace::sheets`).
fn trimmed(mut rows: Rows) -> Rows {
    for row in &mut rows {
        while row.last().is_some_and(String::is_empty) {
            row.pop();
        }
    }
    while rows.last().is_some_and(Vec::is_empty) {
        rows.pop();
    }
    rows
}

/// The rows of a CSV file, read and written as Sheets does (`parse_csv` and `write_csv` in `mobius_workspace::sheets`).
pub fn parse(text: &str) -> Rows {
    let (mut rows, mut row, mut cell, mut quoted) = (Rows::new(), Vec::new(), String::new(), false);
    let mut chars = text.strip_prefix('\u{feff}').unwrap_or(text).chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                cell.push('"');
                chars.next();
            }
            '"' if quoted => quoted = false,
            c if quoted => cell.push(c),
            '"' if cell.is_empty() => quoted = true,
            ',' => row.push(std::mem::take(&mut cell)),
            '\r' => {}
            '\n' => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
            }
            c => cell.push(c),
        }
    }
    row.push(cell);
    rows.push(row);
    trimmed(rows)
}

pub fn write(rows: &Rows) -> String {
    let mut out = String::new();
    for row in rows {
        for (i, c) in row.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            if c.contains([',', '"', '\n', '\r']) || c.starts_with(' ') || c.ends_with(' ') {
                out.push_str(&format!("\"{}\"", c.replace('"', "\"\"")));
            } else {
                out.push_str(c);
            }
        }
        out.push('\n');
    }
    out
}

pub fn small_enough(rows: &Rows) -> bool {
    rows.iter().map(|r| r.len().max(1)).sum::<usize>() <= MOST_CELLS
}

/// The change that turns a sheet kept as `text` until now into cells. It is the very same change on every device that
/// has that text (its author is the text itself), so two devices that both do it don't write over what the other typed.
pub fn from_text(text: &str, rows: &Rows) -> Res<yrs::Update> {
    let hash = Sha256::digest(text.as_bytes());
    let author = hash.iter().take(6).fold(0u64, |n, b| (n << 8) | u64::from(*b)) | (1 << 48);
    let doc = Doc::with_client_id(author);
    let table = Table::of(&doc);
    {
        let mut txn = doc.transact_mut();
        table.set(&mut txn, rows);
        table.set_on(&mut txn, true);
    }
    let state = doc.transact().encode_state_as_update_v1(&yrs::StateVector::default());
    yrs::Update::decode_v1(&state).map_err(|e| e.to_string())
}

fn keys<T: ReadTxn>(list: &ArrayRef, txn: &T) -> Vec<String> {
    let mut seen = HashSet::new();
    list.iter(txn).filter_map(|o| if let Out::Any(Any::String(s)) = o { Some(s.to_string()) } else { None }).filter(|s| seen.insert(s.clone())).collect()
}

/// The next counted key after those there: the same on two devices that add at once, so both add one column.
fn next_key(prefix: char, have: &mut usize) -> String {
    *have += 1;
    format!("{prefix}{}", *have - 1)
}
fn counted(prefix: char, keys: &[String]) -> usize {
    keys.iter().filter_map(|k| k.strip_prefix(prefix)?.parse::<usize>().ok()).max().map_or(0, |n| n + 1)
}
fn own_key(have: &mut usize) -> String {
    crate::key::new_doc_id().map_or_else(|_| next_key('r', have), |id| format!("n{}", &id[..12]))
}

/// Which old one each new one is, in order, so that as much as possible stays what it was. Two that share nothing can
/// still be one changed whole, but never at the cost of two that share something.
fn paired(old: usize, new: usize, alike: impl Fn(usize, usize) -> u32) -> Vec<Option<usize>> {
    if old.saturating_mul(new) > MOST_PAIRS {
        return (0..new).map(|i| (i < old).then_some(i)).collect();
    }
    let at = |i: usize, j: usize| i * (new + 1) + j;
    let mut best = vec![0u32; (old + 1) * (new + 1)];
    let like: Vec<u32> = (0..old * new).map(|n| 1 + 8 * alike(n / new, n % new)).collect();
    for i in (0..old).rev() {
        for j in (0..new).rev() {
            best[at(i, j)] = (best[at(i + 1, j + 1)] + like[i * new + j]).max(best[at(i + 1, j)]).max(best[at(i, j + 1)]);
        }
    }
    let mut out = vec![None; new];
    let (mut i, mut j) = (0, 0);
    while i < old && j < new {
        if best[at(i, j)] == best[at(i + 1, j + 1)] + like[i * new + j] {
            out[j] = Some(i);
            (i, j) = (i + 1, j + 1);
        } else if best[at(i, j)] == best[at(i + 1, j)] {
            i += 1;
        } else {
            j += 1;
        }
    }
    out
}

/// The same, with what is unchanged at both ends set aside first.
fn aligned(old: usize, new: usize, same: impl Fn(usize, usize) -> bool, alike: impl Fn(usize, usize) -> u32) -> Vec<Option<usize>> {
    let most = old.min(new);
    let start = (0..most).take_while(|&i| same(i, i)).count();
    let end = (0..most - start).take_while(|&i| same(old - 1 - i, new - 1 - i)).count();
    let mut out: Vec<Option<usize>> = (0..start).map(Some).collect();
    out.extend(paired(old - start - end, new - start - end, |i, j| alike(i + start, j + start)).into_iter().map(|p| p.map(|i| i + start)));
    out.extend((old - end..old).map(Some));
    out
}

impl Table {
    pub fn of(doc: &Doc) -> Table {
        Table { rows: doc.get_or_insert_array("rows"), cols: doc.get_or_insert_array("cols"), cells: doc.get_or_insert_map("cells"), meta: doc.get_or_insert_map("table") }
    }

    pub fn on<T: ReadTxn>(&self, txn: &T) -> bool {
        matches!(self.meta.get(txn, "on"), Some(Out::Any(Any::Bool(true))))
    }

    pub fn set_on(&self, txn: &mut TransactionMut, on: bool) {
        if self.on(txn) != on {
            self.meta.insert(txn, "on", on);
        }
    }

    /// Whether a sheet was ever kept here.
    pub fn used<T: ReadTxn>(&self, txn: &T) -> bool {
        self.meta.get(txn, "on").is_some()
    }

    fn grid<T: ReadTxn>(&self, txn: &T) -> (Vec<String>, Vec<String>, Rows) {
        let (rows, cols) = (keys(&self.rows, txn), keys(&self.cols, txn));
        let row_at: HashMap<&str, usize> = rows.iter().enumerate().map(|(i, k)| (k.as_str(), i)).collect();
        let col_at: HashMap<&str, usize> = cols.iter().enumerate().map(|(i, k)| (k.as_str(), i)).collect();
        let mut grid: Rows = vec![Vec::new(); rows.len()];
        for (key, v) in self.cells.iter(txn) {
            let Some((r, c)) = key.split_once(MARK) else { continue };
            // A cell typed in a row or column taken away meanwhile went with it.
            let (Some(&r), Some(&c), Out::Any(Any::String(s))) = (row_at.get(r), col_at.get(c), v) else { continue };
            if grid[r].len() <= c {
                grid[r].resize(c + 1, String::new());
            }
            grid[r][c] = s.to_string();
        }
        (rows, cols, grid)
    }

    pub fn read<T: ReadTxn>(&self, txn: &T) -> Rows {
        trimmed(self.grid(txn).2)
    }

    /// Makes the sheet say `new`, changing only the cells, rows and columns that did.
    pub fn set(&self, txn: &mut TransactionMut, new: &Rows) {
        let (row_keys, col_keys, old) = self.grid(txn);
        let cell = |rows: &Rows, r: usize, c: usize| -> Option<String> { rows.get(r).and_then(|row| row.get(c)).filter(|s| !s.is_empty()).cloned() };
        let width = new.iter().map(Vec::len).max().unwrap_or(0);

        // Columns first. Rows and columns don't come and go in one save, so with as many rows as before each column is
        // told by what is in it; otherwise the columns are where they were.
        let old_rows = trimmed(old.clone()).len();
        let mut cols: Vec<Option<usize>> = if old_rows == new.len() {
            let same = |i: usize, j: usize| (0..new.len()).all(|r| old[r].get(i).filter(|s| !s.is_empty()) == new[r].get(j).filter(|s| !s.is_empty()));
            let alike = |i: usize, j: usize| (0..new.len()).filter(|&r| old[r].get(i).is_some_and(|s| !s.is_empty() && new[r].get(j) == Some(s))).count() as u32;
            aligned(col_keys.len(), width, same, alike)
        } else {
            (0..width).map(|j| (j < col_keys.len()).then_some(j)).collect()
        };
        // An empty column at the end, which the file can't show, keeps its key for when it is filled in.
        let after = cols.iter().flatten().max().map_or(0, |m| m + 1);
        if cols.iter().all(Option::is_some) {
            cols.extend((after..col_keys.len()).map(Some));
        }
        let mut next = counted('c', &col_keys);
        let last = cols.iter().rposition(Option::is_some).map_or(0, |i| i + 1);
        let new_cols: Vec<String> = cols
            .iter()
            .enumerate()
            .map(|(j, was)| match was {
                Some(i) => col_keys[*i].clone(),
                // Past the last: counted, so two people filling in the next columns mean the same ones.
                None if j >= last => next_key('c', &mut next),
                None => own_key(&mut next),
            })
            .collect();

        // The old rows as the new columns see them.
        let seen: Rows = old.iter().map(|row| cols.iter().map(|was| was.and_then(|i| row.get(i)).cloned().unwrap_or_default()).collect()).collect();
        let same = |i: usize, j: usize| (0..cols.len()).all(|c| cell(&seen, i, c) == cell(new, j, c));
        let alike = |i: usize, j: usize| new[j].iter().enumerate().filter(|(c, s)| !s.is_empty() && seen[i].get(*c) == Some(*s)).count() as u32;
        let rows = aligned(row_keys.len(), new.len(), same, alike);
        let mut next = counted('r', &row_keys);
        // A sheet kept here for the first time gets counted rows, the same on every device that does it.
        let first = !self.used(txn);
        let new_rows: Vec<String> = rows
            .iter()
            .enumerate()
            .map(|(j, was)| match was {
                Some(i) => row_keys[*i].clone(),
                None if first || new[j].is_empty() => next_key('r', &mut next),
                None => own_key(&mut next),
            })
            .collect();

        let mut there: HashMap<String, Out> = self.cells.iter(txn).map(|(k, v)| (k.to_string(), v)).collect();
        for (j, row) in new_rows.iter().enumerate() {
            for (c, col) in new_cols.iter().enumerate() {
                let key = format!("{row}{MARK}{col}");
                let was = there.remove(&key);
                match cell(new, j, c) {
                    Some(s) => {
                        if !matches!(&was, Some(Out::Any(Any::String(w))) if **w == *s) {
                            self.cells.insert(txn, key, Any::String(Arc::from(s.as_str())));
                        }
                    }
                    None if was.is_some() => {
                        self.cells.remove(txn, &key);
                    }
                    None => {}
                }
            }
        }
        // The cells of rows and columns that went.
        for key in there.keys() {
            self.cells.remove(txn, key);
        }
        if new_rows != row_keys {
            crate::json::set_order(&self.rows, txn, &new_rows);
        }
        if new_cols != col_keys {
            crate::json::set_order(&self.cols, txn, &new_cols);
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::doc::{Content, TextDoc};

    fn sheet(text: &str) -> TextDoc {
        let d = TextDoc::new();
        d.set_content(Content::Table, text.as_bytes()).unwrap();
        d
    }
    fn says(d: &TextDoc) -> String {
        String::from_utf8(d.content(Content::Table)).unwrap()
    }
    /// Two devices with one sheet each save theirs at the same moment; both must end the same.
    fn at_once(base: &str, a: &str, b: &str) -> String {
        let one = sheet(base);
        let two = TextDoc::load(&one.state()).unwrap();
        one.set_content(Content::Table, a.as_bytes()).unwrap();
        two.set_content(Content::Table, b.as_bytes()).unwrap();
        let (x, y) = (one.state(), two.state());
        one.apply(&y).unwrap();
        two.apply(&x).unwrap();
        assert_eq!(says(&one), says(&two));
        says(&one)
    }

    #[test]
    fn cells_filled_in_at_once_stay_in_their_own_columns_and_rows() {
        assert_eq!(at_once("Item,Cost\nHotel,320\n", "Item,Cost,Paid\nHotel,320\n", "Item,Cost,,Who\nHotel,320\n"), "Item,Cost,Paid,Who\nHotel,320\n");
        assert_eq!(at_once("a,b\n1,2\n", "a,b\n1,9\n", "a,b\n8,2\n"), "a,b\n8,9\n");
        // The next free row filled in by both is a row of each.
        let both = at_once("a\n1\n", "a\n1\nAnn\n", "a\n1\nBen\n");
        assert!(["a\n1\nAnn\nBen\n", "a\n1\nBen\nAnn\n"].contains(&both.as_str()), "{both}");
    }

    #[test]
    fn a_cell_changed_while_rows_or_columns_come_and_go_stays_with_its_row_and_column() {
        // A row put in above: the formula below it is rewritten by one, a cell beside it by the other.
        assert_eq!(at_once("x,1\ny,2\nz,=B2\n", "x,1\nnew,5\ny,2\nz,=B3\n", "x,1\ny,7\nzz,=B2\n"), "x,1\nnew,5\ny,7\nzz,=B3\n");
        // A column put in before another being typed in.
        assert_eq!(at_once("a,b,c\n1,2,3\n4,5,6\n", "a,new,b,c\n1,,2,3\n4,,5,6\n", "a,b,c\n1,2,30\n4,50,6\n"), "a,new,b,c\n1,,2,30\n4,,50,6\n");
        // A column taken away.
        assert_eq!(at_once("a,b,c\n1,2,3\n", "a,c\n1,3\n", "a,b,c\n1,2,30\n"), "a,c\n1,30\n");
        assert_eq!(at_once("a,b,c\n1,2,3\n", "a,b\n1,2\n", "a,b,c\n10,2,3\n"), "a,b\n10,2\n");
    }

    #[test]
    fn whatever_is_saved_reads_back_and_two_devices_always_agree() {
        let mut seed = 5u32;
        let mut rnd = move |n: u32| {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            (seed >> 16) % n
        };
        let cells = ["", "", "1", "=A1", "Hotel, Lisbon", "say \"yes\"", " two\nlines", "é"];
        for _ in 0..60 {
            let mut grid = |h: u32, w: u32| super::write(&super::trimmed((0..h).map(|_| (0..w).map(|_| cells[rnd(8) as usize].to_string()).collect()).collect()));
            let one = sheet(&grid(4, 3));
            let two = TextDoc::load(&one.state()).unwrap();
            for _ in 0..4 {
                for d in [&one, &two] {
                    let text = grid(5, 4);
                    d.set_content(Content::Table, text.as_bytes()).unwrap();
                    assert_eq!(says(d), text);
                }
                let (x, y) = (one.state(), two.state());
                one.apply(&y).unwrap();
                two.apply(&x).unwrap();
                assert_eq!(says(&one), says(&two));
            }
        }
    }

    #[test]
    fn a_sheet_kept_as_text_before_goes_on_cell_by_cell_the_same_on_two_devices() {
        let one = TextDoc::new();
        one.set_content(Content::Text, b"a,b\n1,2\n").unwrap();
        let two = TextDoc::load(&one.state()).unwrap();
        assert_eq!(says(&two), "a,b\n1,2\n");
        one.set_content(Content::Table, b"a,b\n1,2\n3,4\n").unwrap();
        two.set_content(Content::Table, b"a,b\n10,2\n").unwrap();
        let (x, y) = (one.state(), two.state());
        one.apply(&y).unwrap();
        two.apply(&x).unwrap();
        assert_eq!(says(&one), says(&two));
        assert_eq!(says(&one), "a,b\n10,2\n3,4\n");
    }

    #[test]
    fn a_very_big_sheet_goes_as_text_and_comes_back_to_cells() {
        let big = "1\n".repeat(super::MOST_CELLS + 1);
        let d = sheet("a\n");
        d.set_content(Content::Table, big.as_bytes()).unwrap();
        assert_eq!(d.content(Content::Table).len(), big.len());
        d.set_content(Content::Table, b"a,b\n").unwrap();
        assert_eq!(says(&d), "a,b\n");
    }
}
