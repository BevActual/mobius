//! Calls from the window about other programs on this computer.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn computer_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match (namespace, method) {
            // A step in the chat where Mobius used another program: Show window brings that window forward.
            ("computer", "focus") => {
                let computer = self.computer.get().filter(|_| self.preference("computerUse") == Value::Bool(true)).ok_or_else(|| BridgeError::NotAvailable("Using the computer is off.".into()))?;
                let window = arg(1).as_u64().ok_or_else(|| BridgeError::Invalid("window is needed".into()))?;
                crate::computer_use::computer::run(computer.as_ref(), crate::computer_use::computer::FOCUS, &json!({ "app": arg(0).as_str().unwrap_or_default(), "window": window })).map(|_| Value::Null).map_err(BridgeError::Invalid)
            }

            // The person started (true) or stopped (false) speaking to Mobius Live: what they point at meanwhile is what
            // "this" and "that" mean (computer.front).
            ("computer", "pointing") => {
                match self.computer.get().filter(|_| arg(0) == &json!(true) && self.preference("computerUse") == Value::Bool(true)) {
                    Some(computer) => crate::computer_use::computer::pointing::start(computer.clone()),
                    None => crate::computer_use::computer::pointing::stop(),
                }
                Ok(Value::Null)
            }

            // "Watch me do this": what the person does is kept as steps until they say that's it (watching.rs). Answers
            // whether other programs are seen too, or only Mobius.
            ("computer", "watch") => {
                let computer = self.computer.get().filter(|_| self.preference("computerUse") == Value::Bool(true)).cloned();
                let everywhere = computer.is_some();
                let emit = self.emit.clone();
                self.watching.start(computer, move |steps| emit("mobius:watching", json!({ "steps": steps })));
                Ok(json!({ "everywhere": everywhere }))
            }
            ("computer", "watched") => {
                self.watching.told(arg(0).as_str().unwrap_or_default(), arg(1).as_str().unwrap_or_default());
                Ok(Value::Null)
            }
            ("computer", "stopWatching") => Ok(json!(self.watching.stop())),

            // A reflex (docs/design/instant.md): what the person said to Mobius Live, done at once on this computer when
            // it is one plain, safe command in the program in front; `done: false` sends it to the model as before.
            ("computer", "reflex") => {
                let Some(computer) = self.computer.get().filter(|_| self.preference("computerUse") == Value::Bool(true)) else { return Ok(json!({ "done": false })) };
                let said: String = arg(0).as_str().unwrap_or_default().chars().take(crate::computer_use::computer::MAX_TYPED).collect();
                let started = std::time::Instant::now();
                let _ = crate::computer_use::computer::take_spent();
                let result = crate::computer_use::computer::reflex(computer.as_ref(), &said);
                let spent = crate::computer_use::computer::take_spent();
                let miss = crate::computer_use::computer::take_reflex_miss();
                if let Some(result) = &result {
                    self.note_timing(json!({ "step": "reflex", "ms": started.elapsed().as_millis() as u64, "ok": result.is_ok(), "read_ms": spent.read_ms, "act_ms": spent.act_ms, "wait_ms": spent.wait_ms }));
                } else if let Some(why) = &miss {
                    // A command that looked like a reflex and went to the model after all: why, and what trying cost.
                    self.note_timing(json!({ "step": "reflex", "ms": started.elapsed().as_millis() as u64, "ok": false, "handed_on": why, "read_ms": spent.read_ms, "act_ms": spent.act_ms, "wait_ms": spent.wait_ms }));
                }
                Ok(match result {
                    None => json!({ "done": false }),
                    Some(Ok(what)) => json!({ "done": true, "what": what }),
                    // It was meant for this program, but didn't go: the model tries, with the reason it failed.
                    Some(Err(why)) => json!({ "done": false, "why": why }),
                })
            }
            _ => not_listed(namespace, method),
        }
    }
}
