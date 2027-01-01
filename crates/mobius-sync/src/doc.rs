//! The CRDTs: one per synced file, and the vault's index (which id is which path).
//!
//! A file is kept by what it is ([`Content`]): text as one Yrs `Text`, its new text applied as edits by line and then
//! by character inside each changed run of lines, so edits made elsewhere in the same file on another device merge
//! instead of being overwritten; JSON as maps (see `json.rs`); a sheet by its cells (see `table.rs`); anything else as its bytes, the last change winning.

use std::collections::BTreeMap;

use similar::{Algorithm, DiffOp};
use yrs::types::ToJson;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, GetString, Map, MapRef, OffsetKind, Options, Out, ReadTxn, StateVector, Text, TextRef, Transact, TransactionMut, Update};

use crate::Res;
use crate::table::{self, Table};

fn new_doc() -> Doc {
    Doc::with_options(Options { offset_kind: OffsetKind::Bytes, ..Options::default() })
}

fn apply(doc: &Doc, update: &[u8]) -> Res<()> {
    let u = Update::decode_v1(update).map_err(|e| format!("a change that isn't a document change: {e}"))?;
    doc.transact_mut().apply_update(u).map_err(|e| format!("a change that doesn't apply: {e}"))
}

fn full(doc: &Doc) -> Vec<u8> {
    doc.transact().encode_state_as_update_v1(&StateVector::default())
}

/// How a file is kept, by its name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Content {
    Text,
    Json,
    /// A sheet (CSV), cell by cell (`table.rs`).
    Table,
    Whole,
}

/// Extensions kept as text.
const TEXT: &[&str] = &["md", "markdown", "txt", "tsv", "ics", "vcf", "html", "htm", "css", "svg", "xml", "yaml", "yml", "toml"];

impl Content {
    pub fn of(path: &str) -> Content {
        let name = path.rsplit('/').next().unwrap_or(path);
        let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
        if ext == "json" {
            Content::Json
        } else if ext == "csv" {
            Content::Table
        } else if TEXT.contains(&ext.as_str()) {
            Content::Text
        } else {
            Content::Whole
        }
    }
}

/// One synced file.
pub struct TextDoc {
    doc: Doc,
    text: TextRef,
    json: MapRef,
    whole: MapRef,
    table: Table,
}

impl Default for TextDoc {
    fn default() -> Self {
        TextDoc::new()
    }
}

impl TextDoc {
    pub fn new() -> TextDoc {
        let doc = new_doc();
        let text = doc.get_or_insert_text("body");
        let json = doc.get_or_insert_map("json");
        let whole = doc.get_or_insert_map("whole");
        let table = Table::of(&doc);
        TextDoc { doc, text, json, whole, table }
    }

    /// A document from its saved state.
    pub fn load(state: &[u8]) -> Res<TextDoc> {
        let d = TextDoc::new();
        d.apply(state)?;
        Ok(d)
    }

    /// Everything, as one update: what is saved, and what a snapshot sends.
    pub fn state(&self) -> Vec<u8> {
        full(&self.doc)
    }

    pub fn apply(&self, update: &[u8]) -> Res<()> {
        apply(&self.doc, update)
    }

    pub fn text(&self) -> String {
        self.text.get_string(&self.doc.transact())
    }

    /// The file's bytes as the document has them.
    pub fn content(&self, kind: Content) -> Vec<u8> {
        match kind {
            Content::Text => self.text().into_bytes(),
            Content::Json => {
                let txn = self.doc.transact();
                match self.json.get(&txn, "v") {
                    Some(v) => {
                        let mut out = serde_json::to_vec_pretty(&crate::json::read(&v, &txn)).unwrap_or_default();
                        out.push(b'\n');
                        out
                    }
                    None => Vec::new(),
                }
            }
            Content::Table => {
                let txn = self.doc.transact();
                // One not changed since sheets were kept as text, or a very big one, is text still.
                if self.table.on(&txn) { table::write(&self.table.read(&txn)).into_bytes() } else { self.text.get_string(&txn).into_bytes() }
            }
            Content::Whole => match self.whole.get(&self.doc.transact(), "bytes") {
                Some(Out::Any(Any::Buffer(b))) => b.to_vec(),
                _ => Vec::new(),
            },
        }
    }

    /// The hash of the whole file the last change replaced ("" for the first).
    pub fn whole_base(&self) -> String {
        match self.whole.get(&self.doc.transact(), "base") {
            Some(Out::Any(Any::String(s))) => s.to_string(),
            _ => String::new(),
        }
    }

    /// Whether the document has anything of this kind yet (a document whose first change hasn't arrived has not).
    pub fn has(&self, kind: Content) -> bool {
        let txn = self.doc.transact();
        match kind {
            Content::Text => self.text.len(&txn) > 0,
            Content::Table => self.table.on(&txn) || self.text.len(&txn) > 0,
            Content::Json => self.json.get(&txn, "v").is_some(),
            Content::Whole => self.whole.get(&txn, "bytes").is_some(),
        }
    }

    /// Whether `bytes` say the same as the document: for JSON and a sheet, the same values however they are laid out.
    pub fn same(&self, kind: Content, bytes: &[u8]) -> bool {
        match kind {
            Content::Json => match serde_json::from_slice::<serde_json::Value>(bytes) {
                Ok(v) => {
                    let txn = self.doc.transact();
                    self.json.get(&txn, "v").is_some_and(|now| crate::json::read(&now, &txn) == crate::json::as_kept(&v))
                }
                Err(_) => false,
            },
            Content::Table => {
                let now = self.content(kind);
                now == bytes || std::str::from_utf8(bytes).is_ok_and(|b| table::parse(b) == table::parse(&String::from_utf8_lossy(&now)))
            }
            _ => self.content(kind) == bytes,
        }
    }

    /// Makes the document say `bytes`, and returns the change to send, or `None` when it already does. Text that
    /// isn't UTF-8 and JSON that doesn't parse are refused, so a half-written file is read again next round.
    pub fn set_content(&self, kind: Content, bytes: &[u8]) -> Res<Option<Vec<u8>>> {
        match kind {
            Content::Text => {
                let text = std::str::from_utf8(bytes).map_err(|_| "not UTF-8 text".to_string())?;
                Ok(self.set_text(text))
            }
            Content::Json => {
                let v: serde_json::Value = serde_json::from_slice(bytes).map_err(|e| format!("not JSON: {e}"))?;
                if self.same(kind, bytes) {
                    return Ok(None);
                }
                let mut txn = self.doc.transact_mut();
                crate::json::merge(&self.json, &mut txn, "v", &crate::json::as_kept(&v));
                Ok(Some(txn.encode_update_v1()))
            }
            Content::Table => {
                let text = std::str::from_utf8(bytes).map_err(|_| "not UTF-8 text".to_string())?;
                let rows = table::parse(text);
                if self.has(kind) && self.same(kind, bytes) {
                    return Ok(None);
                }
                let was = self.text();
                let mut txn = self.doc.transact_mut();
                if table::small_enough(&rows) {
                    // Kept as text until now: first the cells it had, which every device makes the same, then the change.
                    if !self.table.used(&txn) && !was.is_empty() {
                        let before = table::parse(&was);
                        if table::small_enough(&before) {
                            txn.apply_update(table::from_text(&was, &before)?).map_err(|e| e.to_string())?;
                        }
                    }
                    self.table.set_on(&mut txn, true);
                    self.table.set(&mut txn, &rows);
                } else {
                    apply_edits(&self.text, &mut txn, &was, text);
                    self.table.set_on(&mut txn, false);
                }
                Ok(Some(txn.encode_update_v1()))
            }
            Content::Whole => {
                let had = self.has(kind);
                let before = self.content(kind);
                if had && before == bytes {
                    return Ok(None);
                }
                // What it replaced goes with it, so a device whose own change lost to another made at the same time
                // can tell (the winner didn't build on its) and keep its copy.
                let base = if had { crate::key::sha256_hex(&before) } else { String::new() };
                let mut txn = self.doc.transact_mut();
                self.whole.insert(&mut txn, "bytes", Any::Buffer(bytes.into()));
                self.whole.insert(&mut txn, "base", base);
                Ok(Some(txn.encode_update_v1()))
            }
        }
    }

    /// Makes the document read `new` with as few edits as it can, and returns them as an update to send, or `None`
    /// when it already does.
    pub fn set_text(&self, new: &str) -> Option<Vec<u8>> {
        let old = self.text();
        if old == new {
            return None;
        }
        let mut txn = self.doc.transact_mut();
        // Edits go from the end back, so the offsets still to come stay right.
        apply_edits(&self.text, &mut txn, &old, new);
        Some(txn.encode_update_v1())
    }
}

/// Turns `text`, which says `old`, into `new` with only the edits that takes.
pub(crate) fn apply_edits(text: &TextRef, txn: &mut TransactionMut, old: &str, new: &str) {
    // From the end back, so the places still to come stay right.
    for (at, remove, insert) in edits(old, new).into_iter().rev() {
        if remove > 0 {
            text.remove_range(txn, at as u32, remove as u32);
        }
        if !insert.is_empty() {
            text.insert(txn, at as u32, insert);
        }
    }
}

/// The edits that make `old` into `new`: (byte offset in `old`, bytes removed, text inserted), in order.
fn edits<'a>(old: &str, new: &'a str) -> Vec<(usize, usize, &'a str)> {
    let old_lines: Vec<&str> = old.split_inclusive('\n').collect();
    let new_lines: Vec<&str> = new.split_inclusive('\n').collect();
    let starts = |lines: &[&str]| {
        let mut at = vec![0usize];
        for l in lines {
            at.push(at.last().copied().unwrap_or(0) + l.len());
        }
        at
    };
    let (old_at, new_at) = (starts(&old_lines), starts(&new_lines));
    let mut out = Vec::new();
    for op in &similar::capture_diff_slices(Algorithm::Myers, &old_lines, &new_lines) {
        let (o0, o1, n0, n1) = match *op {
            DiffOp::Equal { .. } => continue,
            DiffOp::Delete { old_index, old_len, new_index } => (old_index, old_index + old_len, new_index, new_index),
            DiffOp::Insert { old_index, new_index, new_len } => (old_index, old_index, new_index, new_index + new_len),
            DiffOp::Replace { old_index, old_len, new_index, new_len } => {
                (old_index, old_index + old_len, new_index, new_index + new_len)
            }
        };
        let (os, oe, ns, ne) = (old_at[o0], old_at[o1], new_at[n0], new_at[n1]);
        let (o, n) = (&old[os..oe], &new[ns..ne]);
        // Inside the changed lines, keep what is the same at the start and the end (whole characters only).
        let pre = common_prefix(o, n);
        let suf = common_suffix(&o[pre..], &n[pre..]);
        out.push((os + pre, o.len() - pre - suf, &n[pre..n.len() - suf]));
    }
    out
}

fn common_prefix(a: &str, b: &str) -> usize {
    a.char_indices().zip(b.chars()).find(|((_, x), y)| x != y).map_or(a.len().min(b.len()), |((i, _), _)| i)
}

fn common_suffix(a: &str, b: &str) -> usize {
    let mut n = 0;
    for (x, y) in a.chars().rev().zip(b.chars().rev()) {
        if x != y {
            break;
        }
        n += x.len_utf8();
    }
    n
}

/// One entry of the index.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub path: String,
    pub gone: bool,
}

/// The vault's index: document id → its path, and whether it was deleted. Two maps, so a rename on one device and a
/// delete on another each keep their own field.
pub struct IndexDoc {
    doc: Doc,
    paths: MapRef,
    gone: MapRef,
}

impl Default for IndexDoc {
    fn default() -> Self {
        IndexDoc::new()
    }
}

impl IndexDoc {
    pub fn new() -> IndexDoc {
        let doc = new_doc();
        let paths = doc.get_or_insert_map("paths");
        let gone = doc.get_or_insert_map("gone");
        IndexDoc { doc, paths, gone }
    }

    pub fn load(state: &[u8]) -> Res<IndexDoc> {
        let d = IndexDoc::new();
        d.apply(state)?;
        Ok(d)
    }

    pub fn state(&self) -> Vec<u8> {
        full(&self.doc)
    }

    pub fn apply(&self, update: &[u8]) -> Res<()> {
        apply(&self.doc, update)
    }

    /// Every document the index knows, by id.
    pub fn entries(&self) -> BTreeMap<String, Entry> {
        let txn = self.doc.transact();
        let mut out = BTreeMap::new();
        for (id, v) in self.paths.iter(&txn) {
            let path = match v {
                Out::Any(Any::String(s)) => s.to_string(),
                other => match other.to_json(&txn) {
                    Any::String(s) => s.to_string(),
                    _ => continue,
                },
            };
            let gone = matches!(self.gone.get(&txn, id), Some(Out::Any(Any::Bool(true))));
            out.insert(id.to_string(), Entry { path, gone });
        }
        out
    }

    /// Sets a document's path, and that it is there (not deleted). Returns the update to send.
    pub fn put(&self, id: &str, path: &str) -> Vec<u8> {
        let mut txn = self.doc.transact_mut();
        let now = self.paths.get(&txn, id);
        if !matches!(&now, Some(Out::Any(Any::String(s))) if s.as_ref() == path) {
            self.paths.insert(&mut txn, id, path);
        }
        if matches!(self.gone.get(&txn, id), Some(Out::Any(Any::Bool(true)))) {
            self.gone.insert(&mut txn, id, false);
        }
        txn.encode_update_v1()
    }

    /// Marks a document deleted. Returns the update to send.
    pub fn remove(&self, id: &str) -> Vec<u8> {
        let mut txn = self.doc.transact_mut();
        self.gone.insert(&mut txn, id, true);
        txn.encode_update_v1()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sync(a: &TextDoc, b: &TextDoc) {
        let (sa, sb) = (a.state(), b.state());
        a.apply(&sb).unwrap();
        b.apply(&sa).unwrap();
    }

    #[test]
    fn edits_in_different_places_on_two_devices_both_land() {
        let a = TextDoc::new();
        a.set_text("# Plan\n\nOne.\n\nTwo.\n\nThree.\n");
        let b = TextDoc::load(&a.state()).unwrap();
        a.set_text("# Plan\n\nOne, done.\n\nTwo.\n\nThree.\n");
        b.set_text("# Plan\n\nOne.\n\nTwo.\n\nThree, later.\n\nFour.\n");
        sync(&a, &b);
        assert_eq!(a.text(), "# Plan\n\nOne, done.\n\nTwo.\n\nThree, later.\n\nFour.\n");
        assert_eq!(a.text(), b.text());
    }

    #[test]
    fn an_edit_is_sent_as_the_change_only_and_applies_on_the_other_side() {
        let a = TextDoc::new();
        let long = "line\n".repeat(2000);
        a.set_text(&long);
        let b = TextDoc::load(&a.state()).unwrap();
        let edited = long.replacen("line\n", "first line\n", 1);
        let u = a.set_text(&edited).unwrap();
        assert!(u.len() < 200, "{} bytes for one word", u.len());
        b.apply(&u).unwrap();
        assert_eq!(b.text(), edited);
        assert!(a.set_text(&edited).is_none());
    }

    #[test]
    fn characters_beyond_ascii_keep_their_place() {
        let a = TextDoc::new();
        a.set_text("Café — ünïcode 😀 end\nzwei\n");
        let b = TextDoc::load(&a.state()).unwrap();
        a.set_text("Café — ünïcödé 😀 end\nzwei\n");
        b.set_text("Café — ünïcode 😀 end\nzwei drei\n");
        sync(&a, &b);
        assert_eq!(a.text(), "Café — ünïcödé 😀 end\nzwei drei\n");
        assert_eq!(b.text(), a.text());
    }

    fn json(d: &TextDoc) -> serde_json::Value {
        serde_json::from_slice(&d.content(Content::Json)).unwrap()
    }

    /// Two devices start from `base` and each make one change at the same moment; both must end the same.
    fn at_once(base: serde_json::Value, a: impl FnOnce(&mut serde_json::Value), b: impl FnOnce(&mut serde_json::Value)) -> serde_json::Value {
        let one = TextDoc::new();
        one.set_content(Content::Json, base.to_string().as_bytes()).unwrap();
        let two = TextDoc::load(&one.state()).unwrap();
        let (mut x, mut y) = (base.clone(), base);
        a(&mut x);
        b(&mut y);
        one.set_content(Content::Json, x.to_string().as_bytes()).unwrap();
        two.set_content(Content::Json, y.to_string().as_bytes()).unwrap();
        sync(&one, &two);
        assert_eq!(json(&one), json(&two));
        json(&one)
    }

    #[test]
    fn two_things_added_at_once_under_one_id_are_both_kept_and_stay_themselves() {
        use serde_json::json as j;
        let base = j!({"items": [{"id": "s1", "text": "one"}]});
        let add = |t: &'static str| move |v: &mut serde_json::Value| v["items"].as_array_mut().unwrap().push(j!({"id": "s2", "text": t}));
        let both = at_once(base.clone(), add("from Ann"), add("from Ben"));
        let items = both["items"].as_array().unwrap();
        let texts: std::collections::BTreeSet<&str> = items.iter().map(|x| x["text"].as_str().unwrap()).collect();
        assert_eq!(texts, ["from Ann", "from Ben", "one"].into());
        let ids: std::collections::BTreeSet<&str> = items.iter().map(|x| x["id"].as_str().unwrap()).collect();
        assert_eq!(ids.len(), 3);
        assert!(ids.contains("s2"));

        // Taking the first away leaves the other's id as it was shown.
        let d = TextDoc::new();
        d.set_content(Content::Json, base.to_string().as_bytes()).unwrap();
        let e = TextDoc::load(&d.state()).unwrap();
        for (x, t) in [(&d, "from Ann"), (&e, "from Ben")] {
            let mut v = base.clone();
            add(t)(&mut v);
            x.set_content(Content::Json, v.to_string().as_bytes()).unwrap();
        }
        sync(&d, &e);
        let mut v = json(&d);
        let other = v["items"].as_array().unwrap().iter().find(|x| x["id"].as_str().unwrap().starts_with("s2x")).unwrap().clone();
        v["items"].as_array_mut().unwrap().retain(|x| x["id"] != "s2");
        d.set_content(Content::Json, v.to_string().as_bytes()).unwrap();
        sync(&d, &e);
        assert_eq!(json(&e)["items"][1], other);

        // The same thing added on both is one thing.
        assert_eq!(at_once(base, add("same"), add("same"))["items"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn the_first_things_two_people_put_in_an_empty_list_are_both_kept() {
        use serde_json::json as j;
        let both = at_once(j!({"items": []}), |v| v["items"] = j!([{"id": "s1", "text": "a"}]), |v| v["items"] = j!([{"id": "t1", "text": "b"}]));
        assert_eq!(both["items"].as_array().unwrap().len(), 2);
        let d = TextDoc::new();
        d.set_content(Content::Json, br#"{"tags":[],"items":[]}"#).unwrap();
        d.set_content(Content::Json, br#"{"tags":["x"],"items":[]}"#).unwrap();
        assert_eq!(json(&d), j!({"tags": ["x"], "items": []}));
    }

    #[test]
    fn two_people_rewording_one_note_both_keep_their_words_but_a_colour_is_one_persons() {
        use serde_json::json as j;
        let base = j!({"items": [{"id": "s1", "color": "yellow", "text": "Book the caf\u{e9}"}]});
        let both = at_once(
            base,
            |v| v["items"][0] = j!({"id": "s1", "color": "blue", "text": "Book the big caf\u{e9}"}),
            |v| v["items"][0] = j!({"id": "s1", "color": "green", "text": "Book the caf\u{e9} today"}),
        );
        assert_eq!(both["items"][0]["text"], "Book the big caf\u{e9} today");
        assert!(["blue", "green"].contains(&both["items"][0]["color"].as_str().unwrap()));
    }

    #[test]
    fn json_fields_changed_on_two_devices_both_land() {
        let a = TextDoc::new();
        a.set_content(Content::Json, br#"{"name":"Plan","due":"2027-01-01","tags":["a"],"done":false}"#).unwrap();
        let b = TextDoc::load(&a.state()).unwrap();
        a.set_content(Content::Json, br#"{"name":"Plan B","due":"2027-01-01","tags":["a"],"done":false}"#).unwrap();
        b.set_content(Content::Json, br#"{"name":"Plan","due":"2027-02-01","tags":["a","b"],"done":false,"new":1}"#).unwrap();
        sync(&a, &b);
        assert_eq!(json(&a), serde_json::json!({"name":"Plan B","due":"2027-02-01","tags":["a","b"],"done":false,"new":1}));
        assert_eq!(a.content(Content::Json), b.content(Content::Json), "the same bytes on both");
        assert!(a.same(Content::Json, br#"{ "new": 1, "done": false, "tags": ["a","b"], "due": "2027-02-01", "name": "Plan B" }"#));
        assert!(a.set_content(Content::Json, b"{ not json").is_err());
    }

    #[test]
    fn a_whole_number_stays_one_however_big() {
        // A date in milliseconds, money, an id near the limit, a fraction, and a fraction that happens to be whole.
        let file = br#"{"at":1798184257897,"back":-1798184257897,"cents":5000000000,"id":9007199254740993,"share":0.5,"size":2.0,"small":7}"#;
        let a = TextDoc::new();
        a.set_content(Content::Json, file).unwrap();
        let b = TextDoc::load(&a.state()).unwrap();
        for d in [&a, &b] {
            assert_eq!(serde_json::to_string(&json(d)).unwrap().as_bytes(), file);
            assert!(d.set_content(Content::Json, file).unwrap().is_none(), "the same file is no change");
        }
        // Written with a point by an older version, or by an app that keeps fractions: the same number still.
        assert!(b.same(Content::Json, String::from_utf8_lossy(file).replace("897,", "897.0,").as_bytes()));
    }

    #[test]
    fn lists_with_ids_merge_item_by_item() {
        let a = TextDoc::new();
        a.set_content(Content::Json, br#"{"tasks":[{"id":"t1","title":"Milk"},{"id":"t2","title":"Eggs"}]}"#).unwrap();
        let b = TextDoc::load(&a.state()).unwrap();
        // a adds one and ticks Milk; b adds another, renames Eggs and moves it first.
        a.set_content(Content::Json, br#"{"tasks":[{"id":"t1","title":"Milk","done":true},{"id":"t2","title":"Eggs"},{"id":"t3","title":"Bread"}]}"#).unwrap();
        b.set_content(Content::Json, br#"{"tasks":[{"id":"t2","title":"Brown eggs"},{"id":"t1","title":"Milk"},{"id":"t4","title":"Tea"}]}"#).unwrap();
        sync(&a, &b);
        let tasks = json(&a)["tasks"].as_array().unwrap().clone();
        let ids: Vec<&str> = tasks.iter().map(|t| t["id"].as_str().unwrap()).collect();
        assert_eq!(ids.len(), 4, "{tasks:?}");
        for id in ["t1", "t2", "t3", "t4"] {
            assert!(ids.contains(&id), "{id} in {ids:?}");
        }
        assert_eq!(ids[0], "t2", "the move landed");
        let t1 = tasks.iter().find(|t| t["id"] == "t1").unwrap();
        assert_eq!(t1["done"], true);
        assert_eq!(tasks.iter().find(|t| t["id"] == "t2").unwrap()["title"], "Brown eggs");
        assert_eq!(a.content(Content::Json), b.content(Content::Json));

        // Deleted on one, edited on the other: gone on both.
        let a2 = br#"{"tasks":[{"id":"t2","title":"Brown eggs"},{"id":"t1","title":"Milk","done":true},{"id":"t3","title":"Bread"},{"id":"t4","title":"Tea"}]}"#;
        a.set_content(Content::Json, a2).unwrap();
        b.set_content(Content::Json, a2).unwrap();
        a.set_content(Content::Json, br#"{"tasks":[{"id":"t2","title":"Brown eggs"},{"id":"t1","title":"Milk","done":true},{"id":"t4","title":"Tea"}]}"#).unwrap();
        b.set_content(Content::Json, br#"{"tasks":[{"id":"t2","title":"Brown eggs"},{"id":"t1","title":"Milk","done":true},{"id":"t3","title":"Rye bread"},{"id":"t4","title":"Tea"}]}"#).unwrap();
        sync(&a, &b);
        assert_eq!(json(&a), json(&b));
        assert!(!json(&a)["tasks"].as_array().unwrap().iter().any(|t| t["id"] == "t3"));
    }

    #[test]
    fn a_whole_file_is_its_bytes_and_any_file_has_a_kind() {
        let a = TextDoc::new();
        assert!(!a.has(Content::Whole));
        let png = [0x89u8, b'P', b'N', b'G', 0, 1, 2, 255];
        assert!(a.set_content(Content::Whole, &png).unwrap().is_some());
        assert!(a.set_content(Content::Whole, &png).unwrap().is_none());
        assert_eq!(TextDoc::load(&a.state()).unwrap().content(Content::Whole), png);
        assert_eq!(Content::of("designs/Poster.json"), Content::Json);
        assert_eq!(Content::of("notes/Plan.MD"), Content::Text);
        assert_eq!(Content::of("calendar/Work.ics"), Content::Text);
        assert_eq!(Content::of("canvas/Sky.png"), Content::Whole);
        assert_eq!(Content::of("studio/Take"), Content::Whole);
        assert!(a.set_content(Content::Text, &[0xff, 0xfe]).is_err());
    }

    #[test]
    fn the_index_merges_a_rename_and_a_new_document() {
        let a = IndexDoc::new();
        a.put("aa", "docs/Plan.md");
        let b = IndexDoc::load(&a.state()).unwrap();
        a.put("aa", "docs/Plan 2027.md");
        b.put("bb", "notes/Ideas.md");
        b.apply(&a.state()).unwrap();
        a.apply(&b.state()).unwrap();
        assert_eq!(a.entries(), b.entries());
        assert_eq!(a.entries()["aa"], Entry { path: "docs/Plan 2027.md".into(), gone: false });
        a.remove("bb");
        b.apply(&a.state()).unwrap();
        assert!(b.entries()["bb"].gone);
        b.put("bb", "notes/Ideas.md");
        assert!(!b.entries()["bb"].gone);
    }
}
