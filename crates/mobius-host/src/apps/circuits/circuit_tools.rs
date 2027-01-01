//! Mobius checking and trying the circuits it draws: after writing `circuits/<folder>/<name>.json` with the file tools,
//! `circuit.check` says what is joined to what and what is wrong, and `circuit.run` switches it on and says what every
//! wire and part did, so an answer about a circuit is worked out and not guessed. `circuit.board` lays it out on a board,
//! and `circuit.case` makes a case for that board: a part in CAD.
use base64::Engine as _;
use mobius_circuit::board::{self, Again};
use mobius_circuit::{Circuit, Nets, PATIENT, Problem, Sort, State};
use serde_json::{Map, Value, json};
use std::io::Write as _;

pub const CHECK: &str = "circuit.check";
pub const RUN: &str = "circuit.run";
pub const BOARD: &str = "circuit.board";
pub const CASE: &str = "circuit.case";
/// Where the window keeps the cases it makes, in CAD's folder.
pub const CASES: &str = "Cases";
/// The steps one stretch for the window may take: it asks for the next one while this is shown.
const STRETCH: usize = 6_000;

pub fn is_circuit_tool(name: &str) -> bool {
    name == CHECK || name == RUN || name == BOARD || name == CASE
}

pub fn tool_descriptions() -> Vec<Value> {
    let path = json!({ "type": "string", "description": "The circuit's path in the workspace: circuits/<folder>/<name>.json." });
    vec![
        json!({ "name": CHECK, "capability": "files.read", "resource_arg": "path", "resource_folder": "circuits/",
            "description": "Say what a circuit's wires join (each net and its pins) and what is wrong with it: legs on nothing, loose wire ends, shorts, no power, anything in the file that could not be read. Use it after writing or changing a circuit, and put right what it finds before saying it is done.",
            "input_schema": { "type": "object", "properties": { "path": path }, "required": ["path"] } }),
        json!({ "name": RUN, "capability": "files.read", "resource_arg": "path", "resource_folder": "circuits/",
            "description": "Switch a circuit on and work out what it does over time: for each net its lowest, highest and mean voltage and, if it goes up and down, how often and how long it is high; for each part its current and power; and what would burn out. Use it to answer questions about a circuit and to choose values, rather than working them out by hand. `set` tries other values without changing the file.",
            "input_schema": { "type": "object", "properties": {
                "path": path,
                "seconds": { "type": "number", "description": "How long to run it from the moment it is switched on. Left out: a few turns of whatever goes round in it, or 0.1 s." },
                "set": { "type": "object", "description": "Settings to try, by part: {\"R2\": {\"value\": 47000}, \"S1\": {\"on\": true}}." },
                "nets": { "type": "array", "items": { "type": "string" }, "description": "Nets or pins (U1.OUT) to give 40 voltages of, evenly spaced over the run." } }, "required": ["path"] } }),
        json!({ "name": BOARD, "capability": "files.read", "resource_arg": "path", "resource_folder": "circuits/",
            "description": "Lay a circuit out on a board and say how it came out: its size, where each part stands and in which package, what could not be laid, and what is wrong. Parts are placed and copper is laid by itself, here and in the window alike, from the circuit and from what the file's `board` says (its size, parts' places and packages, by_hand, words). Use it after changing any of those, and before saying a board is ready to make. It changes nothing.",
            "input_schema": { "type": "object", "properties": { "path": path }, "required": ["path"] } }),
        json!({ "name": CASE, "capability": "files.write", "resource_arg": "to", "resource_folder": "cad/", "names": [["to", "cad/"], ["path", "circuits/"]],
            "description": "Make a case for a circuit's board, to print: a new part in CAD with a base, a lid, posts for the board's screws, and holes where wires, lights, buttons and knobs have to be reached. The board has to be ready first (circuit.board). It is an ordinary part: change its parameters (the wall, the room round the board) in its file, then use cad.check. It never replaces a file.",
            "input_schema": { "type": "object", "properties": { "path": path, "to": { "type": "string", "description": "The part to make: cad/Cases/<name> case.json." } }, "required": ["path", "to"] } }),
    ]
}

/// What to lay anew, as the window says it.
pub fn again(word: Option<&str>) -> Again {
    match word { Some("copper") => Again::Copper, Some("all") => Again::All, Some("fit") => Again::Fit, _ => Again::No }
}

/// What a board maker takes, in one zip. `values` are the parts' values in words, by part.
pub fn make(text: &str, name: &str, values: &Value) -> Result<Value, String> {
    let c = mobius_circuit::read(text)?;
    let done = board::complete(text, &c, Again::No)?;
    if let Some(p) = done.problems.iter().find(|p| p.stops) { return Err(p.says.clone()); }
    // Makers' sites take plain names.
    let name: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).take(40).collect();
    let files = board::files(&done, if name.is_empty() { "Board" } else { &name }, |id| values[id].as_str().unwrap_or_default().to_owned());
    Ok(json!({ "files": files.iter().map(|f| &f.name).collect::<Vec<_>>(), "zip": zipped(files.iter().map(|f| (f.name.as_str(), f.text.as_str())))? }))
}

fn zipped<'a>(files: impl Iterator<Item = (&'a str, &'a str)>) -> Result<String, String> {
    let mut out = std::io::Cursor::new(Vec::new());
    let mut zip = zip::ZipWriter::new(&mut out);
    for (name, text) in files {
        zip.start_file(name, zip::write::SimpleFileOptions::default()).map_err(|e| e.to_string())?;
        zip.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    }
    zip.finish().map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(out.into_inner()))
}

/// The files the window wrote for another program (KiCad's), in one zip.
pub fn pack(files: &Value) -> Result<Value, String> {
    let list: Vec<(&str, &str)> = files.as_array().into_iter().flatten().filter_map(|f| f["name"].as_str().zip(f["text"].as_str())).collect();
    if list.is_empty() { return Err("There is nothing to save.".to_owned()); }
    Ok(json!({ "zip": zipped(list.into_iter())? }))
}

/// A case for the circuit's board: the text of a part in CAD.
pub fn case(text: &str, name: &str) -> Result<String, String> {
    let c = mobius_circuit::read(text)?;
    let board = board::complete(text, &c, Again::No)?.solid(name)?;
    mobius_workspace::cad_case::case_from_json(&board.to_string())
}

/// The circuit's path inside its folder: the workspace path less its `circuits/`.
pub fn circuit_path(args: &Value) -> Result<String, String> {
    let path = args.get("path").and_then(Value::as_str).map(str::trim).filter(|p| !p.is_empty()).ok_or("Say which circuit: circuits/<folder>/<name>.json.")?;
    let inner = path.strip_prefix("circuits/").unwrap_or(path);
    if !inner.ends_with(".json") || inner.matches('/').count() != 1 {
        return Err(format!("{path} is not a circuit: circuits are circuits/<folder>/<name>.json."));
    }
    Ok(inner.to_owned())
}

/// The next stretch of a circuit's life, as the window shows it.
pub fn stretch(text: &str, state: &Value, seconds: f64, samples: u64) -> Result<Value, String> {
    let c = mobius_circuit::read(text)?;
    let nets = mobius_circuit::nets(&c);
    let run = mobius_circuit::run(&c, &nets, &State::from_json(state), seconds, usize::try_from(samples).unwrap_or(1), STRETCH)?;
    Ok(run.json(&c, &nets))
}

/// Three figures are what the models are good for.
fn figure(v: f64) -> Value {
    if v.abs() < 1e-12 { return json!(0); }
    let k = 10f64.powi(2 - v.abs().log10().floor() as i32);
    json!((v * k).round() / k)
}

fn pins(c: &Circuit, nets: &Nets, i: usize) -> Vec<String> {
    nets.list[i].pins.iter().filter(|(p, _)| !matches!(c.parts[*p].kind.kind.as_str(), "ground" | "label")).map(|(p, q)| format!("{}.{}", c.parts[*p].id, c.parts[*p].pins[*q].id)).collect()
}

pub fn answer(tool: &str, text: &str, args: &Value) -> Result<Value, String> {
    let mut file: Value = serde_json::from_str(text).map_err(|e| format!("The file is not JSON: {e}."))?;
    if tool == RUN && let Some(set) = args.get("set").and_then(Value::as_object) {
        for (id, change) in set {
            let part = file["parts"].as_array_mut().into_iter().flatten().find(|p| p["id"] == json!(id)).ok_or_else(|| format!("There is no part {id} to set."))?;
            for (key, v) in change.as_object().ok_or_else(|| format!("Say what to set of {id}: {{\"value\": …}}."))? { part[key.as_str()] = v.clone(); }
        }
    }
    let c = mobius_circuit::read(&file.to_string())?;
    if tool == BOARD { return Ok(board::complete(&file.to_string(), &c, Again::No)?.told()); }
    let nets = mobius_circuit::nets(&c);
    let problems: Vec<Value> = mobius_circuit::check(&c, &nets).iter().map(|p| json!(p.says)).collect();
    if tool == CHECK {
        let joined: Map<String, Value> = (0..nets.list.len()).map(|i| (nets.list[i].name.clone(), json!(pins(&c, &nets, i)))).filter(|(_, p)| p.as_array().is_some_and(|p| p.len() > 1)).collect();
        return Ok(json!({ "parts": c.parts.len(), "nets": joined, "problems": problems }));
    }
    let seconds = match args.get("seconds").and_then(Value::as_f64) {
        Some(s) if (1e-9..=3600.0).contains(&s) => s,
        Some(_) => return Err("Run it for between a nanosecond and an hour.".to_owned()),
        None => mobius_circuit::pace(&c, &nets).map_or(0.1, |p| p * 6.0),
    };
    let run = mobius_circuit::run(&c, &nets, &State::default(), seconds, 40, PATIENT).map_err(|e| e.replace("to show at this speed: slow it down", "for a run this long: give fewer `seconds`"))?;
    let volts: Map<String, Value> = nets.list.iter().enumerate().filter(|(i, n)| !n.ground && !pins(&c, &nets, *i).is_empty()).map(|(i, n)| {
        let s = &run.swing[i];
        let end = run.volts[i].last().copied().unwrap_or(0.0);
        let mut said = json!({ "least": figure(s.least), "most": figure(s.most), "mean": figure(s.mean), "at_the_end": figure(end) });
        if let Some(p) = s.period { said["times_a_second"] = figure(1.0 / p); if let Some(on) = s.on { said["high_for_seconds"] = figure(on); said["low_for_seconds"] = figure(p - on); } }
        (n.name.clone(), said)
    }).collect();
    let parts: Map<String, Value> = c.parts.iter().enumerate().filter(|(_, p)| !p.kind.named && !matches!(p.kind.kind.as_str(), "ground" | "label")).map(|(i, p)| (p.id.clone(), json!({ "mean_amps": figure(run.load[i].mean_amps), "most_amps": figure(run.load[i].most_amps), "watts": figure(run.load[i].watts) }))).collect();
    let mut said = json!({ "seconds": seconds, "volts": volts, "parts": parts, "too_much": run.warnings.iter().map(|w| &w.says).collect::<Vec<_>>(), "problems": problems,
        "note": "Simple models of usual parts at 25 °C, exact values, no stray capacitance." });
    if let Some(asked) = args.get("nets").and_then(Value::as_array) {
        let mut lines = Map::new();
        for name in asked.iter().filter_map(Value::as_str) {
            let i = nets.list.iter().enumerate().position(|(i, n)| n.name == name || pins(&c, &nets, i).iter().any(|p| p == name)).ok_or_else(|| format!("There is no net or pin {name}."))?;
            lines.insert(name.to_owned(), run.volts[i].iter().map(|v| figure(*v)).collect());
        }
        said["over_time"] = Value::Object(lines);
    }
    Ok(said)
}

/// How many things a check that runs by itself says at once.
const MOST_SAID: usize = 5;

/// What a change to a circuit's file left wrong that was not so before, to come back with the answer of the tool that
/// made it. Nothing when it left nothing wrong: what was there before is the person's, and not for Mobius to repair.
pub fn after_change(before: Option<&str>, now: &str) -> Option<String> {
    let found = |text: &str| mobius_circuit::read(text).map(|c| mobius_circuit::check(&c, &mobius_circuit::nets(&c)));
    let now = match found(now) {
        Ok(now) => now,
        Err(why) => return Some(format!("\n\nCircuit check (Mobius looked at the result): this can't be opened as a circuit. {why} Write it again.")),
    };
    let old = before.and_then(|t| found(t).ok()).unwrap_or_default();
    let new = |sort: Sort| now.iter().filter(move |p| p.sort == sort).filter(|p| !p.was_in(&old)).collect::<Vec<&Problem>>();
    let (wrong, open) = (new(Sort::Mistake), new(Sort::Unfinished));
    if wrong.is_empty() && open.is_empty() {
        return None;
    }
    let lines = |of: &[&Problem], most: usize| {
        let mut said: Vec<String> = of.iter().take(most).map(|p| p.wire.as_ref().filter(|w| !p.says.contains(w.as_str())).map_or_else(|| format!("\n- {}", p.says), |w| format!("\n- {} [{w}]", p.says))).collect();
        if of.len() > most { said.push(format!("\n- and {} more (circuit.check says them all)", of.len() - most)); }
        said.concat()
    };
    let mut out = "\n\nCircuit check (Mobius looked at the result):".to_owned();
    if !wrong.is_empty() {
        out.push_str(&format!(" this change left {} wrong. Put {} right now:{}", if wrong.len() == 1 { "1 thing".to_owned() } else { format!("{} things", wrong.len()) }, if wrong.len() == 1 { "it" } else { "them" }, lines(&wrong, MOST_SAID)));
    }
    let room = MOST_SAID.saturating_sub(wrong.len()).max(1);
    if !open.is_empty() {
        out.push_str(&format!("{} not finished yet, which is fine while you are still drawing it:{}", if wrong.is_empty() { "" } else { "\n\nAlso" }, lines(&open, room)));
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lamp(ohms: f64) -> String {
        json!({ "version": 1, "parts": [{ "id": "J1", "kind": "supply", "value": 5 }, { "id": "R1", "kind": "resistor", "value": ohms }, { "id": "D1", "kind": "led" }, { "id": "GND1", "kind": "ground" }, { "id": "R2", "kind": "resistor" }],
            "wires": [{ "from": "J1.+", "to": "R1.1" }, { "from": "R1.2", "to": "D1.A" }, { "from": "D1.K", "to": "GND1.1" }, { "from": "J1.-", "to": "GND1.1" }] }).to_string()
    }

    #[test]
    fn a_circuit_is_found_by_its_workspace_path() {
        assert_eq!(circuit_path(&json!({ "path": "circuits/Bench/Blinker.json" })).as_deref(), Ok("Bench/Blinker.json"));
        assert!(circuit_path(&json!({ "path": "circuits/Blinker.json" })).is_err() && circuit_path(&json!({})).is_err());
    }

    #[test]
    fn files_for_another_program_go_in_one_zip() {
        let got = pack(&json!([{ "name": "Lamp.kicad_sch", "text": "(kicad_sch)" }, { "name": "Mobius.pretty/led.kicad_mod", "text": "(footprint)" }])).unwrap();
        let bytes = base64::engine::general_purpose::STANDARD.decode(got["zip"].as_str().unwrap()).unwrap();
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        assert_eq!(std::io::read_to_string(zip.by_name("Mobius.pretty/led.kicad_mod").unwrap()).unwrap(), "(footprint)");
        assert!(pack(&json!([])).is_err());
    }

    #[test]
    fn a_case_is_a_part_in_cad_and_an_unready_board_has_none() {
        let whole = json!({ "version": 1, "parts": [{ "id": "J1", "kind": "supply", "value": 5 }, { "id": "R1", "kind": "resistor", "value": 330 }, { "id": "D1", "kind": "led" }, { "id": "GND1", "kind": "ground" }],
            "wires": [{ "from": "J1.+", "to": "R1.1" }, { "from": "R1.2", "to": "D1.A" }, { "from": "D1.K", "to": "GND1.1" }, { "from": "J1.-", "to": "GND1.1" }] }).to_string();
        let made: Value = serde_json::from_str(&case(&whole, "Lamp").unwrap()).unwrap();
        assert!(made.is_object());
        assert!(case(&json!({ "version": 1, "parts": [], "wires": [] }).to_string(), "Nothing").is_err());
    }

    #[test]
    fn a_check_says_what_is_joined_and_what_is_wrong() {
        let said = answer(CHECK, &lamp(330.0), &json!({})).unwrap();
        assert_eq!(said["nets"]["Ground"], json!(["J1.-", "D1.K"]));
        assert_eq!(said["problems"], json!(["R2 is not wired to anything."]));
    }

    #[test]
    fn a_run_says_volts_amps_and_what_burns_and_tries_values() {
        let said = answer(RUN, &lamp(330.0), &json!({ "nets": ["D1.A"] })).unwrap();
        let amps = said["parts"]["D1"]["mean_amps"].as_f64().unwrap();
        assert!((amps - 0.0097).abs() < 3e-4, "{amps}");
        assert_eq!(said["over_time"]["D1.A"].as_array().unwrap().len(), 40);
        assert_eq!(said["too_much"], json!([]));
        let said = answer(RUN, &lamp(330.0), &json!({ "set": { "R1": { "value": "10" } } })).unwrap();
        assert!(said["too_much"].to_string().contains("D1 would burn out"), "{said}");
        assert!(answer(RUN, &lamp(330.0), &json!({ "set": { "R7": { "value": 1 } } })).is_err());
    }

    #[test]
    fn a_board_is_told_and_made() {
        let text = lamp(330.0).replace(",{\"id\":\"R2\",\"kind\":\"resistor\"}", "");
        let said = answer(BOARD, &text, &json!({})).unwrap();
        assert_eq!(said["ready_to_make"], true, "{said}");
        assert_eq!(said["parts"]["R1"]["package"], "0805");
        let made = make(&text, "My lamp", &json!({ "R1": "330 Ω" })).unwrap();
        let bytes = base64::engine::general_purpose::STANDARD.decode(made["zip"].as_str().unwrap()).unwrap();
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let parts = std::io::read_to_string(zip.by_name("My_lamp-parts.csv").unwrap()).unwrap();
        assert!(parts.contains("330 Ω,R1"), "{parts}");
        assert!(make(&text.replace("\"version\":1", "\"version\":1,\"board\":{\"size\":[10,10],\"parts\":[{\"id\":\"R1\",\"at\":[50,5]}]}"), "x", &Value::Null).is_err());
    }

    #[test]
    fn the_window_gets_a_stretch_and_goes_on_from_it() {
        let first = stretch(&lamp(330.0), &Value::Null, 0.05, 10).unwrap();
        assert_eq!(first["amps"]["D1"].as_array().unwrap().len(), 10);
        let next = stretch(&lamp(330.0), &first["state"], 0.05, 10).unwrap();
        assert!((next["from"].as_f64().unwrap() - 0.055).abs() < 1e-9);
    }

    #[test]
    fn a_change_is_told_what_it_alone_left_wrong() {
        // The lamp without the resistor that is on nothing.
        let mut good: Value = serde_json::from_str(&lamp(330.0)).unwrap();
        good["parts"].as_array_mut().unwrap().pop();
        let good = good.to_string();
        assert_eq!(after_change(None, &good), None);
        assert_eq!(after_change(Some(&good), &good), None);
        // A wire to a part that is not there is a mistake, whoever drew the rest.
        let mut c: Value = serde_json::from_str(&good).unwrap();
        c["wires"].as_array_mut().unwrap().push(json!({ "id": "w99", "from": "R1.1", "to": "Q7.1" }));
        let said = after_change(Some(&good), &c.to_string()).unwrap();
        assert!(said.contains("1 thing wrong") && said.contains("there is no Q7") && !said.contains("not finished"), "{said}");
        assert_eq!(after_change(Some(&c.to_string()), &c.to_string()), None, "it was there before");
        // Legs left open are unfinished work, and fewer of them than before is no news.
        let half = json!({ "parts": [{ "id": "J1", "kind": "supply" }, { "id": "U1", "kind": "timer" }, { "id": "G1", "kind": "ground" }], "wires": [{ "id": "a", "from": "J1.+", "to": "U1.VCC" }, { "id": "b", "from": "J1.-", "to": "G1.1" }] });
        let said = after_change(None, &half.to_string()).unwrap();
        assert!(said.contains("not finished yet") && said.contains("U1: GND, TRG, OUT, RST, THR") && !said.contains("wrong"), "{said}");
        let mut more = half.clone();
        more["wires"].as_array_mut().unwrap().push(json!({ "id": "c", "from": "U1.GND", "to": "G1.1" }));
        assert_eq!(after_change(Some(&half.to_string()), &more.to_string()), None);
        let mut less: Value = serde_json::from_str(&good).unwrap();
        less["wires"].as_array_mut().unwrap().remove(1);
        assert!(after_change(Some(&good), &less.to_string()).is_some_and(|s| s.contains("One leg of R1 is not wired") && !s.contains("wrong")));
        // Many at once are cut to the first few.
        let many = json!({ "parts": [], "wires": (0..9).map(|i| json!({ "id": format!("w{i}"), "from": "A.1", "to": "B.1" })).collect::<Vec<_>>() });
        let said = after_change(None, &many.to_string()).unwrap();
        assert!(said.contains("9 things wrong") && said.contains("and 4 more") && said.matches("\n- ").count() == 6, "{said}");
        assert!(after_change(Some(&good), "{ nope").unwrap().contains("can't be opened"));
    }
}
