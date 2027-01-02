//! What hangs on someone goes after them: long hair swings out when they turn, falls back when they stop, and lies on their
//! shoulders, not in them, and a skirt swings round the legs and is pushed out by them. What hangs is hung on bones of its own,
//! three below each other in twelve columns round the head or the hips, each a small weight on a spring; the corners between go
//! with the nearest. So everything that is drawn by bones draws it.
use crate::alive::{Bones, Every, stands};
use crate::flesh::Strands;
use bevy::gltf::GltfMaterialName;
use bevy::mesh::VertexAttributeValues;
use bevy::mesh::skinning::{SkinnedMesh, SkinnedMeshInverseBindposes};
use bevy::prelude::*;
use play_world::{Player, Playing, Thing};
use std::collections::HashMap;
use std::f32::consts::TAU;

const COLUMNS: usize = 12;
const LOW: usize = 3;
/// How far below the crown hair is free of the head, and how much has to hang there to swing, in metres.
const FREE: f32 = 0.14;
const HANGS: f32 = 0.1;
/// How quick each of the three is drawn to where it hangs, from the top down, and how soon it comes to rest.
const QUICK: [f32; LOW] = [17.0, 12.0, 9.0];
const RESTS: f32 = 0.35;
/// How loose it is unless someone's own look says, and the widest it swings out from where it hangs (cosine).
const SWAYS: f32 = 0.5;
const WIDEST: f32 = 0.62;
/// How much of a skirt goes over from the hips to what hangs, in metres, and the most and least it is off a leg.
const OVER: f32 = 0.1;
/// How much cloth keeps from folding.
const FOLDS: f32 = 0.35;
/// How soon a skirt comes to rest, and how much of what one column does those beside it do too, in a second.
const RESTS_CLOTH: f32 = 0.75;
const BESIDE: f32 = 14.0;
const OFF: (f32, f32) = (0.045, 0.1);
/// What is worn that hangs round the legs, by its name.
const SKIRTS: [&str; 5] = ["skirt", "gown", "robe", "kilt", "dress"];
/// The longest step that is taken at once.
const STEP: f32 = 1.0 / 120.0;

/// Where what hangs is at rest, as the bone it is on has it: each column from where it is held down to its tip.
#[derive(Clone, Debug)]
struct Shape { top: f32, low: f32, middle: Vec2, columns: [[Vec3; LOW + 1]; COLUMNS] }

fn round_(v: Vec3, middle: Vec2) -> f32 { ((v.x - middle.x).atan2(v.z - middle.y) + TAU).rem_euclid(TAU) / TAU * COLUMNS as f32 }

impl Shape {
    /// From all the corners of what is on a head; none where nothing hangs.
    fn of(all: &[Vec3]) -> Option<Shape> {
        let (mut least, mut most) = (Vec3::MAX, Vec3::MIN);
        for v in all { (least, most) = (least.min(*v), most.max(*v)) }
        Shape::below(all, most.y - FREE, least.y, f32::MAX)
    }
    /// What hangs from `top` down to `low`, round the middle of what is within `near` above it.
    fn below(all: &[Vec3], top: f32, low: f32, near: f32) -> Option<Shape> {
        if all.is_empty() || top - low < HANGS { return None }
        let crown = all.iter().filter(|v| v.y > top && v.y < top + near).fold((Vec3::MAX, Vec3::MIN), |(a, b), v| (a.min(*v), b.max(*v)));
        let middle = Vec2::new(crown.0.x + crown.1.x, crown.0.z + crown.1.z) / 2.0;
        // How far out it is, for each column at each height: what none is at goes by what is beside it.
        let mut out = [[(0.0f32, 0.0f32); LOW + 1]; COLUMNS];
        for v in all.iter().filter(|v| v.y < top + 0.02) {
            let (c, k) = (round_(*v, middle).round() as usize % COLUMNS, ((top - v.y) / (top - low) * LOW as f32).round().clamp(0.0, LOW as f32) as usize);
            out[c][k].0 += Vec2::new(v.x, v.z).distance(middle); out[c][k].1 += 1.0;
        }
        let usual = { let (sum, n) = out.iter().flatten().fold((0.0, 0.0), |a, b| (a.0 + b.0, a.1 + b.1)); sum / f32::max(n, 1.0) };
        let far = |c: usize, k: usize| { let (sum, n) = out[c][k]; if n > 8.0 { sum / n } else { usual } };
        let columns = std::array::from_fn(|c| { let (s, o) = (c as f32 / COLUMNS as f32 * TAU).sin_cos(); std::array::from_fn(|k| { let r = far(c, k); Vec3::new(middle.x + s * r, top - (top - low) * k as f32 / LOW as f32, middle.y + o * r) }) });
        Some(Shape { top, low, middle, columns })
    }
    /// Its bones at rest: what it all is on, then each column's from the top down.
    fn rest(&self) -> Vec<Transform> { std::iter::once(Transform::IDENTITY).chain(self.columns.iter().flat_map(|c| c[1..].iter().map(|v| Transform::from_translation(*v)))).collect() }
    /// The bones a corner goes with, the first being what it all is on, and how much with each.
    fn holds(&self, v: Vec3) -> ([u16; 4], [f32; 4]) {
        let down = ((self.top - v.y) / (self.top - self.low) * LOW as f32).clamp(0.0, LOW as f32);
        if down <= 0.0 { return ([0; 4], [1.0, 0.0, 0.0, 0.0]) }
        let round = round_(v, self.middle);
        let (c, k) = (round as usize % COLUMNS, (down as usize).min(LOW - 1));
        let (side, deep) = (round.fract(), down - k as f32);
        let bone = |c: usize, k: usize| if k == 0 { 0 } else { (1 + (c % COLUMNS) * LOW + k - 1) as u16 };
        ([bone(c, k), bone(c + 1, k), bone(c, k + 1), bone(c + 1, k + 1)], [(1.0 - side) * (1.0 - deep), side * (1.0 - deep), (1.0 - side) * deep, side * deep])
    }
}

/// The legs a skirt is round: their bones, where on them each of the three heights is (which half, and how far down it), and how
/// far the skirt is off them there, by column.
struct Legs { bones: [[Entity; 3]; 2], at: [(usize, f32); LOW], off: [[f32; LOW]; COLUMNS] }
impl Legs {
    /// From where the legs are at rest, as the hips have them.
    fn round(shape: &Shape, bones: [[Entity; 3]; 2], rest: [[Vec3; 3]; 2]) -> Legs {
        let [hip, knee, foot] = rest[0];
        let at = std::array::from_fn(|k| { let y = shape.columns[0][k + 1].y; if y > knee.y { (0, ((hip.y - y) / (hip.y - knee.y)).clamp(0.0, 1.0)) } else { (1, ((knee.y - y) / (knee.y - foot.y)).clamp(0.0, 1.0)) } });
        let off = std::array::from_fn(|c| std::array::from_fn(|k| { let out = outward(c); (shape.columns[c][k + 1].dot(out) - farthest(&rest, at[k], out)).clamp(OFF.0, OFF.1) }));
        Legs { bones, at, off }
    }
}
/// The way a column is from the middle, as what it hangs on has it.
fn outward(c: usize) -> Vec3 { let (s, o) = (c as f32 / COLUMNS as f32 * TAU).sin_cos(); Vec3::new(s, 0.0, o) }
/// How far that way the legs go at a height of theirs: cloth round both is over them as a band is, straight from one to the other.
fn farthest(legs: &[[Vec3; 3]; 2], (half, t): (usize, f32), out: Vec3) -> f32 { legs.iter().map(|l| l[half].lerp(l[half + 1], t).dot(out)).fold(f32::MIN, f32::max) }

/// The same for whatever of them is as high as `y` now, give or take `near`: a foot lifted behind is where a shin was.
fn level_with(legs: &[[Vec3; 3]; 2], y: f32, near: f32, out: Vec3) -> f32 {
    let mut far = f32::MIN;
    for [hip, knee, foot] in legs {
        // The heel goes on past the ankle.
        for (a, b) in [(*hip, *knee), (*knee, *foot + (*foot - *knee).normalize_or_zero() * near * 0.8)] {
            let deep = b.y - a.y;
            let (from, to) = if deep.abs() < 1e-4 { if (a.y - y).abs() < near { (0.0, 1.0) } else { continue } } else { let (m, n) = ((y - near - a.y) / deep, (y + near - a.y) / deep); (m.min(n).max(0.0), m.max(n).min(1.0)) };
            if from <= to { far = far.max(a.lerp(b, from).dot(out)).max(a.lerp(b, to).dot(out)) }
        }
    }
    far
}

/// What hangs on a bone: its own bones, where each was, and how fast it went, as the picture has them.
#[derive(Component)]
struct Hangs { whose: Entity, /** The bone. */ on: Entity, legs: Option<Legs>, shape: Shape, bones: Vec<Entity>, at: Vec<(Vec3, Vec3)>, /** Where each was to hang a moment ago. */ was: Vec<Vec3> }

/// Hair and skirts that were hung already, by the meshes it was: for the next who has the same.
#[derive(Resource, Default)]
struct Hung(HashMap<AssetId<Mesh>, Handle<Mesh>>);

pub fn plugin(app: &mut App) { app.init_resource::<Hung>().add_systems(Update, (hang, skirts)).add_systems(PostUpdate, swing.after(crate::alive::live).before(TransformSystems::Propagate)); }

fn corners(mesh: &Mesh) -> &[[f32; 3]] { match mesh.attribute(Mesh::ATTRIBUTE_POSITION) { Some(VertexAttributeValues::Float32x3(v)) => v, _ => &[] } }

fn hang(mut commands: Commands, mut hung: ResMut<Hung>, mut meshes: ResMut<Assets<Mesh>>, mut poses: ResMut<Assets<SkinnedMeshInverseBindposes>>, new: Query<(Entity, &Mesh3d, &Transform, &ChildOf), Added<Strands>>, on: Query<&ChildOf>, bodies: Query<(), With<Bones>>) {
    let mut heads: HashMap<Entity, Vec<(Entity, &Mesh3d, &Transform)>> = HashMap::new();
    for (e, mesh, at, head) in &new { heads.entry(head.0).or_default().push((e, mesh, at)) }
    for (head, all) in heads {
        // Brows and lashes hang nowhere, and a tree's leaves have nobody's shoulders under them.
        let Some(whose) = on.iter_ancestors(head).find(|e| bodies.contains(*e)) else { continue };
        // Only where up is up as it was made: a bone that lies another way at rest would have it hang sideways.
        if all.iter().any(|(_, _, at)| at.rotation.angle_between(Quat::IDENTITY) > 0.1) { continue }
        let every: Vec<Vec3> = all.iter().filter_map(|(_, m, at)| Some((meshes.get(&m.0)?, at))).flat_map(|(m, at)| corners(m).iter().map(|v| at.transform_point((*v).into()))).collect();
        let Some(shape) = Shape::of(&every) else { continue };
        let rest: Vec<Transform> = shape.rest();
        let bones: Vec<Entity> = rest.iter().map(|t| commands.spawn((*t, Visibility::Inherited, ChildOf(head))).id()).collect();
        for (e, mesh, at) in all {
            let id = mesh.id();
            let made = match hung.0.get(&id) {
                Some(had) => had.clone(),
                None => {
                    let Some(mut made) = meshes.get(&mesh.0).cloned() else { continue };
                    let (with, much): (Vec<_>, Vec<_>) = corners(&made).iter().map(|v| shape.holds(at.transform_point((*v).into()))).unzip();
                    made.insert_attribute(Mesh::ATTRIBUTE_JOINT_INDEX, VertexAttributeValues::Uint16x4(with));
                    made.insert_attribute(Mesh::ATTRIBUTE_JOINT_WEIGHT, much);
                    let made = meshes.add(made);
                    hung.0.insert(id, made.clone());
                    made
                }
            };
            let binds: Vec<Mat4> = rest.iter().map(|t| t.to_matrix().inverse() * at.to_matrix()).collect();
            commands.entity(e).insert((Mesh3d(made), SkinnedMesh { inverse_bindposes: poses.add(SkinnedMeshInverseBindposes::from(binds)), joints: bones.clone() }));
        }
        commands.entity(bones[0]).insert(Hangs { whose, on: head, legs: None, at: Vec::new(), was: Vec::new(), shape, bones });
    }
}

/// A skirt goes with the hips down to the legs, and from there hangs on bones of its own.
fn skirts(mut commands: Commands, mut hung: ResMut<Hung>, mut meshes: ResMut<Assets<Mesh>>, mut poses: ResMut<Assets<SkinnedMeshInverseBindposes>>, new: Query<(Entity, &Mesh3d, &SkinnedMesh, &GltfMaterialName), Added<GltfMaterialName>>, on: Query<&ChildOf>, bodies: Query<&Bones>) {
    for (e, mesh, skin, name) in &new {
        let name = name.0.to_lowercase();
        if name.contains("shoe") || !SKIRTS.iter().any(|s| name.contains(s)) { continue }
        let Some((whose, bones)) = on.iter_ancestors(e).find_map(|e| Some((e, bodies.get(e).ok()?))) else { continue };
        let (Some((hips, legs)), Some(binds), Some(had)) = (bones.below(), poses.get(&skin.inverse_bindposes).map(|b| b.to_vec()), meshes.get(&mesh.0)) else { continue };
        let joint = |e: Entity| skin.joints.iter().position(|j| *j == e).filter(|n| *n < binds.len());
        let (Some(hip), [Some(a), Some(b)]) = (joint(hips), legs.map(|l| { let [x, y, z] = l.map(joint); Some([x?, y?, z?]) })) else { continue };
        let held = binds[hip];
        if Transform::from_matrix(held).rotation.angle_between(Quat::IDENTITY) > 0.1 { continue }
        let rest = [a, b].map(|l| l.map(|n| held.transform_point3(binds[n].inverse().w_axis.truncate())));
        let (Some(VertexAttributeValues::Uint16x4(with)), Some(VertexAttributeValues::Float32x4(much))) = (had.attribute(Mesh::ATTRIBUTE_JOINT_INDEX), had.attribute(Mesh::ATTRIBUTE_JOINT_WEIGHT)) else { continue };
        // A sleeve may come down as far as the hips: only what goes with the hips and the legs is the skirt.
        let low = |n: u16| n as usize == hip || a.contains(&(n as usize)) || b.contains(&(n as usize));
        let all: Vec<Vec3> = corners(had).iter().map(|v| held.transform_point3((*v).into())).collect();
        let skirt: Vec<bool> = with.iter().zip(much).map(|(w, m)| w.iter().zip(m).filter(|(w, _)| low(**w)).map(|(_, m)| m).sum::<f32>() > 0.5).collect();
        let only: Vec<Vec3> = all.iter().zip(&skirt).filter(|(_, s)| **s).map(|(v, _)| *v).collect();
        let Some(shape) = Shape::below(&only, (rest[0][0].y + rest[1][0].y) / 2.0, only.iter().fold(f32::MAX, |l, v| l.min(v.y)), 0.1) else { continue };
        let first = skin.joints.len().min(binds.len());
        let made = match hung.0.get(&mesh.id()) {
            Some(had) => had.clone(),
            None => {
                let (with, much): (Vec<[u16; 4]>, Vec<[f32; 4]>) = all.iter().zip(&skirt).zip(with.iter().zip(much)).map(|((v, s), (w, m))| {
                    let over = if *s { ((shape.top - v.y) / OVER).clamp(0.0, 1.0) } else { 0.0 };
                    if over <= 0.0 { return (*w, *m) }
                    let (own, part) = shape.holds(*v);
                    let mut all: Vec<(u16, f32)> = w.iter().zip(m).map(|(w, m)| (*w, m * (1.0 - over))).chain(own.iter().zip(part).map(|(n, m)| (first as u16 + n, m * over))).collect();
                    all.sort_by(|a, b| b.1.total_cmp(&a.1));
                    let whole: f32 = all[..4].iter().map(|a| a.1).sum();
                    (std::array::from_fn(|n| all[n].0), std::array::from_fn(|n| all[n].1 / whole))
                }).unzip();
                let mut made = had.clone();
                made.insert_attribute(Mesh::ATTRIBUTE_JOINT_INDEX, VertexAttributeValues::Uint16x4(with));
                made.insert_attribute(Mesh::ATTRIBUTE_JOINT_WEIGHT, much);
                let made = meshes.add(made);
                hung.0.insert(mesh.id(), made.clone());
                made
            }
        };
        let own = shape.rest();
        let bones: Vec<Entity> = own.iter().map(|t| commands.spawn((*t, Visibility::Inherited, ChildOf(hips))).id()).collect();
        let binds: Vec<Mat4> = binds[..first].iter().copied().chain(own.iter().map(|t| t.to_matrix().inverse() * held)).collect();
        let joints = skin.joints[..first].iter().chain(&bones).copied().collect();
        commands.entity(e).insert((Mesh3d(made), SkinnedMesh { inverse_bindposes: poses.add(SkinnedMeshInverseBindposes::from(binds)), joints }));
        commands.entity(bones[0]).insert(Hangs { whose, on: hips, legs: Some(Legs::round(&shape, legs, rest)), at: Vec::new(), was: Vec::new(), shape, bones });
    }
}

/// Out of a round stick between two places, when it is in it.
fn out_of(p: Vec3, a: Vec3, b: Vec3, wide: f32) -> Vec3 {
    let along = b - a;
    let near = a + along * ((p - a).dot(along) / along.length_squared().max(1e-9)).clamp(0.0, 1.0);
    let off = p - near;
    if off.length_squared() >= wide * wide { p } else { near + off.normalize_or(Vec3::Y) * wide }
}

fn swing(time: Res<Time>, playing: Res<Playing>, mut all: Every, mut hangs: Query<&mut Hangs>, bodies: Query<(&Bones, &Transform)>, who: Query<(Option<&Player>, Option<&Thing>)>) {
    let dt = time.delta_secs().min(0.05);
    if dt <= 0.0 { return }
    for mut h in &mut hangs {
        let h = &mut *h;
        let Ok((bones, held)) = bodies.get(h.whose) else { continue };
        let Ok((root, _)) = all.get(bones.whose) else { continue };
        let body = (h.whose, *root * *held);
        let size = body.1.scale.x.max(1e-3);
        let now = stands(h.on, &all, body);
        let look = who.get(bones.whose).ok().and_then(|(p, t)| if p.is_some() { playing.0.kind(&playing.0.game.play) } else { t.map(|t| t.kind) }).map(|k| &playing.0.kinds[k].look);
        let stiff = look.is_none_or(|l| l.stiff);
        // How much of what they do it does at once, and how much quicker or slower than usual it is.
        let loose = look.and_then(|l| l.sways).map_or(SWAYS, |s| s as f32);
        let (goes, hold) = (1.0 - 0.76 * loose, 1.4 - 0.8 * loose);
        // Where each hangs: as the head has it at the top, and straight down, whichever way the head is bent, at the tip.
        let level = { let ahead = now.rotation * Vec3::Z; Quat::from_rotation_y(ahead.x.atan2(ahead.z)) };
        let to = |c: usize, k: usize| {
            let (top, v) = (h.shape.columns[c][0], h.shape.columns[c][k]);
            let (fixed, free) = (now.transform_point(v), now.transform_point(top) + level * (v - top) * size);
            fixed.lerp(free, 0.75 * k as f32 / LOW as f32)
        };
        let hangs: Vec<Vec3> = (0..COLUMNS).flat_map(|c| (1..=LOW).map(move |k| (c, k))).map(|(c, k)| to(c, k)).collect();
        let jumped = h.was.first().is_none_or(|w| w.distance(hangs[0]) > 0.8 * size);
        if jumped || stiff { h.at = hangs.iter().map(|v| (*v, Vec3::ZERO)).collect() }
        else { for ((at, now), was) in h.at.iter_mut().zip(&hangs).zip(&h.was) { at.0 += (*now - *was) * goes } }
        let legs = h.legs.as_ref().map(|l| (l, l.bones.map(|b| b.map(|e| stands(e, &all, body).translation))));
        let shoulders = bones.shoulders().filter(|_| legs.is_none()).map(|s| s.map(|e| stands(e, &all, body).translation));
        if !stiff && !jumped {
            let steps = (dt / STEP).ceil().max(1.0);
            let step = dt / steps;
            let rests = if legs.is_some() { RESTS_CLOTH } else { RESTS };
            for _ in 0..steps as usize {
                // Cloth is one piece: no column goes far without those beside it.
                if legs.is_some() {
                    let off: Vec<Vec3> = h.at.iter().zip(&hangs).map(|(a, b)| a.0 - *b).collect();
                    for (n, at) in h.at.iter_mut().enumerate() { let (around, one) = (COLUMNS * LOW, LOW); at.0 += ((off[(n + one) % around] + off[(n + around - one) % around]) / 2.0 - off[n]) * (BESIDE * step).min(0.5) }
                }
                for c in 0..COLUMNS {
                    let mut above = now.transform_point(h.shape.columns[c][0]);
                    let mut way = Vec3::ZERO;
                    for k in 1..=LOW {
                        let (at, fast) = &mut h.at[c * LOW + k - 1];
                        let quick = QUICK[k - 1] * hold;
                        let mut down = hangs[c * LOW + k - 1];
                        let long = h.shape.columns[c][k].distance(h.shape.columns[c][k - 1]) * size;
                        // Cloth does not fold sharply: what is under a knee goes on the way it came.
                        if legs.is_some() && k > 1 { down = down.lerp(above + way * long, FOLDS) }
                        *fast += ((down - *at) * quick * quick - *fast * 2.0 * rests * quick) * step;
                        let mut next = *at + *fast * step;
                        // No wider than it goes: what is left over of the way is taken back.
                        let (hung, goes) = ((down - if k == 1 { above } else { hangs[c * LOW + k - 2] }).normalize_or(Vec3::NEG_Y), (next - above).normalize_or(Vec3::NEG_Y));
                        if goes.dot(hung) < WIDEST { next = above + (hung * WIDEST + goes.reject_from_normalized(hung).normalize_or_zero() * (1.0 - WIDEST * WIDEST).sqrt()) }
                        next = above + (next - above).normalize_or(Vec3::NEG_Y) * long;
                        if let Some([l, r]) = shoulders {
                            let middle = (l + r) / 2.0;
                            next = out_of(next, l.lerp(middle, 0.1), r.lerp(middle, 0.1), 0.055 * size);
                            next = out_of(next, middle - Vec3::Y * 0.25 * size, middle, 0.1 * size);
                        }
                        if let Some((l, stand)) = &legs {
                            // Over both legs, and as long as it was: pushed out, it comes up.
                            let (out, free) = (level * outward(c), next);
                            for _ in 0..3 {
                                next += out * (farthest(stand, l.at[k - 1], out).max(level_with(stand, next.y, 0.1 * size, out)) + l.off[c][k - 1] * size - next.dot(out)).max(0.0);
                                next = above + (next - above).normalize_or(Vec3::NEG_Y) * long;
                            }
                            // What a leg does to it is not a throw.
                            *at += next - free;
                        } else { next = out_of(next, now.translation, middle_of(&now, &h.shape), 0.07 * size) }
                        *fast = ((next - *at) / step).clamp_length_max(12.0 * size);
                        *at = next;
                        way = (next - above).normalize_or(Vec3::NEG_Y);
                        above = next;
                    }
                }
            }
        }
        h.was = hangs;
        let back = now.compute_affine().inverse();
        for c in 0..COLUMNS {
            let mut above = h.shape.columns[c][0];
            for k in 1..=LOW {
                let at = back.transform_point3(h.at[c * LOW + k - 1].0);
                let rest = h.shape.columns[c][k] - h.shape.columns[c][k - 1];
                if let Ok((mut t, _)) = all.get_mut(h.bones[1 + c * LOW + k - 1]) { *t = Transform { translation: at, rotation: Quat::from_rotation_arc(rest.normalize_or(Vec3::NEG_Y), (at - above).normalize_or(Vec3::NEG_Y)), scale: Vec3::ONE } }
                above = at;
            }
        }
    }
}
/// The middle of the head, over the bone it is on.
fn middle_of(now: &Transform, shape: &Shape) -> Vec3 { now.transform_point(Vec3::new(shape.middle.x, shape.top + 0.02, shape.middle.y)) }

#[cfg(test)]
mod tests {
    use super::*;

    /// A head of hair: a cap, and what hangs from it at the back and the sides.
    fn hair(long: f32) -> Vec<Vec3> {
        (0..4000).map(|i| { let (a, t) = (i as f32 * 2.4 % TAU, i as f32 / 4000.0); let y = 0.25 - t * long; let r = 0.1 * ((0.25 - y) / 0.12).min(1.0).sqrt(); Vec3::new(a.sin() * r, y, a.cos() * r + 0.03) }).collect()
    }

    #[test]
    fn only_long_hair_hangs() {
        assert!(Shape::of(&hair(0.18)).is_none());
        let s = Shape::of(&hair(0.45)).expect("it hangs");
        assert!((s.middle - Vec2::new(0.0, 0.03)).length() < 0.01 && (s.columns[0][LOW].y + 0.2).abs() < 0.01, "{s:?}");
        // All of a column hangs under its top.
        for c in s.columns { assert!(c.windows(2).all(|w| w[1].y < w[0].y && Vec2::new(w[0].x - w[1].x, w[0].z - w[1].z).length() < 0.03)) }
    }
    #[test]
    fn every_corner_is_held_wholly() {
        let all = hair(0.45);
        let s = Shape::of(&all).expect("it hangs");
        for v in &all {
            let (with, much) = s.holds(*v);
            assert!((much.iter().sum::<f32>() - 1.0).abs() < 1e-4 && with.iter().all(|b| (*b as usize) < 1 + COLUMNS * LOW), "{v} {with:?} {much:?}");
            if v.y > s.top { assert_eq!(much[0], 1.0) }
            // At rest it is where it was: what holds it is there too, taken together.
            if v.y < s.low + 1e-3 { assert!(with[2] != 0) }
        }
    }
    #[test]
    fn a_skirt_is_round_both_legs_and_a_lifted_foot() {
        let leg = |x: f32| [Vec3::new(x, 0.9, 0.0), Vec3::new(x, 0.5, 0.0), Vec3::new(x, 0.1, 0.0)];
        let skirt: Vec<Vec3> = (0..4000).map(|i| { let (a, t) = (i as f32 * 2.4 % TAU, i as f32 / 4000.0); let r = 0.15 + 0.15 * t; Vec3::new(a.sin() * r, 1.0 - t * 0.8, a.cos() * r) }).collect();
        let s = Shape::below(&skirt, 0.9, 0.2, 0.1).expect("it hangs");
        let e = Entity::PLACEHOLDER;
        let l = Legs::round(&s, [[e; 3]; 2], [leg(-0.1), leg(0.1)]);
        assert!(l.at[0].0 == 0 && l.at[LOW - 1].0 == 1 && l.off.iter().flatten().all(|o| (OFF.0..=OFF.1).contains(o)), "{:?} {:?}", l.at, l.off);
        let mut up = [leg(-0.1), leg(0.1)];
        assert!((level_with(&up, 0.5, 0.1, Vec3::X) - 0.1).abs() < 1e-5);
        up[1][2] = Vec3::new(0.1, 0.5, -0.4);
        assert!(level_with(&up, 0.5, 0.1, Vec3::NEG_Z) > 0.4 && level_with(&up, 0.8, 0.1, Vec3::NEG_Z) < 1e-5);
    }
    #[test]
    fn nothing_hangs_in_a_shoulder() {
        let p = out_of(Vec3::new(0.05, 0.01, 0.0), Vec3::new(-0.2, 0.0, 0.0), Vec3::new(0.2, 0.0, 0.0), 0.055);
        assert!((p - Vec3::new(0.05, 0.055, 0.0)).length() < 1e-5);
        assert_eq!(out_of(Vec3::Y, Vec3::ZERO, Vec3::X, 0.1), Vec3::Y);
    }
}
