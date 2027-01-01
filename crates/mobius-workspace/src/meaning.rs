//! Finding by what things mean (docs/design/small-helpers.md): for each line of the notes, documents and decks, and for
//! each photo, a row of numbers a small model on this computer gave it, kept in a file of its own beside what is
//! fetched. This part keeps the rows up to date and looks through them; the models are the caller's
//! (crates/mobius-meaning). Nothing here is the person's only copy: the file can be thrown away at any time.
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, params};

type Res<T> = Result<T, String>;

/// What is read for words, by folder: what a person wrote to be read again.
const WRITTEN: [&str; 3] = ["notes", "docs", "slides"];
/// Short lines are read together up to about this many characters; a longer one is cut at its sentences.
const SHORT: usize = 120;
const LONG: usize = 320;
/// Of one file, and how many files are read at once.
const MOST_PIECES: usize = 400;
const AT_ONCE: usize = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind { Words, Photos }

impl Kind {
    fn name(self) -> &'static str { match self { Kind::Words => "words", Kind::Photos => "photos" } }
}

/// One thing for the model to read.
pub enum Piece<'a> {
    /// A line, and the title it stands under.
    Line { title: &'a str, text: &'a str },
    /// Three bytes a dot, row by row.
    Photo { rgb: &'a [u8], wide: usize, high: usize },
}

/// What was found: a file, and the line of it that fits best (empty for a photo). `near` is how well it fits.
#[derive(Debug, Clone, PartialEq)]
pub struct Near { pub path: String, pub title: String, pub line: usize, pub text: String, pub near: f32 }

/// What a model gives for one piece: nothing for one it cannot read, and an error where the model itself cannot be used.
pub type Reads<'a> = dyn Fn(&Piece<'_>) -> Res<Option<Vec<f32>>> + Sync + 'a;

pub struct Meaning { root: PathBuf, file: PathBuf }

/// A line's words without its marks: no list signs, stars or addresses of links.
fn plain(line: &str) -> String {
    let line = line.trim().trim_start_matches(['#', '>', '-', '*', '+', ' ']);
    let line = line.strip_prefix("[ ] ").or_else(|| line.strip_prefix("[x] ")).unwrap_or(line);
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    // `[words](address)` is its words.
    while let Some(at) = rest.find("](") {
        let Some(end) = rest[at..].find(')') else { break };
        out.push_str(&rest[..at]);
        rest = &rest[at + end + 1..];
    }
    out.push_str(rest);
    out.retain(|c| !matches!(c, '*' | '`' | '[' | ']' | '|' | '!'));
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// A file's lines as they are read: the line each starts on, and its words.
fn pieces(text: &str) -> Vec<(usize, String)> {
    let mut out: Vec<(usize, String)> = Vec::new();
    let (mut front, mut fenced, mut joined) = (false, false, false);
    for (i, line) in text.lines().enumerate() {
        let t = line.trim();
        if t == "---" && (i == 0 || front) { front = i == 0; continue }
        if t.starts_with("```") { fenced = !fenced; continue }
        if front || fenced || t.starts_with("<!--") { continue }
        // A heading or a gap ends what is read together. The title is read with every line anyway.
        if t.is_empty() || t.starts_with("# ") { joined = false; continue }
        if t.starts_with('#') { joined = false }
        let words = plain(t);
        if !words.chars().any(char::is_alphabetic) { continue }
        for part in cut(&words) {
            match out.last_mut().filter(|(_, was)| joined && was.len() + part.len() < SHORT) {
                Some((_, was)) => { was.push(' '); was.push_str(&part) }
                None => out.push((i + 1, part)),
            }
            joined = true;
        }
        if out.len() >= MOST_PIECES { break }
    }
    out.truncate(MOST_PIECES);
    out
}

/// A long line cut at its sentences.
fn cut(words: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    for sentence in words.split_inclusive(['.', '?', '!']) {
        let Some(last) = out.last_mut() else { break };
        if !last.is_empty() && last.len() + sentence.len() > LONG { out.push(sentence.trim_start().to_owned()) } else { last.push_str(sentence) }
    }
    out
}

/// A row in eight bits a number: a quarter of the room, and as good to look through.
fn small(row: &[f32]) -> Vec<u8> { row.iter().map(|x| (x * 127.0).round().clamp(-127.0, 127.0) as i8 as u8).collect() }
fn fits(row: &[f32], kept: &[u8]) -> f32 { row.iter().zip(kept).map(|(a, b)| a * f32::from(*b as i8)).sum::<f32>() / 127.0 }

/// Turned the way it was held: a camera often keeps a photo on its side and says so (EXIF orientation).
fn upright(bytes: &[u8], rgb: Vec<u8>, wide: usize, high: usize) -> (Vec<u8>, usize, usize) {
    let turn = orientation(bytes).unwrap_or(1);
    if !matches!(turn, 3 | 6 | 8) { return (rgb, wide, high) }
    let (w, h) = if turn == 3 { (wide, high) } else { (high, wide) };
    let mut out = Vec::with_capacity(rgb.len());
    for y in 0..h {
        for x in 0..w {
            let (from_x, from_y) = match turn { 3 => (wide - 1 - x, high - 1 - y), 6 => (y, high - 1 - x), _ => (wide - 1 - y, x) };
            let at = (from_y * wide + from_x) * 3;
            out.extend_from_slice(&rgb[at..at + 3]);
        }
    }
    (out, w, h)
}

fn orientation(bytes: &[u8]) -> Option<u16> {
    let at = bytes.get(..64 * 1024).unwrap_or(bytes).windows(6).position(|w| w == b"Exif\0\0")? + 6;
    let tiff = bytes.get(at..)?;
    let little = tiff.starts_with(b"II");
    let two = |i: usize| tiff.get(i..i + 2).map(|b| if little { u16::from_le_bytes([b[0], b[1]]) } else { u16::from_be_bytes([b[0], b[1]]) });
    let four = |i: usize| tiff.get(i..i + 4).map(|b| if little { u32::from_le_bytes([b[0], b[1], b[2], b[3]]) } else { u32::from_be_bytes([b[0], b[1], b[2], b[3]]) } as usize);
    let list = four(4)?;
    (0..usize::from(two(list)?)).map(|n| list + 2 + n * 12).find(|i| two(*i) == Some(0x0112)).and_then(|i| two(i + 8))
}

impl Meaning {
    pub fn new(root: impl Into<PathBuf>, file: impl Into<PathBuf>) -> Meaning { Meaning { root: root.into(), file: file.into() } }

    fn open(&self) -> Res<Connection> {
        if let Some(parent) = self.file.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())? }
        let db = Connection::open(&self.file).map_err(|e| format!("what was read cannot be opened: {e}"))?;
        db.execute_batch("PRAGMA journal_mode = WAL;
             PRAGMA busy_timeout = 3000;
             CREATE TABLE IF NOT EXISTS seen (kind TEXT NOT NULL, path TEXT NOT NULL, modified INTEGER NOT NULL, size INTEGER NOT NULL, PRIMARY KEY (kind, path));
             CREATE TABLE IF NOT EXISTS rows (kind TEXT NOT NULL, path TEXT NOT NULL, title TEXT NOT NULL, line INTEGER NOT NULL, body TEXT NOT NULL, row BLOB NOT NULL);
             CREATE INDEX IF NOT EXISTS rows_of ON rows (kind, path);").map_err(|e| format!("what was read cannot be kept: {e}"))?;
        Ok(db)
    }

    fn on_disk(&self, kind: Kind) -> BTreeMap<String, (i64, i64)> {
        match kind {
            Kind::Words => crate::index::written(&self.root, &WRITTEN).into_iter().map(|(path, (modified, size, _))| (path, (modified, size))).collect(),
            Kind::Photos => crate::similar::photos_on_disk(&self.root).into_iter().map(|(path, modified, size)| (path, (modified, size))).collect(),
        }
    }

    /// Reads what is new or changed and drops what is gone. Before each few files `go_on` is told how many are read and
    /// how many there are, and answers whether to go on. Answers whether all is read.
    pub fn read(&self, kind: Kind, reads: &Reads<'_>, go_on: &mut dyn FnMut(usize, usize) -> bool) -> Res<bool> {
        let e = |e: rusqlite::Error| e.to_string();
        let mut db = self.open()?;
        let disk = self.on_disk(kind);
        let known: BTreeMap<String, (i64, i64)> = {
            let mut q = db.prepare("SELECT path, modified, size FROM seen WHERE kind = ?1").map_err(e)?;
            let rows = q.query_map(params![kind.name()], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?)))).map_err(e)?;
            rows.filter_map(Result::ok).collect()
        };
        let forget = |tx: &rusqlite::Transaction<'_>, path: &str| -> Res<()> {
            tx.execute("DELETE FROM rows WHERE kind = ?1 AND path = ?2", params![kind.name(), path]).map_err(e)?;
            tx.execute("DELETE FROM seen WHERE kind = ?1 AND path = ?2", params![kind.name(), path]).map_err(e)?;
            Ok(())
        };
        let tx = db.transaction().map_err(e)?;
        for path in known.keys().filter(|p| !disk.contains_key(*p)) { forget(&tx, path)? }
        tx.commit().map_err(e)?;
        // The latest first: what was just written or taken is what is looked for.
        let mut new: Vec<(&String, &(i64, i64))> = disk.iter().filter(|(path, at)| known.get(*path) != Some(at)).collect();
        new.sort_by_key(|(_, (modified, _))| std::cmp::Reverse(*modified));
        let mut done = disk.len() - new.len();
        for few in new.chunks(AT_ONCE) {
            if !go_on(done, disk.len()) { return Ok(false) }
            let read: Vec<Res<Vec<Kept>>> = std::thread::scope(|s| {
                let at_work: Vec<_> = few.iter().map(|(path, _)| s.spawn(move || self.read_one(kind, path, reads))).collect();
                at_work.into_iter().map(|w| w.join().unwrap_or_else(|_| Ok(Vec::new()))).collect()
            });
            let tx = db.transaction().map_err(e)?;
            for ((path, (modified, size)), rows) in few.iter().zip(read) {
                forget(&tx, path)?;
                for k in rows? {
                    tx.execute("INSERT INTO rows (kind, path, title, line, body, row) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", params![kind.name(), path, k.title, k.line as i64, k.text, k.row]).map_err(e)?;
                }
                tx.execute("INSERT INTO seen (kind, path, modified, size) VALUES (?1, ?2, ?3, ?4)", params![kind.name(), path, modified, size]).map_err(e)?;
            }
            tx.commit().map_err(e)?;
            done += few.len();
        }
        go_on(done, disk.len());
        Ok(true)
    }

    /// One file's rows; none for one that cannot be read, which is not tried again until it changes.
    fn read_one(&self, kind: Kind, path: &str, reads: &Reads<'_>) -> Res<Vec<Kept>> {
        let at = self.root.join(path);
        let Ok(bytes) = fs::read(&at) else { return Ok(Vec::new()) };
        if kind == Kind::Photos {
            let Some((rgb, wide, high)) = crate::similar::pixels(&bytes) else { return Ok(Vec::new()) };
            let (rgb, wide, high) = upright(&bytes, rgb, wide, high);
            let Some(row) = reads(&Piece::Photo { rgb: &rgb, wide, high })? else { return Ok(Vec::new()) };
            let title = Path::new(path).file_name().and_then(|n| n.to_str()).unwrap_or(path).to_owned();
            return Ok(vec![Kept { title, line: 0, text: String::new(), row: small(&row) }]);
        }
        // A locked note's sealed line is not its words.
        let text = String::from_utf8_lossy(&bytes);
        let text = crate::notes::searchable(&text);
        let title = crate::index::title_of(Path::new(path), &text);
        pieces(&text).into_iter().filter_map(|(line, text)| reads(&Piece::Line { title: &title, text: &text }).map(|row| row.map(|row| Kept { title: title.clone(), line, text, row: small(&row) })).transpose()).collect()
    }

    /// What fits a row best: each file once, by its best line, none under `least` nor more than `within` under the best.
    pub fn near(&self, kind: Kind, row: &[f32], least: f32, within: f32, most: usize) -> Res<Vec<Near>> {
        if !self.file.exists() { return Ok(Vec::new()) }
        let e = |e: rusqlite::Error| e.to_string();
        let db = self.open()?;
        let mut best: BTreeMap<String, (i64, f32)> = BTreeMap::new();
        {
            let mut q = db.prepare("SELECT rowid, path, row FROM rows WHERE kind = ?1").map_err(e)?;
            let mut rows = q.query(params![kind.name()]).map_err(e)?;
            while let Some(r) = rows.next().map_err(e)? {
                let near = fits(row, r.get_ref(2).map_err(e)?.as_blob().map_err(|e| e.to_string())?);
                if near < least { continue }
                let path: String = r.get(1).map_err(e)?;
                if best.get(&path).is_none_or(|(_, was)| near > *was) { best.insert(path, (r.get(0).map_err(e)?, near)); }
            }
        }
        let mut best: Vec<(String, (i64, f32))> = best.into_iter().filter(|(path, _)| self.root.join(path).exists()).collect();
        best.sort_by(|a, b| b.1.1.total_cmp(&a.1.1).then(a.0.cmp(&b.0)));
        let top = best.first().map_or(0.0, |b| b.1.1);
        best.into_iter().take(most).filter(|(_, (_, near))| *near >= top - within)
            .map(|(path, (id, near))| db.query_row("SELECT title, line, body FROM rows WHERE rowid = ?1", params![id], |r| Ok(Near { path, title: r.get(0)?, line: r.get::<_, i64>(1)? as usize, text: r.get(2)?, near })).map_err(e))
            .collect()
    }

    /// Throws away what was read of one kind.
    pub fn forget(&self, kind: Kind) -> Res<()> {
        if !self.file.exists() { return Ok(()) }
        let db = self.open()?;
        for table in ["rows", "seen"] { db.execute(&format!("DELETE FROM {table} WHERE kind = ?1"), params![kind.name()]).map_err(|e| e.to_string())?; }
        db.execute_batch("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);").map_err(|e| e.to_string())
    }
}

struct Kept { title: String, line: usize, text: String, row: Vec<u8> }

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// Pets lie one way, heat another, and a red photo with the pets.
    fn pretend(piece: &Piece<'_>) -> Res<Option<Vec<f32>>> {
        let way = match piece {
            Piece::Line { text, .. } => if text.contains("cat") || text.contains("dog") { [1.0, 0.0] } else if text.contains("boiler") { [0.0, 1.0] } else { [0.0, 0.0] },
            Piece::Photo { rgb, .. } if rgb[1] > 250 => return Ok(None),
            Piece::Photo { rgb, .. } => if rgb[0] > 128 { [1.0, 0.0] } else { [0.0, 1.0] },
        };
        Ok(Some(way.to_vec()))
    }

    #[test]
    fn a_line_is_found_by_what_it_means_and_what_changed_is_read_again() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("workspace");
        let write = |rel: &str, text: &str| { let at = root.join(rel); fs::create_dir_all(at.parent().unwrap()).unwrap(); fs::write(at, text).unwrap(); };
        write("docs/Home/Lease.md", "# Lease\n\nThe rent is due on the first.\n\nThe tenant may keep **one cat**.\n\nThe owner mends the boiler.");
        write("notes/Notes/Cars.md", "# Cars\n\nA new tyre.");
        write("skills/Pets/SKILL.md", "a dog");
        let m = Meaning::new(&root, dir.path().join("helpers/found.sqlite"));
        assert!(m.near(Kind::Words, &[1.0, 0.0], 0.5, 0.1, 3).unwrap().is_empty());
        let asked = AtomicUsize::new(0);
        let reads = |p: &Piece<'_>| { asked.fetch_add(1, Ordering::SeqCst); pretend(p) };
        assert!(!m.read(Kind::Words, &reads, &mut |_, _| false).unwrap(), "stopped before the first");
        let mut told = Vec::new();
        assert!(m.read(Kind::Words, &reads, &mut |done, of| { told.push((done, of)); true }).unwrap());
        assert_eq!((told.first(), told.last()), (Some(&(0, 2)), Some(&(2, 2))));
        let found = m.near(Kind::Words, &[1.0, 0.0], 0.45, 0.1, 3).unwrap();
        assert_eq!(found.iter().map(|n| (n.path.as_str(), n.title.as_str(), n.line, n.text.as_str())).collect::<Vec<_>>(), [("docs/Home/Lease.md", "Lease", 5, "The tenant may keep one cat.")]);

        let before = asked.load(Ordering::SeqCst);
        m.read(Kind::Words, &reads, &mut |_, _| true).unwrap();
        assert_eq!(asked.load(Ordering::SeqCst), before, "nothing changed, nothing is read");
        write("notes/Notes/Cars.md", "# Cars\n\nThe dog sleeps in the back.");
        fs::remove_file(root.join("docs/Home/Lease.md")).unwrap();
        m.read(Kind::Words, &reads, &mut |_, _| true).unwrap();
        assert_eq!(m.near(Kind::Words, &[1.0, 0.0], 0.45, 0.1, 3).unwrap()[0].title, "Cars");
        m.forget(Kind::Words).unwrap();
        assert!(m.near(Kind::Words, &[1.0, 0.0], 0.45, 0.1, 3).unwrap().is_empty());
    }

    #[test]
    fn photos_are_read_upright_and_found_apart_from_words() {
        // Red at the left, blue at the right; kept on its side, it is red at the top once turned.
        let rgb = vec![200, 0, 0, 0, 0, 200];
        let mut exif = b"\xFF\xD8\xFF\xE1\0\0Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0".to_vec();
        exif.extend([6, 0, 0, 0]);
        assert_eq!(upright(&exif, rgb.clone(), 2, 1), (rgb.clone(), 1, 2));
        exif[30..32].copy_from_slice(&[8, 0]);
        assert_eq!(upright(&exif, rgb.clone(), 2, 1), (vec![0, 0, 200, 200, 0, 0], 1, 2));
        assert_eq!(upright(b"none", rgb.clone(), 2, 1).1, 2);

        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("workspace");
        for (name, colour) in [("red", [200u8, 0, 0, 255]), ("blue", [0, 0, 200, 255]), ("unread", [0, 255, 0, 255])] {
            let mut map = tiny_skia::Pixmap::new(8, 8).unwrap();
            map.data_mut().chunks_exact_mut(4).for_each(|p| p.copy_from_slice(&colour));
            fs::create_dir_all(root.join("photos/Trip")).unwrap();
            fs::write(root.join(format!("photos/Trip/{name}.png")), map.encode_png().unwrap()).unwrap();
        }
        fs::write(root.join("photos/Trip/broken.jpg"), b"no photo").unwrap();
        let m = Meaning::new(&root, dir.path().join("found.sqlite"));
        let mut last = (0, 0);
        assert!(m.read(Kind::Photos, &pretend, &mut |done, of| { last = (done, of); true }).unwrap(), "one that cannot be read doesn't hold up the rest");
        assert_eq!(last, (4, 4));
        let found = m.near(Kind::Photos, &[1.0, 0.0], 0.27, 0.025, 4).unwrap();
        assert_eq!(found.iter().map(|n| n.path.as_str()).collect::<Vec<_>>(), ["photos/Trip/red.png"]);
        assert!(m.near(Kind::Words, &[1.0, 0.0], 0.1, 0.1, 4).unwrap().is_empty());
    }

    #[test]
    fn short_lines_are_read_together_and_long_ones_cut_at_their_sentences() {
        let long = "One sentence that goes on for quite a while about nothing in particular at all. ".repeat(6);
        let got = pieces(&format!("---\ntags: a\n---\n# Title\n- [x] Milk\n- Eggs and [bread](https://x.example/a)\n\n## Later\n{long}\n```\ncode\n```\n<!-- note -->\n12 | 30"));
        assert_eq!(got[0], (5, "Milk Eggs and bread".to_owned()));
        assert!(got[1].1.starts_with("Later One sentence") || got[1] == (8, "Later".to_owned()));
        assert!(got.iter().all(|(_, t)| t.len() <= LONG + 100 && !t.contains("code")));
        assert_eq!(got.iter().filter(|(line, _)| *line == 9).count(), 2);
    }
}
