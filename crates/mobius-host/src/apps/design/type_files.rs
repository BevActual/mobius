//! Type (Apps lead): reading a UFO font folder the person picked, so the window can bring it in as a typeface.
//! Only the text files a UFO keeps its font in are read (its `.plist` files and the `.glif` files of its glyph
//! layers); `images/` and `data/` are left alone. Reading stops at limits a real font stays far below.

use serde_json::{json, Map, Value};
use std::fs;
use std::path::Path;

/// At most this many files…
const MOST_FILES: usize = 100_000;
/// …and this many bytes in all.
const MOST_BYTES: u64 = 80 * 1024 * 1024;

/// The UFO's text files by their path inside it (`glyphs/A_.glif`), with the folder's name.
pub fn read_ufo(folder: &Path) -> Result<Value, String> {
    if !folder.join("metainfo.plist").is_file() {
        return Err("That folder is not a UFO font: it has no metainfo.plist.".into());
    }
    let mut files = Map::new();
    let mut bytes = 0u64;
    let mut take = |rel: String, path: &Path| -> Result<(), String> {
        let size = fs::metadata(path).map_err(|e| e.to_string())?.len();
        bytes += size;
        if files.len() >= MOST_FILES || bytes > MOST_BYTES {
            return Err("That UFO is bigger than Type can read (80 MB at most).".into());
        }
        let text = fs::read_to_string(path).map_err(|_| format!("{rel} is not text."))?;
        files.insert(rel, Value::String(text));
        Ok(())
    };
    for entry in fs::read_dir(folder).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_file() && name.ends_with(".plist") {
            take(name, &entry.path())?;
        } else if kind.is_dir() && name.starts_with("glyphs") {
            // the default layer is `glyphs`; other layers are `glyphs.<name>`
            for glyph in fs::read_dir(entry.path()).map_err(|e| e.to_string())?.flatten() {
                let file = glyph.file_name().to_string_lossy().into_owned();
                if glyph.file_type().is_ok_and(|t| t.is_file()) && (file.ends_with(".glif") || file.ends_with(".plist")) {
                    take(format!("{name}/{file}"), &glyph.path())?;
                }
            }
        }
    }
    let stem = folder.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(json!({ "ok": true, "name": stem, "files": files }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_ufo_and_leaves_its_pictures() {
        let dir = std::env::temp_dir().join(format!("mobius-ufo-{}", std::process::id()));
        let ufo = dir.join("Tide.ufo");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(ufo.join("glyphs")).unwrap();
        fs::create_dir_all(ufo.join("images")).unwrap();
        fs::write(ufo.join("metainfo.plist"), "<plist/>").unwrap();
        fs::write(ufo.join("glyphs/contents.plist"), "<plist/>").unwrap();
        fs::write(ufo.join("glyphs/a.glif"), "<glyph/>").unwrap();
        fs::write(ufo.join("images/x.png"), [0u8, 159, 146, 150]).unwrap();
        let read = read_ufo(&ufo).unwrap();
        assert_eq!(read["name"], "Tide");
        let mut names: Vec<&String> = read["files"].as_object().unwrap().keys().collect();
        names.sort();
        assert_eq!(names, ["glyphs/a.glif", "glyphs/contents.plist", "metainfo.plist"]);
        assert!(read_ufo(&dir).is_err(), "a folder with no metainfo.plist is not a UFO");
        let _ = fs::remove_dir_all(&dir);
    }
}
