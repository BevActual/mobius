//! What a new file came to, in a few words: "It has 4 slides." A model that was asked for five can then see for itself
//! that one is missing; a small one now and then says "5 slides" of the four it wrote. Said once, of a file that was not
//! there before, and only of what people count. With it goes what keeps it from being found: a file outside any folder
//! of its app, which the app does not list, and one named "board" or "form" after what it is.

use super::Changed;
use super::looked::{list, n};
use serde_json::Value;

/// What to add to the answer of the tool that made a new file; nothing when it changed one that was there.
pub fn said(c: &Changed) -> String {
    if c.before.is_some() {
        return String::new();
    }
    let told: Vec<String> = count(c.path, c.now).map(|what| format!("It has {what}.")).into_iter().chain(lost(c.path).or_else(|| astray(c.path, c.now)).or_else(|| in_place(c.path))).collect();
    if told.is_empty() { String::new() } else { format!("\n\n{}", told.join(" ")) }
}

/// Why the person would not find a new file: every app lists `<its folder>/<folder>/<name>`, and a file's name is its title.
fn lost(path: &str) -> Option<String> {
    let (folder, inner) = path.split_once('/')?;
    let (card, thing) = mobius_apps::cards().iter().flat_map(|c| c.things.iter().map(move |t| (c, t))).find(|(_, t)| t.folder == folder && t.page && !t.is_folder && t.tells == "path")?;
    // Finance and Health keep books and logs of their own, and a PDF is not written by Mobius.
    if matches!(folder, "money" | "health" | "pdf") || !thing.ends.iter().any(|e| inner.ends_with(e.as_str())) || inner.contains(" files/") {
        return None;
    }
    let moved = |to: &str| format!("Move it with files.move: {{\"folder\": \"{folder}\", \"moves\": [{{\"from\": \"{inner}\", \"to\": \"{to}\"}}]}}.");
    let Some((inside, file)) = inner.split_once('/') else {
        return Some(format!("{} does not show it there: it lists only what is in a folder. {}", card.name, moved(&format!("{}/{inner}", card.name))));
    };
    if let Some((_, file)) = file.rsplit_once('/') {
        return Some(format!("{} does not show it there: it is too deep, and the app lists {folder}/<folder>/<name>. {}", card.name, moved(&format!("{inside}/{file}"))));
    }
    let stem = file.rsplit_once('.').map_or(file, |(s, _)| s);
    let plain = |s: &str| s.to_lowercase().replace([' ', '-', '_'], "");
    let after_its_kind = [&thing.one, &thing.label, &card.name].iter().any(|k| plain(k) == plain(stem)) && plain(inside) != plain(stem);
    let end = file.rsplit_once('.').map_or("json", |(_, e)| e);
    (after_its_kind && !file.ends_with(".md")).then(|| format!("Its title is the file's name, so the person sees it as \"{stem}\". Unless that is what they called it, give it its name. {}", moved(&format!("{inside}/{inside}.{end}"))))
}

/// A file its app shows where it is: a small model went on to move a right deck of cards to where none is shown.
fn in_place(path: &str) -> Option<String> {
    let (card, _) = mobius_apps::cards().iter().flat_map(|c| c.things.iter().map(move |t| (c, t))).find(|(_, t)| t.holds(path) && t.page && !t.is_folder && t.tells == "path" && t.ends.iter().any(|e| path.ends_with(e.as_str())))?;
    ((path.ends_with(".json") || path.ends_with(".ipynb")) && !path.contains(" files/") && !["money", "health"].iter().any(|f| path.starts_with(f))).then(|| format!("It is where {} shows it: leave it there.", card.name))
}

/// The lists that tell an app's file by what is in it.
const TOLD_BY: [(&str, &str); 9] = [("cards", "cards"), ("questions", "forms"), ("wires", "circuits"), ("walls", "rooms"), ("tracks", "studio"), ("items", "boards"), ("frames", "designs"), ("shapes", "cad"), ("objects", "scene")];

/// What to say of an app's file written somewhere else: ten right flashcards in `docs/Spanish/` are in no deck.
fn astray(path: &str, text: &str) -> Option<String> {
    let folder = path.split('/').next()?;
    let apps = || mobius_apps::things().filter(|t| t.page && !t.is_folder);
    // Code keeps files of any kind, and an app's own folder has been looked at.
    if path.ends_with(".md") && apps().any(|t| t.folder == folder && !t.ends.iter().any(|e| e == ".md")) && !path.contains(" files/") {
        let name = path.rsplit('/').next()?;
        return Some(format!("No app shows a page there. A note goes in notes/<notebook>/{name}, a document in docs/<folder>/{name}: write it there and delete this one."));
    }
    if !path.ends_with(".json") || folder == "code" || apps().any(|t| t.folder == folder && t.ends.iter().any(|e| e == ".json")) || path.contains(" files/") {
        return None;
    }
    let file: Value = serde_json::from_str(text).ok()?;
    let (_, home) = TOLD_BY.iter().find(|(has, _)| file[*has].is_array())?;
    let card = mobius_apps::cards().iter().find(|c| c.things.iter().any(|t| t.folder == *home))?;
    let mut parts = path.rsplit('/');
    let name = parts.next()?;
    let inside = parts.next().filter(|p| *p != folder).unwrap_or(&card.name);
    Some(format!("It looks like one of {}'s files, and {} does not show it there: if it is, write it to {home}/{inside}/{name} and delete this one. Its name there is what the person called it.", card.name, card.name))
}

/// Where it says how a file of this app is written, for a model whose file came out wrong.
pub fn guide_for(path: &str) -> String {
    let folder = path.split('/').next().unwrap_or_default();
    mobius_apps::cards().iter().find(|c| c.guide_text.is_some() && c.things.iter().any(|t| t.folder == folder)).map(|c| format!("\n(How {} files are written: skills.read app:{}.)", c.name, c.id)).unwrap_or_default()
}

fn many(count: usize, one: &str) -> String {
    format!("{count} {one}{}", if count == 1 { "" } else { "s" })
}

fn count(path: &str, text: &str) -> Option<String> {
    let folder = path.split('/').next()?;
    if folder == "slides" && path.ends_with(".md") {
        let slides = mobius_workspace::look::slide_count(text);
        // Every slide written under the one before, with no line between them: all of it is on one slide.
        let run_on = slides == 1 && text.lines().filter(|l| l.starts_with("### ") || l.starts_with("## ")).count() > 2;
        return Some(many(slides, "slide") + if run_on { ": nothing parts them. Put a line with only --- between one slide and the next" } else { "" });
    }
    if !path.ends_with(".json") && !path.ends_with(".ipynb") {
        return None;
    }
    let file: Value = serde_json::from_str(text).ok()?;
    let of = |name: &str, one: &str| file[name].as_array().filter(|l| !l.is_empty()).map(|l| many(l.len(), one));
    let all = |parts: Vec<Option<String>>| Some(parts.into_iter().flatten().collect::<Vec<_>>().join(", ")).filter(|s| !s.is_empty());
    match folder {
        "cards" => of("cards", "card"),
        "forms" => Some(list(&file, "questions").iter().filter(|q| q["kind"] != "section").count()).filter(|c| *c > 0).map(|c| many(c, "question")),
        "notebooks" => of("cells", "cell"),
        "circuits" => all(vec![of("parts", "part"), of("wires", "wire")]),
        "publish" => of("pages", "page"),
        "boards" => {
            let kind = |kind: &str| list(&file, "items").iter().filter(|i| i["type"] == kind).count();
            all([("sticky", "sticky note"), ("shape", "shape"), ("text", "text"), ("arrow", "arrow")].iter().map(|(k, one)| Some(kind(k)).filter(|c| *c > 0).map(|c| many(c, one))).collect())
        }
        "studio" => all(vec![of("tracks", "track"), file["bars"].as_f64().map(|b| format!("{} bars", n(b)))]),
        "rooms" => {
            let areas = super::rooms::check::areas(&file);
            let openings = |kind: &str| list(&file, "openings").iter().filter(|o| o["kind"] == kind).count();
            let rooms = (!areas.is_empty()).then(|| format!("{} ({} m²)", many(areas.len(), "room"), areas.iter().map(|a| n(*a)).collect::<Vec<_>>().join(", ")));
            all(vec![rooms, Some(many(openings("door"), "door")), Some(many(openings("window"), "window"))])
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::{changed, example};

    #[test]
    fn a_new_file_is_counted_in_the_words_of_its_app() {
        assert_eq!(count("slides/Work/Q3.md", "<!-- theme: {} -->\n\n## One\n\n---\n\n## Two\n").unwrap(), "2 slides");
        assert!(count("slides/Work/Q3.md", "### One\n- a\n\n### Two\n- b\n\n### Three\n- c\n").unwrap().starts_with("1 slide: nothing parts them."));
        assert_eq!(count("cards/A/B.json", &example(include_str!("../../../../docs/agent/cards.md")).to_string()).unwrap(), "3 cards");
        assert_eq!(count("forms/A/B.json", &example(include_str!("../../../../docs/agent/forms.md")).to_string()).unwrap(), "5 questions");
        assert_eq!(count("circuits/A/B.json", &example(include_str!("../../../../docs/agent/circuits.md")).to_string()).unwrap(), "4 parts, 5 wires");
        let home = count("rooms/A/B.json", &example(include_str!("../../../../docs/agent/rooms.md")).to_string()).unwrap();
        assert!(home.starts_with("2 rooms (") && home.ends_with("2 doors, 1 window"), "{home}");
        assert_eq!(count("boards/A/B.json", r#"{"items":[{"type":"sticky"},{"type":"sticky"},{"type":"text"}]}"#).unwrap(), "2 sticky notes, 1 text");
        for (path, text) in [("notes/A/B.md", "# B"), ("cards/A/B.json", r#"{"cards":[]}"#), ("cards/A/B.json", "no"), ("designs/A/B.json", "{}")] {
            assert_eq!(count(path, text), None, "{path}");
        }
        for (path, part) in [("forms/Club.json", Some("\"to\": \"Forms/Club.json\"")), ("boards/Retro/board.json", Some("sees it as \"board\"")), ("boards/Retro/whiteboard.json", Some("\"to\": \"Retro/Retro.json\"")), ("boards/Retro/Retro.json", None), ("cards/Lesson 4/cards/Lesson 4.json", Some("\"to\": \"Lesson 4/Lesson 4.json\"")), ("docs/Plan.md", Some("Docs/Plan.md")), ("docs/Work/Document.md", None), ("money/Home.json", None), ("code/app/form.json", None), ("forms/A/B files/answers.csv", None)] {
            assert_eq!(lost(path).is_some(), part.is_some(), "{path}");
            assert!(part.is_none_or(|p| lost(path).unwrap().contains(p)), "{:?}", lost(path));
        }
        assert!(said(&changed("docs/Spanish/Lesson 4.json", None, r#"{"cards":[{}]}"#)).contains("write it to cards/Spanish/Lesson 4.json"));
        assert!(said(&changed("notebooks/Sales/Best month.md", None, "April")).contains("notes/<notebook>/Best month.md"));
        assert!(said(&changed("Club.json", None, r#"{"questions":[]}"#)).contains("forms/Forms/Club.json"));
        for (path, text) in [("code/app/cards.json", r#"{"cards":[]}"#), ("docs/A/data.json", r#"{"rows":[]}"#), ("docs/A/B.md", "# B"), ("docs/A/B files/x.json", r#"{"cards":[]}"#)] {
            assert_eq!(said(&changed(path, None, text)), "", "{path}");
        }
        assert_eq!(said(&changed("cards/A/B.json", Some("{}"), r#"{"cards":[{}]}"#)), "");
        assert_eq!(said(&changed("cards/A/B.json", None, r#"{"cards":[{}]}"#)), "\n\nIt has 1 card. It is where Cards shows it: leave it there.");
    }
}
