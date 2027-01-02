//! Flat games: painted ground, running and jumping on it, ledges, ladders, those that move by themselves, and winning one.
#![allow(clippy::unwrap_used)]

use play_world::files::FIRST;
use play_world::{DT, Files, Held, Keys, Moving, Pack, Place, Player, Vector, trial};
use play_world::bevy_ecs::prelude::*;
use serde_json::{Value, json};
use std::sync::Arc;

fn held(rows: &[&str], more: &[(&str, Value)]) -> Held {
    let drawn = |wide: f64, high: f64, pic: &str| json!({ "wide": wide, "high": high, "moves": { "stand": { "picture": pic } } });
    let mut held = Held::default();
    let mut put = |path: &str, v: &Value| { held.0.insert(path.into(), v.to_string().into_bytes()); };
    put("game.json", &json!({ "version": 1, "name": "Flat", "play": "fox", "start": [1.5, 0, 1], "flat": {}, "moves": { "speed": 5, "jump": 2.2 } }));
    put("kinds/fox.json", &json!({ "version": 1, "name": "Fox", "look": { "drawn": drawn(1.4, 1.0, "pictures/p.png") } }));
    put("kinds/acorn.json", &json!({ "version": 1, "name": "Acorn", "look": { "drawn": drawn(0.5, 0.5, "pictures/p.png") }, "body": { "near": 0.5 } }));
    put("kinds/meadow.json", &json!({ "version": 1, "name": "Meadow", "look": { "ground": { "picture": "pictures/p.png" } }, "body": { "ground": "grass" } }));
    put("kinds/ledge.json", &json!({ "version": 1, "name": "Ledge", "look": { "ground": { "picture": "pictures/p.png" } }, "body": { "from_below": true } }));
    put("kinds/ladder.json", &json!({ "version": 1, "name": "Ladder", "look": { "ground": { "picture": "pictures/p.png" } }, "body": { "climb": true } }));
    put("kinds/snail.json", &json!({ "version": 1, "name": "Snail", "look": { "drawn": drawn(0.9, 0.6, "pictures/p.png") }, "body": { "as": "stays" }, "mind": { "sees": 5, "speed": 2 } }));
    put("flat.json", &json!({ "version": 1, "letters": { "#": "meadow", "=": "ledge", "H": "ladder" }, "rows": rows, "layers": [{ "name": "Sky", "picture": "pictures/p.png", "away": 400, "high": 12 }] }));
    put("rules.json", &json!({ "version": 1, "rules": [
        { "when": { "touches": { "what": "acorn", "first_time": true } }, "do": [{ "count": "acorns" }, { "vanish": "it" }] },
        { "when": { "counted": { "what": "acorns", "reaches": 3 } }, "do": ["win"] },
        { "when": { "falls_below": -3 }, "do": ["go_back"] } ] }));
    for (path, v) in more { put(path, v) }
    held.0.insert("pictures/p.png".into(), Vec::new());
    held
}
fn begin(held: &Held) -> World {
    let mut world = World::new();
    play_world::begin(&mut world, Arc::new(Pack::read(held).unwrap())).unwrap();
    world
}
fn who(world: &mut World) -> (Vector, Player) { world.query::<(&Place, &Player)>().iter(world).next().map(|(p, w)| (p.at, w.clone())).unwrap() }
fn hold(world: &mut World, go: f64, up: f64, jump: bool, seconds: f64) {
    for _ in 0..(seconds / DT) as usize { *world.resource_mut::<Keys>() = Keys { go: [go, 0.3], jump, drive: [go, up], ..Keys::default() }; play_world::step(world) }
}

#[test]
fn one_stands_on_painted_ground_and_keeps_to_the_sheet() {
    let mut w = begin(&held(&["......#...", "##########"], &[]));
    hold(&mut w, 0.0, 0.0, false, 0.5);
    let (at, p) = who(&mut w);
    assert!(p.grounded && (at.z - 1.0).abs() < 0.05, "{at}");
    hold(&mut w, 1.0, 0.0, false, 2.0);
    let (at, _) = who(&mut w);
    // Up to the wall, and never off the sheet.
    assert!(at.x > 5.2 && at.x < 6.0 && at.y == 0.0, "{at}");
}

#[test]
fn a_ledge_is_come_through_from_below_and_left_downwards() {
    let mut w = begin(&held(&["===...", "......", "######"], &[]));
    hold(&mut w, 0.0, 0.0, false, 0.3);
    hold(&mut w, 0.0, 0.0, true, 1.5);
    let (at, p) = who(&mut w);
    assert!(p.grounded && (at.z - 3.0).abs() < 0.05, "{at}");
    hold(&mut w, 0.0, -1.0, false, 1.0);
    let (at, p) = who(&mut w);
    assert!(p.grounded && (at.z - 1.0).abs() < 0.05, "{at}");
}

#[test]
fn a_second_jump_goes_higher_and_there_is_no_third() {
    let high = |jumps: u32| {
        let mut w = begin(&held(&["######"], &[("game.json", json!({ "version": 1, "name": "Flat", "play": "fox", "start": [1.5, 0, 1], "flat": {}, "moves": { "speed": 5, "jump": 2, "jumps": jumps } }))]));
        hold(&mut w, 0.0, 0.0, false, 0.3);
        let mut top = 0.0f64;
        for n in 0..240 { hold(&mut w, 0.0, 0.0, n % 27 < 25 && n < 110, DT * 1.01); top = top.max(who(&mut w).0.z - 1.0) }
        top
    };
    let (one, two) = (high(1), high(2));
    assert!((one - 2.0).abs() < 0.15 && two > 3.5 && two < 4.2, "{one} {two}");
}

#[test]
fn a_ladder_is_climbed_and_stood_on() {
    let mut w = begin(&held(&[".H....", ".H....", ".H....", "######"], &[]));
    hold(&mut w, 0.0, 0.0, false, 0.3);
    hold(&mut w, 0.0, 1.0, false, 0.4);
    let (at, p) = who(&mut w);
    assert!(p.moving == Moving::Climbs && at.z > 1.8, "{at} {:?}", p.moving);
    // Held still, it stays where it is.
    hold(&mut w, 0.0, 0.0, false, 0.5);
    assert!((who(&mut w).0.z - at.z).abs() < 0.15);
    hold(&mut w, 0.0, 1.0, false, 2.0);
    hold(&mut w, 0.0, 0.0, false, 0.5);
    let (at, p) = who(&mut w);
    assert!(p.grounded && (at.z - 4.0).abs() < 0.06, "{at}");
    hold(&mut w, 0.0, -1.0, false, 2.0);
    let (at, p) = who(&mut w);
    assert!(p.grounded && (at.z - 1.0).abs() < 0.06 && p.moving == Moving::Stands, "{at} {:?}", p.moving);
}

#[test]
fn one_that_moves_by_itself_turns_back_at_an_edge_and_comes_after_you() {
    let snail = |at: f64| json!({ "version": 1, "things": [{ "id": "s", "kind": "snail", "at": [at, 0, 1], "round": [[3, 0, 0]] }] });
    let mut w = begin(&held(&["##############..####"], &[("squares/0_0.json", snail(10.0))]));
    let (mut low, mut high) = (f64::MAX, f64::MIN);
    for _ in 0..900 { hold(&mut w, 0.0, 0.0, false, DT * 1.01); let at = w.query::<(&Place, &play_world::Mind)>().iter(&w).next().map(|(p, _)| p.at).unwrap(); assert!(at.y == 0.0 && at.z > 0.9, "{at}"); (low, high) = (low.min(at.x), high.max(at.x)) }
    assert!(low > 9.5 && high > 12.3 && high < 14.0, "{low} {high}");
    let mut w = begin(&held(&["##############..####"], &[("squares/0_0.json", snail(5.5))]));
    hold(&mut w, 0.0, 0.0, false, 4.0);
    let at = w.query::<(&Place, &play_world::Mind)>().iter(&w).next().map(|(p, _)| p.at).unwrap();
    assert!(at.x < 3.5, "{at}");
}

#[test]
fn mobius_wins_a_flat_game_with_a_gap_a_ledge_and_a_jump_on_a_jump() {
    let things = json!({ "version": 1, "things": [
        { "id": "a1", "kind": "acorn", "at": [6.5, 0, 1.2] }, { "id": "a2", "kind": "acorn", "at": [10.5, 0, 4.2] }, { "id": "a3", "kind": "acorn", "at": [17.5, 0, 4.2] } ] });
    let game = json!({ "version": 1, "name": "Flat", "play": "fox", "start": [1.5, 0, 1], "flat": {}, "moves": { "speed": 5, "jump": 1.9, "jumps": 2 } });
    let held = held(&["................###", ".........====......", "...................", "####..#######..####"], &[("squares/0_0.json", things), ("game.json", game)]);
    let report = trial::play(Arc::new(Pack::read(&held).unwrap()), 90.0).unwrap();
    assert!(report.won, "{report:?}");
}

#[test]
fn what_a_sheet_cannot_be_is_named() {
    let bad = |rows: &[&str], more: &[(&str, Value)]| Pack::read(&held(rows, more)).unwrap_err();
    assert!(bad(&["##?"], &[]).contains("flat.json: row 1 has “?”"));
    assert!(bad(&["##"], &[("game.json", json!({ "version": 1, "name": "F", "play": "fox", "start": [0, 0, 1] }))]).contains("flat"));
    assert!(bad(&["##"], &[("flat.json", json!({ "version": 1, "letters": { "#": "fox" }, "rows": ["#"] }))]).contains("no “ground”"));
    let level = held(&["##"], &[("levels/cave/level.json", json!({ "version": 1, "name": "Cave", "start": [0.5, 0, 1] })), ("levels/cave/flat.json", json!({ "version": 1, "letters": { "#": "meadow" }, "rows": ["#####"] }))]);
    assert!(level.list("levels").len() == 1);
    let pack = Pack::read(&level).unwrap();
    let cave = pack.at("cave").unwrap();
    assert_eq!((cave.painted.0.len(), cave.sheet.layers.len(), pack.at(FIRST).unwrap().painted.0.len()), (5, 1, 2));
}

/// A game with one more picture, and its owl drawn as that.
fn drawn_as(svg: &str) -> Result<Pack, String> {
    let mut held = play_world::starts::start("acorn-wood").unwrap();
    held.0.insert("pictures/owl.svg".into(), svg.as_bytes().to_vec());
    held.0.insert("kinds/owl.json".into(), br#"{"version":1,"name":"Owl","look":{"drawn":{"wide":1,"high":1,"moves":{"stand":{"picture":"pictures/owl.svg"}}}},"body":{"near":0.9}}"#.to_vec());
    Pack::read(&held)
}
#[test]
fn a_picture_can_be_written() {
    let svg = |inner: &str| format!(r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">{inner}</svg>"#);
    drawn_as(&svg(r#"<circle cx="5" cy="5" r="4" fill="purple"/>"#)).unwrap();
    for (bad, why) in [(svg("<text>Hoo</text>"), "words"), (svg(""), "nothing drawn"), (svg("<circle"), "can't be read"), ("png".into(), "can't be read"),
        // It reaches nothing outside itself.
        (svg(r#"<image href="/etc/hostname" width="10" height="10"/>"#), "nothing drawn"), (svg(r#"<image href="other.svg" width="10" height="10"/>"#), "nothing drawn")] {
        let said = drawn_as(&bad).err().unwrap();
        assert!(said.starts_with("pictures/owl.svg: ") && said.contains(why), "{said}");
    }
}

/// What docs/agent/play.md says of flat games is so.
#[test]
fn the_guide_is_right_about_flat_games() {
    let guide = include_str!("../../../../docs/agent/play.md").replace("\r\n", "\n");
    let said = guide.split("```json\n").filter_map(|b| b.split("```").next()).find(|b| b.contains("\"rows\"")).unwrap().replace(".svg", ".png").replace("sky.png", "sky.jpg");
    let mut held = play_world::starts::start("acorn-wood").unwrap();
    held.0.insert("flat.json".into(), said.into_bytes());
    let pack = Pack::read(&held).unwrap();
    let top = |x: i32| (-9..9).rev().find(|z| pack.painted.is((x, *z)).is_some()).map(|z| z + 1);
    assert_eq!((top(0), top(6), top(7), top(10), top(16)), (Some(1), Some(3), Some(3), Some(1), Some(3)));
    // Whether a gap so wide, to ground so much higher, is crossed.
    let crosses = |jumps: u32, wide: i32, up: i32| {
        let mut pack = pack.clone();
        (pack.game.moves.speed, pack.game.moves.jump, pack.game.moves.jumps) = (6.4, 2.3, jumps);
        let k = pack.kind("meadow").unwrap();
        let ground = (-5..0).map(|x| ((x, 0), k)).chain((wide..wide + 9).flat_map(|x| (0..=up).map(move |z| ((x, z), k)))).collect();
        let all = play_world::flat::reaches(&pack, &play_world::flat::Painted(ground), Vector::new(0.0, 0.0, 1.0), 1.0, play_world::flat::Figure::of(&pack)).unwrap();
        all.1 && (all.0.last().unwrap().z - f64::from(up) - 1.0).abs() < 1e-6
    };
    assert!(crosses(2, 4, 0) && crosses(2, 4, 3) && crosses(1, 3, 0) && crosses(1, 3, 1));
    assert!(!crosses(1, 9, 0) && !crosses(2, 2, 6));
}
