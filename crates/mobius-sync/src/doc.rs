//! The CRDTs: a text document (one Yrs `Text`) and the vault's index (which id is which path). A file's new text is
//! applied as edits by line, then by character inside each changed run of lines, so edits made elsewhere in the same
//! document on another device merge instead of being overwritten.

use std::collections::BTreeMap;

use similar::{Algorithm, DiffOp};
use yrs::types::ToJson;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, GetString, Map, MapRef, OffsetKind, Options, Out, ReadTxn, StateVector, Text, TextRef, Transact, Update};

use crate::Res;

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

/// One Markdown document.
pub struct TextDoc {
    doc: Doc,
    text: TextRef,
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
        TextDoc { doc, text }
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

    /// Makes the document read `new` with as few edits as it can, and returns them as an update to send, or `None`
    /// when it already does.
    pub fn set_text(&self, new: &str) -> Option<Vec<u8>> {
        let old = self.text();
        if old == new {
            return None;
        }
        let mut txn = self.doc.transact_mut();
        // Edits go from the end back, so the offsets still to come stay right.
        for (at, remove, insert) in edits(&old, new).into_iter().rev() {
            if remove > 0 {
                self.text.remove_range(&mut txn, at as u32, remove as u32);
            }
            if !insert.is_empty() {
                self.text.insert(&mut txn, at as u32, insert);
            }
        }
        Some(txn.encode_update_v1())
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
