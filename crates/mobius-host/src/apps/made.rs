//! What a new file came to, in a few words: "It has 4 slides." A model that was asked for five can then see for itself
//! that one is missing; a small one now and then says "5 slides" of the four it wrote. Said once, of a file that was not
//! there before, and only of what people count.

use super::Changed;
use super::looked::{list, n};
use serde_json::Value;

/// What to add to the answer of the tool that made a new file; nothing when it changed one that was there.
pub fn said(c: &Changed) -> String {
    if c.before.is_some() {
        return String::new();
    }
    count(c.path, c.now).map(|what| format!("\n\nIt has {what}.")).unwrap_or_default()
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
        assert_eq!(said(&changed("cards/A/B.json", Some("{}"), r#"{"cards":[{}]}"#)), "");
        assert_eq!(said(&changed("cards/A/B.json", None, r#"{"cards":[{}]}"#)), "\n\nIt has 1 card.");
    }
}
