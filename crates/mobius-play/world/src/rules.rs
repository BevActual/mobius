//! What happens when. A game's rules are in plain words (`files::Rule`); `compile` checks them and turns them into small
//! steps, and `run` does the steps. A step can reach the game and nothing else: no files, no network, no clock but the
//! game's. Scripts will become the same steps, so a game can start in words and go on in code.
use crate::files::{Do, Pack, Rule, When};
use crate::physics::{Physics, Pose, Solid};
use crate::player::{self, Player};
use crate::minds::{self, Mind};
use crate::things::{self, Hearts, Known, Leaving, Lit, Place, Rules, State, Thing};
use bevy_ecs::prelude::*;
use rapier3d_f64::prelude::QueryFilter;
use std::collections::{BTreeSet, HashSet};
use std::sync::Arc;

/// Steps in one sixtieth of a second, at most: a game that goes round in circles stops there rather than hanging.
const MOST: usize = 10_000;
/// How near counts as touching, in metres.
const TOUCH: f64 = 0.06;
/// From what ends a level to the next one, in seconds: time to see it happen.
const LEAVES: f64 = 1.6;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Which { It, All(usize) }
#[derive(Clone, Debug, PartialEq)]
pub enum Act { Light(Which), Dark(Which), Vanish(Which), Play(Arc<str>), Count(usize), Say(Arc<str>), GoBack, BackToStart, Keep, Heart(i64), GoTo(Arc<str>), Win }
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum If { Touches { kind: usize, first: bool }, Counted { slot: usize, reaches: i64 }, AllLit(usize), Below(f64), LandsOn(usize), Sees(usize), /** It is for another level. */ Elsewhere }
#[derive(Clone, Debug, Default)]
pub struct Steps { pub rules: Vec<Todo>, pub counts: Vec<String> }
/// One rule: when, only if, and what then.
#[derive(Clone, Debug)]
pub struct Todo { pub when: If, pub only: Option<If>, pub acts: Vec<Act> }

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
            When::LandsOn(what) => If::LandsOn(kind(what)?),
            When::Sees(what) if pack.kind(what).is_some_and(|k| pack.kinds[k].mind.is_some()) => If::Sees(kind(what)?),
            When::Sees(what) => return Err(wrong(format!("“{what}” sees nobody: it has no “mind” in its kind."))),
        };
        let only = match &rule.only {
            None => None,
            Some(When::Counted { what, reaches }) => Some(If::Counted { slot: slot(&mut steps.counts, what), reaches: *reaches }),
            Some(When::AllLit(what)) => Some(If::AllLit(kind(what)?)),
            Some(_) => return Err(wrong("“if” is either “counted” or “all_lit”.".into())),
        };
        if let Some(level) = &rule.level && !pack.levels.contains_key(level) { return Err(wrong(format!("there is no level called “{level}”."))) }
        let which = |name: &str| match (name, when) {
            ("it", If::Touches { .. } | If::LandsOn(_) | If::Sees(_)) => Ok(Which::It),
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
                Do::BackToStart => Act::BackToStart,
                Do::Keep => Act::Keep,
                Do::LoseHeart | Do::GainHeart if pack.game.hearts == 0 => return Err(wrong("there are no hearts to lose or gain: say how many in game.json, such as “hearts”: 3.".into())),
                Do::LoseHeart => Act::Heart(-1),
                Do::GainHeart => Act::Heart(1),
                Do::GoTo(level) if pack.levels.contains_key(level) => Act::GoTo(level.as_str().into()),
                Do::GoTo(level) => return Err(wrong(format!("there is no level called “{level}”."))),
                Do::Win => Act::Win,
            });
        }
        let here = rule.level.as_ref().is_none_or(|l| *l == pack.level);
        steps.rules.push(Todo { when: if here { when } else { If::Elsewhere }, only, acts });
    }
    Ok(steps)
}

impl Rule {
    /// Whether it waits for the same thing as another.
    pub fn same(&self, other: &Rule) -> bool { self.when == other.when && self.level == other.level && self.only == other.only }
}

/// What just happened, for the window and the sound. Whoever draws the game empties it.
#[derive(Resource, Default)]
pub struct Happened(pub Vec<What>);
#[derive(Clone, Debug, PartialEq)]
pub enum What { Lit(Arc<str>), Darkened(Arc<str>), Vanished(Arc<str>), Sound(Arc<str>), Said(Arc<str>), /** Said by one of the things: which, and what. */ Spoke(Arc<str>, Arc<str>), Counted(usize), WentBack, /** What happens next time starts here. */ Kept, /** How many hearts are left, and whether one was lost. */ Hearts(u32, bool), /** One that saw you, by its name. */ Noticed(Arc<str>), /** On the way to another level. */ Leaves, /** In another level now. */ Came(Arc<str>), Won, Jumped, /** How fast it came down. */ Landed(f64) }

/// The counts, in the order of `Steps::counts`.
#[derive(Resource, Default)]
pub struct Score(pub Vec<i64>);

#[derive(Resource, Default)]
pub struct Touching {
    now: BTreeSet<(Arc<str>, Entity)>,
    new: Vec<(Arc<str>, Entity)>,
    /// Come down on, and seen by, since the last step.
    landed: Vec<(Arc<str>, Entity)>,
    pub seen: Vec<(Arc<str>, Entity)>,
    someone: bool,
    /// Rules that only fire once: which, and for what.
    pub done: HashSet<(usize, Option<Arc<str>>)>,
}
impl Touching {
    /// What only happens once stays done when the rules change, for the rules that wait for the same thing.
    pub fn carried(&self, was: &[Rule], now: &[Rule]) -> Touching {
        let done = self.done.iter().filter_map(|(n, id)| { let old = was.get(*n)?; Some((now.iter().position(|r| r.same(old))?, id.clone())) }).collect();
        Touching { done, ..Touching::default() }
    }
    /// As it was in another moment: what touched then does not touch anew.
    pub fn again(done: HashSet<(usize, Option<Arc<str>>)>, now: impl Iterator<Item = (Arc<str>, Entity)>) -> Touching { Touching { done, now: now.collect(), ..Touching::default() } }
    pub fn held(&self) -> impl Iterator<Item = &Arc<str>> { self.now.iter().map(|(id, _)| id) }
    pub fn touches(&self, e: Entity) -> bool { self.now.iter().any(|(_, t)| *t == e) }
    /// Whether the last thing that made one go back was someone, and not the depth below.
    pub fn met_someone(&self) -> bool { self.someone }
    /// Whether some rule has had its first touch of this thing.
    pub fn had(&self, id: &Arc<str>) -> bool { self.done.iter().any(|(_, t)| t.as_ref() == Some(id)) }
}

pub fn touch(physics: Res<Physics>, rules: Res<Rules>, mut touching: ResMut<Touching>, who: Query<(&Place, &Solid, &Player)>, things: Query<(&Thing, &Place, Option<&Mind>)>) {
    let mut now = BTreeSet::new();
    let (mut landed, mut again) = (Vec::new(), false);
    for (place, solid, p) in &who {
        again |= p.just_unsafe();
        let query = physics.0.query_pipeline_with_filter(QueryFilter::default().exclude_rigid_body(solid.0));
        for (_, collider) in query.intersect_shape(Pose::from_translation(place.at), &player::shape(TOUCH)) {
            let Some(e) = Entity::try_from_bits(collider.user_data as u64) else { continue };
            let Ok((thing, at, mind)) = things.get(e) else { continue };
            // On top of it, and not run into: its upper part is under the feet.
            let over = mind.is_some_and(|m| place.at.z > at.at.z + m.tall * 0.55);
            if over && rules.0.rules.iter().any(|r| r.when == If::LandsOn(thing.kind)) { landed.push((thing.id.clone(), e)) } else { now.insert((thing.id.clone(), e)); }
        }
    }
    // What still touches once one can be hurt again touches anew.
    if again { touching.now.clear() }
    touching.new = now.difference(&touching.now).cloned().collect();
    (touching.now, touching.landed) = (now, landed);
}

/// Whether something that is so or not, is.
fn so(world: &World, what: If) -> bool {
    match what {
        If::Counted { slot, reaches } => world.resource::<Score>().0.get(slot).is_some_and(|n| *n >= reaches),
        If::AllLit(kind) => { let known = world.resource::<Known>(); known.all.get(&kind).is_some_and(|all| known.lit.get(&kind) == Some(all)) }
        _ => false,
    }
}
pub fn allowed(world: &World, rule: &Todo) -> bool { rule.only.is_none_or(|only| so(world, only)) }

pub fn run(world: &mut World) {
    if *world.resource::<State>() == State::Won || world.resource::<Leaving>().0.is_some() { return }
    let Rules(steps) = world.resource::<Rules>().clone();
    if world.resource::<Score>().0.len() < steps.counts.len() { world.resource_mut::<Score>().0.resize(steps.counts.len(), 0) }
    let (touched, landed, seen) = { let mut t = world.resource_mut::<Touching>(); (std::mem::take(&mut t.new), std::mem::take(&mut t.landed), std::mem::take(&mut t.seen)) };
    let mut left = MOST;
    let met = landed.into_iter().map(|t| (1, t)).chain(seen.into_iter().map(|t| (2, t))).chain(touched.into_iter().map(|t| (0, t)));
    for (how, (id, e)) in met {
        let Some(kind) = world.get::<Thing>(e).map(|t| t.kind) else { continue };
        if how == 1 { player::bounce(world) }
        for (n, rule) in steps.rules.iter().enumerate() {
            let first = match rule.when { If::Touches { kind: k, first } if how == 0 && k == kind => first, If::LandsOn(k) if how == 1 && k == kind => false, If::Sees(k) if how == 2 && k == kind => false, _ => continue };
            if !allowed(world, rule) || (first && !world.resource_mut::<Touching>().done.insert((n, Some(id.clone())))) { continue }
            act(world, &rule.acts, Some((&id, e)), &mut left);
        }
    }
    // What the steps above did may set off others, and those others still.
    loop {
        let mut more = false;
        for (n, rule) in steps.rules.iter().enumerate() {
            let (now, once) = match rule.when {
                If::Counted { .. } | If::AllLit(_) => (so(world, rule.when), true),
                If::Below(z) => (world.query_filtered::<&Place, With<Player>>().iter(world).any(|p| p.at.z < z), false),
                _ => continue,
            };
            if !now || !allowed(world, rule) || (once && !world.resource_mut::<Touching>().done.insert((n, None))) { continue }
            act(world, &rule.acts, None, &mut left);
            more |= once;
        }
        if !more || left == 0 { break }
    }
}

fn act(world: &mut World, acts: &[Act], it: Option<(&Arc<str>, Entity)>, left: &mut usize) {
    let (it, met) = (it.map(|i| i.0), it.map(|i| i.1));
    for act in acts {
        if *left == 0 { return }
        *left -= 1;
        if matches!(act, Act::GoBack | Act::BackToStart) { world.resource_mut::<Touching>().someone = it.is_some() }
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
            Act::GoBack => { player::put(world, |p| p.firm); minds::forget(world); tell(world, What::WentBack) }
            Act::BackToStart => { player::put(world, |p| p.start); minds::forget(world); tell(world, What::WentBack) }
            Act::Keep => { player::keep(world); tell(world, What::Kept) }
            Act::Heart(by) => heart(world, *by, met),
            Act::GoTo(level) => {
                let mut leaving = world.resource_mut::<Leaving>();
                if leaving.0.is_none() { leaving.0 = Some((level.clone(), LEAVES)); tell(world, What::Leaves) }
            }
            Act::Win => { *world.resource_mut::<State>() = State::Won; tell(world, What::Won) }
        }
    }
}

fn heart(world: &mut World, by: i64, met: Option<Entity>) {
    let all = world.resource::<things::Playing>().0.game.hearts;
    let now = world.resource::<Hearts>().0;
    if by > 0 {
        if now < all { world.resource_mut::<Hearts>().0 = now + 1; tell(world, What::Hearts(now + 1, false)) }
        return;
    }
    let from = met.and_then(|e| world.get::<Place>(e)).map(|p| p.at);
    if !player::hurt(world, from) { return }
    if now > 1 { world.resource_mut::<Hearts>().0 = now - 1; tell(world, What::Hearts(now - 1, true)); return }
    // The last one: from where one last started, with all of them again.
    world.resource_mut::<Hearts>().0 = all;
    player::put(world, |p| p.start);
    minds::forget(world);
    tell(world, What::Hearts(all, true));
    tell(world, What::WentBack);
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
