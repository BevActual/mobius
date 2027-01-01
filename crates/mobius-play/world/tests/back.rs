//! Going back to a moment that was, and playing on from it.
#![allow(clippy::expect_used)]

use play_world::back::{self, Event, Past};
use play_world::bevy_ecs::prelude::*;
use play_world::{Happened, Held, Keys, Lit, Pack, Place, Player, Playing, Score, Thing, Vector, begin, change, starts, step};
use std::sync::Arc;

const GAME: &str = r#"{"version":1,"name":"Test","play":"me","start":[2,2,0.02],"hearts":3}"#;
const FLOOR: &str = r##"{"version":1,"name":"Floor","look":{"objects":[{"kind":"cube","scale":[5,5,0.5],"at":[0,0,-0.5]}]},"body":{"as":"stays"}}"##;
const LAMP: &str = r##"{"version":1,"name":"Lamp","look":{"objects":[{"kind":"cylinder","at":[0,0,0.5],"scale":[0.1,0.1,0.5]}]},"body":{"as":"stays","near":0.8}}"##;
const COIN: &str = r##"{"version":1,"name":"Coin","body":{"as":"nothing","near":0.5}}"##;
const BOX: &str = r##"{"version":1,"name":"Box","look":{"objects":[{"kind":"cube","scale":[0.3,0.3,0.3],"at":[0,0,0.3]}]},"body":{"as":"falls","kg":4}}"##;
const SHADE: &str = r##"{"version":1,"name":"Shade","look":{"objects":[{"kind":"sphere","scale":[0.4,0.4,0.6],"at":[0,0,0.6]}]},"body":{"as":"stays"},"mind":{"sees":3,"then":"chases","speed":3}}"##;
const RULES: &str = r#"{"version":1,"rules":[
 {"when":{"touches":{"what":"lamp","first_time":true}},"do":[{"light":"it"},{"count":"lamps"}]},
 {"when":{"touches":{"what":"coin"}},"do":[{"vanish":"it"},{"count":"coins"}]},
 {"when":{"touches":{"what":"shade"}},"do":["lose_heart"]},
 {"when":{"falls_below":-5},"do":["go_back"]}]}"#;

fn files(things: &str) -> Held {
    let mut held = Held::default();
    for (path, text) in [("game.json", GAME), ("kinds/me.json", r#"{"version":1,"name":"Me"}"#), ("kinds/floor.json", FLOOR), ("kinds/lamp.json", LAMP), ("kinds/coin.json", COIN), ("kinds/box.json", BOX), ("kinds/shade.json", SHADE), ("rules.json", RULES), ("squares/0_0.json", &format!(r#"{{"version":1,"things":[{{"id":"floor","kind":"floor","at":[5,5,0]}}{things}]}}"#))] { held.0.insert(path.into(), text.into()); }
    held
}
fn world(files: &Held) -> World {
    let mut world = World::new();
    begin(&mut world, Arc::new(Pack::read(files).expect("a good game"))).expect("it starts");
    world.insert_resource(Past::default());
    world
}
fn run(w: &mut World, seconds: f64, go: [f64; 2]) {
    *w.resource_mut::<Keys>() = Keys { go, jump: false, ..Keys::default() };
    for _ in 0..(seconds * 60.0) as usize { let from = w.resource::<Happened>().0.len(); step(w); back::remember(w, from) }
}
fn at(w: &mut World, id: &str) -> Option<Vector> { w.query::<(&Place, &Thing)>().iter(w).find(|(_, t)| &*t.id == id).map(|(p, _)| p.at) }
fn me(w: &mut World) -> Vector { w.query_filtered::<&Place, With<Player>>().single(w).expect("one player").at }
fn lit(w: &mut World) -> usize { w.query::<&Lit>().iter(w).count() }

#[test]
fn what_was_done_since_is_not_done_and_can_be_done_again() {
    let mut w = world(&files(r#",{"id":"c","kind":"coin","at":[4,2,0]},{"id":"l","kind":"lamp","at":[7,2,0]}"#));
    run(&mut w, 0.3, [0.0, 0.0]);
    run(&mut w, 1.6, [1.0, 0.0]);
    let (there, far) = (me(&mut w), w.resource::<Past>().now);
    assert!(at(&mut w, "c").is_none() && lit(&mut w) == 1 && w.resource::<Score>().0.iter().sum::<i64>() == 2);
    let marks: Vec<Event> = w.resource::<Past>().marks.iter().map(|m| m.what.clone()).collect();
    assert_eq!(marks, [Event::Counted { what: "coins".into(), to: 1 }, Event::Counted { what: "lamps".into(), to: 1 }]);

    assert!(back::show(&mut w, 16));
    assert!(at(&mut w, "c").is_some() && lit(&mut w) == 0 && me(&mut w).x < 2.1, "{}", me(&mut w));
    assert_eq!(w.resource::<Score>().0, [0, 0]);
    assert!(w.resource::<Past>().way(600).len() > 4, "the way one went from there is known");
    // To now again, as it was.
    back::go_on(&mut w, true);
    assert!((me(&mut w) - there).length() < 1e-9 && lit(&mut w) == 1 && at(&mut w, "c").is_none());
    assert_eq!((w.resource::<Past>().now, w.resource::<Past>().marks.len()), (far, 2));
    // And from there on once more: the same keys do the same.
    back::show(&mut w, 16);
    back::go_on(&mut w, false);
    assert!(w.resource::<Past>().marks.is_empty());
    let again = w.resource::<Past>().now;
    run(&mut w, (far - again) as f64 / 60.0 + 0.001, [1.0, 0.0]);
    assert!(lit(&mut w) == 1 && at(&mut w, "c").is_none(), "{}", me(&mut w));
}

#[test]
fn what_fell_and_who_moved_are_where_they_were() {
    let mut w = world(&files(r#",{"id":"b","kind":"box","at":[3.2,2,0]},{"id":"s","kind":"shade","at":[7,7,0],"round":[[0,2,0],[-2,0,0]]}"#));
    run(&mut w, 1.0, [0.0, 0.0]);
    let (b, s) = (at(&mut w, "b").expect("a box"), at(&mut w, "s").expect("a shade"));
    let now = w.resource::<Past>().now;
    run(&mut w, 2.0, [1.0, 0.0]);
    assert!((at(&mut w, "b").expect("a box") - b).length() > 0.5, "it was pushed");
    back::show(&mut w, now);
    assert!((at(&mut w, "b").expect("a box") - b).length() < 0.01);
    assert!((at(&mut w, "s").expect("a shade") - s).length() < 0.8);
    back::go_on(&mut w, false);
    run(&mut w, 0.5, [0.0, 0.0]);
    assert!((at(&mut w, "b").expect("a box") - b).length() < 0.05, "it lies there");
}

#[test]
fn a_fall_says_what_was_not_reached_and_moving_it_is_there_when_one_goes_back() {
    let far = r#",{"id":"f2","kind":"floor","at":[18,5,0]},{"id":"l","kind":"lamp","at":[15,5,0]}"#;
    let mut w = world(&files(far));
    run(&mut w, 0.5, [0.0, 0.0]);
    run(&mut w, 4.0, [1.0, 0.1]);
    let fell = w.resource::<Past>().marks.iter().find_map(|m| if let Event::Fell(f) = &m.what { Some((m.at, f.clone())) } else { None }).expect("a fall");
    assert_eq!(fell.1.toward.as_deref(), Some("f2"));
    assert!(fell.1.from.x < 10.0 && fell.1.at.x > 10.0 && fell.1.at.z > -2.0, "{:?}", fell.1);
    assert_eq!(back::on_it(&mut w, "f2"), ["l".into()]);
    let falls = w.resource::<Past>().marks.iter().filter(|m| m.what.wrong()).count() as u64;
    let to = w.resource::<Past>().before_last(150);
    assert!(falls == 1 || to > fell.0, "after the fall before it");
    back::show(&mut w, fell.0 - 100);
    let way = w.resource::<Past>().way(600);
    assert!(way.len() > 3 && way.iter().all(|p| p.z > -2.0) && way.last() == Some(&fell.1.at), "{way:?}");
    back::show(&mut w, fell.0 - 150);
    let was = me(&mut w);
    let pack = Pack::read(&files(&far.replace("[18,5,0]", "[16,5,0]").replace("[15,5,0]", "[13,5,0]"))).expect("good");
    change(&mut w, Arc::new(pack)).expect("it can be changed");
    back::again(&mut w);
    assert!((me(&mut w) - was).length() < 1e-9 && at(&mut w, "f2").expect("there").x == 16.0);
    back::go_on(&mut w, false);
    run(&mut w, 0.1, [0.0, 0.0]);
    assert!(at(&mut w, "l").expect("there").x == 13.0);
}

#[test]
fn a_level_that_was_left_is_come_back_to() {
    let mut w = world(&starts::start("lantern-trail").expect("it is built in"));
    run(&mut w, 0.5, [0.0, 0.0]);
    let (first, was) = (w.resource::<Playing>().0.level.clone(), me(&mut w));
    play_world::go_to(&mut w, "snow-harbor");
    run(&mut w, 1.0, [0.0, 0.0]);
    assert_eq!(w.resource::<Playing>().0.level, "snow-harbor");
    back::show(&mut w, 20);
    assert_eq!(w.resource::<Playing>().0.level, first);
    assert!((me(&mut w) - was).length() < 0.05);
    back::go_on(&mut w, true);
    assert_eq!(w.resource::<Playing>().0.level, "snow-harbor");
}
