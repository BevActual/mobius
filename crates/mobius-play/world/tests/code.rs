//! Rules written as code: what is read, what it does, and that it waits, is gone back to and never hangs.
#![allow(clippy::expect_used)]

use play_world::bevy_ecs::prelude::*;
use play_world::rules::What;
use play_world::{Happened, Held, Keys, Lit, Pack, Place, Player, Score, Thing, Vector, back, begin, step};
use std::sync::Arc;

const FLOOR: &str = r##"{"version":1,"name":"Floor","look":{"objects":[{"kind":"cube","scale":[8,8,0.5],"at":[0,0,-0.5]}]},"body":{"as":"stays"}}"##;
const LAMP: &str = r##"{"version":1,"name":"Lamp","look":{"objects":[{"kind":"cylinder","at":[0,0,0.5],"scale":[0.1,0.1,0.5]}]},"body":{"as":"stays","near":0.8}}"##;
const DOOR: &str = r##"{"version":1,"name":"Door","look":{"objects":[{"kind":"cube","scale":[0.2,1,1.5],"at":[0,0,1.5]}]},"body":{"as":"stays"}}"##;

/// A floor with a lamp at the start, whose touch runs the code, a second lamp and a door further off.
fn files(code: &str) -> Held {
    let mut held = Held::default();
    for (path, text) in [("game.json", r#"{"version":1,"name":"Test","play":"me","start":[2,2,0.02],"hearts":3}"#), ("kinds/me.json", r#"{"version":1,"name":"Me"}"#), ("kinds/floor.json", FLOOR), ("kinds/lamp.json", LAMP), ("kinds/door.json", DOOR),
        ("rules.json", r#"{"version":1,"rules":[{"when":{"touches":{"what":"lamp"}},"do":[{"run":"lamp"},"shake"]}]}"#), ("scripts/lamp.js", code),
        ("squares/0_0.json", r#"{"version":1,"things":[{"id":"floor","kind":"floor","at":[6,6,0]},{"id":"a","kind":"lamp","at":[2.5,2,0]},{"id":"b","kind":"lamp","at":[9,9,0]},{"id":"door","kind":"door","at":[6,2,0]}]}"#)] { held.0.insert(path.into(), text.into()); }
    held
}
fn world(code: &str) -> World {
    let mut world = World::new();
    begin(&mut world, Arc::new(Pack::read(&files(code)).expect("a good game"))).expect("it starts");
    world
}
fn run(w: &mut World, seconds: f64) -> Vec<What> {
    *w.resource_mut::<Keys>() = Keys::default();
    for _ in 0..(seconds * 60.0) as usize { step(w) }
    std::mem::take(&mut w.resource_mut::<Happened>().0)
}
fn said(all: &[What]) -> Vec<String> { all.iter().filter_map(|h| match h { What::Said(s) => Some(s.to_string()), What::Wrong(s) => Some(format!("! {s}")), _ => None }).collect() }
fn says(code: &str) -> Vec<String> { said(&run(&mut world(code), 0.2)) }
fn at(w: &mut World, id: &str) -> Vector { w.query::<(&Place, &Thing)>().iter(w).find(|(_, t)| &*t.id == id).expect(id).0.at }

#[test]
fn it_works_things_out_as_javascript_does() {
    for (code, out) in [
        ("say(1 + 2 * 3 - 4 / 2)", "5"), ("say(2 ** 3 ** 2)", "512"), ("say(-7 % 3)", "-1"), ("say('a' + 1 + 2)", "a12"), ("say(1 + 2 + 'a')", "3a"), ("say(0.1 + 0.2)", "0.3"),
        ("let i = 1; say(i++ + ++i); ", "4"), ("let a = [1, 2]; a.push(3); a[0] += 10; say(a)", "11, 2, 3"), ("const b = {x: 1, 'y z': 2}; b.x++; b.q = b['y z'] * 5; say(`${b.x}/${b.q}/${b.none}`)", "2/10/nothing"),
        ("let n = 0; for (let i = 0; i < 5; i++) { if (i === 1) continue; if (i == 4) break; n += i } say(n)", "5"), ("let n = 0; for (const x of [3, 4]) { for (const y of [1, 2]) n += x * y } say(n)", "21"),
        ("say(up(3)); function up(n) { if (n <= 0) { return 0 } return n + up(n - 1) }", "6"), ("let s = ''; while (s.length < 3) { s += 'x' } say(s)", "xxx"),
        ("say(null || 'or'); ", "or"), ("say(0 && missing() ? 1 : 2); function missing() { say('no'); }", "2"), ("say(Math.max(1, 5, 3) + Math.round(2.5) + Math.floor(-1.5))", "6"), ("let x; if (!x) { x = 'a\\tb' } // later\n/* and\n more */ say(x)", "a\tb"),
        ("let a = 1; { let a = 2; say(a) } ", "2"), ("say(it + ' ' + isLit(it) + ' ' + hearts())", "a false 3"), ("const {x, y: b} = {x: 1, y: 2}, [c, d] = [3, 4]; say(x + b * c - d)", "3"), ("const {x} = {y: 1}; say(x || 'none')", "none"), ("let a = b = 1", "! "),
    ] {
        if out == "! " { assert!(Pack::read(&files(code)).is_err(), "{code}"); continue }
        assert_eq!(says(code), [out], "{code}");
    }
}

#[test]
fn what_is_wrong_is_said_with_its_line() {
    let all: &[(&str, &str)] = &[
        ("say(1);\nlight('moon')", "line 2: there is no kind called “moon”"), ("light('it')", "without quotes"), ("fly()", "there is no “fly” to call"), ("say(", "something is missing at the end"), ("let a = 1\nif (a { }", "line 2: “)” is missing"),
        ("play('boo')", "no sound"), ("const a = 1; a = 2", "const"), ("say(1, 2)", "takes 1, and gets 2"), ("add(it)", "between quotes"), ("[1].map(2)", "for (const x of list)"), ("say('a", "does not end"), ("import x", "“import” is not part"), ("say(b)", "there is no “b”"), ("let é = 1; say(é); §", "“§”"),
        (&"(".repeat(5000), "too deep"), (&"!".repeat(5000), "too deep"), (&"{".repeat(5000), "too deep"), (&"[".repeat(5000), "too deep"), (&"if(1)".repeat(5000), "too deep"), (&format!("say({}1)", "`${".repeat(3000)), "does not end"),
        (&format!("say({}1{})", "`${".repeat(30), "}`".repeat(30)), "too deep"),
    ];
    for (code, why) in all {
        let wrong = Pack::read(&files(code)).map(|_| ()).expect_err(&code[..code.len().min(40)]);
        assert!(wrong.starts_with("scripts/lamp.js, line ") && wrong.contains(why), "{} gives {wrong}", &code[..code.len().min(40)]);
    }
    for (code, why) in [("let a = null\na.x = 1", "line 2: nothing cannot be given a “x”"), ("while (true) { }", "put wait()"), ("function a() { a() } a()", "without an end"), ("let l = [0]; while (true) { l.push(l) }", "too long"), ("say(it.x)", "place(it)"), ("put(it, {x: 1/0, y: 0, z: 0})", "not a place")] {
        let all = says(code);
        assert!(all.len() == 1 && all[0].starts_with("! ") && all[0].contains(why), "{code} gives {all:?}");
    }
}

#[test]
fn a_door_opens_while_the_game_goes_on_and_shuts_when_one_goes_back() {
    let mut w = world("light(it);\nadd('opened');\nlet door = near(it, 'door', 20);\nconst from = place(door);\nfor (let i = 1; i <= 60; i++) {\n  put(door, {x: from.x, y: from.y, z: from.z + i / 20});\n  wait();\n}\nsay('Open');\nif (distance(you, door) > 1000) {\n  say('far');\n}");
    w.insert_resource(back::Past::default());
    let go = |w: &mut World, n: usize| for _ in 0..n { let from = w.resource::<Happened>().0.len(); step(w); back::remember(w, from) };
    go(&mut w, 31);
    let half = at(&mut w, "door").z;
    assert!((1.0..2.0).contains(&half), "{half}");
    assert_eq!(w.query_filtered::<&Thing, With<Lit>>().iter(&w).count(), 1);
    // One can walk under it: what is solid went with it.
    go(&mut w, 60);
    assert_eq!(at(&mut w, "door").z, 3.0);
    let all = std::mem::take(&mut w.resource_mut::<Happened>().0);
    assert_eq!(said(&all), ["Open"]);
    let ran = all.iter().rev().find_map(|h| if let What::Ran(r) = h { Some(r.clone()) } else { None }).expect("it ran");
    assert!(!ran.waits && ran.lines == [1, 2, 3, 4, 5, 6, 7, 9, 10], "the last line had no turn: {ran:?}");
    assert!(all.contains(&What::Shook), "what comes after it in the rule comes after it");

    // Back to when it was half way: it is half way, and goes on from there to the same end.
    assert!(back::show(&mut w, 31));
    let then = at(&mut w, "door").z;
    assert!(then < 2.0, "{then}");
    back::go_on(&mut w, false);
    assert_eq!(w.resource::<Score>().0, [1]);
    go(&mut w, 70);
    assert_eq!(at(&mut w, "door").z, 3.0);
    assert_eq!(said(&w.resource::<Happened>().0), ["Open"]);
}

#[test]
fn it_throws_one_up_as_high_as_it_says() {
    let mut w = world("launch(5)");
    let mut top = 0.0f64;
    for _ in 0..50 { step(&mut w); top = top.max(w.query_filtered::<&Place, With<Player>>().single(&w).expect("one").at.z) }
    assert!((4.8..5.2).contains(&top), "{top}");
}

#[test]
fn what_the_guide_tells_mobius_is_so() {
    // Checked out on Windows, its lines end in two characters.
    let guide = include_str!("../../../../docs/agent/play.md").replace("\r\n", "\n");
    let code = guide.split("```js\n").nth(1).and_then(|s| s.split("```").next()).expect("the guide's script");
    let mut w = world(code);
    run(&mut w, 2.0);
    assert!((at(&mut w, "door").z - 2.97).abs() < 0.04, "the door is {} up", at(&mut w, "door").z);
    for (word, ..) in play_world::code::WORDS { assert!(guide.contains(&format!("`{word}(")) || guide.contains(&format!("`{word}`")), "the guide leaves out {word}") }
}

#[test]
fn a_script_goes_on_for_as_long_as_the_game_does() {
    // It makes two places each step, and keeps a list in a list all the while.
    let mut w = world("const kept = [[1, 2], {deep: [3]}]; let n = 0; while (true) { const p = place('' ? it : near(it, 'door', 50)); put(near(it, 'door', 50), {x: p.x + 0.0001, y: p.y, z: p.z}); n++; if (n % 6000 === 0) say(n + ' ' + kept[0][1] + kept[1].deep[0]); wait(); }");
    let before = at(&mut w, "door").x;
    let all = run(&mut w, 360.0);
    assert_eq!(said(&all), ["6000 23", "12000 23", "18000 23"]);
    assert!((at(&mut w, "door").x - before - 2.16).abs() < 0.01, "it went {} m", at(&mut w, "door").x - before);
    // Within one step as well, and what is truly held is still not without an end.
    assert_eq!(says("let p; for (let i = 0; i < 3000; i++) { p = [i, [i]]; p[900] = 1 } say(p[1][0])"), ["2999"]);
    for code in ["const all = []; while (true) { const one = []; one[9000] = 1; all.push(one) }", "let all; while (true) all = [all, 1, 2, 3, 4, 5, 6, 7, 8, 9]", "const a = []; while (true) a.push('0123456789')"] {
        let out = says(code);
        assert!(out.len() == 1 && (out[0].contains("too much") || out[0].contains("too long")), "{out:?}");
    }
}

#[test]
fn a_rule_gives_somebody_a_mood_and_it_stays_when_one_goes_on() {
    use play_world::{moods, save, things::Known};
    let feels = |w: &World, id: &str| w.resource::<Known>().changed.get(id).and_then(|c| c.feels).map(|m| moods::all()[usize::from(m)].id.clone());
    let code = "feel(it, 'angry'); feel(you, 'glad'); feel('door', 'sad')";
    let mut w = world(code);
    assert!(said(&run(&mut w, 0.2)).is_empty());
    let all = |w: &World| ["a", play_world::code::YOU, "door", "b"].map(|id| feels(w, id));
    let want = [Some("angry"), Some("glad"), Some("sad"), None].map(|m| m.map(str::to_owned));
    assert_eq!(all(&w), want);
    let kept = save::save(&mut w);
    let mut other = world("shake()");
    save::go_on(&mut other, &kept).expect("it goes on");
    assert_eq!(all(&other), want);
    // The same as a step, and a mood there is not.
    let mut held = files("shake()");
    let rule = |mood: &str| format!(r#"{{"version":1,"rules":[{{"when":{{"touches":{{"what":"lamp"}}}},"do":[{{"feels":{{"who":"you","mood":"{mood}"}}}}]}}]}}"#);
    held.0.insert("rules.json".into(), rule("afraid").into());
    let mut w = World::new();
    begin(&mut w, Arc::new(Pack::read(&held).expect("a good game"))).expect("it starts");
    run(&mut w, 0.2);
    assert_eq!(feels(&w, play_world::code::YOU).as_deref(), Some("afraid"));
    held.0.insert("rules.json".into(), rule("hungry").into());
    assert!(Pack::read(&held).is_err_and(|e| e.contains("hungry")));
    assert!(says("feel(you, 'hungry')").first().is_some_and(|s| s.starts_with("! ")));
}

#[test]
fn somebody_says_something_in_a_rule_and_in_code() {
    use play_world::rules::What;
    let said = |out: &[What]| out.iter().filter_map(|w| if let What::Spoke(who, words) = w { Some(format!("{}: {words}", who.trim_start_matches('\u{1}'))) } else { None }).collect::<Vec<_>>();
    // Whoever is not there says nothing.
    let mut w = world("speak(it, 'It is ' + 2); speak(you, 'Oh'); vanish(it); speak(it, 'Gone')");
    assert_eq!(said(&run(&mut w, 0.2)), ["a: It is 2", "you: Oh"]);
    let mut held = files("shake()");
    held.0.insert("rules.json".into(), r#"{"version":1,"rules":[{"when":{"touches":{"what":"lamp"}},"do":[{"speaks":{"who":"lamp","words":"Hello"}}]}]}"#.into());
    let mut w = World::new();
    begin(&mut w, Arc::new(Pack::read(&held).expect("a good game"))).expect("it starts");
    assert_eq!(said(&run(&mut w, 0.2)), ["a: Hello"]);
    held.0.insert("rules.json".into(), r#"{"version":1,"rules":[{"when":{"touches":{"what":"lamp"}},"do":[{"speaks":{"who":"cat","words":"Hello"}}]}]}"#.into());
    assert!(Pack::read(&held).is_err_and(|e| e.contains("cat")));
}
