//! Play's games (docs/design/play.md). A game is `play/<folder>/<name>.json` (what the engine calls `game.json`) and, in
//! `<name> files/` beside it, its kinds, squares, rules, models and sounds. The window, Mobius's file tools and the
//! engine's own reading (`play_world::Pack`) all meet here: what a game's files are, whether they are right, whether the
//! game can be won, and a page to share it as.
use base64::Engine as _;
use play_world::files::FIRST;
use play_world::{Files, Folder, Held, Pack, starts, trial};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

pub const CHECK: &str = "play.check";
pub const TRY: &str = "play.try";
pub const START: &str = "play.start";
/// A game that has not been won after this long is not going to be.
const LONGEST: f64 = 900.0;

pub fn is_play_tool(name: &str) -> bool { [CHECK, TRY, START].contains(&name) }

pub fn tool_descriptions() -> Vec<Value> {
    let path = json!({ "type": "string", "description": "The game's path in the workspace: play/<folder>/<name>.json." });
    vec![
        json!({ "name": START, "capability": "files.write", "resource_arg": "path", "resource_folder": "play/",
            "description": "Make a new game in Play from a finished one that plays, to change into what was asked for. Afterwards change its files with the file tools: skills.read app:play says what they are.",
            "input_schema": { "type": "object", "properties": { "path": path, "from": { "type": "string", "enum": starts::names().collect::<Vec<_>>(), "description": "The game to start from. lantern-island: run and jump between islands and light every lantern. lantern-trail: three levels, with hearts, shades that chase you, a snowman that throws and a keeper who talks; the one to start from when somebody else is to be in the game, or it has levels. ember-court: an arena seen from above, with slimes that come out of gates, sparks that are thrown, a dash, hearts, a big one at the end and a screen of its own; the one to start from for fights, waves and anything that is thrown. windmill-run: an obstacle course with a door that swings shut, balls that swing on ropes, a bar that turns, a seesaw, windmills, and straw men who go limp; the one to start from when things hang, swing, tip or turn. coast-road: cars, a road and a race of three laps against two others; the one to start from when something is driven. acorn-wood: a flat game seen from the side, made of pictures, its ground painted as rows of letters: jump and climb, find acorns and bring them to an owl; the one to start from for anything flat or 2D. kiln-yard: a small potter's yard at evening that looks real, with a workshop, a covered walk, made objects, a made sky and three lifelike people; the one to start from when a game should look real. open-ground: one island with the same kinds of things ready to put on it, and no goal yet." } }, "required": ["path", "from"] } }),
        json!({ "name": CHECK, "capability": "files.read", "resource_arg": "path", "resource_folder": "play/",
            "description": "Read a game as Play's engine does and say what is wrong with its files, naming the file and the word; or, when nothing is, where its files are, how many of each kind of thing it has and where they stand.",
            "input_schema": { "type": "object", "properties": { "path": path }, "required": ["path"] } }),
        json!({ "name": TRY, "capability": "files.read", "resource_arg": "path", "resource_folder": "play/",
            "description": "Play a game by itself, without a window, by the keys a person has, and say whether it can be won: how long it took, how often it fell, what it touched and when; or where it got stuck and what it could not reach. Use it after making or changing a game, and put right what stops it before saying the game is done.",
            "input_schema": { "type": "object", "properties": { "path": path, "level": { "type": "string", "description": "Only this level, by its folder's name in levels/, or first for the one the game starts in. Left out: the whole game." } }, "required": ["path"] } }),
    ]
}

/// The game's path inside its folder: the workspace path less its `play/`. A file of the game stands for the game.
pub fn game_path(path: &str) -> Result<String, String> {
    let wrong = || format!("{path} is not a game: games are play/<folder>/<name>.json.");
    let inner = path.trim().strip_prefix("play/").unwrap_or(path.trim());
    let (folder, rest) = inner.split_once('/').ok_or_else(wrong)?;
    if let Some((name, _)) = rest.split_once(" files/") { return Ok(format!("{folder}/{name}.json")) }
    if !rest.ends_with(".json") || rest.contains('/') { return Err(wrong()) }
    Ok(inner.to_owned())
}

/// A game in the workspace, as the engine reads it: `game.json` is the page itself, and the rest lies beside it.
pub struct Kept { page: PathBuf, beside: Folder }
impl Kept {
    pub fn new(page: PathBuf) -> Kept {
        let beside = page.with_file_name(mobius_workspace::notes::files_folder_name(&page.file_stem().unwrap_or_default().to_string_lossy()));
        Kept { page, beside: Folder(beside) }
    }
    fn names(&self) -> Vec<String> {
        play_world::files::names(self)
    }
    fn bytes(&self) -> BTreeMap<String, Vec<u8>> { self.names().into_iter().filter_map(|n| { let b = self.read(&n)?; Some((n, b)) }).collect() }
    /// Every file: text as it is, models and sounds as base64.
    pub fn all(&self) -> Value {
        let (mut texts, mut data) = (Map::new(), Map::new());
        for (name, bytes) in self.bytes() {
            if name.ends_with(".json") || name.ends_with(".js") { texts.insert(name, json!(String::from_utf8_lossy(&bytes))); } else { data.insert(name, json!(base64::engine::general_purpose::STANDARD.encode(bytes))); }
        }
        json!({ "texts": texts, "data": data })
    }
    /// Writes files beside the page, models and pictures as base64, and takes away those that are null.
    pub fn put(&self, files: &Map<String, Value>) -> Result<(), String> {
        let _turn = mobius_workspace::saving::turn();
        for name in files.keys() {
            let good = match name.split('/').collect::<Vec<_>>()[..] {
                ["rules.json" | "flat.json"] => true,
                ["kinds" | "squares", file] => file.ends_with(".json") && plain(file),
                ["models", file] => file.ends_with(".glb") && plain(file),
                ["voices", file] => file.ends_with(".ogg") && plain(file),
                ["scripts", file] => file.ends_with(".js") && plain(file),
                ["pictures", file] => [".png", ".jpg"].iter().any(|e| file.ends_with(e)) && plain(file),
                ["surfaces", id, "recipe.json"] => plain(id),
                ["surfaces", id, file] => plain(id) && file.rsplit_once('.').is_some_and(|(f, end)| play_world::surfaces::PICTURES.contains(&f) && ["png", "jpg"].contains(&end)),
                ["levels", level, "level.json" | "flat.json"] => plain(level),
                ["levels", level, "squares", file] => plain(level) && file.ends_with(".json") && plain(file),
                _ => false,
            };
            if !good { return Err(format!("{name} is not one of a game's files that are written here.")) }
        }
        for (name, text) in files {
            let to = self.beside.0.join(name);
            match text.as_str() {
                Some(model) if name.starts_with("models/") || name.starts_with("pictures/") || name.starts_with("voices/") || name.starts_with("surfaces/") && !name.ends_with(".json") => {
                    let bytes = base64::engine::general_purpose::STANDARD.decode(model).map_err(|_| format!("{name} did not come whole."))?;
                    mobius_save::whole(&to, bytes).map_err(|e| e.to_string())?;
                }
                Some(text) => {
                    mobius_save::whole(&to, text).map_err(|e| e.to_string())?;
                }
                None => match std::fs::remove_file(&to) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()), _ => {} },
            }
        }
        Ok(())
    }
    /// Every file of a finished game, written beside a page just made.
    pub fn begin(&self, from: &Held, name: &str) -> Result<(), String> {
        for (file, bytes) in &from.0 {
            let to = if file == "game.json" { self.page.clone() } else { self.beside.0.join(file) };
            if file == "game.json" { mobius_save::whole(&to, named(&String::from_utf8_lossy(bytes), name)) } else { mobius_save::whole(&to, bytes) }.map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}
impl Files for Kept {
    fn read(&self, path: &str) -> Option<Vec<u8>> { if path == "game.json" { std::fs::read(&self.page).ok() } else { self.beside.read(path) } }
    fn list(&self, folder: &str) -> Vec<String> { self.beside.list(folder).into_iter().filter(|n| !n.starts_with('.')).collect() }
}

fn plain(file: &str) -> bool { !file.starts_with('.') && file == mobius_workspace::notes::file_name_for(file) }

/// The first file of a game with another name in it, the rest of its text left as it was.
fn named(text: &str, name: &str) -> String {
    let Some(was) = serde_json::from_str::<Value>(text).ok().and_then(|g| g["name"].as_str().map(|n| json!(n).to_string())) else { return text.to_owned() };
    text.replacen(&format!("\"name\": {was}"), &format!("\"name\": {}", json!(name)), 1)
}

/// A new game's first file; what lies beside it is written right after (`Kept::begin`).
pub fn starter(title: &str) -> String {
    starts::start(starts::OPEN_GROUND).and_then(|g| g.0.get("game.json").map(|b| named(&String::from_utf8_lossy(b), title))).unwrap_or_default()
}

pub fn check(files: &dyn Files) -> Value {
    let pack = match Pack::read(files) { Ok(p) => p, Err(why) => return json!({ "ok": false, "problem": why }) };
    let things = |pack: &Pack| {
        let mut there: BTreeMap<&str, Vec<Value>> = BTreeMap::new();
        for t in pack.stands() { there.entry(&t.kind).or_default().push(json!([t.id, t.at])) }
        there.into_iter().map(|(kind, all)| {
            // What only stands for its looks (clouds, far islands) is counted: where it is matters to nobody who plays.
            let looks = pack.kind(kind).is_some_and(|k| pack.kinds[k].body.does == play_world::files::Does::Nothing && pack.kinds[k].mind.is_none());
            (kind.to_owned(), if looks { json!(all.len()) } else if all.len() <= 40 { json!(all) } else { json!({ "how_many": all.len(), "first": &all[..10] }) })
        }).collect::<Map<String, Value>>()
    };
    let levels: Map<String, Value> = pack.levels.iter().filter(|(id, _)| *id != FIRST).filter_map(|(id, l)| Some((id.clone(), json!({ "name": l.own.name, "things": things(&pack.at(id)?) })))).collect();
    let mut said = json!({ "ok": true, "name": pack.game.name, "things": things(&pack), "rules": pack.rules.len(), "sounds": pack.sounds.keys().collect::<Vec<_>>() });
    if !levels.is_empty() { said["levels"] = json!(levels) }
    said
}

/// A game with one of its files as it was before.
struct Was<'a> { game: &'a Kept, file: &'a str, text: Option<&'a str> }
impl Files for Was<'_> {
    fn read(&self, path: &str) -> Option<Vec<u8>> { if path == self.file { self.text.map(|t| t.as_bytes().to_vec()) } else { self.game.read(path) } }
    fn list(&self, folder: &str) -> Vec<String> {
        let mut names = self.game.list(folder);
        if self.text.is_none() { names.retain(|n| self.file.strip_prefix(folder).and_then(|f| f.strip_prefix('/')) != Some(n)) }
        names
    }
}

/// What a change to one of a game's files left wrong that was not so before, to come back with the answer of the tool
/// that made it.
pub fn after_change(change: &super::super::Changed) -> Option<String> {
    let path = game_path(change.path).ok()?;
    let inner = change.path.strip_prefix("play/")?;
    let file = if inner == path { "game.json" } else { inner.split_once(" files/")?.1 };
    let game = Kept::new(change.root.join("play").join(&path));
    let why = Pack::read(&game).err()?;
    if Pack::read(&Was { game: &game, file, text: change.before }).err().as_ref() == Some(&why) { return None }
    Some(format!("\n\nGame check (Mobius looked at the result): the game can't be opened as it is now. {why} Put it right, unless the file that is missing is the one you write next."))
}

/// The game played by itself: all of it, or one of its levels.
pub fn try_out(files: &dyn Files, level: Option<&str>) -> Result<Value, String> {
    let whole = Pack::read(files)?;
    let report = match level {
        None => trial::play(Arc::new(whole.clone()), LONGEST)?,
        Some(level) => trial::play_level(Arc::new(whole.at(level).ok_or_else(|| format!("There is no level called “{level}”."))?), LONGEST)?,
    };
    let tenth = |v: f64| (v * 10.0).round() / 10.0;
    // What stands nearest to where something went wrong, to say where that was.
    let near = |t: &trial::Trouble| {
        let pack = whole.at(&t.level)?;
        let far = |at: [f64; 3]| (0..3).map(|i| (at[i] - t.at[i]).powi(2)).sum::<f64>();
        pack.stands().filter(|s| pack.kind(&s.kind).is_some_and(|k| pack.kinds[k].body.does != play_world::files::Does::Nothing)).min_by(|a, b| far(a.at).total_cmp(&far(b.at))).map(|s| s.id.clone())
    };
    Ok(json!({ "won": report.won, "seconds": tenth(report.seconds), "falls": report.falls, "stuck": report.stuck,
        "levels": report.levels.iter().map(|l| json!({ "level": l.level, "seconds": tenth(l.seconds), "falls": l.falls, "caught": l.caught })).collect::<Vec<_>>(),
        "troubles": report.troubles.iter().take(20).map(|t| json!({ "level": t.level, "how": t.how, "at": t.at, "near": near(t) })).collect::<Vec<_>>(),
        "story": report.story.iter().map(|(at, what)| json!([tenth(*at), what])).collect::<Vec<_>>(),
        "note": "It walks and jumps on what stands still, runs round who chases it or jumps on them, and does not ride what travels or push what falls: a game that needs those may be won by a person and not by it. It is caught more often than a person who looks ahead." }))
}

/// The game as one page that plays in a browser: the engine's own page with the engine and the game's files in it.
pub fn page(engine: &Path, game: &Kept) -> Result<String, String> {
    let missing = |_| "This Mobius was built without Play's engine.".to_owned();
    let text = |name: &str| std::fs::read_to_string(engine.join(name)).map_err(missing);
    let base = base64::engine::general_purpose::STANDARD;
    let pack = Pack::read(game)?;
    let name = pack.game.name.clone();
    let mut files: Map<String, Value> = game.bytes().into_iter().map(|(n, b)| (n, json!(base.encode(b)))).collect();
    // What things are made of goes with it, where the game does not hold it itself.
    for id in pack.surfaces() { for picture in play_world::surfaces::PICTURES {
        if play_world::surfaces::held(game, id) { continue }
        let file = format!("surfaces/{id}/{picture}.jpg");
        files.insert(file.clone(), json!(base.encode(std::fs::read(engine.join(file)).map_err(missing)?)));
    } }
    for id in pack.skies() {
        let file = format!("skies/{id}.jpg");
        files.insert(file.clone(), json!(base.encode(std::fs::read(engine.join(file)).map_err(missing)?)));
    }
    for id in pack.ways() {
        let file = format!("ways/{id}.way");
        files.insert(file.clone(), json!(base.encode(std::fs::read(engine.join(file)).map_err(missing)?)));
    }
    // Inside a page's script, "</" would end it.
    let held = json!({ "name": name, "files": files }).to_string().replace("</", "<\\/");
    let program = base.encode(std::fs::read(engine.join("mobius-play.wasm.gz")).map_err(missing)?);
    let script = base.encode(text("mobius-play.js")?);
    // Those who wrote the engine are named wherever it goes.
    let credits = text("licences.txt").unwrap_or_default().replace("</", "<\\/");
    let own = format!("<script type=\"text/plain\" id=\"licences\">{credits}</script>\n<script type=\"application/json\" id=\"game\">{held}</script>\n<script type=\"application/octet-stream\" id=\"engine\">{program}</script>\n<script type=\"text/plain\" id=\"script\">{script}</script>");
    let html = text("play.html")?;
    let title = name.replace('&', "&amp;").replace('<', "&lt;");
    Ok(html.replace("<title>Play</title>", &format!("<title>{title}</title>")).replace("<!--game-->", &own).replace("<script type=\"module\" src=\"play.js\"></script>", &format!("<script type=\"module\">\n{}</script>", text("play.js")?)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn made() -> (tempfile::TempDir, Kept) {
        let dir = tempfile::tempdir().unwrap();
        let game = Kept::new(dir.path().join("My island.json"));
        game.begin(&starts::start("lantern-island").unwrap(), "My \"island\"").unwrap();
        (dir, game)
    }

    #[test]
    fn every_voice_a_game_may_have_is_one_that_mobius_speaks_with() {
        for v in &play_world::voices::LIST.voices {
            assert!(mobius_center::sound::voice_local::NANO_VOICES.iter().any(|n| n.id == v.id), "{}", v.id);
        }
    }
    #[test]
    fn a_game_is_found_by_any_of_its_files() {
        assert_eq!(game_path("play/Games/My island.json").as_deref(), Ok("Games/My island.json"));
        assert_eq!(game_path("play/Games/My island files/kinds/lamp.json").as_deref(), Ok("Games/My island.json"));
        assert!(game_path("play/My island.json").is_err() && game_path("play/a/b/c.json").is_err());
    }

    #[test]
    fn a_new_game_starts_from_a_finished_one_and_can_be_won() {
        let (dir, game) = made();
        assert!(dir.path().join("My island files/kinds/lantern.json").is_file());
        let said = check(&game);
        assert_eq!((&said["ok"], &said["name"]), (&json!(true), &json!("My \"island\"")), "{said}");
        assert_eq!(said["things"]["lantern"].as_array().unwrap().len(), 8);
        // What only stands for its looks is a number, not a place for each.
        assert!(said["things"]["cloud"].is_number(), "{said}");
        let tried = try_out(&game, None).unwrap();
        assert_eq!(tried["won"], true, "{tried}");
    }

    #[test]
    fn files_are_put_and_taken_away_and_nothing_else_is_written() {
        let (dir, game) = made();
        let put = |v: Value| game.put(v.as_object().unwrap());
        put(json!({ "rules.json": "{\"version\":1,\"rules\":[]}", "kinds/new.json": "{\"version\":1,\"name\":\"New\"}" })).unwrap();
        assert_eq!(check(&game)["rules"], 0);
        // A kind that is a model needs its file, which comes as base64.
        put(json!({ "kinds/fox.json": "{\"version\":1,\"name\":\"Fox\",\"look\":{\"model\":\"models/fox.glb\"}}" })).unwrap();
        assert!(check(&game)["problem"].as_str().unwrap().contains("models/fox.glb"));
        put(json!({ "models/fox.glb": "Z2xURg==" })).unwrap();
        assert_eq!(std::fs::read(dir.path().join("My island files/models/fox.glb")).unwrap(), b"glTF");
        assert_eq!(check(&game)["rules"], 0);
        put(json!({ "kinds/wall.json": "{\"version\":1,\"name\":\"Wall\",\"look\":{\"objects\":[{\"kind\":\"cube\",\"material\":{\"picture\":\"pictures/bricks.png\",\"across\":2}}]}}" })).unwrap();
        assert!(check(&game)["problem"].as_str().unwrap().contains("pictures/bricks.png"));
        put(json!({ "scripts/open.js": "say('é')\n" })).unwrap();
        assert_eq!(game.all()["texts"]["scripts/open.js"], "say('é')\n");
        put(json!({ "pictures/bricks.png": "iVBORw==" })).unwrap();
        assert_eq!(check(&game)["rules"], 0);
        assert_eq!(game.all()["data"]["pictures/bricks.png"], "iVBORw==");
        put(json!({ "kinds/new.json": null, "kinds/lantern.json": null })).unwrap();
        assert!(!dir.path().join("My island files/kinds/new.json").exists());
        let why = check(&game)["problem"].as_str().unwrap().to_owned();
        assert!(why.contains("lantern"), "{why}");
        for bad in ["../x.json", "kinds/../../x.json", "models/a.json", "models/../a.glb", "kinds/.x.json", "pictures/a.svg", "scripts/a.json", "scripts/../a.js", "pictures/../a.png", "game.json", "kinds/a/b.json"] { assert!(put(json!({ bad: "{}" })).is_err(), "{bad}") }
    }

    #[test]
    fn a_game_with_levels_is_written_checked_and_tried_one_by_one() {
        let dir = tempfile::tempdir().unwrap();
        let game = Kept::new(dir.path().join("Trail.json"));
        game.begin(&starts::start("lantern-trail").unwrap(), "Trail").unwrap();
        assert!(dir.path().join("Trail files/levels/snow-harbor/level.json").is_file());
        let all = game.all();
        assert!(all["texts"]["levels/night-watch/squares/0_0.json"].is_string());
        assert_eq!(check(&game)["levels"]["snow-harbor"]["things"]["lantern"].as_array().unwrap().len(), 4);
        let one = try_out(&game, Some("snow-harbor")).unwrap();
        assert_eq!((&one["won"], one["levels"].as_array().unwrap().len()), (&json!(true), 1), "{one}");
        assert!(try_out(&game, Some("moon")).is_err());
        let put = |v: Value| game.put(v.as_object().unwrap());
        put(json!({ "flat.json": "{}", "levels/snow-harbor/flat.json": "{}" })).unwrap();
        put(json!({ "flat.json": null, "levels/snow-harbor/flat.json": null })).unwrap();
        put(json!({ "levels/snow-harbor/level.json": "{\"version\":1,\"name\":\"Ice\",\"start\":[0,0,0.05]}" })).unwrap();
        assert_eq!(check(&game)["levels"]["snow-harbor"]["name"], "Ice");
        for bad in ["levels/level.json", "levels/../level.json", "levels/a/kinds/b.json", "levels/a/squares/../x.json"] { assert!(put(json!({ bad: "{}" })).is_err(), "{bad}") }
    }

    #[test]
    fn a_change_says_what_it_broke_and_nothing_of_what_was_broken_before() {
        let dir = tempfile::tempdir().unwrap();
        let page = dir.path().join("play/Games/Isle.json");
        let game = Kept::new(page.clone());
        game.begin(&starts::start("lantern-island").unwrap(), "Isle").unwrap();
        let rules = dir.path().join("play/Games/Isle files/rules.json");
        let was = std::fs::read_to_string(&rules).unwrap();
        let look = |path: &str, before: Option<&str>, now: &str| after_change(&crate::apps::Changed { root: dir.path(), path, before, now });
        assert_eq!(look("play/Games/Isle files/rules.json", Some(&was), &was), None);
        let bad = was.replacen("touches", "touchez", 1);
        std::fs::write(&rules, &bad).unwrap();
        let said = look("play/Games/Isle files/rules.json", Some(&was), &bad).unwrap();
        assert!(said.contains("rules.json"), "{said}");
        let kind = "{\"version\":1,\"name\":\"New\"}";
        std::fs::write(dir.path().join("play/Games/Isle files/kinds/new.json"), kind).unwrap();
        assert_eq!(look("play/Games/Isle files/kinds/new.json", None, kind), None);
    }

    #[test]
    fn a_page_holds_the_whole_game() {
        let (dir, game) = made();
        for (name, text) in [("play.html", "<title>Play</title><!--game--><script type=\"module\" src=\"play.js\"></script>"), ("play.js", "go()"), ("mobius-play.js", "export default 1"), ("mobius-play.wasm.gz", "zz"), ("licences.txt", "Bevy: MIT")] { std::fs::write(dir.path().join(name), text).unwrap(); }
        let html = page(dir.path(), &game).unwrap();
        assert!(html.contains("<title>My \"island\"</title>") && html.contains("go()") && html.contains("Bevy: MIT") && html.contains("models/explorer.glb") && !html.contains("src=\"play.js\""));
        assert!(page(&dir.path().join("none"), &game).is_err());
        // And what a thing in it is made of, with none of the others.
        assert!(!html.contains("surfaces/"));
        for picture in play_world::surfaces::PICTURES {
            let to = dir.path().join(format!("surfaces/old-brick/{picture}.jpg"));
            std::fs::create_dir_all(to.parent().unwrap()).unwrap();
            std::fs::write(to, "a wall").unwrap();
        }
        let wall = json!("{\"version\":1,\"name\":\"Wall\",\"look\":{\"objects\":[{\"kind\":\"cube\",\"material\":{\"made_of\":\"old-brick\"}}]}}");
        game.put(&Map::from_iter([("kinds/wall.json".to_owned(), wall), ("surfaces/mine/colour.png".to_owned(), json!("AAAA")), ("surfaces/mine/recipe.json".to_owned(), json!("{}"))])).unwrap();
        let html = page(dir.path(), &game).unwrap();
        assert!(html.contains("surfaces/old-brick/bumps.jpg") && html.contains("surfaces/mine/colour.png") && !html.contains("surfaces/oak"));
        // And the skies of its levels.
        assert!(!html.contains("skies/"));
        std::fs::create_dir_all(dir.path().join("skies")).unwrap();
        std::fs::write(dir.path().join("skies/moonlight.jpg"), "the moon").unwrap();
        game.put(&Map::from_iter([("levels/night/level.json".to_owned(), json!("{\"version\":1,\"name\":\"Night\",\"start\":[0,0,0],\"sky\":{\"real\":\"moonlight\"}}"))])).unwrap();
        assert!(page(dir.path(), &game).unwrap().contains("skies/moonlight.jpg"));
        assert!(game.put(&Map::from_iter([("surfaces/mine/other.png".to_owned(), json!("AAAA"))])).is_err());
    }
}
