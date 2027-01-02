//! Roads, cars and races: a road makes the land level, a car holds on it and slides off it, and a race is run and won.
#![allow(clippy::expect_used)]

use play_world::bevy_ecs::prelude::*;
use play_world::back::{self, Past};
use play_world::drive::{Car, Roads, wheels};
use play_world::race::Race;
use play_world::trial;
use play_world::{DT, Happened, Held, Keys, Pack, Place, Player, RATE, State, Vector, begin, step};
use std::sync::Arc;

const CAR: &str = r##"{"version":1,"name":"Red","look":{"objects":[{"name":"Body","kind":"cube","at":[0,0,0.6],"scale":[1.75,0.75,0.3]},{"name":"Roof","kind":"cube","at":[-0.2,0,1.1],"scale":[0.8,0.6,0.25]},
  {"name":"A","kind":"cylinder","at":[1.1,0.72,0.34],"turn":[90,0,0],"scale":[0.34,0.34,0.13]},{"name":"B","kind":"cylinder","at":[1.1,-0.72,0.34],"turn":[90,0,0],"scale":[0.34,0.34,0.13]},
  {"name":"C","kind":"cylinder","at":[-1.1,0.72,0.34],"turn":[90,0,0],"scale":[0.34,0.34,0.13]},{"name":"Hub","kind":"cylinder","at":[-1.1,0.75,0.34],"turn":[90,0,0],"scale":[0.2,0.2,0.12]},{"name":"D","kind":"cylinder","at":[-1.1,-0.72,0.34],"turn":[90,0,0],"scale":[0.34,0.34,0.13]}]},
  "drive":{"speed":24,"slides":0.3}}"##;
const ROUND: &str = r#"[{"do":"raise","along":[[55,0]],"wide":44,"by":3},{"do":"road","along":[[0,-30],[40,-28],[55,0],[30,25],[0,18],[-35,30],[-50,0],[-30,-28]],"wide":7,"round":true RACE}]"#;
fn held(ground: &str, rules: &str, start: &str, more: &[(&str, &str)]) -> Held {
    let mut held = Held::default();
    let all = [("game.json", format!(r#"{{"version":1,"name":"Test","play":"red","start":{start}}}"#)), ("kinds/red.json", CAR.into()), ("kinds/blue.json", CAR.replace("\"Red\"", "\"Blue\"")), ("rules.json", format!(r#"{{"version":1,"rules":[{rules}]}}"#)),
        ("kinds/land.json", r#"{"version":1,"name":"Land","look":{"objects":[{"name":"Top","kind":"cube","scale":[80,60,4],"at":[0,0,-4]}]},"body":{"as":"stays"}}"#.into()),
        ("squares/0_0.json", format!(r#"{{"version":1,"things":[{{"id":"land","kind":"land","at":[0,0,0],"ground":{ground}}}]}}"#))];
    for (path, text) in all { held.0.insert(path.into(), text.into()); }
    for (path, text) in more { held.0.insert((*path).into(), (*text).to_owned().into()); }
    held
}
fn round(race: &str) -> String { ROUND.replace("RACE", race) }
fn world(held: &Held) -> World {
    let mut w = World::new();
    begin(&mut w, Arc::new(Pack::read(held).expect("a good game"))).expect("it starts");
    w
}
fn car(w: &mut World) -> (Place, Car) { let (p, c, _) = w.query::<(&Place, &Car, &Player)>().iter(w).next().expect("your car"); (*p, c.clone()) }
fn hold(w: &mut World, seconds: f64, right: f64, ahead: f64, slide: bool) { *w.resource_mut::<Keys>() = Keys { drive: [right, ahead], jump: slide, ..Keys::default() }; for _ in 0..(seconds * RATE) as u32 { step(w) } }

#[test]
fn its_wheels_are_found() {
    let pack = Pack::read(&held("[]", "", "[0,0,0.1]", &[])).expect("a game");
    let all = wheels(&pack.kinds[pack.kind("red").expect("it")]);
    assert_eq!(all.len(), 4);
    assert!(all[0].at.x > 1.0 && all[1].at.x > 1.0 && all.iter().all(|w| (w.r - 0.34).abs() < 1e-9));
    assert_eq!(all.iter().map(|w| w.objects.len()).sum::<usize>(), 5, "a hub turns with its tire");
}

#[test]
fn it_stands_goes_turns_and_stops() {
    let mut w = world(&held("[]", "", "[-60,0,0.1]", &[]));
    hold(&mut w, 1.5, 0.0, 0.0, false);
    let (p, c) = car(&mut w);
    assert!(p.at.z.abs() < 0.04 && (p.at.x + 60.0).abs() < 0.1 && c.stands == 4 && c.speed.abs() < 0.05, "it stands: {p:?} {} {}", c.stands, c.speed);
    hold(&mut w, 4.0, 0.0, 1.0, false);
    let (p, c) = car(&mut w);
    assert!((12.0..22.0).contains(&c.speed) && p.at.y.abs() < 0.3, "{} {:?}", c.speed, p.at);
    hold(&mut w, 0.9, -1.0, 0.3, false);
    let (q, _) = car(&mut w);
    assert!(q.at.y > p.at.y + 1.0, "to the left is to the left");
    assert!((q.turn * Vector::Z).z > 0.97, "it stays on its wheels");
    hold(&mut w, 2.2, 0.0, -1.0, false);
    assert!(car(&mut w).1.speed < 4.0, "it brakes: {}", car(&mut w).1.speed);
    hold(&mut w, 2.5, 0.0, -1.0, false);
    assert!(car(&mut w).1.speed < -3.0, "and goes back: {}", car(&mut w).1.speed);
}

#[test]
fn it_slides_when_the_back_is_held_and_comes_back() {
    let go = |slide| { let mut w = world(&held("[]", "", "[-70,0,0.1]", &[])); hold(&mut w, 4.5, 0.0, 1.0, false); hold(&mut w, 0.7, 1.0, 0.2, slide); let (p, c) = car(&mut w); let v = w.query_filtered::<&Player, With<Car>>().iter(&w).next().expect("you").speed; (v.normalize().dot(p.turn * Vector::Y).abs(), c, p, w) };
    let (held, ..) = go(false);
    let (slid, _, _, mut w) = go(true);
    assert!(slid > held + 0.08 && slid < 0.95, "sideways: {held} held, {slid} sliding");
    hold(&mut w, 2.0, 0.0, 0.6, false);
    let (p, _) = car(&mut w);
    let v = w.query_filtered::<&Player, With<Car>>().iter(&w).next().expect("you").speed;
    assert!(v.length() < 1.0 || v.normalize().dot(p.turn * Vector::Y).abs() < 0.12, "it catches itself");
    assert!((p.turn * Vector::Z).z > 0.97);
}

#[test]
fn a_road_makes_the_land_level() {
    let mut w = world(&held(&round(""), "", "[0,-30,0.3]", &[]));
    step(&mut w);
    let roads = w.resource::<Roads>();
    let t = &roads.0[0];
    assert!(t.round && t.long > 250.0 && t.at.iter().any(|p| p.z > 1.0), "it goes up over the hill");
    let mut low = f64::INFINITY;
    for i in (0..t.at.len()).step_by(7) { for side in [-3.0, 0.0, 3.0] {
        use play_world::physics::rapier::{QueryFilter, Ray};
        let p = t.at[i] + t.left(i) * side;
        let (_, far) = w.resource::<play_world::Physics>().0.cast_ray(&Ray::new(p + Vector::Z * 3.0, -Vector::Z), 10.0, true, QueryFilter::only_fixed()).expect("ground");
        assert!((far - 3.0).abs() < 0.08, "{i} {side}: {far}");
        low = low.min(far);
    } }
    assert!(low < 4.0);
}

#[test]
fn a_race_is_run_and_won_or_lost() {
    let race = round(r#","race":{"laps":2,"flags":3,"others":["blue","red"]}"#);
    let held = held(&race, "", "[0,0,0.3]", &[]);
    let pack = Arc::new(Pack::read(&held).expect("a good game"));
    let report = trial::play(pack, 240.0).expect("it is played");
    assert!(report.won, "{report:?}");
    assert!(report.story.iter().any(|(_, s)| s.starts_with("came in at place")) && report.falls == 0, "{report:?}");
    assert!((30.0..110.0).contains(&report.seconds), "{}", report.seconds);
}

#[test]
fn nobody_goes_before_it_begins_and_time_goes_back() {
    let race = round(r#","race":{"laps":2,"flags":3,"others":["blue","red"]}"#);
    let mut w = world(&held(&race, "", "[0,0,0.3]", &[]));
    let (p, _) = car(&mut w);
    hold(&mut w, 2.5, 0.0, 1.0, false);
    assert!(car(&mut w).0.at.distance(p.at) < 0.3 && w.resource::<Race>().waits());
    let you = { let r = w.resource::<Race>(); r.place(r.you().expect("you")) };
    assert_eq!(you, 3, "you begin last");
    w.insert_resource(Past::default());
    let itself = |w: &mut World, seconds: f64| { *w.resource_mut::<Keys>() = Keys { itself: true, ..Keys::default() }; for _ in 0..(seconds * RATE) as u32 { let from = w.resource::<Happened>().0.len(); step(w); back::remember(w, from) } };
    itself(&mut w, 8.0);
    let kept = w.resource::<Past>().now;
    back::show(&mut w, kept);
    back::go_on(&mut w, true);
    let all = |w: &mut World| w.query::<(&Place, &Car)>().iter(w).map(|(p, _)| [p.at.x, p.at.y, p.at.z]).collect::<Vec<_>>();
    let mut then = all(&mut w);
    itself(&mut w, 5.0);
    assert!(back::show(&mut w, kept), "it goes back");
    let mut now = all(&mut w);
    for l in [&mut then, &mut now] { l.sort_by(|a, b| a[0].total_cmp(&b[0])) }
    assert_eq!(then.len(), 3);
    for (a, b) in then.iter().zip(&now) { assert!(Vector::from(*a).distance(Vector::from(*b)) < 1e-6, "{a:?} {b:?}") }
    assert!((w.resource::<Race>().time - (2.5 + 8.0 - 3.0)).abs() < 5.0 * DT);
    back::go_on(&mut w, false);
    itself(&mut w, 3.0);
    assert!(car(&mut w).1.speed > 5.0, "and it goes on");
    assert!(*w.resource::<State>() != State::Won);
}

#[test]
fn a_rule_says_what_coming_in_does() {
    let race = round(r#","race":{"laps":1,"flags":2}"#);
    let held = held(&race, r#"{"when":{"finishes":1},"do":[{"say":"First!"},"win"]}"#, "[0,0,0.3]", &[]);
    let report = trial::play(Arc::new(Pack::read(&held).expect("a good game")), 120.0).expect("it is played");
    assert!(report.won && report.story.iter().any(|(_, s)| s == "First!"), "{report:?}");
}

#[test]
fn it_is_the_same_race_every_time() {
    let race = round(r#","race":{"laps":1,"flags":2,"others":["blue"]}"#);
    let pack = Arc::new(Pack::read(&held(&race, "", "[0,0,0.3]", &[])).expect("a good game"));
    let once = || trial::play(pack.clone(), 120.0).expect("it is played").seconds;
    assert_eq!(once().to_bits(), once().to_bits());
}

#[test]
fn one_gets_in_and_out() {
    let car = CAR.replace("\"slides\":0.3", "\"enter\":true").replace("\"Red\"", "\"Van\"");
    let things = r#"{"version":1,"things":[{"id":"land","kind":"land","at":[0,0,0]},{"id":"van","kind":"van","at":[4,0,0.1]}]}"#;
    let w = &mut world(&held("[]", "", "[0,2,0.1]", &[("kinds/van.json", &car), ("kinds/me.json", r#"{"version":1,"name":"Me"}"#), ("squares/0_0.json", things), ("game.json", r#"{"version":1,"name":"T","play":"me","start":[3.5,1.6,0.05]}"#)]));
    w.insert_resource(Past::default());
    let go = |w: &mut World, seconds: f64, keys: Keys| { *w.resource_mut::<Keys>() = keys; for _ in 0..(seconds * RATE) as u32 { let from = w.resource::<Happened>().0.len(); step(w); back::remember(w, from) } };
    let drives = |w: &mut World| w.query_filtered::<&Car, With<Player>>().iter(w).next().is_some();
    let vans = |w: &mut World| w.query::<(&play_world::Thing, &Place)>().iter(w).filter(|(t, _)| &*t.id == "van").map(|(_, p)| p.at).collect::<Vec<_>>();
    go(w, 0.5, Keys::default());
    assert!(!drives(w) && vans(w).len() == 1 && (vans(w)[0].x - 4.0).abs() < 0.05, "it stands where it was put");
    go(w, 0.2, Keys { enter: true, ..Keys::default() });
    assert!(drives(w) && vans(w).is_empty());
    go(w, 1.0, Keys::default());
    let before = w.resource::<Past>().now;
    go(w, 3.0, Keys { drive: [0.0, 1.0], ..Keys::default() });
    assert!(car_at(w).x > 15.0);
    // Not while it goes fast.
    go(w, 0.1, Keys { enter: true, ..Keys::default() });
    assert!(drives(w));
    go(w, 1.6, Keys { drive: [0.0, -1.0], ..Keys::default() });
    go(w, 1.5, Keys::default());
    let there = car_at(w);
    go(w, 0.5, Keys { enter: true, ..Keys::default() });
    assert!(!drives(w) && vans(w).len() == 1 && vans(w)[0].distance(there) < 0.5, "{:?} {there:?}", vans(w));
    let me = w.query_filtered::<&Place, With<Player>>().iter(w).next().expect("you").at;
    assert!((1.0..3.0).contains(&me.distance(there)) && me.z.abs() < 0.1, "{me:?}");
    // Back to when one sat in it, near where it stood; and from there on again.
    assert!(back::show(w, before));
    assert!(drives(w) && vans(w).is_empty() && car_at(w).x < 6.0, "{:?}", car_at(w));
    back::go_on(w, true);
    assert!(!drives(w) && vans(w).len() == 1 && vans(w)[0].distance(there) < 0.5);
}
#[track_caller]
fn car_at(w: &mut World) -> Vector { w.query_filtered::<&Place, (With<Player>, With<Car>)>().iter(w).next().expect("in the car").at }

#[test]
fn a_road_beside_another_leaves_it_whole() {
    use play_world::ground::{Ground, Stroke};
    let strokes: Vec<Stroke> = serde_json::from_str(r#"[{"do":"raise","along":[[0,0]],"wide":60,"by":6},{"do":"road","along":[[-50,0],[50,0]],"wide":7},{"do":"road","along":[[-20,-40],[-12,-20],[0,-4]],"wide":8},{"do":"road","along":[[24,-40],[24,40]],"wide":6}]"#).expect("strokes");
    let pack = Pack::read(&held("[]", "", "[0,0,0.1]", &[])).expect("a game");
    let kind = &pack.kinds[pack.kind("land").expect("land")];
    let (one, all) = (Ground::of(kind, &strokes[..2]), Ground::of(kind, &strokes));
    assert_eq!(all.roads.len(), 3);
    assert!(one.roads[0].at.iter().zip(&all.roads[0].at).all(|(a, b)| a.distance(*b) < 0.01), "the first road stays as it was");
    for (i, p) in all.roads[0].at.iter().enumerate() {
        for side in -7..=7 { let q = *p + all.roads[0].left(i) * (f64::from(side) * 0.5); assert!(all.up(q.x, q.y) < p.z - 0.02, "land comes through at {q:?}: {} over {}", all.up(q.x, q.y), p.z) }
    }
}

#[test]
fn space_lets_its_back_step_out() {
    let mut w = world(&held(r#"[{"do":"road","along":[[-75,-50],[75,-50]],"wide":40},{"do":"road","along":[[-75,0],[75,0]],"wide":40}]"#, "", "[-70,0,0.3]", &[]));
    let bends = |w: &mut World, slide: bool| {
        hold(w, 4.2, 0.0, 1.0, false);
        let before = car(w);
        hold(w, 0.8, -1.0, 0.6, slide);
        let (p, c) = car(w);
        let v = w.query::<(&Player, &Car)>().iter(w).next().expect("you").0.speed;
        let a = p.turn * Vector::X;
        let turned = a.y.atan2(a.x).to_degrees();
        let slips = (turned - v.y.atan2(v.x).to_degrees()).abs();
        println!("slide {slide}: {:.1} to {:.1} m/s, turned {turned:.0}, slips {slips:.0}, on road {:?}", before.1.speed, v.length(), c.road);
        (before.1.speed, v.length(), turned, slips, p)
    };
    let without = bends(&mut w, false);
    let mut w = world(&held(r#"[{"do":"road","along":[[-75,0],[75,0]],"wide":40}]"#, "", "[-70,0,0.3]", &[]));
    let with = bends(&mut w, true);
    assert!(with.3 > 20.0 && with.3 < 75.0 && with.2 > without.2 + 12.0, "it slides");
    assert!(with.1 > with.0 * 0.6, "and keeps most of its speed");
}

#[test]
#[ignore = "says how long the ground of the largest game takes; run with --release"]
fn how_long_ground_takes() {
    use play_world::ground::{Ground, Stroke};
    let pack = Pack::read(&play_world::starts::start("coast-road").expect("Coast Road")).expect("a good game");
    let kind = &pack.kinds[pack.kind("land").expect("land")];
    let road: Vec<Stroke> = serde_json::from_str(r#"[{"do":"road","along":[[0,0],[40,-5],[68,9],[71,37],[47,53],[22,40],[3,56],[-28,65],[-53,47],[-46,19],[-28,3]],"wide":8,"round":true}]"#).expect("a road");
    for _ in 0..3 {
        let began = std::time::Instant::now();
        let g = Ground::of(kind, &road);
        let of = began.elapsed();
        let sides: Vec<usize> = kind.look.objects.iter().map(|o| g.shaped(&play_world::tri::shape(o)).sides.len()).collect();
        println!("ground {of:?}, all its triangles {:?}: {sides:?}", began.elapsed() - of);
    }
}

#[test]
fn after_the_sea_it_is_on_its_road_again() {
    let mut w = world(&held(r#"[{"do":"road","along":[[-70,40],[70,40]],"wide":8}]"#, r#"{"when":{"falls_below":-9},"do":["go_back"]}"#, "[-60,40,0.3]", &[]));
    hold(&mut w, 2.5, 0.0, 1.0, false);
    hold(&mut w, 0.6, -1.0, 1.0, false);
    let mut lowest = 0.0f64;
    for _ in 0..40 { hold(&mut w, 0.1, 0.0, 1.0, false); let p = car(&mut w).0; if p.at.z > lowest + 3.0 { break } lowest = lowest.min(p.at.z) }
    assert!(lowest < -5.0, "it went over the edge: {lowest}");
    let (p, _) = car(&mut w);
    assert!((p.at.y - 40.0).abs() < 4.0 && p.at.z > -0.5 && (p.turn * Vector::X).x > 0.98, "on its road, the way that goes: {p:?}");
}
