//! Every built-in tool has one owner: an app, or the center that every app shares (docs/design/app-cards.md, "Mobius's
//! tools"). A tool's kind is the part of its name before the dot.
use serde_json::Value;

/// The app without a card that has tools of its own.
const NO_CARD: &[(&str, &[&str])] = &[("files", &["drives"])];
/// What every app uses.
const CENTER: &[&str] = &["facts", "files", "images", "look", "memory", "projects", "schedules", "search", "settings", "show", "skills", "watch", "ways"];

/// Tools that reach a workspace's files and name no one app's folder, and why.
const NO_FOLDER: &[(&str, &str)] = &[
    ("files.list", "leaves out the folders of apps that are off (access::closed)"),
    ("files.search", "leaves out the folders of apps that are off or always ask (access::closed)"),
    ("search.everything", "as files.search"),
    ("ways.start", "makes the space's copies; each change to one names its file"),
    ("ways.compare", "reads only what was changed in the copies"),
    ("facts.calc", "works sums out and reads no file"),
    ("health.foods", "looks in the food table that comes with Mobius, and reads nothing of the person's"),
    ("papers.add", "adds to the library of papers, which is no app's folder"),
];

/// Every app and its kinds: from its card, but for Files.
fn apps() -> Vec<(&'static str, Vec<&'static str>)> {
    let cards = mobius_apps::cards().iter().map(|c| (c.id.as_str(), c.mobius.iter().flat_map(|m| &m.tools.own).map(String::as_str).collect()));
    NO_CARD.iter().map(|(id, kinds)| (*id, kinds.to_vec())).chain(cards).collect()
}

fn kind(tool: &Value) -> &str {
    tool["name"].as_str().unwrap().split('.').next().unwrap()
}

#[test]
fn every_tool_has_one_owner() {
    let apps = apps();
    let mut nobody: Vec<&str> = Vec::new();
    let tools: Vec<Value> = super::host_tools().collect();
    for tool in &tools {
        let owners = apps.iter().filter(|(_, kinds)| kinds.contains(&kind(tool))).count() + usize::from(CENTER.contains(&kind(tool)));
        assert!(owners < 2, "{} has {owners} owners", tool["name"]);
        if owners == 0 { nobody.push(tool["name"].as_str().unwrap()); }
    }
    assert!(nobody.is_empty(), "say whose these are, an app's or the center's: {nobody:?}");
    let kinds: Vec<&str> = tools.iter().map(kind).collect();
    let gone: Vec<&&str> = apps.iter().flat_map(|(_, k)| k).chain(CENTER).filter(|k| !kinds.contains(k)).collect();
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

/// The computer's tools are not among those every chat is offered, and are run all the same once they are.
#[test]
fn a_tool_that_is_offered_can_be_run() {
    let offered = super::host_tools().chain(crate::computer_use::computer::tool_descriptions());
    let refused: Vec<String> = offered.map(|t| t["name"].as_str().unwrap().to_owned()).filter(|n| !super::is_host_tool(n)).collect();
    assert!(refused.is_empty(), "offered to the model, and unknown when it calls them: {refused:?}");
    assert!(super::is_host_tool("computer.look") && !super::is_host_tool("computer.nothing"));
}

/// Every tool that names a thing, by the arguments that do, each with the folder that goes before it. Taken down before
/// the tools said it themselves: what a chat may read of another space hangs on it (spaces/apart.rs), so one that falls
/// out would read there unasked. A new tool that reads or changes one thing gets a place here.
const NAMES_A_THING: &[(&str, &str)] = &[
    ("path:", "files.read search.similar files.write files.edit look.check facts.check files.read_document audio.analyze audio.picture audio.listen"),
    ("folder:", "files.rename files.move audio.compare"),
    ("list:tasks/", "tasks.list tasks.update"),
    ("album:photos/", "photos.edit"),
    ("picture:canvas/", "canvas.read canvas.add_layers"),
    ("design:designs/", "design.edit"),
    ("path: also:", "look.picture"),
    ("workbook:sheets/", "sheets.read sheets.write sheets.analyze sheets.chart"),
    ("project:code/", "code.test code.run code.preview code.search code.find code.commit code.push code.start"),
    ("database:databases/", "db.query db.column db.execute db.analyze db.chart"),
    ("page:", "comments.list comments.reply comments.resolve"),
    ("project:video/", "video.plan_film video.clips"),
    ("to:", "drives.fetch"),
    ("from:", "drives.write"),
    ("path:studio/", "studio.bass_and_pad"),
    ("path:cad/", "cad.check cad.export"),
    ("path:play/", "play.check play.start play.try"),
    ("path:circuits/", "circuit.check circuit.run circuit.board"),
    ("to:cad/ path:circuits/", "circuit.case"),
    ("path:scene/", "scene.check scene.look"),
    ("path:pdf/", "pdf.fill"),
    ("path:health/", "health.log health.days"),
    ("path:publish/", "publish.check"),
    ("path:motion/", "motion.check"),
];

#[test]
fn what_a_tool_names_is_looked_up_before_it_reads_another_space() {
    let mut now: Vec<(String, String)> = super::host_tools()
        .map(|t| (t["name"].as_str().unwrap().to_owned(), crate::spaces::apart::named_by(&t).iter().map(|(arg, before)| format!("{arg}:{before}")).collect::<Vec<_>>().join(" ")))
        .filter(|(_, by)| !by.is_empty()).collect();
    let mut then: Vec<(String, String)> = NAMES_A_THING.iter().flat_map(|(by, tools)| tools.split(' ').map(|t| (t.to_owned(), (*by).to_owned()))).collect();
    now.sort();
    then.sort();
    assert_eq!(now, then);
}

/// The core refuses a tool with a field it does not know, and that tool would be gone without a word.
#[test]
fn the_core_is_told_only_what_it_knows_of_a_tool() {
    for tool in super::host_tools() {
        let told = super::tools::for_the_core(tool);
        let more: Vec<&String> = told.as_object().unwrap().keys().filter(|k| !["name", "description", "capability", "resource_arg", "resource_origin", "resource_folder", "input_schema"].contains(&k.as_str())).collect();
        assert!(more.is_empty(), "{}: {more:?}", told["name"]);
    }
}
