//! Mobius trying something another way in a space (docs/design/both-ways.md): it starts a second copy of what the space
//! holds, changes that, and says how the two differ. Keeping one is the person's alone: there is no tool for it.
use serde_json::{Value, json};

pub const START: &str = "ways.start";
pub const SAY: &str = "ways.compare";

pub fn is_way_tool(name: &str) -> bool {
    name == START || name == SAY
}

/// What a way is called until Mobius names it, from the person's own words: "What if we move the build to March?" is
/// "To March", the day or name it ends on; "What if it moves a week later?" is its words. Words too long for the switch
/// give their end, or nothing of their own. Never one of `taken`.
pub fn name_from(text: &str, taken: &[&str]) -> String {
    let max = mobius_workspace::ways::MAX_NAME;
    let line = text.trim().lines().next().unwrap_or("").split_inclusive(['?', '!', '.']).next().unwrap_or("").trim_end_matches(['?', '!', '.', ' ', '\u{2026}']);
    let mut words: Vec<&str> = line.split_whitespace().collect();
    for start in [&["try", "it", "another", "way"][..], &["another", "way"], &["what", "if"], &["we"], &["i"]] {
        let bare = |w: &str| w.trim_matches([':', ',']).to_lowercase();
        if words.len() > start.len() && words.iter().zip(start).all(|(w, s)| bare(w) == *s) {
            words.drain(..start.len());
        }
    }
    let fits = |words: &[&str]| Some(words.join(" ")).filter(|t| !t.is_empty() && t.chars().count() <= max);
    let end = || words.iter().rposition(|w| matches!(w.to_lowercase().as_str(), "in" | "on" | "to" | "with" | "without" | "for")).filter(|at| at + 1 < words.len()).and_then(|at| fits(&words[at..]));
    let named = |end: &String| end.split_once(' ').is_some_and(|(_, rest)| rest.split(' ').count() <= 3 && rest.starts_with(|c: char| c.is_uppercase() || c.is_ascii_digit()));
    let name = end().filter(named).or_else(|| fits(&words)).or_else(end).unwrap_or_else(|| "Another way".to_owned());
    let mut letters = name.chars();
    let name: String = letters.next().into_iter().flat_map(char::to_uppercase).chain(letters).collect();
    let free = |name: &str| !taken.iter().any(|t| t.eq_ignore_ascii_case(name)) && name.chars().count() <= max;
    if free(&name) { name } else if free("Another way") { "Another way".to_owned() } else { "A third way".to_owned() }
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![
        json!({ "name": START, "capability": "files.read",
            "description": "Try something another way in the space this thread belongs to, without changing anything real: makes a second copy of the documents, notes, workbooks, decks, designs, whiteboards and task list the space holds, and lays its own changes over the calendar. Use it when the person asks what would happen if something about the work were different (\"what if we move the build to March?\", \"show me it with half the budget\"), not for a plain change they want made. After it, files.write, files.edit, sheets.write, design.edit, tasks.add, tasks.update, calendar.add and calendar.update in this thread change the copy, at the same paths and ids, and an email from mail.draft waits until this way is kept. Change everything the idea touches, then call ways.compare. Two such ways can be tried at once beside the real one. The person keeps one on the space's Home; you cannot.",
            "input_schema": { "type": "object", "properties": {
                "name": { "type": "string", "description": "What this way is called on a switch, one to three words: \"In March\", \"Half the budget\"." },
                "other": { "type": "string", "description": "What the real one is called beside it. \"As planned\" when left out." },
                "from": { "type": "string", "description": "To build on a way already being tried (\"March, but with half the crew\"): its name. Left out, it starts from how things really are." } },
                "required": ["name"] } }),
        json!({ "name": SAY, "capability": "files.read",
            "description": "After changing the copy made with ways.start: see what differs between the two ways, and put the few facts that decide between them on the person's screen. Give up to four facts, worked out from the files of both ways and never guessed.",
            "input_schema": { "type": "object", "properties": {
                "facts": { "type": "array", "description": "What decides between the two, most telling first.", "items": { "type": "object", "properties": {
                    "name": { "type": "string", "description": "One to three words: \"Cost\", \"Packs arrive\"." },
                    "planned": { "type": "string", "description": "Its value the way it really is, a few words: \"€4,200\"." },
                    "this": { "type": "string", "description": "Its value this way." } }, "required": ["name", "planned", "this"] } } } } }),
    ]
}

/// A tool that may not run while a chat is trying another way: it would change something real, or work outside what
/// the copy covers.
pub fn refused(tool: &str, may_change: bool) -> bool {
    let only_looks = matches!(tool, "sheets.analyze" | "sheets.chart" | "db.analyze" | "db.chart");
    !only_looks && (may_change || tool == "calendar.suggest" || mobius_mcp::hub::is_mcp_tool(tool) || crate::computer_use::computer::is_acting_tool(tool) || matches!(tool, "browser.act" | "browser.commit"))
}

#[cfg(test)]
mod tests {
    use super::name_from;

    #[test]
    fn a_way_is_named_from_what_was_asked() {
        for (asked, name) in [
            ("What if it moves a week later?", "It moves a week later"),
            ("What if we move the build to March?", "To March"),
            ("What if only two people came?", "Only two people came"),
            ("What if we move the whole build and the crew to March? And cheaper.", "To March"),
            ("Try it another way: the dinner moves to January 30", "To January 30"),
            ("What if everybody brought something of their own along", "Another way"),
            ("What if ", "What if"),
            ("", "Another way"),
        ] {
            assert_eq!(name_from(asked, &["As planned"]), name, "{asked}");
        }
        assert_eq!(name_from("What if in March?", &["In March", "As planned"]), "Another way");
        assert_eq!(name_from("another way", &["Another way", "As planned"]), "A third way");
    }
}
