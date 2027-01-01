//! Media (Apps lead; docs/design/new-apps.md): one library and player for the films, shows, music, podcasts and
//! audiobooks a person owns. The files stay where they are, in the folders the person adds; `media/library.json` in
//! the workspace holds what Media knows about them (podcast subscriptions, where each item was left, playlists), and
//! Mobius may write it. The folders themselves are kept outside the workspace (`media-folders.json` in the app's
//! data), so only the person's own pick ever adds one. Podcast episodes are downloaded into `media/Podcasts/<show>/`. The window plays a file through the
//! shell's `media` address as `@media/<key>`, where a key is `<folder number>/<path in it>` (or `p/<path>` for the
//! podcasts folder); only audio and video files inside those folders are ever served.

use serde_json::{Map, Value, json};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

type Res<T> = Result<T, String>;

/// The podcasts folder's mark in a key, in place of a folder number.
pub const PODCASTS_KEY: &str = "p";
const PODCASTS: &str = "Podcasts";
const LIBRARY: &str = "library.json";
const MAX_LIBRARY: usize = 8 * 1024 * 1024;
const MAX_FILES: usize = 20_000;
const MAX_DEPTH: usize = 12;
const MAX_FEED: u64 = 10 * 1024 * 1024;
const MAX_EPISODE: u64 = 2 * 1024 * 1024 * 1024;
const MAX_TAG: u64 = 16 * 1024 * 1024;
const MAX_SUBTITLES: u64 = 4 * 1024 * 1024;

/// A media file's type and whether it is sound or picture, by its name; `None` for anything else.
#[must_use]
pub fn media_kind(name: &str) -> Option<(&'static str, &'static str)> {
    let lower = name.to_lowercase();
    Some(match lower.rsplit_once('.')?.1 {
        "mp4" | "m4v" => ("video/mp4", "video"),
        "mov" => ("video/quicktime", "video"),
        "webm" => ("video/webm", "video"),
        "mkv" => ("video/x-matroska", "video"),
        "mp3" => ("audio/mpeg", "audio"),
        "m4a" | "m4b" | "aac" => ("audio/mp4", "audio"),
        "wav" => ("audio/wav", "audio"),
        "flac" => ("audio/flac", "audio"),
        "ogg" | "oga" => ("audio/ogg", "audio"),
        "opus" => ("audio/ogg", "audio"),
        _ => return None,
    })
}

pub struct MediaLib {
    root: PathBuf,
    folders_file: PathBuf,
}

impl MediaLib {
    #[must_use]
    pub fn new(workspace: &Path, data_dir: &Path) -> Self {
        Self { root: workspace.join("media"), folders_file: data_dir.join("media-folders.json") }
    }

    fn library_file(&self) -> PathBuf {
        self.root.join(LIBRARY)
    }

    /// The library's text (a new library's when there is none yet), and the folders Media watches.
    pub fn library(&self) -> Value {
        let text = fs::read_to_string(self.library_file()).unwrap_or_else(|_| "{\n  \"version\": 1,\n  \"podcasts\": [],\n  \"places\": {},\n  \"playlists\": []\n}\n".to_owned());
        json!({ "text": text, "folders": self.folders_raw() })
    }

    /// Writes the library whole: it must be a JSON object.
    pub fn set_library(&self, text: &str) -> Res<Value> {
        if text.len() > MAX_LIBRARY {
            return Err("the library is too big".into());
        }
        let next: Value = serde_json::from_str(text).map_err(|_| "the library is not JSON".to_owned())?;
        if !next.is_object() {
            return Err("the library is not a JSON object".into());
        }
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        write_whole(&self.library_file(), text)?;
        Ok(json!({ "ok": true }))
    }

    fn folders_raw(&self) -> Vec<Value> {
        fs::read_to_string(&self.folders_file).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).and_then(|v| v.as_array().cloned()).unwrap_or_default()
    }

    fn write_folders(&self, folders: Vec<Value>) -> Res<Value> {
        if let Some(dir) = self.folders_file.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let text = serde_json::to_string_pretty(&folders).map_err(|e| e.to_string())? + "\n";
        write_whole(&self.folders_file, &text)?;
        Ok(json!({ "ok": true, "folders": folders }))
    }

    /// The folders Media watches, in order (a key's number is its place here).
    #[must_use]
    pub fn folders(&self) -> Vec<PathBuf> {
        self.folders_raw().iter().filter_map(|f| f.get("path").and_then(Value::as_str)).map(PathBuf::from).collect()
    }

    /// Adds a folder to watch (one the person picked); one already there is not added twice.
    pub fn add_folder(&self, path: &Path) -> Res<Value> {
        let real = fs::canonicalize(path).map_err(|_| "that folder is not there".to_owned())?;
        if !real.is_dir() {
            return Err("that is not a folder".into());
        }
        let mut folders = self.folders_raw();
        let shown = real.to_string_lossy().trim_start_matches(r"\\?\").to_owned();
        if !self.folders().iter().any(|f| fs::canonicalize(f).is_ok_and(|f| f == real)) {
            let name = real.file_name().map_or_else(|| shown.clone(), |n| n.to_string_lossy().into_owned());
            folders.push(json!({ "path": shown, "name": name }));
        }
        self.write_folders(folders)
    }

    /// Stops watching a folder (by its number); its files are left as they are.
    pub fn remove_folder(&self, index: usize) -> Res<Value> {
        let mut folders = self.folders_raw();
        if index >= folders.len() {
            return Err("that folder is not in the library".into());
        }
        folders.remove(index);
        self.write_folders(folders)
    }

    fn base(&self, mark: &str) -> Res<PathBuf> {
        if mark == PODCASTS_KEY {
            return Ok(self.root.join(PODCASTS));
        }
        let i: usize = mark.parse().map_err(|_| "that is not in the library".to_owned())?;
        self.folders().get(i).cloned().ok_or_else(|| "that folder is not in the library".to_owned())
    }

    /// The file a key names: inside its folder, an audio or video file, and there.
    pub fn file(&self, key: &str) -> Res<PathBuf> {
        let (mark, rel) = key.split_once('/').ok_or("that is not in the library")?;
        let rel = Path::new(rel);
        if rel.as_os_str().is_empty() || !rel.components().all(|c| matches!(c, Component::Normal(_))) {
            return Err("that is not in the library".into());
        }
        if media_kind(&rel.to_string_lossy()).is_none() {
            return Err("that is not a clip".into());
        }
        let base = fs::canonicalize(self.base(mark)?).map_err(|_| "that folder is not there".to_owned())?;
        let file = fs::canonicalize(base.join(rel)).map_err(|_| "that file is not there".to_owned())?;
        if !file.starts_with(&base) || !file.is_file() {
            return Err("that file is not there".into());
        }
        Ok(file)
    }

    /// Every audio and video file in the folders (and the downloaded podcasts), with what its own tags say.
    #[must_use]
    pub fn scan(&self) -> Value {
        let mut items = Vec::new();
        let mut truncated = false;
        let mut bases: Vec<(String, PathBuf)> = self.folders().into_iter().enumerate().map(|(i, p)| (i.to_string(), p)).collect();
        bases.push((PODCASTS_KEY.to_owned(), self.root.join(PODCASTS)));
        let mut missing = Vec::new();
        for (mark, base) in bases {
            if !base.is_dir() {
                if mark != PODCASTS_KEY {
                    missing.push(mark);
                }
                continue;
            }
            let mut stack = vec![(base.clone(), 0usize)];
            while let Some((dir, depth)) = stack.pop() {
                let Ok(entries) = fs::read_dir(&dir) else { continue };
                let mut entries: Vec<_> = entries.flatten().collect();
                entries.sort_by_key(fs::DirEntry::file_name);
                for entry in entries {
                    let name = entry.file_name().to_string_lossy().into_owned();
                    if name.starts_with('.') {
                        continue;
                    }
                    let Ok(kind) = entry.file_type() else { continue };
                    let path = entry.path();
                    if kind.is_dir() {
                        if depth < MAX_DEPTH {
                            stack.push((path, depth + 1));
                        }
                        continue;
                    }
                    let Some((_, sort)) = media_kind(&name) else { continue };
                    if items.len() >= MAX_FILES {
                        truncated = true;
                        break;
                    }
                    let Ok(rel) = path.strip_prefix(&base) else { continue };
                    let rel = rel.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/");
                    let meta = entry.metadata().ok();
                    let mut item = Map::new();
                    item.insert("key".into(), json!(format!("{mark}/{rel}")));
                    item.insert("kind".into(), json!(sort));
                    item.insert("size".into(), json!(meta.as_ref().map_or(0, std::fs::Metadata::len)));
                    item.insert("modified".into(), json!(meta.and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)));
                    let (tags, _) = read_tags(&path, false);
                    for (k, v) in tags {
                        item.insert(k, v);
                    }
                    if let Some(ms) = mobius_workspace::video::duration_ms(&path) {
                        item.insert("duration".into(), json!(ms as f64 / 1000.0));
                    }
                    items.push(Value::Object(item));
                }
            }
        }
        json!({ "items": items, "truncated": truncated, "missing": missing })
    }

    /// A file's picture: the one in its own tags, else a cover, folder or poster picture beside it, as a `data:` address.
    pub fn cover(&self, key: &str) -> Res<Value> {
        let file = self.file(key)?;
        if let (_, Some((mime, bytes))) = read_tags(&file, true) {
            return Ok(json!({ "dataUrl": format!("data:{mime};base64,{}", mobius_workspace::photos::base64_encode(&bytes)) }));
        }
        let stem = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let dir = file.parent().ok_or("that file is not there")?;
        let names = [format!("{stem}.jpg"), format!("{stem}.png"), format!("{stem}-poster.jpg"), "poster.jpg".into(), "cover.jpg".into(), "cover.png".into(), "folder.jpg".into(), "folder.png".into()];
        for name in names {
            let p = dir.join(&name);
            if p.is_file() && fs::metadata(&p).is_ok_and(|m| m.len() <= MAX_TAG) {
                let bytes = fs::read(&p).map_err(|e| e.to_string())?;
                let mime = if name.ends_with(".png") { "image/png" } else { "image/jpeg" };
                return Ok(json!({ "dataUrl": format!("data:{mime};base64,{}", mobius_workspace::photos::base64_encode(&bytes)) }));
            }
        }
        Ok(json!({ "dataUrl": null }))
    }

    /// A film's subtitles beside it (`<name>.vtt`, `<name>.srt`, `<name>.en.srt`…), as text, with which kind they are.
    pub fn subtitles(&self, key: &str) -> Res<Value> {
        let file = self.file(key)?;
        let stem = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let dir = file.parent().ok_or("that file is not there")?;
        let mut found = Vec::new();
        for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let lower = name.to_lowercase();
            let kind = if lower.ends_with(".vtt") { "vtt" } else if lower.ends_with(".srt") { "srt" } else { continue };
            if !name.starts_with(&stem) || entry.metadata().map_or(true, |m| m.len() > MAX_SUBTITLES) {
                continue;
            }
            let label = name[stem.len()..name.len() - 4].trim_matches('.').to_owned();
            if let Ok(bytes) = fs::read(entry.path()) {
                found.push(json!({ "kind": kind, "label": if label.is_empty() { "Subtitles".to_owned() } else { label }, "text": String::from_utf8_lossy(&bytes) }));
            }
        }
        Ok(json!({ "tracks": found }))
    }

    /// The chapters inside one file: an audiobook's `.m4b` (Nero `chpl` or a QuickTime chapter track) or an MP3's
    /// ID3 `CHAP` frames (podcasts use them). Each has a title and where it starts, in seconds; empty when it has none.
    pub fn chapters(&self, key: &str) -> Res<Value> {
        let file = self.file(key)?;
        let list: Vec<Value> = read_chapters(&file).into_iter().map(|(start, title)| json!({ "start": start, "title": title })).collect();
        Ok(json!({ "chapters": list }))
    }

    /// A podcast feed's text (RSS or Atom), read from the web: http or https only, 10 MB at most.
    pub fn fetch_feed(url: &str) -> Res<Value> {
        let at = web_address(url)?;
        let mut response = agent(Duration::from_secs(30)).get(at.as_str()).header("User-Agent", "Mobius-Media/1").call().map_err(|e| format!("the feed could not be reached ({e})"))?;
        if !response.status().is_success() {
            return Err(format!("the feed answered {}", response.status().as_u16()));
        }
        let text = response.body_mut().with_config().limit(MAX_FEED).read_to_string().map_err(|_| "the feed could not be read".to_owned())?;
        Ok(json!({ "text": text }))
    }

    /// An episode downloaded into `media/Podcasts/<show>/<name>`, kept as it came; gives its key.
    pub fn download(&self, url: &str, show: &str, name: &str) -> Res<Value> {
        let at = web_address(url)?;
        let show = safe_name(show).ok_or("that show's name cannot be used")?;
        let name = safe_name(name).ok_or("that file name cannot be used")?;
        if media_kind(&name).is_none() {
            return Err("that is not an audio or video file".into());
        }
        let dir = self.root.join(PODCASTS).join(&show);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let target = dir.join(&name);
        if !target.is_file() {
            let mut response = agent(Duration::from_secs(60 * 60)).get(at.as_str()).header("User-Agent", "Mobius-Media/1").call().map_err(|e| format!("the episode could not be reached ({e})"))?;
            if !response.status().is_success() {
                return Err(format!("the episode answered {}", response.status().as_u16()));
            }
            let part = dir.join(format!(".{name}.part"));
            let mut out = fs::File::create(&part).map_err(|e| e.to_string())?;
            let mut reader = response.body_mut().with_config().limit(MAX_EPISODE).reader();
            if let Err(e) = std::io::copy(&mut reader, &mut out) {
                let _ = fs::remove_file(&part);
                return Err(format!("the episode could not be downloaded ({e})"));
            }
            drop(out);
            fs::rename(&part, &target).map_err(|e| e.to_string())?;
        }
        Ok(json!({ "key": format!("{PODCASTS_KEY}/{show}/{name}") }))
    }
}

/// Writes a file whole through a part file beside it, so a crash never leaves half of one.
fn write_whole(path: &Path, text: &str) -> Res<()> {
    let part = path.with_extension("json.part");
    fs::write(&part, text).map_err(|e| e.to_string())?;
    fs::rename(&part, path).map_err(|e| e.to_string())
}

fn agent(timeout: Duration) -> ureq::Agent {
    ureq::Agent::config_builder().max_redirects(8).http_status_as_error(false).timeout_connect(Some(Duration::from_secs(10))).timeout_global(Some(timeout)).build().into()
}

fn web_address(url: &str) -> Res<url::Url> {
    let at = url::Url::parse(url.trim()).map_err(|_| "that is not a web address".to_owned())?;
    if !matches!(at.scheme(), "http" | "https") || at.host_str().is_none_or(str::is_empty) {
        return Err("only http and https addresses can be read".into());
    }
    Ok(at)
}

/// A name a file or folder may take on any disk, or nothing.
fn safe_name(name: &str) -> Option<String> {
    let cleaned: String = name.chars().map(|c| if c.is_control() || r#"\/:*?"<>|"#.contains(c) { '_' } else { c }).collect();
    let cleaned = cleaned.trim().trim_start_matches('.').trim_end_matches(['.', ' ']).chars().take(120).collect::<String>();
    (!cleaned.is_empty()).then_some(cleaned)
}

// ---- Tags ---------------------------------------------------------------------------------------------------------

/// What a file's own tags say (title, artist, albumArtist, album, track, disc, year, genre), and its picture when
/// `picture` is asked for: ID3v2 in MP3s, the `ilst` in MP4/M4A/M4B, Vorbis comments in FLAC.
fn read_tags(path: &Path, picture: bool) -> (Map<String, Value>, Option<(String, Vec<u8>)>) {
    let Ok(mut f) = fs::File::open(path) else { return (Map::new(), None) };
    let mut head = [0u8; 12];
    if f.read_exact(&mut head).is_err() {
        return (Map::new(), None);
    }
    let _ = f.seek(SeekFrom::Start(0));
    if &head[..3] == b"ID3" {
        id3(&mut f, picture)
    } else if &head[4..8] == b"ftyp" {
        mp4(&mut f, picture)
    } else if &head[..4] == b"fLaC" {
        flac(&mut f, picture)
    } else {
        (Map::new(), None)
    }
}

fn put(tags: &mut Map<String, Value>, key: &str, value: &str) {
    let v = value.trim_matches(char::from(0)).trim();
    if v.is_empty() || tags.contains_key(key) {
        return;
    }
    let v: String = v.chars().take(300).collect();
    match key {
        "track" | "disc" => {
            if let Some(n) = v.split('/').next().and_then(|n| n.trim().parse::<u32>().ok()) {
                tags.insert(key.into(), json!(n));
            }
        }
        "year" => {
            if let Some(y) = v.get(..4).and_then(|y| y.parse::<u32>().ok()) {
                tags.insert(key.into(), json!(y));
            }
        }
        _ => {
            tags.insert(key.into(), json!(v));
        }
    }
}

fn syncsafe(b: &[u8]) -> u64 {
    b.iter().take(4).fold(0u64, |n, &x| (n << 7) | u64::from(x & 0x7f))
}

fn id3_text(data: &[u8]) -> String {
    let Some((&enc, rest)) = data.split_first() else { return String::new() };
    match enc {
        1 | 2 => {
            let (be, body) = match rest {
                [0xfe, 0xff, b @ ..] => (true, b),
                [0xff, 0xfe, b @ ..] => (false, b),
                b => (enc == 2, b),
            };
            let units: Vec<u16> = body.chunks_exact(2).map(|c| if be { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) }).take_while(|&u| u != 0).collect();
            String::from_utf16_lossy(&units)
        }
        3 => String::from_utf8_lossy(rest.split(|&b| b == 0).next().unwrap_or_default()).into_owned(),
        _ => rest.split(|&b| b == 0).next().unwrap_or_default().iter().map(|&b| char::from(b)).collect(),
    }
}

fn id3(f: &mut fs::File, picture: bool) -> (Map<String, Value>, Option<(String, Vec<u8>)>) {
    let mut tags = Map::new();
    let mut header = [0u8; 10];
    if f.read_exact(&mut header).is_err() || !(3..=4).contains(&header[3]) {
        return (tags, None);
    }
    let v4 = header[3] == 4;
    let size = syncsafe(&header[6..10]).min(MAX_TAG);
    let mut body = Vec::new();
    if f.take(size).read_to_end(&mut body).is_err() {
        return (tags, None);
    }
    let mut cover = None;
    let mut at = 0usize;
    while at + 10 <= body.len() {
        let id = &body[at..at + 4];
        if id[0] == 0 {
            break;
        }
        let len = if v4 { syncsafe(&body[at + 4..at + 8]) } else { u64::from(u32::from_be_bytes([body[at + 4], body[at + 5], body[at + 6], body[at + 7]])) } as usize;
        let start = at + 10;
        let end = start.saturating_add(len).min(body.len());
        let data = &body[start..end];
        match id {
            b"TIT2" => put(&mut tags, "title", &id3_text(data)),
            b"TPE1" => put(&mut tags, "artist", &id3_text(data)),
            b"TPE2" => put(&mut tags, "albumArtist", &id3_text(data)),
            b"TALB" => put(&mut tags, "album", &id3_text(data)),
            b"TRCK" => put(&mut tags, "track", &id3_text(data)),
            b"TPOS" => put(&mut tags, "disc", &id3_text(data)),
            b"TYER" | b"TDRC" => put(&mut tags, "year", &id3_text(data)),
            b"TCON" => put(&mut tags, "genre", &id3_text(data)),
            b"APIC" if cover.is_none() && data.len() > 4 => {
                tags.insert("cover".into(), json!(true));
                if picture {
                    let enc = data[0];
                    let mime_end = data[1..].iter().position(|&b| b == 0).map_or(data.len(), |p| p + 1);
                    let mime = String::from_utf8_lossy(&data[1..mime_end]).into_owned();
                    let mut p = mime_end + 2; // the zero, then the picture type
                    // The description ends with one zero, or two (aligned) in UTF-16.
                    if enc == 1 || enc == 2 {
                        while p + 1 < data.len() && !(data[p] == 0 && data[p + 1] == 0 && (p - mime_end) % 2 == 0) {
                            p += 2;
                        }
                        p += 2;
                    } else {
                        while p < data.len() && data[p] != 0 {
                            p += 1;
                        }
                        p += 1;
                    }
                    if p < data.len() {
                        let mime = if mime.contains('/') { mime } else { format!("image/{}", mime.to_lowercase().replace("jpg", "jpeg")) };
                        cover = Some((mime, data[p..].to_vec()));
                    }
                }
            }
            _ => {}
        }
        at = end;
    }
    (tags, cover)
}

/// The atoms inside `[from, to)` of the file: each one's name, where its body starts and where it ends.
fn atoms(f: &mut fs::File, from: u64, to: u64) -> Vec<([u8; 4], u64, u64)> {
    let mut out = Vec::new();
    let mut at = from;
    while at + 8 <= to && out.len() < 4096 {
        let mut h = [0u8; 8];
        if f.seek(SeekFrom::Start(at)).is_err() || f.read_exact(&mut h).is_err() {
            break;
        }
        let mut size = u64::from(u32::from_be_bytes([h[0], h[1], h[2], h[3]]));
        let mut body = at + 8;
        if size == 1 {
            let mut big = [0u8; 8];
            if f.read_exact(&mut big).is_err() {
                break;
            }
            size = u64::from_be_bytes(big);
            body = at + 16;
        } else if size == 0 {
            size = to - at;
        }
        if size < 8 || at + size > to {
            break;
        }
        out.push(([h[4], h[5], h[6], h[7]], body, at + size));
        at += size;
    }
    out
}

fn mp4(f: &mut fs::File, picture: bool) -> (Map<String, Value>, Option<(String, Vec<u8>)>) {
    let mut tags = Map::new();
    let Ok(len) = f.metadata().map(|m| m.len()) else { return (tags, None) };
    let find = |f: &mut fs::File, from: u64, to: u64, name: &[u8; 4]| atoms(f, from, to).into_iter().find(|a| &a.0 == name);
    let Some(moov) = find(f, 0, len, b"moov") else { return (tags, None) };
    let Some(udta) = find(f, moov.1, moov.2, b"udta") else { return (tags, None) };
    let Some(meta) = find(f, udta.1, udta.2, b"meta") else { return (tags, None) };
    // `meta` is a full box: four bytes of version and flags before its atoms.
    let Some(ilst) = find(f, meta.1 + 4, meta.2, b"ilst") else { return (tags, None) };
    let mut cover = None;
    for (name, body, end) in atoms(f, ilst.1, ilst.2) {
        let Some(data) = find(f, body, end, b"data") else { continue };
        let size = data.2.saturating_sub(data.1 + 8);
        if size > MAX_TAG || (&name == b"covr" && !picture) {
            if &name == b"covr" {
                tags.insert("cover".into(), json!(true));
            }
            continue;
        }
        let mut head = [0u8; 8];
        let mut value = vec![0u8; size as usize];
        if f.seek(SeekFrom::Start(data.1)).is_err() || f.read_exact(&mut head).is_err() || f.read_exact(&mut value).is_err() {
            continue;
        }
        let text = || String::from_utf8_lossy(&value).into_owned();
        let pair = |v: &[u8]| (v.len() >= 6).then(|| u16::from_be_bytes([v[2], v[3]]).to_string());
        match &name {
            b"\xa9nam" => put(&mut tags, "title", &text()),
            b"\xa9ART" => put(&mut tags, "artist", &text()),
            b"aART" => put(&mut tags, "albumArtist", &text()),
            b"\xa9alb" => put(&mut tags, "album", &text()),
            b"\xa9day" => put(&mut tags, "year", &text()),
            b"\xa9gen" => put(&mut tags, "genre", &text()),
            b"tvsh" => put(&mut tags, "show", &text()),
            b"trkn" => put(&mut tags, "track", &pair(&value).unwrap_or_default()),
            b"disk" => put(&mut tags, "disc", &pair(&value).unwrap_or_default()),
            b"covr" => {
                tags.insert("cover".into(), json!(true));
                if cover.is_none() {
                    let mime = if head[3] == 14 || value.starts_with(b"\x89PNG") { "image/png" } else { "image/jpeg" };
                    cover = Some((mime.to_owned(), value));
                }
            }
            _ => {}
        }
    }
    (tags, cover)
}

const MAX_CHAPTERS: usize = 2000;

/// A file's chapters, sorted by where they start; titles trimmed, untitled ones numbered.
fn read_chapters(path: &Path) -> Vec<(f64, String)> {
    let Ok(mut f) = fs::File::open(path) else { return Vec::new() };
    let mut head = [0u8; 12];
    if f.read_exact(&mut head).is_err() {
        return Vec::new();
    }
    let _ = f.seek(SeekFrom::Start(0));
    let mut found = if &head[..3] == b"ID3" {
        id3_chapters(&mut f)
    } else if &head[4..8] == b"ftyp" {
        mp4_chapters(&mut f)
    } else {
        Vec::new()
    };
    found.retain(|(s, _)| s.is_finite() && *s >= 0.0);
    found.sort_by(|a, b| a.0.total_cmp(&b.0));
    found.dedup_by(|b, a| (a.0 - b.0).abs() < 0.001);
    found.truncate(MAX_CHAPTERS);
    for (i, (_, title)) in found.iter_mut().enumerate() {
        let t: String = title.trim_matches(char::from(0)).trim().chars().take(200).collect();
        *title = if t.is_empty() { format!("Chapter {}", i + 1) } else { t };
    }
    found
}

/// ID3 v2.3/2.4 `CHAP` frames: an element id, start and end in milliseconds, byte offsets, then frames of its own
/// (`TIT2` is the title).
fn id3_chapters(f: &mut fs::File) -> Vec<(f64, String)> {
    let mut header = [0u8; 10];
    if f.read_exact(&mut header).is_err() || !(3..=4).contains(&header[3]) {
        return Vec::new();
    }
    let v4 = header[3] == 4;
    let size = syncsafe(&header[6..10]).min(MAX_TAG);
    let mut body = Vec::new();
    if f.take(size).read_to_end(&mut body).is_err() {
        return Vec::new();
    }
    let frames = |b: &[u8]| -> Vec<([u8; 4], std::ops::Range<usize>)> {
        let mut out = Vec::new();
        let mut at = 0usize;
        while at + 10 <= b.len() {
            if b[at] == 0 {
                break;
            }
            let id = [b[at], b[at + 1], b[at + 2], b[at + 3]];
            let len = if v4 { syncsafe(&b[at + 4..at + 8]) } else { u64::from(u32::from_be_bytes([b[at + 4], b[at + 5], b[at + 6], b[at + 7]])) } as usize;
            let start = at + 10;
            let end = start.saturating_add(len).min(b.len());
            out.push((id, start..end));
            at = end;
        }
        out
    };
    let mut out = Vec::new();
    for (id, range) in frames(&body) {
        if &id != b"CHAP" {
            continue;
        }
        let data = &body[range];
        let Some(zero) = data.iter().position(|&b| b == 0) else { continue };
        let Some(times) = data.get(zero + 1..zero + 17) else { continue };
        let ms = u32::from_be_bytes([times[0], times[1], times[2], times[3]]);
        let inner = &data[zero + 17..];
        let title = frames(inner).into_iter().find(|(id, _)| id == b"TIT2").map(|(_, r)| id3_text(&inner[r])).unwrap_or_default();
        out.push((f64::from(ms) / 1000.0, title));
    }
    out
}

fn read_at(f: &mut fs::File, from: u64, len: u64) -> Option<Vec<u8>> {
    if len > MAX_TAG {
        return None;
    }
    let mut buf = vec![0u8; usize::try_from(len).ok()?];
    f.seek(SeekFrom::Start(from)).ok()?;
    f.read_exact(&mut buf).ok()?;
    Some(buf)
}

fn be32(b: &[u8], at: usize) -> Option<u32> {
    b.get(at..at + 4).map(|x| u32::from_be_bytes([x[0], x[1], x[2], x[3]]))
}

fn be64(b: &[u8], at: usize) -> Option<u64> {
    b.get(at..at + 8).map(|x| u64::from_be_bytes([x[0], x[1], x[2], x[3], x[4], x[5], x[6], x[7]]))
}

/// MP4 chapters: Nero's `moov/udta/chpl` list (times in 100 ns), else the QuickTime chapter track a `tref/chap`
/// points at, whose text samples are the titles.
fn mp4_chapters(f: &mut fs::File) -> Vec<(f64, String)> {
    let Ok(len) = f.metadata().map(|m| m.len()) else { return Vec::new() };
    let find = |f: &mut fs::File, from: u64, to: u64, name: &[u8; 4]| atoms(f, from, to).into_iter().find(|a| &a.0 == name);
    let Some(moov) = find(f, 0, len, b"moov") else { return Vec::new() };
    if let Some(udta) = find(f, moov.1, moov.2, b"udta") {
        if let Some(chpl) = find(f, udta.1, udta.2, b"chpl") {
            if let Some(b) = read_at(f, chpl.1, chpl.2 - chpl.1) {
                let mut at = 4 + if b.first().copied().unwrap_or(0) == 1 { 4 } else { 0 };
                let count = b.get(at).copied().unwrap_or(0);
                at += 1;
                let mut out = Vec::new();
                for _ in 0..count {
                    let (Some(start), Some(&n)) = (be64(&b, at), b.get(at + 8)) else { break };
                    let Some(title) = b.get(at + 9..at + 9 + usize::from(n)) else { break };
                    #[allow(clippy::cast_precision_loss)]
                    out.push((start as f64 / 10_000_000.0, String::from_utf8_lossy(title).into_owned()));
                    at += 9 + usize::from(n);
                }
                if !out.is_empty() {
                    return out;
                }
            }
        }
    }
    // The QuickTime way: which track ids are chapter tracks, then that track's samples.
    let traks: Vec<_> = atoms(f, moov.1, moov.2).into_iter().filter(|a| &a.0 == b"trak").collect();
    let mut wanted = Vec::new();
    for t in &traks {
        if let Some(tref) = find(f, t.1, t.2, b"tref") {
            if let Some(chap) = find(f, tref.1, tref.2, b"chap") {
                if let Some(b) = read_at(f, chap.1, chap.2 - chap.1) {
                    wanted.extend(b.chunks_exact(4).map(|c| u32::from_be_bytes([c[0], c[1], c[2], c[3]])));
                }
            }
        }
    }
    for t in &traks {
        let Some(tkhd) = find(f, t.1, t.2, b"tkhd") else { continue };
        let Some(h) = read_at(f, tkhd.1, (tkhd.2 - tkhd.1).min(32)) else { continue };
        let id = if h.first() == Some(&1) { be32(&h, 20) } else { be32(&h, 12) };
        if !id.is_some_and(|id| wanted.contains(&id)) {
            continue;
        }
        if let Some(found) = text_track(f, t.1, t.2) {
            return found;
        }
    }
    Vec::new()
}

/// A text track's samples, each with when it starts.
fn text_track(f: &mut fs::File, from: u64, to: u64) -> Option<Vec<(f64, String)>> {
    let find = |f: &mut fs::File, from: u64, to: u64, name: &[u8; 4]| atoms(f, from, to).into_iter().find(|a| &a.0 == name);
    let mdia = find(f, from, to, b"mdia")?;
    let mdhd = find(f, mdia.1, mdia.2, b"mdhd")?;
    let h = read_at(f, mdhd.1, (mdhd.2 - mdhd.1).min(32))?;
    let scale = if h.first() == Some(&1) { be32(&h, 20)? } else { be32(&h, 12)? };
    if scale == 0 {
        return None;
    }
    let minf = find(f, mdia.1, mdia.2, b"minf")?;
    let stbl = find(f, minf.1, minf.2, b"stbl")?;
    let mut boxes = std::collections::HashMap::new();
    for (name, body, end) in atoms(f, stbl.1, stbl.2) {
        if matches!(&name, b"stts" | b"stsz" | b"stsc" | b"stco" | b"co64") {
            boxes.insert(name, read_at(f, body, end - body)?);
        }
    }
    // When each sample starts.
    let stts = boxes.get(b"stts")?;
    let mut starts = Vec::new();
    let mut clock = 0u64;
    for i in 0..be32(stts, 4)? as usize {
        let (count, delta) = (be32(stts, 8 + i * 8)?, be32(stts, 12 + i * 8)?);
        for _ in 0..count {
            if starts.len() >= MAX_CHAPTERS {
                break;
            }
            starts.push(clock);
            clock += u64::from(delta);
        }
    }
    // Each sample's size.
    let stsz = boxes.get(b"stsz")?;
    let same = be32(stsz, 4)?;
    let count = (be32(stsz, 8)? as usize).min(starts.len());
    let sizes: Vec<u64> = (0..count).map(|i| if same != 0 { Some(u64::from(same)) } else { be32(stsz, 12 + i * 4).map(u64::from) }).collect::<Option<_>>()?;
    // Where each chunk is, and how many samples each holds.
    let offsets: Vec<u64> = if let Some(b) = boxes.get(b"co64") {
        (0..be32(b, 4)? as usize).map(|i| be64(b, 8 + i * 8)).collect::<Option<_>>()?
    } else {
        let b = boxes.get(b"stco")?;
        (0..be32(b, 4)? as usize).map(|i| be32(b, 8 + i * 4).map(u64::from)).collect::<Option<_>>()?
    };
    let stsc = boxes.get(b"stsc")?;
    let runs: Vec<(u32, u32)> = (0..be32(stsc, 4)? as usize).map(|i| Some((be32(stsc, 8 + i * 12)?, be32(stsc, 12 + i * 12)?))).collect::<Option<_>>()?;
    let mut out = Vec::new();
    let mut sample = 0usize;
    for (c, &offset) in offsets.iter().enumerate() {
        let chunk = u32::try_from(c + 1).ok()?;
        let per = runs.iter().rev().find(|r| r.0 <= chunk).map_or(1, |r| r.1);
        let mut at = offset;
        for _ in 0..per {
            if sample >= count {
                break;
            }
            let size = sizes[sample];
            let text = read_at(f, at, size.min(1024)).map(|b| {
                let n = b.get(..2).map_or(0, |x| usize::from(u16::from_be_bytes([x[0], x[1]])));
                let t = b.get(2..2 + n).unwrap_or_default();
                if let [0xfe, 0xff, rest @ ..] = t {
                    String::from_utf16_lossy(&rest.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect::<Vec<_>>())
                } else {
                    String::from_utf8_lossy(t).into_owned()
                }
            });
            #[allow(clippy::cast_precision_loss)]
            out.push((starts[sample] as f64 / f64::from(scale), text.unwrap_or_default()));
            at += size;
            sample += 1;
        }
    }
    Some(out)
}

fn flac(f: &mut fs::File, picture: bool) -> (Map<String, Value>, Option<(String, Vec<u8>)>) {
    let mut tags = Map::new();
    let mut cover = None;
    let _ = f.seek(SeekFrom::Start(4));
    for _ in 0..64 {
        let mut h = [0u8; 4];
        if f.read_exact(&mut h).is_err() {
            break;
        }
        let last = h[0] & 0x80 != 0;
        let kind = h[0] & 0x7f;
        let len = u64::from(u32::from_be_bytes([0, h[1], h[2], h[3]]));
        if (kind == 4 || (kind == 6 && picture)) && len <= MAX_TAG {
            let mut body = vec![0u8; len as usize];
            if f.read_exact(&mut body).is_err() {
                break;
            }
            if kind == 4 {
                vorbis(&body, &mut tags);
            } else if cover.is_none() {
                cover = flac_picture(&body);
            }
        } else {
            if kind == 6 {
                tags.insert("cover".into(), json!(true));
            }
            if f.seek(SeekFrom::Current(i64::try_from(len).unwrap_or(0))).is_err() {
                break;
            }
        }
        if kind == 6 {
            tags.insert("cover".into(), json!(true));
        }
        if last {
            break;
        }
    }
    (tags, cover)
}

fn vorbis(body: &[u8], tags: &mut Map<String, Value>) {
    let le = |b: &[u8], at: usize| b.get(at..at + 4).map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]]) as usize);
    let Some(vendor) = le(body, 0) else { return };
    let mut at = 4 + vendor;
    let Some(count) = le(body, at) else { return };
    at += 4;
    for _ in 0..count.min(1000) {
        let Some(n) = le(body, at) else { return };
        let Some(entry) = body.get(at + 4..at + 4 + n) else { return };
        at += 4 + n;
        let entry = String::from_utf8_lossy(entry);
        let Some((k, v)) = entry.split_once('=') else { continue };
        match k.to_ascii_uppercase().as_str() {
            "TITLE" => put(tags, "title", v),
            "ARTIST" => put(tags, "artist", v),
            "ALBUMARTIST" | "ALBUM ARTIST" => put(tags, "albumArtist", v),
            "ALBUM" => put(tags, "album", v),
            "TRACKNUMBER" => put(tags, "track", v),
            "DISCNUMBER" => put(tags, "disc", v),
            "DATE" | "YEAR" => put(tags, "year", v),
            "GENRE" => put(tags, "genre", v),
            _ => {}
        }
    }
}

fn flac_picture(b: &[u8]) -> Option<(String, Vec<u8>)> {
    let be = |at: usize| b.get(at..at + 4).map(|x| u32::from_be_bytes([x[0], x[1], x[2], x[3]]) as usize);
    let mime_len = be(4)?;
    let mime = String::from_utf8_lossy(b.get(8..8 + mime_len)?).into_owned();
    let mut at = 8 + mime_len;
    let desc = be(at)?;
    at += 4 + desc + 16;
    let len = be(at)?;
    Some((mime, b.get(at + 4..at + 4 + len)?.to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut out = id.to_vec();
        out.extend_from_slice(&u32::try_from(body.len()).unwrap().to_be_bytes());
        out.extend_from_slice(&[0, 0]);
        out.extend_from_slice(body);
        out
    }
    fn id3_file(frames: &[Vec<u8>]) -> Vec<u8> {
        let body: Vec<u8> = frames.concat();
        let n = body.len();
        let mut out = b"ID3\x03\x00\x00".to_vec();
        out.extend_from_slice(&[((n >> 21) & 0x7f) as u8, ((n >> 14) & 0x7f) as u8, ((n >> 7) & 0x7f) as u8, (n & 0x7f) as u8]);
        out.extend(body);
        out.extend_from_slice(&[0xff, 0xfb, 0x90, 0x00]);
        out
    }
    fn atom(name: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut out = u32::try_from(body.len() + 8).unwrap().to_be_bytes().to_vec();
        out.extend_from_slice(name);
        out.extend_from_slice(body);
        out
    }
    fn data(kind: u8, value: &[u8]) -> Vec<u8> {
        let mut body = vec![0, 0, 0, kind, 0, 0, 0, 0];
        body.extend_from_slice(value);
        atom(b"data", &body)
    }

    #[test]
    fn reads_id3_tags_and_picture() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("song.mp3");
        let utf16: Vec<u8> = [1u8, 0xff, 0xfe].into_iter().chain("Café".encode_utf16().flat_map(u16::to_le_bytes)).chain([0, 0]).collect();
        let pic: Vec<u8> = [0u8].iter().chain(b"image/png\0").chain(&[3u8]).chain(b"front\0").chain(b"\x89PNGdata").copied().collect();
        fs::write(&p, id3_file(&[frame(b"TIT2", b"\x03Blue in Green"), frame(b"TPE1", &utf16), frame(b"TALB", b"\x00Kind of Blue"), frame(b"TRCK", b"\x003/5"), frame(b"TDRC", b"\x001959-08-17"), frame(b"APIC", &pic)])).unwrap();
        let (tags, cover) = read_tags(&p, true);
        assert_eq!(Value::Object(tags), json!({ "title": "Blue in Green", "artist": "Café", "album": "Kind of Blue", "track": 3, "year": 1959, "cover": true }));
        assert_eq!(cover, Some(("image/png".to_owned(), b"\x89PNGdata".to_vec())));
    }

    #[test]
    fn reads_mp4_tags() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("book.m4b");
        let ilst = atom(b"ilst", &[atom(b"\xa9nam", &data(1, b"Chapter One")), atom(b"\xa9ART", &data(1, b"A. Writer")), atom(b"trkn", &data(0, &[0, 0, 0, 7, 0, 12, 0, 0])), atom(b"covr", &data(13, b"\xff\xd8jpeg"))].concat());
        let meta = atom(b"meta", &[vec![0, 0, 0, 0], atom(b"hdlr", &[0u8; 25]), ilst].concat());
        let file = [atom(b"ftyp", b"M4B \0\0\0\0"), atom(b"moov", &atom(b"udta", &meta)), atom(b"mdat", b"....")].concat();
        fs::write(&p, file).unwrap();
        let (tags, cover) = read_tags(&p, true);
        assert_eq!(Value::Object(tags), json!({ "title": "Chapter One", "artist": "A. Writer", "track": 7, "cover": true }));
        assert_eq!(cover.unwrap().0, "image/jpeg");
    }

    #[test]
    fn reads_id3_chapters() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("episode.mp3");
        let chap = |id: &str, ms: u32, title: &str| {
            let mut b = id.as_bytes().to_vec();
            b.push(0);
            for n in [ms, ms + 1000, u32::MAX, u32::MAX] {
                b.extend_from_slice(&n.to_be_bytes());
            }
            b.extend(frame(b"TIT2", &[b"\x03".as_slice(), title.as_bytes()].concat()));
            frame(b"CHAP", &b)
        };
        fs::write(&p, id3_file(&[frame(b"TIT2", b"\x03Episode"), chap("ch1", 90_500, "News"), chap("ch0", 0, "Hello"), chap("ch2", 600_000, "")])).unwrap();
        assert_eq!(read_chapters(&p), vec![(0.0, "Hello".to_owned()), (90.5, "News".to_owned()), (600.0, "Chapter 3".to_owned())]);
    }

    #[test]
    fn reads_nero_chapters() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("book.m4b");
        let mut chpl = vec![1, 0, 0, 0, 0, 0, 0, 0, 2];
        for (t, name) in [(0u64, "Opening"), (36_000_000_000, "The Road")] {
            chpl.extend_from_slice(&t.to_be_bytes());
            chpl.push(u8::try_from(name.len()).unwrap());
            chpl.extend_from_slice(name.as_bytes());
        }
        let file = [atom(b"ftyp", b"M4B \0\0\0\0"), atom(b"moov", &atom(b"udta", &atom(b"chpl", &chpl))), atom(b"mdat", b"....")].concat();
        fs::write(&p, file).unwrap();
        assert_eq!(read_chapters(&p), vec![(0.0, "Opening".to_owned()), (3600.0, "The Road".to_owned())]);
    }

    #[test]
    fn reads_quicktime_chapter_track() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("book.m4a");
        let full = |name: &[u8; 4], body: &[u8]| atom(name, &[&[0u8, 0, 0, 0][..], body].concat());
        let be = |n: u32| n.to_be_bytes().to_vec();
        let tkhd = |id: u32| full(b"tkhd", &[be(0), be(0), be(id), be(0), be(0)].concat());
        // The audio track points at track 2 for its chapters.
        let audio = atom(b"trak", &[tkhd(1), atom(b"tref", &atom(b"chap", &be(2)))].concat());
        let samples: Vec<u8> = [&b"\x00\x05Intro"[..], &b"\x00\x07Part II"[..]].concat();
        let ftyp = atom(b"ftyp", b"M4A \0\0\0\0");
        let mdat_at = u32::try_from(ftyp.len() + 8).unwrap();
        let mdat = atom(b"mdat", &samples);
        let stbl = atom(b"stbl", &[
            full(b"stts", &[be(2), be(1), be(10_000), be(1), be(5_000)].concat()),
            full(b"stsz", &[be(0), be(2), be(7), be(9)].concat()),
            full(b"stsc", &[be(1), be(1), be(2), be(1)].concat()),
            full(b"stco", &[be(1), be(mdat_at)].concat()),
        ].concat());
        let mdia = atom(b"mdia", &[full(b"mdhd", &[be(0), be(0), be(1000), be(15_000)].concat()), atom(b"minf", &stbl)].concat());
        let text = atom(b"trak", &[tkhd(2), mdia].concat());
        let file = [ftyp, mdat, atom(b"moov", &[audio, text].concat())].concat();
        fs::write(&p, file).unwrap();
        assert_eq!(read_chapters(&p), vec![(0.0, "Intro".to_owned()), (10.0, "Part II".to_owned())]);
    }

    #[test]
    fn serves_only_media_inside_its_folders() {
        let dir = tempfile::tempdir().unwrap();
        let films = dir.path().join("Films");
        fs::create_dir_all(films.join("Old")).unwrap();
        fs::write(films.join("Old/Film (1950).mp4"), b"x").unwrap();
        fs::write(films.join("notes.txt"), b"x").unwrap();
        fs::write(dir.path().join("secret.mp3"), b"x").unwrap();
        let lib = MediaLib::new(&dir.path().join("ws"), &dir.path().join("data"));
        lib.add_folder(&films).unwrap();
        lib.add_folder(&films).unwrap();
        assert_eq!(lib.folders().len(), 1);
        assert!(lib.file("0/Old/Film (1950).mp4").is_ok());
        assert!(lib.file("0/notes.txt").is_err());
        assert!(lib.file("0/../secret.mp3").is_err());
        assert!(lib.file("1/x.mp3").is_err());
        let scan = lib.scan();
        assert_eq!(scan["items"].as_array().unwrap().len(), 1);
        assert_eq!(scan["items"][0]["key"], "0/Old/Film (1950).mp4");
        assert_eq!(scan["items"][0]["kind"], "video");
        // The window cannot change the folders by writing the library.
        lib.set_library(r#"{"version":1,"folders":[{"path":"/"}],"places":{"0/a.mp3":{"at":3}}}"#).unwrap();
        assert_eq!(lib.folders().len(), 1);
        assert!(lib.library()["text"].as_str().unwrap().contains("\"at\":3"));
        assert_eq!(lib.library()["folders"][0]["name"], "Films");
        assert_eq!(safe_name("../My: Show?"), Some("_My_ Show_".to_owned()));
        assert!(MediaLib::fetch_feed("file:///etc/passwd").is_err());
    }
}
