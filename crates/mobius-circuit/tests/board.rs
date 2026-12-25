//! Whole boards: laid out, checked again by hand, changed, and made.
use mobius_circuit::board::{self, Again};
use serde_json::{Value, json};
use std::time::Instant;

fn part(id: &str, kind: &str, at: [i32; 2], more: Value) -> Value { let mut v = json!({ "id": id, "kind": kind, "at": at }); if let Some(m) = more.as_object() { for (k, x) in m { v[k.as_str()] = x.clone(); } } v }
fn wires(list: &[(&str, &str)]) -> Value { list.iter().enumerate().map(|(i, (a, b))| json!({ "id": format!("w{i}"), "from": a, "to": b })).collect() }

fn blinker() -> Value {
    json!({ "version": 1, "parts": [
        part("J1", "supply", [0, 4], json!({ "value": 5 })), part("U1", "timer", [20, 6], json!({})), part("R1", "resistor", [7, 0], json!({ "value": 10000, "turn": 90 })), part("R2", "resistor", [7, 7], json!({ "value": 68000 })),
        part("R3", "resistor", [30, 4], json!({ "value": 330 })), part("C1", "electrolytic", [7, 14], json!({ "value": 1e-5 })), part("C2", "capacitor", [29, 16], json!({ "value": 1e-8 })), part("C3", "capacitor", [34, 0], json!({ "value": 1e-7 })),
        part("D1", "led", [35, 7], json!({ "color": "red" })), part("GND1", "ground", [0, 10], json!({})),
    ], "wires": wires(&[("J1.+", "R1.1"), ("J1.+", "U1.VCC"), ("J1.+", "U1.RST"), ("J1.+", "C3.1"), ("J1.-", "GND1.1"), ("R1.2", "U1.DIS"), ("R1.2", "R2.1"), ("R2.2", "U1.THR"), ("U1.THR", "U1.TRG"), ("U1.TRG", "C1.+"),
        ("C1.-", "GND1.1"), ("U1.OUT", "R3.1"), ("R3.2", "D1.A"), ("D1.K", "GND1.1"), ("U1.CTL", "C2.1"), ("C2.2", "GND1.1"), ("C3.2", "GND1.1"), ("U1.GND", "GND1.1")]) })
}
/// `n` transistors that each light a lamp, side by side, with gates between: more than anyone draws by hand here.
fn many(n: usize) -> Value {
    let (mut parts, mut w) = (vec![part("J1", "supply", [0, 0], json!({ "value": 5 })), part("GND1", "ground", [0, 10], json!({})), part("J2", "connector", [0, 20], json!({ "pins": (1..=n).map(|i| format!("IN{i}")).collect::<Vec<_>>() }))], vec![("J1.-".to_owned(), "GND1.1".to_owned())]);
    for i in 1..=n {
        let x = i as i32 * 12;
        for (id, kind, y) in [("R", "resistor", 0), ("D", "led", 5), ("Q", "npn", 10), ("U", "nand", 20)] { parts.push(part(&format!("{id}{i}"), kind, [x, y], json!({}))); }
        parts.push(part(&format!("RB{i}"), "resistor", [x, 15], json!({ "value": 4700 })));
        let next = i % n + 1;
        for (a, b) in [("J1.+".to_owned(), format!("R{i}.1")), (format!("R{i}.2"), format!("D{i}.A")), (format!("D{i}.K"), format!("Q{i}.C")), (format!("Q{i}.E"), "GND1.1".to_owned()), (format!("Q{i}.B"), format!("RB{i}.1")), (format!("RB{i}.2"), format!("U{i}.Y")), (format!("U{i}.A"), format!("J2.IN{i}")), (format!("U{i}.B"), format!("J2.IN{next}"))] { w.push((a, b)); }
    }
    json!({ "parts": parts, "wires": w.iter().enumerate().map(|(i, (a, b))| json!({ "id": format!("w{i}"), "from": a, "to": b })).collect::<Vec<_>>() })
}

fn says(v: &Value) -> Vec<String> { v["problems"].as_array().unwrap().iter().map(|p| p["says"].as_str().unwrap().to_owned()).collect() }

/// Drawn for looking at, when MOBIUS_BOARDS names a folder.
fn draw(name: &str, v: &Value) {
    let Ok(dir) = std::env::var("MOBIUS_BOARDS") else { return };
    let f = |v: &Value| v.as_f64().unwrap();
    let path = |l: &Value| l.as_array().unwrap().iter().enumerate().map(|(i, p)| format!("{}{} {}", if i > 0 { "L" } else { "M" }, p[0], p[1])).collect::<String>();
    let (w, h) = (f(&v["size"][0]), f(&v["size"][1]));
    let mut s = format!("<svg xmlns='http://www.w3.org/2000/svg' viewBox='-3 -3 {} {}' width='{}' fill='none' stroke-linecap='round' stroke-linejoin='round'><rect width='{w}' height='{h}' rx='{}' fill='#14513a'/>", w + 6.0, h + 6.0, (w + 6.0) * 18.0, v["corner"]);
    let d: String = v["pour"]["runs"].as_array().unwrap().iter().map(|r| format!("M{} {}H{}", r[0], r[1], r[2])).collect();
    s += &format!("<path d='{d}' stroke='#1b6348' stroke-width='.3'/>");
    for l in v["pour"]["spokes"].as_array().unwrap() { s += &format!("<path d='{}' stroke='#1b6348' stroke-width='.3'/>", path(l)); }
    for back in [true, false] { for t in v["tracks"].as_array().unwrap().iter().filter(|t| t["back"] == back) { s += &format!("<path d='{}' stroke='{}' stroke-width='{}'/>", path(&t["points"]), if back { "#3d7fb8" } else { "#4fae82" }, t["width"]); } }
    for x in v["vias"].as_array().unwrap() { s += &format!("<circle cx='{}' cy='{}' r='.3' fill='#e6c068'/><circle cx='{}' cy='{}' r='.15' fill='#111'/>", x["at"][0], x["at"][1], x["at"][0], x["at"][1]); }
    for p in v["screws"].as_array().unwrap() { s += &format!("<circle cx='{}' cy='{}' r='1.6' fill='#fff'/>", p[0], p[1]); }
    for p in v["parts"].as_array().unwrap() {
        s += &format!("<g transform='translate({} {}) rotate({})'>", p["at"][0], p["at"][1], p["turn"]);
        let (a, b) = (&p["body"][0], &p["body"][1]);
        s += &format!("<rect x='{}' y='{}' width='{}' height='{}' fill='#222' fill-opacity='.45'/>", a[0], a[1], f(&b[0]) - f(&a[0]), f(&b[1]) - f(&a[1]));
        for q in p["pads"].as_array().unwrap() {
            let (x, y, w, h) = (f(&q["at"][0]), f(&q["at"][1]), f(&q["size"][0]), f(&q["size"][1]));
            s += &format!("<rect x='{}' y='{}' width='{w}' height='{h}' rx='{}' fill='#e6c068'/><circle cx='{x}' cy='{y}' r='{}' fill='#111'/>", x - w / 2.0, y - h / 2.0, if q["round"] == true { w / 2.0 } else { 0.0 }, f(&q["drill"]) / 2.0);
        }
        s += "</g>";
        for l in p["print"].as_array().unwrap() { s += &format!("<path d='{}' stroke='#fff' stroke-width='.15'/>", path(l)); }
    }
    for l in v["words"].as_array().unwrap() { s += &format!("<path d='{}' stroke='#fff' stroke-width='.2'/>", path(l)); }
    for m in v["missing"].as_array().unwrap() { s += &format!("<path d='M{} {}L{} {}' stroke='#f44' stroke-width='.15'/>", m["from"][0], m["from"][1], m["to"][0], m["to"][1]); }
    std::fs::write(format!("{dir}/{name}.svg"), s + "</svg>").unwrap();
}
fn lay(name: &str, file: &Value) -> Value {
    let t = Instant::now();
    let v = board::look(&file.to_string(), Again::No).unwrap();
    eprintln!("{name}: {:?}, {} tracks, {} vias, {} {:?}", t.elapsed(), v["tracks"].as_array().unwrap().len(), v["vias"].as_array().unwrap().len(), v["size"], says(&v));
    draw(name, &v);
    v
}

#[test]
fn a_blinker_is_laid_out_whole() {
    let mut file = blinker();
    file["board"] = json!({ "words": "Blinker" });
    let v = lay("blinker", &file);
    assert_eq!(says(&v), Vec::<String>::new());
    assert!(v["ready"].as_array().unwrap().iter().all(|r| r["ok"] == true));
    file["board"] = v["board"].clone();
    let again = board::look(&file.to_string(), Again::No).unwrap();
    assert_eq!(again["changed"], false);
    assert_eq!(again["tracks"], v["tracks"]);
}
#[test]
fn with_legs_too() {
    let mut file = blinker();
    file["board"] = json!({ "by_hand": true, "screws": false });
    assert_eq!(says(&lay("legs", &file)), Vec::<String>::new());
}
#[test]
fn and_a_large_one() {
    let file = many(8);
    assert_eq!(says(&lay("many", &file)), Vec::<String>::new());
    // Its wires still come in over the edge, though a header wants to be at one too.
    let c = mobius_circuit::read(&file.to_string()).unwrap();
    let v = board::complete(&file.to_string(), &c, Again::No).unwrap().solid("Many").unwrap();
    assert!(v["openings"].as_array().unwrap().iter().any(|o| o["name"] == "J1" && o["side"] != "lid"), "{v}");
}

/// Everything in the drawing that lies on a side, with its net: middle line, half width.
fn copper(v: &Value, back: bool) -> Vec<(Value, String, [[f64; 2]; 2], f64)> {
    let f = |v: &Value| v.as_f64().unwrap();
    let p = |v: &Value| [f(&v[0]), f(&v[1])];
    let mut all = vec![];
    for t in v["tracks"].as_array().unwrap().iter().filter(|t| t["back"] == back) { for w in t["points"].as_array().unwrap().windows(2) { all.push((t["net"].clone(), "track".to_owned(), [p(&w[0]), p(&w[1])], f(&t["width"]) / 2.0)); } }
    for x in v["vias"].as_array().unwrap() { all.push((x["net"].clone(), "via".to_owned(), [p(&x["at"]); 2], 0.3)); }
    for k in v["parts"].as_array().unwrap() { for q in k["pads"].as_array().unwrap().iter().filter(|q| !back || f(&q["drill"]) > 0.0) {
        let turn = |[x, y]: [f64; 2]| match k["turn"].as_i64().unwrap() { 90 => [-y, x], 180 => [-x, -y], 270 => [y, -x], _ => [x, y] };
        let (at, [w, h]) = (p(&q["at"]), p(&q["size"]));
        // A pad as the line through its middle: no wider than it is, so a clash with this one is a clash with the pad.
        let (r, d) = (w.min(h) / 2.0, if w > h { [(w - h) / 2.0, 0.0] } else { [0.0, (h - w) / 2.0] });
        let ends = [[at[0] - d[0], at[1] - d[1]], [at[0] + d[0], at[1] + d[1]]].map(|e| { let [x, y] = turn(e); [x + f(&k["at"][0]), y + f(&k["at"][1])] });
        all.push((q["net"].clone(), k["id"].as_str().unwrap().to_owned(), ends, r));
    } }
    if back { for r in v["pour"]["runs"].as_array().unwrap() { all.push((v["pour"]["net"].clone(), "pour".to_owned(), [[f(&r[0]), f(&r[1])], [f(&r[2]), f(&r[1])]], 0.15)); } for s in v["pour"]["spokes"].as_array().unwrap() { all.push((v["pour"]["net"].clone(), "pour".to_owned(), [p(&s[0]), p(&s[1])], 0.15)); } }
    all
}
/// Measured another way than it was laid: along each line in twentieths of a millimeter.
fn nothing_meets(v: &Value) {
    for back in [false, true] {
        let all = copper(v, back);
        for (i, a) in all.iter().enumerate() { for b in &all[..i] {
            if a.0 == b.0 && !a.0.is_null() || a.1 == b.1 && a.0.is_null() { continue; }
            let (lo, hi) = (|x: usize, l: &[[f64; 2]; 2]| l[0][x].min(l[1][x]), |x: usize, l: &[[f64; 2]; 2]| l[0][x].max(l[1][x]));
            if (0..2).any(|x| lo(x, &a.2) - hi(x, &b.2) > a.3 + b.3 + 0.2 || lo(x, &b.2) - hi(x, &a.2) > a.3 + b.3 + 0.2) { continue; }
            let along = |l: &[[f64; 2]; 2]| { let n = ((l[1][0] - l[0][0]).hypot(l[1][1] - l[0][1]) / 0.05).ceil() as usize; let l = *l; (0..=n).map(move |i| { let t = i as f64 / n.max(1) as f64; [l[0][0] + (l[1][0] - l[0][0]) * t, l[0][1] + (l[1][1] - l[0][1]) * t] }).collect::<Vec<_>>() };
            let bs = along(&b.2);
            let near = along(&a.2).iter().flat_map(|p| bs.iter().map(move |q| (p[0] - q[0]).hypot(p[1] - q[1]))).fold(f64::MAX, f64::min) - a.3 - b.3;
            assert!(near > 0.199, "{a:?} and {b:?} are {near} apart (back: {back})");
        } }
    }
}
#[test]
fn nothing_laid_comes_too_close() {
    let mut legs = blinker();
    legs["board"] = json!({ "by_hand": true });
    for file in [blinker(), legs, many(3)] { nothing_meets(&board::look(&file.to_string(), Again::No).unwrap()); }
}

#[test]
fn a_part_that_is_moved_takes_only_its_own_copper_along() {
    let mut file = blinker();
    let v = board::look(&file.to_string(), Again::No).unwrap();
    file["board"] = v["board"].clone();
    // The light goes to the other end of the board.
    let i = file["board"]["parts"].as_array().unwrap().iter().position(|p| p["id"] == "R3").unwrap();
    let was = file["board"]["parts"][i]["at"].clone();
    file["board"]["parts"][i]["at"] = json!([was[0].as_f64().unwrap() + 1.5, was[1].as_f64().unwrap() + 0.5]);
    let now = lay("moved", &file);
    assert_eq!(now["changed"], true);
    nothing_meets(&now);
    let same = v["tracks"].as_array().unwrap().iter().filter(|t| now["tracks"].as_array().unwrap().contains(t)).count();
    assert!(same * 2 > v["tracks"].as_array().unwrap().len(), "only {same} stayed");
    // On top of another part, it is said.
    file["board"]["parts"][i]["at"] = file["board"]["parts"].as_array().unwrap().iter().find(|p| p["id"] == "U1").unwrap()["at"].clone();
    assert!(says(&board::look(&file.to_string(), Again::No).unwrap()).iter().any(|s| s == "R3 and U1 are on top of each other." || s == "U1 and R3 are on top of each other."));
}

#[test]
fn the_board_follows_its_circuit() {
    let mut file = blinker();
    file["board"] = board::look(&file.to_string(), Again::No).unwrap()["board"].clone();
    file["board"]["size"] = json!([60, 45]);
    file["board"].as_object_mut().unwrap().remove("fit");
    file["board"] = board::look(&file.to_string(), Again::All).unwrap()["board"].clone();
    assert_eq!(file["board"]["size"], json!([60.0, 45.0]));
    // A part more, wired in, and one that is gone.
    let parts = file["parts"].as_array_mut().unwrap();
    parts.retain(|p| p["id"] != "C3");
    parts.push(part("D2", "led", [38, 12], json!({ "color": "green" })));
    let wires = file["wires"].as_array_mut().unwrap();
    wires.retain(|w| !w.to_string().contains("C3."));
    wires.push(json!({ "id": "x1", "from": "R3.2", "to": "D2.A" }));
    wires.push(json!({ "id": "x2", "from": "D2.K", "to": "GND1.1" }));
    let v = lay("followed", &file);
    assert_eq!(says(&v), Vec::<String>::new());
    let ids: Vec<&str> = v["parts"].as_array().unwrap().iter().map(|p| p["id"].as_str().unwrap()).collect();
    assert!(ids.contains(&"D2") && !ids.contains(&"C3"));
    nothing_meets(&v);
}

#[test]
fn a_gate_needs_its_supply() {
    let mut file = many(2);
    file["parts"][0]["value"] = json!(12);
    let said = says(&board::look(&file.to_string(), Again::No).unwrap());
    assert!(said.iter().any(|s| s == "U1 needs 5 V, and nothing here gives it."), "{said:?}");
}

#[test]
fn the_makers_files_hold_every_hole_and_part() {
    let file = blinker().to_string();
    let c = mobius_circuit::read(&file).unwrap();
    let done = board::complete(&file, &c, Again::No).unwrap();
    let files = board::files(&done, "Blinker", |id| if id == "R1" { "10 kΩ".into() } else { String::new() });
    let text = |end: &str| files.iter().find(|f| f.name.ends_with(end)).unwrap().text.clone();
    if let Ok(dir) = std::env::var("MOBIUS_BOARDS") { std::fs::create_dir_all(format!("{dir}/made")).unwrap(); for f in &files { std::fs::write(format!("{dir}/made/{}", f.name), &f.text).unwrap(); } std::fs::write(format!("{dir}/made.json"), done.json().to_string()).unwrap(); }
    let v = done.json();
    assert_eq!(text("-PTH.drl").matches("\nX").count(), 2 + v["vias"].as_array().unwrap().len());
    assert_eq!(text("-NPTH.drl").matches("\nX").count(), 4);
    assert!(text("-parts.csv").contains("10 kΩ,R1,0805 (2 × 1.25 mm),1"));
    assert_eq!(text("-places.csv").lines().count(), 1 + 8);
    assert!(text("-F_Cu.gtl").starts_with("%TF.") && text("-F_Cu.gtl").ends_with("M02*\n"));
}

/// The room each part takes, and the room its name takes: what is printed of it besides its outline.
fn names_are_clear(name: &str, v: &Value) {
    let f = |v: &Value| v.as_f64().unwrap();
    let c = |v: &Value| [f(&v[0]), f(&v[1])];
    let turned = |[x, y]: [f64; 2], turn: i64| match turn { 90 => [-y, x], 180 => [-x, -y], 270 => [y, -x], _ => [x, y] };
    let parts = v["parts"].as_array().unwrap();
    let rooms: Vec<[[f64; 2]; 2]> = parts.iter().map(|p| {
        let all = p["body"].as_array().unwrap().iter().map(c).chain(p["pads"].as_array().unwrap().iter().flat_map(|q| { let (a, s) = (c(&q["at"]), c(&q["size"])); [[a[0] - s[0] / 2.0, a[1] - s[1] / 2.0], [a[0] + s[0] / 2.0, a[1] + s[1] / 2.0]] }));
        all.map(|q| { let [x, y] = turned(q, p["turn"].as_i64().unwrap()); [x + f(&p["at"][0]), y + f(&p["at"][1])] }).fold([[f64::MAX; 2], [f64::MIN; 2]], |[a, z], q| [[a[0].min(q[0]), a[1].min(q[1])], [z[0].max(q[0]), z[1].max(q[1])]])
    }).collect();
    // Letters are the lines that lie wholly outside the part's own outline, or have a corner in them.
    for (i, p) in parts.iter().enumerate() {
        for l in p["print"].as_array().unwrap().iter().filter(|l| l.as_array().unwrap().len() > 2) { for q in l.as_array().unwrap().iter().map(c) {
            for (k, [a, z]) in rooms.iter().enumerate() { assert!(k == i || !(q[0] > a[0] && q[0] < z[0] && q[1] > a[1] && q[1] < z[1]), "{name}: the name of {} lies under {}", p["id"], parts[k]["id"]); }
        } }
    }
}
#[test]
fn no_name_lies_under_another_part() {
    let mut legs = blinker();
    legs["board"] = json!({ "by_hand": true });
    for (name, file) in [("blinker", blinker()), ("legs", legs), ("many", many(8)), ("few", many(3))] { names_are_clear(name, &board::look(&file.to_string(), Again::No).unwrap()); }
    // As small as it still goes together: a name either has room or is left out, and that is said.
    let mut tight = many(4);
    tight["board"] = json!({ "size": [44, 34], "screws": false });
    names_are_clear("tight", &lay("tight", &tight));
}

#[test]
fn a_case_is_told_how_high_things_are_and_what_must_be_reached() {
    let mut file = blinker();
    file["board"] = json!({ "by_hand": true });
    let c = mobius_circuit::read(&file.to_string()).unwrap();
    let v = board::complete(&file.to_string(), &c, Again::No).unwrap().solid("Blinker").unwrap();
    if let Ok(dir) = std::env::var("MOBIUS_BOARDS") {
        std::fs::write(format!("{dir}/case-legs.json"), v.to_string()).unwrap();
        let mut open = many(3);
        open["board"] = json!({ "screws": false });
        for (name, f) in [("flat", blinker()), ("no-screws", open)] { let c = mobius_circuit::read(&f.to_string()).unwrap(); std::fs::write(format!("{dir}/case-{name}.json"), board::complete(&f.to_string(), &c, Again::No).unwrap().solid(name).unwrap().to_string()).unwrap(); }
    }
    let named = |list: &str, name: &str| v[list].as_array().unwrap().iter().find(|p| p["name"] == name).cloned().unwrap_or_default();
    assert_eq!((v["holes"].as_array().unwrap().len(), &v["thick"], &named("parts", "C1")["high"], &named("parts", "C1")["under"]), (4, &json!(1.6), &json!(12.5), &json!(2.0)));
    let light = named("openings", "D1");
    assert_eq!((&light["side"], &light["kind"], &light["size"], &light["round"]), (&json!("lid"), &json!("light"), &json!([5.0, 5.0]), &json!(true)));
    // The wires come in over the edge the terminal stands at.
    assert!(named("openings", "J1")["side"] != "lid", "{v}");
    assert!(named("openings", "R1").is_null());
}
#[test]
fn a_terminal_that_looks_inward_opens_upward() {
    let mut file = blinker();
    file["board"] = json!({ "by_hand": true });
    let v = board::look(&file.to_string(), Again::No).unwrap();
    file["board"] = v["board"].clone();
    let i = file["board"]["parts"].as_array().unwrap().iter().position(|p| p["id"] == "J1").unwrap();
    file["board"]["parts"][i]["turn"] = json!((file["board"]["parts"][i]["turn"].as_i64().unwrap() + 180) % 360);
    let c = mobius_circuit::read(&file.to_string()).unwrap();
    let v = board::complete(&file.to_string(), &c, Again::No).unwrap().solid("Blinker").unwrap();
    let plug = v["openings"].as_array().unwrap().iter().find(|p| p["name"] == "J1").unwrap();
    assert_eq!((&plug["side"], &plug["kind"]), (&json!("lid"), &json!("plug")));
}
#[test]
fn a_board_that_is_not_ready_has_no_case() {
    let mut file = blinker();
    file["board"] = json!({ "size": [12, 12] });
    let c = mobius_circuit::read(&file.to_string()).unwrap();
    assert!(board::complete(&file.to_string(), &c, Again::No).unwrap().solid("x").is_err());
}
