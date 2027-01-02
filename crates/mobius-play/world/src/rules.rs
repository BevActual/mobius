//! What happens when. A game's rules are in plain words (`files::Rule`); `compile` checks them and turns them into small
//! steps, and `run` does the steps. A step can reach the game and nothing else: no files, no network, no clock but the
//! game's. Scripts will become the same steps, so a game can start in words and go on in code.
use crate::code::{Running, Script, Stopped, Word};
use crate::files::{BarOf, Do, Pack, Rule, Shows, When};
use crate::physics::{Physics, Pose, Solid};
use crate::player::{self, Player};
use crate::minds::{self, Mind};
use crate::things::{self, Clock, Hearts, Known, Leaving, Lit, Place, Rules, State, Thing};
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
/// Where something new comes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Where { It, You, Any(usize) }
#[derive(Clone, Debug, PartialEq)]
pub enum Act { Light(Which), Dark(Which), Vanish(Which), Make { kind: usize, at: Where, most: u32 }, Hurt(Which), Play(Arc<str>), Count(usize), Say(Arc<str>), GoBack, BackToStart, Keep, Heart(i64), GoTo(Arc<str>), Win, Take(usize, i64), RunsAway(Which), /** You, without a which. */ Feels(Option<Which>, u8), /** The same, and what they say. */ Speaks(Option<Which>, Arc<str>), Shake, /** In steps. */ Wait(u64), /** On with the next when it is so, and from `no` when it is not; `n` is which choice of the rule it is. */ Choose { only: If, n: usize, no: usize }, Jump(usize), /** Written as code. */ Run(Arc<Script>) }
impl Act {
    /// Whether it may do what another does, seen from without.
    pub fn may(&self, this: impl Fn(&Act) -> bool, word: &[Word]) -> bool { if let Act::Run(s) = self { word.iter().any(|w| s.says(*w)) } else { this(self) } }
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum If { Touches { kind: usize, first: bool }, Counted { slot: usize, reaches: i64 }, AllLit(usize), Below(f64), LandsOn(usize), Sees(usize), Hits(usize), RunsOut(usize), /** Which of `Pack::keys`. */ Pressed(usize), /** In steps. */ Every(u64), /** At this place or a better one. */ Finishes(u32), Lit(Which), HeartsLeft(u32), Chance(f64), /** It is for another level. */ Elsewhere }
#[derive(Clone, Debug, Default)]
pub struct Steps { pub rules: Vec<Todo>, pub counts: Vec<String> }
/// One rule: when, only if, and what then. A choice is a place to go on from, so that what waits knows where it was.
#[derive(Clone, Debug)]
pub struct Todo { pub when: If, pub only: Option<If>, pub acts: Vec<Act> }

/// The rules as steps, or what is wrong with them.
pub fn compile(pack: &Pack) -> Result<Steps, String> {
    let mut steps = Steps::default();
    let slot = |counts: &mut Vec<String>, name: &str| counts.iter().position(|c| c == name).unwrap_or_else(|| { counts.push(name.to_owned()); counts.len() - 1 });
    // What the screen counts is counted, even when no rule does yet.
    for p in pack.game.screen.iter().flatten() {
        match &p.show {
            Shows::Number(what) | Shows::Bar(BarOf::Count { what, .. }) => { slot(&mut steps.counts, what); }
            _ => {}
        }
    }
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
            When::Hits(what) => If::Hits(kind(what)?),
            When::RunsOut(what) if pack.kind(what).is_some_and(|k| pack.kinds[k].hearts.is_some()) => If::RunsOut(kind(what)?),
            When::RunsOut(what) => return Err(wrong(format!("“{what}” cannot run out of hearts: it has no “hearts” in its kind."))),
            When::Pressed(key) if crate::files::KEYS.contains(&&**key) => If::Pressed(pack.keys().iter().position(|k| k == key).unwrap_or(0)),
            When::Pressed(key) => return Err(wrong(format!("“{key}” is not a key that can be chosen. These can: {}.", crate::files::KEYS.join(", ")))),
            When::Every(s) if (0.05..=3600.0).contains(s) => If::Every((s * 60.0).round() as u64),
            When::Every(_) => return Err(wrong("“every” is from 0.05 to 3600 seconds.".into())),
            When::Finishes(n) if *n > 0 => If::Finishes(*n),
            When::Finishes(_) => return Err(wrong("the first to come in is 1.".into())),
            When::Lit(_) | When::HeartsLeft(_) | When::Chance(_) => return Err(wrong("lit, hearts_left and chance are for “if”: they do not happen, they are so or not.".into())),
        };
        if let Some(level) = &rule.level && !pack.levels.contains_key(level) { return Err(wrong(format!("there is no level called “{level}”."))) }
        let which = |name: &str| match (name, when) {
            ("it", If::Touches { .. } | If::LandsOn(_) | If::Sees(_) | If::Hits(_) | If::RunsOut(_)) => Ok(Which::It),
            ("it", _) => Err(wrong("“it” is what was touched, and nothing is here.".into())),
            _ => kind(name).map(Which::All),
        };
        let seconds = |s: f64| if (0.0..=3600.0).contains(&s) { Ok((s * 60.0).round() as u64) } else { Err(wrong("a time is from 0 to 3600 seconds.".into())) };
        let hearts = || if pack.game.hearts == 0 { Err(wrong("there are no hearts to lose or gain: say how many in game.json, such as “hearts”: 3.".into())) } else { Ok(()) };
        let asks = |counts: &mut Vec<String>, what: &When| Ok(match what {
            When::Counted { what, reaches } => If::Counted { slot: slot(counts, what), reaches: *reaches },
            When::AllLit(what) => If::AllLit(kind(what)?),
            When::Lit(what) => If::Lit(which(what)?),
            When::HeartsLeft(n) => { hearts()?; If::HeartsLeft(*n) }
            When::Chance(c) if (0.0..=1.0).contains(c) => If::Chance(*c),
            When::Chance(_) => return Err(wrong("a chance is from 0 to 1.".into())),
            _ => return Err(wrong("“if” is one of counted, all_lit, lit, hearts_left and chance.".into())),
        });
        let only = rule.only.as_ref().map(|only| asks(&mut steps.counts, only)).transpose()?;
        let mut acts = Vec::new();
        // What is still to be written down, the last first: a step, or the end of one side of a choice.
        enum Next<'a> { Do(&'a Do), No(usize, &'a [Do]), End(usize) }
        let mut choices = 0;
        let mut todo: Vec<Next> = rule.does.iter().rev().map(Next::Do).collect();
        while let Some(next) = todo.pop() {
            let act = match next {
                Next::No(at, no) => {
                    // Over the other side, when there is one.
                    let over = acts.len();
                    if !no.is_empty() { acts.push(Act::Jump(0)) }
                    let here = acts.len();
                    if let Some(Act::Choose { no, .. }) = acts.get_mut(at) { *no = here }
                    if !no.is_empty() { todo.push(Next::End(over)); todo.extend(no.iter().rev().map(Next::Do)) }
                    continue;
                }
                Next::End(at) => { acts[at] = Act::Jump(acts.len()); continue }
                Next::Do(act) => act,
            };
            acts.push(match act {
                Do::Light(w) => Act::Light(which(w)?),
                Do::Dark(w) => Act::Dark(which(w)?),
                Do::Vanish(w) => Act::Vanish(which(w)?),
                Do::Make { what, at, most } => Act::Make { kind: kind(what)?, most: most.unwrap_or(crate::feats::MOST_MADE as u32), at: match at.as_str() { "you" => Where::You, "it" => { which("it")?; Where::It } of => Where::Any(kind(of)?) } },
                Do::Hurt(w) => Act::Hurt(which(w)?),
                Do::Play(sound) if pack.sounds.contains_key(sound) => Act::Play(sound.as_str().into()),
                Do::Play(sound) => return Err(wrong(format!("there is no sound called “{sound}”."))),
                Do::Count(what) => Act::Count(slot(&mut steps.counts, what)),
                Do::Take { how_many, .. } if *how_many < 1 => return Err(wrong("one or more are taken.".into())),
                Do::Take { what, how_many } => Act::Take(slot(&mut steps.counts, what), *how_many),
                Do::Say(words) => Act::Say(words.as_str().into()),
                Do::GoBack => Act::GoBack,
                Do::BackToStart => Act::BackToStart,
                Do::Keep => Act::Keep,
                Do::LoseHeart => { hearts()?; Act::Heart(-1) }
                Do::GainHeart => { hearts()?; Act::Heart(1) }
                Do::GoTo(level) if pack.levels.contains_key(level) => Act::GoTo(level.as_str().into()),
                Do::GoTo(level) => return Err(wrong(format!("there is no level called “{level}”."))),
                Do::Win => Act::Win,
                Do::RunsAway(who) => {
                    let who = which(who)?;
                    let kind = match (who, when) { (Which::All(k), _) | (Which::It, If::Touches { kind: k, .. } | If::LandsOn(k) | If::Sees(k) | If::Hits(k) | If::RunsOut(k)) => k, _ => continue };
                    if pack.kinds[kind].mind.is_none() { return Err(wrong(format!("“{}” does not move by itself, so it cannot run away: it has no “mind” in its kind.", pack.kinds[kind].name))) }
                    Act::RunsAway(who)
                }
                Do::Feels { who, mood } => Act::Feels(if who == "you" { None } else { Some(which(who)?) }, crate::moods::named(mood).map_err(&wrong)?),
                Do::Speaks { who, words } => Act::Speaks(if who == "you" { None } else { Some(which(who)?) }, words.as_str().into()),
                Do::Run(name) => {
                    let Some(script) = pack.scripts.get(name) else { return Err(wrong(format!("there is no scripts/{name}.js."))) };
                    for (word, written, line) in &script.says { fits(pack, *word, written.as_deref(), &mut steps.counts).map_err(|why| format!("scripts/{name}.js, line {line}: {why}"))? }
                    Act::Run(script.clone())
                }
                Do::Shake => Act::Shake,
                Do::Wait(s) => Act::Wait(seconds(*s)?),
                Do::Choose { only, yes, no } => {
                    todo.push(Next::No(acts.len(), no));
                    todo.extend(yes.iter().rev().map(Next::Do));
                    choices += 1;
                    Act::Choose { only: asks(&mut steps.counts, only)?, n: choices - 1, no: 0 }
                }
            });
        }
        let here = rule.level.as_ref().is_none_or(|l| *l == pack.level);
        steps.rules.push(Todo { when: if here { when } else { If::Elsewhere }, only, acts });
    }
    Ok(steps)
}

/// Whether what a script says can be, as far as it is written out.
fn fits(pack: &Pack, word: Word, written: Option<&str>, counts: &mut Vec<String>) -> Result<(), String> {
    let kind = |name: &str| pack.kind(name).ok_or_else(|| if name == "it" || name == "you" { format!("{name} is written without quotes.") } else { format!("there is no kind called “{name}”.") });
    match (word, written) {
        (Word::LoseHeart | Word::GainHeart | Word::Hearts, _) if pack.game.hearts == 0 => return Err("there are no hearts to lose or gain: say how many in game.json, such as “hearts”: 3.".into()),
        (Word::Light | Word::Dark | Word::Vanish | Word::AllLit | Word::IsLit | Word::All | Word::Hurt | Word::Make | Word::HowMany, Some(name)) => { kind(name)?; }
        (Word::RunAway, Some(name)) => if pack.kinds[kind(name)?].mind.is_none() { return Err(format!("“{name}” does not move by itself, so it cannot run away: it has no “mind” in its kind.")) },
        (Word::Feel | Word::Speak, Some(name)) => { kind(name)?; }
        (Word::Play, Some(name)) if !pack.sounds.contains_key(name) => return Err(format!("there is no sound called “{name}”.")),
        (Word::GoTo, Some(name)) if !pack.levels.contains_key(name) => return Err(format!("there is no level called “{name}”.")),
        (Word::Count | Word::Add | Word::Take | Word::Set, Some(name)) => if !counts.iter().any(|c| c == name) { counts.push(name.to_owned()) },
        (Word::Count | Word::Add | Word::Take | Word::Set, None) => return Err("the name of a count is written out between quotes.".into()),
        _ => {}
    }
    Ok(())
}

impl Rule {
    /// Whether it waits for the same thing as another.
    pub fn same(&self, other: &Rule) -> bool { self.when == other.when && self.level == other.level && self.only == other.only }
}

/// What just happened, for the window and the sound. Whoever draws the game empties it.
#[derive(Resource, Default)]
pub struct Happened(pub Vec<What>);
#[derive(Clone, Debug, PartialEq)]
pub enum What { /** Something new, by its name. */ Made(Arc<str>), /** Something lost hearts, and has so many left. */ Hurt(Arc<str>, u32), /** You hit it, with something of a kind or with your own hand. */ Hit { what: Arc<str>, with: Option<usize>, at: crate::physics::Vector }, /** It had no hearts left. */ Ended { what: Arc<str>, kind: usize, at: crate::physics::Vector, bursts: bool }, Threw(usize, crate::physics::Vector), /** From where, and which way. */ Swung(crate::physics::Vector, f64), Dashed, Blocked, PickedUp(Arc<str>), LetGo(Arc<str>), Lit(Arc<str>), Darkened(Arc<str>), Vanished(Arc<str>), Sound(Arc<str>), Said(Arc<str>), /** Said by one of the things: which, and what. */ Spoke(Arc<str>, Arc<str>), Counted(usize), WentBack, /** What happens next time starts here. */ Kept, /** How many hearts are left, and whether one was lost. */ Hearts(u32, bool), /** One that saw you, by its name. */ Noticed(Arc<str>), /** On the way to another level. */ Leaves, /** In another level now. */ Came(Arc<str>), Won, Jumped, /** How fast it came down. */ Landed(f64), Shook, /** A race is about to begin, in so many seconds, and begins. */ Waits(u32), Went, /** You passed a flag, began another lap, and came in at this place. */ Flag, Lap(u32), Finished(u32), /** You got into something, or out of it. */ GotIn, GotOut, /** A rule had its turn. */ Ran(Ran), /** A script stopped, and why. */ Wrong(Arc<str>) }
/// What a rule did: which one, what each choice it came to was, by its number in the rule, and whether it is not done yet.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Ran { pub rule: usize, /** It was met, and its `if` was not so. */ pub not: bool, pub chose: Vec<(usize, bool)>, /** The lines of its script that had their turn. */ pub lines: Vec<u32>, pub waits: bool }

/// Rules that go on in a while.
#[derive(Resource, Clone, Debug, Default, PartialEq)]
pub struct Later(pub Vec<Waits>);
#[derive(Clone, Debug, PartialEq)]
pub struct Waits { left: u64, at: usize, it: Option<Arc<str>>, ran: Ran, script: Option<Box<Running>> }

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
    /// Hit by you, and out of hearts; those whose rules have run end after them.
    pub hits: Vec<(Arc<str>, Entity)>,
    pub out: Vec<(Arc<str>, Entity)>,
    pub over: Vec<(Arc<str>, Entity)>,
    /// Keys that went down in this step.
    pub pressed: Vec<usize>,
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

pub fn touch(physics: Res<Physics>, figure: Res<crate::flat::Figure>, rules: Res<Rules>, mut touching: ResMut<Touching>, who: Query<(&Place, &Solid, &Player, Option<&crate::drive::Car>)>, things: Query<(&Thing, &Place, Option<&Mind>)>) {
    let mut now = BTreeSet::new();
    let (mut landed, mut again) = (Vec::new(), false);
    for (place, solid, p, car) in &who {
        again |= p.just_unsafe();
        let query = physics.0.query_pipeline_with_filter(QueryFilter::default().exclude_rigid_body(solid.0));
        let (stands, shape) = match car { None => (Pose::from_translation(place.at), rapier3d_f64::prelude::SharedShape::new(figure.shape(TOUCH))), Some(c) => (Pose::from_parts(place.at, place.turn) * Pose::from_translation(c.build.middle), c.build.shape(TOUCH)) };
        for (_, collider) in query.intersect_shape(stands, &*shape) {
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

/// Whether something that is so or not, is. `mix` is what a chance goes by, so that a game goes the same way twice.
fn so(world: &World, what: If, it: Option<&Arc<str>>, mix: u64) -> bool {
    match what {
        If::Counted { slot, reaches } => world.resource::<Score>().0.get(slot).is_some_and(|n| *n >= reaches),
        If::AllLit(kind) | If::Lit(Which::All(kind)) => all_lit(world, kind),
        If::Lit(Which::It) => it.is_some_and(|id| world.resource::<Known>().changed.get(id).is_some_and(|c| c.lit)),
        If::HeartsLeft(n) => world.resource::<Hearts>().0 <= n,
        If::Finishes(n) => world.get_resource::<crate::race::Race>().and_then(|r| r.came).is_some_and(|came| came <= n),
        If::Chance(c) => luck(world, mix) < c,
        _ => false,
    }
}
/// Whether a rule's `if` is so, as far as that can be told before it happens.
pub fn allowed(world: &World, rule: &Todo) -> bool { rule.only.is_none_or(|only| matches!(only, If::Chance(_) | If::Lit(Which::It)) || so(world, only, None, 0)) }
fn may(world: &World, rule: &Todo, n: usize, it: Option<&Arc<str>>) -> bool { rule.only.is_none_or(|only| so(world, only, it, (n as u64) << 10)) }

pub fn run(world: &mut World) {
    if *world.resource::<State>() == State::Won || world.resource::<Leaving>().0.is_some() { return }
    let Rules(steps) = world.resource::<Rules>().clone();
    if world.resource::<Score>().0.len() < steps.counts.len() { world.resource_mut::<Score>().0.resize(steps.counts.len(), 0) }
    let (touched, landed, seen) = { let mut t = world.resource_mut::<Touching>(); (std::mem::take(&mut t.new), std::mem::take(&mut t.landed), std::mem::take(&mut t.seen)) };
    let mut left = MOST;
    let (due, still): (Vec<Waits>, Vec<Waits>) = std::mem::take(&mut world.resource_mut::<Later>().0).into_iter().map(|w| Waits { left: w.left.saturating_sub(1), ..w }).partition(|w| w.left == 0);
    world.resource_mut::<Later>().0 = still;
    for w in due {
        let Some(rule) = steps.rules.get(w.ran.rule) else { continue };
        let e = w.it.as_ref().and_then(|id| world.query::<(Entity, &Thing)>().iter(world).find(|(_, t)| t.id == *id).map(|(e, _)| e));
        act(world, &rule.acts, w.at, w.it.as_ref(), e, Ran { waits: false, ..w.ran }, w.script, &mut left);
    }
    let met = landed.into_iter().map(|t| (1, t)).chain(seen.into_iter().map(|t| (2, t))).chain(touched.into_iter().map(|t| (0, t)));
    let (hits, out, pressed) = { let mut t = world.resource_mut::<Touching>(); let out = std::mem::take(&mut t.out); t.over.extend(out.iter().cloned()); (std::mem::take(&mut t.hits), out, std::mem::take(&mut t.pressed)) };
    for (how, (id, e)) in met.chain(hits.into_iter().map(|t| (3, t))).chain(out.into_iter().map(|t| (4, t))) {
        let Some(kind) = world.get::<Thing>(e).map(|t| t.kind) else { continue };
        if how == 1 { player::bounce(world) }
        for (n, rule) in steps.rules.iter().enumerate() {
            let first = match rule.when { If::Touches { kind: k, first } if how == 0 && k == kind => first, If::LandsOn(k) if how == 1 && k == kind => false, If::Sees(k) if how == 2 && k == kind => false, If::Hits(k) if how == 3 && k == kind => false, If::RunsOut(k) if how == 4 && k == kind => false, _ => continue };
            if !may(world, rule, n, Some(&id)) { tell(world, What::Ran(Ran { rule: n, not: true, ..Ran::default() })); continue }
            if first && !world.resource_mut::<Touching>().done.insert((n, Some(id.clone()))) { continue }
            act(world, &rule.acts, 0, Some(&id), Some(e), Ran { rule: n, ..Ran::default() }, None, &mut left);
        }
    }
    // What the steps above did may set off others, and those others still.
    let tick = world.resource::<Clock>().tick;
    let mut again = false;
    loop {
        let mut more = false;
        for (n, rule) in steps.rules.iter().enumerate() {
            let (now, once) = match rule.when {
                If::Counted { .. } | If::AllLit(_) | If::Finishes(_) => (so(world, rule.when, None, 0), true),
                If::Every(steps) => (!again && tick > 0 && tick.is_multiple_of(steps), false),
                If::Pressed(key) => (!again && pressed.contains(&key), false),
                If::Below(z) => (world.query_filtered::<&Place, With<Player>>().iter(world).any(|p| p.at.z < z), false),
                _ => continue,
            };
            if !now || !may(world, rule, n, None) || (once && !world.resource_mut::<Touching>().done.insert((n, None))) { continue }
            act(world, &rule.acts, 0, None, None, Ran { rule: n, ..Ran::default() }, None, &mut left);
            more |= once;
        }
        again = true;
        if !more || left == 0 { break }
    }
}

/// Does a rule's steps from `at` on, and says what it did.
#[allow(clippy::too_many_arguments)]
fn act(world: &mut World, acts: &[Act], mut at: usize, it: Option<&Arc<str>>, met: Option<Entity>, mut ran: Ran, mut script: Option<Box<Running>>, left: &mut usize) {
    loop {
        if let Some(mut s) = script.take() {
            let stopped = s.go(world);
            ran.lines = s.lines.iter().copied().collect();
            match stopped {
                Stopped::Done => {}
                Stopped::Waits(steps) => {
                    ran.waits = true;
                    world.resource_mut::<Later>().0.push(Waits { left: steps, at, it: it.cloned(), ran: ran.clone(), script: Some(s) });
                    break;
                }
                Stopped::Wrong(why) => { tell(world, What::Wrong(why.as_str().into())); break }
            }
        }
        let Some(act) = acts.get(at) else { break };
        if *left == 0 { break }
        *left -= 1;
        at += 1;
        match act {
            Act::Light(which) => to_each(world, *which, it, Word::Light),
            Act::Dark(which) => to_each(world, *which, it, Word::Dark),
            Act::Vanish(which) => to_each(world, *which, it, Word::Vanish),
            Act::RunsAway(which) => to_each(world, *which, it, Word::RunAway),
            Act::Feels(which, mood) => feels(world, *which, it, *mood),
            Act::Speaks(which, words) => speaks(world, *which, it, words),
            Act::Hurt(which) => to_each(world, *which, it, Word::Hurt),
            Act::Make { kind, at: place, most } => make(world, *kind, *place, *most, it, met, (ran.rule as u64) << 10 | at as u64),
            Act::Play(sound) => tell(world, What::Sound(sound.clone())),
            Act::Count(slot) => { world.resource_mut::<Score>().0[*slot] += 1; tell(world, What::Counted(*slot)) }
            Act::Say(words) => tell(world, What::Said(words.clone())),
            Act::GoBack | Act::BackToStart => back(world, *act == Act::BackToStart, it.is_some()),
            Act::Keep => { player::keep(world); tell(world, What::Kept) }
            Act::Heart(by) => heart(world, *by, met),
            Act::GoTo(level) => go_to(world, level),
            Act::Take(slot, n) => { let all = &mut world.resource_mut::<Score>().0[*slot]; *all = (*all - n).max(0); tell(world, What::Counted(*slot)) }
            Act::Shake => tell(world, What::Shook),
            Act::Wait(0) => {}
            Act::Wait(steps) => {
                ran.waits = true;
                world.resource_mut::<Later>().0.push(Waits { left: *steps, at, it: it.cloned(), ran: ran.clone(), script: None });
                break;
            }
            Act::Run(s) => script = Some(Box::new(Running::new(s.clone(), it.cloned()))),
            Act::Choose { only, n, no } => {
                let yes = so(world, *only, it, (ran.rule as u64) << 10 | at as u64);
                ran.chose.push((*n, yes));
                if !yes { at = *no }
            }
            Act::Jump(to) => at = *to,
            Act::Win => win(world),
        }
    }
    tell(world, What::Ran(ran));
}

pub(crate) fn back(world: &mut World, start: bool, someone: bool) {
    world.resource_mut::<Touching>().someone = someone;
    // What goes on wheels is put back on its road, the way that goes, and not at the edge it went over.
    let on_road = if start { None } else { crate::drive::nearest_road(world) };
    player::put(world, |p| if start { p.start } else { on_road.unwrap_or(p.firm) });
    minds::forget(world);
    tell(world, What::WentBack);
}
pub(crate) fn win(world: &mut World) { *world.resource_mut::<State>() = State::Won; tell(world, What::Won) }
pub(crate) fn go_to(world: &mut World, level: &Arc<str>) {
    let mut leaving = world.resource_mut::<Leaving>();
    if leaving.0.is_none() { leaving.0 = Some((level.clone(), LEAVES)); tell(world, What::Leaves) }
}
/// What is done to things, to one or to all of a kind, by the word for it.
pub(crate) fn to_each(world: &mut World, which: Which, it: Option<&Arc<str>>, word: Word) {
    each(world, which, it, |world, id, kind, e| match word {
        Word::Light | Word::Dark => light(world, id, kind, e, word == Word::Light),
        Word::Vanish => {
            crate::feats::gone(world, id, e);
            tell(world, What::Vanished(id.clone()));
        }
        Word::Hurt => if let Some(e) = e { crate::feats::hurt(world, e, 1, None) },
        _ => if let Some(mut m) = e.and_then(|e| world.get_mut::<Mind>(e)) { m.scare() },
    });
}
/// How somebody feels from now on; you, when it is none of the others.
pub(crate) fn feels(world: &mut World, which: Option<Which>, it: Option<&Arc<str>>, mood: u8) {
    let set = |world: &mut World, id: &Arc<str>| world.resource_mut::<Known>().changed.entry(id.clone()).or_default().feels = Some(mood);
    match which { Some(which) => each(world, which, it, |world, id, _, _| set(world, id)), None => set(world, &crate::code::YOU.into()) }
}
/// Somebody says something: `it`, the nearest of a kind, or you, when it is none of the others. Nobody, when they are gone.
pub(crate) fn speaks(world: &mut World, which: Option<Which>, it: Option<&Arc<str>>, words: &Arc<str>) {
    let who = match which {
        None => Some(crate::code::YOU.into()),
        Some(Which::It) => it.filter(|id| world.query::<&Thing>().iter(world).any(|t| t.id == **id)).cloned(),
        Some(Which::All(kind)) => {
            let you = world.query_filtered::<&Place, With<Player>>().iter(world).next().map_or(crate::Vector::ZERO, |p| p.at);
            world.query::<(&Thing, &Place)>().iter(world).filter(|(t, _)| t.kind == kind).min_by(|a, b| a.1.at.distance(you).total_cmp(&b.1.at.distance(you))).map(|(t, _)| t.id.clone())
        }
    };
    if let Some(who) = who { tell(world, What::Spoke(who, words.clone())) }
}
/// Something new of a kind, when there are fewer of them than `most`.
pub(crate) fn make(world: &mut World, kind: usize, at: Where, most: u32, it: Option<&Arc<str>>, met: Option<Entity>, mix: u64) {
    if crate::feats::count(world, kind) >= most as usize { return }
    let things::Playing(pack) = world.resource::<things::Playing>().clone();
    let e = match at {
        Where::You => world.query_filtered::<Entity, With<Player>>().iter(world).next(),
        Where::It => met.or_else(|| { let id = it?; world.query::<(Entity, &Thing)>().iter(world).find(|(_, t)| t.id == *id).map(|(e, _)| e) }),
        Where::Any(of) => crate::feats::any(world, of, mix),
    };
    let to = match (at, e) {
        (Where::You, Some(e)) => world.get::<Place>(e).map(|p| { let a = p.turn * crate::physics::Vector::X; (p.at + a * 1.2, libm::atan2(a.y, a.x)) }),
        (_, Some(e)) => crate::feats::comes_from(world, e, &pack),
        _ => None,
    };
    if let Some((at, way)) = to { crate::feats::make(world, kind, at, way); }
}
pub(crate) fn all_lit(world: &World, kind: usize) -> bool { let known = world.resource::<Known>(); known.all.get(&kind).is_some_and(|all| known.lit.get(&kind) == Some(all)) }
/// From 0 to 1, by the step the game is at, so that a game goes the same way twice.
pub(crate) fn luck(world: &World, mix: u64) -> f64 {
    let mut x = (world.resource::<Clock>().tick << 20 ^ mix).wrapping_add(0x9e37_79b9_7f4a_7c15);
    x = (x ^ x >> 30).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ x >> 27).wrapping_mul(0x94d0_49bb_1331_11eb);
    ((x ^ x >> 31) >> 11) as f64 / (1u64 << 53) as f64
}

pub(crate) fn heart(world: &mut World, by: i64, met: Option<Entity>) {
    let all = world.resource::<things::Playing>().0.game.hearts;
    let now = world.resource::<Hearts>().0;
    if by > 0 {
        if now < all { world.resource_mut::<Hearts>().0 = now + 1; tell(world, What::Hearts(now + 1, false)) }
        return;
    }
    let from = met.and_then(|e| world.get::<Place>(e)).map(|p| p.at);
    if crate::feats::stops(world, from) || !player::hurt(world, from) { return }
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
    here.iter().filter(|(_, t)| crate::feats::made(&t.id)).for_each(|(e, t)| to(world, &t.id, t.kind, Some(*e)));
    let here: std::collections::BTreeMap<Arc<str>, Entity> = here.into_iter().map(|(e, t)| (t.id, e)).collect();
    let pack = world.resource::<things::Playing>().0.clone();
    for t in pack.squares.values().flatten().filter(|t| pack.kind(&t.kind) == Some(kind)) {
        let id: Arc<str> = t.id.as_str().into();
        if world.resource::<Known>().changed.get(&id).is_some_and(|c| c.gone) { continue }
        to(world, &id, kind, here.get(&id).copied());
    }
}
