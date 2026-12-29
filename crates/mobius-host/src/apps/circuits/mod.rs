//! Circuits: what the window asks of it, and the tools Mobius works in it with.

pub mod circuit_tools;

use crate::bridge::Emit;
use mobius_workspace::{files::Workspace, notes::Notes};
use serde_json::{Value, json};

/// What Circuits is given of Mobius: its own files, CAD's for the cases it makes, and a way to tell the window.
pub struct Circuits<'a> {
    pub circuits: &'a Notes,
    pub cad: &'a Notes,
    pub workspace: &'a Workspace,
    pub emit: &'a Emit,
}

/// An answer about a circuit, or why there is none.
fn said(answer: Result<Value, String>) -> Value {
    answer.map_or_else(|message| json!({ "ok": false, "message": message }), |mut v| { v["ok"] = json!(true); v })
}

impl Circuits<'_> {
    /// A tool Mobius uses, once the core has allowed it.
    pub fn tool(&self, tool: &str, args: &Value) -> Result<Value, String> {
        let path = circuit_tools::circuit_path(args)?;
        let text = self.circuits.read(&path)?.get("content").and_then(Value::as_str).unwrap_or_default().to_owned();
        if tool == circuit_tools::CASE {
            let to = args.get("to").and_then(Value::as_str).ok_or("Say which part to make: cad/Cases/<name> case.json.")?;
            let part = crate::apps::cad::cad_tools::part_path(&json!({ "path": to }))?;
            if self.cad.read(&part).is_ok() { return Err(format!("cad/{part} is there already: give the case another name.")); }
            let name = path.rsplit('/').next().unwrap_or(&path).trim_end_matches(".json");
            self.workspace.run("files.write", &json!({ "path": format!("cad/{part}"), "content": circuit_tools::case(&text, name)? }))?;
            (self.emit)("mobius:cad-changed", json!({ "path": part, "by": "assistant" }));
            return Ok(Value::String(json!({ "made": format!("cad/{part}") }).to_string()));
        }
        circuit_tools::answer(tool, &text, args).map(|v| Value::String(v.to_string()))
    }

    /// What the window asks about the circuit it shows. None for what it asks of any app's files (list, read, save).
    pub fn call(&self, method: &str, args: &[Value]) -> Option<Value> {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        // The circuit is the window's text: it may not be saved yet.
        let text = arg(0).as_str().unwrap_or_default();
        Some(match method {
            // What is joined to what and what is wrong, how fast it goes round, and what it does over the next stretch
            // of time.
            "look" => said(mobius_circuit::look(text)),
            "pace" => said(mobius_circuit::read(text).map(|c| json!({ "period": mobius_circuit::pace(&c, &mobius_circuit::nets(&c)) }))),
            "run" => said(circuit_tools::stretch(text, arg(1), arg(2).as_f64().unwrap_or(0.0), arg(3).as_u64().unwrap_or(0))),
            // The board it is made on, completed (`again`: "copper" lays the copper anew, "all" places the parts anew too),
            // and what a board maker takes, in one zip.
            "board" => said(mobius_circuit::board::look(text, circuit_tools::again(arg(1).as_str()))),
            "make" => said(circuit_tools::make(text, arg(1).as_str().unwrap_or("Board"), arg(2))),
            "pack" => said(circuit_tools::pack(arg(0))),
            // A case for it: a new part in CAD, in a folder of cases, never in the place of one the person has changed.
            "case" => {
                let title = arg(1).as_str().map(str::trim).filter(|t| !t.is_empty()).unwrap_or("Board");
                let made = circuit_tools::case(text, title).and_then(|part| self.cad.create_page_text(&self.cad.ensure_notebook(circuit_tools::CASES)?, &format!("{title} case"), &part));
                match made {
                    Ok(page) => {
                        (self.emit)("mobius:cad-changed", json!({ "path": page["path"], "by": "person" }));
                        json!({ "ok": true, "path": page["path"] })
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                }
            }
            _ => return None,
        })
    }
}
