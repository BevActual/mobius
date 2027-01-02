//! Hinges, ropes and things fixed to each other.
#![allow(clippy::expect_used)]

use play_world::bevy_ecs::prelude::*;
use play_world::{Happened, Held, Keys, Pack, Place, Player, Thing, Vector, back, begin, change, held, step};
use std::sync::Arc;

const FLOOR: &str = r##"{"version":1,"name":"Floor","look":{"objects":[{"kind":"cube","scale":[30,30,0.5],"at":[0,0,-0.5]}]},"body":{"as":"stays"}}"##;
const DOOR: &str = r##"{"version":1,"name":"Door","look":{"objects":[{"kind":"cube","scale":[0.05,0.6,1.1],"at":[0,0,1.1]}]},"body":{"as":"stays","kg":25}}"##;
const POST: &str = r##"{"version":1,"name":"Post","look":{"objects":[{"kind":"cube","scale":[0.15,0.15,1.2],"at":[0,0,1.2]}]},"body":{"as":"stays"}}"##;
const BALL: &str = r##"{"version":1,"name":"Ball","look":{"objects":[{"kind":"sphere","scale":[0.5,0.5,0.5],"at":[0,0,0.5]}]},"body":{"as":"stays","kg":120}}"##;
const BEAM: &str = r##"{"version":1,"name":"Beam","look":{"objects":[{"kind":"cube","scale":[0.2,2,0.2]}]},"body":{"as":"stays"}}"##;
const PLANK: &str = r##"{"version":1,"name":"Plank","look":{"objects":[{"kind":"cube","scale":[2.5,0.5,0.06]}]},"body":{"as":"stays","kg":30}}"##;
const COIN: &str = r##"{"version":1,"name":"Coin","look":{"objects":[{"kind":"sphere","scale":[0.3,0.3,0.3]}]},"body":{"as":"nothing","near":0.8}}"##;

fn files(things: &str, rules: &str) -> Held {
    let mut held = Held::default();
    let square = format!(r#"{{"version":1,"things":[{{"id":"floor","kind":"floor","at":[32,32,0]}},{things}]}}"#);
    let rules = format!(r#"{{"version":1,"rules":[{rules}]}}"#);
    for (path, text) in [("kinds/me.json", r#"{"version":1,"name":"Me"}"#), ("game.json", r#"{"version":1,"name":"Test","play":"me","start":[30,32,0.02]}"#), ("kinds/floor.json", FLOOR), ("kinds/door.json", DOOR), ("kinds/post.json", POST), ("kinds/ball.json", BALL), ("kinds/beam.json", BEAM), ("kinds/plank.json", PLANK), ("kinds/coin.json", COIN), ("squares/0_0.json", &square), ("rules.json", &rules)] { held.0.insert(path.to_owned(), text.as_bytes().to_vec()); }
    held
}
fn world(things: &str, rules: &str) -> World { let mut w = World::new(); w.insert_resource(back::Past::default()); begin(&mut w, Arc::new(Pack::read(&files(things, rules)).expect("a good game"))).expect("it starts"); w }
fn run(w: &mut World, seconds: f64, go: [f64; 2]) { *w.resource_mut::<Keys>() = Keys { go, ..Keys::default() }; for _ in 0..(seconds * 60.0).round() as usize { let n = w.resource::<Happened>().0.len(); step(w); back::remember(w, n) } }
fn me(w: &mut World) -> Vector { w.query_filtered::<&Place, With<Player>>().single(w).expect("one player").at }
fn at(w: &mut World, id: &str) -> Place { w.query::<(&Place, &Thing)>().iter(w).find(|(_, t)| &*t.id == id).map(|(p, _)| *p).expect("it is there") }
/// How far a thing is turned, in degrees round up.
fn turned(w: &mut World, id: &str) -> f64 { let x = at(w, id).turn * Vector::X; x.y.atan2(x.x).to_degrees() }
const HINGE: &str = r#"{"id":"door","kind":"door","at":[32,32,0.02],"held":{"by":"hinge","at":[0,-0.6,0],"opens":[-100,100]"#;

#[test]
fn one_walks_through_a_door_and_it_swings_shut() {
    // Posts at both sides, which it would catch on if it met them.
    let posts = r#",{"id":"a","kind":"post","at":[32,31.35,0]},{"id":"b","kind":"post","at":[32,32.65,0]}"#;
    let mut w = world(&format!("{HINGE},\"shuts\":true}}}}{posts}"), "");
    run(&mut w, 0.5, [0.0; 2]);
    assert!(turned(&mut w, "door").abs() < 1.0);
    let mut most = 0f64;
    for _ in 0..90 { run(&mut w, 1.0 / 60.0, [1.0, 0.0]); most = most.max(turned(&mut w, "door").abs()) }
    assert!(me(&mut w).x > 33.0, "through at {}", me(&mut w));
    assert!((45.0..=104.0).contains(&most), "it opened {most}");
    run(&mut w, 4.0, [0.0; 2]);
    assert!(turned(&mut w, "door").abs() < 3.0, "shut again, {}", turned(&mut w, "door"));
    let hinge = { let p = at(&mut w, "door"); p.at + p.turn * Vector::new(0.0, -0.6, 0.0) };
    assert!(hinge.distance(Vector::new(32.0, 31.4, 0.02)) < 0.02, "the hinge stays where it is: {hinge}");
}

#[test]
fn a_ball_hangs_keeps_swinging_and_throws_who_it_hits() {
    let beam = r#"{"id":"beam","kind":"beam","at":[36,32,5]}"#;
    let ball = |more: &str| format!(r#"{beam},{{"id":"ball","kind":"ball","at":[36,32,0.4],"held":{{"by":"rope","to":"beam","at":[0,0,1],"from":[0,0,4.6]{more}}}}}"#);
    let mut still = world(&ball(""), "");
    run(&mut still, 5.0, [0.0; 2]);
    assert!(at(&mut still, "ball").at.distance(Vector::new(36.0, 32.0, 0.4)) < 0.1, "{}", at(&mut still, "ball").at);
    let mut w = world(&ball(r#","swings":50"#), "");
    for (from, to) in [(0.0, 6.0), (30.0, 6.0)] {
        run(&mut w, from, [0.0; 2]);
        let (mut low, mut high, mut aside) = (f64::MAX, f64::MIN, 0f64);
        for _ in 0..(to * 60.0) as usize { run(&mut w, 1.0 / 60.0, [0.0; 2]); let p = at(&mut w, "ball").at; low = low.min(p.x); high = high.max(p.x); aside = aside.max((p.y - 32.0).abs()) }
        assert!((32.3..32.7).contains(&low) && (39.3..39.7).contains(&high) && aside < 0.2, "from {low} to {high}, {aside} aside");
    }
    let mut most = 0f64;
    for _ in 0..240 { let x = me(&mut w).x; run(&mut w, 1.0 / 60.0, [if x < 34.5 { 1.0 } else { 0.0 }, 0.0]); most = most.max(me(&mut w).z) }
    assert!(most > 0.2, "it throws one up, {most}");
    let ropes = held::ropes(&mut w, 1.0);
    assert!(ropes.len() == 1 && ropes[0].1.from.distance(Vector::new(36.0, 32.0, 5.0)) < 1e-6 && (ropes[0].1.from.distance(ropes[0].1.to) - 3.6).abs() < 0.1, "{ropes:?}");
}

#[test]
fn it_falls_when_what_held_it_is_gone() {
    let mut w = world(r#"{"id":"beam","kind":"beam","at":[36,32,5]},{"id":"coin","kind":"coin","at":[31.5,32,0.5]},{"id":"ball","kind":"ball","at":[36,32,2],"held":{"by":"rope","to":"beam","at":[0,0,1],"from":[0,0,3]}}"#, r#"{"when":{"touches":{"what":"coin"}},"do":[{"vanish":"beam"}]}"#);
    run(&mut w, 1.0, [0.0; 2]);
    assert!(at(&mut w, "ball").at.z > 1.9);
    run(&mut w, 0.4, [1.0, 0.0]);
    run(&mut w, 2.0, [0.0; 2]);
    assert!(at(&mut w, "ball").at.z < 0.3 && held::ropes(&mut w, 1.0).is_empty(), "{}", at(&mut w, "ball").at);
    // Back then, it hangs again.
    assert!(back::show(&mut w, 30));
    back::go_on(&mut w, false);
    run(&mut w, 1.0, [0.0; 2]);
    assert!(at(&mut w, "ball").at.z > 1.9, "{}", at(&mut w, "ball").at);
}

#[test]
fn a_seesaw_tips_a_bar_turns_and_what_is_fixed_goes_along() {
    let saw = r#"{"id":"saw","kind":"plank","at":[33,32,0.5],"held":{"by":"hinge","axis":[0,1,0],"opens":[-14,14],"hard":0.05}}"#;
    let mut w = world(saw, "");
    let tip = |w: &mut World| (at(w, "saw").turn * Vector::X).z.asin().to_degrees();
    run(&mut w, 0.5, [0.0; 2]);
    assert!(tip(&mut w).abs() < 1.0);
    *w.query_filtered::<&mut Place, With<Player>>().single_mut(&mut w).expect("one") = Place { at: Vector::new(35.0, 32.0, 0.7), ..at(&mut world(saw, ""), "floor") };
    run(&mut w, 2.0, [0.0; 2]);
    assert!(tip(&mut w) < -10.0 && me(&mut w).z > -0.1, "{} {}", tip(&mut w), me(&mut w));

    let mut w = world(r#"{"id":"bar","kind":"plank","at":[40,40,2],"held":{"by":"hinge","spins":30}},{"id":"on","kind":"ball","at":[42,40,2.1],"held":{"by":"fixed","to":"bar"}}"#, "");
    run(&mut w, 1.0, [0.0; 2]);
    let (a, p) = (turned(&mut w, "bar"), at(&mut w, "on").at);
    assert!((120.0..=180.0).contains(&a), "half round in a second or a little less: {a}");
    assert!((p.distance(Vector::new(40.0 + 2.0 * a.to_radians().cos(), 40.0 + 2.0 * a.to_radians().sin(), 2.1))) < 0.15, "{p}");
}

#[test]
fn a_held_thing_can_be_changed_while_it_plays() {
    let mut w = world(&format!("{HINGE}}}}}"), "");
    run(&mut w, 1.2, [1.0, 0.0]);
    assert!(turned(&mut w, "door").abs() > 20.0);
    let loose = r#"{"id":"door","kind":"door","at":[32,32,0.02]}"#;
    change(&mut w, Pack::read(&files(loose, "")).expect("good").into()).expect("it goes on");
    run(&mut w, 0.5, [0.0; 2]);
    change(&mut w, Pack::read(&files(&format!("{HINGE}}}}}"), "")).expect("good").into()).expect("it goes on");
    run(&mut w, 1.0, [0.0; 2]);
    let hinge = { let p = at(&mut w, "door"); p.at + p.turn * Vector::new(0.0, -0.6, 0.0) };
    assert!(hinge.distance(Vector::new(32.0, 31.4, 0.02)) < 0.02, "{hinge}");
}

#[test]
fn what_cannot_be_is_said() {
    for (held, says) in [(r#"{"by":"rope","to":"moon"}"#, "moon"), (r#"{"by":"fixed"}"#, "fixed to"), (r#"{"by":"hinge","opens":[10,20]}"#, "opens"), (r#"{"by":"rope","to":"door"}"#, "by itself")] {
        let why = Pack::read(&files(&format!(r#"{{"id":"door","kind":"door","at":[32,32,0],"held":{held}}}"#), "")).expect_err("it is wrong");
        assert!(why.contains(says), "{why}");
    }
}
