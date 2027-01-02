//! What moves by itself: it walks its round, sees you, comes after you or runs from you, and goes home again
//! (`files::Mind`). It finds its way over the ground there is, round what stands on it, and never off an edge. What
//! happens when it reaches you is a rule's business.
use crate::DT;
use crate::files::{self, After, Alone, Kind, Stands, Then};
use crate::physics::{GRAVITY, Physics, Pose, Rotation, Solid, Vector};
use crate::player::{self, Player, turn_to};
use crate::rules::{Happened, Touching, What};
use crate::things::{self, Clock, Leaving, Place, Playing, State, Thing, Was};
use bevy_ecs::prelude::*;
use rapier3d_f64::control::{CharacterAutostep, CharacterLength, KinematicCharacterController};
use rapier3d_f64::prelude::{Capsule, PhysicsWorld, QueryFilter, Ray};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::sync::Arc;

/// Further from the player than this it stands still: nobody sees what it does there.
const AWAKE: f64 = 90.0;
/// A moment between seeing and doing, so that it can be seen to see. How long it looks for you once you are gone, and how
/// long it sees nobody after you went back. In seconds.
const NOTICES: f64 = 0.4;
const LOOKS: f64 = 1.6;
const FORGETS: f64 = 2.0;
/// And how long a rule's fright lasts.
const SCARED: f64 = 4.0;
/// How much of its speed it walks its round at, and how long it stands at each place of it.
const STROLL: f64 = 0.42;
const STANDS: f64 = 0.7;
/// Seen once, it is lost only this much further off, or out of sight this long.
const KEEPS: f64 = 1.5;
const HIDDEN: f64 = 2.5;
/// How near it keeps when it follows, and how far apart it throws in seconds.
const BESIDE: f64 = 1.7;
const THROWS: f64 = 1.8;
/// How often it thinks about its way, in steps, and how many places it looks at each time.
const THINKS: u64 = 20;
const MOST: usize = 1500;
const CELL: f64 = 0.5;
/// A step it walks up or down from one place to the next.
const RISE: f64 = 0.36;
const SINK: f64 = 0.6;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Doing { #[default] Alone, Notices, Acts, Looks, GoesHome }

#[derive(Component, Clone, Debug)]
pub struct Mind {
    what: Arc<files::Mind>,
    /// The places of its round; the first is its home.
    round: Vec<Vector>,
    next: usize,
    pub doing: Doing,
    /// How long it has been at this, and how long it has not seen who it is after.
    since: f64,
    hidden: f64,
    /// How long it still sees nobody, and how long it is afraid of you.
    blind: f64,
    scared: f64,
    /// The way it goes, and the step it thinks again at.
    way: Vec<Vector>,
    thinks: u64,
    stands: f64,
    threw: f64,
    /// It was pushed, and goes on so for a moment.
    pushed: Vector,
    said: usize,
    up: f64,
    grounded: bool,
    pub facing: f64,
    /// How fast it goes along the ground, for how it is drawn.
    pub speed: f64,
    /// Half as wide as it is, and how tall.
    pub wide: f64,
    pub tall: f64,
}

/// How wide and tall a kind is, from what it is solid as, or how it looks.
fn measure(kind: &Kind, size: f64) -> (f64, f64) {
    let (mut wide, mut tall) = (0.0f64, 0.0f64);
    if kind.body.solid.is_none() && kind.look.objects.is_empty() && let Some(d) = &kind.look.drawn { (wide, tall) = (d.wide * 0.4, d.high * 0.92) }
    for o in kind.body.solid.as_ref().unwrap_or(&kind.look.objects) {
        let s = o.scale.map(f64::abs);
        wide = wide.max((o.at[0].abs() + s[0]).min(o.at[1].abs() + s[1]));
        tall = tall.max(o.at[2] + s[2]);
    }
    let wide = if wide > 0.0 { wide * size } else { 0.3 };
    // No wider than a person's reach: what sticks out does not stop it from going where its middle can.
    let wide = wide.clamp(0.12, 0.8);
    (wide, (if tall > 0.0 { tall * size } else { player::TALL }).clamp(wide * 2.0, 4.0))
}

impl Mind {
    pub fn new(what: &files::Mind, kind: &Kind, stands: &Stands, at: Place, flat: bool) -> Mind {
        let (wide, tall) = measure(kind, stands.size);
        let home = Vector::from(stands.at);
        let mut round = vec![home];
        round.extend(stands.round.iter().map(|p| home + Vector::from(*p)));
        // With no round of its own it goes about its place.
        if round.len() == 1 && what.alone == Alone::Round { if flat { round.push(home + Vector::X * 2.4) } else { round.extend([[1.6, 0.0, 0.0], [1.6, 1.6, 0.0], [0.0, 1.6, 0.0]].map(|p| home + Vector::from(p))) } }
        let ahead = at.turn * Vector::X;
        Mind { what: Arc::new(what.clone()), round, next: 1, doing: Doing::Alone, since: 0.0, hidden: 0.0, blind: 0.0, scared: 0.0, way: Vec::new(), thinks: 0, stands: 0.0, threw: 0.6, pushed: Vector::ZERO, said: 0, up: 0.0, grounded: false, facing: libm::atan2(ahead.y, ahead.x), speed: 0.0, wide, tall }
    }
    /// Where it is going and what it is doing in another moment, when it is still the same one that stands there.
    pub fn same(&self, other: &Mind) -> bool { self.what == other.what && self.round.first() == other.round.first() && (self.what.alone == Alone::Wanders || self.what.after == After::StaysThere || self.round == other.round) }
    /// What its face shows of what it is doing: the name of a mood, and whether that goes before its own.
    pub fn shows(&self) -> Option<(&'static str, bool)> {
        if self.scared > 0.0 { return Some(("afraid", true)) }
        match (self.doing, self.what.then) {
            (Doing::Notices, Then::Chases | Then::Throws | Then::Calls) => Some(("surprised", true)),
            (Doing::Acts, Then::Chases | Then::Throws | Then::Calls) => Some(("angry", true)),
            (Doing::Notices | Doing::Acts, Then::Flees) => Some(("afraid", true)),
            (Doing::Notices | Doing::Acts, Then::Talks | Then::Follows) => Some(("glad", false)),
            _ => None,
        }
    }
    /// Runs from you, whatever it does when it sees you.
    pub fn scare(&mut self) { self.now(Doing::Acts); (self.scared, self.blind) = (SCARED, 0.0) }
    /// Something hit it from somewhere: it gives way, and knows that you are there.
    pub fn push(&mut self, by: Vector) { self.pushed = by; if matches!(self.doing, Doing::Alone | Doing::GoesHome | Doing::Looks) { self.now(Doing::Acts) } }
    pub(crate) fn pushed(&self) -> Vector { self.pushed }
    fn now(&mut self, doing: Doing) { (self.doing, self.since, self.hidden, self.thinks) = (doing, 0.0, 0.0, 0); self.way.clear() }
    fn shape(&self) -> Capsule { Capsule::new(Vector::Z * self.wide, Vector::Z * (self.tall - self.wide).max(self.wide + 0.01), self.wide) }
}

/// Who went back is not chased on: everyone goes home, and sees nobody for a moment.
pub fn forget(world: &mut World) {
    for mut m in world.query::<&mut Mind>().iter_mut(world) {
        m.scared = 0.0;
        m.blind = FORGETS;
        if matches!(m.doing, Doing::Notices | Doing::Acts | Doing::Looks) { m.now(Doing::GoesHome) }
    }
}

// ---- Ways over the ground ---------------------------------------------------------------------------------------------

type Spot = (i32, i32, i32);
/// What is known of the ground, by how wide the one is that asks: whether one fits at a place, and how high it is there.
#[derive(Resource, Default)]
pub struct Ways { known: HashMap<u64, HashMap<Spot, Option<f64>>>, /** Something solid came or went, which the next step of what falls and touches finds out. */ pub stale: bool }
impl Ways {
    pub fn forget(&mut self) { self.known.clear(); self.stale = true }
}

struct Ground<'a> { physics: &'a PhysicsWorld, known: &'a mut HashMap<Spot, Option<f64>>, wide: f64, tall: f64 }
impl Ground<'_> {
    /// The ground at a place about so high, when one can stand there.
    fn at(&mut self, x: i32, y: i32, z: f64) -> Option<f64> {
        let layer = (z / RISE).floor() as i32;
        if let Some(known) = self.known.get(&(x, y, layer)) { return *known }
        let still = self.physics.query_pipeline_with_filter(QueryFilter::only_fixed().exclude_sensors());
        let top = Vector::new((f64::from(x) + 0.5) * CELL, (f64::from(y) + 0.5) * CELL, f64::from(layer + 2) * RISE);
        let found = still.cast_ray_and_get_normal(&Ray::new(top, -Vector::Z), RISE * 2.0 + SINK, true).filter(|(_, hit)| hit.normal.z > 0.64 && hit.time_of_impact > 1e-6).map(|(_, hit)| top.z - hit.time_of_impact).filter(|ground| {
            let wide = (self.wide * 0.9).min(CELL);
            let body = Capsule::new(Vector::Z * wide, Vector::Z * (self.tall - wide).max(wide + 0.01), wide);
            still.intersect_shape(Pose::from_translation(Vector::new(top.x, top.y, ground + 0.3)), &body).next().is_none()
        });
        self.known.insert((x, y, layer), found);
        found
    }
    fn cell(at: Vector) -> (i32, i32) { ((at.x / CELL).floor() as i32, (at.y / CELL).floor() as i32) }
    fn step(&mut self, x: i32, y: i32, z: f64) -> Option<f64> { self.at(x, y, z).filter(|to| *to - z < RISE && z - *to < SINK) }

    /// Whether one can walk straight from one place to another.
    fn clear(&mut self, from: Vector, to: Vector) -> bool {
        let gap = Vector::new(to.x - from.x, to.y - from.y, 0.0);
        let n = (gap.length() / (CELL * 0.5)).ceil().max(1.0) as usize;
        let mut z = from.z;
        let (mut last, side) = (Self::cell(from), if gap.length() > 1e-6 { Vector::new(-gap.y, gap.x, 0.0).normalize() * (self.wide * 0.8).min(CELL * 0.6) } else { Vector::ZERO });
        for i in 1..=n {
            let p = from + gap * (i as f64 / n as f64);
            let c = Self::cell(p);
            if c == last && i < n { continue }
            last = c;
            let Some(now) = self.step(c.0, c.1, z) else { return false };
            // As wide as it is, but for the last place, which may be by a wall.
            if i < n { for p in [p + side, p - side] { let c = Self::cell(p); if c != last && self.step(c.0, c.1, now).is_none() { return false } } }
            z = now;
        }
        (z - to.z).abs() < 1.0
    }

    /// The way from one place to another, or as near to it as one gets; `None` when that is no nearer than here.
    fn way(&mut self, from: Vector, to: Vector) -> Option<(Vec<Vector>, bool)> {
        if self.clear(from, to) { return Some((vec![to], true)) }
        let (start, goal) = (Self::cell(from), Self::cell(to));
        let far = |c: (i32, i32)| { let (x, y) = (f64::from((c.0 - goal.0).abs()), f64::from((c.1 - goal.1).abs())); x.max(y) + 0.414 * x.min(y) };
        let order = |cost: f64| Reverse((cost * 1024.0) as i64);
        // Where each place was come to from, how far it was, and how high it is.
        let mut been: HashMap<(i32, i32), ((i32, i32), f64, f64)> = HashMap::from([(start, (start, 0.0, from.z))]);
        let mut open = BinaryHeap::from([(order(far(start)), Reverse(0i64), start)]);
        let (mut best, mut count) = (start, 0);
        while let Some((_, Reverse(cost), c)) = open.pop() {
            let (_, went, z) = been[&c];
            if cost > (went * 1024.0) as i64 { continue }
            if c == goal && (z - to.z).abs() < 1.0 { best = c; break }
            if far(c) < far(best) { best = c }
            count += 1;
            if count > MOST { break }
            for (dx, dy) in [(1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (-1, 1), (-1, -1), (1, -1)] {
                let n = (c.0 + dx, c.1 + dy);
                let Some(high) = self.step(n.0, n.1, z) else { continue };
                // Not through the corner between two things.
                if dx != 0 && dy != 0 && (self.step(c.0 + dx, c.1, z).is_none() || self.step(c.0, c.1 + dy, z).is_none()) { continue }
                let went = went + if dx != 0 && dy != 0 { 1.414 } else { 1.0 };
                if been.get(&n).is_some_and(|b| b.1 <= went) { continue }
                been.insert(n, (c, went, high));
                open.push((order(went + far(n)), Reverse((went * 1024.0) as i64), n));
            }
        }
        if best == start { return None }
        let there = best == goal;
        let (mut way, mut c) = (Vec::new(), best);
        while c != start { let (back, _, z) = been[&c]; way.push(Vector::new((f64::from(c.0) + 0.5) * CELL, (f64::from(c.1) + 0.5) * CELL, z)); c = back }
        way.reverse();
        if there && let Some(last) = way.last_mut() { (last.x, last.y) = (to.x, to.y) }
        Some((way, there))
    }
}

// ---- What it does -------------------------------------------------------------------------------------------------------

/// What a mind wants done that reaches outside it.
enum Wish { Says(Arc<str>, String), Calls(usize, Vector), Throws { from: Vector, to: Vector, kind: String, who: Arc<str>, n: u64 } }

pub fn go(world: &mut World) {
    if world.query::<&Mind>().iter(world).next().is_none() { return }
    if world.resource::<Ways>().stale { return }
    let tall = world.resource::<crate::flat::Figure>().tall;
    let Some((you, middle)) = world.query_filtered::<&Place, With<Player>>().iter(world).next().map(|p| (p.at, p.at + Vector::Z * (tall * 0.6))) else { return };
    let playing = *world.resource::<State>() == State::Going && world.resource::<Leaving>().0.is_none();
    let tick = world.resource::<Clock>().tick;
    let on_sheet = world.resource::<Playing>().0.game.flat.is_some();
    let mut wishes = Vec::new();
    world.resource_scope(|world, mut physics: Mut<Physics>| world.resource_scope(|world, mut ways: Mut<Ways>| {
        let mut all = world.query::<(Entity, &Thing, &mut Mind, &mut Place, Option<&Solid>)>();
        let mut seen = Vec::new();
        for (n, (e, thing, mut m, mut place, solid)) in all.iter_mut(world).enumerate() {
            let m = &mut *m;
            let gap = Vector::new(you.x - place.at.x, you.y - place.at.y, 0.0);
            let far = gap.length();
            if far > AWAKE.max(m.what.sees * 2.0) { m.speed = 0.0; continue }
            let what = m.what.clone();
            m.since += DT;
            m.blind = (m.blind - DT).max(0.0);
            m.scared = (m.scared - DT).max(0.0);
            let then = if m.scared > 0.0 { Then::Flees } else { what.then };

            let acts = matches!(m.doing, Doing::Acts | Doing::Notices);
            let sight = what.sees * if acts { KEEPS } else { 1.0 };
            let sees = playing && m.blind == 0.0 && then != Then::Nothing && far <= sight && (you.z - place.at.z).abs() < (what.sees * 0.6).max(2.0) && {
                let eye = place.at + Vector::Z * (m.tall * 0.8);
                let to = middle - eye;
                let long = to.length().max(1e-6);
                physics.0.query_pipeline_with_filter(QueryFilter::only_fixed().exclude_sensors()).cast_ray(&Ray::new(eye, to / long), long, true).is_none()
            };
            m.hidden = if sees { 0.0 } else { m.hidden + DT };
            match m.doing {
                Doing::Alone | Doing::GoesHome | Doing::Looks if sees => {
                    let again = m.doing == Doing::Looks;
                    m.now(if again { Doing::Acts } else { Doing::Notices });
                    if !again { seen.push((thing.id.clone(), e)); if what.then == Then::Calls { wishes.push(Wish::Calls(thing.kind, place.at)) } }
                }
                Doing::Notices if m.since > NOTICES => {
                    m.now(Doing::Acts);
                    if let Some(words) = what.says.get(m.said % what.says.len().max(1)) { m.said += 1; wishes.push(Wish::Says(thing.id.clone(), words.clone())) }
                }
                Doing::Acts if (m.hidden > HIDDEN && m.scared == 0.0) || !playing => m.now(Doing::Looks),
                Doing::Looks if m.since > LOOKS => {
                    if what.after == After::StaysThere { let moved = place.at - m.round[0]; for p in &mut m.round { *p += moved } }
                    m.now(Doing::GoesHome);
                }
                _ => {}
            }

            // Where to, and how fast.
            let (mut to, mut pace, mut faces) = (None, what.speed, None);
            match m.doing {
                Doing::Notices => faces = Some(you),
                Doing::Looks => m.facing += libm::cos(m.since * 4.0) * DT * 2.2,
                Doing::GoesHome => { to = Some(m.round[0]); pace *= 0.7; if flat(m.round[0] - place.at) < 0.4 { m.now(Doing::Alone); m.next = 1; to = None } }
                Doing::Alone => {
                    pace *= STROLL;
                    m.stands -= DT;
                    if what.alone != Alone::Stands && m.stands <= 0.0 && m.round.len() > 1 {
                        let goal = m.round[m.next % m.round.len()];
                        if flat(goal - place.at) < 0.3 { m.next += 1; m.stands = STANDS; m.way.clear(); m.thinks = 0 } else { to = Some(goal) }
                    } else if what.alone == Alone::Wanders && m.stands <= 0.0 {
                        // Somewhere about its home, by a plain sum, so that a game goes the same way twice.
                        let mix = (tick ^ (n as u64) << 20).wrapping_mul(0x9e37_79b9_7f4a_7c15);
                        let (way, off) = ((mix >> 40 & 1023) as f64 / 1023.0 * std::f64::consts::TAU, 1.0 + (mix >> 52 & 255) as f64 / 255.0 * 3.5);
                        let home = m.round[0];
                        m.round.push(home + Vector::new(libm::cos(way) * off, if on_sheet { 0.0 } else { libm::sin(way) * off }, 0.0));
                        m.next = 1;
                    }
                }
                Doing::Acts => match then {
                    Then::Chases | Then::Calls => to = Some(you),
                    Then::Follows => if far > BESIDE { to = Some(you); pace *= ((far - BESIDE) * 1.2).clamp(0.3, 1.0) } else { faces = Some(you) },
                    Then::Talks | Then::Nothing => faces = Some(you),
                    Then::Throws => {
                        faces = Some(you);
                        m.threw -= DT;
                        if m.threw <= 0.0 && sees && let Some(kind) = &what.throws {
                            m.threw = THROWS;
                            wishes.push(Wish::Throws { from: place.at + Vector::Z * (m.tall * 0.8), to: middle, kind: kind.clone(), who: thing.id.clone(), n: tick });
                        }
                    }
                    Then::Flees => {}
                },
            }
            let wander = what.alone == Alone::Wanders;
            let known = ways.known.entry((m.wide * 100.0) as u64 * 1000 + (m.tall * 10.0) as u64).or_default();
            let mut ground = Ground { physics: &physics.0, known, wide: m.wide, tall: m.tall };
            let due = m.thinks <= tick;
            if m.doing == Doing::Acts && then == Then::Flees {
                if due || m.way.is_empty() {
                    m.thinks = tick + THINKS;
                    let back = libm::atan2(-gap.y, -gap.x);
                    // Away is best, and to the side is better than into a corner.
                    let run = [0.0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.2, -2.2].into_iter().filter_map(|by: f64| {
                        let go = Vector::new(libm::cos(back + by), libm::sin(back + by), 0.0);
                        let long = [4.0, 2.5, 1.2].into_iter().find(|long| ground.clear(place.at, place.at + go * *long))?;
                        Some((place.at + go * long, (place.at + go * long - you).length() - by.abs() * 0.3))
                    }).max_by(|a, b| a.1.total_cmp(&b.1));
                    m.way = run.map(|r| r.0).into_iter().collect();
                }
            } else if let Some(to) = to {
                if due {
                    m.thinks = tick + THINKS;
                    let found = ground.way(place.at, to);
                    // Nearer is no use on its round: that place cannot be reached, so on to the next.
                    if m.doing == Doing::Alone && !found.as_ref().is_some_and(|f| f.1) {
                        m.next += 1;
                        m.stands = STANDS;
                        if wander { m.round.truncate(1) }
                    }
                    m.way = found.map(|f| f.0).unwrap_or_default();
                } else if m.way.len() == 1 && m.doing == Doing::Acts && ground.clear(place.at, to) { m.way[0] = to }
            } else { m.way.clear() }
            if wander && m.doing == Doing::Alone && m.next > 1 { m.round.truncate(1); m.next = 1; m.stands = STANDS * 2.0 }
            if on_sheet { for p in &mut m.way { p.y = 0.0 } }
            // Straight to the furthest place of the way that can be walked to.
            while m.way.len() > 1 && (flat(m.way[0] - place.at) < 0.25 || ground.clear(place.at, m.way[1])) { m.way.remove(0); }
            let mut go = Vector::ZERO;
            if let Some(next) = m.way.first() {
                let by = Vector::new(next.x - place.at.x, if on_sheet { 0.0 } else { next.y - place.at.y }, 0.0);
                let long = by.length();
                if long > 0.05 { go = by / long * pace.min(long / DT) } else { m.way.remove(0); }
            }
            if go.length_squared() > 1e-4 { m.facing = turn_to(m.facing, libm::atan2(go.y, go.x), 1.0 - libm::exp(-9.0 * DT)) }
            else if let Some(f) = faces { m.facing = turn_to(m.facing, libm::atan2(f.y - place.at.y, f.x - place.at.x), 1.0 - libm::exp(-9.0 * DT)) }

            // It moves as the player does: kept out of walls, up steps, and down to the ground.
            m.up = if m.grounded { 0.0 } else { (m.up - GRAVITY * 2.0 * DT).max(-20.0) };
            let mut filter = QueryFilter::default().exclude_sensors().groups(crate::held::stands());
            if let Some(s) = solid { filter = filter.exclude_rigid_body(s.0) }
            let from = place.at + if m.grounded { Vector::Z * 0.002 } else { Vector::ZERO };
            let control = KinematicCharacterController {
                up: Vector::Z, offset: CharacterLength::Absolute(0.02),
                autostep: Some(CharacterAutostep { max_height: CharacterLength::Absolute(0.35), min_width: CharacterLength::Absolute(0.1), include_dynamic_bodies: false }),
                max_slope_climb_angle: 50f64.to_radians(), min_slope_slide_angle: 55f64.to_radians(),
                snap_to_ground: m.grounded.then_some(CharacterLength::Absolute(0.4)), ..Default::default()
            };
            let moved = control.move_shape(DT, &physics.0.query_pipeline_with_filter(filter), &m.shape(), &Pose::from_translation(from), (go * if m.pushed.length() > 1.0 { 0.2 } else { 1.0 } + m.pushed + Vector::Z * m.up) * DT, |_| {});
            m.pushed *= libm::exp(-9.0 * DT);
            m.grounded = moved.grounded;
            m.speed = flat(moved.translation) / DT;
            place.at = from + moved.translation;
            if on_sheet { place.at.y = 0.0 }
            place.turn = Rotation::from_rotation_z(m.facing);
            if let Some(body) = solid.and_then(|s| physics.0.bodies.get_mut(s.0)) { body.set_next_kinematic_position(Pose::from_parts(place.at, place.turn)); body.set_linvel(Vector::ZERO, false) }
        }
        for (id, _) in &seen { world.resource_mut::<Happened>().0.push(What::Noticed(id.clone())) }
        world.resource_mut::<Touching>().seen.extend(seen);
    }));
    for wish in wishes {
        match wish {
            Wish::Says(who, words) => world.resource_mut::<Happened>().0.push(What::Spoke(who, words.as_str().into())),
            Wish::Calls(kind, at) => for (t, mut m, p) in world.query::<(&Thing, &mut Mind, &Place)>().iter_mut(world) {
                if t.kind == kind && p.at.distance(at) < CALLS && matches!(m.doing, Doing::Alone | Doing::GoesHome) { m.now(Doing::Acts) }
            },
            Wish::Throws { from, to, kind, who, n } => throw(world, from, to, kind, &format!("{who} throws {n}")),
        }
    }
}
/// How far the others hear one that calls, in metres.
const CALLS: f64 = 25.0;
fn flat(v: Vector) -> f64 { libm::hypot(v.x, v.y) }

// ---- What is thrown -----------------------------------------------------------------------------------------------------

/// Thrown by someone: it flies until it meets something.
#[derive(Component)]
pub struct Flies { pub(crate) speed: Vector, pub(crate) left: f64, /** You threw it (feats.rs). */ pub(crate) yours: bool, pub(crate) drops: bool }
const THROWN: f64 = 9.0;

fn throw(world: &mut World, from: Vector, to: Vector, kind: String, id: &str) {
    let stands = Stands::new(id, &kind, from);
    let Some(e) = things::stand(world, &stands) else { return };
    // So that it comes down where you were when it was thrown.
    let (gap, time) = (to - from, (to - from).length() / THROWN);
    let speed = gap / time.max(0.1) + Vector::Z * (GRAVITY * time / 2.0);
    let at = Place { at: from, turn: Rotation::IDENTITY };
    world.entity_mut(e).remove::<crate::physics::Falls>().insert((Flies { speed, left: 5.0, yours: false, drops: true }, Was(at)));
    let Some(Solid(body)) = world.get::<Solid>(e).copied() else { return };
    let physics = &mut world.resource_mut::<Physics>().0;
    // It is met, and pushes nothing.
    let parts = physics.bodies.get(body).map(|b| b.colliders().to_vec()).unwrap_or_default();
    for c in parts { if let Some(c) = physics.colliders.get_mut(c) { c.set_sensor(true) } }
    if let Some(b) = physics.bodies.get_mut(body) { b.set_body_type(rapier3d_f64::prelude::RigidBodyType::KinematicPositionBased, true) }
}

pub fn fly(world: &mut World) {
    let mut gone = Vec::new();
    let mut all = world.query::<(Entity, &mut Flies, &mut Place, Option<&Solid>)>();
    if all.iter(world).all(|(_, f, ..)| f.yours) { return }
    let Playing(_) = world.resource::<Playing>().clone();
    world.resource_scope(|world, mut physics: Mut<Physics>| {
        let touched: Vec<Entity> = all.iter(world).map(|(e, ..)| e).filter(|e| world.resource::<Touching>().touches(*e)).collect();
        for (e, mut f, mut place, solid) in all.iter_mut(world).filter(|(_, f, ..)| !f.yours) {
            f.speed -= Vector::Z * GRAVITY * DT;
            f.left -= DT;
            let by = f.speed * DT;
            let met = physics.0.query_pipeline_with_filter(QueryFilter::only_fixed().exclude_sensors()).cast_ray(&Ray::new(place.at, by), 1.0, true).is_some();
            if met || f.left <= 0.0 || touched.contains(&e) { gone.push(e); continue }
            place.at += by;
            if let Some(b) = solid.and_then(|s| physics.0.bodies.get_mut(s.0)) { b.set_next_kinematic_position(Pose::from_parts(place.at, place.turn)) }
        }
    });
    for e in gone { things::take(world, e) }
}
