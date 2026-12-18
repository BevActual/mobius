use std::fs;

use serde_json::{Value, json};

use super::*;
use super::text::Guess;

fn workspace(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, content) in files {
        let file = dir.path().join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, content).unwrap();
    }
    dir
}

fn kinds(looked: &Looked) -> Vec<&'static str> {
    looked.findings.iter().map(|f| f.kind).collect()
}

const DESIGN: &str = r##"{"version":1,"styles":[{"name":"Ink","color":"#1d1d1f"}],"frames":[{"id":"f1","name":"Home","x":0,"y":0,"w":390,"h":844,"fill":"#ffffff","children":[
 {"id":"t1","type":"text","name":"Title","x":24,"y":64,"w":200,"h":40,"text":"Welcome to the Lisbon offsite planner for everyone","size":28,"weight":700,"color":"style:Ink"},
 {"id":"t2","type":"text","name":"Subtitle","x":24,"y":90,"w":300,"h":24,"text":"Three days","size":16,"color":"#1d1d1f"},
 {"id":"t3","type":"text","name":"Faint","x":24,"y":400,"w":300,"h":24,"text":"Hard to read","size":16,"color":"#dddddd"},
 {"id":"t4","type":"text","name":"Edge","x":300,"y":500,"w":200,"h":24,"text":"Past the edge","size":16},
 {"id":"r1","type":"rect","name":"Card","x":26,"y":600,"w":340,"h":120,"fill":"#1d1d1f"},
 {"id":"t5","type":"text","name":"On card","x":40,"y":620,"w":300,"h":24,"text":"Readable on dark","size":16,"color":"#ffffff"},
 {"id":"i1","type":"image","name":"Hero","x":0,"y":740,"w":390,"h":100,"src":"Home%20files/gone.png"},
 {"id":"t6","type":"text","name":"Auto","x":24,"y":200,"w":40,"h":10,"text":"Grows to fit its words","size":16,"autoSize":"height"},
 {"id":"t7","type":"text","name":"Tiny","x":24,"y":300,"w":300,"h":20,"text":"fine print","size":8}
]}]}"##;

#[test]
fn a_design_shows_what_a_person_would_see_wrong() {
    let ws = workspace(&[("designs/App/Home.json", DESIGN)]);
    let looked = look(ws.path(), "designs/App/Home.json", &Guess).unwrap();
    let k = kinds(&looked);
    let about = |kind: &str| looked.findings.iter().filter(|f| f.kind == kind).flat_map(|f| f.ids.clone()).collect::<Vec<_>>();
    assert!(about("overflow").contains(&"t1".to_owned()), "{k:?}");
    assert!(about("overlap").contains(&"t1".to_owned()) && about("overlap").contains(&"t2".to_owned()), "{k:?}");
    assert_eq!(about("low-contrast"), vec!["t3"], "white words on the dark card are fine");
    assert_eq!(about("cut-off"), vec!["t4"]);
    assert_eq!(about("missing-picture"), vec!["i1"]);
    assert_eq!(about("small-text"), vec!["t7"]);
    assert!(!about("overflow").contains(&"t6".to_owned()), "a box that grows cannot overflow");
    assert!(about("nearly-aligned").contains(&"r1".to_owned()), "{k:?}");
}

#[test]
fn a_picture_that_is_there_is_not_missing_and_a_clean_design_has_nothing() {
    let clean = r##"{"version":1,"frames":[{"id":"f1","name":"Home","w":390,"h":844,"children":[{"id":"t1","type":"text","x":24,"y":64,"w":340,"h":40,"text":"Lisbon","size":28,"weight":700},{"id":"i1","type":"image","x":24,"y":120,"w":340,"h":200,"src":"Home%20files/hero.png"}]}]}"##;
    let ws = workspace(&[("designs/App/Home.json", clean), ("designs/App/Home files/hero.png", "png")]);
    let looked = look(ws.path(), "designs/App/Home.json", &Guess).unwrap();
    assert!(looked.findings.is_empty(), "{:?}", looked.findings);
}

#[test]
fn a_copy_of_a_component_shows_its_own_words() {
    let doc = r##"{"version":1,"frames":[
      {"id":"c1","name":"Button","component":true,"w":120,"h":40,"fill":"#0a84ff","children":[{"id":"l","type":"text","x":12,"y":10,"w":96,"h":20,"text":"Book","size":16,"color":"#ffffff"}]},
      {"id":"f1","name":"Home","w":390,"h":844,"children":[{"id":"b1","type":"instance","of":"c1","x":24,"y":24,"w":120,"h":40,"overrides":{"l":{"text":"Book the whole trip for everyone now"}}}]}]}"##;
    let ws = workspace(&[("designs/App/Home.json", doc)]);
    let looked = look(ws.path(), "designs/App/Home.json", &Guess).unwrap();
    let home = looked.pages.iter().position(|p| p.name.starts_with("Home")).unwrap();
    assert!(looked.findings.iter().any(|f| f.page == home && f.kind == "overflow" && f.ids == ["b1/l"]), "{:?}", looked.findings);
}

#[test]
fn a_slide_with_too_much_is_cut_off_and_boxes_are_checked() {
    let bullets: String = (1..=9).map(|i| format!("- Point {i} that goes on for a good while so it wraps onto a second line of the slide\n")).collect();
    let deck = format!("<!-- theme: {{\"palette\":\"paper\"}} -->\n## Fine\n- One\n- Two\n---\n## Crowded\n{bullets}---\n<!-- style: dark -->\n## Boxes\n<!-- box: {{\"kind\":\"text\",\"x\":10,\"y\":70,\"w\":10,\"h\":5,\"text\":\"Doors open at nine in the main hall\"}} -->\n<!-- box: {{\"kind\":\"text\",\"x\":60,\"y\":10,\"w\":30,\"h\":20,\"text\":\"Faint\",\"color\":\"#222222\"}} -->\n");
    let ws = workspace(&[("slides/Team/Offsite.md", &deck)]);
    let looked = look(ws.path(), "slides/Team/Offsite.md", &Guess).unwrap();
    assert_eq!(looked.pages.len(), 3);
    let on = |p: usize| looked.findings.iter().filter(|f| f.page == p).map(|f| f.kind).collect::<Vec<_>>();
    assert!(on(0).is_empty(), "{:?}", on(0));
    assert!(on(1).contains(&"too-much"), "{:?}", on(1));
    assert!(on(2).contains(&"overflow"), "{:?}", on(2));
    assert!(on(2).contains(&"low-contrast"), "dark grey on a dark slide: {:?}", on(2));
}

#[test]
fn a_document_has_its_shape_checked() {
    let doc = "# Plan\n### Too deep\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 |\n\n![](Plan files/gone.png)\n![](https://example.com/x.png)\n";
    let ws = workspace(&[("docs/Work/Plan.md", doc)]);
    let looked = look(ws.path(), "docs/Work/Plan.md", &Guess).unwrap();
    assert_eq!(kinds(&looked), vec!["heading-skip", "ragged-table", "missing-picture"]);
}

#[test]
fn the_tool_gives_problems_and_a_marked_picture() {
    let ws = workspace(&[("designs/App/Home.json", DESIGN)]);
    let out: Value = serde_json::from_str(&run(ws.path(), &json!({ "path": "designs/App/Home.json" }), &Guess).unwrap()).unwrap();
    assert!(out["text"].as_str().unwrap().contains("problem"), "{out}");
    assert!(out["found"].as_array().unwrap().iter().any(|f| f["kind"] == "overflow" && f["layers"] == json!(["t1"])));
    let pictures = out["pictures"].as_array().unwrap();
    assert_eq!(pictures.len(), 1);
    assert!(pictures[0].as_str().unwrap().starts_with("data:image/png;base64,"));
    let none: Value = serde_json::from_str(&run(ws.path(), &json!({ "path": "designs/App/Home.json", "picture": false }), &Guess).unwrap()).unwrap();
    assert!(none.get("pictures").is_none());
    assert!(run(ws.path(), &json!({ "path": "designs/App/Home.json", "page": "Nowhere" }), &Guess).is_err());
    assert!(run(ws.path(), &json!({ "path": "../secret.json" }), &Guess).is_err());
    assert!(run(ws.path(), &json!({ "path": "notes/a.txt" }), &Guess).is_err());
}

#[test]
fn after_a_change_only_new_problems_are_told() {
    let before = r##"{"version":1,"frames":[{"id":"f1","name":"Home","w":390,"h":844,"children":[{"id":"t0","type":"text","x":300,"y":10,"w":200,"h":30,"text":"Was already past the edge","size":16}]}]}"##;
    let ws = workspace(&[("designs/App/Home.json", before)]);
    assert_eq!(after_change(ws.path(), "designs/App/Home.json", Some(before), &Guess), None, "nothing new");
    let mut doc: Value = serde_json::from_str(before).unwrap();
    doc["frames"][0]["children"].as_array_mut().unwrap().push(json!({ "id": "t1", "type": "text", "x": 24, "y": 64, "w": 120, "h": 30, "text": "A long title that cannot fit in this box", "size": 28 }));
    fs::write(ws.path().join("designs/App/Home.json"), doc.to_string()).unwrap();
    let said = after_change(ws.path(), "designs/App/Home.json", Some(before), &Guess).unwrap();
    assert!(said.contains("[t1]") && !said.contains("[t0]"), "{said}");
    assert!(said.contains("Fix it now"), "{said}");
    assert_eq!(after_change(ws.path(), "notes/a.md", None, &Guess), None);
}

#[test]
fn colours_and_contrast_are_worked_out_as_wcag_does() {
    assert_eq!(Rgba::hex("#fff"), Some(Rgba::WHITE));
    assert_eq!(Rgba::hex("#00000080").map(|c| c.3), Some(128));
    assert!(Rgba::hex("#12").is_none() && Rgba::hex("red").is_none());
    assert!((Rgba::BLACK.contrast(Rgba::WHITE) - 21.0).abs() < 0.01);
    assert!((Rgba::hex("#777777").unwrap().contrast(Rgba::WHITE) - 4.48).abs() < 0.02);
}

#[test]
fn words_wrap_and_long_words_break() {
    let w = Words { text: "aaaa bbbb cccc".into(), size: 10.0, weight: 400.0, line_height: 1.0, color: Rgba::BLACK, align: Align::Left, pad_x: 0.0, pad_y: 0.0, middle: false, grows: false, one_line: false };
    let set = set_words(&w, 40.0, &Guess);
    assert_eq!(set.lines.len(), 3, "{:?}", set.lines.iter().map(|l| &l.0).collect::<Vec<_>>());
    let long = Words { text: "abcdefghijklmnopqrstuvwxyz".into(), ..w };
    let set = set_words(&long, 50.0, &Guess);
    assert!(set.lines.len() > 1 && set.widest_word > 50.0);
}

#[test]
fn mobius_sees_pictures_made_small_enough_and_refuses_what_it_cannot_show() {
    use super::picture;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    std::fs::create_dir_all(root.join("photos/Trip")).unwrap();
    let mut pix = tiny_skia::Pixmap::new(40, 30).unwrap();
    pix.fill(tiny_skia::Color::from_rgba8(200, 40, 40, 255));
    std::fs::write(root.join("photos/Trip/red.png"), pix.encode_png().unwrap()).unwrap();
    let big = tiny_skia::Pixmap::new(4000, 1000).unwrap();
    std::fs::write(root.join("photos/Trip/wide.png"), big.encode_png().unwrap()).unwrap();
    // A JPEG's start: SOI, an APP0 of 16 bytes, then a baseline frame 640 wide and 480 high.
    let mut jpeg = vec![0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10];
    jpeg.extend([0u8; 14]);
    jpeg.extend([0xFF, 0xC0, 0x00, 0x11, 0x08, 0x01, 0xE0, 0x02, 0x80, 0x03]);
    jpeg.extend([0u8; 20]);
    std::fs::write(root.join("photos/Trip/cat.jpg"), &jpeg).unwrap();
    // A Canvas painting with its flattened picture.
    let mut ora = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    ora.start_file("mergedimage.png", zip::write::SimpleFileOptions::default()).unwrap();
    std::io::Write::write_all(&mut ora, &pix.encode_png().unwrap()).unwrap();
    std::fs::write(root.join("poster.ora"), ora.finish().unwrap().into_inner()).unwrap();
    std::fs::write(root.join("photos/Trip/IMG_1.heic"), b"....ftypheic").unwrap();
    std::fs::write(root.join("notes.txt"), "hello").unwrap();

    let out: serde_json::Value = serde_json::from_str(&picture::run(root, &serde_json::json!({ "path": "photos/Trip/red.png", "also": "photos/Trip/cat.jpg" })).unwrap()).unwrap();
    let pics = out["pictures"].as_array().unwrap();
    assert_eq!(pics.len(), 2);
    assert!(pics[0].as_str().unwrap().starts_with("data:image/png;base64,"));
    assert!(pics[1].as_str().unwrap().starts_with("data:image/jpeg;base64,"));
    let text = out["text"].as_str().unwrap();
    assert!(text.contains("red.png (40 × 30)") && text.contains("cat.jpg (640 × 480)") && text.contains("untrusted"), "{text}");

    let wide: serde_json::Value = serde_json::from_str(&picture::run(root, &serde_json::json!({ "path": "photos/Trip/wide.png" })).unwrap()).unwrap();
    assert!(wide["text"].as_str().unwrap().contains("shown at 1600 × 400 of 4000 × 1000"), "{wide}");

    let painting: serde_json::Value = serde_json::from_str(&picture::run(root, &serde_json::json!({ "path": "poster.ora" })).unwrap()).unwrap();
    assert!(painting["pictures"][0].as_str().unwrap().starts_with("data:image/png"));

    assert!(picture::run(root, &serde_json::json!({ "path": "photos/Trip/IMG_1.heic" })).unwrap_err().contains("export a JPEG"));
    assert!(picture::run(root, &serde_json::json!({ "path": "notes.txt" })).unwrap_err().contains("not a picture"));
    assert!(picture::run(root, &serde_json::json!({ "path": "../x.png" })).is_err());
}
