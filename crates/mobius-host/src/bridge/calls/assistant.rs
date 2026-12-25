//! Calls from the window about what Mobius is asked to do on its own, remembers, and works with.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn assistant_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match (namespace, method) {
            ("schedules", "list") => Ok(json!(self.schedules.list())),
            ("schedules", "add") => Ok(match self.schedules.add(arg(0)) {
                Ok(s) => {
                    (self.emit)("mobius:schedules-changed", Value::Null);
                    json!({ "ok": true, "schedule": s })
                }
                Err(e) => failed(e),
            }),
            ("schedules", "update") => Ok(match arg(0).as_str().map(|id| self.schedules.update(id, arg(1))) {
                Some(Ok(s)) => {
                    (self.emit)("mobius:schedules-changed", Value::Null);
                    json!({ "ok": true, "schedule": s })
                }
                Some(Err(e)) => failed(e),
                None => failed("That schedule is gone."),
            }),
            ("schedules", "remove") => {
                if arg(0).as_str().is_some_and(|id| self.schedules.remove(id)) {
                    (self.emit)("mobius:schedules-changed", Value::Null);
                }
                Ok(Value::Null)
            }
            ("schedules", "runNow") => Ok(match arg(0).as_str().and_then(|id| self.schedules.get_for_run(id)) {
                Some(schedule) => {
                    (self.emit)("mobius:schedules-changed", Value::Null);
                    self.run_schedule(&schedule)
                }
                None => failed("That schedule is gone."),
            }),
            ("memory", "list") => Ok(json!(self.memory.list())),
            ("memory", "items") => Ok(json!(self.memory.items().iter().map(crate::assistant::memory::Item::to_json).collect::<Vec<_>>())),
            ("memory", "add" | "edit") => {
                let s = |i: usize| arg(i).as_str().unwrap_or("");
                let done = if method == "add" { self.memory.remember_with(s(0), s(1), "you added it") } else { self.memory.edit(s(0), s(1), s(2)) };
                Ok(match done {
                    Ok(_) => {
                        (self.emit)("mobius:memory-changed", Value::Null);
                        json!({ "ok": true })
                    }
                    Err(e) => failed(e),
                })
            }
            ("memory", "keep") => Ok(match arg(0).as_str().map(|t| self.memory.keep(t, arg(1).as_bool().unwrap_or(true))) {
                Some(Ok(_)) => {
                    (self.emit)("mobius:memory-changed", Value::Null);
                    json!({ "ok": true })
                }
                Some(Err(e)) => failed(e),
                None => failed("That is not something Mobius remembers."),
            }),
            ("memory", "restore" | "learn") => {
                // Undo of Not true: the fact comes back as it was, still Mobius's. Learn: what the person said when they
                // discarded a change, kept as something Mobius learned (shown as learned until they keep it).
                let s = |i: usize| arg(i).as_str().unwrap_or("");
                Ok(match self.memory.remember_with(s(0), s(1), s(2)) {
                    Ok(_) => {
                        (self.emit)("mobius:memory-changed", Value::Null);
                        json!({ "ok": true })
                    }
                    Err(e) => failed(e),
                })
            }
            ("memory", "forget") => Ok(match arg(0).as_str().map(|t| self.memory.forget(t)) {
                Some(Ok(_)) => {
                    (self.emit)("mobius:memory-changed", Value::Null);
                    json!({ "ok": true })
                }
                Some(Err(e)) => failed(e),
                None => failed("That is not something Mobius remembers."),
            }),
            // Pictures, shots and 3D models on this computer: `pictures`, `clips` or `models` first.
            ("providers", "deviceStatus" | "deviceSetup" | "deviceCancel" | "deviceRemove") => {
                let device = match arg(0).as_str() {
                    Some("clips") => &self.device_clips,
                    Some("models") => &self.device_models,
                    _ => &self.device_pictures,
                };
                Ok(match method {
                    "deviceStatus" => device.status(),
                    "deviceSetup" => device.setup(),
                    "deviceCancel" => device.cancel(),
                    _ => device.remove(),
                })
            }
            ("providers", _) => Ok(self.providers_call(method, args)),
            ("extensions", "connectors") => Ok(self.mcp_status()),
            // Abilities: start a connector from mcp.json now (again, if it runs or failed), or stop one that runs.
            ("extensions", "startConnector") => Ok(match self.mcp.start_one(&self.data_dir.join("mcp.json"), arg(0).as_str().unwrap_or(""), &self.core) {
                Ok(()) => json!({ "ok": true, "status": self.mcp_status() }),
                Err(error) => json!({ "ok": false, "error": error, "status": self.mcp_status() }),
            }),
            // Abilities › Add a Connector: written to mcp.json and started at once.
            ("extensions", "addConnector") => {
                let draft = arg(0);
                let text = |k: &str| draft.get(k).and_then(Value::as_str).unwrap_or("").to_owned();
                let words: Vec<String> = draft.get("args").and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect()).unwrap_or_default();
                let env = draft.get("env").and_then(Value::as_object).cloned().unwrap_or_default();
                if env.values().any(|v| !v.is_string()) {
                    return Ok(json!({ "ok": false, "error": "Every key's value must be text." }));
                }
                Ok(match crate::assistant::mcp::add_server(&self.data_dir.join("mcp.json"), &text("name"), &text("command"), &words, &env) {
                    // Saved either way: one that cannot start yet is listed with why, to fix and start again.
                    Ok(()) => {
                        let started = self.mcp.start_one(&self.data_dir.join("mcp.json"), &text("name"), &self.core);
                        json!({ "ok": true, "started": started.is_ok(), "status": self.mcp_status() })
                    }
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            // Abilities: sign in to a connector at an address that asked for it, in the browser; it starts once signed in.
            ("extensions", "connectorSignIn") => Ok(self.connector_sign_in(arg(0).as_str().unwrap_or(""))),
            ("extensions", "connectorSignInCancel") => {
                self.mcp.sign_ins.cancel(arg(0).as_str().unwrap_or(""));
                Ok(json!({ "ok": true }))
            }
            ("extensions", "removeConnector") => Ok(match crate::assistant::mcp::remove_server(&self.data_dir.join("mcp.json"), arg(0).as_str().unwrap_or("")) {
                Ok(entry) => {
                    self.mcp.stop_one(arg(0).as_str().unwrap_or(""), &self.core);
                    // Its sign-in goes with it.
                    self.mcp.sign_ins.cancel(arg(0).as_str().unwrap_or(""));
                    self.secrets.delete(&crate::assistant::mcp_sign_in::secret_name(arg(0).as_str().unwrap_or("")));
                    json!({ "ok": true, "status": self.mcp_status(), "removed": entry })
                }
                Err(error) => json!({ "ok": false, "error": error }),
            }),
            ("bots", "get") => Ok(self.bots_state()),
            ("bots", "create") => {
                let result = lock(&self.bots).create(arg(0));
                Ok(self.bot_result(result))
            }
            ("bots", "update") => {
                let id = arg(0).get("id").and_then(Value::as_str).unwrap_or("");
                let draft = arg(0).get("draft").unwrap_or(&Value::Null);
                let result = lock(&self.bots).update(id, draft);
                Ok(self.bot_result(result))
            }
            ("bots", "move") => {
                let id = arg(0).get("id").and_then(Value::as_str).unwrap_or("");
                let direction = arg(0).get("direction").and_then(Value::as_str).unwrap_or("");
                let result = lock(&self.bots).move_bot(id, direction);
                Ok(match result {
                    Ok(()) => {
                        self.announce_bots();
                        ok(json!({}))
                    }
                    Err(e) => failed(e),
                })
            }
            ("bots", "remove") => Ok(self.remove_bot(arg(0).as_str().unwrap_or(""))),
            _ => not_listed(namespace, method),
        }
    }
}
