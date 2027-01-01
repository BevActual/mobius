//! What happens when. A game's rules are in plain words (`files::Rule`); `compile` checks them and turns them into small
//! steps, and `run` does the steps. A step can reach the game and nothing else: no files, no network, no clock but the
//! game's. Scripts will become the same steps, so a game can start in words and go on in code.
use crate::files::{Do, Pack, Rule, When};
use crate::physics::{Physics, Pose, Solid};
use crate::player::{self, Player};
use crate::things::{self, Known, Lit, Place, Rules, State, Thing};
use bevy_ecs::prelude::*;
use rapier3d_f64::prelude::QueryFilter;
use std::collections::{BTreeSet, HashSet};
use std::sync::Arc;

/// Steps in one sixtieth of a second, at most: a game that goes round in circles stops there rather than hanging.
const MOST: usize = 10_000;
/// How near counts as touching, in metres.
const TOUCH: f64 = 0.06;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Which { It, All(usize) }
#[derive(Clone, Debug, PartialEq)]
pub enum Act { Light(Which), Dark(Which), Vanish(Which), Play(Arc<str>), Count(usize), Say(Arc<str>), GoBack, Win }
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum If { Touches { kind: usize, first: bool }, Counted { slot: usize, reaches: i64 }, AllLit(usize), Below(f64) }
#[derive(Clone, Debug, Default)]
pub struct Steps { pub rules: Vec<(If, Vec<Act>)>, pub counts: Vec<String> }

/// The rules as steps, or what is wrong with them.
pub fn compile(pack: &Pack) -> Result<Steps, String> {
    let mut steps = Steps::default();
    let slot = |counts: &mut Vec<String>, name: &str| counts.iter().position(|c| c == name).unwrap_or_else(|| { counts.push(name.to_owned()); counts.len() - 1 });
    for (n, rule) in pack.rules.iter().enumerate() {
        let wrong = |why: String| format!("rules.json, rule {}: {why}", n + 1);
        let kind = |name: &str| pack.kind(name).ok_or_else(|| wrong(format!("there is no kind called “{name}”.")));
        let when = match &rule.when {
            When::Touches { what, first_time } => If::Touches { kind: kind(what)?, first: *first_time },
            When::Counted { what, reaches } => If::Counted { slot: slot(&mut steps.counts, what), reaches: *reaches },
            When::AllLit(what) => If::AllLit(kind(what)?),
            When::FallsBelow(z) if z.is_finite() => If::Below(*z),
            When::FallsBelow(_) => return Err(wrong("how low is not a number.".into())),
        };
        let which = |name: &str| match (name, when) {
            ("it", If::Touches { .. }) => Ok(Which::It),
            ("it", _) => Err(wrong("“it” is what was touched, and nothing is here.".into())),
            _ => kind(name).map(Which::All),
        };
        let mut acts = Vec::new();
        for act in &rule.does {
            acts.push(match act {
                Do::Light(w) => Act::Light(which(w)?),
                Do::Dark(w) => Act::Dark(which(w)?),
                Do::Vanish(w) => Act::Vanish(which(w)?),
                Do::Play(sound) if pack.sounds.contains_key(sound) => Act::Play(sound.as_str().into()),
                Do::Play(sound) => return Err(wrong(format!("there is no sound called “{sound}”."))),
                Do::Count(what) => Act::Count(slot(&mut steps.counts, what)),
                Do::Say(words) => Act::Say(words.as_str().into()),
                Do::GoBack => Act::GoBack,
                Do::Win => Act::Win,
            });
        }
        steps.rules.push((when, acts));
    }
    Ok(steps)
}

/// What just happened, for the window and the sound. Whoever draws the game empties it.
#[derive(Resource, Default)]
pub struct Happened(pub Vec<What>);
#[derive(Clone, Debug, PartialEq)]
pub enum What { Lit(Arc<str>), Darkened(Arc<str>), Vanished(Arc<str>), Sound(Arc<str>), Said(Arc<str>), Counted(usize), WentBack, Won, Jumped, /** How fast it came down. */ Landed(f64) }

/// The counts, in the order of `Steps::counts`.
#[derive(Resource, Default)]
pub struct Score(pub Vec<i64>);

#[derive(Resource, Default)]
pub struct Touching {
    now: BTreeSet<(Arc<str>, Entity)>,
    new: Vec<(Arc<str>, Entity)>,
    /// Rules that only fire once: which, and for what.
    done: HashSet<(usize, Option<Arc<str>>)>,
}
impl Touching {
    /// What only happens once stays done when the rules change, for the rules that wait for the same thing.
    pub fn carried(&self, was: &[Rule], now: &[Rule]) -> Touching {
        let done = self.done.iter().filter_map(|(n, id)| { let when = &was.get(*n)?.when; Some((now.iter().position(|r| r.when == *when)?, id.clone())) }).collect();
        Touching { done, ..Touching::default() }
    }
    /// Whether some rule has had its first touch of this thing.
    pub fn had(&self, id: &Arc<str>) -> bool { self.done.iter().any(|(_, t)| t.as_ref() == Some(id)) }
}

pub fn touch(physics: Res<Physics>, mut touching: ResMut<Touching>, who: Query<(&Place, &Solid), With<Player>>, things: Query<&Thing>) {
    let mut now = BTreeSet::new();
    for (place, solid) in &who {
        let query = physics.0.query_pipeline_with_filter(QueryFilter::default().exclude_rigid_body(solid.0));
        for (_, collider) in query.intersect_shape(Pose::from_translation(place.at), &player::shape(TOUCH)) {
            let Some(e) = Entity::try_from_bits(collider.user_data as u64) else { continue };
            if let Ok(thing) = things.get(e) { now.insert((thing.id.clone(), e)); }
        }
    }
    touching.new = now.difference(&touching.now).cloned().collect();
    touching.now = now;
}

pub fn run(world: &mut World) {
    if *world.resource::<State>() == State::Won { return }
    let Rules(steps) = world.resource::<Rules>().clone();
    if world.resource::<Score>().0.len() < steps.counts.len() { world.resource_mut::<Score>().0.resize(steps.counts.len(), 0) }
    let touched = std::mem::take(&mut world.resource_mut::<Touching>().new);
    let mut left = MOST;
    for (id, e) in touched {
        let Some(kind) = world.get::<Thing>(e).map(|t| t.kind) else { continue };
        for (n, (when, acts)) in steps.rules.iter().enumerate() {
            let If::Touches { kind: k, first } = when else { continue };
            if *k != kind || (*first && !world.resource_mut::<Touching>().done.insert((n, Some(id.clone())))) { continue }
            act(world, acts, Some(&id), &mut left);
        }
    }
    // What the steps above did may set off others, and those others still.
    loop {
        let mut more = false;
        for (n, (when, acts)) in steps.rules.iter().enumerate() {
            let (now, once) = match *when {
                If::Touches { .. } => continue,
                If::Counted { slot, reaches } => (world.resource::<Score>().0[slot] >= reaches, true),
                If::AllLit(kind) => { let known = world.resource::<Known>(); (known.all.get(&kind).is_some_and(|all| known.lit.get(&kind) == Some(all)), true) }
                If::Below(z) => (world.query_filtered::<&Place, With<Player>>().iter(world).any(|p| p.at.z < z), false),
            };
            if !now || (once && !world.resource_mut::<Touching>().done.insert((n, None))) { continue }
            act(world, acts, None, &mut left);
            more |= once;
        }
        if !more || left == 0 { break }
    }
}

fn act(world: &mut World, acts: &[Act], it: Option<&Arc<str>>, left: &mut usize) {
    for act in acts {
        if *left == 0 { return }
        *left -= 1;
        match act {
            Act::Light(which) => each(world, *which, it, |world, id, kind, e| light(world, id, kind, e, true)),
            Act::Dark(which) => each(world, *which, it, |world, id, kind, e| light(world, id, kind, e, false)),
            Act::Vanish(which) => each(world, *which, it, |world, id, _, e| {
                world.resource_mut::<Known>().changed.entry(id.clone()).or_default().gone = true;
                if let Some(e) = e { things::take(world, e) }
                tell(world, What::Vanished(id.clone()));
            }),
            Act::Play(sound) => tell(world, What::Sound(sound.clone())),
            Act::Count(slot) => { world.resource_mut::<Score>().0[*slot] += 1; tell(world, What::Counted(*slot)) }
            Act::Say(words) => tell(world, What::Said(words.clone())),
            Act::GoBack => { player::put(world, |p| p.firm); tell(world, What::WentBack) }
            Act::Win => { *world.resource_mut::<State>() = State::Won; tell(world, What::Won) }
        }
    }
}

fn tell(world: &mut World, what: What) { world.resource_mut::<Happened>().0.push(what) }

fn light(world: &mut World, id: &Arc<str>, kind: usize, e: Option<Entity>, on: bool) {
    let mut known = world.resource_mut::<Known>();
    let changed = known.changed.entry(id.clone()).or_default();
    if changed.lit == on { return }
    changed.lit = on;
    *known.lit.entry(kind).or_default() += if on { 1 } else { -1 };
    if let Some(mut e) = e.and_then(|e| world.get_entity_mut(e).ok()) { if on { e.insert(Lit); } else { e.remove::<Lit>(); } }
    tell(world, if on { What::Lit(id.clone()) } else { What::Darkened(id.clone()) });
}

/// Does something to the thing touched, or to every one of a kind, whether its square is near or not.
fn each(world: &mut World, which: Which, it: Option<&Arc<str>>, to: impl Fn(&mut World, &Arc<str>, usize, Option<Entity>)) {
    let here: Vec<(Entity, Thing)> = world.query::<(Entity, &Thing)>().iter(world).filter(|(_, t)| match which { Which::It => Some(&t.id) == it, Which::All(k) => t.kind == k }).map(|(e, t)| (e, t.clone())).collect();
    let Which::All(kind) = which else { return here.iter().for_each(|(e, t)| to(world, &t.id, t.kind, Some(*e))) };
    let here: std::collections::BTreeMap<Arc<str>, Entity> = here.into_iter().map(|(e, t)| (t.id, e)).collect();
    let pack = world.resource::<things::Playing>().0.clone();
    for t in pack.squares.values().flatten().filter(|t| pack.kind(&t.kind) == Some(kind)) {
        let id: Arc<str> = t.id.as_str().into();
        if world.resource::<Known>().changed.get(&id).is_some_and(|c| c.gone) { continue }
        to(world, &id, kind, here.get(&id).copied());
    }
}
