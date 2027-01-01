//! What whoever shows the game asks of it while it runs, and what it says back: Mobius's Play app opens games here,
//! changes one while it plays, and builds in it (build.rs). In a page the asks lie in `playAsks`, a list of
//! `{ ask, files? }`, and `playSays` is called with what it says; the program reads an ask a line and writes a line back
//! with `--live`. An ask is one of `Ask`, as JSON, such as `{"do":"build","on":true}`.
use crate::build::Building;
use crate::show::{Do, News};
use crate::{Asked, Models};
use bevy::prelude::*;
use play_world::rules::What;
use play_world::{Held, Pack, Playing, Score, State};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::Arc;

/// The files that came with an ask: new ones, and those that are gone.
pub type Came = BTreeMap<String, Option<Vec<u8>>>;

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "do", rename_all = "snake_case", deny_unknown_fields)]
pub enum Ask {
    /// Another game, from its beginning: the files that came are all of it.
    Open,
    /// The files that came take the place of those with their names, and the game goes on.
    Change,
    /// From its beginning.
    Again,
    /// Nothing moves until it is told to go on.
    Rest { on: bool },
    /// The world stands still as its files have it, to look round in and to move things.
    Build { on: bool },
    /// So much at the top is under something else: what is written there comes below it.
    Below { top: f32 },
    /// Marks a thing, by its name in the game, or none; with `see`, goes to look at it.
    Choose { id: Option<String>, #[serde(default)] see: bool },
}

/// The game's files as they are now.
#[derive(Resource, Default)]
pub struct Now(pub Held);
#[derive(Resource, Default)]
pub struct Resting(pub bool);
/// Another game or changed files were put in: what is drawn from them is made again.
#[derive(Resource, Default)]
pub struct Renewed { pub was: Option<Arc<Pack>>, pub another: bool }
impl Renewed {
    /// Whether something of the game has to be made (again): it is new, or other than it was.
    pub fn other<T: PartialEq>(&self, now: &Pack, of: impl Fn(&Pack) -> T) -> bool { self.another || self.was.as_ref().is_none_or(|was| of(was) != of(now)) }
}

pub fn plugin(app: &mut App) {
    app.init_resource::<Resting>().init_resource::<Renewed>();
    app.add_systems(First, hear.run_if(|a: Res<Asked>| a.live)).add_systems(Update, tell.in_set(Do::Show).run_if(|a: Res<Asked>| a.live));
    // A page can only take a picture of what was drawn before the browser shows it, so it is told each time.
    #[cfg(target_arch = "wasm32")]
    if let Some(drawing) = app.get_sub_app_mut(bevy::render::RenderApp) {
        use bevy::render::{Render, RenderSystems};
        drawing.add_systems(Render, door::drew.in_set(RenderSystems::PostCleanup));
    }
}

fn hear(world: &mut World) {
    for (words, came) in door::asked() {
        let done = serde_json::from_str::<Ask>(&words).map_err(|e| format!("{words}: {e}")).and_then(|ask| answer(world, ask, came));
        if let Err(why) = done { say(&json!({ "refused": why })) }
    }
}

pub fn say(what: &Value) { door::say(&what.to_string()) }

fn answer(world: &mut World, ask: Ask, came: Came) -> Result<(), String> {
    match ask {
        Ask::Open | Ask::Change => {
            let another = ask == Ask::Open;
            let mut files = if another { Held::default() } else { world.resource::<Now>().0.clone() };
            for (path, bytes) in &came { match bytes { Some(b) => { files.0.insert(path.clone(), b.clone()); } None => { files.0.remove(path); } } }
            // One that cannot be is said, and the one that plays goes on.
            let pack = Arc::new(Pack::read(&files)?);
            let was = world.resource::<Playing>().0.clone();
            hold(&world.resource::<Models>().0, &pack, &files)?;
            let building = world.resource::<Building>().on;
            if another { play_world::begin(world, pack.clone())? } else { play_world::change(world, pack.clone())? }
            if another { crate::build::forget(world) } else if building { play_world::start_again(world) }
            world.resource_mut::<Now>().0 = files;
            let assets = world.resource::<AssetServer>().clone();
            for path in came.keys().filter(|p| p.starts_with("models/") || p.starts_with("sounds/")) { assets.reload(format!("game://{path}")) }
            *world.resource_mut::<Renewed>() = Renewed { was: Some(was), another };
            world.run_schedule(crate::show::Renew);
            say(&json!({ "opened": pack.game.name, "changed": !another }));
        }
        Ask::Again => play_world::start_again(world),
        Ask::Rest { on } => world.resource_mut::<Resting>().0 = on,
        Ask::Build { on } => {
            if world.resource::<Building>().on != on { play_world::start_again(world) }
            crate::build::turn(world, on);
        }
        Ask::Below { top } => world.resource_mut::<crate::words::Below>().0 = top.clamp(0.0, 400.0),
        Ask::Choose { id, see } => crate::build::choose(world, id.as_deref(), see),
    }
    Ok(())
}

/// Puts the models and sounds a game names where they are drawn and played from.
pub fn hold(at: &bevy::asset::io::memory::Dir, pack: &Pack, files: &dyn play_world::Files) -> Result<(), String> {
    let models = pack.kinds.iter().filter_map(|k| k.look.model.clone());
    for path in models.chain(pack.sounds.values().cloned()).collect::<Vec<_>>() {
        let bytes = files.read(&path).ok_or_else(|| format!("{path} is missing."))?;
        at.insert_asset(std::path::Path::new(&path), bytes);
    }
    Ok(())
}

/// What whoever shows it may want to know: what was won, said and counted.
fn tell(news: Res<News>, state: Res<State>, score: Res<Score>, rules: Res<play_world::Rules>, mut begun: Local<bool>) {
    if !*begun { *begun = true; say(&json!({ "ready": true })) }
    for what in &news.0 {
        match what {
            What::Said(words) => say(&json!({ "said": &**words })),
            What::Counted(n) => say(&json!({ "counted": rules.0.counts[*n], "to": score.0.get(*n) })),
            What::Won => say(&json!({ "won": true })),
            _ => {}
        }
    }
    if state.is_changed() && *state == State::Going { say(&json!({ "won": false })) }
}

#[cfg(target_arch = "wasm32")]
pub mod door {
    use super::Came;
    use js_sys::{Array, Function, Object, Reflect, Uint8Array, global};
    use wasm_bindgen::{JsCast, JsValue};

    fn held(from: &JsValue, name: &str) -> Option<JsValue> { Reflect::get(from, &name.into()).ok().filter(|v| !v.is_undefined() && !v.is_null()) }
    fn files(from: &JsValue) -> Came {
        let Some(from) = from.dyn_ref::<Object>() else { return Came::new() };
        Object::entries(from).iter().filter_map(|e| { let e = Array::from(&e); Some((e.get(0).as_string()?, e.get(1).dyn_ref::<Uint8Array>().map(Uint8Array::to_vec))) }).collect()
    }
    /// The files of the game a page starts with, in `playFiles`.
    pub fn first() -> Came { held(&global(), "playFiles").map(|f| files(&f)).unwrap_or_default() }
    pub fn asked() -> Vec<(String, Came)> {
        let Some(list) = held(&global(), "playAsks").and_then(|l| l.dyn_into::<Array>().ok()) else { return Vec::new() };
        let all = list.splice(0, list.length(), &JsValue::UNDEFINED);
        // `splice` puts what it is given in the place of what it takes: nothing is asked by that one.
        list.set_length(0);
        all.iter().filter_map(|a| Some((held(&a, "ask")?.as_string()?, held(&a, "files").map(|f| files(&f)).unwrap_or_default()))).collect()
    }
    pub fn drew() {
        if let Some(f) = held(&global(), "playDrew").and_then(|f| f.dyn_into::<Function>().ok()) { let _ = f.call0(&JsValue::NULL); }
    }
    pub fn say(words: &str) {
        if let Some(f) = held(&global(), "playSays").and_then(|f| f.dyn_into::<Function>().ok()) { let _ = f.call1(&JsValue::NULL, &words.into()); }
    }
}

/// Without a page: a line in for each ask, with `files` a folder whose files come with it, and a line out.
#[cfg(not(target_arch = "wasm32"))]
pub mod door {
    use super::Came;
    use play_world::{Files, Folder};
    use std::sync::{Mutex, OnceLock, mpsc};

    fn files(folder: &str) -> Came {
        let from = Folder(folder.into());
        let list = |inside: &'static str| from.list(inside).into_iter().map(move |n| format!("{inside}/{n}"));
        ["game.json", "rules.json"].map(String::from).into_iter().chain(["kinds", "squares", "models", "sounds"].into_iter().flat_map(list)).filter_map(|p| { let bytes = from.read(&p)?; Some((p, Some(bytes))) }).collect()
    }
    pub fn asked() -> Vec<(String, Came)> {
        static LINES: OnceLock<Mutex<mpsc::Receiver<String>>> = OnceLock::new();
        let lines = LINES.get_or_init(|| {
            let (send, lines) = mpsc::channel();
            std::thread::spawn(move || for line in std::io::stdin().lines().map_while(Result::ok) { if send.send(line).is_err() { break } });
            Mutex::new(lines)
        });
        let Ok(lines) = lines.lock() else { return Vec::new() };
        lines.try_iter().map(|line| {
            let mut ask: serde_json::Value = serde_json::from_str(&line).unwrap_or_default();
            let folder = ask.as_object_mut().and_then(|a| a.remove("files"));
            (if ask.is_null() { line } else { ask.to_string() }, folder.as_ref().and_then(|f| f.as_str()).map(files).unwrap_or_default())
        }).collect()
    }
    pub fn say(words: &str) { println!("{words}") }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn an_ask_is_read_and_a_word_it_should_not_have_is_not() {
        let read = |s: &str| serde_json::from_str::<Ask>(s).ok();
        assert_eq!(read(r#"{"do":"build","on":true}"#), Some(Ask::Build { on: true }));
        assert_eq!(read(r#"{"do":"choose","id":"lantern-1"}"#), Some(Ask::Choose { id: Some("lantern-1".into()), see: false }));
        assert_eq!(read(r#"{"do":"fly"}"#), None);
        assert_eq!(read(r#"{"do":"rest","on":true,"why":1}"#), None);
    }
}
