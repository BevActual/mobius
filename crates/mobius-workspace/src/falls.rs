//! What falls in a 3D scene: where each thing is at every frame, worked out by Rapier (Apache-2.0). The window sends
//! the shapes in metres with z up; the same scene gives the same fall every time, on every computer.
use rapier3d_f64::parry::transformation::vhacd::VHACDParameters;
use rapier3d_f64::prelude::*;
use serde_json::{Value, json};
use std::time::{Duration, Instant};

const MAX_THINGS: usize = 2000;
const MAX_FRAMES: usize = 5000;
/// Most triangles a falling shape may have when it is taken apart into rounded lumps; past it, it falls as its hull.
const MAX_SPLIT: usize = 20_000;
/// Steps a second at least: thin things and quick ones do not slip through each other.
const STEPS: f64 = 240.0;
const LONGEST: Duration = Duration::from_secs(30);
const G: f64 = 9.81;

struct Ask<'a>(&'a Value);
impl Ask<'_> {
    fn num(&self, key: &str, usual: f64) -> f64 {
        self.0.get(key).and_then(Value::as_f64).filter(|x| x.is_finite()).unwrap_or(usual)
    }
    fn list(&self, key: &str) -> Vec<f64> {
        self.0.get(key).and_then(Value::as_array).map(|a| a.iter().map(|x| x.as_f64().filter(|x| x.is_finite()).unwrap_or(0.0)).collect()).unwrap_or_default()
    }
    fn vector(&self, key: &str) -> Vector {
        match self.list(key)[..] {
            [x, y, z] => Vector::new(x, y, z),
            _ => Vector::ZERO,
        }
    }
}

/// A place and a turn from seven numbers: x y z, then the turn as a quaternion x y z w.
fn pose(p: &[f64]) -> Pose {
    let [x, y, z, a, b, c, w] = p[..] else { return Pose::identity() };
    let turn = Rotation::from_xyzw(a, b, c, w);
    let turn = if turn.length_squared() > 1e-12 { turn.normalize() } else { Rotation::IDENTITY };
    Pose::from_parts(Vector::new(x, y, z), turn)
}

fn mesh(shape: &Ask, falls: bool) -> Option<SharedShape> {
    let corners: Vec<Vector> = shape.list("positions").as_chunks::<3>().0.iter().map(|&[x, y, z]| Vector::new(x, y, z)).collect();
    let known = |t: &[u32; 3]| t.iter().all(|&i| (i as usize) < corners.len());
    let triangles: Vec<[u32; 3]> = shape.list("indices").as_chunks::<3>().0.iter().map(|t| t.map(|i| i as u32)).filter(known).collect();
    if triangles.is_empty() {
        return None;
    }
    if !falls {
        return SharedShape::trimesh(corners, triangles).ok();
    }
    let hull = SharedShape::convex_hull(&corners)?;
    // How much of its hull it fills: a ring or a cup is taken apart, so that things go through it and into it.
    let inside: f64 = triangles.iter().map(|t| { let [a, b, c] = t.map(|i| corners[i as usize]); a.dot(b.cross(c)) / 6.0 }).sum();
    let full = hull.mass_properties(1.0).mass();
    if inside.abs() > full * 0.93 || triangles.len() > MAX_SPLIT {
        return Some(hull);
    }
    let split = VHACDParameters { concavity: 0.02, resolution: 48, ..VHACDParameters::default() };
    Some(SharedShape::convex_decomposition_with_params(&corners, &triangles, &split))
}

fn shape_of(shape: &Ask, falls: bool) -> Option<SharedShape> {
    let r = shape.num("r", 0.0);
    match shape.0.get("kind").and_then(Value::as_str)? {
        "ball" if r > 0.0 => Some(SharedShape::ball(r)),
        "box" => { let h = shape.vector("half").abs().max(Vector::splat(1e-4)); Some(SharedShape::cuboid(h.x, h.y, h.z)) }
        // Rapier's stands along y; the scene's along z.
        "cylinder" if r > 0.0 => Some(SharedShape::compound(vec![(Pose::rotation(Vector::X * std::f64::consts::FRAC_PI_2), SharedShape::cylinder(shape.num("half", r).max(1e-4), r))])),
        "capsule" if r > 0.0 => { let z = Vector::Z * shape.num("half", 0.0).max(1e-6); Some(SharedShape::capsule(-z, z, r)) }
        "mesh" => mesh(shape, falls),
        _ => None,
    }
}

/**
 * `{ fps, frames, floor?, things }` in, `{ paths }` out: for each thing that falls, in their order, seven numbers a
 * frame (x y z, and its turn as a quaternion). A thing is `{ shape, as: "falls" | "stays" | "moves", pose }`; one that
 * falls has `kg`, `bounce`, `grip` and `push` (metres a second), one that moves its `path`, seven numbers a frame.
 */
pub fn fall(ask: &Value) -> Result<Value, String> {
    let all = Ask(ask);
    let fps = all.num("fps", 24.0).clamp(1.0, 240.0);
    let frames = (all.num("frames", 1.0).max(1.0) as usize).min(MAX_FRAMES);
    let things = ask.get("things").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    if things.len() > MAX_THINGS {
        return Err(format!("Up to {MAX_THINGS} things can be in a scene where something falls."));
    }
    let began = Instant::now();
    let steps = (STEPS / fps).ceil().max(1.0) as usize;
    let mut world = PhysicsWorld::new();
    world.gravity = Vector::Z * -G;
    world.integration_parameters.dt = 1.0 / (fps * steps as f64);
    world.integration_parameters.num_solver_iterations = 8;
    // What falls says how it bounces and holds; what it lands on is plain.
    let built = |shape: SharedShape, grip: f64, bounce: f64| ColliderBuilder::new(shape).friction(grip).restitution(bounce).friction_combine_rule(CoefficientCombineRule::Min).restitution_combine_rule(CoefficientCombineRule::Max);
    if let Some(z) = ask.get("floor").and_then(Value::as_f64) {
        world.insert(RigidBodyBuilder::fixed().translation(Vector::Z * (z - 5.0)), built(SharedShape::cuboid(1e4, 1e4, 5.0), 1.0, 0.0));
    }
    let (mut falling, mut moving) = (Vec::new(), Vec::new());
    for thing in things {
        let thing = Ask(thing);
        let (falls, moves) = match thing.0.get("as").and_then(Value::as_str) { Some("falls") => (true, false), Some("moves") => (false, true), _ => (false, false) };
        let shape = thing.0.get("shape").and_then(|s| shape_of(&Ask(s), falls));
        let at = pose(&thing.list("pose"));
        if falls {
            let body = RigidBodyBuilder::dynamic().pose(at).linvel(thing.vector("push")).ccd_enabled(true).angular_damping(0.15);
            // A shape that cannot be made solid still falls, through everything.
            let handle = match shape {
                Some(shape) => world.insert(body, built(shape, thing.num("grip", 0.6).clamp(0.0, 2.0), thing.num("bounce", 0.3).clamp(0.0, 1.0)).mass(thing.num("kg", 1.0).clamp(1e-4, 1e9))).0,
                None => world.insert_body(body.additional_mass(1.0)),
            };
            falling.push(handle);
        } else if let Some(shape) = shape {
            let path = thing.list("path");
            let body = if moves && path.len() >= 7 { RigidBodyBuilder::kinematic_position_based().pose(pose(&path[..7])) } else { RigidBodyBuilder::fixed().pose(at) };
            let handle = world.insert(body, built(shape, 1.0, 0.0)).0;
            if moves && path.len() >= 7 {
                moving.push((handle, path));
            }
        }
        if began.elapsed() > LONGEST {
            return Err("These shapes are too fine to work out how they fall. Fewer triangles would do it.".into());
        }
    }
    let mut paths: Vec<Vec<f64>> = vec![Vec::with_capacity(frames * 7); falling.len()];
    for frame in 0..frames {
        for (path, &handle) in paths.iter_mut().zip(&falling) {
            let p = *world.bodies[handle].position();
            let (t, r) = (p.translation, p.rotation);
            path.extend([t.x, t.y, t.z, r.x, r.y, r.z, r.w].map(|v| (v * 1e6).round() / 1e6));
        }
        if frame + 1 == frames {
            break;
        }
        for step in 1..=steps {
            for (handle, path) in &moving {
                let last = path.len() / 7 - 1;
                let at = |f: usize| { let f = f.min(last) * 7; pose(&path[f..f + 7]) };
                world.bodies[*handle].set_next_kinematic_position(at(frame).lerp(&at(frame + 1), step as f64 / steps as f64));
            }
            world.step();
        }
        if began.elapsed() > LONGEST {
            return Err("Too much falls at once here to work out in good time. Fewer things, or fewer frames, would do it.".into());
        }
    }
    Ok(json!({ "paths": paths }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ball(z: f64, bounce: f64) -> Value {
        json!({ "as": "falls", "shape": { "kind": "ball", "r": 0.5 }, "pose": [0, 0, z, 0, 0, 0, 1], "kg": 2, "bounce": bounce, "grip": 0.6 })
    }
    fn paths(ask: &Value) -> Vec<Vec<f64>> {
        serde_json::from_value(fall(ask).expect("it falls")["paths"].clone()).expect("numbers")
    }
    fn height(path: &[f64]) -> Vec<f64> {
        path.chunks(7).map(|p| p[2]).collect()
    }

    #[test]
    fn a_ball_falls_as_one_does_and_a_bouncy_one_comes_back_up() {
        let ask = json!({ "fps": 24, "frames": 72, "floor": 0, "things": [ball(5.0, 0.0), { "as": "stays", "shape": { "kind": "box", "half": [0.1, 0.1, 0.1] }, "pose": [9, 9, 9, 0, 0, 0, 1] }] });
        let dead = height(&paths(&ask)[0]);
        // Half g t squared after half a second.
        assert!((dead[12] - (5.0 - 0.5 * G * 0.25)).abs() < 0.03, "{}", dead[12]);
        assert!((dead[71] - 0.5).abs() < 0.01);
        let mut lively = ask.clone();
        lively["things"][0] = ball(5.0, 0.8);
        let up = height(&paths(&lively)[0]);
        let most = up[24..].iter().copied().fold(0.0, f64::max);
        assert!((2.6..4.0).contains(&most), "{most}");
        // The same every time.
        assert_eq!(fall(&lively), fall(&lively));
    }

    #[test]
    fn a_tower_stands_until_it_is_hit() {
        let block = |k: usize| json!({ "as": "falls", "shape": { "kind": "box", "half": [0.2, 0.2, 0.2] }, "pose": [0, 0, 0.2 + 0.4 * k as f64, 0, 0, 0, 1], "kg": 4, "bounce": 0.3, "grip": 0.6 });
        let mut things: Vec<Value> = (0..8).map(block).collect();
        let alone = paths(&json!({ "fps": 24, "frames": 120, "floor": 0, "things": things }));
        for (k, p) in alone.iter().enumerate() {
            let end = &p[p.len() - 7..];
            assert!(end[0].abs() < 0.01 && (end[2] - (0.2 + 0.4 * k as f64)).abs() < 0.02, "{k}: {end:?}");
        }
        things.push(json!({ "as": "falls", "shape": { "kind": "ball", "r": 0.3 }, "pose": [-4, 0, 2.2, 0, 0, 0, 1], "kg": 45, "push": [9, 0, 0] }));
        let hit = paths(&json!({ "fps": 24, "frames": 120, "floor": 0, "things": things }));
        assert!(height(&hit[7]).last().is_some_and(|z| *z < 1.0));
    }

    #[test]
    fn what_follows_keys_pushes_and_a_ring_has_a_hole() {
        let pusher: Vec<f64> = (0..48).flat_map(|f| [-2.0 + f as f64 * 0.05, 0.0, 0.5, 0.0, 0.0, 0.0, 1.0]).collect();
        let made = paths(&json!({ "fps": 24, "frames": 48, "floor": 0, "things": [ball(0.5, 0.0), { "as": "moves", "shape": { "kind": "box", "half": [0.2, 1, 0.5] }, "path": pusher }] }));
        assert!(made[0][47 * 7] > 0.9, "{}", made[0][47 * 7]);

        // A ring of 24 by 12 round a post: it falls down over it rather than coming to rest on top.
        let (n, m, mut positions, mut indices) = (24u32, 12u32, Vec::new(), Vec::new());
        for i in 0..n {
            let a = f64::from(i) / f64::from(n) * std::f64::consts::TAU;
            for j in 0..m {
                let b = f64::from(j) / f64::from(m) * std::f64::consts::TAU;
                let r = 1.0 + 0.2 * b.cos();
                positions.extend([r * a.cos(), r * a.sin(), 0.2 * b.sin()]);
                let (p, q, u, v) = (i * m + j, (i + 1) % n * m + j, (i + 1) % n * m + (j + 1) % m, i * m + (j + 1) % m);
                indices.extend([p, q, u, p, u, v]);
            }
        }
        let ring = json!({ "as": "falls", "shape": { "kind": "mesh", "positions": positions, "indices": indices }, "pose": [0, 0, 3, 0, 0, 0, 1], "kg": 5 });
        let post = json!({ "as": "stays", "shape": { "kind": "cylinder", "half": 1.0, "r": 0.2 }, "pose": [0, 0, 1, 0, 0, 0, 1] });
        let made = paths(&json!({ "fps": 24, "frames": 72, "floor": 0, "things": [ring, post] }));
        assert!(height(&made[0]).last().is_some_and(|z| *z < 0.4), "{:?}", height(&made[0]).last());
    }
}
