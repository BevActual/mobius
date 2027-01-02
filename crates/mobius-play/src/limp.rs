//! Who has bones and goes limp falls by them: fifteen points that keep their distances, fall, and lie on what is under
//! them, with the bones drawn along. Only how it looks: the game itself has a plain body there (`play_world::fallen`).
use crate::alive::{Bones, Every, stands, turn};
use crate::build::Building;
use crate::live::Resting;
use crate::show::Origin;
use bevy::prelude::*;
use play_world::Vector;
use play_world::fallen::Fallen;
use play_world::physics::{Physics, rapier::{QueryFilter, Ray}};

/// Which point is which: the hips, knees and feet, the shoulders, elbows and hands, left and then right, the neck and the
/// top of the head.
const HIP: usize = 0;
const KNEE: usize = 2;
const FOOT: usize = 4;
const ARM: usize = 6;
const ELBOW: usize = 8;
const HAND: usize = 10;
const NECK: usize = 12;
const TOP: usize = 13;
const ALL: usize = 14;
const STEP: f32 = 1.0 / 120.0;

struct Doll { at: [Vec3; ALL], was: [Vec3; ALL], ties: Vec<(usize, usize, f32)>, size: f32, left: f32, still: f32 }
impl Doll {
    fn new(at: [Vec3; ALL], push: Vec3, size: f32) -> Doll {
        let tie = |a: usize, b: usize| (a, b, at[a].distance(at[b]));
        // The trunk keeps its shape; what hangs on it bends.
        let mut ties = vec![tie(HIP, HIP + 1), tie(ARM, ARM + 1), tie(NECK, TOP), tie(NECK, HIP), tie(NECK, HIP + 1)];
        for s in 0..2 { ties.extend([tie(HIP + s, KNEE + s), tie(KNEE + s, FOOT + s), tie(ARM + s, ELBOW + s), tie(ELBOW + s, HAND + s), tie(ARM + s, NECK), tie(ARM + s, HIP), tie(ARM + s, HIP + 1)]) }
        let (low, high) = (at[FOOT].y.min(at[FOOT + 1].y), at[TOP].y);
        // What is higher goes first, and one leg gives way before the other.
        let was = std::array::from_fn(|i| { let up = ((at[i].y - low) / (high - low).max(0.01)).clamp(0.0, 1.0); at[i] - push * (0.25 + 0.95 * up) * if i == KNEE { 0.3 } else { 1.0 } * STEP });
        Doll { at, was, ties, size, left: 0.0, still: 0.0 }
    }
    /// How thick it is round a point.
    fn round(&self, i: usize) -> f32 { self.size * match i { HIP | 1 | ARM | 7 => 0.11, TOP => 0.1, NECK => 0.09, _ => 0.06 } }
    fn ahead(&self) -> Vec3 { let side = self.at[ARM + 1] - self.at[ARM]; (self.at[NECK] - (self.at[HIP] + self.at[HIP + 1]) * 0.5).cross(side).normalize_or_zero() }

    /// `meets` says where a way from one place to another is stopped, and which way that faces.
    fn go(&mut self, dt: f32, meets: &dyn Fn(Vec3, Vec3) -> Option<(Vec3, Vec3)>) {
        self.left = (self.left + dt).min(0.1);
        while self.left >= STEP { self.left -= STEP; if self.still < 0.5 { self.step(meets) } }
    }
    fn step(&mut self, meets: &dyn Fn(Vec3, Vec3) -> Option<(Vec3, Vec3)>) {
        let from = self.at;
        for i in 0..ALL { let v = (self.at[i] - self.was[i]).clamp_length_max(0.2) * 0.996; (self.was[i], self.at[i]) = (self.at[i], self.at[i] + v - Vec3::Y * (9.81 * STEP * STEP)) }
        for _ in 0..10 {
            for n in 0..self.ties.len() { let (a, b, long) = self.ties[n]; self.tie(a, b, long, 1.0) }
            let ahead = self.ahead();
            for s in 0..2 {
                // Knees bend forward and elbows back, and neither folds flat.
                for (top, mid, end, way) in [(HIP + s, KNEE + s, FOOT + s, 1.0), (ARM + s, ELBOW + s, HAND + s, -1.0)] {
                    let long = self.at[top].distance(self.at[mid]) + self.at[mid].distance(self.at[end]);
                    let line = (self.at[end] - self.at[top]).normalize_or_zero();
                    let out = self.at[mid] - self.at[top];
                    let bends = (out - line * out.dot(line)).dot(ahead * way);
                    if bends < 0.0 { let by = ahead * way * (-bends * 0.5); self.at[mid] += by; self.at[end] -= by * 0.5; self.at[top] -= by * 0.5 }
                    if self.at[top].distance(self.at[end]) < long * 0.45 { self.tie(top, end, long * 0.45, 0.6) }
                }
                // Legs and arms keep off each other and off the trunk.
                for (a, b, least) in [(KNEE, KNEE + 1, 0.16), (FOOT, FOOT + 1, 0.16), (ELBOW + s, HIP + s, 0.2), (TOP, ARM + s, 0.22), (HAND + s, HIP + s, 0.14), (KNEE + s, NECK, 0.4)] { let least = least * self.size; if self.at[a].distance(self.at[b]) < least { self.tie(a, b, least, 0.5) } }
            }
        }
        let mut most = 0f32;
        for (i, from) in from.into_iter().enumerate() {
            let round = self.round(i);
            let way = self.at[i] - from;
            let toward = way.normalize_or(Vec3::NEG_Y);
            let mut lies = false;
            for to in [toward, Vec3::NEG_Y] {
                let Some((p, out)) = meets(from, self.at[i] + to * round) else { continue };
                let deep = round - (self.at[i] - p).dot(out);
                if deep > 0.0 { self.at[i] += out * deep.min(round + way.length()); lies = true }
            }
            // What lies on something rubs on it.
            if lies { let v = self.at[i] - from; self.was[i] = self.at[i] - Vec3::new(v.x, v.y.min(0.0) * 0.1, v.z) * 0.72 }
            most = most.max(self.at[i].distance(from));
        }
        self.still = if most < 0.0006 * self.size { self.still + STEP } else { 0.0 };
    }
    fn tie(&mut self, a: usize, b: usize, long: f32, part: f32) {
        let gap = self.at[b] - self.at[a];
        let far = gap.length().max(1e-5);
        let by = gap * ((far - long) / far * 0.5 * part);
        self.at[a] += by;
        self.at[b] -= by;
    }
    /// The way the trunk lies.
    fn trunk(&self) -> Quat {
        let up = (self.at[NECK] - (self.at[HIP] + self.at[HIP + 1]) * 0.5).normalize_or(Vec3::Y);
        let side = (self.at[ARM + 1] - self.at[ARM]) + (self.at[HIP + 1] - self.at[HIP]);
        let side = (side - up * side.dot(up)).normalize_or(up.any_orthonormal_vector());
        Quat::from_mat3(&Mat3::from_cols(side, up, side.cross(up)))
    }
}

/// Someone who lies there, with every bone as it was when they went limp.
#[derive(Component)]
pub struct Limp { doll: Doll, bones: [Entity; ALL - 1], hips: Entity, pose: Vec<(Entity, Transform)>, /** How the hips were turned in the trunk, and where from between the legs. */ on: (Quat, Vec3), origin: Origin }

pub fn plugin(app: &mut App) { app.add_systems(PostUpdate, limp.after(crate::alive::live).before(TransformSystems::Propagate)); }

fn limp(mut commands: Commands, time: Res<Time>, still: (Res<Building>, Res<Resting>), origin: Res<Origin>, physics: Res<Physics>, mut bodies: Query<(Entity, &Bones, &Transform, Option<&mut Limp>)>, mut all: Every, fallen: Query<&Fallen>, below: Query<&Children>) {
    for (body, bones, held, limp) in &mut bodies {
        let Ok(f) = fallen.get(bones.whose) else { continue };
        let Ok(root) = all.get(bones.whose).map(|(t, _)| *t) else { continue };
        let whole = (body, root * *held);
        let Some(mut l) = limp else {
            let Some((hips, named)) = bones.limbs() else { continue };
            let pose: Vec<(Entity, Transform)> = below.iter_descendants(body).filter_map(|e| Some((e, *all.get(e).ok()?.0))).collect();
            let size = root.scale.x;
            let there = named.map(|e| stands(e, &all, whole).translation);
            let middle = (there[HIP] + there[HIP + 1]) * 0.5;
            let tall = there[NECK].distance(middle).max(0.05);
            let at: [Vec3; ALL] = std::array::from_fn(|i| if i == TOP { there[NECK] + (there[NECK] - middle).normalize_or(Vec3::Y) * tall * 0.45 } else { there[i] });
            let push = crate::gl(Vec3::new(f.push.x as f32, f.push.y as f32, f.push.z as f32));
            // A trunk is half a metre in someone of 1.7.
            let doll = Doll::new(at, push, tall / 0.5 * if size > 0.0 { 1.0 } else { 0.0 });
            let (trunk, h) = (doll.trunk(), stands(hips, &all, whole));
            let on = (trunk.inverse() * h.rotation, trunk.inverse() * (h.translation - middle));
            commands.entity(body).insert(Limp { doll, bones: named, hips, pose, on, origin: *origin });
            continue;
        };
        let l = &mut *l;
        // The game counts places from somewhere else now.
        if l.origin != *origin { let by = l.origin.0 - origin.0; let by = crate::gl(Vec3::new(by.x as f32, by.y as f32, by.z as f32)); for p in l.doll.at.iter_mut().chain(&mut l.doll.was) { *p += by } l.origin = *origin; }
        if !(still.0.on || still.1.0) {
            let solid = physics.0.query_pipeline_with_filter(QueryFilter::only_fixed().exclude_sensors());
            let large = |v: Vec3| Vector::new(f64::from(v.x), f64::from(-v.z), f64::from(v.y));
            l.doll.go(time.delta_secs(), &|from, to| {
                let way = large(to - from);
                let (_, hit) = solid.cast_ray_and_get_normal(&Ray::new(large(from) + origin.0, way), 1.0, false)?;
                let n = hit.normal;
                Some((from + (to - from) * hit.time_of_impact as f32, Vec3::new(n.x as f32, n.z as f32, -n.y as f32)))
            });
        }
        for (e, t) in &l.pose { if let Ok((mut now, _)) = all.get_mut(*e) { *now = *t } }
        let p = l.doll.at;
        let trunk = l.doll.trunk();
        let middle = (p[HIP] + p[HIP + 1]) * 0.5;
        turn(l.hips, &mut all, whole, trunk * l.on.0);
        if let Some(on) = all.get(l.hips).ok().and_then(|(_, on)| on.map(|o| o.0)) {
            let to = stands(on, &all, whole).to_matrix().inverse().transform_point3(middle + trunk * l.on.1);
            if let Ok((mut t, _)) = all.get_mut(l.hips) { t.translation = to }
        }
        // Each bone points to the next point, from wherever the one before it has put it.
        for (a, b) in [(HIP, KNEE), (HIP + 1, KNEE + 1), (KNEE, FOOT), (KNEE + 1, FOOT + 1), (ARM, ELBOW), (ARM + 1, ELBOW + 1), (ELBOW, HAND), (ELBOW + 1, HAND + 1)] {
            let (now, next) = (stands(l.bones[a], &all, whole), stands(l.bones[b], &all, whole));
            let by = Quat::from_rotation_arc((next.translation - now.translation).normalize_or(Vec3::NEG_Y), (p[b] - p[a]).normalize_or(Vec3::NEG_Y));
            turn(l.bones[a], &mut all, whole, by * now.rotation);
        }
        let neck = stands(l.bones[NECK], &all, whole);
        let by = Quat::from_rotation_arc(trunk * Vec3::Y, (p[TOP] - p[NECK]).normalize_or(Vec3::Y));
        turn(l.bones[NECK], &mut all, whole, Quat::IDENTITY.slerp(by, 0.8) * neck.rotation);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn someone() -> [Vec3; ALL] {
        let v = |x: f32, y: f32, z: f32| Vec3::new(x, y, z);
        [v(-0.1, 0.9, 0.0), v(0.1, 0.9, 0.0), v(-0.1, 0.48, 0.03), v(0.1, 0.48, 0.03), v(-0.1, 0.08, 0.0), v(0.1, 0.08, 0.0), v(-0.2, 1.38, 0.0), v(0.2, 1.38, 0.0), v(-0.22, 1.1, -0.02), v(0.22, 1.1, -0.02), v(-0.22, 0.85, 0.0), v(0.22, 0.85, 0.0), v(0.0, 1.42, 0.0), v(0.0, 1.65, 0.0)]
    }
    #[test]
    fn one_falls_down_lies_on_the_floor_and_stays_as_long_as_one_was() {
        for push in [Vec3::new(0.0, 2.2, 3.4), Vec3::new(0.0, 2.2, -3.4), Vec3::new(3.4, 2.2, 0.0), Vec3::ZERO] {
            let mut d = Doll::new(someone(), push, 1.0);
            let floor = |from: Vec3, to: Vec3| (from.y > 0.0 && to.y <= 0.0).then(|| (from + (to - from) * (from.y / (from.y - to.y)), Vec3::Y));
            for _ in 0..360 { d.go(1.0 / 60.0, &floor) }
            assert!(d.at.iter().all(|p| p.y > 0.0 && p.y < 0.75), "{push}: {:?}", d.at.map(|p| p.y));
            assert!(d.at[NECK].y < 0.45, "{push}: it lies, {}", d.at[NECK].y);
            for (a, b, long) in &d.ties { let now = d.at[*a].distance(d.at[*b]); assert!((now - long).abs() < 0.05, "{push}: {a} to {b} is {now}, not {long}") }
            assert!(d.still > 0.2, "{push}: it comes to rest");
        }
    }
}
