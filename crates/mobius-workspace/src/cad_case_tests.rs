use super::*;
use crate::cad;

const BOARDS: [(&str, &str); 3] = [("legs", include_str!("testdata/boards/legs.json")), ("flat", include_str!("testdata/boards/flat.json")), ("no-screws", include_str!("testdata/boards/no-screws.json"))];

/// A board with a button in the middle and one near its edge, every other kind of opening, and one on each side.
const BUSY: &str = r#"{ "name": "Player", "size": [60, 40], "corner": 0, "thick": 1.6, "holes": [{ "at": [4, 4], "d": 3.2 }, { "at": [56, 36], "d": 3.2 }],
  "parts": [
    { "name": "S1", "box": [[27, 17], [33, 23]], "high": 5, "under": 3 }, { "name": "S2", "box": [[1, 17], [7, 23]], "high": 5, "under": 3 },
    { "name": "BZ1", "box": [[38, 6], [50, 18]], "high": 9.5, "round": true, "under": 2 }, { "name": "J1", "box": [[20, 0.5], [30, 8]], "high": 11, "under": 2 }
  ],
  "openings": [
    { "name": "S1", "kind": "press", "at": [30, 20], "size": [3.5, 3.5], "side": "lid", "round": true }, { "name": "S2", "kind": "press", "at": [4, 20], "size": [3.5, 3.5], "side": "lid", "round": true },
    { "name": "BZ1", "kind": "sound", "at": [44, 12], "size": [12, 12], "side": "lid", "round": true }, { "name": "SW1", "kind": "slide", "at": [44, 30], "size": [8, 4], "side": "lid" },
    { "name": "RV1", "kind": "turn", "at": [15, 32], "size": [4, 4], "side": "lid", "round": true }, { "name": "", "kind": "something", "at": [22, 32], "size": [3, 2], "side": "lid" },
    { "name": "J1", "kind": "plug", "at": [25, 4], "size": [9, 6], "side": "top" }, { "name": "J2", "kind": "plug", "at": [30, 4], "size": [8, 8], "side": "bottom", "round": true },
    { "name": "J3", "kind": "plug", "at": [20, 4], "size": [6, 6], "side": "left", "round": true }, { "name": "J4", "kind": "plug", "at": [20, 4], "size": [6, 6], "side": "right", "round": true }
  ] }"#;

fn made(board: &str) -> (Value, cad::Built) {
    let text = case_from_json(board).unwrap();
    (serde_json::from_str(&text).unwrap(), cad::build(&text).unwrap())
}
/// Only these components of a part.
fn only(part: &Value, ids: &[&str]) -> cad::Built {
    let mut p = part.clone();
    for c in p["components"].as_array_mut().unwrap() { if !ids.contains(&c["id"].as_str().unwrap()) { c["hidden"] = json!(true) } }
    cad::build(&p.to_string()).unwrap()
}
/// How much two components are in one another, in mm³: the one, kept only where the other is.
fn shared(part: &Value, a: &str, b: &str) -> f64 {
    let (one, two) = (only(part, &[a]), only(part, &[b]));
    cad::overlap(&one, &two)
}

#[test]
fn a_case_is_a_base_a_lid_and_the_board_each_in_one_piece_and_none_inside_another() {
    for (name, board) in BOARDS.into_iter().chain([("busy", BUSY)]) {
        let (part, built) = made(board);
        assert!(built.problems.is_empty(), "{name}: {:?}", built.problems);
        let ids: Vec<&str> = part["components"].as_array().unwrap().iter().map(|c| c["id"].as_str().unwrap()).collect();
        assert_eq!(built.components.len(), ids.len(), "{name}");
        assert!(built.min[2].abs() < 1e-6, "{name}: it stands on the floor");
        for (i, a) in ids.iter().enumerate() {
            if *a != "parts" { assert_eq!(only(&part, &[a]).pieces, 1, "{name}: {a} is one piece"); }
            for b in &ids[i + 1..] {
                let v = shared(&part, a, b);
                assert!(v < 0.01, "{name}: {a} and {b} share {v} mm³");
            }
        }
    }
}

#[test]
fn the_board_lies_on_its_posts_with_room_round_it_and_the_openings_are_open() {
    let (part, built) = made(BOARDS[0].1);
    let of = |id: &str| built.components.iter().find(|c| c.id == id).unwrap();
    // 44 × 29 with half a millimeter round it and walls of two.
    assert!((of("base").max[0] - 24.5).abs() < 1e-3 && (of("base").max[1] - 17.0).abs() < 1e-3);
    assert_eq!(of("board").min[2], 5.0);
    // The wires come in over the board's left edge, 15.5 mm down it: 1 mm in front of the part's middle.
    let opening = part["shapes"].as_array().unwrap().iter().find(|s| s["name"] == "Opening, J1").unwrap();
    assert_eq!((opening["in"].as_str(), opening["op"].as_str()), (Some("base"), Some("cut")));
    assert_eq!(opening["at"][1], -1.0);
    assert!(opening["at"][0].as_f64().unwrap() < -22.0);
    // The same thing seen from outside: nothing of the base stands in a rod pushed in through it.
    let rod = |at: [f64; 3], size: [f64; 3]| cad::build(&json!({ "shapes": [{ "id": "r", "kind": "box", "size": size, "at": at }] }).to_string()).unwrap();
    assert!(cad::overlap(&only(&part, &["base"]), &rod([-23.5, -1.0, 7.7], [4.0, 9.0, 4.9])) < 1e-6);
    assert!(cad::overlap(&only(&part, &["base"]), &rod([23.5, -1.0, 7.7], [4.0, 9.0, 4.9])) > 10.0);
    // And the light: a rod down through the lid over it.
    assert!(cad::overlap(&only(&part, &["lid"]), &rod([-2.5, 1.5, 10.0], [3.5, 3.5, 20.0])) < 1e-6);
}

#[test]
fn a_button_deep_under_the_lid_gets_a_cap_that_cannot_fall_out() {
    let (part, built) = made(BUSY);
    let caps: Vec<&cad::Component> = built.components.iter().filter(|c| c.id.starts_with("cap")).collect();
    assert_eq!(caps.len(), 2);
    let lid = built.components.iter().find(|c| c.id == "lid").unwrap();
    let top = built.components.iter().find(|c| c.id == "board").unwrap().max[2];
    for c in caps {
        assert!((c.min[2] - (top + 5.0)).abs() < 1e-3, "it stands on the button");
        assert!((c.max[2] - lid.max[2] - 1.0).abs() < 1e-3, "it stands out for a finger");
        // Lifted a millimeter, its skirt meets the lid.
        let mut up = part.clone();
        for x in up["components"].as_array_mut().unwrap() { if x["id"] == c.id.as_str() { x["at"] = json!([0, 0, 1]) } }
        assert!(shared(&up, &c.id, "lid") > 0.5);
    }
}

#[test]
fn every_piece_prints_without_supports_lying_as_it_is_laid() {
    for (name, board) in BOARDS.into_iter().chain([("busy", BUSY)]) {
        let all = cad::prints(&case_from_json(board).unwrap(), &|_| None).unwrap();
        assert!(all.iter().all(|p| !p.name.contains("board")), "{name}: the board is not printed");
        for p in &all {
            let (over, base) = cad::print_areas(&p.built);
            assert!(over < 1.0, "{name}: {} hangs over by {over} mm²", p.name);
            // A cap stands on its top alone.
            assert!(base > if p.name.starts_with("Cap") { 15.0 } else { 900.0 }, "{name}: {} stands on {base} mm²", p.name);
            assert!(p.built.min[2].abs() < 1e-3);
        }
    }
}

#[test]
fn sizes_follow_the_named_ones_and_the_window_reads_the_same_sums() {
    // The window has the sums' only reader (cad-params.ts): its test works this file's out again and compares.
    let text = case_from_json(BUSY).unwrap();
    let kept = include_str!("testdata/boards/busy-case.json").replace("\r\n", "\n");
    if std::env::var_os("MOBIUS_WRITE_CASE").is_some() { std::fs::write(concat!(env!("CARGO_MANIFEST_DIR"), "/src/testdata/boards/busy-case.json"), &text).unwrap(); return }
    assert_eq!(text, kept, "run with MOBIUS_WRITE_CASE=1 to write it again");
}

#[test]
fn a_board_that_makes_no_sense_is_refused_in_words() {
    assert!(case_from_json("{").is_err());
    assert!(case_from_json(r#"{ "size": [2, 900] }"#).unwrap_err().contains("5 to 500 mm"));
    assert!(case_from_json(r#"{ "size": [40, 30], "parts": [{ "high": 1e9 }] }"#).is_err());
    // The least there can be still makes a case.
    assert_eq!(made(r#"{ "size": [40, 30] }"#).1.components.len(), 3);
}
