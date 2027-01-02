//! A small game made in memory: what stands, falls and travels, what the rules do, squares coming and going, and the
//! player that tries a game by itself.
#![allow(clippy::expect_used)]

use play_world::bevy_ecs::prelude::*;
use play_world::things::{Known, Rules};
use play_world::rules::{Ran, What};
use play_world::trial;
use play_world::{Folder, Happened, Held, Keys, Lit, Pack, Place, Player, Score, State, Thing, begin, change, start_again, step};
use std::sync::Arc;

const GAME: &str = r#"{"version":1,"name":"Test","play":"me","start":[1,1,0],"square":16,"reach":20}"#;
const ME: &str = r#"{"version":1,"name":"Me"}"#;
const FLOOR: &str = r##"{"version":1,"name":"Floor","look":{"objects":[{"kind":"cube","scale":[3,3,0.5],"at":[0,0,-0.5]}]},"body":{"as":"stays"}}"##;
const LAMP: &str = r##"{"version":1,"name":"Lamp","look":{"objects":[{"kind":"cylinder","at":[0,0,0.5],"scale":[0.1,0.1,0.5]}]},"body":{"as":"stays","near":0.8}}"##;
const CRATE: &str = r##"{"version":1,"name":"Crate","look":{"objects":[{"kind":"cube","scale":[0.3,0.3,0.3]}]},"body":{"as":"falls","kg":12}}"##;
const RULES: &str = r#"{"version":1,"rules":[
  {"when":{"touches":{"what":"lamp","first_time":true}},"do":[{"light":"it"},{"count":"lamps"}]},
  {"when":{"all_lit":"lamp"},"do":[{"say":"All lit"},"win"]},
  {"when":{"falls_below":-8},"do":["go_back"]}]}"#;

fn files(things: &str) -> Held {
    let mut held = Held::default();
    for (path, text) in [("game.json", GAME), ("kinds/me.json", ME), ("kinds/floor.json", FLOOR), ("kinds/lamp.json", LAMP), ("kinds/crate.json", CRATE), ("rules.json", RULES)] { held.0.insert(path.into(), text.into()); }
    held.0.insert("squares/0_0.json".into(), format!(r#"{{"version":1,"things":[{{"id":"floor","kind":"floor","at":[3,3,0]}}{things}]}}"#).into());
    held
}
fn world(files: &Held) -> World {
    let mut world = World::new();
    begin(&mut world, Arc::new(Pack::read(files).expect("a good game"))).expect("it starts");
    world
}
fn me(world: &mut World) -> Place { *world.query_filtered::<&Place, With<Player>>().single(world).expect("one player") }
fn thing(world: &mut World, id: &str) -> Option<Place> { world.query::<(&Place, &Thing)>().iter(world).find(|(_, t)| &*t.id == id).map(|(p, _)| *p) }
fn run(world: &mut World, seconds: f64, keys: Keys) {
    *world.resource_mut::<Keys>() = keys;
    for _ in 0..(seconds * 60.0) as usize { step(world) }
}

#[test]
fn it_stands_runs_and_jumps_as_high_as_it_says() {
    let mut w = world(&files(""));
    run(&mut w, 0.5, Keys::default());
    assert!(me(&mut w).at.z.abs() < 0.05, "{:?}", me(&mut w).at);
    let from = me(&mut w).at;
    run(&mut w, 0.5, Keys { go: [1.0, 0.0], jump: false, ..Keys::default() });
    let went = me(&mut w).at.x - from.x;
    assert!((1.7..2.15).contains(&went), "{went}");
    let mut top: f64 = 0.0;
    *w.resource_mut::<Keys>() = Keys { go: [0.0; 2], jump: true, ..Keys::default() };
    for _ in 0..60 { step(&mut w); top = top.max(me(&mut w).at.z) }
    assert!((1.05..1.3).contains(&top), "{top}");
    assert!(me(&mut w).at.z < 0.05, "it is down again, and holding the key does not jump twice");
}

#[test]
fn a_crate_is_pushed_and_a_wall_is_not() {
    let mut w = world(&files(r#",{"id":"c","kind":"crate","at":[3,1,0.3]},{"id":"wall","kind":"floor","at":[3,8.6,1]}"#));
    run(&mut w, 0.6, Keys { go: [1.0, 0.0], jump: false, ..Keys::default() });
    let c = thing(&mut w, "c").expect("the crate").at;
    assert!(c.x > 3.3 && c.z > 0.2, "{c:?}");
    run(&mut w, 2.0, Keys { go: [0.0, 1.0], jump: false, ..Keys::default() });
    assert!(me(&mut w).at.y < 5.4, "{:?}", me(&mut w).at);
}

#[test]
fn what_travels_takes_the_player_along() {
    let mut held = files(r#",{"id":"raft","kind":"floor","at":[3,9.2,0],"travels":{"by":[4,0,0],"seconds":4}}"#);
    held.0.insert("game.json".into(), GAME.replace("[1,1,0]", "[3,9.2,0.05]").into());
    let mut w = world(&held);
    run(&mut w, 2.0, Keys::default());
    let (raft, me) = (thing(&mut w, "raft").expect("the raft").at, me(&mut w).at);
    assert!((raft.x - 7.0).abs() < 0.05, "{raft:?}");
    assert!((me.x - raft.x).abs() < 0.15 && me.z.abs() < 0.1, "{me:?}");
    // Running on it goes as far over it as over the ground.
    run(&mut w, 0.3, Keys { go: [0.0, 1.0], jump: false, ..Keys::default() });
    let (raft, now) = (thing(&mut w, "raft").expect("the raft").at, self::me(&mut w).at);
    assert!((now.x - raft.x).abs() < 0.2 && (0.8..1.3).contains(&(now.y - me.y)), "{now:?} {raft:?}");
}

#[test]
fn falling_off_goes_back_to_firm_ground() {
    let mut w = world(&files(""));
    run(&mut w, 0.6, Keys::default());
    *w.resource_mut::<Keys>() = Keys { go: [-1.0, 0.0], jump: false, ..Keys::default() };
    let mut low: f64 = 0.0;
    for _ in 0..180 { step(&mut w); low = low.min(me(&mut w).at.z) }
    assert!(low < -7.0, "{low}");
    *w.resource_mut::<Keys>() = Keys::default();
    for _ in 0..180 { step(&mut w) }
    assert!(me(&mut w).at.z.abs() < 0.05);
}

#[test]
fn it_plays_the_game_to_its_end_the_same_every_time() {
    let held = files(r#",{"id":"near","kind":"lamp","at":[4.5,4.5,0]},{"id":"island","kind":"floor","at":[10.4,3,0.4]},{"id":"far","kind":"lamp","at":[11,4,0.4]}"#);
    let play = || trial::play(Arc::new(Pack::read(&held).expect("a good game")), 60.0).expect("it plays");
    let (a, b) = (play(), play());
    assert!(a.won, "{a:?}");
    assert_eq!(a.story.last().map(|s| s.1.as_str()), Some("All lit"));
    assert_eq!(a.seconds, b.seconds);
    assert_eq!(a.story, b.story);
}

#[test]
fn it_says_when_a_game_cannot_be_won() {
    let held = files(r#",{"id":"island","kind":"floor","at":[14,13,6]},{"id":"far","kind":"lamp","at":[14,13,6]}"#);
    let report = trial::play(Arc::new(Pack::read(&held).expect("a good game")), 60.0).expect("it plays");
    assert!(!report.won && report.stuck.as_deref().is_some_and(|s| s.contains("far")), "{report:?}");
}

#[test]
fn a_square_goes_and_comes_back_as_it_was_left() {
    let mut held = files(r#",{"id":"near","kind":"lamp","at":[2.2,1,0]},{"id":"c","kind":"crate","at":[5,5,0.3]}"#);
    held.0.insert("squares/9_0.json".into(), r#"{"version":1,"things":[{"id":"there","kind":"floor","at":[150,3,0]},{"id":"far","kind":"lamp","at":[151,4,0]}]}"#.into());
    let mut w = world(&held);
    assert!(thing(&mut w, "far").is_none(), "only what is near is there");
    run(&mut w, 0.4, Keys { go: [1.0, 0.0], jump: false, ..Keys::default() });
    assert_eq!(w.resource::<Score>().0, [1]);
    let c = thing(&mut w, "c").expect("the crate");
    play_world::player::put(&mut w, |_| Place { at: [150.0, 3.0, 0.1].into(), turn: Default::default() });
    run(&mut w, 0.2, Keys::default());
    assert!(thing(&mut w, "far").is_some() && thing(&mut w, "near").is_none());
    assert_eq!(*w.resource::<State>(), State::Going, "one is lit, and the one that was not near still counts");
    play_world::player::put(&mut w, |_| Place { at: [1.0, 4.0, 0.1].into(), turn: Default::default() });
    run(&mut w, 0.2, Keys::default());
    let lit: Vec<String> = w.query_filtered::<&Thing, With<Lit>>().iter(&w).map(|t| t.id.to_string()).collect();
    assert_eq!(lit, ["near"]);
    assert!(thing(&mut w, "c").expect("the crate").at.distance(c.at) < 0.02);
    // And from the beginning, nothing is.
    start_again(&mut w);
    assert!(w.resource::<Known>().changed.is_empty());
    assert_eq!(w.query_filtered::<&Thing, With<Lit>>().iter(&w).count(), 0);
}

#[test]
fn what_is_wrong_with_a_game_is_said() {
    let wrong = |path: &str, text: String| { let mut held = files(""); held.0.insert(path.into(), text.into()); Pack::read(&held).err().unwrap_or_default() };
    for (path, text, says) in [
        ("game.json", GAME.replace("\"me\"", "\"you\""), "kinds/you.json"),
        ("game.json", GAME.replace("\"version\":1", "\"version\":7"), "newer Play"),
        ("game.json", GAME.replace("\"name\"", "\"nmae\""), "nmae"),
        ("rules.json", RULES.replace("\"light\":\"it\"", "\"play\":\"chime\""), "no sound called “chime”"),
        ("rules.json", RULES.replace("[{\"say\":\"All lit\"},", "[{\"light\":\"it\"},"), "nothing is here"),
        ("squares/0_0.json", r#"{"version":1,"things":[{"id":"a","kind":"floor","at":[-1,0,0]}]}"#.into(), "stands in square -1_0"),
        ("squares/0_0.json", r#"{"version":1,"things":[{"id":"a","kind":"tree","at":[1,0,0]}]}"#.into(), "kinds/tree.json"),
    ] {
        let said = wrong(path, text);
        assert!(said.contains(says), "{path}: {said}");
    }
}

#[test]
fn a_rule_cannot_go_round_for_ever_and_a_big_field_stands() {
    let pack = Pack::read(&files("")).expect("a good game");
    let mut world = World::new();
    begin(&mut world, Arc::new(play_world::many::many(&pack, 3000, 10))).expect("it starts");
    let count = world.query::<&Thing>().iter(&world).count();
    assert!(count > 200, "{count}");
    assert!(!world.resource::<Rules>().0.rules.is_empty());
    for _ in 0..30 { step(&mut world) }
    world.resource_mut::<Happened>().0.clear();
}

/// Lantern Island itself: every file reads, and it can be played to its end, the same way twice.
#[test]
fn lantern_island_can_be_won() {
    let folder = Folder(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("games/lantern-island"));
    let pack = Arc::new(Pack::read(&folder).expect("it reads"));
    let report = trial::play(pack.clone(), 400.0).expect("it begins");
    assert!(report.won, "{report:?}");
    assert_eq!(report.seconds.to_bits(), trial::play(pack, 400.0).expect("again").seconds.to_bits());
}

#[test]
fn it_is_changed_while_it_plays() {
    let mut held = files(r#",{"id":"a","kind":"lamp","at":[2,1,0]},{"id":"b","kind":"lamp","at":[5,5,0]},{"id":"c","kind":"crate","at":[1,5,2]}"#);
    let mut w = world(&held);
    run(&mut w, 0.6, Keys { go: [0.3, 0.0], jump: false, ..Keys::default() });
    let (at, crate_at) = (me(&mut w).at, thing(&mut w, "c").expect("the crate").at);
    assert_eq!(w.resource::<Score>().0, [1], "the first lamp is lit");
    assert!(crate_at.z < 1.9, "the crate falls: {crate_at:?}");

    // A higher jump, a second lamp somewhere else, and one more rule before the others.
    held.0.insert("game.json".into(), GAME.replace(r#""square":16"#, r#""moves":{"jump":3},"square":16"#).into());
    held.0.insert("rules.json".into(), RULES.replacen("[", r#"[{"when":{"counted":{"what":"lamps","reaches":9}},"do":["win"]},"#, 1).into());
    let things = String::from_utf8(held.0["squares/0_0.json"].clone()).expect("text").replace("[5,5,0]", "[5,1,0]");
    held.0.insert("squares/0_0.json".into(), things.into());
    change(&mut w, Arc::new(Pack::read(&held).expect("still a good game"))).expect("it goes on");

    assert_eq!(me(&mut w).at, at, "the player stays where it is");
    assert_eq!(w.resource::<Score>().0, [1]);
    assert_eq!(w.query_filtered::<&Thing, With<Lit>>().iter(&w).map(|t| t.id.to_string()).collect::<Vec<_>>(), ["a"]);
    assert_eq!(thing(&mut w, "b").expect("the other lamp").at.y, 1.0);
    assert_eq!(thing(&mut w, "c").expect("the crate").at, crate_at, "what fell lies where it fell");
    // The first lamp is not counted twice.
    run(&mut w, 0.2, Keys::default());
    assert_eq!(w.resource::<Score>().0, [1]);
    let mut top: f64 = 0.0;
    *w.resource_mut::<Keys>() = Keys { go: [0.0; 2], jump: true, ..Keys::default() };
    for _ in 0..60 { step(&mut w); top = top.max(me(&mut w).at.z) }
    assert!(top > 2.7, "{top}");
    run(&mut w, 2.0, Keys { go: [1.0, 0.0], jump: false, ..Keys::default() });
    assert_eq!(*w.resource::<State>(), State::Won);
}

#[test]
fn every_start_is_a_good_game() {
    for name in play_world::starts::names() { Pack::read(&play_world::starts::start(name).expect(name)).expect(name); }
}

#[test]
fn every_game_has_the_same_sounds_and_its_own_come_first() {
    let mut held = files("");
    held.0.insert("sounds/coin.ogg".into(), b"OggS".to_vec());
    let pack = Pack::read(&held).expect("a good game");
    assert_eq!(pack.sounds["coin"], "sounds/coin.ogg");
    for (name, _) in play_world::sounds::LIBRARY.iter().filter(|(n, _)| *n != "coin") {
        assert!(play_world::sounds::bytes(&pack.sounds[*name]).is_some_and(|b| b.starts_with(b"OggS")), "{name}");
    }
}

/// A lamp that asks something back: a choice in a choice, something later, and what a rule says it did.
#[test]
fn a_rule_chooses_waits_and_says_which_way_it_went() {
    let rules = |does: &str| format!(r#"{{"version":1,"rules":[{{"when":{{"touches":{{"what":"lamp"}}}},"do":{does}}}]}}"#);
    let mut held = files(r#",{"id":"lamp","kind":"lamp","at":[2,1,0]}"#);
    held.0.insert("rules.json".into(), rules(r#"[{"count":"keys"},
        {"choose":{"if":{"counted":{"what":"keys","reaches":2}},"yes":[{"take":{"what":"keys","how_many":2}},{"say":"Open"}],"no":[{"choose":{"if":{"lit":"it"},"yes":[{"say":"Lit"}]}},{"say":"Two keys"}]}},
        {"wait":0.5},{"light":"it"}]"#).into());
    let mut w = world(&held);
    let heard = |w: &mut World| std::mem::take(&mut w.resource_mut::<Happened>().0);
    let words = |all: &[What]| all.iter().filter_map(|h| match h { What::Said(s) => Some(s.to_string()), _ => None }).collect::<Vec<_>>();
    let lit = |w: &mut World| w.query_filtered::<&Thing, With<Lit>>().iter(w).count();
    run(&mut w, 0.3, Keys { go: [1.0, 0.0], jump: false, ..Keys::default() });
    let all = heard(&mut w);
    assert_eq!(words(&all), ["Two keys"]);
    assert!(all.contains(&What::Ran(Ran { rule: 0, not: false, chose: vec![(0, false), (1, false)], lines: vec![], waits: true })), "{all:?}");
    assert_eq!(lit(&mut w), 0, "not yet");
    run(&mut w, 0.6, Keys::default());
    assert_eq!(lit(&mut w), 1);
    assert!(heard(&mut w).contains(&What::Ran(Ran { rule: 0, not: false, chose: vec![(0, false), (1, false)], lines: vec![], waits: false })));
    // Away and back again: the second key opens it, and both are used up.
    run(&mut w, 0.35, Keys { go: [-1.0, 0.0], jump: false, ..Keys::default() });
    run(&mut w, 0.9, Keys { go: [1.0, 0.0], jump: false, ..Keys::default() });
    assert_eq!(words(&heard(&mut w)), ["Open"]);
    assert_eq!(w.resource::<Score>().0, [0]);

    for (does, why) in [(r#"[{"choose":{"if":{"touches":{"what":"lamp"}},"yes":[]}}]"#, "“if” is one of"), (r#"[{"runs_away":"it"}]"#, "does not move by itself"), (r#"[{"wait":-1}]"#, "3600"), (r#"[{"choose":{"if":{"hearts_left":1}}}]"#, "no hearts")] {
        held.0.insert("rules.json".into(), rules(does).into());
        let wrong = Pack::read(&held).expect_err(does);
        assert!(wrong.contains(why), "{wrong}");
    }
}

#[test]
fn every_so_often_and_by_chance_are_the_same_each_time() {
    let mut held = files("");
    held.0.insert("rules.json".into(), r#"{"version":1,"rules":[{"when":{"every":0.25},"if":{"chance":0.5},"do":[{"count":"ticks"}]},{"when":{"every":1},"do":[{"count":"seconds"}]}]}"#.into());
    let played = || { let mut w = world(&held); run(&mut w, 60.5, Keys::default()); w.resource::<Score>().0.clone() };
    let one = played();
    assert_eq!(one[1], 60);
    assert!((90..150).contains(&one[0]), "about half of 242: {one:?}");
    assert_eq!(one, played());
}

#[test]
fn a_game_says_where_it_is_seen_from_and_the_rest_is_as_usual() {
    use play_world::files::{Camera, View};
    let seen = |camera: &str| {
        let mut held = files("");
        held.0.insert("game.json".into(), GAME.replace("\"square\"", &format!("{camera}\"square\"")).into());
        Pack::read(&held).map(|p| p.game.camera)
    };
    assert_eq!(seen(""), Ok(View::Behind.usual()));
    assert_eq!(seen(r#""camera":{"back":9},"#), Ok(Camera { back: 9.0, ..View::Behind.usual() }));
    assert_eq!(seen(r#""camera":{"view":"side","wide":30},"#), Ok(Camera { wide: 30.0, ..View::Side.usual() }));
    // Eyes are where they are.
    assert_eq!(seen(r#""camera":{"view":"eyes","back":4},"#).map(|c| c.back), Ok(0.0));
    assert!(seen(r#""camera":{"view":"moon"},"#).is_err() && seen(r#""camera":{"near":1},"#).is_err());
}

#[test]
fn someone_whose_model_is_not_made_yet_stands_there_unseen() {
    let mut held = files("");
    let kind = held.0.keys().find(|path| path.starts_with("kinds/")).unwrap().clone();
    held.0.insert(kind, r#"{"version":1,"name":"Ada","look":{"person":{"sex":0,"age":34,"wear":["tee"]}}}"#.as_bytes().to_vec());
    let pack = Pack::read(&held).expect("a good game");
    let look = &pack.kinds.iter().find(|k| k.name == "Ada").unwrap().look;
    assert!(look.person.is_some() && look.model.is_none());
}
