//! Mobius looks at what it wrote, in any app, without being asked.
use super::*;

/// So is what Mobius writes in the other apps: every card's check speaks through the tool that made the change, and says
/// nothing of it once it is there.
#[test]
fn what_mobius_writes_in_any_app_is_checked_by_itself() {
    let (b, _core, _events, _dir) = bridge_in(tempfile::tempdir().unwrap());
    let write = |path: &str, content: &str| b.host_request("host.tool", &json!({ "tool": "files.write", "arguments": { "path": path, "content": content } })).unwrap().as_str().unwrap().to_owned();
    for (path, content, says) in [
        ("boards/Work/Ideas.json", r#"{"version":1,"items":[{"id":"a1","type":"arrow","from":"s1","to":"s2"}]}"#, "which is not on the board"),
        ("cad/Shop/Peg.json", r#"{"version":1,"shapes":[{"id":"b1","kind":"lump"}]}"#, "b1"),
        ("cards/Words/Spanish.json", r#"{"version":1,"cards":[{"id":"c1","front":"gato","back":""}]}"#, "c1"),
        ("forms/Club/Join.json", r#"{"version":1,"title":"Join","questions":[{"id":"q1","kind":"guess","label":"Name"}]}"#, "guess"),
        ("motion/Club/Intro.json", r#"{"version":1,"stage":{"w":1920,"h":1080,"fps":30,"duration":4},"layers":[{"id":"l1","kind":"blob","name":"Blob"}]}"#, "not a kind Motion knows"),
        ("notebooks/Work/Sales.ipynb", r#"{"nbformat":4,"nbformat_minor":5,"metadata":{},"cells":[{"id":"a","cell_type":"code","metadata":{},"execution_count":null,"outputs":[],"source":["a = 1","b = 2"]}]}"#, "runs on into the next"),
        ("publish/Club/Flyer.json", r#"{"version":1,"page":{"w":210,"h":297},"pages":[{"items":[{"id":"t1","kind":"text","story":"s9","x":15,"y":15,"w":180,"h":100}]}],"stories":{}}"#, "not in stories"),
        ("rooms/Home/Flat.json", r#"{"version":1,"levels":[{"id":"l1","name":"Ground floor","z":0,"height":2.7}],"walls":[{"id":"w1","level":"l9","from":[0,0],"to":[4,0],"thickness":0.1}]}"#, "l9"),
        ("scene/Room/Desk.json", r#"{"version":1,"objects":[{"id":"a","name":"Desk","kind":"table","at":[0,0,0]}]}"#, "not a kind 3D knows"),
        ("skills/trip-plan/SKILL.md", "Plan a trip.\n", "name: trip-plan"),
        ("studio/Songs/Demo.json", r#"{"version":2,"tempo":120,"bars":4,"tracks":[{"id":"t1","name":"Beat","instrument":"piano","volume":1.8,"clips":[]}]}"#, "volume is 1.8"),
        ("type/Faces/Plain.json", r#"{"version":1,"glyphs":[{"name":"A","chars":"A","advance":600,"contours":[]}]}"#, "A has nothing drawn"),
        ("video/Trip/cut.json", r#"{"version":1,"shots":[{"id":"s1","clip":"beach.mp4","in":0,"out":4}]}"#, "which is not in the project"),
        ("photos/Trip/beach.jpg.edits.json", r#"{"version":1,"adjustments":[{"id":"a1","brightness":20}]}"#, "no amount called brightness"),
    ] {
        let said = write(path, content);
        assert!(said.contains("Check (Mobius looked at the result)") && said.contains(says), "{path}: {said}");
        assert!(!write(path, content).contains("Check ("), "{path}: it was so before this change");
    }
    // Two tries at one file, then it is left and the rest is done; once it is right, it says so once.
    let card = |n: u32, back: &str| write("cards/Words/French.json", &format!(r#"{{"version":1,"cards":[{{"id":"c{n}","front":"chat","back":"{back}"}}]}}"#));
    assert!(card(1, "").contains("Put it right now") && card(2, "").contains("Put it right now"));
    let third = card(3, "");
    assert!(third.contains("You have tried 3 times, so leave this file as it is now") && third.contains("c3"), "{third}");
    assert!(card(3, "cat").contains("it is right now. Don't write it again") && !card(3, "the cat").contains("Check ("));
    // The guide a check names is found by the app's name alone too.
    let guide = b.host_request("host.tool", &json!({ "tool": "skills.read", "arguments": { "name": "rooms" } })).unwrap();
    assert!(guide.as_str().unwrap().contains("openings"));
    // What it comes to, and that nobody would find it, is said of apps with no check of their own too.
    assert!(write("slides/Work/Pitch.md", "## One\n\n---\n\n## Two\n").ends_with("It has 2 slides."));
    assert!(write("docs/Words/Spanish.json", r#"{"version":1,"cards":[{"id":"c1","front":"gato","back":"cat"}]}"#).contains("write it to cards/Words/Spanish.json"));
}
