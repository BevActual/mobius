//! What someone with bones does of themselves, over the moves they were given: they lean into a turn and into a start,
//! put each foot on the ground that is under it, look at who is near, and throw, swing or flinch where they have no move
//! for it. Found by the names bones have in 3D, Mixamo and most game engines; who has other bones only has their moves.
use crate::build::Building;
use crate::live::Resting;
use crate::model::{Dressed, Models, HURT, SWING, THROW};
use crate::show::{News, Origin};
use bevy::app::AnimationSystems;
use bevy::prelude::*;
use play_world::physics::Physics;
use play_world::physics::rapier::{QueryFilter, Ray};
use play_world::rules::What;
use play_world::{Mind, Player, Playing, Thing, Vector};
use std::f32::consts::{FRAC_PI_2, PI};
use std::sync::Arc;

/// How far from you who else is there is still given this: farther than that it is not seen.
const NEAR: f32 = 40.0;
/// How far up or down a foot is moved to stand on something, and how near one is to be looked at, in metres.
const REACH: f32 = 0.38;
const SEES: f32 = 6.0;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Leg { thigh: Entity, shin: Entity, foot: Entity }
/// The bones of someone, and how they are held now.
#[derive(Component, Clone, Debug)]
pub struct Bones {
    pub whose: Entity,
    /// The lowest bone of the back that is not the hips.
    pub back: Option<Entity>,
    head: Option<Entity>,
    arm: Option<Entity>,
    /// What it hangs together by: the hips, and each arm with its elbow and hand.
    hips: Option<Entity>, arms: [Option<[Entity; 3]>; 2],
    legs: [Option<Leg>; 2],
    /// Each bone that was turned last time: as its move had it, and as it was left.
    had: Vec<(Entity, Quat, Quat)>,
    facing: f32, speed: f32, height: f32, new: bool,
    lean: f32, pitch: f32, /** How far it still has to come up or down a step. */ behind: f32, hips_down: f32,
    feet: [f32; 2], looks: [f32; 2],
    /// How long it has been throwing, swinging and flinching.
    once: [f32; 3],
    /// Where whoever it looks at has their face.
    pub sees: Option<Vec3>,
    /// How much of how it walks is by its `way` (gait.rs), which leans by itself.
    pub walks: f32,
}

/// A bone's name without what stands before it in other apps, and which side it is on.
pub fn plain(name: &str) -> (String, Option<usize>) {
    let n = name.rsplit([':', '|']).next().unwrap_or(name);
    let n = n.trim_start_matches("mixamorig").to_lowercase();
    let side = if n.contains("left") || n.ends_with("_l") || n.ends_with(".l") || n.ends_with("-l") { Some(0) } else if n.contains("right") || n.ends_with("_r") || n.ends_with(".r") || n.ends_with("-r") { Some(1) } else { None };
    let n = n.replace("left", "").replace("right", "");
    let n = if side.is_some() { n.strip_suffix(['l', 'r']).filter(|n| n.ends_with(['_', '.', '-'])).map_or(n.clone(), str::to_owned) } else { n };
    (n.chars().filter(char::is_ascii_alphanumeric).collect(), side)
}

impl Bones {
    /// The bones among these parts, from the top down; none for what does not stand on two legs and has no head either.
    pub fn of(whose: Entity, named: &[(Entity, &str)]) -> Option<Bones> {
        let all: Vec<(Entity, String, Option<usize>)> = named.iter().map(|(e, n)| { let (n, side) = plain(n); (*e, n, side) }).collect();
        let find = |side: Option<usize>, called: &[&str]| called.iter().find_map(|c| all.iter().find(|(_, n, s)| n == c && *s == side)).map(|(e, ..)| *e);
        let leg = |side: usize| Some(Leg { thigh: find(Some(side), &["upleg", "thigh", "upperleg", "legupper"])?, shin: find(Some(side), &["leg", "calf", "shin", "lowerleg", "leglower"])?, foot: find(Some(side), &["foot", "ankle"])? });
        let arm = |side: usize| Some([find(Some(side), &["arm", "upperarm", "uparm", "armupper"])?, find(Some(side), &["forearm", "lowerarm", "elbow", "armlower"])?, find(Some(side), &["hand", "wrist"])?]);
        let found = Bones {
            whose, hips: find(None, &["hips", "pelvis", "hip"]), arms: [arm(0), arm(1)], back: find(None, &["spine", "spine01", "spine1", "chest", "torso", "abdomen"]), head: find(None, &["head", "neck"]),
            arm: find(Some(1), &["arm", "upperarm", "uparm", "armupper"]), legs: [leg(0), leg(1)], had: Vec::new(),
            facing: 0.0, speed: 0.0, height: 0.0, new: true, lean: 0.0, pitch: 0.0, behind: 0.0, hips_down: 0.0, feet: [0.0; 2], looks: [0.0; 2], once: [f32::INFINITY; 3], sees: None, walks: 0.0,
        };
        (found.head.is_some() || found.legs.iter().any(Option::is_some)).then_some(found)
    }
    pub fn shoulders(&self) -> Option<[Entity; 2]> { Some([self.arms[0]?[0], self.arms[1]?[0]]) }
    /// The hips, and each leg from its top down.
    pub fn below(&self) -> Option<(Entity, [[Entity; 3]; 2])> { let leg = |l: Leg| [l.thigh, l.shin, l.foot]; Some((self.hips?, [leg(self.legs[0]?), leg(self.legs[1]?)])) }
    /// The hips, and all that hangs on them in the order of `limp.rs`; none for who has not all of them.
    pub fn limbs(&self) -> Option<(Entity, [Entity; 13])> {
        let ([l, r], [a, b]) = ([self.legs[0]?, self.legs[1]?], [self.arms[0]?, self.arms[1]?]);
        Some((self.hips?, [l.thigh, r.thigh, l.shin, r.shin, l.foot, r.foot, a[0], b[0], a[1], b[1], a[2], b[2], self.head?]))
    }
}

/// Where the knee goes, when a leg from `from` with its knee and foot as they are has its foot put at `to`.
pub fn knee(from: Vec3, knee: Vec3, foot: Vec3, to: Vec3, ahead: Vec3) -> (Vec3, Vec3) {
    let (upper, lower) = (from.distance(knee), knee.distance(foot));
    let far = from.distance(to).clamp((upper - lower).abs() + 1e-4, upper + lower - 1e-4);
    let way = (to - from).normalize_or(Vec3::NEG_Y);
    let bends = { let b = knee - from; let b = b - way * b.dot(way); if b.length() > 0.004 { b } else { ahead - way * ahead.dot(way) } }.normalize_or_zero();
    let cos = ((upper * upper + far * far - lower * lower) / (2.0 * upper * far)).clamp(-1.0, 1.0);
    (from + way * upper * cos + bends * upper * (1.0 - cos * cos).sqrt(), from + way * far)
}

/// How far an arm is turned up at a moment of a throw or a swing, from 0 to 1 through it: back first, and then over.
fn over_arm(t: f32) -> f32 { if t < 0.28 { -(t / 0.28) * 0.9 } else { let u = ((t - 0.28) / 0.3).min(1.0); let back = ((t - 0.6) / 0.4).clamp(0.0, 1.0); (-0.9 + 3.0 * u * u) * (1.0 - back * back) } }

pub fn plugin(app: &mut App) { app.add_systems(PostUpdate, live.after(AnimationSystems).before(TransformSystems::Propagate)); }

pub type Every<'w, 's> = Query<'w, 's, (&'static mut Transform, Option<&'static ChildOf>), Without<Bones>>;
/// Where a bone is now, in the picture's own space, with all it hangs on.
pub fn stands(e: Entity, all: &Every, body: (Entity, Transform)) -> Transform {
    if e == body.0 { return body.1 }
    let Ok((t, on)) = all.get(e) else { return body.1 };
    on.map_or(*t, |on| stands(on.0, all, body) * *t)
}
pub fn turn(e: Entity, all: &mut Every, body: (Entity, Transform), to: Quat) {
    let Some(on) = all.get(e).ok().and_then(|(_, on)| on.map(|o| o.0)) else { return };
    let under = stands(on, all, body).rotation;
    if let Ok((mut t, _)) = all.get_mut(e) { t.rotation = (under.inverse() * to).normalize() }
}

#[expect(clippy::type_complexity, clippy::too_many_arguments, reason = "one look at who is there")]
pub fn live(time: Res<Time>, still: (Res<Building>, Res<Resting>), playing: Res<Playing>, origin: Res<Origin>, physics: Res<Physics>, news: Res<News>, mut bones: Query<(Entity, &mut Bones, &mut Transform)>, mut all: Every, who: Query<(Entity, Option<&Player>, Option<&Mind>, Option<&Thing>, Option<&Dressed>)>, models: Res<Models>, eyes: Query<Entity, With<Camera3d>>) {
    let dt = time.delta_secs().min(0.1);
    let still = still.0.on || still.1.0;
    let ease = |quick: f32| 1.0 - (-dt * quick).exp();
    let eye = eyes.iter().next().and_then(|c| all.get(c).ok()).map(|(t, _)| t.translation);
    let you = who.iter().find(|(_, p, ..)| p.is_some()).and_then(|(e, ..)| all.get(e).ok().map(|(t, _)| (e, t.translation)));
    let others: Vec<(Entity, Vec3)> = who.iter().filter(|(_, _, m, ..)| m.is_some()).filter_map(|(e, ..)| Some((e, all.get(e).ok()?.0.translation))).collect();
    for (body, mut b, mut held) in &mut bones {
        // What the last turn left on a bone its move says nothing of is taken off it again.
        for (e, was, left) in std::mem::take(&mut b.had) { if let Ok((mut t, _)) = all.get_mut(e) && t.rotation == left { t.rotation = was } }
        let Ok((_, p, mind, thing, dressed)) = who.get(b.whose) else { continue };
        let Some(kind) = (if p.is_some() { playing.0.kind(&playing.0.game.play) } else { thing.map(|t| t.kind) }) else { continue };
        let look = &playing.0.kinds[kind].look;
        held.rotation = Quat::from_rotation_y(FRAC_PI_2);
        held.translation = Vec3::ZERO;
        let Ok((root, _)) = all.get(b.whose) else { continue };
        let root = *root;
        if look.stiff || p.is_none() && mind.is_none() || eye.is_some_and(|e| e.distance(root.translation) > NEAR) { b.new = true; continue }
        let size = root.scale.x;
        let (speed, facing, grounded) = match (p, mind) { (Some(p), _) => ((p.speed.x as f32).hypot(p.speed.y as f32), p.facing as f32, p.grounded), (_, Some(m)) => (m.speed as f32, m.facing as f32, true), _ => continue };
        let speed = if still { 0.0 } else { speed };
        let (ahead, side) = (Vec3::new(facing.cos(), 0.0, -facing.sin()), Vec3::new(facing.sin(), 0.0, facing.cos()));
        if b.new { b.new = false; (b.facing, b.speed, b.height) = (facing, speed, root.translation.y); }

        // Leaning: into a turn, and forward when it starts.
        let turned = ((facing - b.facing + PI).rem_euclid(2.0 * PI) - PI) / dt.max(1e-3);
        let quicker = (speed - b.speed) / dt.max(1e-3);
        let step = root.translation.y - b.height;
        (b.facing, b.speed, b.height) = (facing, speed, root.translation.y);
        let (lean, pitch) = if still || !grounded || b.walks > 0.5 { (0.0, 0.0) } else { ((turned * speed * 0.016).clamp(-0.19, 0.19), (quicker * 0.007).clamp(-0.08, 0.11)) };
        b.lean += (lean - b.lean) * ease(9.0);
        b.pitch += (pitch - b.pitch) * ease(9.0);

        // Up a step it comes over a moment, where the one you play is put on it at once.
        if grounded && !still && step.abs() > 0.05 * size && step.abs() < 0.6 * size && step.abs() > speed * dt * 1.1 { b.behind = (b.behind - step).clamp(-0.45 * size, 0.45 * size) }
        b.behind *= 1.0 - ease(13.0);

        for (k, does) in [THROW, SWING, HURT].into_iter().enumerate() {
            b.once[k] += dt;
            let has = dressed.is_some_and(|d| crate::model::has(&models, d, does));
            let now = news.0.iter().any(|w| match (w, does) { (What::Threw(..), THROW) | (What::Swung(..), SWING) | (What::Hearts(_, true), HURT) => p.is_some(), (What::Hurt(id, _), HURT) => thing.is_some_and(|t: &Thing| Arc::ptr_eq(&t.id, id) || t.id == *id), _ => false });
            if now && !has { b.once[k] = 0.0 }
        }
        let flinch = { let t = b.once[2] / 0.34; if t < 1.0 { (t * PI).sin() * (1.0 - t * 0.4) } else { 0.0 } };
        held.rotation = Quat::from_rotation_x(-b.lean) * Quat::from_rotation_z(-b.pitch + flinch * 0.12) * Quat::from_rotation_y(FRAC_PI_2);

        // Where each foot would stand, and how far the lower of them takes the hips down.
        let feet_at = root.translation.y;
        let mut ground: [Option<(f32, Vec3)>; 2] = [None; 2];
        held.translation.y = b.behind / size;
        let whole = root * *held;
        if grounded && !still {
            let still_there = physics.0.query_pipeline_with_filter(QueryFilter::only_fixed().exclude_sensors());
            for (k, leg) in b.legs.iter().enumerate() {
                let Some(leg) = leg else { continue };
                let foot = stands(leg.foot, &all, (body, whole)).translation;
                let top = Vector::new(f64::from(foot.x), f64::from(-foot.z), f64::from(feet_at + REACH * size)) + origin.0;
                ground[k] = still_there.cast_ray_and_get_normal(&Ray::new(top, -Vector::Z), f64::from(REACH * size * 2.0), true).filter(|(_, h)| h.time_of_impact > 1e-6 && h.normal.z > 0.55).map(|(_, h)| (REACH * size - h.time_of_impact as f32, Vec3::new(h.normal.x as f32, h.normal.z as f32, -h.normal.y as f32)));
            }
        }
        for (now, g) in b.feet.iter_mut().zip(ground) { *now += (g.map_or(0.0, |g| g.0) - *now) * ease(20.0) }
        let down = if b.legs.iter().all(Option::is_some) { b.feet[0].min(b.feet[1]).min(0.0) } else { 0.0 };
        b.hips_down += (down - b.hips_down) * ease(16.0);
        held.translation.y = (b.behind + b.hips_down) / size;
        let whole = (body, root * *held);
        let mut had: Vec<(Entity, Quat, Quat)> = Vec::new();
        let was = |e: Entity, all: &Every, had: &mut Vec<(Entity, Quat, Quat)>| if let Ok((t, _)) = all.get(e) { had.push((e, t.rotation, t.rotation)) };

        for (k, leg) in b.legs.iter().enumerate() {
            let Some(leg) = leg else { continue };
            let up = b.feet[k] - b.behind - b.hips_down;
            if up.abs() < 0.004 && ground[k].is_none_or(|g| g.1.y > 0.995) { continue }
            let (t, s, f) = (stands(leg.thigh, &all, whole), stands(leg.shin, &all, whole), stands(leg.foot, &all, whole));
            for e in [leg.thigh, leg.shin, leg.foot] { was(e, &all, &mut had) }
            let (bent, end) = knee(t.translation, s.translation, f.translation, f.translation + Vec3::Y * up, ahead);
            let first = Quat::from_rotation_arc((s.translation - t.translation).normalize_or(Vec3::NEG_Y), (bent - t.translation).normalize_or(Vec3::NEG_Y));
            let second = Quat::from_rotation_arc((first * (f.translation - s.translation)).normalize_or(Vec3::NEG_Y), (end - bent).normalize_or(Vec3::NEG_Y));
            turn(leg.thigh, &mut all, whole, first * t.rotation);
            turn(leg.shin, &mut all, whole, second * first * s.rotation);
            // Flat on the ground while it is down, as its move has it while it is lifted.
            let lifted = ((f.translation.y - held.translation.y * size - feet_at) / (0.3 * size)).clamp(0.0, 1.0);
            let lies = ground[k].map_or(Quat::IDENTITY, |g| Quat::IDENTITY.slerp(Quat::from_rotation_arc(Vec3::Y, g.1), 1.0 - lifted));
            turn(leg.foot, &mut all, whole, lies * f.rotation);
        }

        // Its head follows the eyes of who is near, as far as a neck goes.
        if let Some(head) = b.head {
            let at = stands(head, &all, whole);
            // From its own eyes, which are as much over its neck.
            let over = (at.translation.y - feet_at) * 0.06;
            // You have yours where you see from, when you see through them.
            let through = p.is_none() && playing.0.game.camera.view == play_world::files::View::Eyes;
            let high = if through { crate::camera::EYES as f32 } else { at.translation.y - feet_at + over };
            let eyes = |(e, v): (Entity, Vec3)| (e != b.whose).then_some(v + Vec3::Y * high);
            let near = if still { None } else { others.iter().copied().filter(|_| p.is_some()).chain(you.filter(|_| p.is_none())).filter_map(eyes).filter(|v| v.distance(at.translation) < SEES).min_by(|x, y| x.distance(at.translation).total_cmp(&y.distance(at.translation))) };
            // What is behind it is not seen.
            let near = near.filter(|v| { let v = *v - at.translation; v.length() > 0.3 && v.dot(side).atan2(v.dot(ahead)).abs() <= 1.9 });
            b.sees = near;
            let to = near.map(|v| v - at.translation).map_or([0.0; 2], |v| {
                let (a, s) = (v.dot(ahead), v.dot(side));
                let yaw = -s.atan2(a);
                [yaw.clamp(-1.05, 1.05), (v.y - over).atan2(a.hypot(s)).clamp(-0.45, 0.45)]
            });
            for (now, to) in b.looks.iter_mut().zip(to) { *now += (to - *now) * ease(6.0) }
            if b.looks.iter().any(|v| v.abs() > 0.004) {
                was(head, &all, &mut had);
                let look = Quat::from_rotation_y(b.looks[0]);
                turn(head, &mut all, whole, look * Quat::from_axis_angle(side, b.looks[1]) * at.rotation);
            }
        }
        if let Some(back) = b.back && flinch > 0.0 {
            let at = stands(back, &all, whole);
            was(back, &all, &mut had);
            turn(back, &mut all, whole, Quat::from_axis_angle(side, flinch * 0.35) * at.rotation);
        }
        // Over the shoulder for a throw, across for a swing.
        if let Some(arm) = b.arm {
            for (k, long) in [(0, 0.42), (1, 0.36)] {
                let t = b.once[k] / long;
                if t >= 1.0 { continue }
                let at = stands(arm, &all, whole);
                was(arm, &all, &mut had);
                let much = over_arm(t);
                let way = if k == 0 { Quat::from_axis_angle(side, much * 1.25) } else { Quat::from_rotation_y(much * 0.9) * Quat::from_axis_angle(side, (1.0 - (t * 2.0 - 1.0).abs()) * 1.3) };
                turn(arm, &mut all, whole, way * at.rotation);
            }
        }
        for h in &mut had { if let Ok((t, _)) = all.get(h.0) { h.2 = t.rotation } }
        // Turned twice, it was first as the first says.
        had.reverse();
        b.had = had;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bones_are_known_by_the_names_most_tools_give() {
        let e = |n: u32| Entity::from_raw_u32(n).unwrap();
        for names in [["Hips", "Chest", "Head", "RightArm", "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"], ["mixamorig:Hips", "mixamorig:Spine", "mixamorig:Head", "mixamorig:RightArm", "mixamorig:LeftUpLeg", "mixamorig:LeftLeg", "mixamorig:LeftFoot", "mixamorig:RightUpLeg", "mixamorig:RightLeg", "mixamorig:RightFoot"], ["pelvis", "spine_01", "head", "upperarm_r", "thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r"]] {
            let named: Vec<(Entity, &str)> = names.iter().enumerate().map(|(n, s)| (e(n as u32), *s)).collect();
            let b = Bones::of(e(99), &named).expect("bones");
            assert_eq!((b.back, b.head, b.arm), (Some(e(1)), Some(e(2)), Some(e(3))), "{names:?}");
            assert_eq!(b.legs, [Some(Leg { thigh: e(4), shin: e(5), foot: e(6) }), Some(Leg { thigh: e(7), shin: e(8), foot: e(9) })], "{names:?}");
        }
        assert!(Bones::of(e(1), &[(e(2), "Blade"), (e(3), "Tower")]).is_none());
    }
    #[test]
    fn a_leg_keeps_its_length_and_bends_the_way_it_did() {
        let (hip, was, foot) = (Vec3::new(0.0, 1.0, 0.0), Vec3::new(0.06, 0.52, 0.0), Vec3::new(0.0, 0.05, 0.0));
        for up in [0.0, 0.15, 0.3, -0.02] {
            let to = foot + Vec3::Y * up;
            let (bent, end) = knee(hip, was, foot, to, Vec3::X);
            assert!((hip.distance(bent) - hip.distance(was)).abs() < 1e-3 && (bent.distance(end) - was.distance(foot)).abs() < 1e-3, "{up}");
            assert!(end.distance(to) < 0.02 && bent.x > 0.0, "{up}: {end} {bent}");
        }
    }
}
