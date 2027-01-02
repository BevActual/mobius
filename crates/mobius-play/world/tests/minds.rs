//! What moves by itself, what it does to you, hearts, and going on from level to level and from day to day.
#![allow(clippy::expect_used)]

use play_world::bevy_ecs::prelude::*;
use play_world::minds::Doing;
use play_world::rules::What;
use play_world::{Happened, Hearts, Held, Keys, Lit, Mind, Pack, Place, Player, Playing, Score, State, Thing, Vector, begin, save, step, trial};
use std::sync::Arc;

const GAME: &str = r#"{"version":1,"name":"Test","play":"me","start":[2,2,0.02],"hearts":3}"#;
const FLOOR: &str = r##"{"version":1,"name":"Floor","look":{"objects":[{"kind":"cube","scale":[10,10,0.5],"at":[0,0,-0.5]}]},"body":{"as":"stays"}}"##;
const WALL: &str = r##"{"version":1,"name":"Wall","look":{"objects":[{"kind":"cube","scale":[0.3,3,1.5],"at":[0,0,1.5]}]},"body":{"as":"stays"}}"##;
const LAMP: &str = r##"{"version":1,"name":"Lamp","look":{"objects":[{"kind":"cylinder","at":[0,0,0.5],"scale":[0.1,0.1,0.5]}]},"body":{"as":"stays","near":0.8}}"##;
const GATE: &str = r##"{"version":1,"name":"Gate","body":{"as":"nothing","near":0.9}}"##;
const BALL: &str = r##"{"version":1,"name":"Ball","look":{"objects":[{"kind":"sphere","scale":[0.15,0.15,0.15]}]},"body":{"as":"nothing","near":0.3}}"##;
const HURTS: &str = r#"{"when":{"touches":{"what":"shade"}},"do":["lose_heart"]}"#;

fn shade(mind: &str) -> String { format!(r##"{{"version":1,"name":"Shade","look":{{"objects":[{{"kind":"sphere","scale":[0.4,0.4,0.6],"at":[0,0,0.6]}}]}},"body":{{"as":"stays"}},"mind":{mind}}}"##) }
fn files(mind: &str, things: &str, rules: &str) -> Held {
    let mut held = Held::default();
    for (path, text) in [("game.json", GAME), ("kinds/me.json", r#"{"version":1,"name":"Me"}"#), ("kinds/floor.json", FLOOR), ("kinds/wall.json", WALL), ("kinds/lamp.json", LAMP), ("kinds/gate.json", GATE), ("kinds/ball.json", BALL), ("kinds/shade.json", &shade(mind)), ("rules.json", &format!(r#"{{"version":1,"rules":[{rules}]}}"#)), ("squares/0_0.json", &format!(r#"{{"version":1,"things":[{{"id":"floor","kind":"floor","at":[10,10,0]}}{things}]}}"#))] { held.0.insert(path.into(), text.into()); }
    held
}
fn world(files: &Held) -> World {
    let mut world = World::new();
    begin(&mut world, Arc::new(Pack::read(files).expect("a good game"))).expect("it starts");
    world
}
fn me(w: &mut World) -> Vector { w.query_filtered::<&Place, With<Player>>().single(w).expect("one player").at }
fn it(w: &mut World, id: &str) -> Option<(Vector, Doing)> { w.query::<(&Place, &Thing, &Mind)>().iter(w).find(|(_, t, _)| &*t.id == id).map(|(p, _, m)| (p.at, m.doing)) }
fn run(w: &mut World, seconds: f64, go: [f64; 2]) -> Vec<What> {
    *w.resource_mut::<Keys>() = Keys { go, jump: false, ..Keys::default() };
    for _ in 0..(seconds * 60.0) as usize { step(w) }
    std::mem::take(&mut w.resource_mut::<Happened>().0)
}
const ONE: &str = r#",{"id":"s","kind":"shade","at":[14,14,0]"#;

#[test]
fn it_walks_its_round_and_never_off_an_edge() {
    let mut w = world(&files(r#"{"sees":3}"#, &format!(r#"{ONE},"round":[[4,0,0],[40,0,0],[0,4,0]]}}"#), ""));
    let (mut far, mut up) = (0.0f64, 0.0f64);
    for _ in 0..60 * 30 { step(&mut w); let at = it(&mut w, "s").expect("it").0; far = far.max(at.x); up = up.max(at.y); assert!(at.z.abs() < 0.1 && at.x < 20.0 && at.y < 20.0, "{at:?}") }
    assert!(far > 17.0 && up > 17.0, "{far} {up}");
}

#[test]
fn it_sees_comes_after_hurts_and_goes_home() {
    let mut w = world(&files(r#"{"sees":7,"speed":3.4,"alone":"stands"}"#, r#",{"id":"s","kind":"shade","at":[7,2,0]}"#, HURTS));
    let first = run(&mut w, 0.3, [0.0; 2]);
    assert!(first.contains(&What::Noticed("s".into())) && it(&mut w, "s").expect("it").1 == Doing::Notices);
    let then = run(&mut w, 2.2, [0.0; 2]);
    assert!(then.contains(&What::Hearts(2, true)), "{then:?}");
    assert!(me(&mut w).x < 1.9, "thrown back: {:?}", me(&mut w));
    // It stays at it, and takes all three; then one is back at the start, whole, and it goes home.
    let then = run(&mut w, 12.0, [0.0; 2]);
    assert!(then.contains(&What::WentBack) || w.resource::<Hearts>().0 < 2, "{then:?}");
    play_world::player::put(&mut w, |_| Place { at: [18.0, 18.0, 0.02].into(), turn: Default::default() });
    run(&mut w, 9.0, [0.0; 2]);
    let (at, doing) = it(&mut w, "s").expect("it");
    assert!(doing == Doing::Alone && at.distance(Vector::new(7.0, 2.0, 0.0)) < 0.6, "{at:?} {doing:?}");
}

#[test]
fn a_wall_hides_one_and_is_gone_round() {
    // Behind the wall it does not see.
    let things = r#",{"id":"wall","kind":"wall","at":[5,3,0]},{"id":"s","kind":"shade","at":[8,3,0]}"#;
    let mut w = world(&files(r#"{"sees":9,"alone":"stands"}"#, things, HURTS));
    run(&mut w, 1.0, [0.0; 2]);
    assert_eq!(it(&mut w, "s").expect("it").1, Doing::Alone);
    // Seen in the open and then behind it: it comes round.
    play_world::player::put(&mut w, |_| Place { at: [5.0, 8.0, 0.02].into(), turn: Default::default() });
    run(&mut w, 0.6, [0.0; 2]);
    play_world::player::put(&mut w, |_| Place { at: [3.0, 3.0, 0.02].into(), turn: Default::default() });
    let then = run(&mut w, 2.6, [0.0; 2]);
    assert!(then.iter().any(|t| matches!(t, What::Hearts(2, true))), "{:?} {then:?}", it(&mut w, "s"));
}

#[test]
fn one_runs_away_one_follows_one_talks_and_one_throws() {
    let mut w = world(&files(r#"{"sees":6,"then":"flees","speed":4,"alone":"stands"}"#, r#",{"id":"s","kind":"shade","at":[5,5,0]}"#, ""));
    run(&mut w, 3.0, [0.0; 2]);
    assert!(it(&mut w, "s").expect("it").0.distance(me(&mut w)) > 7.0);

    let mut w = world(&files(r#"{"sees":6,"then":"follows","alone":"stands"}"#, r#",{"id":"s","kind":"shade","at":[2,6,0]}"#, ""));
    run(&mut w, 4.0, [0.5, 0.0]);
    let gap = it(&mut w, "s").expect("it").0.distance(me(&mut w));
    assert!((1.0..3.0).contains(&gap), "{gap}");

    let mut w = world(&files(r#"{"sees":4,"then":"talks","says":["Hello","You again"]}"#, r#",{"id":"s","kind":"shade","at":[4,4,0]}"#, ""));
    assert!(run(&mut w, 2.0, [0.0; 2]).contains(&What::Spoke("s".into(), "Hello".into())));

    let rule = r#"{"when":{"touches":{"what":"ball"}},"do":["lose_heart"]}"#;
    let mut w = world(&files(r#"{"sees":9,"then":"throws","throws":"ball","alone":"stands"}"#, r#",{"id":"s","kind":"shade","at":[8,2,0]}"#, rule));
    assert!(run(&mut w, 3.0, [0.0; 2]).contains(&What::Hearts(2, true)));
    run(&mut w, 8.0, [0.0; 2]);
    let balls = w.query::<&Thing>().iter(&w).filter(|t| t.id.contains("throws")).count();
    assert!(balls < 3, "they do not lie about: {balls}");
}

#[test]
fn jumped_on_it_goes_and_does_not_hurt() {
    let rules = format!(r#"{HURTS},{{"when":{{"lands_on":"shade"}},"do":[{{"vanish":"it"}},{{"count":"shades"}}]}}"#);
    let mut w = world(&files(r#"{"sees":0,"alone":"stands"}"#, r#",{"id":"s","kind":"shade","at":[6,2,0]}"#, &rules));
    play_world::player::put(&mut w, |_| Place { at: [6.1, 2.0, 2.4].into(), turn: Default::default() });
    let then = run(&mut w, 1.5, [0.0; 2]);
    assert!(then.contains(&What::Vanished("s".into())) && w.resource::<Hearts>().0 == 3, "{then:?}");
    assert_eq!(w.resource::<Score>().0, [1]);
}

/// Two levels: the first ends once its lamp is lit, the second at a gate that opens once its own is.
fn two() -> Held {
    let rules = format!(r#"{HURTS},{{"when":{{"touches":{{"what":"lamp","first_time":true}}}},"do":[{{"light":"it"}},{{"count":"lamps"}},"keep"]}},
      {{"in":"first","when":{{"all_lit":"lamp"}},"do":[{{"go_to":"snow"}}]}},
      {{"in":"snow","when":{{"touches":{{"what":"gate"}}}},"if":{{"all_lit":"lamp"}},"do":["win"]}},
      {{"when":{{"falls_below":-8}},"do":["go_back"]}}"#);
    let mut held = files(r#"{"sees":5,"speed":3}"#, r#",{"id":"a","kind":"lamp","at":[8,8,0]}"#, &rules);
    held.0.insert("levels/snow/level.json".into(), r##"{"version":1,"name":"Snow","start":[3,3,0.02],"sky":{"top":"#ffffff"}}"##.into());
    held.0.insert("levels/snow/squares/0_0.json".into(), r#"{"version":1,"things":[{"id":"floor","kind":"floor","at":[10,10,0]},{"id":"a","kind":"lamp","at":[16,16,0]},{"id":"gate","kind":"gate","at":[4,16,0]},{"id":"s","kind":"shade","at":[10,9,0]}]}"#.into());
    held
}

#[test]
fn it_is_played_through_both_levels_the_same_way_twice() {
    let pack = Arc::new(Pack::read(&two()).expect("a good game"));
    let report = trial::play(pack.clone(), 90.0).expect("it begins");
    assert!(report.won, "{report:?}");
    assert_eq!(report.levels.iter().map(|l| l.level.as_str()).collect::<Vec<_>>(), ["first", "snow"]);
    assert_eq!(report.seconds.to_bits(), trial::play(pack.clone(), 90.0).expect("again").seconds.to_bits());
    let one = trial::play_level(Arc::new(pack.at("snow").expect("it is there")), 90.0).expect("it begins");
    assert!(one.won && one.levels.len() == 1 && one.seconds.to_bits() != trial::play_level(pack, 90.0).expect("it begins").seconds.to_bits(), "{one:?}");
    assert!(one.story.iter().filter(|s| s.1.contains("lit")).count() == 1);
}

#[test]
fn it_goes_on_another_day_from_where_it_was_kept() {
    let held = two();
    let mut w = world(&held);
    play_world::player::put(&mut w, |_| Place { at: [7.6, 7.6, 0.02].into(), turn: Default::default() });
    let then = run(&mut w, 2.2, [0.0; 2]);
    assert!(then.contains(&What::Kept) && then.contains(&What::Came("snow".into())), "{then:?}");
    assert_eq!(w.resource::<Playing>().0.level, "snow");
    assert_eq!(w.query_filtered::<&Thing, With<Lit>>().iter(&w).count(), 0, "the lamp here is another");
    let kept = save::save(&mut w);

    let mut other = world(&held);
    save::go_on(&mut other, &kept).expect("it goes on");
    assert_eq!(other.resource::<Playing>().0.level, "snow");
    assert!(me(&mut other).distance(Vector::new(3.0, 3.0, 0.0)) < 0.1);
    assert_eq!((other.resource::<Score>().0.clone(), *other.resource::<State>()), (vec![1], State::Going));
    // Back in the first level, its lamp is still lit, and is not counted again.
    play_world::go_to(&mut other, "first");
    assert_eq!(other.query_filtered::<&Thing, With<Lit>>().iter(&other).count(), 1);
    play_world::start_again(&mut other);
    assert_eq!((other.resource::<Playing>().0.level.as_str(), other.resource::<Score>().0.len()), ("first", 0));
    assert!(save::go_on(&mut other, "{}").is_err());
}

#[test]
fn what_is_wrong_with_a_mind_or_a_level_is_said() {
    let wrong = |path: &str, text: &str| { let mut held = two(); held.0.insert(path.into(), text.into()); Pack::read(&held).err().unwrap_or_default() };
    for (path, text, says) in [
        ("kinds/shade.json", shade(r#"{"then":"talks"}"#), "nothing in “says”"),
        ("kinds/shade.json", shade(r#"{"then":"throws","throws":"pie"}"#), "“throws” does not name"),
        ("kinds/shade.json", shade(r#"{"then":"sings"}"#), "sings"),
        ("levels/snow/squares/0_0.json", r#"{"version":1,"things":[{"id":"a","kind":"lamp","at":[1,0,0],"round":[[1,0,0]]}]}"#.into(), "levels/snow/squares/0_0.json: “a” walks a round"),
        ("levels/snow/level.json", r#"{"version":1,"name":"Snow","start":[0,0,0],"music":"wind"}"#.into(), "levels/snow/level.json: there is no song"),
        ("rules.json", r#"{"version":1,"rules":[{"when":{"all_lit":"lamp"},"do":[{"go_to":"moon"}]}]}"#.into(), "no level called “moon”"),
        ("rules.json", r#"{"version":1,"rules":[{"in":"moon","when":{"all_lit":"lamp"},"do":["win"]}]}"#.into(), "no level called “moon”"),
        ("game.json", GAME.replace(r#","hearts":3"#, ""), "no hearts"),
    ] {
        let said = wrong(path, &text);
        assert!(said.contains(says), "{path}: {said}");
    }
}

/// Lantern Trail: each of its levels can be got through, and the whole of it, the same way twice.
#[test]
fn lantern_trail_can_be_won() {
    let pack = Arc::new(Pack::read(&play_world::starts::start("lantern-trail").expect("it is built in")).expect("it reads"));
    let report = trial::play(pack.clone(), 600.0).expect("it begins");
    assert!(report.won && report.levels.len() == 3, "{:?} {:?} {:?}", report.stuck, report.levels, report.troubles);
    assert_eq!(report.seconds.to_bits(), trial::play(pack, 600.0).expect("again").seconds.to_bits());
}

#[test]
fn a_rule_can_frighten_one_that_hunts() {
    let mut w = world(&files(r#"{"sees":6,"then":"chases","speed":2.5,"alone":"stands"}"#, r#",{"id":"s","kind":"shade","at":[5,5,0]}"#, r#"{"when":{"sees":"shade"},"do":[{"runs_away":"it"},"shake"]}"#));
    let far = |w: &mut World| (it(w, "s").expect("it").0 - me(w)).length();
    let from = far(&mut w);
    run(&mut w, 1.5, [0.0; 2]);
    assert!(far(&mut w) > from + 1.0, "{from} then {}", far(&mut w));
    run(&mut w, 5.0, [0.0; 2]);
    assert!(matches!(it(&mut w, "s").expect("it").1, Doing::Looks | Doing::GoesHome), "it gets over it: {:?}", it(&mut w, "s"));
}
