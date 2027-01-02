//! A film look picked while the small pictures of the looks are still being taken: two cameras then have a film in them.
//! It needs a window and something to draw with, which the checks on GitHub have not:
//! `cargo test --test looks -- --ignored` (without a screen, under `xvfb-run`).
#![expect(clippy::expect_used, reason = "a test says what went wrong by stopping")]
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Command, Stdio};

fn game(at: &Path, lens: &Value) {
    let put = |name: &str, what: Value| { let to = at.join(name); std::fs::create_dir_all(to.parent().expect("a folder")).expect("made"); std::fs::write(to, what.to_string()).expect("written") };
    let shape = |at: [f32; 3], scale: [f32; 3]| json!({ "objects": [{ "name": "It", "kind": "cube", "at": at, "scale": scale }] });
    put("game.json", json!({ "version": 1, "name": "Looks", "play": "you", "start": [0, 0, 0.1], "facing": 90, "hearts": 0, "camera": { "view": "behind" }, "sky": { "bounces": false }, "lens": lens }));
    put("rules.json", json!({ "version": 1, "rules": [] }));
    put("kinds/you.json", json!({ "version": 1, "name": "You", "look": shape([0.0, 0.0, 0.8], [0.3, 0.3, 0.8]), "body": { "as": "stays" } }));
    put("kinds/ground.json", json!({ "version": 1, "name": "Ground", "look": shape([0.0, 0.0, -0.5], [20.0, 20.0, 0.5]), "body": { "as": "stays" } }));
    put("squares/0_0.json", json!({ "version": 1, "things": [{ "id": "ground", "kind": "ground", "at": [0, 0, 0] }] }));
}

#[test]
#[ignore = "needs a window and something to draw with"]
fn a_look_is_picked_while_their_small_pictures_are_taken() {
    let dir = std::env::temp_dir().join(format!("play-looks-{}", std::process::id()));
    let lenses = [json!({ "look": "cinema", "much": 0.5 }), json!({ "look": "cinema", "much": 0.5, "focus": "you" }), json!({ "look": "cinema", "much": 0.5, "focus": "you", "corners": 0.3 })];
    for (i, l) in lenses.iter().enumerate() { game(&dir.join(i.to_string()), l) }
    let mut play = Command::new(env!("CARGO_BIN_EXE_mobius-play")).arg(dir.join("0")).args(["--live", "--full", "--size", "160x100"]).env("BEVY_ASSET_ROOT", env!("CARGO_MANIFEST_DIR")).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().expect("it starts");
    let mut ask = play.stdin.take().expect("it listens");
    let (mut small, mut changes) = (0, 0);
    for line in BufReader::new(play.stdout.take().expect("it speaks")).lines().map_while(Result::ok) {
        let Ok(said) = serde_json::from_str::<Value>(&line) else { continue };
        if said.get("ready").is_some() { writeln!(ask, "{}", json!({ "do": "views" })).expect("asked") }
        assert!(said.get("stopped").is_none(), "it stopped after {small} small pictures: {said}");
        if said.get("dots").is_none() { continue }
        small += 1;
        // The first five are of the views, and have no film.
        if let Some(to) = [None, Some(1), Some(0), Some(1), Some(2)].get(usize::max(small, 7) - 7).copied().flatten() { writeln!(ask, "{}", json!({ "do": "change", "files": dir.join(to.to_string()) })).expect("asked"); changes += 1 }
        if small == 11 { break }
    }
    let _ = (play.kill(), play.wait());
    let _ = std::fs::remove_dir_all(&dir);
    assert_eq!((small, changes), (11, 4), "it ended by itself");
}
