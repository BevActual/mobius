//! Mobius trying something another way in a space (docs/design/both-ways.md): it starts a second copy of what the space
//! holds, changes that, and says how the two differ. Keeping one is the person's alone: there is no tool for it.
use serde_json::{Value, json};

pub const START: &str = "ways.start";
pub const SAY: &str = "ways.compare";

pub fn is_way_tool(name: &str) -> bool {
    name == START || name == SAY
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
    !only_looks && (may_change || tool == "calendar.suggest" || mobius_mcp::hub::is_mcp_tool(tool) || crate::computer_use::computer::is_acting_tool(tool) || matches!(tool, "browser.click" | "browser.type"))
}
