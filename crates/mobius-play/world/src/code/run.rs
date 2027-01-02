//! Works a script through, until it is done, waits, or something is wrong with it.
use super::{Op, Script, Sum, Val, With, Word, YOU};
use crate::physics::{Rotation, Vector};
use crate::player::{self, Player};
use crate::rules::{self, Happened, Score, What, Which};
use crate::things::{self, Clock, Hearts, Known, Place, Playing, Rules, Thing, Was};
use bevy_ecs::prelude::*;
use std::collections::BTreeSet;
use std::sync::Arc;

/// Small steps in one sixtieth of a second, at most.
const MOST: usize = 200_000;
/// How much one script holds at most, in lists and the values in them, and how long one list is.
const HOLDS: usize = 50_000;
const LIST: usize = 10_000;
const CALLS: usize = 64;
const LONG: usize = 2_000;

#[derive(Clone, Debug, PartialEq)]
enum Held { List(Vec<Val>), Named(Vec<(Arc<str>, Val)>) }
#[derive(Clone, Debug, PartialEq)]
struct Frame { at: usize, holds: Vec<Val> }
/// A script under way, with all it holds.
#[derive(Clone, Debug, PartialEq)]
pub struct Running { script: Arc<Script>, it: Option<Arc<str>>, pile: Vec<Val>, frames: Vec<Frame>, held: Vec<Held>, /** What all that weighs, and what it did when what nothing points to was last let go. */ weighs: usize, kept: usize, line: u32, luck: u64, /** The lines that had their turn. */ pub lines: BTreeSet<u32> }
pub enum Stopped { Done, /** So many steps. */ Waits(u64), Wrong(String) }
type Ok<T> = Result<T, String>;

fn kind_of(v: &Val) -> &'static str { match v { Val::Nothing => "nothing", Val::Is(_) => "true or false", Val::Num(_) => "a number", Val::Words(_) => "words", Val::Thing(_) => "a thing", Val::List(_) => "a list", Val::Named(_) => "a set of values" } }
/// Long words weigh more than a number.
fn weight(v: &Val) -> usize { if let Val::Words(w) = v { 1 + w.len() / 64 } else { 1 } }
impl Held {
    fn values(&self) -> impl Iterator<Item = &Val> { let (l, n): (&[Val], &[(Arc<str>, Val)]) = match self { Held::List(l) => (l, &[]), Held::Named(n) => (&[], n) }; l.iter().chain(n.iter().map(|(_, v)| v)) }
    fn weight(&self) -> usize { 1 + self.values().map(weight).sum::<usize>() }
}
fn so(v: &Val) -> bool { match v { Val::Nothing => false, Val::Is(b) => *b, Val::Num(n) => *n != 0.0 && !n.is_nan(), Val::Words(w) => !w.is_empty(), _ => true } }

impl Running {
    pub fn new(script: Arc<Script>, it: Option<Arc<str>>) -> Running {
        let holds = script.parts.first().map_or(0, |p| p.holds);
        Running { script, it, pile: Vec::new(), frames: vec![Frame { at: 0, holds: vec![Val::Nothing; holds] }], held: Vec::new(), weighs: 0, kept: 0, line: 1, luck: 0, lines: BTreeSet::new() }
    }
    pub fn go(&mut self, world: &mut World) -> Stopped {
        match self.work(world) {
            Ok(None) => Stopped::Done,
            Ok(Some(steps)) => Stopped::Waits(steps),
            Err(why) => Stopped::Wrong(format!("scripts/{}.js, line {}: {why}", self.script.name, self.line)),
        }
    }
    fn take(&mut self) -> Val { self.pile.pop().unwrap_or(Val::Nothing) }
    fn num(&mut self) -> Ok<f64> { let v = self.take(); self.number(&v) }
    fn number(&self, v: &Val) -> Ok<f64> { match v { Val::Num(n) => Ok(*n), Val::Is(b) => Ok(f64::from(u8::from(*b))), other => Err(format!("a number is needed here, and this is {}.", kind_of(other))) } }
    fn hold(&mut self, what: Held) -> usize { self.weighs += what.weight(); self.held.push(what); self.held.len() - 1 }
    /// Lets go of the lists and sets of values that nothing points to any more, and numbers the rest anew. Only between two
    /// steps, when all that is in use lies on the pile or is kept by name.
    fn tidy(&mut self) {
        let mut now: Vec<Option<usize>> = vec![None; self.held.len()];
        let mut left: Vec<usize> = Vec::new();
        let mut found = |v: &mut Val, left: &mut Vec<usize>| if let Val::List(i) | Val::Named(i) = v {
            let to = *now[*i].get_or_insert_with(|| { left.push(*i); left.len() - 1 });
            *i = to;
        };
        for v in self.pile.iter_mut().chain(self.frames.iter_mut().flat_map(|f| &mut f.holds)) { found(v, &mut left) }
        let mut kept: Vec<Held> = Vec::new();
        // What is kept may point to more, which goes on the end of `left`.
        while let Some(&i) = left.get(kept.len()) {
            let mut one = std::mem::replace(&mut self.held[i], Held::List(Vec::new()));
            match &mut one { Held::List(l) => for v in l { found(v, &mut left) }, Held::Named(n) => for (_, v) in n { found(v, &mut left) } }
            kept.push(one);
        }
        self.held = kept;
        self.weighs = self.held.iter().map(Held::weight).sum();
        self.kept = self.weighs;
    }
    fn words(&self, v: &Val) -> String {
        match v {
            Val::Nothing => "nothing".into(),
            Val::Is(b) => b.to_string(),
            Val::Num(n) => if n.fract() == 0.0 && n.abs() < 1e15 { format!("{n:.0}") } else { format!("{}", (n * 1e6).round() / 1e6) },
            Val::Words(w) => w.to_string(),
            Val::Thing(id) => if &**id == YOU { "you".into() } else { id.to_string() },
            Val::List(i) => match &self.held[*i] { Held::List(l) => l.iter().take(50).map(|v| if matches!(v, Val::List(_) | Val::Named(_)) { "…".into() } else { self.words(v) }).collect::<Vec<_>>().join(", "), Held::Named(_) => String::new() },
            Val::Named(_) => "…".into(),
        }
    }

    fn work(&mut self, world: &mut World) -> Ok<Option<u64>> {
        let script = self.script.clone();
        for _ in 0..MOST {
            if self.weighs > HOLDS * 2 { self.tidy(); if self.weighs > HOLDS { return Err("it holds too much in its lists.".into()) } }
            let Some(frame) = self.frames.last_mut() else { return Ok(None) };
            let at = frame.at;
            frame.at += 1;
            let Some(op) = script.ops.get(at) else { return Ok(None) };
            match op {
                Op::Line(n) => { self.line = *n; if self.lines.len() < LONG { self.lines.insert(*n); } }
                Op::Give(v) => self.pile.push(v.clone()),
                Op::It => self.pile.push(self.it.clone().map_or(Val::Nothing, Val::Thing)),
                Op::Load(i) => { let v = frame.holds.get(*i).cloned().unwrap_or(Val::Nothing); self.pile.push(v) }
                Op::Store(i) => { let v = self.pile.pop().unwrap_or(Val::Nothing); if let Some(h) = frame.holds.get_mut(*i) { *h = v } }
                Op::Drop => { self.take(); }
                Op::Twice => { let v = self.take(); self.pile.extend([v.clone(), v]) }
                Op::TwoTwice => { let (b, a) = (self.take(), self.take()); self.pile.extend([a.clone(), b.clone(), a, b]) }
                Op::Jump(to) => frame.at = *to,
                Op::Unless(to) => { let v = self.pile.pop().unwrap_or(Val::Nothing); if !so(&v) { frame.at = *to } }
                Op::AndElse(to) => if self.pile.last().is_some_and(so) { self.pile.pop(); } else { frame.at = *to },
                Op::OrElse(to) => if self.pile.last().is_some_and(so) { frame.at = *to } else { self.pile.pop(); },
                Op::Not => { let v = self.take(); self.pile.push(Val::Is(!so(&v))) }
                Op::Minus => { let n = self.num()?; self.pile.push(Val::Num(-n)) }
                Op::With(with) => { let (b, a) = (self.take(), self.take()); let v = self.with(*with, &a, &b)?; self.pile.push(v) }
                Op::List(n) => { let list = self.pile.split_off(self.pile.len().saturating_sub(*n)); let i = self.hold(Held::List(list)); self.pile.push(Val::List(i)) }
                Op::Named(names) => { let all = self.pile.split_off(self.pile.len().saturating_sub(names.len())); let i = self.hold(Held::Named(names.iter().cloned().zip(all).collect())); self.pile.push(Val::Named(i)) }
                Op::Get => { let (key, of) = (self.take(), self.take()); let v = self.get(&of, &key)?; self.pile.push(v) }
                Op::Put => { let (v, key, of) = (self.take(), self.take(), self.take()); self.put(&of, &key, v.clone())?; self.pile.push(v) }
                Op::Push => {
                    let (v, of) = (self.take(), self.take());
                    let Val::List(i) = of else { return Err(format!("only a list has .push(), and this is {}.", kind_of(&of))) };
                    let Held::List(l) = &mut self.held[i] else { continue };
                    if l.len() >= LIST { return Err("the list is too long.".into()) }
                    self.weighs += weight(&v);
                    l.push(v);
                    let n = l.len() as f64;
                    self.pile.push(Val::Num(n));
                }
                Op::Pop => {
                    let of = self.take();
                    let Val::List(i) = of else { return Err(format!("only a list has .pop(), and this is {}.", kind_of(&of))) };
                    let v = if let Held::List(l) = &mut self.held[i] { l.pop() } else { None };
                    self.pile.push(v.unwrap_or(Val::Nothing));
                }
                Op::Sum(sum) => { let v = self.sum(*sum)?; self.pile.push(Val::Num(v)) }
                Op::Call(part, n) => {
                    if self.frames.len() >= CALLS { return Err("functions call each other without an end.".into()) }
                    let part = &script.parts[*part];
                    let mut holds = self.pile.split_off(self.pile.len().saturating_sub(*n));
                    holds.resize(part.holds.max(*n), Val::Nothing);
                    self.frames.push(Frame { at: part.at, holds });
                }
                Op::Back => { self.frames.pop(); if self.frames.is_empty() { return Ok(None) } }
                Op::Say(Word::Wait, n) => {
                    let seconds = if *n == 0 { 0.0 } else { self.num()? };
                    if !(0.0..=3600.0).contains(&seconds) { return Err("it waits from 0 to 3600 seconds.".into()) }
                    self.pile.push(Val::Nothing);
                    // What waits is kept with every moment one can go back to, so it is kept small.
                    if self.weighs > self.kept * 2 + 200 { self.tidy() }
                    return Ok(Some(((seconds * 60.0).round() as u64).max(1)));
                }
                Op::Say(word, n) => {
                    let given = self.pile.split_off(self.pile.len().saturating_sub(*n));
                    let v = self.say(world, *word, &given)?;
                    self.pile.push(v);
                }
            }
        }
        Err("it goes round and round here without an end. In a loop that should go on while the game does, put wait().".into())
    }

    fn with(&self, with: With, a: &Val, b: &Val) -> Ok<Val> {
        Ok(match with {
            With::Same => Val::Is(a == b),
            With::Other => Val::Is(a != b),
            With::Add if matches!(a, Val::Words(_)) || matches!(b, Val::Words(_)) => {
                let all = self.words(a) + &self.words(b);
                if all.len() > LONG { return Err("the words are too long.".into()) }
                Val::Words(all.as_str().into())
            }
            _ => {
                let (a, b) = (self.number(a)?, self.number(b)?);
                match with {
                    With::Add => Val::Num(a + b), With::Less => Val::Num(a - b), With::Times => Val::Num(a * b), With::By => Val::Num(a / b), With::Rest => Val::Num(a % b), With::Power => Val::Num(libm::pow(a, b)),
                    With::Under => Val::Is(a < b), With::Over => Val::Is(a > b), With::UpTo => Val::Is(a <= b), _ => Val::Is(a >= b),
                }
            }
        })
    }
    fn sum(&mut self, sum: Sum) -> Ok<f64> {
        let b = self.num()?;
        Ok(match sum {
            Sum::Min => self.num()?.min(b), Sum::Max => self.num()?.max(b), Sum::Atan2 => libm::atan2(self.num()?, b),
            Sum::Abs => b.abs(), Sum::Round => (b + 0.5).floor(), Sum::Floor => b.floor(), Sum::Ceil => b.ceil(), Sum::Sqrt => b.sqrt(), Sum::Sin => libm::sin(b), Sum::Cos => libm::cos(b), Sum::Sign => if b == 0.0 { 0.0 } else { b.signum() },
        })
    }
    fn get(&self, of: &Val, key: &Val) -> Ok<Val> {
        let none = || Val::Nothing;
        match (of, key) {
            (Val::List(i), key) => { let Held::List(l) = &self.held[*i] else { return Ok(none()) }; Ok(match key { Val::Words(w) if &**w == "length" => Val::Num(l.len() as f64), Val::Num(n) if *n >= 0.0 => l.get(*n as usize).cloned().unwrap_or_else(none), _ => none() }) }
            (Val::Named(i), key) => { let name = self.words(key); let Held::Named(all) = &self.held[*i] else { return Ok(none()) }; Ok(all.iter().find(|(n, _)| **n == *name).map_or_else(none, |(_, v)| v.clone())) }
            (Val::Words(w), Val::Words(k)) if &**k == "length" => Ok(Val::Num(w.chars().count() as f64)),
            (Val::Thing(_), Val::Words(k)) => Err(format!("a thing has no “.{k}”. Where it is, is place(it), which has x, y and z.")),
            (other, key) => Err(format!("{} has no “{}”.", kind_of(other), self.words(key))),
        }
    }
    fn put(&mut self, of: &Val, key: &Val, v: Val) -> Ok<()> {
        let name = self.words(key);
        match of {
            Val::List(i) => {
                let (Held::List(l), Val::Num(n)) = (&mut self.held[*i], key) else { return Err("a place in a list is a number.".into()) };
                let n = *n as usize;
                if n >= LIST { return Err("the list is too long.".into()) }
                self.weighs += weight(&v) + (n + 1).saturating_sub(l.len());
                if n >= l.len() { l.resize(n + 1, Val::Nothing) }
                l[n] = v;
                Ok(())
            }
            Val::Named(i) => {
                let Held::Named(all) = &mut self.held[*i] else { return Ok(()) };
                if let Some((_, had)) = all.iter_mut().find(|(n, _)| **n == *name) { *had = v } else if all.len() < LIST { self.weighs += weight(&v); all.push((name.as_str().into(), v)) } else { return Err("the set of values is too long.".into()) }
                Ok(())
            }
            other => Err(format!("{} cannot be given a “{name}”.", kind_of(other))),
        }
    }

    // ---- What it says to the game ----
    fn say(&mut self, world: &mut World, word: Word, given: &[Val]) -> Ok<Val> {
        let first = given.first().unwrap_or(&Val::Nothing);
        let pack = world.resource::<Playing>().0.clone();
        let named = |v: &Val| match v { Val::Words(w) => Ok(w.clone()), other => Err(format!("a name between quotes is needed here, and this is {}.", kind_of(other))) };
        let kind = |v: &Val| { let name = named(v)?; pack.kind(&name).ok_or_else(|| format!("there is no kind called “{name}”.")) };
        let some = |v: &Val| match v { Val::Thing(id) => Ok(id.clone()), other => Err(format!("a thing is needed here, such as it or you, and this is {}.", kind_of(other))) };
        let which = |v: &Val| Ok::<_, String>(match v { Val::Words(_) => (Which::All(kind(v)?), None), other => (Which::It, Some(some(other)?)) });
        let slot = |world: &World, v: &Val| { let name = named(v)?; world.resource::<Rules>().0.counts.iter().position(|c| **c == *name).ok_or_else(|| format!("“{name}” is not counted anywhere. The name of a count is written out between quotes.")) };
        let tell = |world: &mut World, what: What| world.resource_mut::<Happened>().0.push(what);
        match word {
            Word::Light | Word::Dark | Word::Vanish | Word::RunAway | Word::Hurt => {
                let (which, it) = which(first)?;
                if it.as_ref().is_some_and(|i| &**i == YOU) { return Err("that is for things, not for you.".into()) }
                rules::to_each(world, which, it.as_ref(), word);
            }
            Word::Feel => {
                let mood = crate::moods::named(&named(given.get(1).unwrap_or(&Val::Nothing))?)?;
                let (which, it) = which(first)?;
                rules::feels(world, it.as_ref().is_none_or(|i| **i != *YOU).then_some(which), it.as_ref(), mood);
            }
            Word::Speak => {
                let (which, it) = which(first)?;
                let words = self.words(given.get(1).unwrap_or(&Val::Nothing));
                rules::speaks(world, it.as_ref().is_none_or(|i| **i != *YOU).then_some(which), it.as_ref(), &words.as_str().into());
            }
            Word::Play => { let name = named(first)?; if !pack.sounds.contains_key(&*name) { return Err(format!("there is no sound called “{name}”.")) } tell(world, What::Sound(name)) }
            Word::Say => { let words = self.words(first); tell(world, What::Said(words.as_str().into())) }
            Word::Shake => tell(world, What::Shook),
            Word::Count => { let i = slot(world, first)?; return Ok(Val::Num(world.resource::<Score>().0.get(i).copied().unwrap_or(0) as f64)) }
            Word::Add | Word::Take | Word::Set => {
                let (i, n) = (slot(world, first)?, given.get(1).map_or(Ok(1.0), |n| self.number(n))?);
                if n.fract() != 0.0 || n.abs() > 1e12 { return Err("counts are whole numbers.".into()) }
                let now = &mut world.resource_mut::<Score>().0[i];
                let was = *now;
                *now = match word { Word::Add => was + n as i64, Word::Take => (was - n as i64).max(0), _ => n as i64 };
                let (changed, now) = (*now != was, *now);
                if changed { tell(world, What::Counted(i)) }
                return Ok(Val::Num(now as f64));
            }
            Word::LoseHeart | Word::GainHeart => { let met = self.it.clone().and_then(|id| entity(world, &id)); rules::heart(world, if word == Word::GainHeart { 1 } else { -1 }, met) }
            Word::Hearts => return Ok(Val::Num(f64::from(world.resource::<Hearts>().0))),
            Word::Keep => { player::keep(world); tell(world, What::Kept) }
            Word::GoBack | Word::BackToStart => rules::back(world, word == Word::BackToStart, self.it.is_some()),
            Word::GoTo => { let level = named(first)?; if !pack.levels.contains_key(&*level) { return Err(format!("there is no level called “{level}”.")) } rules::go_to(world, &level) }
            Word::Win => rules::win(world),
            Word::IsLit | Word::AllLit => return Ok(Val::Is(if let Val::Words(_) = first { rules::all_lit(world, kind(first)?) } else { let id = some(first)?; world.resource::<Known>().changed.get(&id).is_some_and(|c| c.lit) })),
            Word::All => {
                let k = kind(first)?;
                let gone = &world.resource::<Known>().changed;
                let all = pack.stands().filter(|t| pack.kind(&t.kind) == Some(k) && !gone.get(t.id.as_str()).is_some_and(|c| c.gone)).chain(world.resource::<crate::feats::Made>().all.values().filter(|t| pack.kind(&t.kind) == Some(k))).map(|t| Val::Thing(t.id.as_str().into())).collect();
                return Ok(Val::List(self.hold(Held::List(all))));
            }
            Word::Near => {
                let (at, k, far) = (self.spot(world, first)?, kind(&given[1])?, self.number(&given[2])?);
                let it = if let Val::Thing(id) = first { Some(id.clone()) } else { None };
                let found = world.query::<(&Thing, &Place)>().iter(world).filter(|(t, _)| t.kind == k && Some(&t.id) != it.as_ref()).map(|(t, p)| (p.at.distance(at), t.id.clone())).filter(|(d, _)| *d <= far).min_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
                return Ok(found.map_or(Val::Nothing, |f| Val::Thing(f.1)));
            }
            Word::Distance => return Ok(Val::Num(self.spot(world, first)?.distance(self.spot(world, &given[1])?))),
            Word::Exists => { let Val::Thing(id) = first else { return Ok(Val::Is(false)) }; return Ok(Val::Is(&**id == YOU || world.resource::<crate::feats::Made>().all.contains_key(id) || (pack.stands().any(|t| t.id == **id) && !world.resource::<Known>().changed.get(id).is_some_and(|c| c.gone)))) }
            Word::Place => {
                let at = self.spot(world, first)?;
                let all = [("x", at.x), ("y", at.y), ("z", at.z)].map(|(n, v)| (Arc::from(n), Val::Num(v))).to_vec();
                return Ok(Val::Named(self.hold(Held::Named(all))));
            }
            Word::Put | Word::Turn => {
                let id = some(first)?;
                let Some(was) = whole(world, &id) else { return Ok(Val::Nothing) };
                let now = if word == Word::Put { Place { at: self.spot(world, &given[1])?, ..was } } else { Place { turn: Rotation::from_rotation_z(self.number(&given[1])?.to_radians()), ..was } };
                if !now.at.is_finite() || now.at.length() > 1e7 || !now.turn.is_finite() { return Err("that is not a place.".into()) }
                set_down(world, &id, now);
            }
            Word::Launch => { let high = self.number(first)?; if !(0.0..=200.0).contains(&high) { return Err("it launches you from 0 to 200 metres up.".into()) } player::launch(world, high) }
            Word::Random => { self.luck += 1; let mix = self.luck ^ u64::from(self.line) << 32; return Ok(Val::Num(rules::luck(world, mix))) }
            Word::Time => return Ok(Val::Num(world.resource::<Clock>().tick as f64 / crate::RATE)),
            Word::Make => {
                let k = kind(first)?;
                let (at, way) = if let Some(e) = match &given[1] { Val::Thing(id) if &**id != YOU => entity(world, id), _ => None } { crate::feats::comes_from(world, e, &pack).unwrap_or_default() } else { (self.spot(world, &given[1])?, 0.0) };
                if !at.is_finite() || at.length() > 1e7 { return Err("that is not a place.".into()) }
                let e = crate::feats::make(world, k, at, way);
                return Ok(e.and_then(|e| world.get::<Thing>(e)).map_or(Val::Nothing, |t| Val::Thing(t.id.clone())));
            }
            Word::HeartsOf => {
                let id = some(first)?;
                if &*id == YOU { return Ok(Val::Num(f64::from(world.resource::<Hearts>().0))) }
                let k = entity(world, &id).and_then(|e| world.get::<Thing>(e)).map(|t| t.kind);
                return Ok(Val::Num(k.and_then(|k| crate::feats::hearts(world, &id, k)).map_or(0.0, |h| f64::from(h.0))));
            }
            Word::HowMany => { let k = kind(first)?; return Ok(Val::Num(crate::feats::count(world, k) as f64)) }
            Word::Wait => {}
        }
        Ok(Val::Nothing)
    }
    /// Where a thing is, or a place as it is written: `{x, y, z}`.
    fn spot(&self, world: &mut World, v: &Val) -> Ok<Vector> {
        match v {
            Val::Thing(id) => whole(world, id).map(|p| p.at).ok_or_else(|| format!("“{id}” is not in this level.")),
            Val::Named(_) => { let of = |k: &str| { let v = self.get(v, &Val::Words(k.into()))?; self.number(&v).map_err(|_| format!("a place has x, y and z, and “{k}” is missing.")) }; Ok(Vector::new(of("x")?, of("y")?, of("z")?)) }
            other => Err(format!("a thing or a place is needed here, and this is {}.", kind_of(other))),
        }
    }
}

fn entity(world: &mut World, id: &Arc<str>) -> Option<Entity> { world.query::<(Entity, &Thing)>().iter(world).find(|(_, t)| t.id == *id).map(|(e, _)| e) }
fn whole(world: &mut World, id: &Arc<str>) -> Option<Place> {
    if &**id == YOU { return world.query_filtered::<&Place, bevy_ecs::query::With<Player>>().iter(world).next().copied() }
    if let Some(p) = world.query::<(&Thing, &Place)>().iter(world).find(|(t, _)| t.id == *id).map(|(_, p)| *p) { return Some(p) }
    if let Some(p) = world.resource::<Known>().changed.get(id).and_then(|c| c.place) { return Some(p) }
    let Playing(pack) = world.resource::<Playing>().clone();
    pack.stands().find(|t| t.id == **id).map(|t| Place { at: Vector::from(t.at), turn: crate::files::turned(t.turn) })
}
/// Puts something where it is from now on.
fn set_down(world: &mut World, id: &Arc<str>, to: Place) {
    if &**id == YOU { player::put(world, |_| to); return }
    world.resource_mut::<Known>().changed.entry(id.clone()).or_default().place = Some(to);
    let Some(e) = entity(world, id) else { return };
    let was = world.get::<Place>(e).copied().unwrap_or(to);
    // From one place to the next it is drawn in between, as anything that moves.
    if world.get::<Was>(e).is_none() { world.entity_mut(e).insert(Was(was)); }
    if let Some(mut p) = world.get_mut::<Place>(e) { *p = to }
    things::move_solid(world, e, to);
}
