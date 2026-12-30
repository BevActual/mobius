//! Anki decks brought into Cards. An `.apkg` (or `.colpkg`) is a zip of Anki's collection, an SQLite file, with its
//! pictures and sounds. We read it with our own code (Anki's is AGPL): the newest packages keep the collection as
//! `collection.anki21b` and every media file zstd-compressed, with a protobuf list of media names; older ones have
//! `collection.anki21` or `collection.anki2` and a JSON list. Each note becomes one card: its first field the front
//! (a cloze note keeps its `{{c1::…}}` blanks, which Cards reads the same way), its second the back, fields' HTML as
//! plain text, and the first picture kept with the card. Sounds and Anki's own schedule are left behind.

use std::collections::HashMap;
use std::io::{Cursor, Read};

/// The most notes read from one package, and the most one media file may hold.
const MAX_NOTES: usize = 50_000;
const MAX_MEDIA: u64 = 20 * 1024 * 1024;
const MAX_COLLECTION: u64 = 1024 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AnkiCard {
    pub front: String,
    pub back: Option<String>,
    /// A picture's name as the package has it; its bytes are in `AnkiPackage::pictures`.
    pub picture: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AnkiDeck {
    /// Anki's full name, parts joined by "::" ("Languages::French").
    pub name: String,
    pub cards: Vec<AnkiCard>,
}

#[derive(Debug, Default)]
pub struct AnkiPackage {
    pub decks: Vec<AnkiDeck>,
    /// The pictures cards use, by name.
    pub pictures: HashMap<String, Vec<u8>>,
    /// Notes left out: no front, or past the limit.
    pub skipped: usize,
}

const ZSTD_MAGIC: [u8; 4] = [0x28, 0xb5, 0x2f, 0xfd];

/// Bytes as they are, or unpacked when they are a zstd frame (at most `limit` bytes out).
fn unzstd(bytes: Vec<u8>, limit: u64) -> Result<Vec<u8>, String> {
    if !bytes.starts_with(&ZSTD_MAGIC) {
        return Ok(bytes);
    }
    let mut out = Vec::new();
    let mut cursor = Cursor::new(bytes);
    let decoder = ruzstd::decoding::StreamingDecoder::new(&mut cursor).map_err(|e| format!("the package could not be unpacked: {e}"))?;
    decoder.take(limit + 1).read_to_end(&mut out).map_err(|e| format!("the package could not be unpacked: {e}"))?;
    if out.len() as u64 > limit {
        return Err("a file in the package is too big".into());
    }
    Ok(out)
}

fn entry(zip: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str, limit: u64) -> Option<Result<Vec<u8>, String>> {
    let mut f = zip.by_name(name).ok()?;
    if f.size() > limit {
        return Some(Err("a file in the package is too big".into()));
    }
    let mut out = Vec::new();
    Some(f.read_to_end(&mut out).map(|_| out).map_err(|e| e.to_string()))
}

/// Protobuf's varint at `at`, moving past it.
fn varint(b: &[u8], at: &mut usize) -> Option<u64> {
    let mut v = 0u64;
    for shift in (0..64).step_by(7) {
        let byte = *b.get(*at)?;
        *at += 1;
        v |= u64::from(byte & 0x7f) << shift;
        if byte & 0x80 == 0 {
            return Some(v);
        }
    }
    None
}
/// The length-delimited fields numbered `field` of a protobuf message, skipping the rest.
fn pb_fields(b: &[u8], field: u64) -> Vec<&[u8]> {
    let mut out = Vec::new();
    let mut at = 0;
    while at < b.len() {
        let Some(key) = varint(b, &mut at) else { break };
        match key & 7 {
            0 => {
                if varint(b, &mut at).is_none() {
                    break;
                }
            }
            1 => at += 8,
            5 => at += 4,
            2 => {
                let Some(len) = varint(b, &mut at) else { break };
                let end = at.saturating_add(len as usize);
                if end > b.len() {
                    break;
                }
                if key >> 3 == field {
                    out.push(&b[at..end]);
                }
                at = end;
            }
            _ => break,
        }
    }
    out
}

/// The package's media names by their zip entry ("0", "1"…): JSON in older packages, protobuf (MediaEntries) in newer.
fn media_names(raw: &[u8]) -> HashMap<String, String> {
    if let Ok(map) = serde_json::from_slice::<HashMap<String, String>>(raw) {
        return map.into_iter().map(|(k, v)| (v, k)).collect();
    }
    pb_fields(raw, 1)
        .into_iter()
        .enumerate()
        .filter_map(|(i, e)| pb_fields(e, 1).first().and_then(|n| std::str::from_utf8(n).ok()).map(|n| (n.to_owned(), i.to_string())))
        .collect()
}

/// A field's HTML as plain text: line breaks kept, tags and sounds dropped, entities read.
pub fn plain_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(i) = rest.find(['<', '[']) {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        if rest.starts_with("[sound:") {
            match rest.find(']') {
                Some(j) => rest = &rest[j + 1..],
                None => break,
            }
            continue;
        }
        if rest.starts_with('[') {
            out.push('[');
            rest = &rest[1..];
            continue;
        }
        let Some(j) = rest.find('>') else { break };
        let tag = rest[1..j].trim().to_ascii_lowercase();
        let name = tag.trim_start_matches('/').split(|c: char| c.is_whitespace() || c == '/').next().unwrap_or("");
        if name == "br" || (matches!(name, "div" | "p" | "li" | "tr") && !out.is_empty() && !out.ends_with('\n')) {
            out.push('\n');
        }
        rest = &rest[j + 1..];
    }
    out.push_str(rest);
    let text = decode_entities(&out);
    let lines: Vec<&str> = text.lines().map(str::trim_end).collect();
    lines.join("\n").trim().to_owned()
}

fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let end = rest[..rest.len().min(12)].find(';');
        let Some(end) = end else {
            out.push('&');
            rest = &rest[1..];
            continue;
        };
        let name = &rest[1..end];
        let ch = match name {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" | "#39" => Some('\''),
            "nbsp" => Some(' '),
            _ => name
                .strip_prefix("#x")
                .or_else(|| name.strip_prefix("#X"))
                .and_then(|h| u32::from_str_radix(h, 16).ok())
                .or_else(|| name.strip_prefix('#').and_then(|d| d.parse().ok()))
                .and_then(char::from_u32),
        };
        match ch {
            Some(c) => {
                out.push(c);
                rest = &rest[end + 1..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// The first picture a field shows (`<img src="…">`), by its file name.
fn first_picture(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let at = lower.find("<img")?;
    let tag = &html[at..at + lower[at..].find('>')?];
    let src = tag.to_ascii_lowercase().find("src=")?;
    let v = &tag[src + 4..];
    let (q, v) = match v.chars().next()? {
        c @ ('"' | '\'') => (c, &v[1..]),
        _ => (' ', v),
    };
    let name = decode_entities(&v[..v.find(q).unwrap_or(v.len())]);
    (!name.is_empty() && !name.contains(['/', '\\']) && !name.starts_with('.')).then_some(name)
}

/// Reads an Anki package.
pub fn read_package(bytes: &[u8]) -> Result<AnkiPackage, String> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "That is not an Anki package (.apkg).".to_owned())?;
    let (collection, packed) = if let Some(c) = entry(&mut zip, "collection.anki21b", MAX_COLLECTION) {
        (c?, true)
    } else if let Some(c) = entry(&mut zip, "collection.anki21", MAX_COLLECTION) {
        (c?, false)
    } else if let Some(c) = entry(&mut zip, "collection.anki2", MAX_COLLECTION) {
        (c?, false)
    } else {
        return Err("That package has no Anki collection in it.".into());
    };
    let collection = if packed { unzstd(collection, MAX_COLLECTION)? } else { collection };
    let names = match entry(&mut zip, "media", 64 * 1024 * 1024) {
        Some(Ok(raw)) => media_names(&unzstd(raw, 64 * 1024 * 1024).unwrap_or_default()),
        _ => HashMap::new(),
    };

    // SQLite reads files: the collection goes to a file of its own for as long as it is read.
    let dir = std::env::temp_dir().join(format!("mobius-anki-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join("collection.sqlite");
    let read = mobius_save::whole(&file, &collection).map_err(|e| e.to_string()).and_then(|()| read_collection(&file));
    let _ = std::fs::remove_dir_all(&dir);
    let (mut decks, skipped) = read?;
    decks.retain(|d| !d.cards.is_empty());

    let mut pictures = HashMap::new();
    for name in decks.iter().flat_map(|d| d.cards.iter().filter_map(|c| c.picture.clone())) {
        if pictures.contains_key(&name) {
            continue;
        }
        if let Some(Ok(raw)) = names.get(&name).and_then(|n| entry(&mut zip, n, MAX_MEDIA)) {
            if let Ok(b) = unzstd(raw, MAX_MEDIA) {
                pictures.insert(name, b);
            }
        }
    }
    // A card whose picture is not in the package keeps its words only.
    for c in decks.iter_mut().flat_map(|d| d.cards.iter_mut()) {
        if c.picture.as_ref().is_some_and(|p| !pictures.contains_key(p)) {
            c.picture = None;
        }
    }
    Ok(AnkiPackage { decks, pictures, skipped })
}

fn read_collection(file: &std::path::Path) -> Result<(Vec<AnkiDeck>, usize), String> {
    let db = rusqlite::Connection::open_with_flags(file, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| "The package's collection could not be read.".to_owned())?;
    // Deck names: a table of their own in newer collections (parts joined by \x1f), JSON in `col` in older ones.
    let mut deck_names: HashMap<i64, String> = HashMap::new();
    if let Ok(mut q) = db.prepare("SELECT id, name FROM decks") {
        if let Ok(rows) = q.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
            deck_names.extend(rows.flatten().map(|(id, n)| (id, n.replace('\u{1f}', "::"))));
        }
    }
    if deck_names.is_empty() {
        if let Ok(json) = db.query_row("SELECT decks FROM col", [], |r| r.get::<_, String>(0)) {
            if let Ok(serde_json::Value::Object(map)) = serde_json::from_str(&json) {
                for (id, d) in map {
                    if let (Ok(id), Some(n)) = (id.parse::<i64>(), d.get("name").and_then(|n| n.as_str())) {
                        deck_names.insert(id, n.to_owned());
                    }
                }
            }
        }
    }
    let mut q = db
        .prepare("SELECT n.id, n.flds, n.tags, MIN(c.did) FROM notes n JOIN cards c ON c.nid = n.id GROUP BY n.id ORDER BY MIN(c.id)")
        .map_err(|_| "The package's collection is not one Cards can read.".to_owned())?;
    let rows = q
        .query_map([], |r| Ok((r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?)))
        .map_err(|_| "The package's collection is not one Cards can read.".to_owned())?;
    let mut decks: Vec<AnkiDeck> = Vec::new();
    let mut at: HashMap<i64, usize> = HashMap::new();
    let mut skipped = 0;
    let mut count = 0;
    for (fields, tags, did) in rows.flatten() {
        if count >= MAX_NOTES {
            skipped += 1;
            continue;
        }
        let fields: Vec<&str> = fields.split('\u{1f}').collect();
        let front = plain_text(fields.first().copied().unwrap_or(""));
        let back = fields.get(1).map(|b| plain_text(b)).filter(|b| !b.is_empty());
        let picture = fields.iter().take(2).find_map(|f| first_picture(f));
        if front.is_empty() && picture.is_none() {
            skipped += 1;
            continue;
        }
        count += 1;
        let tags: Vec<String> = tags.split_whitespace().filter(|t| !t.eq_ignore_ascii_case("leech") && !t.eq_ignore_ascii_case("marked")).take(20).map(str::to_owned).collect();
        let i = *at.entry(did).or_insert_with(|| {
            decks.push(AnkiDeck { name: deck_names.get(&did).cloned().unwrap_or_else(|| "Anki".into()), cards: Vec::new() });
            decks.len() - 1
        });
        decks[i].cards.push(AnkiCard { front: if front.is_empty() { "(picture)".into() } else { front }, back, picture, tags });
    }
    Ok((decks, skipped))
}

/// A deck's file text, as Cards writes it (cards-format.ts `writeDeck`): one card a line, ids c1, c2…; `pictures`
/// gives each picture's name in the deck's files folder.
pub fn deck_text(deck: &AnkiDeck, pictures: &HashMap<String, String>) -> String {
    let cards: Vec<String> = deck
        .cards
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let mut o = serde_json::Map::new();
            o.insert("id".into(), format!("c{}", i + 1).into());
            o.insert("front".into(), c.front.clone().into());
            if let Some(b) = &c.back {
                o.insert("back".into(), b.clone().into());
            }
            if let Some(p) = c.picture.as_ref().and_then(|p| pictures.get(p)) {
                o.insert("picture".into(), p.clone().into());
            }
            if !c.tags.is_empty() {
                o.insert("tags".into(), c.tags.clone().into());
            }
            format!("    {}", serde_json::Value::Object(o))
        })
        .collect();
    let list = if cards.is_empty() { "[]".to_owned() } else { format!("[\n{}\n  ]", cards.join(",\n")) };
    format!("{{\n  \"version\": 1,\n  \"cards\": {list}\n}}\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn collection(newer: bool) -> Vec<u8> {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("c.sqlite");
        let db = rusqlite::Connection::open(&path).unwrap();
        db.execute_batch("CREATE TABLE notes (id INTEGER PRIMARY KEY, guid TEXT, mid INTEGER, flds TEXT, tags TEXT); CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER);").unwrap();
        if newer {
            db.execute_batch("CREATE TABLE decks (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO decks VALUES (1, 'Default'), (7, 'Languages\u{1f}French');").unwrap();
        } else {
            db.execute_batch(r#"CREATE TABLE col (decks TEXT); INSERT INTO col VALUES ('{"1":{"name":"Default"},"7":{"name":"Languages::French"}}');"#).unwrap();
        }
        let notes = [
            (1, "le chat<br>(m.)\u{1f}the <b>cat</b> &amp; dog", " animals marked "),
            (2, "{{c1::Paris}} is the capital of {{c2::France}}\u{1f}", ""),
            (3, "<div><img src=\"tour.jpg\"></div>\u{1f}la tour Eiffel [sound:tour.mp3]", "places"),
            (4, "\u{1f}nothing on the front", ""),
        ];
        for (id, flds, tags) in notes {
            db.execute("INSERT INTO notes VALUES (?1, 'g', 1, ?2, ?3)", rusqlite::params![id, flds, tags]).unwrap();
            db.execute("INSERT INTO cards VALUES (?1, ?1, 7, 0)", rusqlite::params![id]).unwrap();
        }
        // The cloze note's second card, in the same deck: still one card in Cards.
        db.execute("INSERT INTO cards VALUES (20, 2, 7, 1)", []).unwrap();
        drop(db);
        std::fs::read(path).unwrap()
    }

    fn package(newer: bool) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut out);
            let opts = zip::write::SimpleFileOptions::default();
            let picture = b"\x89PNG fake picture".to_vec();
            if newer {
                z.start_file("collection.anki21b", opts).unwrap();
                z.write_all(&ruzstd::encoding::compress_to_vec(&collection(true)[..], ruzstd::encoding::CompressionLevel::Fastest)).unwrap();
                // Placeholder older Anki shows ("please update"): never read when the newer one is there.
                z.start_file("collection.anki2", opts).unwrap();
                z.write_all(b"not read").unwrap();
                // MediaEntries { entries: [MediaEntry { name: "tour.jpg" }] }
                let entry = [&[0x0a, 8][..], b"tour.jpg"].concat();
                let list = [&[0x0a, entry.len() as u8][..], &entry].concat();
                z.start_file("media", opts).unwrap();
                z.write_all(&ruzstd::encoding::compress_to_vec(&list[..], ruzstd::encoding::CompressionLevel::Fastest)).unwrap();
                z.start_file("0", opts).unwrap();
                z.write_all(&ruzstd::encoding::compress_to_vec(&picture[..], ruzstd::encoding::CompressionLevel::Fastest)).unwrap();
            } else {
                z.start_file("collection.anki2", opts).unwrap();
                z.write_all(&collection(false)).unwrap();
                z.start_file("media", opts).unwrap();
                z.write_all(br#"{"0": "tour.jpg"}"#).unwrap();
                z.start_file("0", opts).unwrap();
                z.write_all(&picture).unwrap();
            }
            z.finish().unwrap();
        }
        out.into_inner()
    }

    #[test]
    fn reads_older_and_newer_packages_alike() {
        for newer in [false, true] {
            let p = read_package(&package(newer)).unwrap();
            assert_eq!(p.decks.len(), 1, "newer {newer}");
            let d = &p.decks[0];
            assert_eq!(d.name, "Languages::French");
            assert_eq!(d.cards.len(), 3);
            assert_eq!(d.cards[0], AnkiCard { front: "le chat\n(m.)".into(), back: Some("the cat & dog".into()), picture: None, tags: vec!["animals".into()] });
            assert_eq!(d.cards[1].front, "{{c1::Paris}} is the capital of {{c2::France}}");
            assert_eq!(d.cards[1].back, None);
            assert_eq!(d.cards[2].front, "(picture)");
            assert_eq!(d.cards[2].back.as_deref(), Some("la tour Eiffel"));
            assert_eq!(d.cards[2].picture.as_deref(), Some("tour.jpg"));
            assert_eq!(p.pictures.get("tour.jpg").map(Vec::as_slice), Some(&b"\x89PNG fake picture"[..]));
            assert_eq!(p.skipped, 1);
            let text = deck_text(d, &HashMap::from([("tour.jpg".to_owned(), "tour.jpg".to_owned())]));
            assert!(text.contains(r#"{"back":"the cat & dog","front":"le chat\n(m.)","id":"c1","tags":["animals"]}"#), "{text}");
            assert!(text.contains(r#""picture":"tour.jpg""#));
        }
    }

    #[test]
    fn refuses_what_is_not_a_package() {
        assert!(read_package(b"not a zip").unwrap_err().contains("not an Anki package"));
        let mut out = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut out);
            z.start_file("readme.txt", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b"hi").unwrap();
            z.finish().unwrap();
        }
        assert!(read_package(&out.into_inner()).unwrap_err().contains("no Anki collection"));
    }

    #[test]
    fn html_becomes_plain_text() {
        assert_eq!(plain_text("a&nbsp;b<br/>c<div>d</div>e &#233;&#x41; &bogus; [x]"), "a b\nc\nd\ne éA &bogus; [x]");
        assert_eq!(first_picture("<IMG class=x SRC='a b.png'>"), Some("a b.png".into()));
        assert_eq!(first_picture("<img src=\"../x.png\">"), None);
    }
}
