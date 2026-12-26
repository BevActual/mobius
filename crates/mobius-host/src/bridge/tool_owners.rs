//! Every built-in tool has one owner: an app, or the center that every app shares (docs/design/app-cards.md, "Mobius's
//! tools"). A tool's kind is the part of its name before the dot.
use serde_json::Value;

/// Apps by their id, and the kinds of tools that are theirs.
const APPS: &[(&str, &[&str])] = &[
    ("browser", &["browser", "web"]),
    ("board", &[]),
    ("cad", &["cad"]),
    ("calendar", &["calendar"]),
    ("canvas", &["canvas"]),
    ("circuits", &["circuit"]),
    ("code", &["code", "terminal"]),
    ("contacts", &["contacts"]),
    ("database", &["db"]),
    ("design", &["design"]),
    ("docs", &["comments", "papers"]),
    ("files", &["drives"]),
    ("mail", &["mail"]),
    ("messages", &["messages"]),
    ("motion", &["motion"]),
    ("notes", &["notes"]),
    ("pdf", &["pdf"]),
    ("photo", &["photos"]),
    ("publish", &["publish"]),
    ("reader", &[]),
    ("scene", &["scene"]),
    ("sheets", &["sheets"]),
    ("studio", &["music", "studio", "audio"]),
    ("tasks", &["tasks"]),
    ("video", &["video"]),
];
/// What every app uses.
const CENTER: &[&str] = &["facts", "files", "images", "look", "memory", "projects", "schedules", "search", "settings", "show", "skills", "ways"];

/// Tools that reach a workspace's files and name no one app's folder, and why.
const NO_FOLDER: &[(&str, &str)] = &[
    ("files.list", "leaves out the folders of apps that are off (access::closed)"),
    ("files.search", "leaves out the folders of apps that are off or always ask (access::closed)"),
    ("search.everything", "as files.search"),
    ("ways.start", "makes the space's copies; each change to one names its file"),
    ("ways.compare", "reads only what was changed in the copies"),
    ("facts.calc", "works sums out and reads no file"),
    ("papers.add", "adds to the library of papers, which is no app's folder"),
];

fn kind(tool: &Value) -> &str {
    tool["name"].as_str().unwrap().split('.').next().unwrap()
}

#[test]
fn every_tool_has_one_owner() {
    let mut nobody: Vec<&str> = Vec::new();
    let tools: Vec<Value> = super::host_tools().collect();
    for tool in &tools {
        let owners = APPS.iter().filter(|(_, kinds)| kinds.contains(&kind(tool))).count() + usize::from(CENTER.contains(&kind(tool)));
        assert!(owners < 2, "{} has {owners} owners", tool["name"]);
        if owners == 0 { nobody.push(tool["name"].as_str().unwrap()); }
    }
    assert!(nobody.is_empty(), "say whose these are, an app's or the center's: {nobody:?}");
    let kinds: Vec<&str> = tools.iter().map(kind).collect();
    let gone: Vec<&&str> = APPS.iter().flat_map(|(_, k)| *k).chain(CENTER).filter(|k| !kinds.contains(k)).collect();
    assert!(gone.is_empty(), "no tool is of these kinds any more: {gone:?}");
}

/// The level set for an app is a rule on its folder, and a rule on a folder never matches a call that names nothing.
/// Until 0.1.48 circuit.check still read a circuit with Circuits off.
#[test]
fn a_tool_that_reaches_files_says_which_so_an_app_s_level_covers_it() {
    let silent: Vec<String> = super::host_tools()
        .filter(|t| t["capability"].as_str().is_some_and(|c| c.starts_with("files.")) && t["resource_arg"].is_null())
        .map(|t| t["name"].as_str().unwrap().to_owned())
        .filter(|n| !NO_FOLDER.iter().any(|(name, _)| name == n))
        .collect();
    assert!(silent.is_empty(), "give these a resource_arg, and a resource_folder if they are one app's: {silent:?}");
}
