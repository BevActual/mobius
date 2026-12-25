//! Calls from the window about Circuits.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn circuits_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match (namespace, method) {
            // A circuit from the window's text (it may not be saved yet): what is joined to what and what is wrong, how
            // fast it goes round, and what it does over the next stretch of time.
            ("circuits", "look") => Ok(circuit_said(mobius_circuit::look(args.first().and_then(Value::as_str).unwrap_or_default()))),
            ("circuits", "pace") => Ok(circuit_said(mobius_circuit::read(args.first().and_then(Value::as_str).unwrap_or_default()).map(|c| json!({ "period": mobius_circuit::pace(&c, &mobius_circuit::nets(&c)) })))),
            ("circuits", "run") => Ok(circuit_said(crate::apps::circuits::circuit_tools::stretch(args.first().and_then(Value::as_str).unwrap_or_default(), arg(1), arg(2).as_f64().unwrap_or(0.0), arg(3).as_u64().unwrap_or(0)))),
            // The board it is made on, completed (`again`: "copper" lays the copper anew, "all" places the parts anew too),
            // and what a board maker takes, in one zip.
            ("circuits", "board") => Ok(circuit_said(mobius_circuit::board::look(args.first().and_then(Value::as_str).unwrap_or_default(), crate::apps::circuits::circuit_tools::again(arg(1).as_str())))),
            ("circuits", "make") => Ok(circuit_said(crate::apps::circuits::circuit_tools::make(args.first().and_then(Value::as_str).unwrap_or_default(), arg(1).as_str().unwrap_or("Board"), arg(2)))),
            ("circuits", "pack") => Ok(circuit_said(crate::apps::circuits::circuit_tools::pack(arg(0)))),
            // A case for it: a new part in CAD, in a folder of cases, never in the place of one the person has changed.
            ("circuits", "case") => {
                let title = arg(1).as_str().map(str::trim).filter(|t| !t.is_empty()).unwrap_or("Board").to_owned();
                let made = crate::apps::circuits::circuit_tools::case(args.first().and_then(Value::as_str).unwrap_or_default(), &title)
                    .and_then(|part| self.cad.create_page_text(&self.cad.ensure_notebook(crate::apps::circuits::circuit_tools::CASES)?, &format!("{title} case"), &part));
                Ok(match made {
                    Ok(page) => {
                        (self.emit)("mobius:cad-changed", json!({ "path": page["path"], "by": "person" }));
                        json!({ "ok": true, "path": page["path"] })
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                })
            }
            ("circuits", _) => Ok(self.notes_call(&self.circuits, "mobius:circuits-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
