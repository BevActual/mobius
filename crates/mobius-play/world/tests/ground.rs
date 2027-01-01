//! Ground that was shaped by hand: it is closed, one stands and walks on it, and it goes with its thing.
#![allow(clippy::expect_used)]

use glam::Vec3;
use play_world::bevy_ecs::prelude::*;
use play_world::ground::{Ground, Stroke};
use play_world::tri::{Tri, shape};
use play_world::{Held, Keys, Pack, Place, Player, Vector, begin, step};
use std::collections::HashMap;
use std::sync::Arc;

fn strokes(json: &str) -> Vec<Stroke> { serde_json::from_str(json).expect("strokes") }
fn files(ground: &str, more: &str) -> Held {
    let mut held = Held::default();
    for (path, text) in [("game.json", r#"{"version":1,"name":"Test","play":"me","start":[2,6,0.02]}"#.to_owned()), ("kinds/me.json", r#"{"version":1,"name":"Me"}"#.into()),
        ("kinds/floor.json", r##"{"version":1,"name":"Floor","look":{"objects":[{"name":"Top","kind":"cube","scale":[8,8,1],"at":[0,0,-1]}]},"body":{"as":"stays"}}"##.into()),
        ("squares/0_0.json", format!(r#"{{"version":1,"things":[{{"id":"floor","kind":"floor","at":[6,6,0]{more},"ground":{ground}}}]}}"#))] { held.0.insert(path.into(), text.into()); }
    held
}
/// Every edge belongs to two triangles that go along it opposite ways: nothing is torn.
fn closed(t: &Tri) -> bool {
    let key = |p: Vec3| [p.x, p.y, p.z].map(f32::to_bits);
    let mut edges: HashMap<([u32; 3], [u32; 3]), i32> = HashMap::new();
    for s in &t.sides { for (i, j) in [(0, 1), (1, 2), (2, 0)] {
        let (a, b) = (key(t.at[s[i] as usize]), key(t.at[s[j] as usize]));
        if a < b { *edges.entry((a, b)).or_default() += 1 } else { *edges.entry((b, a)).or_default() -= 1 }
    } }
    edges.values().all(|n| *n == 0)
}
fn holds(t: &Tri) -> f32 { t.sides.iter().map(|s| { let [a, b, c] = s.map(|i| t.at[i as usize]); a.dot(b.cross(c)) / 6.0 }).sum() }
fn high(w: &World, x: f64, y: f64) -> f64 {
    use play_world::physics::rapier::{QueryFilter, Ray};
    let (_, far) = w.resource::<play_world::Physics>().0.cast_ray(&Ray::new(Vector::new(x, y, 20.0), -Vector::Z), 40.0, true, QueryFilter::only_fixed()).expect("ground");
    20.0 - far
}
fn world(held: &Held) -> World {
    let mut w = World::new();
    begin(&mut w, Arc::new(Pack::read(held).expect("a good game"))).expect("it starts");
    step(&mut w);
    w
}

#[test]
fn it_is_bent_and_stays_whole() {
    let pack = Pack::read(&files("[]", "")).expect("a game");
    let kind = &pack.kinds[pack.kind("floor").expect("the floor")];
    let was = shape(&kind.look.objects[0]);
    for (ground, more) in [
        (r#"[{"do":"raise","along":[[0,0]],"wide":6,"by":2}]"#, Some(2.0 * std::f32::consts::PI * 9.0 / 3.0)),
        (r#"[{"do":"lower","along":[[-3,0],[3,0]],"wide":3,"by":1}]"#, None),
        // Right over its edge, deeper than it is, and smoothed.
        (r#"[{"do":"raise","along":[[7,0],[9,3]],"wide":5,"by":3},{"do":"lower","along":[[-8,-8]],"wide":9,"by":50},{"do":"smooth","along":[[7,0]],"wide":6},{"do":"path","along":[[0,0],[5,5]],"wide":1}]"#, None),
    ] {
        let g = Ground::of(kind, &strokes(ground));
        let now = g.shaped(&was);
        assert!(closed(&now), "torn: {ground}");
        assert!(now.sides.len() < 60_000, "{} triangles", now.sides.len());
        assert!(now.at.iter().all(|p| p.is_finite() && p.z > -2.001) && now.out.iter().all(|n| (n.length() - 1.0).abs() < 1e-3));
        // A hill holds what it should, but for what it takes along below it.
        if let Some(more) = more { let got = holds(&now) - holds(&was); assert!((got - more).abs() < more * 0.06, "{got} for {more}") } else { assert!(holds(&now) > 0.0) }
    }
}

#[test]
fn what_lies_on_it_lies_on_it() {
    let pack = Pack::read(&files("[]", "")).expect("a game");
    let kind = &pack.kinds[pack.kind("floor").expect("the floor")];
    let g = Ground::of(kind, &strokes(r#"[{"do":"raise","along":[[0,0]],"wide":8,"by":1},{"do":"path","along":[[-6,0],[6,0]],"wide":1},{"do":"grass","along":[[0,0]],"wide":1.5},{"do":"water","along":[[0,6]],"wide":3,"by":0.6}]"#));
    let now = g.shaped(&shape(&kind.look.objects[g.top]));
    let (path, much) = g.paths(&now);
    assert!(path.at.iter().zip(&much).any(|(p, m)| *m > 0.99 && (p.x + 3.0).abs() < 0.2) && !path.at.iter().zip(&much).any(|(p, m)| *m > 0.02 && p.truncate().length() < 0.4), "grass was sown over the path");
    assert!((path.at.iter().map(|p| p.z).fold(f32::MIN, f32::max) - 1.0).abs() < 0.25, "the path goes over the hill");
    let water = g.waters(&now);
    assert!(!water.sides.is_empty() && water.at.iter().all(|p| (p.z + 0.07).abs() < 1e-4));
    assert!(g.water(Vec3::new(0.0, 6.0, -0.5)).is_some() && g.water(Vec3::new(0.0, 0.0, 0.0)).is_none());
}

#[test]
fn one_walks_over_a_hill_and_stands_on_it() {
    let hill = r#"[{"do":"raise","along":[[0,0]],"wide":7.5,"by":1.2}]"#;
    let mut w = world(&files(hill, ""));
    assert!((high(&w, 6.0, 6.0) - 1.2).abs() < 0.02 && high(&w, 13.0, 6.0).abs() < 0.01);
    *w.resource_mut::<Keys>() = Keys { go: [1.0, 0.0], ..Keys::default() };
    let mut top = 0.0f64;
    for _ in 0..240 {
        step(&mut w);
        let (at, p) = w.query::<(&Place, &Player)>().single(&w).map(|(a, p)| (a.at, p.grounded)).expect("you");
        if at.x < 13.5 { top = top.max(at.z); let ground = high(&w, at.x, at.y); assert!(at.z > ground - 0.05 && at.z < ground + 0.3, "{at:?} over {ground}, on it: {p}") }
    }
    assert!((top - 1.2).abs() < 0.08, "it came to {top}");
    // Turned and twice as large, the hill is where it goes with it.
    let w = world(&files(r#"[{"do":"raise","along":[[3,0]],"wide":3,"by":1}]"#, r#","turn":[0,0,90],"size":2"#));
    assert!((high(&w, 6.0, 12.0) - 2.0).abs() < 0.05, "{}", high(&w, 6.0, 12.0));
}

#[test]
fn what_cannot_be_is_said() {
    let why = |ground: &str| Pack::read(&files(ground, "")).expect_err("not a game");
    assert!(why(r#"[{"do":"raise","along":[[0,0]]},{"do":"path","along":[]}]"#).contains("number 2"));
    assert!(why(r#"[{"do":"dig","along":[[0,0]]}]"#).contains("dig"));
    assert!(Pack::read(&files("[]", r#","travels":{"by":[1,0,0],"seconds":2}"#)).is_ok());
    assert!(Pack::read(&files(r#"[{"do":"raise","along":[[0,0]]}]"#, r#","travels":{"by":[1,0,0],"seconds":2}"#)).expect_err("it travels").contains("stays where it is"));
}

/// A stroke somewhere else leaves every hill as it was, to less than a hair.
#[test]
fn one_more_stroke_leaves_the_others_as_they_are() {
    let pack = Pack::read(&files("[]", "")).expect("a good game");
    let kind = &pack.kinds[pack.kind("floor").expect("a floor")];
    let hill = r#"{"do":"raise","along":[[1.26,-1.63]],"wide":2,"by":1.08}"#;
    let of = |more: &str| Ground::of(kind, &strokes(&format!("[{hill}{more}]")));
    let (one, two) = (of(""), of(r#",{"do":"path","along":[[-2.81,-1.19],[-1.07,1.37]],"wide":2},{"do":"raise","along":[[-5.3,5.17]],"wide":3.3}"#));
    for n in 0..200 {
        let (x, y) = (0.2 + f64::from(n % 20) * 0.11, -2.7 + f64::from(n / 20) * 0.21);
        assert!((one.up(x, y) - two.up(x, y)).abs() < 1e-5, "{x} {y}: {} and {}", one.up(x, y), two.up(x, y));
    }
}
