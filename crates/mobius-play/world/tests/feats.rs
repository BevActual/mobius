//! What one can do by a key of its own, hearts for anyone, and things that are made while it is played.
#![allow(clippy::expect_used)]

use play_world::bevy_ecs::prelude::*;
use play_world::feats::{self, Made};
use play_world::rules::What;
use play_world::{Happened, Hearts, Held, Keys, Pack, Place, Player, Score, Thing, Vector, back, begin, change, step, trial};
use std::sync::Arc;

const FLOOR: &str = r##"{"version":1,"name":"Floor","look":{"objects":[{"kind":"cube","scale":[12,12,0.5],"at":[0,0,-0.5]}]},"body":{"as":"stays"}}"##;
const SPARK: &str = r##"{"version":1,"name":"Spark","look":{"objects":[{"kind":"sphere","scale":[0.15,0.15,0.15]}]}}"##;
const COIN: &str = r##"{"version":1,"name":"Coin","look":{"objects":[{"kind":"sphere","scale":[0.15,0.15,0.15]}]},"body":{"as":"nothing","near":0.6}}"##;
const BOX: &str = r##"{"version":1,"name":"Box","look":{"objects":[{"kind":"cube","scale":[0.3,0.3,0.3],"at":[0,0,0.3]}]},"body":{"as":"falls","kg":8}}"##;
const WALL: &str = r##"{"version":1,"name":"Wall","look":{"objects":[{"kind":"cube","scale":[0.2,3,1.5],"at":[0,0,1.5]}]},"body":{"as":"stays"}}"##;
fn slime(mind: &str, hearts: &str) -> String { format!(r##"{{"version":1,"name":"Slime","look":{{"objects":[{{"kind":"sphere","scale":[0.4,0.4,0.5],"at":[0,0,0.5]}}]}},"body":{{"as":"stays"}},{mind}"hearts":{hearts}}}"##) }
const STILL: &str = r#""mind":{"alone":"stands","then":"nothing"},"#;
const COMES: &str = r#""mind":{"alone":"stands","then":"chases","sees":30,"speed":2.2},"#;
const CAN: &str = r#"[{"key":"left click","to":{"throw":{"what":"spark"}}},{"key":"shift","to":{"dash":{"far":4}},"rest":1},{"key":"e","to":"carry"},{"key":"q","to":{"swing":{"takes":2}}},{"key":"right click","to":"block"}]"#;
const CLICK: u32 = 1;
const SHIFT: u32 = 2;
const E: u32 = 4;
const Q: u32 = 8;
const RIGHT: u32 = 16;

fn files(slimes: &str, things: &str, rules: &str) -> Held {
    let mut held = Held::default();
    let game = r#"{"version":1,"name":"Test","play":"me","start":[12,12,0.02],"hearts":3}"#;
    let me = format!(r#"{{"version":1,"name":"Me","can":{CAN}}}"#);
    let square = format!(r#"{{"version":1,"things":[{{"id":"floor","kind":"floor","at":[12,12,0]}}{things}]}}"#);
    let rules = format!(r#"{{"version":1,"rules":[{rules}]}}"#);
    for (path, text) in [("game.json", game), ("kinds/me.json", &me), ("kinds/floor.json", FLOOR), ("kinds/spark.json", SPARK), ("kinds/coin.json", COIN), ("kinds/box.json", BOX), ("kinds/wall.json", WALL), ("kinds/slime.json", slimes), ("squares/0_0.json", &square), ("rules.json", &rules)] { held.0.insert(path.to_owned(), text.as_bytes().to_vec()); }
    held
}
fn pack(files: &Held) -> Arc<Pack> { Arc::new(Pack::read(files).expect("a good game")) }
fn world(files: &Held) -> World { let mut w = World::new(); begin(&mut w, pack(files)).expect("it starts"); run(&mut w, 0.3, Keys::default()); w }
fn run(w: &mut World, seconds: f64, keys: Keys) -> Vec<What> {
    *w.resource_mut::<Keys>() = keys;
    for _ in 0..(seconds * 60.0).round() as usize { let n = w.resource::<Happened>().0.len(); step(w); back::remember(w, n) }
    std::mem::take(&mut w.resource_mut::<Happened>().0)
}
fn press(feats: u32, aim: Option<[f64; 3]>) -> Keys { Keys { feats, aim, ..Keys::default() } }
fn me(w: &mut World) -> Vector { w.query_filtered::<&Place, With<Player>>().single(w).expect("one player").at }
fn at(w: &mut World, id: &str) -> Option<Vector> { w.query::<(&Place, &Thing)>().iter(w).find(|(_, t)| &*t.id == id).map(|(p, _)| p.at) }
fn kinds(w: &mut World, name: &str) -> usize { let k = w.resource::<play_world::Playing>().0.kind(name).expect("a kind"); feats::count(w, k) }
const S: &str = r#",{"id":"s","kind":"slime","at":[16,12,0.05]}"#;

#[test]
fn a_spark_takes_a_heart_and_the_last_one_bursts_it() {
    let rules = r#"{"when":{"hits":"slime"},"do":[{"count":"hits"}]},{"when":{"runs_out":"slime"},"do":[{"count":"slimes"}]},{"when":{"touches":{"what":"coin"}},"do":[{"vanish":"it"},{"count":"coins"}]}"#;
    let mut w = world(&files(&slime(STILL, r#"{"has":2,"leaves":"coin"}"#), S, rules));
    // Aimed a little beside it: near enough.
    let mut first = run(&mut w, 0.1, press(CLICK, Some([16.0, 12.3, 0.5])));
    first.extend(run(&mut w, 0.5, Keys::default()));
    assert!(first.iter().any(|h| matches!(h, What::Threw(..))) && first.contains(&What::Hurt("s".into(), 1)), "{first:?}");
    assert!(at(&mut w, "s").expect("still there").x > 16.05, "it gives way");
    let mut then = run(&mut w, 0.1, press(CLICK, Some([16.0, 12.0, 0.5])));
    then.extend(run(&mut w, 0.5, Keys::default()));
    assert!(then.iter().any(|h| matches!(h, What::Ended { bursts: true, .. })), "{then:?}");
    run(&mut w, 1.0, Keys::default());
    assert_eq!((at(&mut w, "s"), kinds(&mut w, "coin"), kinds(&mut w, "spark")), (None, 1, 0));
    run(&mut w, 1.6, Keys { go: [1.0, 0.0], ..Keys::default() });
    assert_eq!(w.resource::<Score>().0, [2, 1, 1], "hits, slimes, coins");
    assert!(w.resource::<Made>().all.is_empty());
}

#[test]
fn nothing_is_hit_through_a_wall_or_behind_one() {
    let walled = format!(r#"{S},{{"id":"w","kind":"wall","at":[14,12,0]}}"#);
    let mut w = world(&files(&slime(STILL, r#"{"has":1}"#), &walled, ""));
    run(&mut w, 1.0, press(CLICK, Some([16.0, 12.0, 0.5])));
    assert!(at(&mut w, "s").is_some());
    let mut w = world(&files(&slime(STILL, r#"{"has":1}"#), S, ""));
    run(&mut w, 1.0, press(CLICK, Some([8.0, 12.0, 0.5])));
    assert!(at(&mut w, "s").is_some());
}

#[test]
fn a_dash_goes_far_and_rests_and_a_swing_hits_who_is_near() {
    let mut w = world(&files(&slime(STILL, r#"{"has":2}"#), S, ""));
    let keys = Keys { feats: SHIFT, go: [1.0, 0.0], ..Keys::default() };
    run(&mut w, 0.2, keys);
    let x = me(&mut w).x;
    assert!((15.0..16.5).contains(&x) || (x - 12.0) > 2.5, "{x}");
    run(&mut w, 0.1, Keys::default());
    let more = run(&mut w, 0.1, keys);
    assert!(!more.contains(&What::Dashed), "it rests");
    play_world::player::put(&mut w, |_| Place { at: [14.9, 12.0, 0.02].into(), turn: Default::default() });
    let hit = run(&mut w, 0.1, press(Q, None));
    assert!(hit.contains(&What::Hurt("s".into(), 0)), "{hit:?}");
}

#[test]
fn a_box_is_carried_put_down_and_thrown() {
    let mut w = world(&files(&slime(STILL, r#"{"has":1}"#), r#",{"id":"b","kind":"box","at":[13,12,0]},{"id":"s","kind":"slime","at":[19,12,0.05]}"#, ""));
    let up = run(&mut w, 0.1, press(E, None));
    assert!(up.contains(&What::PickedUp("b".into())), "{up:?}");
    run(&mut w, 1.0, Keys { go: [0.0, 1.0], ..Keys::default() });
    assert!(at(&mut w, "b").expect("carried").distance(me(&mut w)) < 1.4);
    run(&mut w, 0.4, Keys::default());
    run(&mut w, 0.1, press(E, None));
    run(&mut w, 1.5, Keys::default());
    let lies = at(&mut w, "b").expect("down");
    assert!(lies.z.abs() < 0.1, "{lies:?}");
    // Up again, along to the slime's line, and thrown at it on the run.
    run(&mut w, 0.1, press(E, None));
    play_world::player::put(&mut w, |_| Place { at: [14.5, 12.0, 0.02].into(), turn: Default::default() });
    run(&mut w, 0.3, Keys { go: [1.0, 0.0], ..Keys::default() });
    let hit = run(&mut w, 1.2, Keys { go: [1.0, 0.0], feats: E, ..Keys::default() });
    assert!(hit.contains(&What::Hurt("s".into(), 0)), "{hit:?}");
}

#[test]
fn blocking_holds_off_what_comes_from_ahead() {
    let hurts = r#"{"when":{"touches":{"what":"slime"}},"do":["lose_heart"]}"#;
    let mut w = world(&files(&slime(COMES, r#"{"has":1}"#), S, hurts));
    let held = run(&mut w, 3.0, press(RIGHT, None));
    assert!(held.contains(&What::Blocked) && w.resource::<Hearts>().0 == 3, "{held:?}");
    let mut w = world(&files(&slime(COMES, r#"{"has":1}"#), S, hurts));
    run(&mut w, 3.0, Keys::default());
    assert!(w.resource::<Hearts>().0 < 3);
}

const GATES: &str = r#",{"id":"g1","kind":"wall","at":[21,12,0],"turn":[0,0,180]},{"id":"g2","kind":"wall","at":[3,12,0]}"#;
const WAVES: &str = r#"{"when":{"every":0.5},"do":[{"make":{"what":"slime","at":"wall","most":4}}]},{"when":{"runs_out":"slime"},"do":[{"count":"slimes"}]},{"when":{"counted":{"what":"slimes","reaches":6}},"do":["win"]},{"when":{"touches":{"what":"slime"}},"do":["lose_heart"]}"#;

#[test]
fn more_come_from_any_gate_but_never_too_many() {
    let mut w = world(&files(&slime(STILL, r#"{"has":1}"#), GATES, WAVES));
    run(&mut w, 8.0, Keys::default());
    assert_eq!(kinds(&mut w, "slime"), 4);
    let all: Vec<f64> = w.query::<(&Thing, &Place)>().iter(&w).filter(|(t, _)| feats::made(&t.id)).map(|(_, p)| p.at.x).collect();
    assert!(all.iter().any(|x| *x < 6.0) && all.iter().any(|x| *x > 18.0), "{all:?}");
    // A change of the game's files while it is played keeps them, and the same keys make the same game.
    change(&mut w, pack(&files(&slime(STILL, r#"{"has":3}"#), GATES, WAVES))).expect("it changes");
    assert_eq!(kinds(&mut w, "slime"), 4);
}

#[test]
fn what_was_made_and_hurt_is_as_it_was_when_one_looks_back() {
    let mut w = world(&files(&slime(STILL, r#"{"has":3}"#), &format!("{GATES}{S}"), WAVES));
    w.insert_resource(back::Past::default());
    run(&mut w, 1.0, Keys::default());
    let (then, many) = (w.resource::<back::Past>().now, kinds(&mut w, "slime"));
    run(&mut w, 3.0, press(CLICK, Some([16.0, 12.0, 0.5])));
    assert!(at(&mut w, "s").is_none() && kinds(&mut w, "slime") > many - 1);
    assert!(back::show(&mut w, then));
    assert_eq!((at(&mut w, "s").is_some(), kinds(&mut w, "slime")), (true, many));
    back::go_on(&mut w, false);
    let again = run(&mut w, 0.6, press(CLICK, Some([16.0, 12.0, 0.5])));
    assert!(again.contains(&What::Hurt("s".into(), 2)), "{again:?}");
}

#[test]
fn a_key_of_a_rule_and_a_script_make_things() {
    let mut f = files(&slime(STILL, r#"{"has":2}"#), S, r#"{"when":{"pressed":"g"},"do":[{"make":{"what":"box","at":"you"}}]},{"when":{"pressed":"h"},"do":[{"run":"more"}]}"#);
    f.0.insert("scripts/more.js".into(), b"const s = make(\"slime\", {x: 10, y: 10, z: 0.1});\nhurt(s);\nset(\"left\", heartsOf(s));\nset(\"all\", howMany(\"slime\"));\n".to_vec());
    let mut w = world(&f);
    run(&mut w, 0.1, press(32, None));
    assert_eq!(kinds(&mut w, "box"), 1);
    let did = run(&mut w, 0.1, press(64, None));
    assert_eq!((kinds(&mut w, "slime"), w.resource::<Score>().0.clone()), (2, vec![1, 2]), "{did:?}");
}

#[test]
fn a_game_of_waves_is_played_and_won_by_itself() {
    let report = trial::play(pack(&files(&slime(COMES, r#"{"has":2}"#), GATES, WAVES)), 120.0).expect("it plays");
    assert!(report.won, "{report:?}");
}

#[test]
fn ember_court_is_won_and_what_it_shows_is_read() {
    use play_world::files::{BarOf, Effect, Moment, Shows};
    let held = play_world::starts::start("ember-court").expect("Ember Court");
    let p = pack(&held);
    assert!(matches!(p.game.screen.as_ref().map(|s| &s[2].show), Some(Shows::Bar(BarOf::Hearts(k))) if k == "slime-big"));
    assert_eq!(p.kinds[p.kind("brazier").expect("a kind")].feels[&Moment::Always].show, Effect::Fire);
    let report = trial::play(p, 180.0).expect("it plays");
    assert!(report.won, "{report:?}");
    // What the screen shows has to be there.
    for (show, says) in [(r#"{"bar":{"hearts":"coin"}}"#, "has none in its kind"), (r#"{"button":{"key":"x"}}"#, "nothing is done by “x”"), (r#"{"bar":{"count":{"what":"coins","full":0}}}"#, "1 or more")] {
        let mut held = held.clone();
        let mut game: serde_json::Value = serde_json::from_slice(&held.0["game.json"]).expect("json");
        game["screen"] = serde_json::from_str(&format!(r#"[{{"show":{show}}}]"#)).expect("json");
        held.0.insert("game.json".into(), game.to_string().into_bytes());
        let why = Pack::read(&held).expect_err("it is wrong");
        assert!(why.contains(says), "{why}");
    }
}

#[test]
fn windmill_run_is_won_over_its_seesaw_past_its_straw_men() {
    let p = pack(&play_world::starts::start("windmill-run").expect("Windmill Run"));
    // It is longer than one sees at once, and its seesaw is the only way over the last gap.
    assert!(p.stands().any(|s| s.id == "flag-1" && s.at[0] > 45.0));
    let report = trial::play(p, 90.0).expect("it plays");
    assert!(report.won && report.falls == 0, "{report:?}");
}

#[test]
fn kiln_yard_is_won_before_its_people_are_made() {
    let p = pack(&play_world::starts::start("kiln-yard").expect("Kiln Yard"));
    assert!(p.kinds.iter().filter(|k| k.look.person.is_some() && k.look.model.is_none()).count() == 3);
    let report = trial::play(p, 90.0).expect("it plays");
    assert!(report.won && report.falls == 0, "{report:?}");
}

#[test]
fn what_cannot_be_is_named() {
    for (slimes, can, rules, says) in [
        (slime(STILL, r#"{"has":0}"#), CAN, "", "from 1 to 1000 hearts"),
        (slime(STILL, r#"{"has":1,"leaves":"gold"}"#), CAN, "", "“gold”"),
        (slime(STILL, r#"{"has":1}"#), r#"[{"key":"w","to":"block"}]"#, "", "“w” is not a key"),
        (slime(STILL, r#"{"has":1}"#), r#"[{"key":"e","to":"block"},{"key":"e","to":"carry"}]"#, "", "two things are done by “e”"),
        (slime(STILL, r#"{"has":1}"#), CAN, r#"{"when":{"runs_out":"box"},"do":["win"]}"#, "has no “hearts”"),
        (slime(STILL, r#"{"has":1}"#), CAN, r#"{"when":{"every":1},"do":[{"make":{"what":"box"}}]}"#, "“it” is what was touched"),
        (r#"{"version":1,"name":"Slime","look":{"sways":2}}"#.into(), CAN, "", "“sways” is from 0 to 1"),
    ] {
        let mut f = files(&slimes, "", rules);
        f.0.insert("kinds/me.json".into(), format!(r#"{{"version":1,"name":"Me","can":{can}}}"#).into_bytes());
        let why = Pack::read(&f).expect_err("it is wrong");
        assert!(why.contains(says), "{why}");
    }
}

#[test]
fn who_goes_limp_falls_over_and_is_no_thing_any_more() {
    let rules = r#"{"when":{"runs_out":"slime"},"do":[{"count":"slimes"}]}"#;
    let mut w = world(&files(&slime(STILL, r#"{"has":1,"then":"goes_limp","lies":2.5,"leaves":"coin"}"#), S, rules));
    w.insert_resource(back::Past::default());
    run(&mut w, 0.1, press(CLICK, Some([16.0, 12.0, 0.5])));
    run(&mut w, 1.2, Keys::default());
    let lies = |w: &mut World| w.query::<(&play_world::fallen::Fallen, &Place)>().iter(w).map(|(_, p)| *p).collect::<Vec<_>>();
    let there = lies(&mut w);
    assert!(there.len() == 1 && at(&mut w, "s").is_none() && w.resource::<Score>().0 == [1] && kinds(&mut w, "coin") == 1);
    assert!(there[0].at.x > 16.3 && (there[0].turn * Vector::Z).z < 0.7, "pushed away and over: {:?}", there[0]);
    // One walks through it.
    run(&mut w, 0.9, Keys { go: [1.0, 0.0], ..Keys::default() });
    assert!(me(&mut w).x > 15.5, "{}", me(&mut w));
    let last = run(&mut w, 1.0, Keys::default());
    assert!(lies(&mut w).is_empty() && last.iter().any(|h| matches!(h, What::Ended { bursts: false, .. })));
    assert!(back::show(&mut w, 3));
    back::go_on(&mut w, false);
    assert!(at(&mut w, "s").is_some() && lies(&mut w).is_empty());
}
