//! Mobius showing something beside the person's work on purpose ("Show me today beside this"): a task list, a day of
//! the calendar, a mail conversation, a page of Notes or a document of Docs, as a piece (docs/design/pieces.md). It changes nothing, so each needs only
//! the reading capability of its app: the person's access level for that app decides it, as for reading it.
use serde_json::{Value, json};

pub const LIST: &str = "show.list";
pub const DAY: &str = "show.day";
pub const THREAD: &str = "show.thread";
pub const NOTE: &str = "show.note";
pub const DOC: &str = "show.doc";
/// Point at something on Mobius's own screen (a button, a tab, a heading) with a ring and a few words, changing nothing.
pub const POINT: &str = "show.point";

pub fn is_show_tool(name: &str) -> bool {
    matches!(name, LIST | DAY | THREAD | NOTE | DOC | POINT)
}

pub fn tool_descriptions() -> Vec<Value> {
    let tail = "It changes nothing and stays until the person puts it away. Use it when the person asks to see something beside what they are doing; to change it, use that app's own tools. It is not on their Desk and keeps no eye on anything: that is show.card.";
    vec![
        json!({ "name": LIST, "capability": "tasks.read",
            "description": format!("Show one task list beside the person's work, as a small live panel they can tick and add to. {tail}"),
            "input_schema": { "type": "object", "properties": { "list": { "type": "string", "description": "The list's name, as tasks.list gives it." } }, "required": ["list"] } }),
        json!({ "name": DAY, "capability": "calendar.read",
            "description": format!("Show one day of the calendar beside the person's work, as a small live panel. {tail}"),
            "input_schema": { "type": "object", "properties": { "date": { "type": "string", "description": "\"today\", or the day as YYYY-MM-DD." } }, "required": ["date"] } }),
        json!({ "name": THREAD, "capability": "mail.read",
            "description": format!("Show one mail conversation beside the person's work, as a small live panel they can reply from. {tail}"),
            "input_schema": { "type": "object", "properties": { "id": { "type": "string", "description": "The message's id, as mail.list gives it." } }, "required": ["id"] } }),
        json!({ "name": NOTE, "capability": "notes.read",
            "description": format!("Show one page of the person's notes beside their work, as a small live panel they can read and add a line to. {tail}"),
            "input_schema": { "type": "object", "properties": { "path": { "type": "string", "description": "The page's path, as notes.search gives it (notes/<notebook>/<page>.md)." } }, "required": ["path"] } }),
        // Docs has no reading tool of its own: reading a document is files.read on docs/, so showing one is too.
        json!({ "name": DOC, "capability": "files.read", "resource_arg": "path", "names": [],
            "description": format!("Show one document from Docs beside the person's work, as a small live panel to read. {tail}"),
            "input_schema": { "type": "object", "properties": { "path": { "type": "string", "description": "The document's path in the workspace: docs/<folder>/<document>.md." } }, "required": ["path"] } }),
        // Pointing reads and changes nothing, so it is always allowed (access.rs).
        json!({ "name": POINT, "capability": "show.point",
            "description": "Point something out to the person on Mobius's screen: a ring round the button, tab, field or heading with that name, and a few words beside it, for a few seconds. Use it to answer \"where is …\" or to show what you mean (\"Export is here\"), not to act. It changes nothing.",
            "input_schema": { "type": "object", "properties": {
                "what": { "type": "string", "description": "The thing's name as it shows on the screen: a button's or tab's words, a field's label, a heading." },
                "label": { "type": "string", "description": "A few words shown beside it." } }, "required": ["what"] } }),
    ]
}

/// A day as the piece names it: "today", or a real date written YYYY-MM-DD.
pub fn day(date: &str) -> Option<String> {
    let date = date.trim();
    if date.eq_ignore_ascii_case("today") {
        return Some("today".into());
    }
    chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").ok().map(|d| d.format("%Y-%m-%d").to_string())
}

/// A page as Notes names it: its path inside `notes/`, from the path the agent was given (with or without `notes/`).
pub fn note_path(path: &str) -> Option<String> {
    let path = path.trim().replace('\\', "/");
    let path = path.trim_start_matches("./").trim_start_matches('/');
    let inside = path.strip_prefix("notes/").unwrap_or(path);
    (inside.ends_with(".md") && inside.contains('/') && !inside.split('/').any(|part| part.is_empty() || part == "..")).then(|| inside.to_owned())
}

/// A document as Docs names it: its path inside `docs/`. The `docs/` is needed, as it is what the access level reads.
pub fn doc_path(path: &str) -> Option<String> {
    let path = path.trim().replace('\\', "/");
    let inside = path.trim_start_matches("./").strip_prefix("docs/")?;
    (inside.ends_with(".md") && inside.contains('/') && !inside.split('/').any(|part| part.is_empty() || part == "..")).then(|| inside.to_owned())
}

/// A page's title: its first `# ` heading, else its file's name.
pub fn note_title(path: &str, content: &str) -> String {
    content.lines().find_map(|l| l.strip_prefix("# ")).map(str::trim).filter(|t| !t.is_empty()).map_or_else(|| path.rsplit('/').next().unwrap_or(path).trim_end_matches(".md").to_owned(), str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_day_is_today_or_a_real_date() {
        assert_eq!(day("Today").as_deref(), Some("today"));
        assert_eq!(day(" 2026-11-28 ").as_deref(), Some("2026-11-28"));
        assert_eq!(day("2026-02-30"), None);
        assert_eq!(day("tomorrow"), None);
        assert!(tool_descriptions().iter().all(|t| is_show_tool(t["name"].as_str().unwrap())));
    }

    #[test]
    fn a_note_is_a_page_inside_notes_with_its_title() {
        assert_eq!(note_path("notes/Personal/Groceries.md").as_deref(), Some("Personal/Groceries.md"));
        assert_eq!(note_path(" Personal/Groceries.md ").as_deref(), Some("Personal/Groceries.md"));
        assert_eq!(note_path("notes/../secrets.md"), None);
        assert_eq!(note_path("Groceries.md"), None);
        assert_eq!(note_path("notes/Personal/Groceries.txt"), None);
        assert_eq!(note_title("Personal/Groceries.md", "---\nx: 1\n---\n# Shopping\n\n- milk\n"), "Shopping");
        assert_eq!(note_title("Personal/Groceries.md", "- milk\n"), "Groceries");
    }

    #[test]
    fn a_document_is_inside_docs() {
        assert_eq!(doc_path("docs/Work/Offsite brief.md").as_deref(), Some("Work/Offsite brief.md"));
        assert_eq!(doc_path("Work/Offsite brief.md"), None, "without docs/ the access level could not read it");
        assert_eq!(doc_path("docs/../notes/x.md"), None);
        assert_eq!(doc_path("docs/Brief.md"), None);
        assert_eq!(doc_path("docs/Work/Brief.txt"), None);
    }
}
