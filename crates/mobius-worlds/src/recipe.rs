//! What a place is made from: a few numbers and what was changed by hand. This is what a file keeps.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// The way places are worked out now. A place made the way it was before goes on being worked out that way.
pub const VERSION: u32 = 1;
/// The widest place, in metres, and the most kinds of thing that can grow in it.
pub const WIDEST: f64 = 2048.0;
const MOST_LISTED: usize = 5000;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Form {
    /// One hill, with lower ground round it.
    Hill,
    #[default]
    Hills,
    Valley,
    /// Land that meets the sea along its near side.
    Bay,
    Island,
    Flat,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Land {
    pub form: Form,
    /// How far the highest ground is above the lowest, about, in metres.
    pub high: f64,
    /// How broken up it is, 0 to 1.
    pub rough: f64,
    /// How much rain has worn valleys into it, 0 to 1.
    pub worn: f64,
}
impl Default for Land {
    fn default() -> Self {
        Self { form: Form::default(), high: 14.0, rough: 0.35, worn: 0.4 }
    }
}
/// Still water: everything lower than `level` lies under it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Water {
    pub level: f64,
}
/// Where a path goes: found by itself, or through places that were chosen.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Way {
    Named(Goes),
    Through(Vec<[f64; 2]>),
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Goes {
    /// From the near side to the highest ground.
    Top,
    /// From the near side to the far one.
    Across,
    /// From one side to the other, left to right.
    Along,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Path {
    pub goes: Way,
    pub wide: f64,
}
impl Default for Path {
    fn default() -> Self {
        Self { goes: Way::Named(Goes::Top), wide: 1.8 }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Near {
    Path,
    Water,
}
/// Something that grows or lies about, and where it likes to be.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Grows {
    pub what: String,
    /// How many kinds of it there are to choose between.
    pub kinds: u32,
    /// How much of the room it takes, 0 to 1.
    pub thick: f64,
    /// Metres between two of them, at least.
    pub apart: f64,
    /// How much their size varies (0 to 0.9), and how many degrees they lean at most.
    pub vary: f64,
    pub lean: f64,
    /// The steepest ground it stands on, in degrees.
    pub steep: f64,
    /// Whether it stands in clumps, 0 to 1.
    pub clumps: f64,
    /// Metres it keeps from a path's edge.
    pub off: f64,
    /// Only this near to a path or to the water, in metres.
    pub near: Option<Near>,
    pub within: f64,
}
impl Default for Grows {
    fn default() -> Self {
        Self { what: String::new(), kinds: 1, thick: 0.6, apart: 4.0, vary: 0.35, lean: 3.0, steep: 38.0, clumps: 0.4, off: 1.0, near: None, within: 8.0 }
    }
}
/// Houses along streets. The streets find their own way, and the houses stand beside them on ground that is level enough.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Village {
    /// How many houses, at most: fewer where there is no more room for them.
    pub houses: u32,
    /// Where its middle is; without it, where the ground suits it best.
    pub at: Option<[f64; 2]>,
    /// Beside a path that is there, or by the water; without it, wherever is most level.
    pub near: Option<Near>,
    /// Metres between two houses, at least.
    pub apart: f64,
    /// How wide its streets are.
    pub street: f64,
    /// How much the houses differ in size, 0 to 1.
    pub vary: f64,
}
impl Default for Village {
    fn default() -> Self {
        Self { houses: 24, at: None, near: None, apart: 3.0, street: 3.2, vary: 0.5 }
    }
}
/// A dab of a brush over what grows: `more` of it there, or none. Without `what` it is about everything.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Dab {
    pub at: [f64; 2],
    pub r: f64,
    pub more: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub what: Option<String>,
}
/// What the person changed: it stays when the rules change.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Hand {
    /// Things put somewhere else, by id.
    pub moved: BTreeMap<String, [f64; 2]>,
    /// Things taken away.
    pub gone: Vec<String>,
    pub dabs: Vec<Dab>,
    /// Ground raised (or lowered) by so many metres in the middle of a round: x, y, how wide, how much.
    pub raised: Vec<[f64; 4]>,
    /// Where something of the person's own stands: x, y, how wide. The ground is level there and nothing grows.
    pub stands: Vec<[f64; 3]>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Recipe {
    pub version: u32,
    /// What is left to chance: another number is another place by the same rules. Below 2^53, for JavaScript.
    pub chance: i64,
    /// Metres from side to side; the place is square, round 0, 0.
    pub wide: f64,
    pub square: f64,
    pub land: Land,
    pub water: Option<Water>,
    pub paths: Vec<Path>,
    pub grows: Vec<Grows>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub village: Option<Village>,
    pub hand: Hand,
}
impl Default for Recipe {
    fn default() -> Self {
        Self { version: VERSION, chance: 1, wide: 160.0, square: 64.0, land: Land::default(), water: None, paths: vec![], grows: vec![], village: None, hand: Hand::default() }
    }
}

fn keep(v: &mut f64, usual: f64, lo: f64, hi: f64) {
    *v = if v.is_finite() { v.clamp(lo, hi) } else { usual };
}
impl Recipe {
    /// The same with every number one that can be worked with.
    pub fn tidy(mut self) -> Self {
        self.chance = self.chance.rem_euclid(1 << 53);
        keep(&mut self.square, 64.0, 8.0, 4096.0);
        keep(&mut self.wide, 160.0, 8.0, WIDEST);
        keep(&mut self.land.high, 14.0, 0.0, 400.0);
        keep(&mut self.land.rough, 0.35, 0.0, 1.0);
        keep(&mut self.land.worn, 0.4, 0.0, 1.0);
        if let Some(w) = &mut self.water {
            keep(&mut w.level, 0.0, -400.0, 400.0);
        }
        if let Some(v) = &mut self.village {
            v.houses = v.houses.min(400);
            keep(&mut v.apart, 3.0, 0.5, 100.0);
            keep(&mut v.street, 3.2, 0.5, 20.0);
            keep(&mut v.vary, 0.5, 0.0, 1.0);
            v.at = v.at.filter(|at| at.iter().all(|x| x.is_finite()));
        }
        self.paths.truncate(20);
        for p in &mut self.paths {
            keep(&mut p.wide, 1.8, 0.3, 20.0);
            if let Way::Through(points) = &mut p.goes {
                points.truncate(200);
                points.retain(|p| p.iter().all(|v| v.is_finite()));
            }
        }
        self.grows.truncate(24);
        for (n, g) in self.grows.iter_mut().enumerate() {
            // Ids are made of it: letters, digits and dashes alone.
            g.what = g.what.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' }).take(40).collect::<String>().trim_matches('-').to_string();
            if g.what.is_empty() {
                g.what = format!("thing{n}");
            }
            g.kinds = g.kinds.clamp(1, 50);
            keep(&mut g.thick, 0.6, 0.0, 1.0);
            keep(&mut g.apart, 4.0, 0.05, 200.0);
            keep(&mut g.vary, 0.35, 0.0, 0.9);
            keep(&mut g.lean, 3.0, 0.0, 60.0);
            keep(&mut g.steep, 38.0, 1.0, 89.0);
            keep(&mut g.clumps, 0.4, 0.0, 1.0);
            keep(&mut g.off, 1.0, 0.0, 100.0);
            keep(&mut g.within, 8.0, 0.1, 1000.0);
        }
        let sound = |v: &[f64]| v.iter().all(|x| x.is_finite());
        self.hand.gone.truncate(MOST_LISTED);
        self.hand.dabs.retain(|d| sound(&d.at) && d.r.is_finite() && d.r > 0.0);
        self.hand.dabs.truncate(MOST_LISTED);
        self.hand.raised.retain(|r| sound(r) && r[2] > 0.0);
        self.hand.raised.truncate(MOST_LISTED);
        self.hand.stands.retain(|r| sound(r) && r[2] > 0.0);
        self.hand.stands.truncate(500);
        self.hand.moved.retain(|_, at| sound(at));
        self
    }
}
