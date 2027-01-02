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
    /// One of its levels from its beginning, as if nothing had been done before.
    Level { id: String },
    /// Starts beside a thing, just out of its sight, to try that one.
    Near { id: String },
    /// From where it was kept another day.
    GoOn { saved: String },
    /// What was is remembered from here on, to go back to, or is not.
    Remember { on: bool },
    /// Stands still and shows the game as it was so many seconds after it was begun to be remembered; without a time, as it
    /// was just before what last went wrong.
    Back { #[serde(default)] to: Option<f64> },
    /// Plays on from the moment that is shown, or, with `now`, from where it was.
    PlayOn { #[serde(default)] now: bool },
    /// Nothing moves until it is told to go on.
    Rest { on: bool },
    /// The world stands still as its files have it, to look round in and to move things.
    Build { on: bool },
    /// While building, the pointer is a round brush that shapes the ground, or with `trees` or `rocks` says where
    /// to put some; without one, it chooses and moves things.
    Brush { with: Option<crate::brush::Hand> },
    /// While building a flat game, the pointer paints this kind of ground, square by square, and takes it away again where
    /// it is already; without one, it chooses and moves things.
    Paint { with: Option<String> },
    /// While building a flat game, looks at its layers from aside, with one of them marked.
    Depths { on: bool, #[serde(default)] layer: Option<usize> },
    /// Takes away the point of the road that was last taken hold of.
    LessRoad,
    /// So much at the top is under something else: what is written there comes below it.
    Below { top: f32 },
    /// Plays one of the sounds a game has, to hear what it is.
    Hear { sound: String },
    /// Someone does one of their moves for a while, by its name in their model; `you` is the one you play.
    Show { id: String, r#move: String },
    /// While building, goes to where all of the level is seen: what one can reach of it, not the clouds.
    Over,
    /// Says a small picture of the level as it begins, from each view it could be seen from, to choose by.
    Views,
    /// Marks a thing, by its name in the game, or none; with `see`, goes to look at it.
    Choose { id: Option<String>, /** Those that are chosen with it. */ #[serde(default)] also: Vec<String>, #[serde(default)] see: bool },
    /// While building, things come to rest on squares so wide, in metres; 0 for anywhere.
    Snap { to: f64 },
    /// While building, the sun has a handle to drag it by.
    Sun { on: bool },
    /// The card of the camera is open or not.
    Lens { on: bool },
    /// Plays on from a place, facing so many degrees to the left of +x.
    Here { at: [f64; 3], way: f64 },
    /// While building, says where the middle of the picture is in the game, to put something there.
    Place,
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
    // The graphics can be taken away while a game runs (their driver starts again, or the screen changes hands): whoever
    // shows the game says so and offers to start it again, rather than stay dark.
    app.insert_resource(bevy::render::error_handler::RenderErrorHandler(|error, world, _| {
        error!("The game stops: {:?} {}", error.ty, error.description);
        say(&json!({ "stopped": "graphics" }));
        world.write_message(AppExit::error());
        bevy::render::error_handler::RenderErrorPolicy::StopRendering
    }));
    app.init_resource::<Resting>().init_resource::<Renewed>();
    app.add_systems(First, hear.run_if(|a: Res<Asked>| a.live)).add_systems(Update, tell.in_set(Do::Show).run_if(|a: Res<Asked>| a.live));
    app.add_systems(Update, another_level.after(Do::Step).before(Do::Show));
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
    // What is asked of a game that is looked at as it was is asked of it as it is now.
    if matches!(ask, Ask::Again | Ask::Level { .. } | Ask::Near { .. } | Ask::Here { .. } | Ask::GoOn { .. } | Ask::Build { on: true }) { crate::back::play_on(world, true) }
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
            if another { crate::build::forget(world) } else if building { play_world::start_level(world) }
            world.resource_mut::<Now>().0 = files;
            let assets = world.resource::<AssetServer>().clone();
            for path in came.keys().filter(|p| p.starts_with("models/") || p.starts_with("sounds/")) { assets.reload(format!("game://{path}")) }
            for id in came.keys().filter_map(|p| p.strip_prefix("surfaces/")?.split('/').next()).collect::<std::collections::BTreeSet<_>>() { world.resource_mut::<crate::look::Pictures>().surfaces.again(id) }
            for path in came.keys().filter(|p| p.starts_with("pictures/")) {
                let from = world.resource::<Models>().0.clone();
                world.resource_scope(|world, mut images: Mut<Assets<Image>>| world.resource_scope(|world, mut materials: Mut<Assets<StandardMaterial>>| {
                    world.resource::<crate::look::Pictures>().again(path, &from, &mut images, world.resource::<crate::look::Finishes>(), &mut materials);
                    world.resource::<crate::flat::Drawn>().again(path, &mut materials);
                }));
            }
            if another { play_world::back::forget(world) } else { play_world::back::again(world) }
            let moved = building && !another && was.game.camera != pack.game.camera;
            renew(world, was, another);
            if moved { crate::build::as_seen(world) }
            say(&json!({ "opened": pack.game.name, "changed": !another }));
        }
        Ask::Again => play_world::start_again(world),
        Ask::Level { id } => if !play_world::start_at(world, &id) { return Err(format!("there is no level called “{id}”.")) },
        Ask::Near { id } => { play_world::start_near(world, &id); face(world) }
        Ask::GoOn { saved } => { play_world::save::go_on(world, &saved)?; face(world) }
        Ask::Remember { on } => crate::back::turn(world, on),
        Ask::Back { to } => crate::back::show(world, to),
        Ask::PlayOn { now } => crate::back::play_on(world, now),
        Ask::Rest { on } => world.resource_mut::<Resting>().0 = on,
        Ask::Build { on } => {
            if world.resource::<Building>().on != on { play_world::start_level(world) }
            crate::build::turn(world, on);
        }
        Ask::Brush { with } => world.resource_mut::<crate::brush::Brush>().take(with),
        Ask::LessRoad => crate::roads::less(world),
        Ask::Below { top } => world.resource_mut::<crate::words::Below>().0 = top.clamp(0.0, 400.0),
        Ask::Hear { sound } => world.resource_mut::<crate::sound::Hear>().0 = Some(sound),
        Ask::Show { id, r#move } => world.resource_mut::<crate::model::Show>().0 = Some((id.as_str().into(), r#move, 3.2)),
        // A flat game is seen from one side only.
        Ask::Views => if world.resource::<Playing>().0.game.flat.is_none() { world.resource_mut::<crate::camera::Glances>().ask() },
        Ask::Paint { with } => crate::paint::take(world, with.as_deref())?,
        Ask::Depths { on, layer } => { let mut d = world.resource_mut::<crate::flat::Depths>(); (d.on, d.chosen) = (on, layer) }
        Ask::Over => crate::build::over(world),
        Ask::Choose { id, also, see } => crate::build::choose(world, id.as_deref(), &also, see),
        Ask::Snap { to } => world.resource_mut::<crate::build::Building>().snap = to.clamp(0.0, 64.0),
        Ask::Lens { on } => world.resource_mut::<crate::lens::Held>().0 = on,
        Ask::Sun { on } => world.resource_mut::<crate::skies::Dragged>().on = on,
        Ask::Place => crate::build::say_place(world),
        Ask::Here { at, way } => { play_world::start_here(world, at, way); face(world) }
    }
    Ok(())
}

/// What is made from the game's files is made again where it is other.
fn renew(world: &mut World, was: Arc<Pack>, another: bool) {
    *world.resource_mut::<Renewed>() = Renewed { was: Some(was), another };
    let now = world.resource::<Playing>().0.clone();
    world.insert_resource(Laid(now));
    world.run_schedule(crate::show::Renew);
}
/// The camera stands where it does for the one you play, whichever way that faces.
fn face(world: &mut World) {
    let Some(facing) = world.query::<&play_world::Player>().iter(world).next().map(|p| p.facing) else { return };
    let game = world.resource::<Playing>().0.clone();
    if let Some(mut eye) = world.get_resource_mut::<crate::camera::Eye>() { eye.begin(&game.game, facing) }
}
/// The game as what is drawn was made from it: another level of it has a sky, a song and counts of its own.
#[derive(Resource)]
struct Laid(Arc<Pack>);
fn another_level(world: &mut World) {
    let now = world.resource::<Playing>().0.clone();
    let was = world.get_resource::<Laid>().map(|l| l.0.clone());
    match was {
        None => world.insert_resource(Laid(now)),
        Some(was) if was.level != now.level => { renew(world, was, false); face(world); crate::build::go_to_start(world); say(&json!({ "level": now.level })) }
        _ => {}
    }
}

/// Whether programs for the card are still on their way: what is worked out once waits for them.
pub fn making() -> bool {
    #[cfg(target_arch = "wasm32")]
    { door::making() }
    #[cfg(not(target_arch = "wasm32"))]
    { false }
}

/// Puts the models and sounds a game names where they are drawn and played from.
pub fn hold(at: &bevy::asset::io::memory::Dir, pack: &Pack, files: &dyn play_world::Files) -> Result<(), String> {
    let models = pack.kinds.iter().filter_map(|k| k.look.model.clone());
    let pictures = pack.pictures().into_iter().map(str::to_owned);
    let made_of = pack.surfaces().into_iter().flat_map(|id| play_world::surfaces::PICTURES.iter().filter_map(move |p| play_world::surfaces::own(files, id, p)));
    for path in models.chain(pictures).chain(made_of).chain(pack.sounds.values().cloned()).collect::<Vec<_>>() {
        let bytes = play_world::sounds::bytes(&path).map(<[u8]>::to_vec).or_else(|| files.read(&path)).ok_or_else(|| format!("{path} is missing."))?;
        at.insert_asset(std::path::Path::new(&path), bytes);
    }
    Ok(())
}

/// What whoever shows it may want to know: what was won, said and counted.
fn tell(mut commands: Commands, news: Res<News>, state: Res<State>, score: Res<Score>, rules: Res<play_world::Rules>, mut begun: Local<bool>, time: Res<Time<Real>>, mut told: Local<std::collections::HashMap<usize, (f32, play_world::rules::Ran)>>) {
    if !*begun { *begun = true; say(&json!({ "ready": true })) }
    let mut keeps = false;
    for what in &news.0 {
        match what {
            What::Said(words) | What::Spoke(_, words) => say(&json!({ "said": &**words })),
            What::Counted(n) => say(&json!({ "counted": rules.0.counts[*n], "to": score.0.get(*n) })),
            What::Won => say(&json!({ "won": true })),
            What::Hearts(left, lost) => say(&json!({ "hearts": left, "lost": lost })),
            What::Kept | What::Came(_) => keeps = true,
            // One that goes on all the time is told of four times a second at most, unless it went another way.
            What::Ran(ran) => {
                let now = time.elapsed_secs();
                if told.get(&ran.rule).is_some_and(|(at, was)| now - at < 0.25 && was == ran) { continue }
                told.insert(ran.rule, (now, ran.clone()));
                say(&json!({ "ran": { "rule": ran.rule, "not": ran.not, "chose": ran.chose, "waits": ran.waits, "lines": ran.lines } }));
            }
            What::Wrong(why) => say(&json!({ "wrong": &**why })),
            _ => {}
        }
    }
    // Where one has come to, for whoever shows it to keep and give back another day.
    if keeps { commands.queue(|world: &mut World| { let saved = play_world::save::save(world); say(&json!({ "saved": saved })) }) }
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
    /// Whether the page still has programs for the card made (web/play.js): what is worked out once waits for them.
    pub fn making() -> bool { held(&global(), "playMaking").and_then(|f| f.dyn_into::<Function>().ok()).and_then(|f| f.call0(&JsValue::NULL).ok()).is_some_and(|v| v.is_truthy()) }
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
        play_world::files::names(&from).into_iter().filter_map(|p| { let bytes = from.read(&p)?; Some((p, Some(bytes))) }).collect()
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
        assert_eq!(read(r#"{"do":"choose","id":"lantern-1"}"#), Some(Ask::Choose { id: Some("lantern-1".into()), also: Vec::new(), see: false }));
        assert_eq!(read(r#"{"do":"brush","with":"path"}"#), Some(Ask::Brush { with: Some(crate::brush::Hand::Path) }));
        assert_eq!(read(r#"{"do":"brush","with":null}"#), Some(Ask::Brush { with: None }));
        assert_eq!(read(r#"{"do":"fly"}"#), None);
        assert_eq!(read(r#"{"do":"rest","on":true,"why":1}"#), None);
    }
}
