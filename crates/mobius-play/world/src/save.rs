//! How far one has come in a game, as a short text: which level, where one goes back to, what was lit, taken and counted.
//! Whoever shows the game keeps it, and gives it back another day. What the game no longer has is passed over.
use crate::files::{FIRST, Rule, VERSION};
use crate::physics::{Rotation, Vector};
use crate::player::{self, Player};
use crate::rules::Score;
use crate::things::{self, Changed, Done, Elsewhere, Hearts, Place, Playing, Rules};
use bevy_ecs::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

#[derive(Serialize, Deserialize)]
struct Saved { version: u32, level: String, at: [f64; 3], facing: f64, hearts: u32, counts: BTreeMap<String, i64>, levels: BTreeMap<String, Was> }
#[derive(Default, Serialize, Deserialize)]
struct Was { lit: BTreeSet<String>, gone: BTreeSet<String>, /** What only happens once and has: the rule's `when`, and for which thing. */ done: BTreeSet<(String, Option<String>)>, /** How those feel whom a rule gave a mood. */ #[serde(default, skip_serializing_if = "BTreeMap::is_empty")] feels: BTreeMap<String, String> }

/// What a rule waits for, to know it by when its number is another.
fn waits(r: &Rule) -> String { format!("{:?} {:?} {:?}", r.level, r.when, r.only) }

pub fn save(world: &mut World) -> String {
    let Playing(pack) = world.resource::<Playing>().clone();
    let start = world.query::<&Player>().iter(world).next().map(|p| p.start);
    let mut all = world.resource::<Elsewhere>().0.clone();
    all.insert(pack.level.clone(), things::done_here(world));
    let levels = all.into_iter().map(|(level, d)| {
        let which = |so: fn(&Changed) -> bool| d.changed.iter().filter(|(_, c)| so(c)).map(|(id, _)| id.to_string()).collect();
        let done = d.done.iter().filter_map(|(n, id)| Some((waits(pack.rules.get(*n)?), id.as_ref().map(|i| i.to_string())))).collect();
        let feels = d.changed.iter().filter_map(|(id, c)| Some((id.to_string(), crate::moods::all().get(usize::from(c.feels?))?.id.clone()))).collect();
        (level, Was { lit: which(|c| c.lit), gone: which(|c| c.gone), done, feels })
    }).collect();
    let counts = world.resource::<Rules>().0.counts.iter().cloned().zip(world.resource::<Score>().0.iter().copied()).collect();
    let (at, facing) = start.map_or((pack.game.start, pack.game.facing), |p| { let a = p.turn * Vector::X; (p.at.into(), libm::atan2(a.y, a.x).to_degrees()) });
    serde_json::to_string(&Saved { version: VERSION, level: pack.level.clone(), at, facing, hearts: world.resource::<Hearts>().0, counts, levels }).unwrap_or_default()
}

/// Goes on from there. What cannot be read, or is for a level that is gone, is said, and the game stays as it is.
pub fn go_on(world: &mut World, saved: &str) -> Result<(), String> {
    let saved: Saved = serde_json::from_str(saved).map_err(|e| format!("What was saved could not be read: {e}"))?;
    let Playing(pack) = world.resource::<Playing>().clone();
    if saved.version > VERSION || !pack.levels.contains_key(&saved.level) { return Err("What was saved is for another version of this game.".into()) }
    things::start_again(world);
    let rules: BTreeMap<String, usize> = pack.rules.iter().enumerate().map(|(n, r)| (waits(r), n)).collect();
    let mut levels: BTreeMap<String, Done> = saved.levels.into_iter().map(|(level, w)| {
        let mut d = Done::default();
        for id in w.lit { d.changed.entry(Arc::from(id)).or_default().lit = true }
        for id in w.gone { d.changed.entry(Arc::from(id)).or_default().gone = true }
        for (id, mood) in w.feels { d.changed.entry(Arc::from(id)).or_default().feels = crate::moods::named(&mood).ok() }
        d.done = w.done.into_iter().filter_map(|(when, id)| Some((*rules.get(&when)?, id.map(Arc::from)))).collect();
        (level, d)
    }).collect();
    let here = levels.remove(&saved.level).unwrap_or_default();
    if saved.level != FIRST { things::go_to(world, &saved.level); }
    things::as_it_was(world, here);
    world.insert_resource(Elsewhere(levels));
    let counts = world.resource::<Rules>().0.counts.iter().map(|c| saved.counts.get(c).copied().unwrap_or(0)).collect();
    world.insert_resource(Score(counts));
    world.insert_resource(Hearts(saved.hearts.clamp(u32::from(pack.game.hearts > 0), pack.game.hearts)));
    let at = Place { at: Vector::from(saved.at), turn: Rotation::from_rotation_z(saved.facing.to_radians()) };
    for mut p in world.query::<&mut Player>().iter_mut(world) { (p.start, p.firm, p.facing) = (at, at, saved.facing.to_radians()) }
    player::put(world, |_| at);
    Ok(())
}
