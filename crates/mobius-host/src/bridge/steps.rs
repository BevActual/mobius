//! What changed: a checkpoint for each step, the person's own stretches, taking control, and keeping or undoing changes.
use super::*;
use crate::assistant::turn_history::Turn;

impl Bridge {
    /// Let Mobius use the computer through the window system. Its tools are offered only while the person has
    /// "Let Mobius use this computer" on.
    pub fn set_computer(self: &Arc<Self>, computer: Arc<dyn crate::computer_use::computer::Computer>) {
        if self.computer.set(computer.clone()).is_ok() {
            self.offer_computer(self.preference("computerUse") == Value::Bool(true));
            let bridge = Arc::downgrade(self);
            computer.watch(Arc::new(move |person| {
                if let Some(bridge) = bridge.upgrade() {
                    bridge.person_acted(person);
                }
            }));
        }
    }

    /// The person used their own mouse or keyboard while Mobius was acting in another program: the turn that was
    /// acting pauses (they took over), or stops (Esc twice). Input long after Mobius last acted is theirs alone.
    pub(super) fn person_acted(&self, person: crate::computer_use::computer::Person) {
        let conversation = {
            let mut acting = lock(&self.computer_acting);
            let Some((conversation, at, paused)) = acting.as_mut() else { return };
            if at.elapsed() >= std::time::Duration::from_secs(20) {
                *acting = None;
                return;
            }
            match person {
                crate::computer_use::computer::Person::TookOver if *paused => return,
                crate::computer_use::computer::Person::TookOver => *paused = true,
                crate::computer_use::computer::Person::Stopped => {}
            }
            let conversation = conversation.clone();
            if person == crate::computer_use::computer::Person::Stopped {
                *acting = None;
            }
            conversation
        };
        if let Some(computer) = self.computer.get() {
            computer.show(None);
        }
        match person {
            crate::computer_use::computer::Person::TookOver => {
                let _ = self.agent.control(&conversation, true, None);
            }
            crate::computer_use::computer::Person::Stopped => self.agent.cancel(&conversation),
        }
    }

    /// Offer the computer tools to the agent, or take them away.
    pub(super) fn offer_computer(&self, on: bool) {
        if self.computer.get().is_none() {
            return;
        }
        for tool in crate::computer_use::computer::tool_descriptions() {
            if on {
                let _ = self.core.call("tools.register_external", tool, Duration::from_secs(5));
            } else {
                let _ = self.core.call("tools.unregister_external", json!({ "name": tool["name"] }), Duration::from_secs(5));
            }
        }
    }

    /// A call that may change the workspace starts: the chat is at work there from now on, and a checkpoint is taken
    /// of what is there before it, so nothing done since its last step (by the person, another chat or another
    /// program) is counted as this one's. When a quick look sees that nothing was done, the last checkpoint is it.
    pub(super) fn begin_step(&self, params: &Value, tool: &str) -> Option<StepBegun> {
        if !(may_change_workspace(tool) || mobius_mcp::hub::is_mcp_tool(tool)) {
            return None;
        }
        let conversation = params["conversation"].as_str()?;
        wait_for_marks(&self.marking);
        let turn = self.turn_history.running_start(conversation)?;
        let id = self.hands.begin(Some(conversation), &params["arguments"], hands::area_of(tool));
        match self.hands.mark(&self.workspace, "before a step of the assistant's turn", false) {
            Ok(Some(before)) => Some(StepBegun { id, turn, before }),
            other => {
                if let Err(error) = other {
                    eprintln!("[changes] no mark before {tool}: {error}");
                }
                self.hands.end(id);
                None
            }
        }
    }

    /// The call ended (`ok`, or refused or failed part of the way): a checkpoint, so what that one step changed can be
    /// listed and put back on its own. Reading calls, the browser's and the web's change nothing there and take none.
    ///
    /// The checkpoint is taken in the background, beside the model's next answer: on the PC each took about half a
    /// second, and every write waited for it before its result went back. The step is noted at once, in order; what it
    /// changed is filled in when taken. Whatever needs it waits for it as for the turn's first (`wait_for_marks`):
    /// the next call that may change the workspace, the turn's end and the changes window.
    pub(super) fn mark_step(&self, params: &Value, tool: &str, ok: bool, begun: Option<StepBegun>) {
        let conversation = params["conversation"].as_str().unwrap_or("").to_owned();
        let call = params["call_id"].as_str().unwrap_or("").to_owned();
        let turn = begun.as_ref().map(|b| b.turn.clone()).or_else(|| lock(&self.turn_marks).get(&conversation).cloned());
        // Every call is noted, a reading one without a checkpoint, so a call is told apart from an earlier one with the
        // same id (some models number their calls afresh in each answer) by how many came before it.
        let mut nth = 0;
        if let (true, false, Some(turn)) = (ok, call.is_empty(), &turn) {
            let mut steps = lock(&self.step_marks);
            let list = steps.entry(conversation.clone()).or_default();
            // Only the last turn's steps are kept.
            list.retain(|s| s.turn == *turn);
            nth = list.iter().filter(|s| s.call == call && s.tool == tool).count();
            list.push(StepMark { turn: turn.clone(), call: call.clone(), tool: tool.to_owned(), nth, undone: false, wrote: Vec::new() });
        }
        let Some(StepBegun { id, turn, before }) = begun else { return };
        let workspace = mobius_workspace::files::Workspace::new(self.data_dir.join("workspace"), self.data_dir.join("checkpoints"));
        let (steps, hands, history) = (Arc::clone(&self.step_marks), Arc::clone(&self.hands), Arc::clone(&self.turn_history));
        let (tool, ended) = (tool.to_owned(), SystemTime::now());
        self.queue_mark(move || {
            let started = std::time::Instant::now();
            // A step that is there to change something is looked at file by file; one that failed or that another
            // program did only when a quick look sees a change.
            let sure = ok && may_change_workspace(&tool);
            let settled = hands.mark(&workspace, "after a step of the assistant's turn", sure).and_then(|after| {
                let after = after.ok_or("nothing was saved")?;
                let settled = if after == before { hands::Settled::default() } else { hands.settle(&workspace, id, &before, &after, ended)? };
                Ok((after, settled))
            });
            slow("tool", "checkpoint after the step", started);
            let (after, settled) = match settled {
                Ok(done) => done,
                Err(error) => {
                    eprintln!("[changes] what {tool} changed is not known: {error}");
                    hands.end(id);
                    return;
                }
            };
            // A command left running goes on writing in its project, until the turn ends.
            if tool == "code.start" && ok { hands.linger(&conversation, id, &after, true) } else { hands.end(id) }
            let moved = if matches!(tool.as_str(), "files.move" | "files.rename") {
                let files: Vec<String> = settled.wrote.iter().map(|w| w.path.clone()).collect();
                workspace.left_out_moves(&before, Some(&after), &files).unwrap_or_default()
            } else {
                Vec::new()
            };
            hands.knows(&conversation, &settled.wrote);
            if !settled.wrote.is_empty() || !moved.is_empty() {
                history.wrote(&conversation, &turn, &settled.wrote, moved, settled.together);
            }
            if let Some(step) = lock(&steps).get_mut(&conversation).and_then(|l| l.iter_mut().find(|s| ok && s.turn == turn && s.call == call && s.tool == tool && s.nth == nth)) {
                step.wrote = settled.wrote;
            }
        });
    }

    /// Takes a turn's checkpoint after the ones asked for before it, counted in `marking` until it is taken.
    pub(super) fn queue_mark(&self, job: impl FnOnce() + Send + 'static) {
        *lock(&self.marking.0) += 1;
        let marking = Arc::clone(&self.marking);
        let job: Box<dyn FnOnce() + Send> = Box::new(move || {
            job();
            marked(&marking);
        });
        // The queue's thread could not start: taken here instead.
        if let Err(std::sync::mpsc::SendError(job)) = self.mark_queue.send(job) {
            job();
        }
    }

    /// The tab a browser tool used is the task's while it runs: read by Mobius, or driven by it (opening, clicking,
    /// typing). Reading a tab Mobius drives leaves it driven.
    pub(super) fn mark_driver(&self, browser: &mobius_browser::tabs::Browser, tool: &str, args: &Value, result: &str, conversation: &str) {
        use mobius_browser::tabs::Driver;
        if conversation.is_empty() || tool == "browser.tabs" {
            return;
        }
        let from_result = serde_json::from_str::<Value>(result).ok().and_then(|v| v.get("tabId").and_then(Value::as_str).map(str::to_owned));
        let Some(tab) = from_result.or_else(|| args.get("tabId").and_then(Value::as_str).map(str::to_owned)).or_else(|| browser.active_id()) else { return };
        let driver = if tool == "browser.read" { Driver::Reading } else { Driver::Mobius };
        let current = browser.driver(&tab);
        if current == Some(Driver::Yours) || (driver == Driver::Reading && current == Some(Driver::Mobius)) {
            return;
        }
        lock(&self.tab_drivers).insert(tab.clone(), conversation.to_owned());
        browser.set_driver(&tab, Some(driver));
    }

    /// Saves where things stand before a turn the person didn't start from a window, so what it changes can be reviewed.
    pub(super) fn mark_before(&self, conversation: &str, ask: &str, why: &str) {
        match self.workspace.mark(why) {
            Ok(Some(mark)) => {
                let mut marks = lock(&self.turn_marks);
                marks.insert(conversation.to_owned(), mark.clone());
                mobius_store::file::write_json(&self.data_dir.join("turn-marks.json"), &json!(*marks));
                self.turn_history.started(conversation, &mark, ask);
            }
            Ok(None) => {}
            Err(error) => eprintln!("[changes] no mark {why}: {error}"),
        }
    }

    /// What the last agent turn of a conversation changed in the workspace, and putting it back.
    /// Open pages and lists reload with what was put back; `undo` adds no new marks.
    pub(super) fn reload_after_undo(&self, path: Option<&str>) {
        let note = path.and_then(|p| p.strip_prefix("notes/"));
        (self.emit)("mobius:notes-changed", json!({ "path": note, "by": "undo" }));
        (self.emit)("mobius:docs-changed", json!({ "path": path.and_then(|p| p.strip_prefix("docs/")), "by": "undo" }));
        (self.emit)("mobius:slides-changed", json!({ "path": path.and_then(|p| p.strip_prefix("slides/")), "by": "undo" }));
        (self.emit)("mobius:designs-changed", json!({ "path": path.and_then(|p| p.strip_prefix("designs/")), "by": "undo" }));
        (self.emit)("mobius:boards-changed", json!({ "path": path.and_then(|p| p.strip_prefix("boards/")), "by": "undo" }));
        (self.emit)("mobius:publish-changed", json!({ "path": path.and_then(|p| p.strip_prefix("publish/")), "by": "undo" }));
        (self.emit)("mobius:motion-changed", json!({ "path": path.and_then(|p| p.strip_prefix("motion/")), "by": "undo" }));
        (self.emit)("mobius:cad-changed", json!({ "path": path.and_then(|p| p.strip_prefix("cad/")), "by": "undo" }));
        (self.emit)("mobius:scene-changed", json!({ "path": path.and_then(|p| p.strip_prefix("scene/")), "by": "undo" }));
        (self.emit)("mobius:rooms-changed", json!({ "path": path.and_then(|p| p.strip_prefix("rooms/")), "by": "undo" }));
        (self.emit)("mobius:notebooks-changed", json!({ "path": path.and_then(|p| p.strip_prefix("notebooks/")), "by": "undo" }));
        (self.emit)("mobius:money-changed", json!({ "path": path.and_then(|p| p.strip_prefix("money/")), "by": "undo" }));
        (self.emit)("mobius:forms-changed", json!({ "path": path.and_then(|p| p.strip_prefix("forms/")), "by": "undo" }));
        (self.emit)("mobius:cards-changed", json!({ "path": path.and_then(|p| p.strip_prefix("cards/")), "by": "undo" }));
        (self.emit)("mobius:type-changed", json!({ "path": path.and_then(|p| p.strip_prefix("type/")), "by": "undo" }));
        (self.emit)("mobius:media-changed", json!({ "path": path.and_then(|p| p.strip_prefix("media/")), "by": "undo" }));
        (self.emit)("mobius:pdf-changed", json!({ "path": path.and_then(|p| p.strip_prefix("pdf/")), "by": "undo" }));
        (self.emit)("mobius:views-changed", json!({ "path": path.and_then(|p| p.strip_prefix("views/")), "by": "undo" }));
        (self.emit)("mobius:research-changed", json!({ "path": path.and_then(|p| p.strip_prefix("research/")), "by": "undo" }));
        (self.emit)("mobius:reading-changed", json!({ "path": path.and_then(|p| p.strip_prefix("reading/")), "by": "undo" }));
        (self.emit)("mobius:wiki-changed", json!({ "path": path.and_then(|p| p.strip_prefix("wiki/")), "by": "undo" }));
        (self.emit)("mobius:databases-changed", json!({ "name": path.and_then(|p| p.strip_prefix("databases/")).and_then(|p| p.strip_suffix(".sqlite").or(p.strip_suffix(".list.json"))), "by": "undo" }));
        (self.emit)("mobius:songs-changed", json!({ "path": path.and_then(|p| p.strip_prefix("studio/")), "by": "undo" }));
        (self.emit)("mobius:skills-changed", json!({ "name": path.and_then(|p| p.strip_prefix("skills/")).and_then(|p| p.split('/').next()), "by": "undo" }));
        (self.emit)("mobius:video-changed", json!({ "project": path.and_then(|p| p.strip_prefix("video/")).and_then(|p| p.split('/').next()), "by": "undo" }));
        (self.emit)("mobius:photos-changed", json!({ "path": path.and_then(|p| p.strip_prefix("photos/")).map(|p| p.strip_suffix(mobius_workspace::photos::EDITS_SUFFIX).unwrap_or(p)), "by": "undo" }));
        (self.emit)("mobius:sheets-changed", json!({ "workbook": path.and_then(|p| p.strip_prefix("sheets/")).and_then(|p| p.split('/').next()), "by": "undo" }));
        (self.emit)("mobius:contacts-changed", json!({ "book": path.and_then(|p| p.strip_prefix("contacts/")).and_then(|p| p.split('/').next()), "by": "undo" }));
        (self.emit)("mobius:recordings-changed", json!({ "name": path.and_then(|p| p.strip_prefix("recordings/")).and_then(|p| p.split('/').next()), "by": "undo" }));
        // Paint is told that some picture changed, not which: an open one is not read again, so it is not saved over it.
        (self.emit)("mobius:paint-changed", json!({ "name": null, "by": "undo" }));
        for thing in mobius_apps::things() {
            let (event, tells, which) = thing.changed(path);
            (self.emit)(&event, json!({ tells: which, "by": "undo" }));
        }
        if path.is_none_or(|p| p.starts_with("code/")) {
            let inner = path.and_then(|p| p.strip_prefix("code/")).and_then(|p| p.split_once('/'));
            (self.emit)("mobius:code-changed", json!({ "project": inner.map(|i| i.0), "path": inner.map(|i| i.1), "by": "undo" }));
        }
        if path.is_none_or(|p| p.starts_with("calendar/")) {
            (self.emit)("mobius:calendar-changed", json!({ "calendar": path.and_then(calendar_of_path), "by": "undo" }));
        }
    }

    pub(super) fn changes_call(&self, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        let Some(conversation) = arg(0).as_str().filter(|c| is_conversation_id(c)) else {
            return Ok(failed("That conversation is not known."));
        };
        // What a turn changed is counted from its start, once that is saved.
        let waited = std::time::Instant::now();
        wait_for_marks(&self.marking);
        slow("changes", "waiting for the turn's start to be saved", waited);
        let waited = std::time::Instant::now();
        wait_for_marks(&self.ending);
        slow("changes", "waiting for the turn's end to be saved", waited);
        let started = std::time::Instant::now();
        // Putting something back writes files here; in a remote project (code_remote.rs) they go to its remote too.
        let writes = matches!(method, "undo" | "undoFile" | "undoFiles" | "undoStep" | "undoTurnFile" | "rewind" | "undoRewind");
        let before = if writes && crate::apps::code::code_remote::any(self.workspace.root()) { self.workspace.mark("before putting back").ok().flatten() } else { None };
        let out = self.changes_answer(method, conversation, args);
        if let Some(before) = before
            && let Ok(Some(after)) = self.workspace.mark("after putting back")
            && let Ok(changed) = self.workspace.changed_between(&before, &after)
        {
            crate::apps::code::code_remote::send_changes(self.workspace.root(), &changed);
        }
        slow("changes", method, started);
        out
    }

    pub(super) fn changes_answer(&self, method: &str, conversation: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        // The person kept a turn's changes (all of them, or one app's folder): sync may send them now.
        if method == "kept" {
            let (Some(start), folder) = (arg(1).as_str().filter(|c| mobius_workspace::checkpoints::is_checkpoint_id(c)), arg(2).as_str().unwrap_or("")) else {
                return Ok(failed("Which turn?"));
            };
            if !folder.is_empty() && !is_app_folder(folder) {
                return Ok(failed("That is not a workspace folder."));
            }
            if !self.turn_history.keep(conversation, start, folder) {
                return Ok(failed("That turn is not known."));
            }
            self.syncs.kept();
            self.server_sync.saved();
            return Ok(json!({ "ok": true }));
        }
        if let Some(out) = self.older_turns_call(method, conversation, args) {
            return Ok(out);
        }
        let mark = lock(&self.turn_marks).get(conversation).cloned();
        let Some(turn) = mark.and_then(|mark| self.turn_history.find(conversation, &mark)) else {
            return Ok(match method {
                "lastTurn" => json!({ "checkpoint": null, "files": [] }),
                "steps" => json!({ "ok": true, "steps": [] }),
                _ => failed("There is nothing to undo."),
            });
        };
        let turn = self.up_to_now(conversation, turn);
        // Only what its own steps changed is the turn's: what the person, another chat or another program changed
        // meanwhile or since is theirs, never listed with the turn and never put back by its Undo.
        let changes = match hands::changes_of(&self.workspace, &turn) {
            Ok(changes) => changes,
            Err(e) => return Ok(failed(e)),
        };
        let mine = |path: &str| changes.wrote.iter().find(|w| w.path == path);
        const RUNNING: &str = "Mobius is still working on that turn.";
        let read = |text: Result<Option<String>, String>| match text {
            Ok(text) => json!({ "ok": true, "text": text }),
            Err(e) => failed(e),
        };
        Ok(match method {
            // A move is listed as both its paths in `files`, and paired in `moves`, so the window counts it once.
            "lastTurn" => {
                let (mut files, mut moves) = hands::listed(&self.workspace, &turn, &changes);
                // A file put back as it was before the turn (by a step's Undo, or one file's) is no longer its change: it
                // leaves the list, and an app's review bar goes with its last file. It stays out after the person edits
                // it again: it is theirs now.
                let now = match self.workspace.versions_now(&changes.files()) {
                    Ok(now) => now,
                    Err(e) => return Ok(failed(e)),
                };
                let gone: std::collections::HashSet<&str> = changes.wrote.iter().filter(|w| !w.stands() || now.get(&w.path) == w.was.as_ref()).map(|w| w.path.as_str()).collect();
                files.retain(|f| !gone.contains(f.as_str()));
                moves.retain(|(from, to)| !(gone.contains(from.as_str()) && gone.contains(to.as_str())));
                json!({ "checkpoint": turn.start, "files": files, "moves": moves_json(&moves) })
            }
            // The turn's files only; one changed again since is left as it is, and said.
            "undo" => self.put_turn_back(conversation, &turn, &changes, None),
            // Several of the turn's files back at once (a Discard), with one checkpoint rather than one each. When they are
            // all its files, what its moves left behind (archives, the folders it made) goes back too, as Undo does.
            "undoFiles" => {
                let asked: Vec<String> = arg(1).as_array().map(|l| l.iter().filter_map(Value::as_str).map(str::to_owned).collect()).unwrap_or_default();
                if turn.end.is_none() {
                    return Ok(failed(RUNNING));
                }
                // None of them is this turn's (another was asked since): nothing would go back, so it isn't said to.
                if !asked.is_empty() && !asked.iter().any(|a| mine(a).is_some() || changes.moved.iter().any(|(from, to)| from == a || to == a)) {
                    return Ok(failed("That turn did not change it."));
                }
                self.put_turn_back(conversation, &turn, &changes, Some(&asked))
            }
            // The file as it was before the turn, to show what changed. `null` when the turn made it.
            "before" => match arg(1).as_str() {
                Some(path) => read(self.read_before(&turn, path)),
                None => failed("Which file?"),
            },
            // The file as the turn left it, so an app can tell what the person changed since from what the turn did.
            "after" => match (arg(1).as_str(), &turn.end) {
                (Some(path), Some(end)) => read(match mine(path) {
                    Some(w) => w.left.as_deref().map_or(Ok(None), |v| self.workspace.read_version(v)),
                    None => self.workspace.read_at(end, path),
                }),
                (Some(_), None) => failed(RUNNING),
                (None, _) => failed("Which file?"),
            },
            // Each step of the turn that changed something: its call, its files, and whether it was put back already.
            "steps" => {
                let steps = self.steps_of(conversation, &turn.start);
                let all: Vec<String> = steps.iter().filter(|s| !s.undone).flat_map(|s| s.wrote.iter().map(|w| w.path.clone())).collect();
                let now = self.workspace.versions_now(&all).unwrap_or_default();
                let steps: Vec<Value> = steps
                    .into_iter()
                    .map(|step| {
                        let files: Vec<&str> = step.wrote.iter().map(|w| w.path.as_str()).collect();
                        // Every file it changed was changed again after it (by a later step, or by the person): its Undo
                        // would put nothing back, and says so before it is pressed.
                        let later = !step.undone && step.wrote.iter().all(|w| now.get(&w.path) != w.left.as_ref());
                        json!({ "callId": step.call, "tool": step.tool, "nth": step.nth, "files": files, "undone": step.undone, "later": later })
                    })
                    .collect();
                json!({ "ok": true, "steps": steps })
            }
            // One step's files back as they were before it. A file changed again since (by a later step, or by the
            // person) is left as it is, and said; when all of them were, nothing goes back.
            "undoStep" => {
                if turn.end.is_none() {
                    return Ok(failed(RUNNING));
                }
                let (Some(call), Some(tool), nth) = (arg(1).as_str(), arg(2).as_str(), arg(3).as_u64().unwrap_or(0) as usize) else {
                    return Ok(failed("Which step?"));
                };
                let Some(step) = self.steps_of(conversation, &turn.start).into_iter().find(|s| s.call == call && s.tool == tool && s.nth == nth) else {
                    return Ok(failed("That step changed nothing that can be put back."));
                };
                if step.undone {
                    return Ok(failed("That step was put back already."));
                }
                let (back, kept) = match hands::put_back(&self.workspace, &step.wrote) {
                    Ok(done) => done,
                    Err(e) => return Ok(failed(e)),
                };
                if back.is_empty() {
                    return Ok(json!({ "ok": false, "later": true, "error": CHANGED_LATER.replace("that turn", "this step") }));
                }
                if let Some(s) = lock(&self.step_marks).get_mut(conversation).and_then(|l| l.iter_mut().find(|s| s.turn == turn.start && s.call == call && s.tool == tool && s.nth == nth)) {
                    s.undone = true;
                }
                // Only a file now as it was before the turn is put back for good: one an earlier step changed too is
                // still the turn's.
                self.turn_history.change(conversation, &turn.start, |t| {
                    for w in t.wrote.iter_mut().flatten() {
                        if let Some(s) = step.wrote.iter().find(|s| s.path == w.path && back.contains(&s.path)) {
                            w.left.clone_from(&s.was);
                            w.back = w.left == w.was;
                        }
                    }
                });
                self.reload_after_undo(None);
                json!({ "ok": true, "files": back, "kept": kept })
            }
            "undoFile" => match arg(1).as_str() {
                Some(path) => self.put_file_back(conversation, &turn, path, arg(2).as_bool() == Some(true)),
                None => failed("Which file?"),
            },
            _ => return Err(BridgeError::NotAvailable(format!("changes.{method}"))),
        })
    }

    /// The last turn's steps (begun at `turn`) that changed something.
    fn steps_of(&self, conversation: &str, turn: &str) -> Vec<StepMark> {
        lock(&self.step_marks).get(conversation).into_iter().flatten().filter(|s| s.turn == turn && !s.wrote.is_empty()).cloned().collect()
    }

    /// A turn still running, with what its work that goes on after a step (a command, a program) has done so far.
    fn up_to_now(&self, conversation: &str, turn: Turn) -> Turn {
        if turn.end.is_some() || !self.hands.lingers(conversation) {
            return turn;
        }
        match self.hands.mark(&self.workspace, "a look at the turn so far", false) {
            Ok(Some(now)) => {
                finish_lingering(&self.hands, &self.turn_history, &self.workspace, conversation, &turn.start, &now, false);
                self.turn_history.find(conversation, &turn.start).unwrap_or(turn)
            }
            _ => turn,
        }
    }

    /// A file's text before a turn changed it: before its own first change, so what someone else wrote in it after the
    /// turn began is not shown as the turn's.
    pub(super) fn read_before(&self, turn: &Turn, path: &str) -> Result<Option<String>, String> {
        match turn.wrote.iter().flatten().find(|w| w.path == path) {
            Some(w) => w.was.as_deref().map_or(Ok(None), |v| self.workspace.read_version(v)),
            None => self.workspace.read_at(&turn.start, path),
        }
    }

    /// Puts a turn's files back, all of them or the ones `asked` for, all at once: one by one, each took a checkpoint of
    /// its own, and a tidy of a hundred files took most of a minute to undo.
    fn put_turn_back(&self, conversation: &str, turn: &Turn, changes: &hands::Changes, asked: Option<&[String]>) -> Value {
        let wanted = |path: &String| asked.is_none_or(|a| a.contains(path));
        let done = hands::put_back(&self.workspace, changes.wrote.iter().filter(|w| w.stands() && wanted(&w.path))).and_then(|(back, kept)| {
            // A move of a file checkpoints leave out goes back by its own paths when only it was asked for; when the
            // whole turn goes back, they all do.
            let rest: Vec<Wrote> = changes.wrote.iter().filter(|w| w.stands() && !wanted(&w.path) && !w.path.starts_with(".comments/")).cloned().collect();
            let whole = asked.is_none() || self.still_free(&rest)?.0.is_empty();
            let moved: Vec<(String, String)> = changes.moved.iter().filter(|(from, to)| whole || (wanted(from) && wanted(to))).cloned().collect();
            self.workspace.move_back(&moved)?;
            Ok((back, kept))
        });
        match done {
            Ok((back, kept)) => {
                self.went_back(conversation, turn, &back);
                self.reload_after_undo(None);
                json!({ "ok": true, "kept": kept })
            }
            Err(e) => failed(e),
        }
    }

    /// Puts one file of a turn back. One changed again since only when the person says so (`force`), once they know.
    pub(super) fn put_file_back(&self, conversation: &str, turn: &Turn, path: &str, force: bool) -> Value {
        let done = hands::changes_of(&self.workspace, turn).and_then(|changes| {
            let Some(w) = changes.wrote.iter().find(|w| w.path == path).cloned() else {
                return match changes.moved.iter().find(|(from, to)| from == path || to == path) {
                    Some(pair) => self.workspace.move_back(std::slice::from_ref(pair)).map(|()| true),
                    None => Err("That turn did not change it.".into()),
                };
            };
            if force {
                return self.workspace.put_versions(&[(w.path, w.was)]).map(|()| true);
            }
            hands::put_back(&self.workspace, [&w]).map(|(back, _)| !back.is_empty())
        });
        match done {
            Ok(true) => {
                self.went_back(conversation, turn, &[path.to_owned()]);
                self.reload_after_undo(Some(path));
                json!({ "ok": true })
            }
            Ok(false) => json!({ "ok": false, "later": true, "error": CHANGED_LATER }),
            Err(e) => failed(e),
        }
    }

    /// Notes that these files of a turn were put back: no longer its change, even once the person edits them after.
    fn went_back(&self, conversation: &str, turn: &Turn, files: &[String]) {
        self.turn_history.change(conversation, &turn.start, |t| {
            t.wrote.iter_mut().flatten().filter(|w| files.contains(&w.path)).for_each(|w| w.back = true);
        });
    }

    /// Which of these would go back, and which stay as someone changed them since.
    pub(super) fn still_free(&self, wrote: &[Wrote]) -> Result<(Vec<String>, Vec<String>), String> {
        let standing: Vec<&Wrote> = wrote.iter().filter(|w| w.stands()).collect();
        let now = self.workspace.versions_now(&standing.iter().map(|w| w.path.clone()).collect::<Vec<_>>())?;
        let (free, kept): (Vec<&Wrote>, Vec<&Wrote>) = standing.into_iter().partition(|w| w.free(now.get(&w.path)));
        let paths = |l: Vec<&Wrote>| l.into_iter().map(|w| w.path.clone()).collect();
        Ok((paths(free), paths(kept)))
    }

    /// What a chat's turns after the one that began at `start` changed, as one change.
    pub(super) fn after_turn(&self, conversation: &str, start: &str) -> Result<hands::Changes, String> {
        let turns = self.turn_history.turns(conversation);
        let mut all = hands::Changes::default();
        for turn in turns.iter().take_while(|t| t.start != start).collect::<Vec<_>>().into_iter().rev() {
            let changes = hands::changes_of(&self.workspace, &self.up_to_now(conversation, turn.clone()))?;
            hands::add(&mut all.wrote, &changes.wrote.into_iter().filter(Wrote::stands).collect::<Vec<_>>(), false);
            all.moved.extend(changes.moved);
        }
        Ok(all)
    }
}

const CHANGED_LATER: &str = "This changed again after that turn. Putting it back would lose those changes too.";

/// Adds what a turn's work that went on after its steps wrote up to `to` to the turn; that work is over when the turn is.
pub(super) fn finish_lingering(hands: &Hands, history: &crate::assistant::turn_history::TurnHistory, workspace: &mobius_workspace::files::Workspace, conversation: &str, turn: &str, to: &str, done: bool) {
    if !hands.lingers(conversation) {
        return;
    }
    let known = history.find(conversation, turn).and_then(|t| t.wrote).unwrap_or_default();
    let wrote = hands.settle_lingering(workspace, conversation, to, &known, done);
    if !wrote.is_empty() {
        history.wrote(conversation, turn, &wrote, Vec::new(), true);
    }
}
