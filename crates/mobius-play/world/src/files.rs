//! A game's files. A game is a folder of small text files, so two people, or a person and Mobius, can change parts of it
//! at once and every change can be compared, kept or put back:
//!
//! ```text
//! game.json             its name, who you play, the camera, the light, how large a square is
//! kinds/<kind>.json     one kind of thing: how it looks (3D's own scene objects), what it is to the touch
//! squares/<x>_<y>.json  what stands in one square of the world
//! flat.json             in a flat game: its painted ground, and what lies behind and before it
//! rules.json            what happens when
//! surfaces/<name>/      a surface of its own: colour, bumps and shine, a picture each (surfaces.rs)
//! levels/<level>/       more places to go on to, each with a level.json and squares of its own
//! models/ sounds/       what it looks and sounds like, made in 3D and Music
//! ```
//!
//! Each file has a `version`. A word a file should not have is an error that names the file, never passed over: whoever
//! wrote it, a person or a model, hears of it.
use crate::flat::{Flat, Painted, Sheet};
use crate::physics::{Pose, Rotation, Vector};
use serde::{Deserialize, de::DeserializeOwned};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

/// The version of the files this engine writes, and the newest it reads.
pub const VERSION: u32 = 1;
const MOST_THINGS: usize = 1_000_000;

/// Where a game's files are.
pub trait Files {
    fn read(&self, path: &str) -> Option<Vec<u8>>;
    /// The names of the files and folders in one folder.
    fn list(&self, folder: &str) -> Vec<String>;
}

/// A game in a folder on this computer.
pub struct Folder(pub PathBuf);
impl Files for Folder {
    fn read(&self, path: &str) -> Option<Vec<u8>> {
        plain(path).then(|| std::fs::read(self.0.join(path)).ok()).flatten()
    }
    fn list(&self, folder: &str) -> Vec<String> {
        if !plain(folder) {
            return Vec::new();
        }
        let Ok(entries) = std::fs::read_dir(self.0.join(folder)) else { return Vec::new() };
        let mut names: Vec<String> = entries.flatten().filter_map(|e| e.file_name().into_string().ok()).collect();
        names.sort();
        names
    }
}

/// A game held in memory: one built into a program or a web page, or made by a test.
#[derive(Clone, Default)]
pub struct Held(pub BTreeMap<String, Vec<u8>>);
impl Files for Held {
    fn read(&self, path: &str) -> Option<Vec<u8>> {
        self.0.get(path).cloned()
    }
    fn list(&self, folder: &str) -> Vec<String> {
        self.0.keys().filter_map(|p| p.strip_prefix(folder)?.strip_prefix('/')).map(|n| n.split('/').next().unwrap_or(n).to_owned()).collect::<std::collections::BTreeSet<_>>().into_iter().collect()
    }
}

/// Every file a game has, by its path in the game.
pub fn names(files: &dyn Files) -> Vec<String> {
    let inside = |folder: String| files.list(&folder).into_iter().map(move |n| format!("{folder}/{n}"));
    let levels = files.list("levels").into_iter().flat_map(|l| [format!("levels/{l}/level.json"), format!("levels/{l}/flat.json")].into_iter().chain(inside(format!("levels/{l}/squares"))));
    ["game.json", "flat.json", "rules.json"].map(String::from).into_iter().chain(["kinds", "squares", "models", "pictures", "sounds", "voices", "scripts"].into_iter().flat_map(|f| inside(f.to_owned()))).chain(files.list("surfaces").into_iter().flat_map(|s| inside(format!("surfaces/{s}")))).chain(levels).collect()
}

/// A path inside the game's own folder, never out of it.
fn plain(path: &str) -> bool {
    !path.is_empty() && !path.contains(['\\', ':']) && path.split('/').all(|part| !part.is_empty() && part != "." && part != "..")
}

pub type V3 = [f64; 3];
fn ones() -> V3 { [1.0; 3] }

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Game {
    pub version: u32,
    pub name: String,
    /// The kind of thing you play.
    pub play: String,
    /// Where you start, your feet there, and which way you face, in degrees to the left of +x.
    pub start: V3,
    #[serde(default)]
    pub facing: f64,
    #[serde(default)]
    pub moves: Moves,
    #[serde(default)]
    pub camera: Camera,
    #[serde(default)]
    pub lens: crate::lens::Lens,
    #[serde(default)]
    pub sky: Sky,
    /// How wide one square of the world is, and how far round the player squares are kept, in metres.
    #[serde(default = "square")]
    pub square: f64,
    #[serde(default = "reach")]
    pub reach: f64,
    /// A song played round and round, by its name in `sounds/`.
    #[serde(default)]
    pub music: Option<String>,
    /// How many times you can be hurt before you go back; none, and nothing hurts.
    #[serde(default)]
    pub hearts: u32,
    /// What is on the screen while one plays; without it, hearts and what is to be lit, as far as there are any.
    #[serde(default)]
    pub screen: Option<Vec<Piece>>,
    /// Everything is on one upright sheet, seen from the side, and its ground is painted (flat.rs).
    #[serde(default)]
    pub flat: Option<Flat>,
    /// What the place the game starts in is called, when there are more.
    #[serde(default)]
    pub level: Option<String>,
}
/// What a level has of its own; the rest is the game's.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Level {
    pub version: u32,
    pub name: String,
    pub start: V3,
    #[serde(default)]
    pub facing: f64,
    #[serde(default)]
    pub sky: Option<Sky>,
    #[serde(default)]
    pub music: Option<String>,
}
/// The level a game starts in, which is the game's own `start` and `squares/`.
pub const FIRST: &str = "first";
fn square() -> f64 { 64.0 }
fn reach() -> f64 { 200.0 }

/// How the one you play moves: metres a second, and how high a full jump goes in metres.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Moves { pub speed: f64, /** How quickly it gets to that speed and off it, in metres a second each second: 38 at once, 10 as a person does. */ pub quick: f64, pub jump: f64, /** How many times it jumps before it stands again. */ pub jumps: u32 }
impl Default for Moves {
    fn default() -> Self { Moves { speed: 4.2, quick: 38.0, jump: 1.2, jumps: 1 } }
}

/// Where a game is seen from: behind the one you play, above it, beside it, or its own eyes.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum View { #[default] Behind, Above, Side, Eyes }
impl View {
    pub const ALL: [View; 4] = [View::Behind, View::Above, View::Side, View::Eyes];
    /// What is looked through there when the game says no more: metres off, degrees down, and how wide from top to bottom.
    pub fn usual(self) -> Camera {
        let (back, down, wide) = match self { View::Behind => (7.5, 22.0, 45.0), View::Above => (15.0, 60.0, 42.0), View::Side => (13.0, 6.0, 36.0), View::Eyes => (0.0, 0.0, 65.0) };
        Camera { view: self, back, down, wide }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(from = "CameraSaid")]
pub struct Camera {
    pub view: View,
    /// Metres off, degrees down, and how wide it sees from top to bottom in degrees.
    pub back: f64,
    pub down: f64,
    pub wide: f64,
}
impl Default for Camera {
    fn default() -> Self { View::Behind.usual() }
}
/// A camera as it is written: what it does not say is as usual for its view.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields, default)]
struct CameraSaid { view: View, back: Option<f64>, down: Option<f64>, wide: Option<f64> }
impl From<CameraSaid> for Camera {
    fn from(said: CameraSaid) -> Self {
        let usual = said.view.usual();
        // Eyes are where they are.
        let back = if said.view == View::Eyes { 0.0 } else { said.back.unwrap_or(usual.back) };
        Camera { view: said.view, back, down: said.down.unwrap_or(usual.down), wide: said.wide.unwrap_or(usual.wide) }
    }
}

/// The light all round: the sky's colours from overhead to under the horizon, and the sun.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(from = "SkySaid")]
pub struct Sky {
    /// A photographed sky, by its name (skies.rs). Its sun can be moved, and the sky turns with it.
    pub real: Option<String>,
    /// A sky made by rule (air.rs). Its sun's light and its colours follow from how high the sun stands.
    pub made: Option<crate::air::Made>,
    pub top: String,
    pub middle: String,
    pub horizon: String,
    pub below: String,
    /// How much the sky lights things.
    pub strength: f64,
    pub sun: Sun,
    /// How far you see before the air hides things, in metres.
    pub clear: f64,
    /// What is lit lights what is round it.
    pub bounces: bool,
}
impl Default for Sky {
    fn default() -> Self {
        Sky { real: None, made: None, top: "#5b8fd0".into(), middle: "#a9c9ea".into(), horizon: "#e8eef2".into(), below: "#c9d4dc".into(), strength: 1.0, sun: Sun::default(), clear: 600.0, bounces: true }
    }
}
/// A sky as it is written: what it does not say is as in its picture, or as usual.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields, default)]
struct SkySaid { real: Option<String>, made: Option<crate::air::Made>, top: Option<String>, middle: Option<String>, horizon: Option<String>, below: Option<String>, strength: Option<f64>, sun: SunSaid, clear: Option<f64>, bounces: Option<bool> }
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields, default)]
struct SunSaid { from: Option<f64>, height: Option<f64>, colour: Option<String>, strength: Option<f64> }
impl From<SkySaid> for Sky {
    fn from(said: SkySaid) -> Self {
        let usual = match &said.made {
            Some(made) => { crate::air::sky(made, said.sun.from.unwrap_or(Sun::default().from), said.sun.height.unwrap_or(made.height())) }
            None => said.real.as_deref().and_then(crate::skies::sky).unwrap_or_default(),
        };
        let sun = Sun { from: said.sun.from.unwrap_or(usual.sun.from), height: said.sun.height.unwrap_or(usual.sun.height), colour: said.sun.colour.unwrap_or(usual.sun.colour), strength: said.sun.strength.unwrap_or(usual.sun.strength) };
        Sky { real: said.real, made: said.made, top: said.top.unwrap_or(usual.top), middle: said.middle.unwrap_or(usual.middle), horizon: said.horizon.unwrap_or(usual.horizon), below: said.below.unwrap_or(usual.below), strength: said.strength.unwrap_or(usual.strength), sun, clear: said.clear.unwrap_or(usual.clear), bounces: said.bounces.unwrap_or(true) }
    }
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Sun { /// Degrees to the left of +x where it stands, and degrees over the horizon.
    pub from: f64, pub height: f64, pub colour: String, pub strength: f64 }
impl Default for Sun {
    fn default() -> Self { Sun { from: 220.0, height: 48.0, colour: "#fff1dc".into(), strength: 1.0 } }
}

/// One kind of thing: every lantern is of the kind `lantern`.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Kind {
    pub version: u32,
    pub name: String,
    #[serde(default)]
    pub look: Look,
    #[serde(default)]
    pub body: Body,
    /// It moves by itself: what it does alone, and when it sees you.
    #[serde(default)]
    pub mind: Option<Mind>,
    /// How it sounds when it says something.
    #[serde(default)]
    pub voice: Option<crate::voices::Voice>,
    /// It has wheels and can be driven: by you, when it is who the game says you play.
    #[serde(default)]
    pub drive: Option<Drive>,
    /// How often it can be hurt, and what comes of it. Your own hearts are the game's.
    #[serde(default)]
    pub hearts: Option<Health>,
    /// What it can do besides running and jumping, when it is who you play.
    #[serde(default)]
    pub can: Vec<Can>,
    /// What one sees and hears when something happens with it. What is not said is as usual.
    #[serde(default)]
    pub feels: BTreeMap<Moment, Feel>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Moment { /** It was thrown, and hits. */ Hits, /** It loses a heart. */ Hurt, /** It has none left. */ Ends, /** It is made. */ Comes, /** All the time. */ Always, Throws, Swings, Dashes, Lands }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Feel {
    pub show: Effect,
    /// Its colour, when that is not its own or the usual one.
    pub colour: Option<String>,
    /// From 0, calm, to 1, wild.
    pub much: f64,
    /// How much the picture shakes, from 0 to 1, and for how many seconds everything stands still.
    pub shakes: f64,
    pub stops: f64,
    pub play: Option<String>,
}
impl Default for Feel { fn default() -> Self { Feel { show: Effect::Nothing, colour: None, much: 0.5, shakes: 0.0, stops: 0.0, play: None } } }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Effect { #[default] Nothing, Sparks, Burst, Smoke, Dust, Splash, Fire }

/// Something that is always on the screen while one plays.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Piece {
    pub show: Shows,
    #[serde(default)]
    pub at: Corner,
    #[serde(default)]
    pub colour: Option<String>,
    /// What is written over it or beside it.
    #[serde(default)]
    pub name: Option<String>,
    /// A bar of somebody's hearts is there all the time, and not only while they are after you or hurt.
    #[serde(default)]
    pub always: bool,
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Shows {
    /// Your own.
    Hearts,
    Bar(BarOf),
    /// A count, by its name in the rules.
    Number(String),
    /// Words, in which a count between { and } is its number.
    Words(String),
    /// What a key does, to press with the pointer too.
    Button { key: String },
    /// A small map of what is round you.
    Map,
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum BarOf { /** The hearts of the nearest of a kind. */ Hearts(String), /** How long what this key does still rests. */ Rest(String), /** How far a count is. */ Count { what: String, full: i64 } }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
pub enum Corner {
    #[default] #[serde(rename = "top left")] TopLeft, #[serde(rename = "top")] Top, #[serde(rename = "top right")] TopRight, #[serde(rename = "left")] Left, #[serde(rename = "right")] Right,
    #[serde(rename = "bottom left")] BottomLeft, #[serde(rename = "bottom")] Bottom, #[serde(rename = "bottom right")] BottomRight,
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Health {
    pub has: u32,
    /// How many of them each kind takes that hits it. When none is named, all take one.
    #[serde(default)]
    pub takes: BTreeMap<String, u32>,
    /// What it does when it has none left, and the kind it leaves there.
    #[serde(default)]
    pub then: Ends,
    #[serde(default)]
    pub leaves: Option<String>,
    #[serde(default = "a_while")]
    pub lies: f64,
}
fn a_while() -> f64 { 6.0 }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Ends { #[default] Bursts, Vanishes, /** Falls over limp, and lies there for `lies` seconds. */ GoesLimp, /** Only what the rules say. */ Stays }
/// Something one can do by pressing a key, and how long it rests before it can be done again, in seconds.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Can { pub key: String, pub to: Feat, #[serde(default = "quarter")] pub rest: f64 }
fn quarter() -> f64 { 0.25 }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Feat {
    Throw { what: String, #[serde(default = "quick")] speed: f64, #[serde(default)] at: Toward, #[serde(default)] drops: bool },
    Swing { #[serde(default = "arm")] reach: f64, #[serde(default = "one")] takes: u32 },
    Dash { #[serde(default = "leap")] far: f64 },
    /// As long as it is held, what comes from ahead does not hurt.
    Block,
    /// Picks up what can fall; again, and it is put down, or thrown while one runs.
    Carry,
    Make { what: String },
}
fn quick() -> f64 { 16.0 }
fn arm() -> f64 { 1.5 }
fn leap() -> f64 { 4.0 }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Toward { /** Where the mouse is, or the middle of what one sees. */ #[default] Point, /** The way one faces. */ Ahead }
/// The keys that can be chosen. Those that run, jump and begin again are taken.
pub const KEYS: &[&str] = &["left click", "right click", "shift", "ctrl", "tab", "enter", "b", "c", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p", "q", "t", "u", "v", "x", "y", "z", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
/// How something with wheels goes. Its weight is its body's `kg`.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Drive {
    /// Metres a second at most, and how many more each second.
    pub speed: f64,
    pub quick: f64,
    /// How well it holds the road: 1 for a good car on a dry one.
    pub grip: f64,
    /// How much its back goes out in a sharp bend, from 0 to 1.
    pub slides: f64,
    /// It goes along the nearest road by itself.
    pub itself: bool,
    /// One can get in and out of it.
    pub enter: bool,
}
impl Default for Drive { fn default() -> Self { Drive { speed: 25.0, quick: 7.0, grip: 1.0, slides: 0.3, itself: false, enter: false } } }

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Mind {
    /// What it does while it sees nobody.
    pub alone: Alone,
    /// How far it sees, in metres, all round but not through what is solid.
    pub sees: f64,
    pub then: Then,
    /// What it does once it has lost you.
    pub after: After,
    /// Metres a second when it hurries; on its round it goes at less than half of that.
    pub speed: f64,
    /// What it says, one after another, each time it meets you.
    pub says: Vec<String>,
    /// The kind it throws.
    pub throws: Option<String>,
}
impl Default for Mind {
    fn default() -> Self { Mind { alone: Alone::Round, sees: 6.0, then: Then::Chases, after: After::GoesHome, speed: 3.4, says: Vec::new(), throws: None } }
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Alone { /** Through the places of its `round`, and about its own place when it has none. */ #[default] Round, Stands, Wanders }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Then { #[default] Chases, Flees, Follows, Talks, Throws, /** The others of its kind come too. */ Calls, Nothing }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum After { #[default] GoesHome, StaysThere }

/// What someone made in 3D can be seen doing, as `does` has it.
pub const DOES: [&str; 12] = ["stand", "walk", "run", "jump", "fall", "climb", "cheer", "block", "throw", "swing", "hurt", "dash"];
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Look {
    /// 3D's own scene objects, as its files have them.
    pub objects: Vec<Object>,
    /// Made by rule, in place of objects (make.rs): they are worked out as the file is read.
    pub made: Option<crate::make::Recipe>,
    /// Who someone is, as the person maker has it. Mobius makes the model from this; the engine does not read it.
    pub person: Option<serde_json::Value>,
    /// A model made in 3D (glTF), with its moves by name.
    pub model: Option<String>,
    /// The moves it has, and how fast each takes it in metres a second: 0 for one done on the spot.
    pub moves: BTreeMap<String, f64>,
    /// Which of its moves is for what, where the names do not say so: `{ "walk": "Stroll_A" }`. An empty one is none.
    pub does: BTreeMap<String, String>,
    /// How someone with bones stands, walks and runs, by the name of one of the ways the engine has (ways.rs), in place of the
    /// model's own moves for it.
    pub way: Option<String>,
    /// Someone with bones is not helped by the engine: feet on slopes, leaning, looking at who is near.
    pub stiff: bool,
    /// How they feel (moods.json), until a rule says another way or they meet somebody.
    pub mood: Option<String>,
    /// How loose someone's long hair and skirt are, from 0, held close, to 1.
    pub sways: Option<f64>,
    /// In a flat game: it is a picture, or drawings one after the other.
    pub drawn: Option<Drawing>,
    /// In a flat game: ground that is painted square by square.
    pub ground: Option<Tiles>,
    /// The light it gives while it is lit.
    pub light: Option<Lamp>,
    /// Small things that grow on it, only to look at.
    pub grows: Vec<Grows>,
}
/// Something drawn, standing with the middle of its foot at its place.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Drawing {
    pub wide: f64,
    pub high: f64,
    /// What it does, by name, as a model's moves are called: stand, walk, run, jump, fall, climb, cheer, and `lit` for what it is
    /// once it is lit. Drawn looking to the right.
    pub moves: BTreeMap<String, Strip>,
}
/// A picture written as SVG, or what is wrong with it. Nothing outside it is read, and there are no words in it.
pub fn drawing(svg: &[u8]) -> Result<usvg::Tree, String> {
    let text = std::str::from_utf8(svg).map_err(|_| "it is not text, which an SVG is.".to_owned())?;
    if text.contains("<text") { return Err("words can't be drawn in a picture: a rule can say them, or draw the letters as paths.".into()) }
    // A picture in it could name any file on the computer.
    let none = usvg::Resolvers { image_href: usvg::ImageHrefResolver { resolve_data: Box::new(|_, _, _, _| None), resolve_string: Box::new(|_, _, _| None) } };
    let tree = usvg::Tree::from_str(text, &usvg::Options::default(), &none).map_err(|e| format!("it can't be read as SVG: {e}."))?;
    if tree.root().children().is_empty() { return Err("there is nothing drawn in it.".into()) }
    Ok(tree)
}
/// One picture with drawings of one size side by side, from the left.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Strip {
    pub picture: String,
    #[serde(default = "one")]
    pub drawings: u32,
    /// How many of them are shown in a second.
    #[serde(default = "eight")]
    pub a_second: f64,
    /// What it is called in Mobius's Paint, where it is drawn. Only Mobius asks.
    #[serde(default)]
    pub paint: Option<String>,
}
fn eight() -> f64 { 8.0 }
/// A picture of a patch of ground with its edges: so many squares along and down. The outer ones are its edges and corners.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Tiles {
    pub picture: String,
    #[serde(default = "three")]
    pub squares: [u32; 2],
    #[serde(default)]
    pub paint: Option<String>,
}
fn three() -> [u32; 2] { [3, 3] }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lamp {
    pub at: V3,
    pub colour: String,
    pub power: f64,
    #[serde(default = "far")]
    pub far: f64,
    /// A beam that goes round, in turns a minute, rather than a light to all sides.
    #[serde(default)]
    pub beam: Option<f64>,
    /// It burns from the beginning, and not only while it is lit.
    #[serde(default)]
    pub always: bool,
}
fn far() -> f64 { 8.0 }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Grows {
    /// The object it grows on, by name: on the parts of it that face up.
    pub on: String,
    pub count: usize,
    /// One of them: its foot at 0, 0, 0.
    pub objects: Vec<Object>,
    #[serde(default)]
    pub seed: u64,
}

/// One of 3D's scene objects. What only 3D uses (its id, group and keys) is not kept in a game.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Object {
    #[serde(default)]
    pub name: String,
    pub kind: Shape,
    #[serde(default)]
    pub at: V3,
    /// Degrees about x, then y, then z.
    #[serde(default)]
    pub turn: V3,
    #[serde(default = "ones")]
    pub scale: V3,
    #[serde(default)]
    pub material: Material,
    #[serde(default)]
    pub smooth: bool,
    #[serde(default)]
    pub mesh: Option<Mesh>,
    #[serde(default)]
    pub modifiers: Vec<Modifier>,
    /// Only while it is lit: another colour, and how much light it gives off.
    #[serde(default)]
    pub lit: Option<LitLook>,
    /// How far along it, in metres, its picture begins, so that two boards made alike are not the same. Never in a file.
    #[serde(skip)]
    pub lies: V3,
}
impl Default for Object { fn default() -> Self { Object { name: String::new(), kind: Shape::Cube, at: [0.0; 3], turn: [0.0; 3], scale: [1.0; 3], material: Material::default(), smooth: false, mesh: None, modifiers: Vec::new(), lit: None, lies: [0.0; 3] } } }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Shape { Cube, Sphere, Cylinder, Cone, Torus, Plane, Mesh }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Material {
    pub colour: String, pub metal: f64, pub rough: f64, pub emit: f64,
    /// A picture that repeats over it, by its file in the game (`pictures/bricks.png`), in its own colours. `colour` is what it is
    /// without one.
    pub picture: Option<String>,
    /// How many metres one picture covers before it comes again: 1, or what the surface was photographed at.
    pub across: Option<f64>,
    /// A surface it is made of, by its name (surfaces.rs): how it looks, how it catches the light and how rough it is, all
    /// from pictures. It goes before `picture`, `metal` and `rough`.
    pub made_of: Option<String>,
    /// How deep that surface's bumps look and how much it shines, each 1 as it was photographed, up to 2; and a colour it is
    /// tinted with.
    pub bumps: f64, pub shine: f64, pub tint: Option<String>,
}
impl Material {
    pub fn covers(&self) -> f64 { self.across.or_else(|| Some(crate::surfaces::named(self.made_of.as_deref()?)?.across)).unwrap_or(1.0).max(0.01) }
}
impl Default for Material {
    fn default() -> Self { Material { colour: "#c8c8c8".into(), metal: 0.0, rough: 0.5, emit: 0.0, picture: None, across: None, made_of: None, bumps: 1.0, shine: 1.0, tint: None } }
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LitLook { pub colour: String, pub emit: f64 }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Mesh { pub positions: Vec<f64>, pub indices: Vec<u32> }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Modifier { Bevel { width: f64, #[serde(default = "one")] segments: u32 } }
fn one() -> u32 { 1 }

impl Object {
    pub fn pose(&self) -> Pose { Pose::from_parts(Vector::from(self.at), turned(self.turn)) }
    pub fn bevel(&self) -> Option<(f64, u32)> {
        self.modifiers.iter().map(|Modifier::Bevel { width, segments }| (*width, (*segments).clamp(1, 12))).find(|(w, _)| *w > 0.0)
    }
}
/// 3D's turn: degrees about x, then y, then z.
pub fn turned(turn: V3) -> Rotation {
    let [x, y, z] = turn.map(f64::to_radians);
    Rotation::from_rotation_z(z) * Rotation::from_rotation_y(y) * Rotation::from_rotation_x(x)
}

impl Kind {
    /// Works out the shapes of what is made by rule.
    fn make(&mut self) -> Result<(), String> {
        let Some(recipe) = &self.look.made else { return Ok(()) };
        if !self.look.objects.is_empty() || self.look.model.is_some() { return Err("it is “made”, and has “objects” or a “model” too: it is one of them.".into()) }
        let made = crate::make::make(recipe)?;
        self.look.objects = made.looks;
        self.body.solid.get_or_insert(made.solid);
        Ok(())
    }
    /// Made of shapes of its own, with no model and no drawing in their place.
    pub fn is_shapes(&self) -> bool { self.look.model.is_none() && self.look.drawn.is_none() && !self.look.objects.is_empty() }
    /// The surfaces it is made of.
    pub fn surfaces(&self) -> impl Iterator<Item = &str> { self.look.objects.iter().filter_map(|o| o.material.made_of.as_deref()) }
    /// The pictures on it and on what grows on it.
    pub fn pictures(&self) -> impl Iterator<Item = &str> {
        let drawn = self.look.drawn.iter().flat_map(|d| d.moves.values()).map(|s| &*s.picture).chain(self.look.ground.iter().map(|t| &*t.picture));
        self.look.objects.iter().chain(self.look.grows.iter().flat_map(|g| &g.objects)).filter_map(|o| o.material.picture.as_deref()).chain(drawn)
    }
}

/// What a thing is to the touch.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Body {
    #[serde(rename = "as")]
    pub does: Does,
    /// What it is solid as, when that is simpler than how it looks.
    pub solid: Option<Vec<Object>>,
    pub kg: Option<f64>,
    pub bounce: Option<f64>,
    pub grip: Option<f64>,
    /// How near its middle counts as touching it, in metres, when that is further than its solid parts.
    pub near: Option<f64>,
    /// One comes through it from below and stands on it, as on a shelf; down goes down through it again.
    pub from_below: bool,
    /// Painted ground that one climbs, and is not stopped by.
    pub climb: bool,
    /// What it is to walk on, for how steps sound.
    pub ground: Option<Ground>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Ground { Grass, Stone, Wood, Snow }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Does {
    /// Nothing touches it: clouds, light.
    #[default]
    Nothing,
    Stays,
    Falls,
}

/// What stands in one square.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Square { pub version: u32, pub things: Vec<Stands> }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Stands {
    /// Its own name in the game, which no other thing has.
    pub id: String,
    pub kind: String,
    pub at: V3,
    #[serde(default)]
    pub turn: V3,
    #[serde(default = "single")]
    pub size: f64,
    /// It goes there and back: how far, and how many seconds there and back take.
    #[serde(default)]
    pub travels: Option<Travels>,
    /// The places it walks to one after another, from its own and back to it, each from its own in metres.
    #[serde(default)]
    pub round: Vec<V3>,
    /// What was shaped of it by hand, stroke by stroke (ground.rs).
    #[serde(default)]
    pub ground: Vec<crate::ground::Stroke>,
    /// What holds it (held.rs).
    #[serde(default)]
    pub held: Option<HeldBy>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Holds { Hinge, Rope, Fixed }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HeldBy {
    pub by: Holds,
    /// The thing that holds it; without one, the world does.
    #[serde(default)]
    pub to: Option<String>,
    /// Where on it, from its own place in its own metres, before it is turned or made larger.
    #[serde(default)]
    pub at: V3,
    /// A hinge: the line it turns round, as it lies in the thing.
    #[serde(default = "upright")]
    pub axis: V3,
    /// A hinge: how far it opens to each side, in degrees from how it stands. Without it, all the way round.
    #[serde(default)]
    pub opens: Option<[f64; 2]>,
    /// A hinge: it goes back to how it stands.
    #[serde(default)]
    pub shuts: bool,
    /// A hinge: it turns by itself, so many times a minute.
    #[serde(default)]
    pub spins: Option<f64>,
    /// It keeps swinging by itself, so many degrees to each side.
    #[serde(default)]
    pub swings: Option<f64>,
    /// How hard a hinge is to move, from 0 to 1.
    #[serde(default)]
    pub hard: f64,
    /// A rope: where it hangs from, from where the thing stands.
    #[serde(default)]
    pub from: V3,
    /// A rope: how long it is, when that is longer than it is from there to the thing.
    #[serde(default)]
    pub long: Option<f64>,
    /// A rope: how thick, in metres, and its colour.
    #[serde(default = "a_rope")]
    pub thick: f64,
    #[serde(default)]
    pub colour: Option<String>,
}
fn a_rope() -> f64 { 0.05 }
fn upright() -> V3 { [0.0, 0.0, 1.0] }
fn single() -> f64 { 1.0 }
impl Stands {
    /// One of a kind with nothing of its own.
    pub fn new(id: &str, kind: &str, at: Vector) -> Stands { Stands { id: id.to_owned(), kind: kind.to_owned(), at: at.into(), turn: [0.0; 3], size: 1.0, travels: None, round: Vec::new(), ground: Vec::new(), held: None } }
}
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Travels { pub by: V3, pub seconds: f64 }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RulesFile { pub version: u32, pub rules: Vec<Rule> }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rule {
    /// The level it is for; without one, all of them.
    #[serde(default, rename = "in")]
    pub level: Option<String>,
    pub when: When,
    /// Only when this is so as well.
    #[serde(default, rename = "if")]
    pub only: Option<When>,
    #[serde(rename = "do")]
    pub does: Vec<Do>,
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum When {
    /// The one you play touches a thing of this kind; with `first_time`, once for each of them.
    Touches { what: String, #[serde(default)] first_time: bool },
    /// A count gets as far as this.
    Counted { what: String, reaches: i64 },
    /// Every thing of this kind is lit.
    AllLit(String),
    /// The one you play is lower than this.
    FallsBelow(f64),
    /// The one you play comes down on top of one of this kind.
    LandsOn(String),
    /// One of this kind sees you.
    Sees(String),
    /// Again and again, with this many seconds between.
    Every(f64),
    /// Something you throw or swing hits one of this kind.
    Hits(String),
    /// One of this kind has no hearts left.
    RunsOut(String),
    /// A key is pressed, by its name in `KEYS`.
    Pressed(String),
    /// You come in from a race, as this one or better: 1 is first.
    Finishes(u32),
    // These are only asked, in `if` and `choose`: they are so or not, and do not happen.
    /// `it`, or every one of a kind, is lit.
    Lit(String),
    /// This many hearts are left, or fewer.
    HeartsLeft(u32),
    /// So often, from 0 (never) to 1 (always).
    Chance(f64),
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Do {
    /// `it` is the thing that was touched; any other word is a kind, and means all of them.
    Light(String),
    Dark(String),
    Vanish(String),
    /// Something new of a kind: at `it`, at `you`, or at any one of a kind; not when there are so many already.
    Make { what: String, #[serde(default = "it")] at: String, #[serde(default)] most: Option<u32> },
    /// Takes a heart from what was touched, or from every one of a kind.
    Hurt(String),
    Play(String),
    Count(String),
    Say(String),
    /// Back to the last firm ground stood on.
    GoBack,
    /// Back to where the level starts, or to the last place that was kept.
    BackToStart,
    /// From here on, this is where one goes back to, and where the game goes on another day.
    Keep,
    LoseHeart,
    GainHeart,
    /// On to another level.
    GoTo(String),
    Win,
    /// This many less of a count, and never fewer than none.
    Take { what: String, how_many: i64 },
    /// What moves by itself is afraid of you for a while.
    RunsAway(String),
    /// How somebody feels from now on: `it`, `you` or a kind, and the name of a mood.
    Feels { who: String, mood: String },
    /// Somebody says it: `it`, `you`, or the nearest of a kind.
    Speaks { who: String, words: String },
    /// The picture shakes.
    Shake,
    /// A script: `scripts/<name>.js`.
    Run(String),
    /// What comes after this happens so many seconds later.
    Wait(f64),
    /// One or the other, and then on with what comes after.
    Choose { #[serde(rename = "if")] only: When, #[serde(default)] yes: Vec<Do>, #[serde(default)] no: Vec<Do> },
}

fn it() -> String { "it".into() }

/// A whole game, read and checked.
#[derive(Clone, Debug)]
pub struct Pack {
    pub game: Game,
    pub kinds: Vec<Kind>,
    names: BTreeMap<String, usize>,
    pub squares: BTreeMap<(i32, i32), Vec<Stands>>,
    /// In a flat game: this level's sheet, and the ground painted on it.
    pub sheet: Arc<Sheet>,
    pub painted: Arc<Painted>,
    pub rules: Vec<Rule>,
    /// What rules run that are written as code, by their names.
    pub scripts: BTreeMap<String, Arc<crate::code::Script>>,
    /// The names of the sounds there are, without their endings, and their files.
    pub sounds: BTreeMap<String, String>,
    /// The lines there is a voice for, by the paths of their sounds (voices.rs).
    pub voices: std::collections::BTreeSet<String>,
    /// Which level this is: `game` and `squares` are as they are there.
    pub level: String,
    /// Every level by its name, the first one too.
    pub levels: Arc<BTreeMap<String, Inside>>,
}
/// A level as its files have it.
#[derive(Clone, Debug)]
pub struct Inside { pub own: Level, squares: Arc<BTreeMap<(i32, i32), Vec<Stands>>>, sheet: Arc<Sheet>, painted: Arc<Painted> }

fn json<T: DeserializeOwned>(files: &dyn Files, path: &str) -> Result<T, String> {
    #[derive(Deserialize)]
    struct Versioned { version: Option<u32> }
    let bytes = files.read(path).ok_or_else(|| format!("{path} is missing."))?;
    let read = |e: serde_json::Error| format!("{path}: {e}");
    match serde_json::from_slice::<Versioned>(&bytes).map_err(read)?.version {
        None => return Err(format!("{path} does not say its version.")),
        Some(v) if v > VERSION => return Err(format!("{path} was made with a newer Play (version {v}; this one reads up to {VERSION}).")),
        Some(_) => {}
    }
    serde_json::from_slice(&bytes).map_err(read)
}

fn squares(files: &dyn Files, folder: &str) -> Result<BTreeMap<(i32, i32), Vec<Stands>>, String> {
    let mut all = BTreeMap::new();
    for name in files.list(folder) {
        let Some(stem) = name.strip_suffix(".json") else { continue };
        let at = stem.split_once('_').and_then(|(x, y)| Some((x.parse().ok()?, y.parse().ok()?))).ok_or_else(|| format!("{folder}/{name}: a square's file is named for its place, such as 0_-1.json."))?;
        all.insert(at, json::<Square>(files, &format!("{folder}/{name}"))?.things);
    }
    Ok(all)
}

impl Pack {
    pub fn read(files: &dyn Files) -> Result<Pack, String> {
        let mut game: Game = json(files, "game.json")?;
        // A flat game is seen straight from the side.
        if game.flat.is_some() {
            let usual = Camera { view: View::Side, back: 17.0, down: 0.0, wide: 36.0 };
            game.camera = if game.camera == Camera::default() { usual } else { Camera { view: View::Side, down: 0.0, ..game.camera } };
        }
        let mut pack = Pack { game, kinds: Vec::new(), names: BTreeMap::new(), squares: BTreeMap::new(), sheet: Arc::default(), painted: Arc::default(), rules: Vec::new(), scripts: BTreeMap::new(), sounds: BTreeMap::new(), voices: files.list("voices").into_iter().map(|n| format!("voices/{n}")).collect(), level: FIRST.to_owned(), levels: Arc::default() };
        for name in files.list("kinds") {
            let Some(stem) = name.strip_suffix(".json") else { continue };
            let mut kind: Kind = json(files, &format!("kinds/{name}"))?;
            kind.make().map_err(|why| format!("kinds/{name}: {why}"))?;
            pack.add_kind(stem, kind);
        }
        let models = files.list("models");
        for (kind, path) in pack.names.iter().filter_map(|(n, k)| Some((n, pack.kinds[*k].look.model.as_ref()?))) {
            if !models.iter().any(|m| path.strip_prefix("models/") == Some(m.as_str())) { return Err(format!("kinds/{kind}.json: there is no model “{path}” in the game.")) }
        }
        let pictures = files.list("pictures");
        for p in pictures.iter().filter(|p| p.ends_with(".svg")) { if let Some(svg) = files.read(&format!("pictures/{p}")) { drawing(&svg).map_err(|why| format!("pictures/{p}: {why}"))?; } }
        for (kind, path) in pack.names.iter().flat_map(|(n, k)| pack.kinds[*k].pictures().map(move |p| (n, p))) {
            if !pictures.iter().any(|p| path.strip_prefix("pictures/") == Some(p.as_str())) { return Err(format!("kinds/{kind}.json: there is no picture “{path}” in the game.")) }
        }
        for (kind, id) in pack.names.iter().flat_map(|(n, k)| pack.kinds[*k].surfaces().map(move |s| (n, s))) { crate::surfaces::check(files, id).map_err(|why| format!("kinds/{kind}.json: {why}"))? }
        if let Some((kind, _)) = pack.names.iter().find(|(_, k)| pack.kinds[**k].look.sways.is_some_and(|s| !(0.0..=1.0).contains(&s))) { return Err(format!("kinds/{kind}.json: “sways” is from 0 to 1.")) }
        for (kind, voice) in pack.names.iter().filter_map(|(n, k)| Some((n, pack.kinds[*k].voice.as_ref()?))) { if let Some(why) = voice.wrong() { return Err(format!("kinds/{kind}.json: {why}")) } }
        for (kind, mood) in pack.names.iter().filter_map(|(n, k)| Some((n, pack.kinds[*k].look.mood.as_ref()?))) { crate::moods::named(mood).map_err(|why| format!("kinds/{kind}.json: {why}"))?; }
        for (kind, way) in pack.names.iter().filter_map(|(n, k)| Some((n, pack.kinds[*k].look.way.as_ref()?))) { crate::ways::check(way).map_err(|why| format!("kinds/{kind}.json: {why}"))? }
        for name in files.list("scripts") {
            let Some(stem) = name.strip_suffix(".js") else { continue };
            let text = files.read(&format!("scripts/{name}")).and_then(|b| String::from_utf8(b).ok()).ok_or_else(|| format!("scripts/{name} could not be read."))?;
            pack.scripts.insert(stem.to_owned(), Arc::new(crate::code::read(stem, &text)?));
        }
        pack.squares = squares(files, "squares")?;
        for (name, _) in crate::sounds::LIBRARY { pack.sounds.insert((*name).to_owned(), crate::sounds::path(name)); }
        for name in files.list("sounds") {
            if let Some((stem, _)) = name.rsplit_once('.') { pack.sounds.insert(stem.to_owned(), format!("sounds/{name}")); }
        }
        if files.read("rules.json").is_some() { pack.rules = json::<RulesFile>(files, "rules.json")?.rules }
        let sheet = |pack: &Pack, folder: &str| -> Result<(Arc<Sheet>, Arc<Painted>), String> {
            let path = format!("{folder}flat.json");
            if files.read(&path).is_none() { return Ok(Default::default()) }
            if pack.game.flat.is_none() { return Err(format!("{path} is there, and game.json does not say that the game is “flat”.")) }
            let read: Sheet = json(files, &path)?;
            let painted = read.read(pack).map_err(|why| format!("{path}: {why}"))?;
            for l in &read.layers { if !pictures.iter().any(|p| l.picture.strip_prefix("pictures/") == Some(p.as_str())) { return Err(format!("{path}: there is no picture “{}” in the game.", l.picture)) } }
            Ok((Arc::new(read), Arc::new(painted)))
        };
        (pack.sheet, pack.painted) = sheet(&pack, "")?;
        let g = &pack.game;
        let first = Inside { own: Level { version: g.version, name: g.level.clone().unwrap_or_else(|| g.name.clone()), start: g.start, facing: g.facing, sky: Some(g.sky.clone()), music: g.music.clone() }, squares: Arc::new(pack.squares.clone()), sheet: pack.sheet.clone(), painted: pack.painted.clone() };
        let mut levels = BTreeMap::from([(FIRST.to_owned(), first)]);
        for name in files.list("levels") {
            let at = format!("levels/{name}");
            // A folder that a level was taken out of is no level.
            if files.read(&format!("{at}/level.json")).is_none() && files.list(&format!("{at}/squares")).is_empty() { continue }
            if name == FIRST { return Err(format!("{at}: “{FIRST}” is the level the game starts in, in squares/; give this one another name.")) }
            let (mut own_sheet, painted) = sheet(&pack, &format!("{at}/"))?;
            if own_sheet.layers.is_empty() { own_sheet = Arc::new(Sheet { layers: pack.sheet.layers.clone(), ..(*own_sheet).clone() }) }
            levels.insert(name, Inside { own: json(files, &format!("{at}/level.json"))?, squares: Arc::new(squares(files, &format!("{at}/squares"))?), sheet: own_sheet, painted });
        }
        pack.levels = Arc::new(levels);
        pack.check()?;
        for name in pack.levels.keys().filter(|n| *n != FIRST) { pack.at(name).ok_or("A level is missing.")?.check()? }
        Ok(pack)
    }

    /// The same game in another of its levels.
    pub fn at(&self, level: &str) -> Option<Pack> {
        let Inside { own, squares, sheet, painted } = self.levels.get(level)?;
        let first = &self.levels.get(FIRST)?.own;
        let mut pack = Pack { level: level.to_owned(), squares: (**squares).clone(), sheet: sheet.clone(), painted: painted.clone(), ..self.clone() };
        (pack.game.start, pack.game.facing) = (own.start, own.facing);
        pack.game.sky = own.sky.clone().or_else(|| first.sky.clone()).unwrap_or_default();
        pack.game.music = own.music.clone().or_else(|| first.music.clone());
        Some(pack)
    }
    /// Where this level's own files are.
    fn folder(&self) -> String { if self.level == FIRST { String::new() } else { format!("levels/{}/", self.level) } }

    pub fn add_kind(&mut self, name: &str, kind: Kind) {
        self.names.insert(name.to_owned(), self.kinds.len());
        self.kinds.push(kind);
    }
    pub fn kind(&self, name: &str) -> Option<usize> { self.names.get(name).copied() }
    /// The file name of a kind, without its ending: what rules and squares call it.
    pub fn name_of(&self, kind: usize) -> &str { self.names.iter().find(|(_, k)| **k == kind).map_or("", |(n, _)| n) }
    /// The keys this game uses besides the usual ones, in the order `player::Keys::feats` has them.
    pub fn keys(&self) -> Vec<&str> {
        let mut all: Vec<&str> = Vec::new();
        let own = self.kind(&self.game.play).map(|k| self.kinds[k].can.iter().map(|c| &*c.key)).into_iter().flatten();
        for k in own.chain(self.rules.iter().filter_map(|r| if let When::Pressed(k) = &r.when { Some(&**k) } else { None })) { if !all.contains(&k) { all.push(k) } }
        all
    }
    /// Every picture it has on something, in any of its levels.
    pub fn pictures(&self) -> std::collections::BTreeSet<&str> { self.kinds.iter().flat_map(Kind::pictures).chain(self.levels.values().flat_map(|l| &l.sheet.layers).map(|l| &*l.picture)).collect() }
    /// Every surface something in it is made of.
    pub fn surfaces(&self) -> std::collections::BTreeSet<&str> { self.kinds.iter().flat_map(Kind::surfaces).collect() }
    /// The ways its people move.
    pub fn ways(&self) -> std::collections::BTreeSet<&str> { self.kinds.iter().filter_map(|k| k.look.way.as_deref()).collect() }
    /// The photographed skies of its levels.
    pub fn skies(&self) -> std::collections::BTreeSet<&str> { self.levels.values().filter_map(|l| l.own.sky.as_ref()?.real.as_deref()).chain(self.game.sky.real.as_deref()).collect() }
    /// Everything that stands in the game.
    pub fn stands(&self) -> impl Iterator<Item = &Stands> { self.squares.values().flatten() }
    /// The square a place is in.
    pub fn square_of(&self, at: Vector) -> (i32, i32) {
        ((at.x / self.game.square).floor() as i32, (at.y / self.game.square).floor() as i32)
    }

    /// Everything a game says that cannot be, named so that it can be put right.
    /// Whether what happens when is the same in both.
    pub fn same_rules(&self, other: &Pack) -> bool { self.rules == other.rules && self.scripts == other.scripts }
    pub fn check(&self) -> Result<(), String> {
        let g = &self.game;
        let fine = |v: &[f64]| v.iter().all(|x| x.is_finite());
        if !(8.0..=4096.0).contains(&g.square) { return Err("game.json: a square is from 8 to 4096 metres wide.".into()) }
        if !(1.0..=20_000.0).contains(&g.reach) { return Err("game.json: reach is from 1 to 20000 metres.".into()) }
        if !(0.1..=100.0).contains(&g.moves.speed) || !(0.0..=100.0).contains(&g.moves.jump) { return Err("game.json: speed is from 0.1 to 100 metres a second, and jump from 0 to 100 metres.".into()) }
        if !(2.0..=100.0).contains(&g.moves.quick) { return Err("game.json: quick is how fast one gets to one's speed, from 2 (very heavy) to 100; 38 is at once, and 10 is as people do.".into()) }
        if !(1..=5).contains(&g.moves.jumps) { return Err("game.json: jumps is how many times one jumps before one stands again, from 1 to 5.".into()) }
        if g.flat.is_some_and(|f| !(0.1..=20.0).contains(&f.square)) { return Err("game.json: a square of a flat game's ground is from 0.1 to 20 metres wide.".into()) }
        self.game.lens.check().map_err(|why| format!("game.json: {why}"))?;
        for (id, l) in self.levels.iter() { if let Some(sky) = &l.own.sky { crate::skies::check(sky).map_err(|why| format!("{}: {why}", if id == FIRST { "game.json".to_owned() } else { format!("levels/{id}/level.json") }))? } }
        for (name, &k) in &self.names {
            let look = &self.kinds[k].look;
            let wrong = |why: &str| Err(format!("kinds/{name}.json: {why}"));
            if let Some(word) = look.does.keys().find(|w| !DOES.contains(&w.as_str())) { return Err(format!("kinds/{name}.json: “{word}” in “does” is nothing one does; it is one of {}.", DOES.join(", "))) }
            if let Some(d) = &look.drawn {
                if !(0.01..=500.0).contains(&d.wide) || !(0.01..=500.0).contains(&d.high) { return wrong("it is drawn from 0.01 to 500 metres wide and high.") }
                if d.moves.is_empty() { return wrong("it is drawn, and “moves” has no picture; one that only stands there has “stand”.") }
                if d.moves.values().any(|s| !(1..=64).contains(&s.drawings) || !(0.1..=60.0).contains(&s.a_second)) { return wrong("a picture has 1 to 64 drawings side by side, and 0.1 to 60 are shown in a second.") }
            }
            if look.ground.as_ref().is_some_and(|t| t.squares.iter().any(|n| !(1..=32).contains(n))) { return wrong("a picture of ground is 1 to 32 squares along and down.") }
            if g.flat.is_none() && (look.drawn.is_some() || look.ground.is_some()) { return wrong("it is drawn, and that is for a flat game: game.json has “flat” then.") }
        }
        if self.kind(&g.play).is_none() { return Err(format!("game.json: you play “{}”, and there is no kinds/{}.json.", g.play, g.play)) }
        if let Some(song) = &g.music && !self.sounds.contains_key(song) { return Err(format!("{}: there is no song “{song}” in sounds.", if self.level == FIRST { "game.json".into() } else { format!("{}level.json", self.folder()) })) }
        for (name, &k) in &self.names {
            let kind = &self.kinds[k];
            let grown = kind.look.grows.iter().flat_map(|g| &g.objects);
            for o in kind.look.objects.iter().chain(kind.body.solid.iter().flatten()).chain(grown) {
                if !fine(&o.at) || !fine(&o.turn) || !fine(&o.scale) { return Err(format!("kinds/{name}.json: “{}” has a number that is not one.", o.name)) }
                let good = o.mesh.as_ref().is_some_and(|m| fine(&m.positions) && m.positions.len() % 3 == 0 && m.indices.len() % 3 == 0 && !m.indices.is_empty() && m.indices.iter().all(|&i| (i as usize) < m.positions.len() / 3));
                if o.kind == Shape::Mesh && !good { return Err(format!("kinds/{name}.json: the corners and triangles of “{}” do not fit together.", o.name)) }
            }
            for grows in &kind.look.grows {
                if !kind.look.objects.iter().any(|o| o.name == grows.on) { return Err(format!("kinds/{name}.json: something grows on “{}”, which is not one of its objects.", grows.on)) }
            }
        }
        for (name, &k) in &self.names {
            let Some(mind) = &self.kinds[k].mind else { continue };
            let wrong = |why: &str| Err(format!("kinds/{name}.json: {why}"));
            if !(0.0..=200.0).contains(&mind.sees) || !(0.1..=30.0).contains(&mind.speed) { return wrong("it sees from 0 to 200 metres, and its speed is from 0.1 to 30 metres a second.") }
            if mind.then == Then::Talks && mind.says.is_empty() { return wrong("it talks, and its mind has nothing in “says”.") }
            if mind.then == Then::Throws && mind.throws.as_ref().is_none_or(|t| self.kind(t).is_none()) { return wrong("it throws, and “throws” does not name a kind there is.") }
        }
        for (name, &k) in &self.names {
            let Some(d) = &self.kinds[k].drive else { continue };
            let wrong = |why: &str| Err(format!("kinds/{name}.json: {why}"));
            if !(1.0..=120.0).contains(&d.speed) || !(0.5..=40.0).contains(&d.quick) { return wrong("it drives at 1 to 120 metres a second, and gets quicker by 0.5 to 40 each second.") }
            if !(0.1..=3.0).contains(&d.grip) || !(0.0..=1.0).contains(&d.slides) { return wrong("its grip is from 0.1 to 3, and how much it slides from 0 to 1.") }
            if self.kinds[k].mind.is_some() { return wrong("it has a “mind” and a “drive”; what drives by itself has “itself”: true in its “drive”.") }
        }
        for (name, &k) in &self.names {
            let kind = &self.kinds[k];
            let wrong = |why: String| Err(format!("kinds/{name}.json: {why}"));
            let no = |k: &String| self.kind(k).is_none();
            if let Some(h) = &kind.hearts {
                if !(0.5..=600.0).contains(&h.lies) { return wrong("who goes limp lies there from 0.5 to 600 seconds.".into()) }
                if !(1..=1000).contains(&h.has) { return wrong("it has from 1 to 1000 hearts.".into()) }
                if let Some(k) = h.takes.keys().chain(&h.leaves).find(|k| no(k)) { return wrong(format!("its hearts name “{k}”, and there is no such kind.")) }
            }
            for f in kind.feels.values() {
                if !(0.0..=1.0).contains(&f.much) || !(0.0..=1.0).contains(&f.shakes) || !(0.0..=0.5).contains(&f.stops) { return wrong("how much it shows and shakes is from 0 to 1, and it stops for up to 0.5 seconds.".into()) }
                if let Some(s) = f.play.as_ref().filter(|s| !self.sounds.contains_key(*s)) { return wrong(format!("there is no sound called “{s}”.")) }
            }
            if kind.can.len() > 16 { return wrong("it can do up to 16 things.".into()) }
            for (n, c) in kind.can.iter().enumerate() {
                if !KEYS.contains(&&*c.key) { return wrong(format!("“{}” is not a key that can be chosen. These can: {}.", c.key, KEYS.join(", "))) }
                if kind.can[..n].iter().any(|o| o.key == c.key) { return wrong(format!("two things are done by “{}”.", c.key)) }
                if !(0.0..=600.0).contains(&c.rest) { return wrong("it rests from 0 to 600 seconds.".into()) }
                match &c.to {
                    Feat::Throw { what, .. } | Feat::Make { what } if no(what) => return wrong(format!("it throws or makes “{what}”, and there is no such kind.")),
                    Feat::Throw { speed, .. } if !(1.0..=100.0).contains(speed) => return wrong("it throws at 1 to 100 metres a second.".into()),
                    Feat::Swing { reach, .. } if !(0.3..=20.0).contains(reach) => return wrong("it reaches from 0.3 to 20 metres.".into()),
                    Feat::Dash { far } if !(0.5..=20.0).contains(far) => return wrong("it dashes from 0.5 to 20 metres.".into()),
                    _ => {}
                }
            }
        }
        for p in g.screen.iter().flatten() {
            let wrong = |why: String| Err(format!("game.json, screen: {why}"));
            match &p.show {
                Shows::Bar(BarOf::Hearts(k)) if self.kind(k).is_none_or(|k| self.kinds[k].hearts.is_none()) => return wrong(format!("a bar shows the hearts of “{k}”, which has none in its kind.")),
                Shows::Bar(BarOf::Rest(key)) | Shows::Button { key } if !self.keys().contains(&&**key) => return wrong(format!("nothing is done by “{key}”.")),
                Shows::Bar(BarOf::Count { full, .. }) if *full < 1 => return wrong("a bar is full at 1 or more.".into()),
                _ => {}
            }
        }
        if g.screen.as_ref().is_some_and(|s| s.len() > 24) { return Err("game.json: there are up to 24 pieces on the screen.".into()) }
        if let Some(t) = self.stands().find(|t| t.id.starts_with(crate::feats::MADE)) { return Err(format!("{}squares: “{}” begins with “{}”, which is for what is made while playing.", self.folder(), t.id, crate::feats::MADE)) }
        let mut races = 0;
        let mut seen = std::collections::BTreeSet::new();
        for (&(x, y), things) in &self.squares {
            for t in things {
                let file = format!("{}squares/{x}_{y}.json", self.folder());
                if self.kind(&t.kind).is_none() { return Err(format!("{file}: “{}” is a “{}”, and there is no kinds/{}.json.", t.id, t.kind, t.kind)) }
                if !seen.insert(t.id.as_str()) { return Err(format!("{file}: two things are called “{}”.", t.id)) }
                if !fine(&t.at) || !fine(&t.turn) || !(1e-3..=1e4).contains(&t.size) { return Err(format!("{file}: “{}” has a place, turn or size that cannot be.", t.id)) }
                if t.travels.is_some_and(|t| !fine(&t.by) || !(0.1..=3600.0).contains(&t.seconds)) { return Err(format!("{file}: “{}” travels in a way that cannot be.", t.id)) }
                let mind = self.kind(&t.kind).is_some_and(|k| self.kinds[k].mind.is_some());
                if !t.round.is_empty() && !mind { return Err(format!("{file}: “{}” walks a round, and a {} has no “mind” in kinds/{}.json.", t.id, t.kind, t.kind)) }
                if t.travels.is_some() && mind { return Err(format!("{file}: “{}” goes by its own mind, so it cannot travel as well; give it a round.", t.id)) }
                if let Some(why) = crate::held::wrong(self, t) { return Err(format!("{file}: “{}” {why}.", t.id)) }
                if !t.round.iter().all(|p| fine(p)) { return Err(format!("{file}: the round of “{}” has a number that is not one.", t.id)) }
                if !t.ground.is_empty() {
                    if !self.kind(&t.kind).is_some_and(|k| crate::ground::can(&self.kinds[k])) || t.travels.is_some() { return Err(format!("{file}: the ground of “{}” is shaped, and only what stays where it is and is made of objects can be.", t.id)) }
                    if t.ground.len() > crate::ground::MOST_STROKES { return Err(format!("{file}: “{}” has more than {} strokes.", t.id, crate::ground::MOST_STROKES)) }
                    if let Some((n, why)) = t.ground.iter().enumerate().find_map(|(n, s)| Some((n + 1, s.wrong()?))) { return Err(format!("{file}: in the ground of “{}”, a stroke {why}; number {n} does not.", t.id)) }
                }
                for race in t.ground.iter().filter_map(|s| s.race.as_ref()) {
                    races += 1;
                    if races > 1 { return Err(format!("{file}: “{}” has a second race, and a level has one.", t.id)) }
                    if let Some(other) = race.others.iter().find(|o| self.kind(o).is_none_or(|k| self.kinds[k].drive.is_none())) { return Err(format!("{file}: “{other}” is in the race on “{}”, and there is no kinds/{other}.json with a “drive”.", t.id)) }
                }
                let right = self.square_of(Vector::from(t.at));
                if right != (x, y) { return Err(format!("{file}: “{}” stands in square {}_{}.", t.id, right.0, right.1)) }
            }
        }
        if seen.len() > MOST_THINGS { return Err(format!("A game holds up to {MOST_THINGS} things.")) }
        crate::rules::compile(self).map(|_| ())
    }
}
