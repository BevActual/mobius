//! Someone whose kind has a `way` stands, walks, runs, turns and stops as people were filmed doing it: which moment of the
//! films (ways.rs) goes on from how they are held now to where they are going, laid onto the bones they have. A foot that is
//! down stays where it was put, and one film flows into the next. What they do besides, a jump or a throw, is their model's.
use crate::alive::{Bones, knee, plain};
use crate::build::Building;
use crate::live::Resting;
use crate::model::{Doing, Show};
use crate::ways::{At, BONES, Way};
use bevy::app::AnimationSystems;
use bevy::prelude::*;
use play_world::{Keys, Mind, Player, Playing, Thing};
use std::collections::HashMap;
use std::f32::consts::{PI, TAU};

/// How often it is asked which film fits best, in seconds.
const ASKS: f32 = 0.12;
/// How quick one film becomes the next.
const FLOWS: f32 = 17.0;
/// How far a foot may be from where its film has it before it is let go, in leg lengths.
const STAYS: f32 = 0.24;

const PARTS: [(usize, &[&str], Option<usize>); 19] = [
    (0, &["hips", "pelvis", "hip"], None), (4, &["neck", "neck01", "neck1"], None), (5, &["head"], None),
    (6, &["shoulder", "clavicle", "collar"], Some(0)), (7, &["arm", "upperarm", "uparm", "armupper"], Some(0)), (8, &["forearm", "lowerarm", "elbow", "armlower"], Some(0)), (9, &["hand", "wrist"], Some(0)),
    (10, &["shoulder", "clavicle", "collar"], Some(1)), (11, &["arm", "upperarm", "uparm", "armupper"], Some(1)), (12, &["forearm", "lowerarm", "elbow", "armlower"], Some(1)), (13, &["hand", "wrist"], Some(1)),
    (14, &["upleg", "thigh", "upperleg", "legupper"], Some(0)), (15, &["leg", "calf", "shin", "lowerleg", "leglower"], Some(0)), (16, &["foot", "ankle"], Some(0)), (17, &["toebase", "toe", "ball", "toes"], Some(0)),
    (18, &["upleg", "thigh", "upperleg", "legupper"], Some(1)), (19, &["leg", "calf", "shin", "lowerleg", "leglower"], Some(1)), (20, &["foot", "ankle"], Some(1)), (21, &["toebase", "toe", "ball", "toes"], Some(1)),
];
/// The bone whose way from this one says how the two are held: an arm that hangs at rest is not one held straight out.
const fn end(b: usize) -> usize { match b { 0..=5 | 9 | 13 | 17 | 21.. => b, _ => b + 1 } }

#[derive(Clone, Copy, Debug)]
struct Node { is: Entity, on: usize, rest: Transform, /** Which of the films' bones turn it, and how it is held at rest beside them. */ like: Option<([usize; 2], Quat)>, above: bool }
/// Someone's bones, from the top down, with the films' bones they go by.
#[derive(Component)]
pub struct Rig { nodes: Vec<Node>, hips: usize, legs: [[usize; 3]; 2], /** From an ankle to the ball of its foot, as the foot has it, and how high an ankle is over the ground. */ balls: [Vec3; 2], sole: f32, leg: f32, high: f32, way: Option<String>, film: Handle<Way>, now: Option<Now> }
struct Now { at: At, heading: f32, asked: f32, wanted: Vec2, /** How far each bone still is from the film's, and how that changes. */ off: [(Vec3, Vec3); BONES], hips: (Vec3, Vec3), last: [Quat; BONES], feet: [(Vec3, Vec3); 2], /** Which of them could not be kept there. */ free: [bool; 2], turning: f32, faced: f32 }

impl Rig {
    /// From a model as it stands at rest; none for who has not all that walking takes.
    pub fn of(body: Entity, below: &Query<&Children>, parts: &Query<(Option<&Name>, &Transform)>) -> Option<Rig> {
        let (mut nodes, mut called): (Vec<Node>, Vec<(String, Option<usize>)>) = (Vec::new(), Vec::new());
        let mut open = vec![(body, usize::MAX)];
        while let Some((e, on)) = open.pop() {
            for c in below.get(e).into_iter().flatten() {
                let Ok((name, at)) = parts.get(*c) else { continue };
                open.push((*c, nodes.len()));
                nodes.push(Node { is: *c, on, rest: *at, like: None, above: false });
                called.push(name.map_or_else(Default::default, |n| plain(n)));
            }
        }
        // Top down: one is pushed before those on it, as it is popped later.
        let mut whole: Vec<Transform> = Vec::new();
        for n in &nodes { whole.push(if n.on == usize::MAX { n.rest } else { whole[n.on] * n.rest }) }
        let find = |names: &[&str], side: Option<usize>| names.iter().find_map(|c| called.iter().position(|(n, s)| n == c && *s == side));
        let mut of = [None; BONES];
        for (b, names, side) in PARTS { of[b] = find(names, side) }
        let hips = of[0]?;
        let spine: Vec<usize> = called.iter().enumerate().filter(|(_, (n, s))| s.is_none() && (n.starts_with("spine") || ["chest", "upperchest", "torso", "abdomen"].contains(&&**n))).map(|(i, _)| i).collect();
        let legs = [[of[14]?, of[15]?, of[16]?], [of[18]?, of[19]?, of[20]?]];
        let p = |i: usize| whole[i].translation;
        let leg = p(legs[0][0]).distance(p(legs[0][1])) + p(legs[0][1]).distance(p(legs[0][2]));
        if leg < 1e-3 { return None }
        let mut like: Vec<(usize, [usize; 2])> = of.iter().enumerate().filter_map(|(b, i)| Some(((*i)?, [b, b]))).collect();
        // Who has a neck or a head alone holds the head with it.
        if of[4].is_some() != of[5].is_some() { for l in &mut like { if l.1[0] == 4 { l.1 = [5, 5] } } }
        for (k, i) in spine.iter().enumerate() { like.push((*i, match spine.len() { 1 => [2, 3], 2 => [[1, 2], [3, 3]][k], n => { let b = 1 + k * 2 / (n - 1); [b, b] } })) }
        for (i, b) in like { nodes[i].like = Some((b, whole[i].rotation)) }
        let mut rig = Rig { nodes, hips, legs, balls: legs.map(|l| whole[l[2]].rotation.inverse() * Vec3::new(0.0, -p(l[2]).y, leg * 0.17)), sole: p(legs[0][2]).y.min(p(legs[1][2]).y), leg, high: p(hips).y, way: None, film: Handle::default(), now: None };
        for n in 0..rig.nodes.len() { let on = rig.nodes[n].on; rig.nodes[n].above = on != usize::MAX && rig.nodes[on].above || spine.contains(&n) }
        rig.bend(&of, &whole);
        // What no such bone hangs on is left as it is.
        let mut used = vec![false; rig.nodes.len()];
        for n in (0..rig.nodes.len()).rev() { used[n] |= rig.nodes[n].like.is_some(); if used[n] && rig.nodes[n].on != usize::MAX { used[rig.nodes[n].on] = true } }
        let mut to = vec![usize::MAX; used.len()];
        for (n, t) in to.iter_mut().enumerate() { *t = used[..n].iter().filter(|u| **u).count() }
        let at = |n: usize| if n == usize::MAX { n } else { to[n] };
        rig.nodes = rig.nodes.iter().enumerate().filter(|(n, _)| used[*n]).map(|(_, n)| Node { on: at(n.on), ..*n }).collect();
        (rig.hips, rig.legs) = (at(hips), legs.map(|l| l.map(at)));
        Some(rig)
    }
    /// What each limb is turned by to lie as the films' figure holds its own at rest: arms straight out, legs straight down.
    fn bend(&mut self, of: &[Option<usize>; BONES], whole: &[Transform]) {
        const OUT: Vec3 = Vec3::X;
        // All who were filmed look down by this much more than they did, even those who march: the films' head is not as upright at rest.
        for (b, up) in [(4, 4.0f32), (5, 17.0)] { if let Some(i) = of[b] && let Some((_, held)) = &mut self.nodes[i].like { *held = Quat::from_rotation_x(-up.to_radians()) * *held } }
        for b in 0..BONES {
            let (Some(i), Some(to)) = (of[b], of[end(b)]) else { continue };
            let want = match b { 6..=8 => OUT, 10..=12 => -OUT, 14 | 15 | 18 | 19 => Vec3::NEG_Y, _ => continue };
            let now = (whole[to].translation - whole[i].translation).normalize_or(want);
            // A shoulder slopes as it does: only how far back or up it is held is not its arm's.
            let by = if matches!(b, 6 | 10) { Quat::IDENTITY } else { Quat::from_rotation_arc(now, want) };
            if let Some((_, held)) = &mut self.nodes[i].like { *held = by * *held }
            if matches!(b, 8 | 12) && let Some(h) = of[b + 1] && let Some((_, held)) = &mut self.nodes[h].like { *held = by * *held }
        }
    }
}

pub fn plugin(app: &mut App) { app.add_systems(PostUpdate, walk.after(AnimationSystems).before(crate::alive::live)); }

/// The short way from one angle to another.
fn around(from: f32, to: f32) -> f32 { (to - from + PI).rem_euclid(TAU) - PI }
/// How far something is still off, a moment later: it comes to nothing without a jerk.
fn settle(x: &mut Vec3, v: &mut Vec3, quick: f32, dt: f32) { let j = *v + *x * quick; let e = (-quick * dt).exp(); (*x, *v) = ((*x + j * dt) * e, (*v - j * quick * dt) * e) }
/// The short way of a turn, as an arrow.
fn arrow(q: Quat) -> Vec3 { (if q.w < 0.0 { -q } else { q }).to_scaled_axis() }

#[expect(clippy::too_many_arguments, reason = "one look at who walks")]
fn walk(time: Res<Time>, still: (Res<Building>, Res<Resting>, Res<Show>), playing: Res<Playing>, keys: Res<Keys>, films: Res<Assets<Way>>, server: Res<AssetServer>, doing: Query<&Doing>, who: Query<(Option<&Player>, Option<&Mind>, Option<&Thing>)>, mut rigs: Query<(&mut Rig, &mut Bones)>, mut all: Query<&mut Transform, Without<Bones>>) {
    let dt = time.delta_secs().min(0.1);
    let (shown, still) = (still.2.0.as_ref().and_then(|(id, name, _)| Some((id, if name == "way:run" { 4.2 } else if name == "way:walk" { 1.3 } else { return None }))), still.0.on || still.1.0);
    let shares: HashMap<Entity, [f32; 2]> = doing.iter().map(|d| (d.whose, d.walks)).collect();
    for (n, (mut rig, mut bones)) in rigs.iter_mut().enumerate() {
        let rig = &mut *rig;
        bones.walks = 0.0;
        let Ok((p, mind, thing)) = who.get(bones.whose) else { continue };
        let Some(kind) = (if p.is_some() { playing.0.kind(&playing.0.game.play) } else { thing.map(|t| t.kind) }) else { continue };
        let look = &playing.0.kinds[kind].look;
        if rig.way != look.way { rig.way.clone_from(&look.way); rig.now = None; if let Some(w) = &look.way { rig.film = server.load(format!("ways/{w}.way")) } }
        if rig.way.is_none() { continue }
        let Some(film) = films.get(&rig.film) else { continue };
        let Ok(root) = all.get(bones.whose).copied() else { continue };
        let size = root.scale.x.max(1e-3);
        let (speed, faces, want) = match (p, mind) {
            (Some(p), _) => (Vec2::new(p.speed.x as f32, p.speed.y as f32), p.facing as f32, Vec2::new(keys.go[0] as f32, keys.go[1] as f32).clamp_length_max(1.0) * playing.0.game.moves.speed as f32),
            (_, Some(m)) => { let v = Vec2::from_angle(m.facing as f32) * m.speed as f32; (v, m.facing as f32, v) }
            _ => (Vec2::ZERO, root.rotation.to_euler(EulerRot::YXZ).0, Vec2::ZERO),
        };
        // While building they stand, or go on the spot to be looked at.
        let spot = shown.filter(|(id, _)| still && thing.map_or(&***id == "you", |t| t.id == **id)).map_or(Vec2::ZERO, |(_, fast)| Vec2::from_angle(faces) * fast);
        let (speed, want) = if still { (spot, spot) } else { (speed, want) };
        let long = rig.leg * size;

        // Where it goes, and where it will face, from how it is turned now.
        let fresh = rig.now.is_none();
        let now = rig.now.get_or_insert(Now { at: At { part: 0, frame: 0.0, mirrored: false }, heading: faces, asked: f32::INFINITY, wanted: want, off: [(Vec3::ZERO, Vec3::ZERO); BONES], hips: (Vec3::ZERO, Vec3::ZERO), last: [Quat::IDENTITY; BONES], feet: [(Vec3::ZERO, Vec3::ZERO); 2], free: [false; 2], turning: 0.0, faced: faces });
        let ease = |quick: f32| 1.0 - (-dt * quick).exp();
        now.turning += (around(now.faced, faces) / dt.max(1e-3) - now.turning) * ease(8.0);
        now.faced = faces;
        now.heading += around(now.heading, faces) * ease(9.0);
        let heading = now.heading;
        let toward = if p.is_some() && want.length() > 0.2 { if p.is_some_and(|p| p.feats.faces.0 > 0.0) { faces } else { want.to_angle() } } else { faces + (now.turning * 0.3).clamp(-1.2, 1.2) };
        let own = |v: Vec2| { let (s, c) = heading.sin_cos(); Vec2::new(-s * v.x + c * v.y, c * v.x + s * v.y) / long };
        let (go, goal) = (own(speed), own(want));
        let slow = (2.5 / playing.0.game.moves.quick as f32).clamp(0.12, 0.5);
        let ahead = [1.0f32, 2.0, 3.0].map(|n| { let t = n / 3.0; (goal * t + (go - goal) * slow * (1.0 - (-t / slow).exp()), around(heading, toward) * (1.0 - (-t / 0.25).exp())) });
        let ahead = if p.is_none() && go.length() > 0.2 { [1.0f32, 2.0, 3.0].map(|n| { let t = n / 3.0; let a = (now.turning * t * 0.6).clamp(-1.6, 1.6); (Vec2::from_angle(-a * 0.5).rotate(go) * t, a) }) } else { ahead };

        // The film goes on as fast as the ground does, or another one does better.
        now.asked += dt;
        let ground = film.at(now.at).ground;
        let pace = Vec2::new(ground.x, ground.y).length();
        let rate = if pace > 0.35 && go.length() > 0.35 { (go.length() / pace).clamp(0.75, 1.35) } else { 1.0 };
        let on = film.on(now.at, dt * rate);
        let turned = now.asked > 0.05 && (want - now.wanted).length() > 1.2 * long;
        if fresh || on.is_none() || turned || now.asked > ASKS + (n % 4) as f32 * 0.012 {
            (now.asked, now.wanted) = (0.0, want);
            let held = if fresh { [0.0; crate::ways::FEATURES] } else { film.held(now.at) };
            if let Some(to) = film.nearest(&film.asks(ahead, held), if fresh { None } else { on }) {
                if !fresh {
                    // What is different between the two is taken over, and comes to nothing.
                    let back = At { frame: (now.at.frame - 1.0).max(0.0), ..now.at };
                    let (was, before, is, next) = (film.at(now.at), film.at(back), film.at(to), film.at(At { frame: to.frame + 1.0, ..to }));
                    let fast = crate::ways::FPS;
                    for b in 0..BONES {
                        let (x, v) = now.off[b];
                        let d = was.turns[b] * is.turns[b].inverse();
                        let moves = arrow(was.turns[b] * before.turns[b].inverse()) * fast - arrow(next.turns[b] * is.turns[b].inverse()) * fast;
                        now.off[b] = (arrow(Quat::from_scaled_axis(x) * d), v + moves);
                    }
                    now.hips.0 += was.hips - is.hips;
                    now.hips.1 += (was.hips - before.hips) * fast - (next.hips - is.hips) * fast;
                }
                now.at = to;
            } else if let Some(on) = on { now.at = on }
        } else if let Some(on) = on { now.at = on }
        for (x, v) in &mut now.off { settle(x, v, FLOWS, dt) }
        settle(&mut now.hips.0, &mut now.hips.1, FLOWS, dt);

        // Laid onto its own bones, from the top down.
        let m = film.at(now.at);
        for b in 0..BONES { now.last[b] = Quat::from_scaled_axis(now.off[b].0) * m.turns[b] }
        let hips = m.hips + now.hips.0;
        let aside = Quat::from_rotation_y(around(faces, heading));
        let [legs, arms] = shares.get(&bones.whose).copied().unwrap_or([1.0, 1.0]);
        bones.walks = legs;
        let mut whole: Vec<Transform> = Vec::with_capacity(rig.nodes.len());
        let mut own: Vec<Transform> = Vec::with_capacity(rig.nodes.len());
        for (i, node) in rig.nodes.iter().enumerate() {
            let on = if node.on == usize::MAX { Transform::IDENTITY } else { whole[node.on] };
            let played = all.get(node.is).copied().unwrap_or(node.rest);
            let much = if node.above { arms } else { legs };
            // Those between two it goes by are as at rest: what its moves do with them belongs to those.
            let mut t = Transform { rotation: played.rotation.slerp(node.rest.rotation, much), translation: played.translation.lerp(node.rest.translation, much), scale: played.scale };
            if let Some(([a, b], held)) = node.like {
                let turn = if a == b { now.last[a] } else { now.last[a].slerp(now.last[b], 0.5) };
                t.rotation = played.rotation.slerp((on.rotation.inverse() * (aside * turn * held)).normalize(), much);
                if i == rig.hips {
                    let at = aside * Vec3::new(hips.x * rig.leg, rig.high + (hips.y - film.rest[0].y) * rig.leg, hips.z * rig.leg);
                    t.translation = played.translation.lerp(on.compute_affine().inverse().transform_point3(at), much);
                }
            }
            whole.push(on * t);
            own.push(t);
        }
        // A foot that is down stays there while the body goes on over it.
        let base = Quat::from_rotation_y(std::f32::consts::FRAC_PI_2);
        let went = Vec3::new(speed.x, 0.0, -speed.y) * dt / size;
        for k in 0..2 {
            let [thigh, shin, foot] = rig.legs[k].map(|i| whole[i]);
            let in_world = root.rotation * base;
            let at = in_world * (foot.translation + foot.rotation * rig.balls[k]);
            let (off, was) = &mut now.feet[k];
            let slid = at - *was + went;
            *was = at;
            if m.down[k] && !now.free[k] && !fresh && legs > 0.9 && !still {
                *off -= Vec3::new(slid.x, 0.0, slid.z);
                *off *= 1.0 - ease(if go.length() < 0.1 { 1.5 } else { 0.4 });
                // Too far to reach: it goes with the body until it is lifted.
                now.free[k] = off.length() > STAYS * rig.leg;
            } else { now.free[k] &= m.down[k]; *off *= 1.0 - ease(13.0) }
            let low = (rig.sole * 0.85 - foot.translation.y).max(0.0);
            if off.length() + low < 0.002 || legs < 0.05 { continue }
            let to = foot.translation + (in_world.inverse() * *off + Vec3::Y * low) * legs;
            let (bent, end) = knee(thigh.translation, shin.translation, foot.translation, to, Vec3::Z);
            let first = Quat::from_rotation_arc((shin.translation - thigh.translation).normalize_or(Vec3::NEG_Y), (bent - thigh.translation).normalize_or(Vec3::NEG_Y));
            let second = Quat::from_rotation_arc((first * (foot.translation - shin.translation)).normalize_or(Vec3::NEG_Y), (end - bent).normalize_or(Vec3::NEG_Y));
            let [a, b, c] = rig.legs[k];
            let under = if rig.nodes[a].on == usize::MAX { Quat::IDENTITY } else { whole[rig.nodes[a].on].rotation };
            let (a_now, b_now) = (first * thigh.rotation, second * first * shin.rotation);
            own[a].rotation = (under.inverse() * a_now).normalize();
            own[b].rotation = (a_now.inverse() * b_now).normalize();
            own[c].rotation = (b_now.inverse() * foot.rotation).normalize();
        }
        for (node, t) in rig.nodes.iter().zip(own) { if let Ok(mut to) = all.get_mut(node.is) { *to = t } }
    }
}
