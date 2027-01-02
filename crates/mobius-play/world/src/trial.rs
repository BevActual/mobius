//! Playing a game by itself: finds the ground that can be stood on, the way over it, with jumps, to each thing there is
//! to touch, and holds the keys down to get there. What it does goes through the same step as a person's keys, so when it
//! wins, the game can be won. It is not clever: a game it cannot win may still be won by a person, and it says where it
//! stopped.
use crate::files::{Feat, Pack};
use crate::flat::{self, Figure};
use crate::physics::{Physics, Pose, Vector};
use crate::player::{self, Keys, Player};
use crate::minds::Mind;
use crate::code::Word;
use crate::rules::{self, Act, Happened, If, Touching, What};
use crate::things::{self, Known, Leaving, Place, Playing, Rules, State, Thing};
use crate::{DT, RATE};
use bevy_ecs::prelude::*;
use rapier3d_f64::prelude::{Collider, ColliderHandle, QueryFilter, Ray, RigidBodyHandle};
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::sync::Arc;

/// How far apart the places it knows are, and how far round itself it looks, in metres.
const CELL: f64 = 0.35;
const LOOKS: f64 = 40.0;
const LAYERS: usize = 6;
/// How near a danger it thinks again all the time, and how often, in metres and seconds.
const WARY: f64 = 8.0;
const AGAIN: f64 = 0.6;
/// How long without getting nearer before it thinks again, and how often it does before it gives up on a thing.
const PATIENCE: f64 = 3.0;
const TRIES: usize = 8;

#[derive(Clone, Copy, Debug)]
struct Spot { at: Vector, edge: bool }
type Cell = (i32, i32);

/// What one is let through from below is not in the way.
fn stops(_: ColliderHandle, c: &Collider) -> bool { !flat::lets(c.user_data, f64::INFINITY, 0.0, false) }

/// The ground round the player, as spots a person fits on.
struct Ground { /** Where it looked round from. */ from: Vector, figure: Figure, on_sheet: bool, spots: Vec<Spot>, cells: HashMap<Cell, Vec<usize>> }

fn cell(at: Vector) -> Cell { ((at.x / CELL).floor() as i32, (at.y / CELL).floor() as i32) }
fn flat(v: Vector) -> f64 { (v.x * v.x + v.y * v.y).sqrt() }

impl Ground {
    fn look(physics: &Physics, tips: &HashSet<RigidBodyHandle>, from: Vector, figure: Figure, on_sheet: bool) -> Ground {
        // What stays, and what only tips under one's feet.
        let stays = |_: ColliderHandle, c: &Collider| c.parent().is_none_or(|b| tips.contains(&b) || physics.0.bodies.get(b).is_some_and(|b| b.is_fixed()));
        let in_the_way = |h: ColliderHandle, c: &Collider| stays(h, c) && stops(h, c);
        let still = physics.0.query_pipeline_with_filter(QueryFilter::new().exclude_sensors().predicate(&stays));
        let hard = physics.0.query_pipeline_with_filter(QueryFilter::new().exclude_sensors().predicate(&in_the_way));
        // Only where something is: the boxes round what stays, cut to how far it looks.
        let mut low = Vector::splat(f64::INFINITY);
        let mut high = Vector::splat(f64::NEG_INFINITY);
        for (_, c) in physics.0.all_colliders() {
            let b = c.compute_aabb();
            if c.is_sensor() || flat(b.center() - from) > LOOKS + flat(b.half_extents()) { continue }
            (low, high) = (low.min(b.mins), high.max(b.maxs));
        }
        let (low, high) = (low.max(from - Vector::splat(LOOKS)), high.min(from + Vector::splat(LOOKS)));
        let mut ground = Ground { from, figure, on_sheet, spots: Vec::new(), cells: HashMap::new() };
        if low.x > high.x { return ground }
        let (first, last) = (cell(low), cell(high));
        for x in first.0..=last.0 {
            for y in if on_sheet { 0..=0 } else { first.1..=last.1 } {
                let mut top = Vector::new((f64::from(x) + 0.5) * CELL, if on_sheet { 0.0 } else { (f64::from(y) + 0.5) * CELL }, high.z + 1.0);
                for _ in 0..LAYERS {
                    let Some((_, hit)) = still.cast_ray_and_get_normal(&Ray::new(top, -Vector::Z), top.z - low.z + 1.0, true) else { break };
                    let at = top - Vector::Z * hit.time_of_impact;
                    // A person fits there, with their feet just over it.
                    if hit.normal.z > 0.7 && hard.intersect_shape(Pose::from_translation(at + Vector::Z * if on_sheet { 0.05 } else { 0.32 }), &figure.shape(-0.02)).next().is_none() {
                        ground.cells.entry((x, y)).or_default().push(ground.spots.len());
                        ground.spots.push(Spot { at, edge: false });
                    }
                    top = at - Vector::Z * 0.4;
                }
            }
        }
        for i in 0..ground.spots.len() { ground.spots[i].edge = ground.beside(i).count() < if on_sheet { 2 } else { 8 } }
        ground
    }
    /// The spots one cell away that a step or a small drop leads to.
    fn beside(&self, i: usize) -> impl Iterator<Item = usize> + '_ {
        let at = self.spots[i].at;
        let (x, y) = cell(at);
        (-1..=1).flat_map(move |dx| (-1..=1).map(move |dy| (dx, dy))).filter(|d| *d != (0, 0))
            .filter_map(move |(dx, dy)| self.cells.get(&(x + dx, y + dy))?.iter().copied().find(|&j| (-0.5..=0.28).contains(&(self.spots[j].at.z - at.z))))
    }
    fn nearest(&self, at: Vector) -> Option<usize> {
        let (x, y) = cell(at);
        (-3..=3).flat_map(|dx| (-3..=3).map(move |dy| (x + dx, y + dy))).filter_map(|c| self.cells.get(&c)).flatten().copied()
            .filter(|&i| (self.spots[i].at.z - at.z).abs() < 1.0).min_by(|&a, &b| self.spots[a].at.distance_squared(at).total_cmp(&self.spots[b].at.distance_squared(at)))
    }
}

/// One leg of the way: to a spot, on foot or by a jump from the last one.
#[derive(Clone, Copy, Debug)]
struct Leg { to: Vector, /** How many jumps, one on top of the other. */ jump: u32 }
/// The quickest way from one spot to the nearest of `goals`, or else as far as one gets towards what is out of sight.
fn way(ground: &Ground, physics: &Physics, moves: crate::files::Moves, from: usize, goals: &[bool], danger: &[f64], towards: Option<Vector>) -> Option<Vec<Leg>> {
    #[derive(PartialEq)]
    struct Far(f64);
    impl Eq for Far {}
    impl PartialOrd for Far { fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> { Some(self.cmp(o)) } }
    impl Ord for Far { fn cmp(&self, o: &Self) -> std::cmp::Ordering { self.0.total_cmp(&o.0) } }
    let still = physics.0.query_pipeline_with_filter(QueryFilter::only_fixed().exclude_sensors().predicate(&stops));
    let (figure, jumps) = (ground.figure, moves.jumps.max(1));
    let highest = moves.jump * f64::from(jumps);
    let mut best = vec![f64::INFINITY; ground.spots.len()];
    let mut back: Vec<Option<(usize, u32)>> = vec![None; ground.spots.len()];
    let mut open = BinaryHeap::from([(Reverse(Far(0.0)), from)]);
    best[from] = 0.0;
    let rise = (2.0 * player::RISING * moves.jump).sqrt() / player::RISING;
    let legs = |back: &[Option<(usize, u32)>], mut at: usize| {
        let mut legs = Vec::new();
        while let Some((b, jump)) = back[at] { legs.push(Leg { to: ground.spots[at].at, jump }); at = b }
        legs.reverse();
        legs
    };
    while let Some((Reverse(Far(far)), i)) = open.pop() {
        if far > best[i] { continue }
        if goals[i] { return Some(legs(&back, i)) }
        let here = ground.spots[i];
        let mut next: Vec<(usize, f64, u32)> = ground.beside(i).map(|j| { let to = ground.spots[j]; (j, to.at.distance(here.at) + if to.edge { 0.6 } else { 0.0 } + danger[j], 0) }).collect();
        // Off an edge, it may jump.
        let (x, y) = cell(here.at);
        // On a sheet from anywhere: a wall is jumped onto from a little before it.
        let most = if (here.edge || ground.on_sheet) && moves.jump > 0.0 { (moves.speed * (rise * f64::from(jumps) + (2.0 * (highest + if ground.on_sheet { 14.0 } else { 1.5 }) / player::DROPPING).sqrt()) / CELL).ceil() as i32 } else { 0 };
        let aside = if ground.on_sheet { 0 } else { most };
        for dx in -most..=most { for dy in -aside..=aside {
            for &j in ground.cells.get(&(x + dx, y + dy)).map_or(&[][..], Vec::as_slice) {
                let to = ground.spots[j];
                let (across, up) = (flat(to.at - here.at), to.at.z - here.at.z);
                if across < 0.6 || up > highest * 0.8 || up < if ground.on_sheet { -14.0 } else { -1.5 } { continue }
                // How long the jump lasts by the time it is down to there, and a fair part of how far that goes.
                let lasts = |n: u32| rise * f64::from(n) + (2.0 * (moves.jump * f64::from(n) - up).max(0.0) / player::DROPPING).sqrt();
                let goes = |n: u32| up <= moves.jump * f64::from(n) * 0.8 && across <= moves.speed * (lasts(n) - moves.speed / player::QUICK_IN_AIR / 2.0) * 0.96;
                let Some(n) = (1..=jumps).find(|n| goes(*n)) else { continue };
                let lasts = lasts(n);
                let cost = across + 2.5 * f64::from(n) + if to.edge { 1.0 } else { 0.0 } + danger[j];
                // It starts from standing, so some of it goes on getting up to speed.
                if far + cost >= best[j] { continue }
                let parts = 8 * n;
                let clear = (1..parts).all(|k| {
                    let t = f64::from(k) / f64::from(parts) * lasts;
                    let z = player::arc(moves, n, t);
                    let at = here.at + Vector::new(to.at.x - here.at.x, to.at.y - here.at.y, 0.0) * (t / lasts) + Vector::Z * (z + 0.08);
                    still.intersect_shape(Pose::from_translation(at), &figure.shape(0.0)).next().is_none()
                });
                if clear { next.push((j, cost, n)) }
            }
        } }
        for (j, cost, jump) in next {
            if far + cost < best[j] { best[j] = far + cost; back[j] = Some((i, jump)); open.push((Reverse(Far(far + cost)), j)) }
        }
    }
    let to = towards?;
    let left = |i: &usize| ground.spots[*i].at.distance(to);
    let end = (0..best.len()).filter(|i| best[*i].is_finite() && !ground.spots[*i].edge).min_by(|a, b| left(a).total_cmp(&left(b)))?;
    (left(&end) + 5.0 < left(&from)).then(|| legs(&back, end))
}

/// Plays a game: `keys` says what to hold down for the next step.
#[derive(Default)]
pub struct Bot { ground: Option<Ground>, legs: Vec<Leg>, next: usize, goal: Option<(Arc<str>, Vector)>, /** It only goes nearer to what is too far away to see a way to. */ nearer: bool, waited: f64, nearest: f64, tries: usize, flying: bool, /** Jumps still to make in the air. */ more: u32, /** Seconds since it last thought. */ thought: f64, /** The one it jumps on. */ onto: Option<Arc<str>>, level: String, pub stuck: Option<String> }

impl Bot {
    /// What is left to touch: each thing of a kind some rule waits for, not yet touched, nearest first.
    fn wanted(world: &World, from: Vector, moving: &[(Arc<str>, Vector)]) -> Vec<(Arc<str>, Vector, f64)> {
        let (Playing(pack), Rules(rules)) = (world.resource::<Playing>(), world.resource::<Rules>());
        let (known, touching) = (world.resource::<Known>(), world.resource::<Touching>());
        // What there is to find, and the ways on, once they are open.
        let kinds: Vec<usize> = rules.rules.iter().filter_map(|r| match r.when { If::Touches { kind, first } if rules::allowed(world, r) && (first || r.acts.iter().any(|a| a.may(|a| matches!(a, Act::GoTo(_) | Act::Win), &[Word::GoTo, Word::Win]))) => Some(kind), _ => None }).collect();
        let mut all: Vec<_> = pack.squares.values().flatten().filter_map(|t| {
            let k = pack.kind(&t.kind).filter(|k| kinds.contains(k))?;
            let id: Arc<str> = t.id.as_str().into();
            let at = moving.iter().find(|(m, _)| *m == id).map_or(Vector::from(t.at), |(_, at)| *at);
            (!touching.had(&id) && !known.changed.get(&id).is_some_and(|c| c.gone)).then(|| (id, at, pack.kinds[k].body.near.unwrap_or(0.3) * t.size))
        }).collect();
        all.sort_by(|a, b| a.1.distance(from).total_cmp(&b.1.distance(from)).then_with(|| a.0.cmp(&b.0)));
        all
    }

    /// Where those are that one should keep away from, and how far they see.
    fn dangers(world: &mut World) -> Vec<(Vector, f64)> {
        let rules = world.resource::<Rules>().0.clone();
        let bad: Vec<usize> = rules.rules.iter().filter_map(|r| match r.when { If::Touches { kind, .. } if r.acts.iter().any(|a| a.may(|a| matches!(a, Act::Heart(-1) | Act::GoBack | Act::BackToStart), &[Word::LoseHeart, Word::GoBack, Word::BackToStart])) => Some(kind), _ => None }).collect();
        let pack = world.resource::<Playing>().0.clone();
        world.query::<(&Thing, &Place, Option<&Mind>)>().iter(world).filter(|(t, ..)| bad.contains(&t.kind)).map(|(t, p, m)| (p.at, if m.is_some() { pack.kinds[t.kind].mind.as_ref().map_or(1.0, |m| m.sees.min(12.0)) } else { 1.0 })).collect()
    }

    /// One that is in the way and can be jumped on is jumped on, as anyone would.
    fn jump_on(&mut self, world: &mut World, at: Vector, p: &Player) -> Option<Keys> {
        let rules = world.resource::<Rules>().0.clone();
        let can = |kind: usize| rules.rules.iter().any(|r| r.when == If::LandsOn(kind));
        if self.flying && self.onto.is_none() { return None }
        let moving: Vec<(Arc<str>, Vector)> = world.query::<(&Thing, &Place, &Mind)>().iter(world).filter(|(t, ..)| can(t.kind)).map(|(t, p, _)| (t.id.clone(), p.at)).collect();
        if let Some(id) = self.onto.clone() {
            let to = moving.iter().find(|(m, _)| *m == id).map(|(_, to)| *to - at);
            let Some(to) = to.filter(|to| !p.grounded && flat(*to) < 4.0) else { self.onto = None; self.waited = PATIENCE + 1.0; self.tries = self.tries.saturating_sub(1); return None };
            let far = flat(to);
            // Over its middle, and no faster than gets it there.
            let go = if far > 1e-6 { let pace = (far * 2.5).min(1.0); [to.x / far * pace, to.y / far * pace] } else { [0.0; 2] };
            return Some(Keys { go, jump: p.speed.z > 0.0, ..Keys::default() });
        }
        if !p.grounded || p.safe > 0.3 { return None }
        let (id, to) = moving.into_iter().map(|(id, m)| (id, m - at)).filter(|(_, to)| to.z.abs() < 0.5 && (0.9..2.1).contains(&flat(*to))).min_by(|a, b| flat(a.1).total_cmp(&flat(b.1)))?;
        self.onto = Some(id);
        let far = flat(to);
        Some(Keys { go: [to.x / far, to.y / far], jump: true, ..Keys::default() })
    }

    fn think(&mut self, world: &World, from: Vector, moving: &[(Arc<str>, Vector)], dangers: &[(Vector, f64)]) {
        self.thought = 0.0;
        let physics = world.resource::<Physics>();
        // A long way on, it looks again.
        if self.ground.as_ref().is_some_and(|g| flat(g.from - from) > LOOKS * 0.6) { self.ground = None }
        let ground = self.ground.get_or_insert_with(|| Ground::look(physics, &crate::held::tips(world), from, *world.resource::<Figure>(), world.resource::<Playing>().0.game.flat.is_some()));
        let Some(start) = ground.nearest(from) else {
            // On top of someone, perhaps: a moment later it may be elsewhere.
            (self.tries, self.waited, self.legs, self.goal) = (self.tries + 1, 0.0, Vec::new(), Some(("".into(), from)));
            if self.tries > TRIES { self.stuck = Some(format!("there is no ground to stand on at {:.1}, {:.1}, {:.1}", from.x, from.y, from.z)) }
            return;
        };
        let wanted = Self::wanted(world, from, moving);
        let moves = world.resource::<Playing>().0.game.moves;
        let mut goals = vec![false; ground.spots.len()];
        for (_, at, near) in &wanted { for (i, s) in ground.spots.iter().enumerate() { let over = at.z - s.at.z;
            // What hangs in the air of a flat game is jumped at.
            goals[i] |= over > -1.2 && over < if ground.on_sheet { 1.2f64.max(ground.figure.tall + moves.jump * 0.85) } else { 1.2 } && flat(s.at - *at) < near + 0.45 } }
        // Round what is dangerous when there is a way round, and through its sight as short as can be.
        let danger: Vec<f64> = ground.spots.iter().map(|s| dangers.iter().map(|(at, sees)| { let far = s.at.distance(*at); if far > *sees { 0.0 } else { 0.5 * (1.0 - far / sees) + if far < 1.3 { 8.0 } else { 0.0 } } }).sum()).collect();
        let towards = wanted.first().map(|w| w.1).filter(|at| flat(*at - ground.from) > LOOKS * 0.9);
        match way(ground, physics, moves, start, &goals, &danger, towards) {
            Some(legs) => {
                let end = legs.last().map_or(from, |l| l.to);
                self.nearer = legs.last().is_some() && !wanted.iter().any(|(_, at, near)| flat(end - *at) < near + 0.5);
                self.goal = if self.nearer { Some(("".into(), end)) } else { wanted.into_iter().min_by(|a, b| a.1.distance(end).total_cmp(&b.1.distance(end))).map(|(id, at, _)| (id, at)) };
                (self.legs, self.next, self.waited, self.nearest, self.flying) = (legs, 0, 0.0, f64::INFINITY, false);
            }
            None => self.stuck = Some(wanted.first().map_or_else(|| "nothing is left to touch, and the game is not won".into(), |(id, ..)| format!("there is no way to “{id}”"))),
        }
    }

    /// What to hold down next: where to go, and whom to hit on the way there.
    pub fn keys(&mut self, world: &mut World) -> Keys {
        let keys = self.walks(world);
        if self.stuck.is_some() || keys.itself { return keys }
        self.fights(world, keys)
    }
    /// Whether anyone in this game can be fought, by who one plays.
    fn can_fight(world: &World) -> bool {
        let pack = &world.resource::<Playing>().0;
        pack.kind(&pack.game.play).is_some_and(|k| pack.kinds[k].can.iter().any(|c| matches!(c.to, Feat::Throw { .. } | Feat::Swing { .. }))) && pack.kinds.iter().any(|k| k.hearts.is_some())
    }
    fn foes(world: &mut World) -> Vec<Vector> {
        let all: Vec<(Arc<str>, usize, Vector)> = world.query::<(&Thing, &Place, Option<&Mind>)>().iter(world).map(|(t, p, m)| (t.id.clone(), t.kind, p.at + Vector::Z * m.map_or(0.5, |m| m.tall * 0.5))).collect();
        all.into_iter().filter(|(id, k, _)| crate::feats::hearts(world, id, *k).is_some_and(|h| h.0 > 0)).map(|(.., at)| at).collect()
    }
    fn fights(&mut self, world: &mut World, mut keys: Keys) -> Keys {
        if !Self::can_fight(world) { return keys }
        let Some((at, p)) = world.query::<(&Place, &Player)>().iter(world).next().map(|(a, p)| (a.at, p.clone())) else { return keys };
        let Playing(pack) = world.resource::<Playing>().clone();
        let chest = at + Vector::Z * 0.9;
        let foes = Self::foes(world);
        let seen = { let still = world.resource::<Physics>().0.query_pipeline_with_filter(QueryFilter::only_fixed().exclude_sensors()); foes.into_iter().filter(|f| { let to = *f - chest; let long = to.length(); long > 0.1 && still.cast_ray(&Ray::new(chest, to / long), long, true).is_none() }).min_by(|a, b| a.distance(chest).total_cmp(&b.distance(chest))) };
        let Some(foe) = seen else { return keys };
        let (names, far) = (pack.keys(), flat(foe - at));
        keys.aim = Some(foe.into());
        let Some(k) = pack.kind(&pack.game.play) else { return keys };
        for (n, c) in pack.kinds[k].can.iter().enumerate() {
            let does = match c.to { Feat::Throw { .. } => far < 14.0, Feat::Swing { reach, .. } => far < reach + 0.3, _ => false };
            if does && p.feats.rests.get(n).is_none_or(|r| *r <= 0.0) && let Some(bit) = names.iter().position(|k| *k == c.key) { keys.feats |= 1 << bit }
        }
        keys
    }
    /// With nothing left to find but somebody to fight: off from who is near, round where the level began, and to what they leave.
    fn stands_off(world: &mut World, at: Vector, p: &Player) -> Keys {
        let foe = Self::foes(world).into_iter().min_by(|a, b| a.distance(at).total_cmp(&b.distance(at)));
        let reach = { let pack = &world.resource::<Playing>().0; pack.kind(&pack.game.play).map_or(1.5, |k| pack.kinds[k].can.iter().map(|c| match c.to { Feat::Throw { .. } => 9.0, Feat::Swing { reach, .. } => reach, _ => 0.0 }).fold(0.0, f64::max)) };
        let rules = world.resource::<Rules>().0.clone();
        let bad: Vec<Vector> = Self::dangers(world).into_iter().map(|d| d.0).collect();
        let good: Vec<usize> = rules.rules.iter().filter_map(|r| if let If::Touches { kind, .. } = r.when { Some(kind) } else { None }).collect();
        let found = world.query::<(&Thing, &Place)>().iter(world).filter(|(t, o)| crate::feats::made(&t.id) && good.contains(&t.kind) && !bad.iter().any(|b| b.distance(o.at) < 2.5)).map(|(_, o)| o.at).min_by(|a, b| a.distance(at).total_cmp(&b.distance(at)));
        let home = Vector::new(p.start.at.x - at.x, p.start.at.y - at.y, 0.0);
        let mut go = Vector::ZERO;
        if let Some(f) = foe {
            let gap = Vector::new(at.x - f.x, at.y - f.y, 0.0);
            let far = gap.length().max(0.01);
            if far < (reach * 0.5).min(4.0) { go += gap / far * 1.5 + Vector::new(-gap.y, gap.x, 0.0) / far * 0.8 } else if far > reach { go -= gap / far }
        }
        if let Some(c) = found.filter(|_| go == Vector::ZERO) { go += (c - at) * 2.0 }
        if home.length() > 4.0 { go += home * 0.3 }
        go.z = 0.0;
        let go = if go.length() > 1.0 { go.normalize() } else { go };
        Keys { go: [go.x, go.y], ..Keys::default() }
    }
    fn walks(&mut self, world: &mut World) -> Keys {
        let still = Keys::default();
        if self.stuck.is_some() || *world.resource::<State>() == State::Won { return still }
        let Some((at, p)) = world.query::<(&Place, &Player)>().iter(world).next().map(|(a, p)| (a.at, p.clone())) else { return still };
        if world.resource::<Leaving>().0.is_some() { return still }
        if let Some(car) = world.query_filtered::<&crate::drive::Car, With<Player>>().iter(world).next() {
            let (road, speed) = (car.road.is_some(), car.speed);
            if !road { self.stuck = Some("there is no road to drive along".into()); return still }
            // Waiting at the start and behind somebody is no standstill.
            self.waited = if speed.abs() < 1.0 { self.waited + DT } else { 0.0 };
            if self.waited > 15.0 { self.stuck = Some(format!("it stands still at {:.1}, {:.1}, {:.1}", at.x, at.y, at.z)) }
            return Keys { itself: true, ..still };
        }
        let level = world.resource::<Playing>().0.level.clone();
        if self.level != level { *self = Bot { level, ..Bot::default() } }
        self.thought += DT;
        let moving: Vec<(Arc<str>, Vector)> = world.query_filtered::<(&Thing, &Place), With<Mind>>().iter(world).map(|(t, p)| (t.id.clone(), p.at)).collect();
        let dangers = Self::dangers(world);
        // What it goes to, or keeps away from, moves: think again before long.
        let moved = self.goal.as_ref().is_some_and(|(id, at)| moving.iter().any(|(m, now)| m == id && now.distance(*at) > 1.0));
        let wary = self.thought > AGAIN && p.grounded && !self.flying && (moved || dangers.iter().any(|(d, _)| d.distance(at) < WARY));
        if let Some(keys) = self.jump_on(world, at, &p) { return keys }
        if Self::can_fight(world) && p.grounded && self.goal.is_none() && Self::wanted(world, at, &moving).is_empty() { return Self::stands_off(world, at, &p) }
        let done = self.goal.as_ref().is_some_and(|(id, _)| world.resource::<Touching>().had(id));
        if done || self.nearer && self.next >= self.legs.len() { (self.goal, self.tries) = (None, 0); if std::mem::take(&mut self.nearer) { self.ground = None } }
        if self.goal.is_none() || self.waited > PATIENCE {
            if !p.grounded { return still }
            if self.goal.is_some() { self.tries += 1 }
            if self.tries > TRIES { self.stuck = Some(format!("it could not get to “{}” from {:.1}, {:.1}, {:.1}", self.goal.as_ref().map_or("", |g| &g.0), at.x, at.y, at.z)); return still }
            self.think(world, at, &moving, &dangers);
            if self.stuck.is_some() { return still }
        }
        else if wary { let waited = self.waited; self.think(world, at, &moving, &dangers); self.waited = waited; if self.stuck.is_some() { return still } }
        self.waited += DT;
        // There, to within half a step: the next leg.
        while let Some(leg) = self.legs.get(self.next) {
            let near = flat(leg.to - at) < if self.legs.get(self.next + 1).is_some_and(|n| n.jump > 0) { 0.12 } else { 0.28 };
            if !(near && p.grounded && (at.z - leg.to.z).abs() < 0.5) { break }
            (self.next, self.waited, self.nearest, self.flying) = (self.next + 1, 0.0, f64::INFINITY, false);
        }
        let (to, jump) = match (self.legs.get(self.next), &self.goal) { (Some(leg), _) => (leg.to, leg.jump), (None, Some((_, goal))) => {
                let high = world.resource::<Playing>().0.game.flat.is_some() && goal.z - at.z > world.resource::<Figure>().tall * 0.9;
                if high && flat(*goal - at) < 0.3 { self.waited += DT; return Keys { jump: !p.grounded || p.stood > 0.1, ..still } }
                (*goal, 0)
            }, _ => return still };
        let (gap, far) = (to - at, flat(to - at));
        if far < self.nearest - 0.05 { (self.nearest, self.waited) = (far, 0.0) }
        let (jumps, jump) = (jump, jump > 0);
        if jump && p.grounded { self.more = jumps - 1 }
        if jump && !p.grounded { self.flying = true }
        // Down again somewhere else than meant: think again from here.
        if self.flying && p.grounded && far > 0.6 { self.waited = PATIENCE + 1.0; return still }
        // Still going back from the last jump's end: it stops before the next, which would fall short.
        if jump && p.grounded && !self.flying && far > 0.6 && p.speed.x * gap.x + p.speed.y * gap.y < -0.2 * far { return still }
        // Slower as it gets there, so that it stops on the spot and not past it.
        let pace = if jump { (far * 6.0).min(1.0) } else { (far * 4.0).clamp(0.25, 1.0) };
        let go = if far > 1e-6 { [gap.x / far * pace, gap.y / far * pace] } else { [0.0; 2] };
        // Who is heavy slows down in time, and leans against where it still slides to.
        let moves = world.resource::<Playing>().0.game.moves;
        let go = if moves.quick < 30.0 && !jump && p.grounded && far > 1e-6 {
            let want = Vector::new(gap.x, gap.y, 0.0) / far * (1.2 * moves.quick * far).sqrt().min(moves.speed);
            let to = (want + (want - Vector::new(p.speed.x, p.speed.y, 0.0)) * 1.5) / moves.speed;
            let to = if to.length() > 1.0 { to.normalize() } else { to };
            [to.x, to.y]
        } else { go };
        // At the top of one jump it lets go, and presses again for the next.
        if jump && !p.grounded && self.more > 0 && p.speed.z < 1.0 {
            let pressed = p.speed.z < 1.0 - DT * player::RISING;
            if pressed { self.more -= 1 }
            return Keys { go, jump: pressed, ..still };
        }
        // Let go for a moment on the ground, so that every jump is a new press.
        Keys { go, jump: jump && !(p.grounded && self.flying), ..still }
    }
}

/// Where something went wrong, and how.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Trouble { pub level: String, pub at: [f64; 3], pub seconds: f64, pub how: How }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum How { Fell, Caught }
/// One level of a game, as it went.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Went { pub level: String, pub seconds: f64, pub falls: usize, pub caught: usize }

#[derive(Clone, Debug, Serialize)]
pub struct Report {
    pub won: bool,
    /// Seconds of the game.
    pub seconds: f64,
    /// What was lit or taken, and when.
    pub story: Vec<(f64, String)>,
    /// Times it fell and went back, in all.
    pub falls: usize,
    pub levels: Vec<Went>,
    pub troubles: Vec<Trouble>,
    pub stuck: Option<String>,
}

/// Plays a whole game as fast as this computer can, without a window.
pub fn play(pack: Arc<Pack>, longest: f64) -> Result<Report, String> { plays(pack, longest, false) }
/// Plays the level `pack` is at, and no further.
pub fn play_level(pack: Arc<Pack>, longest: f64) -> Result<Report, String> { plays(pack, longest, true) }

fn plays(pack: Arc<Pack>, longest: f64, only: bool) -> Result<Report, String> {
    let mut world = World::new();
    let mut level = pack.level.clone();
    things::begin(&mut world, pack)?;
    let mut bot = Bot::default();
    let mut report = Report { won: false, seconds: 0.0, story: Vec::new(), falls: 0, levels: vec![Went { level: level.clone(), seconds: 0.0, falls: 0, caught: 0 }], troubles: Vec::new(), stuck: None };
    let (mut stood, mut done) = (Vector::ZERO, false);
    for tick in 0..(longest * RATE) as u64 {
        report.seconds = tick as f64 * DT;
        let keys = bot.keys(&mut world);
        *world.resource_mut::<Keys>() = keys;
        // Where it last stood is where it fell from.
        if let Some((at, _)) = world.query::<(&Place, &Player)>().iter(&world).next().filter(|(_, p)| p.grounded) { stood = at.at }
        things::step(&mut world);
        let happened = std::mem::take(&mut world.resource_mut::<Happened>().0);
        let hurt = happened.iter().any(|w| matches!(w, What::Hearts(_, true)));
        if let Some(went) = report.levels.last_mut() { went.seconds += DT }
        for what in happened {
            match what {
                What::Lit(id) => report.story.push((report.seconds, format!("{id} is lit"))),
                What::Vanished(id) => report.story.push((report.seconds, format!("{id} is taken"))),
                What::Said(words) | What::Spoke(_, words) => report.story.push((report.seconds, words.to_string())),
                What::Hearts(_, true) => trouble(&mut report, &level, stood, How::Caught),
                What::WentBack if !hurt => {
                    // Still up where it stood: it did not fall, something took it.
                    let how = if world.resource::<Touching>().met_someone() { How::Caught } else { How::Fell };
                    trouble(&mut report, &level, stood, how);
                }
                What::Lap(n) => report.story.push((report.seconds, format!("lap {n}"))),
                What::Finished(n) => report.story.push((report.seconds, format!("came in at place {n}"))),
                What::Leaves => done |= only,
                What::Came(to) => { level = to.to_string(); report.levels.push(Went { level: level.clone(), seconds: 0.0, falls: 0, caught: 0 }) }
                What::Won => report.won = true,
                _ => {}
            }
        }
        if report.won || done || bot.stuck.is_some() { break }
    }
    report.won |= done;
    report.stuck = bot.stuck.or_else(|| (!report.won).then(|| format!("not won in {longest} seconds")));
    Ok(report)
}
fn trouble(report: &mut Report, level: &str, at: Vector, how: How) {
    let round = |v: f64| (v * 10.0).round() / 10.0;
    report.troubles.push(Trouble { level: level.to_owned(), at: [round(at.x), round(at.y), round(at.z)], seconds: report.seconds, how });
    let Some(went) = report.levels.last_mut() else { return };
    match how { How::Fell => { went.falls += 1; report.falls += 1 } How::Caught => went.caught += 1 }
}
