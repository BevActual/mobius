//! The center knows an app only by its card (docs/design/app-cards.md, step 4). It cannot use an app's code, as it depends
//! on none; this holds what it can still do, name one in a text. What is left is written here with its reason, and a
//! count may only go down.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
use std::{collections::BTreeMap, path::Path};

const LEFT: &[(&str, usize, &str)] = &[
    ("assistant/agent.rs", 6, "the modes of Mail, Docs and Sheets, with what each is told: to go to those apps"),
    ("assistant/hands.rs", 2, "calls named otherwise than the folder they work in: to come from the cards"),
    ("assistant/made.rs", 5, "the sign of a currency, not the app; and an address leaves out the ending of a list or a sheet: to come from the cards"),
    ("assistant/show.rs", 6, "what can be shown beside the work: a list, a day, a conversation, a page"),
    ("assistant/workspace_guide.rs", 1, "what a dashboard's tiles can show, told to the model"),
    ("making/shots.rs", 3, "a clip made by a model, whose tool Video has"),
    ("model/providers.rs", 2, "a kind of service that uses the web, not the app"),
    ("sound/hearing.rs", 1, "a song is played and then listened to"),
    ("sound/sound_local.rs", 5, "the Studio voice and a file of a model, not the apps"),
    ("spaces/apart.rs", 10, "names a thing by its list or its workbook where a tool gives no path"),
    ("spaces/projects.rs", 6, "what a space's things are called, and what its rules may never allow"),
    ("spaces/projects_tools.rs", 2, "a space's tools ask for the level of Tasks"),
    ("spaces/ways_tools.rs", 2, "tools that only look, though their level may change things"),
];

/// Ids that are everyday words of the code too. They count only with what comes after an app's name: "code/", "video.".
const EVERYDAY: &[&str] = &["code", "design", "messages", "music", "notes", "publish", "skills", "type", "video"];

fn files(dir: &Path, into: &mut Vec<std::path::PathBuf>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() { files(&path, into) } else if path.extension().is_some_and(|e| e == "rs") { into.push(path) }
    }
}

#[test]
fn the_center_names_no_app_but_where_it_is_written_down() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut all = Vec::new();
    files(&src, &mut all);
    let ids: Vec<&str> = mobius_apps::cards().iter().map(|c| c.id.as_str()).collect();
    let mut found: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for file in all {
        let name = file.strip_prefix(&src).unwrap().to_string_lossy().replace('\\', "/");
        let text = std::fs::read_to_string(&file).unwrap();
        for (i, line) in text.split("#[cfg(test)]").next().unwrap().lines().enumerate() {
            // "sheets", "sheets/" and "sheets.write" name the app; the word in a longer sentence is only told to the model.
            let named = ids.iter().any(|id| ["/", ".", "\""].iter().any(|end| (*end != "\"" || !EVERYDAY.contains(id)) && line.contains(&format!("\"{id}{end}"))));
            if named && !line.trim_start().starts_with("//") { found.entry(name.clone()).or_default().push(format!("{}: {}", i + 1, line.trim().chars().take(120).collect::<String>())); }
        }
    }
    let mut wrong = Vec::new();
    for (file, lines) in &found {
        let left = LEFT.iter().find(|(f, ..)| f == file).map_or(0, |(_, n, _)| *n);
        if lines.len() != left { wrong.push(format!("{file}: {} lines name an app, {left} written down\n  {}", lines.len(), lines.join("\n  "))); }
    }
    wrong.extend(LEFT.iter().filter(|(f, ..)| !found.contains_key(*f)).map(|(f, ..)| format!("{f} names none any more: take its line out")));
    assert!(wrong.is_empty(), "ask the app's card instead, or give the app the work. A lower count goes in the list:\n{}", wrong.join("\n"));
}
