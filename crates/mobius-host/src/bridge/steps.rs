//! What changed: a checkpoint for each step, the person's own stretches, taking control, and keeping or undoing changes.
use super::*;
use crate::assistant::turn_history::Turn;
use crate::assistant::under_way::Back;
use mobius_workspace::files::Workspace;

/// So many turns a window is told were kept as it opens: more than a person has reviews open for.
const KEPT_TURNS: usize = 300;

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
            Ok(Some(before)) => {
                let step = crate::assistant::under_way::Step { conversation: conversation.to_owned(), turn: turn.clone(), before: before.clone(), began: SystemTime::now() };
                let noted = self.under_way.step(id, step);
                Some(StepBegun { id, turn, before, noted })
            }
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
        let Some(StepBegun { id, turn, before, noted }) = begun else { return };
        let workspace = mobius_workspace::files::Workspace::new(self.data_dir.join("workspace"), self.data_dir.join("checkpoints"));
        let (steps, hands, history) = (Arc::clone(&self.step_marks), Arc::clone(&self.hands), Arc::clone(&self.turn_history));
        let (tool, ended) = (tool.to_owned(), SystemTime::now());
        self.queue_mark(move || {
            let _noted = noted;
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

    /// While a step on a page that can't be taken back waits for the person, its button is ringed there.
    pub(super) fn show_what_waits(&self, event: &Value) {
        use mobius_browser::page_actions::{CLEAR_RING, waits_script};
        let Some(browser) = self.browser.get().cloned() else { return };
        let script = match event["kind"].as_str() {
            Some("needs_approval") if event["tool"] == "browser.commit" => match (event["arguments"]["n"].as_u64(), event["arguments"]["control"].as_str()) {
                (Some(n), Some(control)) => waits_script(n, control),
                _ => return,
            },
            Some("tool_result") if event["name"] == "browser.commit" => CLEAR_RING.to_owned(),
            _ => return,
        };
        let Some(tab) = event["arguments"]["tabId"].as_str().map(str::to_owned).or_else(|| browser.active_id()) else { return };
        // The page answers in its own time; what the core says next does not wait for it.
        std::thread::spawn(move || browser.look_in(&tab, &script));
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
        let driver = if matches!(tool, "browser.read" | "browser.look") { Driver::Reading } else { Driver::Mobius };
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
                mobius_save::keep(&self.data_dir.join("turn-marks.json"), &json!(*marks));
                self.turn_history.started(conversation, &mark, ask);
            }
            Ok(None) => {}
            Err(error) => eprintln!("[changes] no mark {why}: {error}"),
        }
    }

    /// What the last agent turn of a conversation changed in the workspace, and putting it back.
    /// Open pages and lists reload with what was put back; `undo` adds no new marks.
    pub(super) fn reload_after_undo(&self, path: Option<&str>) {
        // One file is told to the app that keeps it; a whole turn, or a file of no app, to every app.
        let of_one = path.is_some_and(|p| mobius_apps::things().any(|t| t.holds(p)));
        for thing in mobius_apps::things().filter(|t| !of_one || path.is_some_and(|p| t.holds(p))) {
            let (event, said) = thing.changed(path, "undo");
            (self.emit)(&event, said);
        }
    }

    pub(super) fn changes_call(&self, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        // What the person kept, for a window as it opens. It waits for nothing: no turn being saved changes it.
        if method == "keptTurns" {
            let turns: Vec<Value> = self.turn_history.kept_turns(KEPT_TURNS).into_iter().map(|(c, t)| json!({ "conversation": c, "start": t.start, "kept": t.kept })).collect();
            return Ok(json!({ "ok": true, "turns": turns }));
        }
        if method == "waiting" {
            wait_for_marks(&self.ending);
            return Ok(json!({ "ok": true, "waiting": self.waiting_for_keep(arg(0).as_u64().unwrap_or(0)) }));
        }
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
        // Several files at once: finished at the next start, should this one be cut off half way.
        let long = matches!(method, "undo" | "undoFiles" | "rewind" | "undoRewind");
        if long {
            let rewound = lock(&self.rewound).as_ref().filter(|_| method == "undoRewind").and_then(|r| serde_json::to_value(r).ok());
            self.under_way.back(Some(Back { method: method.to_owned(), args: args.to_vec(), turn: lock(&self.turn_marks).get(conversation).cloned(), rewound, tries: 0 }));
        }
        let out = self.changes_answer(method, conversation, args);
        if long {
            self.under_way.back(None);
        }
        if let Some(before) = before
            && let Ok(Some(after)) = self.workspace.mark("after putting back")
            && let Ok(changed) = self.workspace.changed_between(&before, &after)
        {
            crate::apps::code::code_remote::send_changes(self.workspace.root(), &changed);
        }
        slow("changes", method, started);
        out
    }

    /// What the last run was in the middle of when it was cut off (a power cut, a crash): its turns end, with all they
    /// wrote on their lists, and what it was putting back goes back whole.
    pub(super) fn finish_cut_off(&self) {
        let workspace = Workspace::new(self.data_dir.join("workspace"), self.data_dir.join("checkpoints"));
        let (under_way, history) = (Arc::clone(&self.under_way), Arc::clone(&self.turn_history));
        if !history.unfinished().is_empty() {
            let ending = Arc::clone(&self.ending);
            *lock(&ending.0) += 1;
            self.queue_mark(move || {
                if let Err(error) = under_way.end_turns(&history, &workspace) {
                    eprintln!("[changes] what a turn that was cut off changed is not known: {error}");
                }
                marked(&ending);
            });
        }
        let Some(back) = self.under_way.left_back() else { return };
        let Some(conversation) = back.args.first().and_then(Value::as_str).filter(|c| is_conversation_id(c)).map(str::to_owned) else { return };
        // The last turn is another one now: what was asked is not about it.
        if lock(&self.turn_marks).get(&conversation) != back.turn.as_ref() {
            return;
        }
        wait_for_marks(&self.marking);
        if let Some(rewound) = back.rewound.clone().and_then(|r| serde_json::from_value(r).ok()) {
            *lock(&self.rewound) = Some(rewound);
        }
        self.under_way.back(Some(back.clone()));
        if let Err(error) = self.changes_answer(&back.method, &conversation, &back.args) {
            eprintln!("[changes] a {} that was cut off could not be finished: {error:?}", back.method);
        }
        self.under_way.back(None);
    }

    /// The files a turn changed that are not back as they were before it, and its moves. A file put back (by a step's
    /// Undo, or one file's) is no longer its change: it leaves the list, and an app's review bar goes with its last file.
    /// It stays out after the person edits it again: it is theirs now.
    fn still_changed(&self, turn: &Turn, changes: &hands::Changes) -> Result<(Vec<String>, Vec<(String, String)>), String> {
        let (mut files, mut moves) = hands::listed(&self.workspace, turn, changes);
        let now = self.workspace.versions_now(&changes.files())?;
        let gone: std::collections::HashSet<&str> = changes.wrote.iter().filter(|w| !w.stands() || now.get(&w.path) == w.was.as_ref()).map(|w| w.path.as_str()).collect();
        files.retain(|f| !gone.contains(f.as_str()));
        moves.retain(|(from, to)| !(gone.contains(from.as_str()) && gone.contains(to.as_str())));
        Ok((files, moves))
    }

    /// What waits for the person's Keep, a file at a time: each conversation's last finished turn that began at or
    /// after `since`, and what it changed that is neither kept nor put back. Newest first. A file that a newer
    /// conversation changed as well is that one's: the older change was built on, and can't be put back by itself.
    fn waiting_for_keep(&self, since: u64) -> Vec<Value> {
        let turns = self.turn_history.newest(since);
        // Kept whole, a turn has nothing waiting; it is read only for what older ones may still have.
        let last = turns.iter().rposition(|(_, t)| t.end.is_some() && !t.all_kept()).map_or(0, |i| i + 1);
        let mut out = Vec::new();
        let mut newer = std::collections::HashSet::new();
        for (conversation, turn) in turns[..last].iter().filter(|(_, t)| t.end.is_some()) {
            let files = match hands::changes_of(&self.workspace, turn).and_then(|changes| self.still_changed(turn, &changes)) {
                Ok((files, _)) => files,
                Err(e) => {
                    eprintln!("[changes] what waits for Keep in one conversation could not be read: {e}");
                    continue;
                }
            };
            for file in files {
                if !newer.contains(&file) && !turn.kept(&file) {
                    out.push(json!({ "path": file, "conversation": conversation, "start": turn.start, "when": turn.when }));
                }
                newer.insert(file);
            }
        }
        out
    }

    pub(super) fn changes_answer(&self, method: &str, conversation: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        // The person kept a turn's changes (all of them, one app's folder or one file): sync may send them now, and every
        // window hears of it.
        if method == "kept" {
            let (Some(start), folder) = (arg(1).as_str().filter(|c| mobius_workspace::checkpoints::is_checkpoint_id(c)), arg(2).as_str().unwrap_or("")) else {
                return Ok(failed("Which turn?"));
            };
            if !folder.is_empty() && !is_app_folder(folder) && !mobius_workspace::checkpoints::is_inner_path(folder) {
                return Ok(failed("That is not in the workspace."));
            }
            if !self.turn_history.keep(conversation, start, folder) {
                return Ok(failed("That turn is not known."));
            }
            self.syncs.kept();
            self.server_sync.saved();
            (self.emit)("mobius:kept", json!({ "conversation": conversation, "start": start, "kept": folder }));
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
                match self.still_changed(&turn, &changes) {
                    Ok((files, moves)) => json!({ "checkpoint": turn.start, "files": files, "moves": moves_json(&moves) }),
                    Err(e) => failed(e),
                }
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
            // A database's rows, columns and tables as the turn changed them: its file is not text to compare in the window.
            "database" => match arg(1).as_str().and_then(|p| Some((mine(p)?, p.strip_prefix("databases/")?))) {
                Some((w, file)) => {
                    let bytes = |v: &Option<String>| match v {
                        None => Ok(None),
                        Some(v) => self.workspace.version_bytes(v).and_then(|b| b.map(Some).ok_or_else(|| "That version is not kept.".to_owned())),
                    };
                    match bytes(&w.was).and_then(|was| bytes(&w.left).and_then(|is| self.databases.changed_between(file, was.as_deref(), is.as_deref()))) {
                        Ok(out) => out,
                        Err(e) => failed(e),
                    }
                }
                None => failed("That turn did not change it."),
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
                let moves = self.went_on(going_back::moves_between(&self.workspace, &[(turn.start.clone(), turn.end.clone())], &step.wrote, true), &turn.start);
                let (back, kept, moved, said) = match going_back::put_back(&self.workspace, &step.wrote, &moves, &[], &|_| true) {
                    Ok(done) => (done.back, done.kept, done.moved, done.said),
                    Err(e) => return Ok(failed(e)),
                };
                if back.is_empty() {
                    if let Some(said) = said {
                        return Ok(failed(said));
                    }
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
                self.follow_back(&moved);
                self.reload_after_undo(None);
                with_said(json!({ "ok": true, "files": back, "kept": kept }), said)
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
        let wanted = |path: &str| asked.is_none_or(|a| a.iter().any(|p| p == path));
        let moves = self.went_on(going_back::moves_of(&self.workspace, turn, changes), &turn.start);
        // A move of a file checkpoints leave out goes back by its own paths when only it was asked for; when the whole
        // turn goes back, they all do.
        let rest: Vec<Wrote> = changes.wrote.iter().filter(|w| w.stands() && !wanted(&w.path) && !w.path.starts_with(".comments/")).cloned().collect();
        let done = self.still_free(&rest).and_then(|(free, _)| {
            let whole = asked.is_none() || free.is_empty();
            let moved: Vec<(String, String)> = changes.moved.iter().filter(|(from, to)| whole || (wanted(from) && wanted(to))).cloned().collect();
            going_back::put_back(&self.workspace, &changes.wrote, &moves, &moved, &wanted)
        });
        match done {
            Ok(done) if asked.is_none() && done.back.is_empty() && done.kept.is_empty() && all_back_already(changes) => failed("That was put back already."),
            Ok(done) => {
                self.went_back(conversation, turn, &done.back);
                self.follow_back(&done.moved);
                self.reload_after_undo(None);
                let said = done.said.or_else(|| asked.is_none().then(|| going_back::why_left_out_stays(&self.workspace, &turn.moved)).flatten());
                with_said(json!({ "ok": true, "kept": done.kept }), said)
            }
            Err(e) => failed(e),
        }
    }

    /// What went back to its old place is followed there.
    pub(super) fn follow_back(&self, moved: &[(String, String)]) {
        self.remember_moved(moved);
        self.moved(moved);
    }

    /// Puts one file of a turn back. One changed again since only when the person says so (`force`), once they know.
    pub(super) fn put_file_back(&self, conversation: &str, turn: &Turn, path: &str, force: bool) -> Value {
        let (mut moved, mut said) = (Vec::new(), None);
        let done = hands::changes_of(&self.workspace, turn).and_then(|changes| {
            // A file the turn renamed or moved is one file, by either of its names: both go back together, or its new
            // name would go and the old one not come back.
            let moves = self.went_on(going_back::moves_of(&self.workspace, turn, &changes), &turn.start);
            if let Some((from, _)) = moves.files.iter().find(|(from, to)| (from == path || to == path) && !changes.moved.iter().any(|m| m.0 == *from)) {
                let old = changes.wrote.iter().find(|w| w.path == *from);
                // Asked for by its other name before: both went back then.
                if !force && old.is_some_and(|w| w.back) {
                    return Ok(vec![path.to_owned()]);
                }
                return match going_back::way_back(&self.workspace, &changes.wrote, &moves, from)? {
                    // One whose old name is taken stays; asked for even so, too.
                    going_back::Way::Free | going_back::Way::Taken => {
                        let done = going_back::put_back(&self.workspace, &changes.wrote, &moves, &[], &|p| p == path)?;
                        (moved, said) = (done.moved, done.said);
                        Ok(done.back)
                    }
                    // Asked for even so, the old one comes back; the new one is never taken away for it.
                    going_back::Way::Beside if force => self.workspace.put_versions(&[(from.clone(), old.and_then(|w| w.was.clone()))]).map(|()| vec![from.clone()]),
                    _ => Ok(Vec::new()),
                };
            }
            let one = vec![path.to_owned()];
            let Some(w) = changes.wrote.iter().find(|w| w.path == path).cloned() else {
                return match changes.moved.iter().find(|(from, to)| from == path || to == path) {
                    Some(pair) => self.workspace.move_back(std::slice::from_ref(pair)).map(|()| one),
                    None => Err("That turn did not change it.".into()),
                };
            };
            if force {
                return self.workspace.put_versions(&[(w.path, w.was)]).map(|()| one);
            }
            hands::put_back(&self.workspace, [&w]).map(|(back, _)| back)
        });
        match done {
            Ok(back) if !back.is_empty() => {
                self.went_back(conversation, turn, &back);
                self.follow_back(&moved);
                self.reload_after_undo(Some(path));
                json!({ "ok": true })
            }
            Ok(_) => said.map_or_else(|| json!({ "ok": false, "later": true, "error": CHANGED_LATER }), failed),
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

    /// What those turns moved, from the first to the last.
    pub(super) fn moves_after(&self, conversation: &str, start: &str, changes: &hands::Changes) -> going_back::Moves {
        let turns = self.turn_history.turns(conversation);
        let mut spans: Vec<_> = turns.iter().take_while(|t| t.start != start).map(|t| (t.start.clone(), t.end.clone())).collect();
        spans.reverse();
        self.went_on(going_back::moves_between(&self.workspace, &spans, &changes.wrote, false), start)
    }
}

/// An answer with the sentence for the person, when there is one: why something renamed stays where it is.
pub(super) fn with_said(mut answer: Value, said: Option<String>) -> Value {
    if let Some(said) = said {
        answer["said"] = said.into();
    }
    answer
}

/// Whether a turn changed something, all of which went back before.
fn all_back_already(changes: &hands::Changes) -> bool {
    changes.wrote.iter().any(|w| w.back) && !changes.wrote.iter().any(Wrote::stands) && changes.moved.is_empty()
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
