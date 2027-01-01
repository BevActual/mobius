//! Design's Save website: the pages of a design written as a folder of the person's own web pages
//! (`pages/<name>/` in the workspace), where Files shows them and the Browser opens them (`pages.rs`). Saving again
//! brings the same folder up to date. A small file in it says which design it came from and what each file held when it
//! was written, so that a file the person changed since is kept under another name, and a folder that is not this
//! design's is never written into.
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

const MARK: &str = ".mobius-site.json";
const MAX_FILES: usize = 400;
const MAX_FILE: usize = 20 * 1024 * 1024;
const MAX_ALL: usize = 200 * 1024 * 1024;
const KINDS: [&str; 10] = ["html", "css", "svg", "png", "jpg", "jpeg", "webp", "gif", "woff2", "txt"];

#[derive(Default, Serialize, Deserialize)]
struct Mark {
    /// The design's path in its folder (`Site/Gallery.json`).
    design: String,
    /// Each file written, and the SHA-256 of what was written.
    files: BTreeMap<String, String>,
}

/// One file to write: its place in the site, and its bytes.
pub struct SiteFile {
    pub path: String,
    pub bytes: Vec<u8>,
}

fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// A file's place in a site: plain names, one folder deep at most, of a kind a web page is made of.
fn is_place(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    parts.len() <= 2
        && parts.iter().all(|p| !p.is_empty() && p.len() <= 120 && !p.starts_with(['.', ' ']) && !p.ends_with(['.', ' ']) && !p.contains(['\\', ':', '*', '?', '"', '<', '>', '|']) && !p.chars().any(char::is_control))
        && path.rsplit_once('.').is_some_and(|(_, ext)| KINDS.contains(&ext.to_ascii_lowercase().as_str()))
}

/// The files in a call's list: `[{ path, text }]` or `[{ path, base64 }]`.
///
/// # Errors
/// When one is not a file a site is made of, or there is too much of them.
pub fn read_files(list: &Value) -> Result<Vec<SiteFile>, String> {
    let list = list.as_array().filter(|l| !l.is_empty()).ok_or("There are no pages to save.")?;
    if list.len() > MAX_FILES {
        return Err(format!("A website holds {MAX_FILES} files at most."));
    }
    let mut all = 0;
    let mut out: Vec<SiteFile> = Vec::with_capacity(list.len());
    for f in list {
        let path = f["path"].as_str().unwrap_or_default().to_owned();
        if !is_place(&path) || out.iter().any(|o| o.path.eq_ignore_ascii_case(&path)) {
            return Err(format!("{path} is not a file a website can hold."));
        }
        let bytes = match (f["text"].as_str(), f["base64"].as_str()) {
            (Some(text), _) => text.as_bytes().to_vec(),
            (None, Some(data)) => base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| format!("{path} could not be read."))?,
            _ => return Err(format!("{path} has nothing in it.")),
        };
        all += bytes.len();
        if bytes.len() > MAX_FILE || all > MAX_ALL {
            return Err("The website's pictures are too big to save.".into());
        }
        out.push(SiteFile { path, bytes });
    }
    Ok(out)
}

fn mark_in(folder: &Path) -> Option<Mark> {
    serde_json::from_slice(&fs::read(folder.join(MARK)).ok()?).ok()
}

/// The folder a design's site is in, when it has been saved.
fn found(pages: &Path, design: &str) -> Option<PathBuf> {
    fs::read_dir(pages).ok()?.flatten().map(|e| e.path()).find(|p| p.is_dir() && mark_in(p).is_some_and(|m| m.design == design))
}

fn answer(folder: &Path, files: usize, kept: &[String]) -> Value {
    let name = folder.file_name().unwrap_or_default().to_string_lossy();
    json!({ "folder": format!("{}/{name}", crate::apps::browser::pages::FOLDER), "files": files, "kept": kept })
}

/// Where a design's site is, or null.
#[must_use]
pub fn site_of(pages: &Path, design: &str) -> Value {
    found(pages, design).map_or(Value::Null, |f| answer(&f, mark_in(&f).map_or(0, |m| m.files.len()), &[]))
}

/// Writes a design's site, and says where it is and which files the person had changed (kept beside the new ones).
///
/// # Errors
/// When the folder or a file cannot be written.
pub fn save(pages: &Path, design: &str, name: &str, files: &[SiteFile]) -> Result<Value, String> {
    let wrong = |e: std::io::Error| format!("The website could not be saved: {e}");
    fs::create_dir_all(pages).map_err(wrong)?;
    let folder = match found(pages, design) {
        Some(f) => f,
        None => {
            let base = mobius_workspace::notes::file_name_for(name);
            let made = (1..1000).map(|n| pages.join(if n == 1 { base.clone() } else { format!("{base} {n}") })).find(|p| !p.exists()).ok_or("There are too many websites with that name.")?;
            fs::create_dir(&made).map_err(wrong)?;
            made
        }
    };
    let before = mark_in(&folder).unwrap_or_default();
    let mut mark = Mark { design: design.to_owned(), files: BTreeMap::new() };
    let mut kept = Vec::new();
    // What the last save wrote and the person has changed since stays, under a name that says so.
    let mut keep = |path: &str, now: Option<&[u8]>| -> Result<(), String> {
        let at = folder.join(path);
        let Ok(there) = fs::read(&at) else { return Ok(()) };
        let ours = before.files.get(path).is_some_and(|h| *h == hash(&there)) || now.is_some_and(|n| n == there);
        if ours {
            return Ok(());
        }
        let (stem, ext) = path.rsplit_once('.').unwrap_or((path, "txt"));
        let named = (1..1000).map(|n| if n == 1 { format!("{stem} (yours).{ext}") } else { format!("{stem} (yours {n}).{ext}") }).find(|p| !folder.join(p).exists()).ok_or("There are too many copies of a file.")?;
        fs::rename(&at, folder.join(&named)).map_err(wrong)?;
        kept.push(named);
        Ok(())
    };
    for f in files {
        keep(&f.path, Some(&f.bytes))?;
        let at = folder.join(&f.path);
        if let Some(dir) = at.parent() {
            fs::create_dir_all(dir).map_err(wrong)?;
        }
        mobius_save::whole(&at, &f.bytes).map_err(wrong)?;
        mark.files.insert(f.path.clone(), hash(&f.bytes));
    }
    // A page or picture the design no longer has goes, unless the person changed it.
    for path in before.files.keys().filter(|p| is_place(p) && !mark.files.contains_key(*p)) {
        keep(path, None)?;
        let _ = fs::remove_file(folder.join(path));
    }
    mobius_save::whole(folder.join(MARK), serde_json::to_vec_pretty(&mark).unwrap_or_default()).map_err(wrong)?;
    Ok(answer(&folder, files.len(), &kept))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(path: &str, t: &str) -> SiteFile {
        SiteFile { path: path.into(), bytes: t.as_bytes().to_vec() }
    }

    #[test]
    fn a_site_is_brought_up_to_date_and_the_persons_changes_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let pages = dir.path().join("pages");
        fs::create_dir_all(pages.join("Gallery")).unwrap();
        fs::write(pages.join("Gallery/index.html"), "mine").unwrap();
        // A folder that is the person's own is left alone.
        let first = save(&pages, "Site/Gallery.json", "Gallery", &[text("index.html", "one"), text("visit.html", "two"), text("pictures/a.svg", "a")]).unwrap();
        assert_eq!(first["folder"], "pages/Gallery 2");
        assert_eq!(fs::read_to_string(pages.join("Gallery/index.html")).unwrap(), "mine");
        assert_eq!(site_of(&pages, "Site/Gallery.json")["folder"], "pages/Gallery 2");
        assert!(site_of(&pages, "Site/Other.json").is_null());
        // The person changes one page; the next save keeps it beside the new one, and a page that is gone goes.
        let site = pages.join("Gallery 2");
        fs::write(site.join("index.html"), "one, better").unwrap();
        let again = save(&pages, "Site/Gallery.json", "Renamed", &[text("index.html", "three"), text("pictures/a.svg", "a")]).unwrap();
        assert_eq!(again["folder"], "pages/Gallery 2");
        assert_eq!(again["kept"], json!(["index (yours).html"]));
        assert_eq!(fs::read_to_string(site.join("index.html")).unwrap(), "three");
        assert_eq!(fs::read_to_string(site.join("index (yours).html")).unwrap(), "one, better");
        assert!(!site.join("visit.html").exists());
        // Nothing changed: nothing is kept twice.
        let third = save(&pages, "Site/Gallery.json", "Gallery", &[text("index.html", "three")]).unwrap();
        assert_eq!(third["kept"], json!([]));
    }

    #[test]
    fn only_files_of_a_website_inside_it_are_read() {
        for bad in ["../index.html", "/index.html", "a/b/c.html", ".hidden.html", "run.exe", "a\\b.html", "C:x.html", "pictures/", "page"] {
            assert!(read_files(&json!([{ "path": bad, "text": "x" }])).is_err(), "{bad}");
        }
        assert!(read_files(&json!([])).is_err());
        assert!(read_files(&json!([{ "path": "index.html", "text": "a" }, { "path": "INDEX.html", "text": "b" }])).is_err());
        let ok = read_files(&json!([{ "path": "index.html", "text": "a" }, { "path": "pictures/a b.webp", "base64": "AAEC" }])).unwrap();
        assert_eq!(ok[1].bytes, [0, 1, 2]);
    }
}
