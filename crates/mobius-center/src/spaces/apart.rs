//! What a chat may read of other spaces (Andrew, 29 December 2026: "Only what I bring in"). A chat in one space reads a
//! thing kept in another only once the person attached it there, or asked something with it open. What is in no space, or in
//! the chat's own as well, stays readable, and a chat in no space reads as before. Held here and not told in the prompt.
use crate::spaces::projects::{Project, folder_of};
use serde_json::Value;
use std::{collections::BTreeMap, path::PathBuf, sync::Mutex};

/// Where a thing a space holds is in the workspace, from the reference that opens it: `placeOf` in the window's things.ts.
pub fn place_of(app: &str, reference: &str) -> Option<String> {
    let r: Value = serde_json::from_str(reference).ok()?;
    let t = mobius_apps::card(app)?.things.first()?;
    let name = r[t.tells.as_str()].as_str().filter(|w| !w.is_empty())?;
    let end = if t.is_folder || t.tells == "path" { "" } else { t.ends.first().map_or("", String::as_str) };
    Some(format!("{}/{name}{end}", t.folder))
}

/// The same for all that is one thing: small and capital letters alike, a file of a workbook, a code project or a film is
/// the whole of it, and what is kept beside one (a photo's edits) is that one. A database goes by its name.
pub fn key_of(path: &str) -> String {
    let path = path.trim().trim_matches('/').replace('\\', "/").to_lowercase();
    let Some(t) = mobius_apps::things().find(|t| t.holds(&path)) else { return path };
    if t.is_folder {
        return path.split('/').take(2).collect::<Vec<_>>().join("/");
    }
    let by_name = t.ends.iter().filter(|_| t.ends.len() > 1 && t.tells != "path");
    t.beside.iter().chain(by_name).find_map(|end| path.strip_suffix(end.as_str())).unwrap_or(&path).to_owned()
}

/// Everything a space has in the workspace: what it holds, its Tasks list, its folder and its memory page.
fn places(p: &Project) -> Vec<String> {
    let folder = folder_of(&p.name);
    p.items.iter().filter_map(|i| place_of(&i.app, &i.reference)).chain(p.list.iter().map(|l| format!("tasks/{l}.md")))
        .chain([format!("projects/{folder}"), format!("wiki/Projects/{folder}.md")])
        .map(|path| key_of(&path)).collect()
}

/// What other spaces have and a chat in `here` may not read, each with the name of a space that has it. What it may read
/// all the same is there with no name, so one page brought in from another space's folder is open and the rest is not.
pub fn elsewhere(spaces: &[Project], here: &str, brought: &[String]) -> BTreeMap<String, String> {
    let mut out: BTreeMap<String, String> = spaces.iter().filter(|p| p.id != here).flat_map(|p| places(p).into_iter().map(|key| (key, p.name.clone()))).collect();
    if !out.is_empty() {
        out.extend(spaces.iter().filter(|p| p.id == here).flat_map(places).chain(brought.iter().cloned()).map(|key| (key, String::new())));
    }
    out
}

/// Which arguments of a tool name a thing, each with what goes before it in its path.
pub fn named_by(tool: &Value) -> Vec<(String, String)> {
    let name = tool["name"].as_str().unwrap_or_default();
    let more: &[(&str, &str)] = match name {
        // These show the person their own page, or add to a list: they tell Mobius nothing of what is in it.
        "show.doc" | "tasks.add" => return Vec::new(),
        "tasks.list" => &[("list", "tasks/")],
        "circuit.case" => &[("path", "circuits/")],
        "look.picture" => &[("also", "")],
        "drives.write" => &[("from", "")],
        crate::sound::hearing::LISTEN => &[("path", "")],
        crate::sound::hearing::COMPARE => &[("folder", "")],
        _ if name.starts_with("code.") && !tool["input_schema"]["properties"]["project"].is_null() => &[("project", "code/")],
        _ => &[],
    };
    let before = match tool["capability"].as_str().and_then(|c| c.split('.').next()) {
        Some("files") => Some(tool["resource_folder"].as_str().unwrap_or_default()),
        Some("sheets") => Some("sheets/"),
        Some("tasks") => Some("tasks/"),
        Some("db") => Some("databases/"),
        _ => None,
    };
    let own = before.and_then(|b| Some((tool["resource_arg"].as_str()?, b)));
    own.into_iter().chain(more.iter().copied()).map(|(arg, before)| (arg.to_owned(), before.to_owned())).collect()
}

/// The space that has what an argument names, with the path it is at. A name can come without its folder or its ending.
pub fn space_of<'a>(closed: &'a mobius_workspace::files::Closed, before: &str, name: &str) -> Option<(&'a str, String)> {
    let path = mobius_core::core::tidy_path(name);
    let path = if path.to_lowercase().starts_with(before) { path } else { format!("{before}{path}") };
    let ends: &[&str] = if before.is_empty() { &[""] } else { &["", ".md", ".json", ".ora", ".pdf"] };
    ends.iter().find_map(|end| Some((closed.space_of(&key_of(&format!("{path}{end}")))?, path.clone())))
}

/// The workspace file or thing a message brought with it, from where the window says an attachment is from.
fn brought_by(item: &Value) -> Option<String> {
    let source = item["source"].as_str()?;
    if source == "tasks" {
        return Some(key_of(&format!("tasks/{}.md", item["title"].as_str()?.strip_prefix("Tasks: ")?)));
    }
    (source.contains('/') && !source.contains("://")).then(|| key_of(source))
}

/// The most chats and things remembered: the oldest chats go first.
const MOST_CHATS: usize = 500;
const MOST_THINGS: usize = 200;

/// What the person brought into each chat, kept, so that it holds for that chat for as long as it is there.
pub struct Brought {
    file: PathBuf,
    chats: Mutex<Vec<(String, Vec<String>)>>,
}

impl Brought {
    pub fn open(file: PathBuf) -> Brought {
        let chats = mobius_save::read_json(&file).unwrap_or_default();
        Brought { file, chats: Mutex::new(chats) }
    }

    fn chats(&self) -> std::sync::MutexGuard<'_, Vec<(String, Vec<String>)>> {
        self.chats.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The person sent a message: what went with it is brought in.
    pub fn sent(&self, conversation: &str, context: &Value) {
        let new: Vec<String> = context.as_array().into_iter().flatten().filter_map(brought_by).collect();
        let mut chats = self.chats();
        let mut mine = chats.iter().position(|(c, _)| c == conversation).map(|i| chats.remove(i).1).unwrap_or_default();
        let before = mine.len();
        for key in new {
            if !mine.contains(&key) { mine.push(key); }
        }
        let grew = mine.len() > before;
        let over = mine.len().saturating_sub(MOST_THINGS);
        mine.drain(..over);
        if !mine.is_empty() { chats.push((conversation.to_owned(), mine)); }
        let over = chats.len().saturating_sub(MOST_CHATS);
        chats.drain(..over);
        if grew && let Err(error) = mobius_save::json(&self.file, &*chats) {
            eprintln!("[spaces] what was brought into a chat was not kept: {error}");
        }
    }

    pub fn things_of(&self, conversation: &str) -> Vec<String> {
        self.chats().iter().find(|(c, _)| c == conversation).map(|(_, things)| things.clone()).unwrap_or_default()
    }

    /// What moved is still brought in, at its new place.
    pub fn moved(&self, from: &str, to: &str) {
        let (from, to) = (key_of(from), key_of(to));
        let mut any = false;
        let mut chats = self.chats();
        for key in chats.iter_mut().flat_map(|(_, things)| things) {
            if *key == from { *key = to.clone(); any = true; }
            else if let Some(rest) = key.strip_prefix(&format!("{from}/")) { *key = format!("{to}/{rest}"); any = true; }
        }
        if any { let _ = mobius_save::json(&self.file, &*chats); }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use serde_json::json;

    #[test]
    fn a_thing_is_the_same_wherever_it_is_kept() {
        let of = |app: &str, r: Value| place_of(app, &r.to_string());
        assert_eq!(of("docs", json!({ "app": "docs", "path": "Work/Plan.md" })).as_deref(), Some("docs/Work/Plan.md"));
        assert_eq!(of("sheets", json!({ "workbook": "Costs", "sheet": "Rent" })).as_deref(), Some("sheets/Costs"));
        assert_eq!(of("tasks", json!({ "list": "Boat" })).as_deref(), Some("tasks/Boat.md"));
        assert_eq!(of("design", json!({ "path": "App/Home.json" })).as_deref(), Some("designs/App/Home.json"));
        assert_eq!((of("browser", json!({ "url": "https://a.example" })), of("docs", json!({}))), (None, None));
        assert_eq!(key_of("sheets/Costs/Rent.csv"), key_of("Sheets/costs"));
        assert_eq!(key_of("docs\\Work\\Plan.md"), "docs/work/plan.md");
        assert_eq!((key_of("photos/Trip/a.jpg.edits.json"), key_of("databases/Boat.list.json"), key_of("code/site/src/a.ts")), ("photos/trip/a.jpg".into(), "databases/boat".into(), "code/site".into()));
    }

    #[test]
    fn what_was_brought_in_is_remembered_and_follows_a_move() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("brought.json");
        let b = Brought::open(file.clone());
        b.sent("c-1", &json!([{ "source": "docs/Work/Plan.md" }, { "source": "mail:7" }, { "source": "https://a.example/x" }, { "source": "tasks", "title": "Tasks: Boat" }]));
        assert_eq!(b.things_of("c-1"), ["docs/work/plan.md", "tasks/boat.md"]);
        assert!(b.things_of("c-2").is_empty());
        b.moved("docs/Work", "docs/Office");
        assert_eq!(Brought::open(file).things_of("c-1"), ["docs/office/plan.md", "tasks/boat.md"]);
    }
}
