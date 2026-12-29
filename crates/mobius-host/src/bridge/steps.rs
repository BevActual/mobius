//! What changed: a checkpoint for each step, the person's own stretches, taking control, and keeping or undoing changes.
use super::*;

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

    /// After a call that may have changed the workspace: a checkpoint, so what that one step changed can be listed and
    /// put back on its own. Reading calls, the browser's and the web's change nothing there and take none.
    ///
    /// The checkpoint is taken in the background, beside the model's next answer: on the PC each took about half a
    /// second, and every write waited for it before its result went back. The step is noted at once, in order; its
    /// checkpoint is filled in when taken. Whatever needs it waits for it as for the turn's first (`wait_for_marks`):
    /// the next call that may change the workspace, the turn's end, the changes window and the person taking over.
    pub(super) fn mark_step(&self, params: &Value, tool: &str) {
        let (Some(conversation), Some(call)) = (params["conversation"].as_str(), params["call_id"].as_str()) else {
            return;
        };
        let Some(turn) = lock(&self.turn_marks).get(conversation).cloned() else {
            return;
        };
        // Every call is noted, a reading one without a checkpoint, so a call is told apart from an earlier one with the
        // same id (some models number their calls afresh in each answer) by how many came before it.
        let nth = {
            let mut steps = lock(&self.step_marks);
            let list = steps.entry(conversation.to_owned()).or_default();
            // Only the last turn's steps are kept.
            list.retain(|s| s.turn == turn);
            let nth = list.iter().filter(|s| s.call == call && s.tool == tool).count();
            list.push(StepMark { turn: turn.clone(), call: call.to_owned(), tool: tool.to_owned(), nth, after: None, undone: false, put_back: Vec::new() });
            nth
        };
        if !may_change_workspace(tool) {
            return;
        }
        let workspace = mobius_workspace::files::Workspace::new(self.data_dir.join("workspace"), self.data_dir.join("checkpoints"));
        let steps = Arc::clone(&self.step_marks);
        let (conversation, call, tool) = (conversation.to_owned(), call.to_owned(), tool.to_owned());
        self.queue_mark(move || {
            let started = std::time::Instant::now();
            let after = match workspace.mark("after a step of the assistant's turn") {
                Ok(after) => after,
                Err(error) => {
                    eprintln!("[changes] no mark after {tool}: {error}");
                    None
                }
            };
            slow("tool", "checkpoint after the step", started);
            if let Some(step) = lock(&steps).get_mut(&conversation).and_then(|l| l.iter_mut().find(|s| s.turn == turn && s.call == call && s.tool == tool && s.nth == nth)) {
                step.after = after;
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

    /// How many of the last turn's steps took a checkpoint so far.
    pub(super) fn steps_taken(&self, conversation: &str) -> usize {
        lock(&self.turn_marks).get(conversation).cloned().map_or(0, |turn| self.steps_of(conversation, &turn).len())
    }

    /// The checkpoint as the person takes over (`theirs`) or hands back, when the conversation has a turn: it opens or
    /// closes their stretch of the turn.
    pub(super) fn control_mark(&self, conversation: &str, theirs: bool) -> Option<String> {
        lock(&self.turn_marks).get(conversation)?;
        // A step's checkpoint still being taken comes first, so the person's stretch starts (or ends) after it.
        wait_for_marks(&self.marking);
        match self.workspace.mark(if theirs { "the person took over" } else { "the person handed back" }) {
            Ok(at) => at,
            Err(error) => {
                eprintln!("[changes] no mark as control changed: {error}");
                None
            }
        }
    }

    pub(super) fn open_yours(&self, conversation: &str, at: String) {
        self.control_window(conversation, at, None);
    }

    /// Closes the person's stretch at `at`, after `steps` of Mobius's steps.
    pub(super) fn close_yours(&self, conversation: &str, at: String, steps: usize) {
        self.control_window(conversation, at, Some(steps));
    }

    pub(super) fn control_window(&self, conversation: &str, at: String, back_after: Option<usize>) {
        let Some(turn) = lock(&self.turn_marks).get(conversation).cloned() else { return };
        let mut all = lock(&self.yours);
        let list = all.entry(conversation.to_owned()).or_default();
        list.retain(|y| y.turn == turn);
        match back_after {
            None => {
                if !list.iter().any(|y| y.to.is_none()) {
                    list.push(Yours { turn, from: at, to: None, steps_before_back: 0 });
                }
            }
            Some(steps) => {
                if let Some(open) = list.iter_mut().find(|y| y.to.is_none()) {
                    open.to = Some(at);
                    open.steps_before_back = steps;
                }
            }
        }
    }

    /// Files only the person changed during the turn (while they had control) and no step of Mobius's touched: theirs,
    /// so the turn neither lists them nor puts them back. `end` is the turn's end, or None while it runs.
    pub(super) fn yours_only(&self, conversation: &str, turn: &str, end: Option<&str>) -> std::collections::HashSet<String> {
        let (windows, resumes): (Vec<(String, Option<String>)>, std::collections::HashMap<usize, String>) = {
            let all = lock(&self.yours);
            let mine: Vec<&Yours> = all.get(conversation).into_iter().flatten().filter(|y| y.turn == turn).collect();
            (
                mine.iter().map(|y| (y.from.clone(), y.to.clone().or_else(|| end.map(str::to_owned)))).collect(),
                mine.iter().filter_map(|y| y.to.clone().map(|to| (y.steps_before_back, to))).collect(),
            )
        };
        if windows.is_empty() {
            return std::collections::HashSet::new();
        }
        let mut theirs: std::collections::HashSet<String> = std::collections::HashSet::new();
        for (from, to) in windows {
            let changed = match &to {
                Some(to) => self.workspace.changed_between(&from, to),
                None => self.workspace.changed_since(&from),
            };
            theirs.extend(changed.unwrap_or_default());
        }
        for (i, (_, before, after)) in self.steps_of(conversation, turn).into_iter().enumerate() {
            // The first step after a hand back counts from there.
            let before = resumes.get(&i).cloned().unwrap_or(before);
            for path in self.workspace.changed_between(&before, &after).unwrap_or_default() {
                theirs.remove(&path);
            }
        }
        theirs
    }

    /// The last turn's steps (begun at `turn`) that took a checkpoint, with the checkpoint before each.
    pub(super) fn steps_of(&self, conversation: &str, turn: &str) -> Vec<(StepMark, String, String)> {
        let steps = lock(&self.step_marks);
        let mut before = turn.to_owned();
        let mut out = Vec::new();
        for step in steps.get(conversation).into_iter().flatten().filter(|s| s.turn == turn) {
            if let Some(after) = &step.after {
                out.push((step.clone(), before.clone(), after.clone()));
                before = after.clone();
            }
        }
        out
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
        let Some(mark) = mark else {
            return Ok(match method {
                "lastTurn" => json!({ "checkpoint": null, "files": [] }),
                "steps" => json!({ "ok": true, "steps": [] }),
                _ => failed("There is nothing to undo."),
            });
        };
        // Once the turn has ended, only what it changed is its own: what the person (or anything else) changed after
        // its end is theirs, never listed with the turn and never put back by its Undo.
        let end = self.turn_history.find(conversation, &mark).and_then(|t| t.end);
        let turn_files = || match &end {
            Some(end) => self.workspace.changed_between(&mark, end),
            None => self.workspace.changed_since(&mark),
        };
        let changed_later = |path: &str| end.as_deref().and_then(|e| self.workspace.changed_since(e).ok()).is_some_and(|f| f.iter().any(|p| p == path));
        Ok(match method {
            // A move is listed as both its paths in `files`, and paired in `moves`, so the window counts it once.
            "lastTurn" => match self.workspace.turn_diff(&mark, end.as_deref()) {
                Ok(mut diff) => {
                    let left_out = self.workspace.left_out_moves(&mark, end.as_deref(), &diff.files).unwrap_or_default();
                    // Once the turn has ended, a file put back as it was before it (by a step's Undo, or one file's) is
                    // no longer its change: it leaves the list, and an app's review bar goes with its last file.
                    if end.is_some()
                        && let Ok(now) = self.workspace.changed_since(&mark)
                    {
                        let now: std::collections::HashSet<String> = now.into_iter().collect();
                        // A file a step's Undo put back stays out after the person edits it again: it is theirs now.
                        let put_back: std::collections::HashSet<String> = lock(&self.step_marks)
                            .get(conversation)
                            .map(|l| l.iter().filter(|s| s.turn == mark).flat_map(|s| s.put_back.iter().cloned()).collect())
                            .unwrap_or_default();
                        let now: std::collections::HashSet<String> = now.into_iter().filter(|f| !put_back.contains(f)).collect();
                        diff.files.retain(|f| now.contains(f));
                        diff.moves.retain(|(from, to)| now.contains(from) || now.contains(to));
                    }
                    // What the person changed while they had control is theirs.
                    let yours = self.yours_only(conversation, &mark, end.as_deref());
                    diff.files.retain(|f| !yours.contains(f));
                    diff.moves.retain(|(from, to)| !(yours.contains(from) && yours.contains(to)));
                    let (files, moves) = turn_changes(diff, left_out);
                    json!({ "checkpoint": mark, "files": files, "moves": moves })
                }
                Err(e) => failed(e),
            },
            "undo" => match (&end, turn_files()) {
                // Still running: everything since its start is the turn's.
                (None, _) => match self.workspace.restore(&mark) {
                    Ok(()) => {
                        self.reload_after_undo(None);
                        json!({ "ok": true })
                    }
                    Err(e) => failed(e),
                },
                (Some(end), Ok(files)) => {
                    // The turn's files only; one changed again since is left as it is, and said.
                    // What the person changed while they had control stays as they left it.
                    let yours = self.yours_only(conversation, &mark, Some(end));
                    let (kept, back): (Vec<String>, Vec<String>) = files.into_iter().filter(|path| !yours.contains(path)).partition(|path| changed_later(path));
                    // All at once: one by one, each took a checkpoint of its own, and a tidy of a hundred files took
                    // most of a minute to undo.
                    if let Err(e) = self.workspace.restore_turn(&mark, end, &back) {
                        return Ok(failed(e));
                    }
                    self.reload_after_undo(None);
                    json!({ "ok": true, "kept": kept })
                }
                (Some(_), Err(e)) => failed(e),
            },
            // Several of the turn's files back at once (a Discard), with one checkpoint rather than one each. When they are
            // all its files, what its moves left behind (archives, the folders it made) goes back too, as Undo does.
            "undoFiles" => {
                let asked: Vec<String> = arg(1).as_array().map(|l| l.iter().filter_map(Value::as_str).map(str::to_owned).collect()).unwrap_or_default();
                match (&end, turn_files()) {
                    // None of them is this turn's (another was asked since): nothing would go back, so it isn't said to.
                    (Some(end), Ok(files))
                        if !asked.is_empty()
                            && !files.iter().any(|f| asked.contains(f))
                            && !self.workspace.left_out_moves(&mark, Some(end), &files).unwrap_or_default().iter().any(|(from, to)| asked.contains(from) || asked.contains(to)) =>
                    {
                        failed("That turn did not change it.")
                    }
                    (Some(end), Ok(files)) => {
                        let (kept, back): (Vec<String>, Vec<String>) = files.iter().filter(|f| asked.contains(f)).cloned().partition(|path| changed_later(path));
                        let whole = files.iter().all(|f| asked.contains(f) || changed_later(f) || f.starts_with(".comments/"));
                        // A move of a file checkpoints leave out goes back by its own paths when only it was asked for;
                        // when the whole turn goes back, the noted moves bring it back with the rest.
                        let left_out: Vec<(String, String)> = if whole { Vec::new() } else { self.workspace.left_out_moves(&mark, Some(end), &files).unwrap_or_default().into_iter().filter(|(from, to)| asked.contains(from) && asked.contains(to)).collect() };
                        let done = if whole { self.workspace.restore_turn(&mark, end, &back) } else { self.workspace.restore_paths(&mark, &back).and_then(|()| self.workspace.move_back(&left_out)) };
                        match done {
                            Ok(()) => {
                                self.reload_after_undo(None);
                                json!({ "ok": true, "kept": kept })
                            }
                            Err(e) => failed(e),
                        }
                    }
                    (None, _) => failed("Mobius is still working on that turn."),
                    (Some(_), Err(e)) => failed(e),
                }
            }
            // The file as it was before the turn, to show what changed. `null` when the turn made it.
            "before" => match arg(1).as_str() {
                Some(path) => match self.workspace.read_at(&mark, path) {
                    Ok(text) => json!({ "ok": true, "text": text }),
                    Err(e) => failed(e),
                },
                None => failed("Which file?"),
            },
            // The file as the turn left it, so an app can tell what the person changed since from what the turn did.
            "after" => match (arg(1).as_str(), &end) {
                (Some(path), Some(end)) => match self.workspace.read_at(end, path) {
                    Ok(text) => json!({ "ok": true, "text": text }),
                    Err(e) => failed(e),
                },
                (Some(_), None) => failed("Mobius is still working on that turn."),
                (None, _) => failed("Which file?"),
            },
            // Each step of the turn that changed something: its call, its files, and whether it was put back already.
            "steps" => {
                let steps: Vec<Value> = self
                    .steps_of(conversation, &mark)
                    .into_iter()
                    .filter_map(|(step, before, after)| {
                        let files = self.workspace.changed_between(&before, &after).ok()?;
                        // Every file it changed was changed again after it (by a later step, or by the person): its Undo
                        // would put nothing back, and says so before it is pressed.
                        let since = if step.undone || files.is_empty() { Vec::new() } else { self.workspace.changed_since(&after).unwrap_or_default() };
                        let later = !step.undone && !files.is_empty() && files.iter().all(|f| since.contains(f));
                        (!files.is_empty()).then(|| json!({ "callId": step.call, "tool": step.tool, "nth": step.nth, "files": files, "undone": step.undone, "later": later }))
                    })
                    .collect();
                json!({ "ok": true, "steps": steps })
            }
            // One step's files back as they were before it. A file changed again since (by a later step, or by the
            // person) is left as it is, and said; when all of them were, nothing goes back.
            "undoStep" => {
                if end.is_none() {
                    return Ok(failed("Mobius is still working on that turn."));
                }
                let (Some(call), Some(tool), nth) = (arg(1).as_str(), arg(2).as_str(), arg(3).as_u64().unwrap_or(0) as usize) else {
                    return Ok(failed("Which step?"));
                };
                let Some((step, before, after)) = self.steps_of(conversation, &mark).into_iter().find(|(s, _, _)| s.call == call && s.tool == tool && s.nth == nth) else {
                    return Ok(failed("That step changed nothing that can be put back."));
                };
                if step.undone {
                    return Ok(failed("That step was put back already."));
                }
                let files = match self.workspace.changed_between(&before, &after) {
                    Ok(files) => files,
                    Err(e) => return Ok(failed(e)),
                };
                let since = self.workspace.changed_since(&after).unwrap_or_default();
                let (kept, back): (Vec<String>, Vec<String>) = files.into_iter().partition(|f| since.contains(f));
                if back.is_empty() {
                    return Ok(json!({ "ok": false, "later": true, "error": "That changed again after this step. Putting it back would lose those changes too." }));
                }
                if let Err(e) = self.workspace.restore_paths(&before, &back) {
                    return Ok(failed(e));
                }
                // Only a file now as it was before the turn is put back for good: one an earlier step changed too is
                // still the turn's.
                let now = self.workspace.changed_since(&mark).unwrap_or_default();
                if let Some(s) = lock(&self.step_marks).get_mut(conversation).and_then(|l| l.iter_mut().find(|s| s.turn == mark && s.call == call && s.tool == tool && s.nth == nth)) {
                    s.undone = true;
                    s.put_back = back.iter().filter(|f| !now.contains(f)).cloned().collect();
                }
                self.reload_after_undo(None);
                json!({ "ok": true, "files": back, "kept": kept })
            }
            "undoFile" => match arg(1).as_str() {
                Some(path) if changed_later(path) && arg(2).as_bool() != Some(true) => json!({ "ok": false, "later": true, "error": "This changed again after that turn. Putting it back would lose those changes too." }),
                Some(path) if end.is_some() && !turn_files().is_ok_and(|f| f.iter().any(|p| p == path)) => failed("That turn did not change it."),
                Some(path) => match self.workspace.restore_file(&mark, path) {
                    Ok(()) => {
                        self.reload_after_undo(Some(path));
                        json!({ "ok": true })
                    }
                    Err(e) => failed(e),
                },
                None => failed("Which file?"),
            },
            _ => return Err(BridgeError::NotAvailable(format!("changes.{method}"))),
        })
    }
}
