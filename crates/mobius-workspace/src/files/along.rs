//! What belongs to a file goes where the file goes. Apps keep some things beside a file, under its name: a photo's edits
//! and copies, a page's pictures, comments and earlier versions, a database's choices, links and views. A file renamed or
//! moved by its path (in Files, or by Mobius) takes them with it, as its own app does. And a workbook stays where
//! Sheets finds it.
use super::*;
use mobius_apps::Thing;

fn thing_at(path: &str) -> Option<(&'static Thing, &str)> {
    mobius_apps::things().find_map(|t| Some((t, path.strip_prefix(t.folder.as_str())?.strip_prefix('/')?)))
}

fn ends<'a>(thing: &Thing, name: &'a str) -> Option<&'a str> {
    let low = name.to_lowercase();
    thing.ends.iter().find(|e| low.ends_with(e.as_str())).and_then(|e| name.get(..name.len() - e.len())).filter(|stem| !stem.is_empty())
}

/// Whether a file is only kept beside another by its app, and so nothing to list or open by itself.
pub(super) fn is_beside(path: &str) -> bool {
    thing_at(path).is_some_and(|(t, inner)| t.beside.iter().any(|end| inner.ends_with(end.as_str())))
}

/// Whether two names that differ in capitals alone name one thing, as on Windows and most Macs: then `to` is not taken.
pub fn same_thing(from: &Path, to: &Path) -> bool {
    if from == to || from.to_string_lossy().to_lowercase() != to.to_string_lossy().to_lowercase() {
        return from == to;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        matches!((fs::symlink_metadata(from), fs::symlink_metadata(to)), (Ok(a), Ok(b)) if a.dev() == b.dev() && a.ino() == b.ino())
    }
    #[cfg(not(unix))]
    matches!((fs::canonicalize(from), fs::canonicalize(to)), (Ok(a), Ok(b)) if a == b)
}

/// Whether what was at `from` is at `to` now, by the name it has there: with only its capitals changed, both find it.
pub fn has_gone(from: &Path, to: &Path) -> bool {
    let named = |path: &Path| path.parent().and_then(|dir| fs::read_dir(dir).ok()).is_some_and(|all| all.flatten().any(|e| Some(e.file_name().as_os_str()) == path.file_name()));
    to.exists() && (!from.exists() || (same_thing(from, to) && named(to)))
}

/// Moves what is there to where nothing is, and what a folder holds into a folder already there; what can't move stays,
/// as the file itself has gone already.
fn take(from: &Path, to: &Path) {
    let same = same_thing(from, to);
    if from.is_dir() && to.is_dir() && !same {
        for inner in fs::read_dir(from).into_iter().flatten().flatten() {
            take(&inner.path(), &to.join(inner.file_name()));
        }
        let _ = fs::remove_dir(from);
        return;
    }
    if from.exists() && from != to && (same || !to.exists()) && to.parent().is_none_or(|p| fs::create_dir_all(p).is_ok()) {
        let _ = move_soon(from, to);
    }
}

/// Where an app's new file goes whose name only says what it is: `boards/Retro/board.json` is the board Retro, and the
/// person would see it as "board". A folder that says no more than that itself (`boards/Boards`) gives no name.
pub(super) fn after_its_folder(path: &str) -> Option<String> {
    let (root, inner) = path.split_once('/')?;
    let (folder, file) = inner.split_once('/').filter(|(_, file)| !file.contains('/'))?;
    let (stem, end) = file.rsplit_once('.').filter(|(_, end)| ["json", "ipynb"].contains(end))?;
    let (card, thing) = mobius_apps::cards().iter().flat_map(|c| c.things.iter().map(move |t| (c, t))).find(|(_, t)| t.folder == root && t.page && !t.is_folder && t.tells == "path")?;
    let plain = |s: &str| s.to_lowercase().replace([' ', '-', '_'], "");
    let says_its_kind = |s: &str| [&thing.one, &thing.many, &thing.label, &card.name, &thing.folder].iter().any(|k| plain(k) == plain(s));
    (!matches!(root, "money" | "health") && !folder.ends_with(" files") && says_its_kind(stem) && !says_its_kind(folder)).then(|| format!("{root}/{folder}/{folder}.{end}"))
}

/// The moves with a file's own name added where `to` names only the folder it goes into: one that is there, or one that
/// several are to go into. Told that something was already at Receipts, a small model said the receipts had been moved.
pub(super) fn into_folders(dir: &Path, moves: &[Value]) -> Vec<Value> {
    let part = |m: &Value, k: &str| m.get(k).and_then(Value::as_str).unwrap_or("").trim_matches('/').to_owned();
    moves.iter().map(|m| {
        let (from, to) = (part(m, "from"), part(m, "to"));
        let (source, target) = (dir.join(&from), dir.join(&to));
        let shared = moves.iter().filter(|o| part(o, "to") == to).count() > 1 && source.is_file() && source.extension().is_some() && target.extension().is_none();
        let folder = !to.is_empty() && !target.is_file() && (target.is_dir() || shared) && !same_thing(&source, &target) && !target.starts_with(&source);
        match from.rsplit('/').next() {
            Some(name) if folder && !name.is_empty() => json!({ "from": from, "to": format!("{to}/{name}") }),
            _ => m.clone(),
        }
    }).collect()
}

/// Why Mobius may not move a file there: an app that shows it now would not any more, or the path was written from the
/// workspace while moves are inside `folder`. A small model that had put a song in its place went on moving it, one
/// folder deeper each time. Out of the apps' folders, and by the person, anything may be moved.
pub(super) fn leaves_its_app(folder: &str, to: &str, from_rel: &str, to_rel: &str) -> Option<String> {
    // The app that shows a file at this path: one file a thing, in a folder of the app.
    let shown = |path: &str| thing_at(path).filter(|(t, inner)| t.page && !t.is_folder && inner.split('/').count() == 2 && !inner.contains(" files/") && ends(t, inner).is_some()).map(|(t, _)| t);
    let data = |path: &str| [".json", ".ipynb"].iter().any(|e| path.to_lowercase().ends_with(e));
    let to = to.trim_matches('/');
    if !folder.is_empty() && data(to) && let Some(thing) = shown(to) && shown(to_rel).is_none() {
        return Some(format!("Nothing was moved: to is a path inside {folder}, so this would go to {to_rel}. If it should go to {to}, leave folder empty and give both paths from the workspace: {{\"folder\": \"\", \"moves\": [{{\"from\": \"{from_rel}\", \"to\": \"{to}\"}}]}}. If {} shows it already, leave it where it is.", thing.label));
    }
    let thing = shown(from_rel).filter(|_| data(from_rel))?;
    let (new, _) = thing_at(to_rel)?;
    (shown(to_rel).is_none_or(|t| t.folder != thing.folder) && (new.folder == thing.folder || new.page)).then(|| format!("Nothing was moved: {from_rel} is where its app shows it, and at {to_rel} nothing would. A file there is {}/<folder>/<name>. Leave it where it is, or give it another name or folder of that shape.", thing.folder))
}

/// Why a workbook may not go to `to`: Sheets would not find it in a folder there. None when it may, or was in one before.
pub(super) fn out_of_reach(source: &Path, from: &str, to: &str) -> Option<String> {
    let (thing, inner) = thing_at(to)?;
    let holds = |dir: &Path| fs::read_dir(dir).into_iter().flatten().flatten().any(|e| e.file_type().is_ok_and(|t| t.is_file()) && ends(thing, &e.file_name().to_string_lossy()).is_some());
    let depth = |inner: &str| inner.split('/').count();
    // A workbook is a folder of sheets in `sheets`.
    if thing.folder != "sheets" || !source.is_dir() || !holds(source) {
        return None;
    }
    let was_deep = thing_at(from).is_some_and(|(t, i)| t.folder == thing.folder && depth(i) > 1);
    (depth(inner) > 1 && !was_deep).then(|| "Sheets keeps its workbooks side by side, so one can't go in a folder there. Nothing was moved.".to_owned())
}

/// A page's words with its links to its own pictures following it from one name to another.
fn links_follow(words: &str, stem: &str, new_stem: &str) -> String {
    let (a, b) = (crate::notes::files_folder_name(stem), crate::notes::files_folder_name(new_stem));
    let mut said = words.to_owned();
    for (a, b) in [(a.replace(' ', "%20"), b.replace(' ', "%20")), (a, b)] {
        for before in ["](", "](<", "\"", "src='"] {
            said = said.replace(&format!("{before}{a}/"), &format!("{before}{b}/"));
        }
    }
    said
}

/// The folder a page keeps its own pictures in, ending in a slash.
pub fn pictures_of(page: &str) -> Option<String> {
    let (thing, inner) = thing_at(page).filter(|(t, _)| t.page)?;
    let (book, stem) = ends(thing, inner)?.split_once('/')?;
    Some(format!("{}/{book}/{}/", thing.folder, crate::notes::files_folder_name(stem)))
}

/// Whether the file at `path` is kept by its app for the one at `main`: a page's pictures and comments, a photo's edits,
/// what a database keeps beside it.
pub fn belongs(main: &str, path: &str) -> bool {
    let Some((thing, inner)) = thing_at(main) else { return false };
    if main == path || !path.starts_with(&format!("{}/", thing.folder)) {
        return false;
    }
    if thing.folder == crate::photos::FOLDER {
        let copy = path.strip_prefix(main).and_then(|rest| rest.strip_suffix(".edits.json"));
        // What its edits lay over it is in the album's own folder, for all its photos.
        let layers = main.rsplit_once('/').map(|(album, _)| format!("{album}/{}/", crate::photos::LAYERS));
        return copy.is_some_and(|c| c.is_empty() || c.starts_with('~')) || layers.is_some_and(|l| path.starts_with(&l));
    }
    let Some(stem) = ends(thing, inner) else { return false };
    if thing.beside.iter().any(|end| path == format!("{}/{stem}{end}", thing.folder)) {
        return true;
    }
    let (true, Some((book, stem))) = (thing.page, stem.split_once('/')) else { return false };
    pictures_of(main).is_some_and(|folder| path.starts_with(&folder)) || path == format!("{}/{book}/.comments/{stem}.json", thing.folder) || path == format!("{}/.comments/{book}/{stem}.json", thing.folder)
}

/// Whether a file that went from `from` to `to` did only that: the same words, but for a page's links to its pictures.
pub fn only_moved(from: &str, to: &str, was: &str, left: &str) -> bool {
    let stem = |path: &str| thing_at(path).filter(|(t, _)| t.page).and_then(|(t, inner)| ends(t, inner)?.split_once('/').map(|(_, stem)| stem.to_owned()));
    was == left || matches!((stem(from), stem(to)), (Some(a), Some(b)) if links_follow(was, &a, &b) == left)
}

/// Why a page's own folder of pictures may not go elsewhere by itself: the page finds them by its name.
pub(super) fn is_a_pages(root: &Path, from: &str) -> Option<String> {
    let (thing, inner) = thing_at(from).filter(|(t, _)| t.page)?;
    let (book, name) = inner.split_once('/').filter(|(_, name)| !name.contains('/'))?;
    let base = root.join(&thing.folder).join(book);
    if !base.join(name).is_dir() {
        return None;
    }
    let page = fs::read_dir(&base).ok()?.flatten().find_map(|e| ends(thing, &e.file_name().to_string_lossy()).filter(|stem| crate::notes::files_folder_name(stem) == name && e.path().is_file()).map(str::to_owned))?;
    Some(format!("This folder holds what is on the page “{page}”, which finds it by its name. Rename or move the page, and the folder goes along. Nothing was moved."))
}

/// The file that was at `from` is at `to` now, both in the workspace at `root`: what belongs to it follows. Between two
/// apps, or out of them, nothing does: it is no longer that app's, and is whole again when it comes back.
pub(super) fn bring_along(root: &Path, from: &str, to: &str) {
    let (Some((thing, was)), Some((other, now))) = (thing_at(from), thing_at(to)) else { return };
    if thing.folder != other.folder {
        return;
    }
    if root.join(to).is_dir() {
        // A whole notebook: what is kept of its pages outside it is under its name too.
        for side in [".versions", ".comments"].iter().filter(|_| thing.page && !was.contains('/') && !now.contains('/')) {
            let base = root.join(&thing.folder).join(side);
            take(&base.join(was), &base.join(now));
        }
        return;
    }
    if thing.folder == crate::photos::FOLDER {
        if let Err(e) = crate::photos::edits_along(&root.join(from), &root.join(to)) {
            eprintln!("[mobius] the edits of {from} did not all follow it: {e}");
        }
        return;
    }
    let (Some(was), Some(now)) = (ends(thing, was), ends(thing, now)) else { return };
    let base = root.join(&thing.folder);
    for end in &thing.beside {
        take(&base.join(format!("{was}{end}")), &base.join(format!("{now}{end}")));
    }
    let (true, Some((book, stem)), Some((new_book, new_stem))) = (thing.page, was.split_once('/'), now.split_once('/')) else { return };
    let files = crate::notes::files_folder_name;
    take(&base.join(book).join(files(stem)), &base.join(new_book).join(files(new_stem)));
    take(&base.join(book).join(".comments").join(format!("{stem}.json")), &base.join(new_book).join(".comments").join(format!("{new_stem}.json")));
    take(&base.join(".comments").join(book).join(format!("{stem}.json")), &base.join(new_book).join(".comments").join(format!("{new_stem}.json")));
    take(&base.join(".versions").join(book).join(stem), &base.join(".versions").join(new_book).join(new_stem));
    // The page names its pictures by their folder, which has the page's name.
    if stem != new_stem && base.join(new_book).join(files(new_stem)).is_dir() && let Ok(words) = fs::read_to_string(root.join(to)) {
        let said = links_follow(&words, stem, new_stem);
        if said != words {
            let _ = mobius_save::whole(root.join(to), said);
        }
    }
}

impl Workspace {
    /// What was at `from` is at `to` now, moved back by a Discard or an Undo: what belongs to it goes back with it.
    pub fn brought_back(&self, from: &str, to: &str) {
        if let Ok(root) = self.real_root() {
            bring_along(&root, from, to);
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    fn workspace(files: &[(&str, &str)]) -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        for (path, words) in files {
            let file = dir.path().join("w").join(path);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, words).unwrap();
        }
        let ws = Workspace::new(dir.path().join("w"), dir.path().join("c"));
        (dir, ws)
    }

    #[test]
    fn a_renamed_photo_keeps_its_edits_and_copies() {
        let (dir, ws) = workspace(&[("photos/Boat/a.png", "p"), ("photos/Boat/a.png.edits.json", "{\"rating\":4}"), ("photos/Boat/a.png~2.edits.json", "{}"), ("photos/Boat/ab.png.edits.json", "{\"rating\":1}")]);
        let said = |p: &str| fs::read_to_string(dir.path().join("w").join(p)).unwrap_or_default();
        ws.rename("photos/Boat/a.png", "b.png").unwrap();
        assert_eq!((said("photos/Boat/b.png.edits.json"), said("photos/Boat/b.png~2.edits.json"), said("photos/Boat/a.png.edits.json")), ("{\"rating\":4}".into(), "{}".into(), String::new()));
        // Moved by Mobius to another album, and one with a name whose edits were left behind before: those become a copy.
        fs::write(dir.path().join("w/photos/Boat/ab.png"), "q").unwrap();
        fs::create_dir_all(dir.path().join("w/photos/Sea")).unwrap();
        fs::write(dir.path().join("w/photos/Sea/c.png.edits.json"), "{\"rating\":5}").unwrap();
        ws.run("files.move", &json!({ "folder": "photos", "moves": [{ "from": "Boat/b.png", "to": "Sea/c.png" }] })).unwrap();
        assert_eq!(said("photos/Sea/c.png.edits.json"), "{\"rating\":4}");
        assert_eq!((said("photos/Sea/c.png~2.edits.json"), said("photos/Sea/c.png~3.edits.json")), ("{}".into(), "{\"rating\":5}".into()));
        assert_eq!(said("photos/Boat/ab.png.edits.json"), "{\"rating\":1}");
    }

    #[test]
    fn what_lies_beside_a_file_is_not_listed_by_itself() {
        let (_dir, ws) = workspace(&[("photos/Boat/a.png", "p"), ("photos/Boat/a.png.edits.json", "{}"), ("photos/Boat/b.png", "p"), ("photos/Boat/gone.png.edits.json", "{}"), ("databases/Shop.sqlite", "s"), ("databases/Shop.choices.json", "{}"), ("Papers/a.edits.json", "{}")]);
        let names = |v: Value| v["entries"].as_array().unwrap().iter().map(|e| (e["name"].as_str().or(e["path"].as_str()).unwrap().to_owned(), e["edited"] == true)).collect::<Vec<_>>();
        assert_eq!(names(ws.browse("photos/Boat").unwrap()), [("a.png".to_owned(), true), ("b.png".to_owned(), false)]);
        assert_eq!(names(ws.browse("databases").unwrap()).len(), 1);
        assert_eq!(names(ws.browse("Papers").unwrap()).len(), 1);
        assert_eq!(ws.browse("photos").unwrap()["entries"][0]["items"], 2);
        assert_eq!(ws.find_named("edits", 20).unwrap()["entries"].as_array().unwrap().len(), 1);
        assert_eq!(ws.recent(20).unwrap()["entries"].as_array().unwrap().len(), 4);
    }

    #[test]
    fn a_renamed_page_keeps_its_pictures_comments_and_versions() {
        let (dir, ws) = workspace(&[("notes/Work/My trip.md", "![x](My%20trip%20files/a.png) and My trip files/ as words\n"), ("notes/Work/My trip files/a.png", "p"), ("notes/Work/.comments/My trip.json", "[1]"), ("notes/.versions/Work/My trip/5.md", "old"), ("notes/Home/B.md", "")]);
        let said = |p: &str| fs::read_to_string(dir.path().join("w").join(p)).unwrap_or_default();
        ws.rename("notes/Work/My trip.md", "Sail.md").unwrap();
        ws.move_to("notes/Work/Sail.md", "notes/Home").unwrap();
        assert_eq!(said("notes/Home/Sail.md"), "![x](Sail%20files/a.png) and My trip files/ as words\n");
        assert_eq!((said("notes/Home/Sail files/a.png"), said("notes/Home/.comments/Sail.json"), said("notes/.versions/Home/Sail/5.md")), ("p".into(), "[1]".into(), "old".into()));
    }

    /// On Windows and most Macs both names find the file; this must hold there and where they are two.
    #[test]
    fn new_capitals_alone_take_everything_along() {
        let (dir, ws) = workspace(&[("photos/Boat/a cap.png", "p"), ("photos/Boat/a cap.png.edits.json", "{\"rating\":4}"), ("photos/Boat/a cap.png~2.edits.json", "{}"), ("notes/Work/trip.md", "![x](trip%20files/a.png)\n"), ("notes/Work/trip files/a.png", "p"), ("notes/Work/.comments/trip.json", "[1]"), ("notes/.versions/Work/trip/5.md", "old")]);
        let names = |p: &str| { let mut all: Vec<String> = fs::read_dir(dir.path().join("w").join(p)).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect(); all.sort(); all };
        ws.rename("photos/Boat/a cap.png", "A Cap.png").unwrap();
        assert_eq!(names("photos/Boat"), ["A Cap.png", "A Cap.png.edits.json", "A Cap.png~2.edits.json"]);
        ws.run("files.move", &json!({ "folder": "photos/Boat", "moves": [{ "from": "A Cap.png", "to": "A CAP.png" }] })).unwrap();
        assert_eq!(names("photos/Boat"), ["A CAP.png", "A CAP.png.edits.json", "A CAP.png~2.edits.json"]);
        ws.run("files.move", &json!({ "folder": "notes/Work", "moves": [{ "from": "trip.md", "to": "Trip.md" }] })).unwrap();
        assert_eq!((names("notes/Work"), names("notes/Work/.comments"), names("notes/.versions/Work")), (vec![".comments".into(), "Trip files".into(), "Trip.md".into()], vec!["Trip.json".into()], vec!["Trip".into()]));
        assert_eq!(fs::read_to_string(dir.path().join("w/notes/Work/Trip.md")).unwrap(), "![x](Trip%20files/a.png)\n");
        ws.rename("notes/Work", "WORK").unwrap();
        assert_eq!((names("notes"), names("notes/.versions")), (vec![".versions".into(), "WORK".into()], vec!["WORK".into()]));
        // The name it has already is still no move, and another file that differs in capitals is not written over.
        assert!(ws.run("files.move", &json!({ "folder": "notes/WORK", "moves": [{ "from": "Trip.md", "to": "Trip.md" }] })).is_err());
        fs::write(dir.path().join("w/notes/WORK/TRIP.md"), "two").unwrap();
        if names("notes/WORK").contains(&"Trip.md".to_owned()) && names("notes/WORK").contains(&"TRIP.md".to_owned()) {
            assert!(ws.rename("notes/WORK/Trip.md", "TRIP.md").is_err());
            assert!(ws.run("files.move", &json!({ "folder": "notes/WORK", "moves": [{ "from": "Trip.md", "to": "TRIP.md" }] })).is_err());
        }
    }

    #[test]
    fn a_renamed_notebook_keeps_its_pages_versions_and_comments() {
        let (dir, ws) = workspace(&[("notes/Work/Trip.md", "a"), ("notes/.versions/Work/Trip/5.md", "old"), ("notes/.comments/Work/Trip.json", "[1]"), ("notes/.versions/Works/B/5.md", "other")]);
        let there = |p: &str| dir.path().join("w/notes").join(p).exists();
        ws.rename("notes/Work", "Job").unwrap();
        assert!(there(".versions/Job/Trip/5.md") && there(".comments/Job/Trip.json") && !there(".versions/Work") && there(".versions/Works/B/5.md"));
        ws.run("files.move", &json!({ "folder": "notes", "moves": [{ "from": "Job", "to": "Home" }] })).unwrap();
        assert!(there(".versions/Home/Trip/5.md") && !there(".versions/Job"));
    }

    #[test]
    fn a_pages_pictures_go_only_with_the_page() {
        let (_dir, ws) = workspace(&[("notes/Work/Trip.md", "a"), ("notes/Work/Trip files/a.png", "p"), ("notes/Work/Gone files/a.png", "p"), ("notes/Home/B.md", ""), ("Papers/Trip.md", ""), ("Papers/Trip files/a.png", "")]);
        assert!(ws.rename("notes/Work/Trip files", "Pictures").unwrap_err().contains("“Trip”"));
        assert!(ws.move_to("notes/Work/Trip files", "notes/Home").is_err());
        assert!(ws.run("files.move", &json!({ "folder": "notes/Work", "moves": [{ "from": "Trip files", "to": "Pictures" }] })).is_err());
        // Together with its page it may, and one whose page is gone, or that is no page's, goes anywhere.
        ws.run("files.move", &json!({ "folder": "notes", "moves": [{ "from": "Work/Trip.md", "to": "Home/Trip.md" }, { "from": "Work/Trip files", "to": "Home/Trip files" }] })).unwrap();
        ws.rename("notes/Work/Gone files", "Pictures").unwrap();
        ws.rename("Papers/Trip files", "Pictures").unwrap();
    }

    #[test]
    fn a_renamed_database_keeps_what_is_beside_it() {
        let (dir, ws) = workspace(&[("databases/Shop.sqlite", "s"), ("databases/Shop.choices.json", "{}"), ("databases/Shop.sqlite-wal", "w")]);
        ws.rename("databases/Shop.sqlite", "Store.sqlite").unwrap();
        for f in ["Store.choices.json", "Store.sqlite-wal"] { assert!(dir.path().join("w/databases").join(f).is_file(), "{f}"); }
    }

    #[test]
    fn a_workbook_stays_where_sheets_finds_it() {
        let (dir, ws) = workspace(&[("sheets/Costs/Year.csv", "1"), ("sheets/Old/A.csv", "1"), ("sheets/Old/Deep/B.csv", "1"), ("sheets/Costs/More/x.txt", ""), ("Papers/P/Year.csv", "1")]);
        assert!(ws.move_to("sheets/Costs", "sheets/Old").unwrap_err().contains("side by side"));
        assert!(ws.move_to("Papers/P", "sheets/Old").is_err());
        assert!(ws.run("files.move", &json!({ "folder": "sheets", "moves": [{ "from": "Costs", "to": "2027/Costs" }] })).unwrap_err().contains("side by side"));
        assert!(!dir.path().join("w/sheets/2027").exists());
        // One already deeper may move about, and out of the app anything goes anywhere.
        ws.move_to("sheets/Old/Deep", "sheets/Costs/More").unwrap();
        ws.move_to("sheets/Costs", "Papers/P").unwrap();
    }
}
