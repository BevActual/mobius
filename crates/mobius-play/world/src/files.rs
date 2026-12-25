//! A game's files. A game is a folder of small text files, so two people, or a person and Mobius, can change parts of it
//! at once and every change can be compared, kept or put back:
//!
//! ```text
//! game.json             its name, who you play, the camera, the light, how large a square is
//! kinds/<kind>.json     one kind of thing: how it looks (3D's own scene objects), what it is to the touch
//! squares/<x>_<y>.json  what stands in one square of the world
//! rules.json            what happens when
//! models/ sounds/       what it looks and sounds like, made in 3D and Music
//! ```
//!
//! Each file has a `version`. A word a file should not have is an error that names the file, never passed over: whoever
//! wrote it, a person or a model, hears of it.
use crate::physics::{Pose, Rotation, Vector};
use serde::{Deserialize, de::DeserializeOwned};
use std::collections::BTreeMap;
use std::path::PathBuf;

/// The version of the files this engine writes, and the newest it reads.
pub const VERSION: u32 = 1;
const MOST_THINGS: usize = 1_000_000;

/// Where a game's files are.
pub trait Files {
    fn read(&self, path: &str) -> Option<Vec<u8>>;
    /// The names of the files in one folder.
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
        self.0.keys().filter_map(|p| p.strip_prefix(folder)?.strip_prefix('/')).filter(|n| !n.contains('/')).map(str::to_owned).collect()
    }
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
    pub sky: Sky,
    /// How wide one square of the world is, and how far round the player squares are kept, in metres.
    #[serde(default = "square")]
    pub square: f64,
    #[serde(default = "reach")]
    pub reach: f64,
    /// A song played round and round, by its name in `sounds/`.
    #[serde(default)]
    pub music: Option<String>,
}
fn square() -> f64 { 64.0 }
fn reach() -> f64 { 200.0 }

/// How the one you play moves: metres a second, and how high a full jump goes in metres.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Moves { pub speed: f64, pub jump: f64 }
impl Default for Moves {
    fn default() -> Self { Moves { speed: 4.2, jump: 1.2 } }
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Camera {
    /// Metres behind, degrees down, and how wide it sees from top to bottom in degrees.
    pub back: f64,
    pub down: f64,
    pub wide: f64,
}
impl Default for Camera {
    fn default() -> Self { Camera { back: 7.5, down: 22.0, wide: 45.0 } }
}

/// The light all round: the sky's colours from overhead to under the horizon, and the sun.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Sky {
    pub top: String,
    pub middle: String,
    pub horizon: String,
    pub below: String,
    /// How much the sky lights things.
    pub strength: f64,
    pub sun: Sun,
    /// How far you see before the air hides things, in metres.
    pub clear: f64,
}
impl Default for Sky {
    fn default() -> Self {
        Sky { top: "#5b8fd0".into(), middle: "#a9c9ea".into(), horizon: "#e8eef2".into(), below: "#c9d4dc".into(), strength: 1.0, sun: Sun::default(), clear: 600.0 }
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
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Look {
    /// 3D's own scene objects, as its files have them.
    pub objects: Vec<Object>,
    /// A model made in 3D (glTF), with its moves by name.
    pub model: Option<String>,
    /// The light it gives while it is lit.
    pub light: Option<Lamp>,
    /// Small things that grow on it, only to look at.
    pub grows: Vec<Grows>,
}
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
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Shape { Cube, Sphere, Cylinder, Cone, Torus, Plane, Mesh }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Material { pub colour: String, pub metal: f64, pub rough: f64, pub emit: f64 }
impl Default for Material {
    fn default() -> Self { Material { colour: "#c8c8c8".into(), metal: 0.0, rough: 0.5, emit: 0.0 } }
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
}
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
}
fn single() -> f64 { 1.0 }
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Travels { pub by: V3, pub seconds: f64 }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RulesFile { pub version: u32, pub rules: Vec<Rule> }
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rule { pub when: When, #[serde(rename = "do")] pub does: Vec<Do> }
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
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Do {
    /// `it` is the thing that was touched; any other word is a kind, and means all of them.
    Light(String),
    Dark(String),
    Vanish(String),
    Play(String),
    Count(String),
    Say(String),
    /// Back to the last firm ground stood on.
    GoBack,
    Win,
}

/// A whole game, read and checked.
#[derive(Clone, Debug)]
pub struct Pack {
    pub game: Game,
    pub kinds: Vec<Kind>,
    names: BTreeMap<String, usize>,
    pub squares: BTreeMap<(i32, i32), Vec<Stands>>,
    pub rules: Vec<Rule>,
    /// The names of the sounds there are, without their endings, and their files.
    pub sounds: BTreeMap<String, String>,
}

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

impl Pack {
    pub fn read(files: &dyn Files) -> Result<Pack, String> {
        let game: Game = json(files, "game.json")?;
        let mut pack = Pack { game, kinds: Vec::new(), names: BTreeMap::new(), squares: BTreeMap::new(), rules: Vec::new(), sounds: BTreeMap::new() };
        for name in files.list("kinds") {
            let Some(stem) = name.strip_suffix(".json") else { continue };
            pack.add_kind(stem, json(files, &format!("kinds/{name}"))?);
        }
        for name in files.list("squares") {
            let Some(stem) = name.strip_suffix(".json") else { continue };
            let at = stem.split_once('_').and_then(|(x, y)| Some((x.parse().ok()?, y.parse().ok()?))).ok_or_else(|| format!("squares/{name}: a square's file is named for its place, such as 0_-1.json."))?;
            pack.squares.insert(at, json::<Square>(files, &format!("squares/{name}"))?.things);
        }
        for name in files.list("sounds") {
            if let Some((stem, _)) = name.rsplit_once('.') { pack.sounds.insert(stem.to_owned(), format!("sounds/{name}")); }
        }
        if files.read("rules.json").is_some() { pack.rules = json::<RulesFile>(files, "rules.json")?.rules }
        pack.check()?;
        Ok(pack)
    }

    pub fn add_kind(&mut self, name: &str, kind: Kind) {
        self.names.insert(name.to_owned(), self.kinds.len());
        self.kinds.push(kind);
    }
    pub fn kind(&self, name: &str) -> Option<usize> { self.names.get(name).copied() }
    /// The file name of a kind, without its ending: what rules and squares call it.
    pub fn name_of(&self, kind: usize) -> &str { self.names.iter().find(|(_, k)| **k == kind).map_or("", |(n, _)| n) }
    /// Everything that stands in the game.
    pub fn stands(&self) -> impl Iterator<Item = &Stands> { self.squares.values().flatten() }
    /// The square a place is in.
    pub fn square_of(&self, at: Vector) -> (i32, i32) {
        ((at.x / self.game.square).floor() as i32, (at.y / self.game.square).floor() as i32)
    }

    /// Everything a game says that cannot be, named so that it can be put right.
    pub fn check(&self) -> Result<(), String> {
        let g = &self.game;
        let fine = |v: &[f64]| v.iter().all(|x| x.is_finite());
        if !(8.0..=4096.0).contains(&g.square) { return Err("game.json: a square is from 8 to 4096 metres wide.".into()) }
        if !(1.0..=20_000.0).contains(&g.reach) { return Err("game.json: reach is from 1 to 20000 metres.".into()) }
        if !(0.1..=100.0).contains(&g.moves.speed) || !(0.0..=100.0).contains(&g.moves.jump) { return Err("game.json: speed is from 0.1 to 100 metres a second, and jump from 0 to 100 metres.".into()) }
        if self.kind(&g.play).is_none() { return Err(format!("game.json: you play “{}”, and there is no kinds/{}.json.", g.play, g.play)) }
        if let Some(song) = &g.music && !self.sounds.contains_key(song) { return Err(format!("game.json: there is no song “{song}” in sounds.")) }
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
        let mut seen = std::collections::BTreeSet::new();
        for (&(x, y), things) in &self.squares {
            for t in things {
                let file = format!("squares/{x}_{y}.json");
                if self.kind(&t.kind).is_none() { return Err(format!("{file}: “{}” is a “{}”, and there is no kinds/{}.json.", t.id, t.kind, t.kind)) }
                if !seen.insert(t.id.as_str()) { return Err(format!("{file}: two things are called “{}”.", t.id)) }
                if !fine(&t.at) || !fine(&t.turn) || !(1e-3..=1e4).contains(&t.size) { return Err(format!("{file}: “{}” has a place, turn or size that cannot be.", t.id)) }
                if t.travels.is_some_and(|t| !fine(&t.by) || !(0.1..=3600.0).contains(&t.seconds)) { return Err(format!("{file}: “{}” travels in a way that cannot be.", t.id)) }
                let right = self.square_of(Vector::from(t.at));
                if right != (x, y) { return Err(format!("{file}: “{}” stands in square {}_{}.", t.id, right.0, right.1)) }
            }
        }
        if seen.len() > MOST_THINGS { return Err(format!("A game holds up to {MOST_THINGS} things.")) }
        crate::rules::compile(self).map(|_| ())
    }
}
