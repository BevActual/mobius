//! Try it both ways (docs/design/both-ways.md): the one place that knows which way is showing, and sends each app's
//! files and Mobius's own tools to that way's copy.
use super::*;
use mobius_workspace::look;
use mobius_workspace::notes::Notes;
use mobius_workspace::said_days::Heard;
use mobius_workspace::sheets::Sheets;
use mobius_workspace::tasks::{DEFAULT_LIST, is_task_tool};
use mobius_workspace::calendar::{DEFAULT_CALENDAR, is_calendar_tool};
use mobius_workspace::ways::{Choice, Fact, State, Way, Ways, thing_of};

/// What the other way covers, as Mobius is told it.
const COVERED: &str = "documents, notes, sheets, slides, designs, whiteboards, tasks and events";

/// The thing a space holds, as the workspace path it is copied by. None for what another way does not cover.
fn thing_held(app: &str, reference: &str) -> Option<String> {
    let r: Value = serde_json::from_str(reference).ok()?;
    let text = |key: &str| r[key].as_str().map(str::to_owned);
    let file = match app {
        "design" => format!("designs/{}", text("path")?),
        "board" => format!("boards/{}", text("path")?),
        "sheets" => format!("sheets/{}", text("workbook")?),
        "tasks" => list_file(&text("list")?),
        "docs" | "notes" | "slides" => format!("{app}/{}", text("path")?),
        _ => return None,
    };
    thing_of(&file)
}

/// A task list's file in the workspace.
fn list_file(list: &str) -> String {
    format!("tasks/{list}.md")
}

/// What a tool answered about the real files, with which of them have a copy this way.
fn with_copies(said: &str, way: &Way) -> String {
    format!("{said}\n\nThis is how things really are. These have a copy in \"{}\": read them again before going by their words: {}.", way.name, way.things.iter().cloned().collect::<Vec<_>>().join(", "))
}

/// Said when something the copy does not cover is asked for.
fn only_these(way: &Way) -> String {
    format!("Not done: this thread is trying \"{}\", where only {COVERED} can be changed, so nothing real is touched. Carry on without it, and tell the person what else would have to change if they keep it.", way.name)
}

impl Bridge {
    pub(super) fn ways_in(data_dir: &Path) -> Ways {
        Ways::new(data_dir.join("ways"), data_dir.join("workspace"))
    }

    /// The way whose files the window shows now, if it is still being tried.
    fn showing(&self) -> Option<Way> {
        let id = lock(&self.way_showing).clone()?;
        self.ways.get(&id).filter(|w| w.state == State::Open)
    }

    /// The way a chat's turn works in: the one it started, or the one showing when it was sent.
    pub(super) fn way_of_turn(&self, conversation: &str) -> Option<Way> {
        let id = lock(&self.turn_ways).get(conversation).cloned()?;
        self.ways.get(&id).filter(|w| w.state == State::Open)
    }

    /// A message was sent from the window: its turn works in what the person has on screen, when the chat is the
    /// space's or no space's.
    pub(super) fn turn_way_now(&self, conversation: &str) {
        let way = self.showing().filter(|w| self.projects.project_of(conversation).is_none_or(|p| p == w.space));
        lock(&self.given_ways).remove(conversation);
        let mut turns = lock(&self.turn_ways);
        match way {
            Some(w) => { turns.insert(conversation.to_owned(), w.id); }
            None => { turns.remove(conversation); }
        }
    }

    /// "Try it another way…": the way is made before the turn begins, named from the person's words.
    pub(super) fn give_way(&self, conversation: &str, text: &str) -> Result<Way, String> {
        let space = self.projects.project_of(conversation).ok_or("This thread is not in a space, so nothing was sent. Open a space's Desk and try it another way from there.")?;
        let open = self.ways.open_in(&space);
        if open.len() >= 2 {
            return Err("Two other ways are being tried in this space already, so nothing was sent. Keep one or leave one on its Desk first.".into());
        }
        let name = crate::spaces::ways_tools::name_from(text, &open.iter().flat_map(|w| [w.name.as_str(), w.other.as_str()]).collect::<Vec<_>>());
        let way = self.make_way(&json!({ "name": name }), conversation)?;
        lock(&self.given_ways).insert(conversation.to_owned(), way.id.clone());
        Ok(way)
    }

    /// The same, where the message was not taken after all.
    pub(super) fn take_way_back(&self, conversation: &str, way: &Way) {
        lock(&self.given_ways).remove(conversation);
        lock(&self.turn_ways).remove(conversation);
        self.stop_showing(&way.id);
        if let Err(error) = self.ways.remove(&way.id) {
            eprintln!("[ways] {error}");
        }
        self.ways_changed(&way.space, None);
    }

    /// Added to a turn's instructions: how to try another way in a space, or that this turn is in one.
    pub(super) fn way_note(&self, conversation: &str) -> Option<String> {
        if let Some(way) = self.way_of_turn(conversation) {
            let given = if lock(&self.given_ways).get(conversation) == Some(&way.id) {
                " It was made just now from what they ask, so make the changes it asks for in the copy: nothing real can change, and there is no need to ask first whether to go ahead. Its name comes from their words; when a shorter one reads better (\"In March\"), call ways.start with that name first."
            } else {
                ""
            };
            return Some(format!(
                "The person is trying this project another way, called \"{}\", beside \"{}\", which is the real one. In this thread files.read, files.write, files.edit, design.edit and the sheets, tasks and calendar tools work on \"{}\"'s own copy of its {COVERED}, at their usual paths. mail.draft writes an email that goes in Drafts only if this way is kept: write one to whoever outside would have to agree. Nothing real changes, and tools that would change anything else are turned down. When you have changed something, call ways.compare with the facts that decide between the two. To try something else beside both, call ways.start again: two ways can be tried at once. The person keeps one of them on the space's Home.{given}",
                way.name, way.other, way.name
            ));
        }
        self.projects.project_of(conversation).map(|space| {
            let open = self.ways.open_in(&space).iter().map(|w| format!("\"{}\"", w.name)).collect::<Vec<_>>();
            let tried = if open.is_empty() { String::new() } else { format!(" Being tried here already, and not shown in this thread now: {}.", open.join(" and ")) };
            format!("When the person asks what would happen if something about the project were different (\"what if we move it to March?\") and its {COVERED} would change, call ways.start first: it makes a second copy to change, so nothing real is touched. A plain question that changes nothing needs no copy.{tried}")
        })
    }

    fn sheets_of_way(&self, id: &str) -> Arc<Sheets> {
        let mut kept = lock(&self.way_sheets);
        if let Some((of, sheets)) = kept.as_ref()
            && of == id
        {
            return Arc::clone(sheets);
        }
        let sheets = Arc::new(self.ways.sheets(id));
        *kept = Some((id.to_owned(), Arc::clone(&sheets)));
        sheets
    }

    /// Docs, Notes, Slides, Design or Whiteboard, asked by the window: from the way showing for the pages it holds, else
    /// from the real ones.
    pub(super) fn pages_call(&self, folder: &str, method: &str, args: &[Value]) -> Value {
        let (real, event): (&Notes, &str) = match folder {
            "docs" => (&self.docs, "mobius:docs-changed"),
            "slides" => (&self.slides, "mobius:slides-changed"),
            "designs" => (&self.designs, "mobius:designs-changed"),
            "boards" => (&self.boards, "mobius:boards-changed"),
            _ => (&self.notes, "mobius:notes-changed"),
        };
        let first = args.first().and_then(Value::as_str).unwrap_or("");
        let place = |p: &str| format!("{folder}/{p}");
        let Some(way) = self.showing() else {
            return self.notes_call(real, event, method, args);
        };
        let held = self.ways.holds(&way.id, &place(first));
        match method {
            "list" => {
                let list = self.notes_call(real, event, method, args);
                self.ways.overlaid(&way.id, folder, list.clone()).unwrap_or(list)
            }
            "search" => {
                let found = |list: Value| list.as_array().cloned().unwrap_or_default().into_iter().filter(|h| h["path"].is_string());
                let mut hits: Vec<Value> = found(self.notes_call(&self.ways.pages(&way.id, folder), event, method, args)).collect();
                hits.extend(found(self.notes_call(real, event, method, args)).filter(|h| !self.ways.holds(&way.id, &place(h["path"].as_str().unwrap_or("")))));
                json!(hits)
            }
            "move" | "trash" | "remove" | "renameNotebook" | "trashNotebook"
                if held || way.things.iter().any(|t| t.starts_with(&format!("{}/", place(first)))) => self.not_here(&way),
            _ if held => {
                let mut done = self.notes_call(&self.ways.pages(&way.id, folder), event, method, args);
                if method == "read" && done["content"].is_string() {
                    done["way"] = json!({ "id": way.id, "name": way.name });
                }
                done
            }
            _ => self.notes_call(real, event, method, args),
        }
    }

    /// Tasks, asked by the window: the lists the way showing holds come from it, the others are the real ones.
    pub(super) fn task_lists_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or("");
        if method == "real" {
            return self.tasks_call(&self.tasks, "read", args);
        }
        let Some(way) = self.showing() else {
            return self.tasks_call(&self.tasks, method, args);
        };
        if method == "lists" {
            let list = self.tasks_call(&self.tasks, method, args);
            return self.ways.overlaid(&way.id, "tasks", list.clone()).unwrap_or(list);
        }
        let holds = |list: &str| self.ways.holds(&way.id, &list_file(list));
        match method {
            "createList" => self.tasks_call(&self.tasks, method, args),
            "renameList" | "deleteList" if holds(text(0)) => self.not_here(&way),
            // Between a list with a copy and one without, a task would leave one way and land in both.
            "move" if holds(text(0)) != holds(text(3)) => json!({ "ok": false, "message": format!("Switch to {} at the left to move this: only one of the two lists is in \"{}\".", way.other, way.name) }),
            _ if holds(text(0)) => self.tasks_call(&self.ways.tasks(&way.id), method, args),
            _ => self.tasks_call(&self.tasks, method, args),
        }
    }

    /// Calendar, asked by the window. `shown` is the Calendar app's own: with a way showing, its events are laid over the
    /// real ones, and a change stays in the way. Everything else (alerts, an email's event) is for the real calendar.
    pub(super) fn events_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or("");
        let way = self.showing();
        if method == "shown" {
            let (method, args) = (text(0), args.get(1..).unwrap_or(&[]));
            return match way {
                Some(way) if matches!(method, "events" | "add" | "update" | "remove") => self.calendar_call(&self.ways.calendar(&way.id, &self.calendar), method, args),
                _ => self.calendar_call(&self.calendar, method, args),
            };
        }
        if let Some(way) = way.filter(|_| matches!(method, "rename" | "removeCalendar")) {
            return json!({ "ok": false, "message": format!("Switch to {} at the left to rename or delete a calendar.", way.other) });
        }
        let done = self.calendar_call(&self.calendar, method, args);
        if method == "rename"
            && let Some(to) = done["name"].as_str()
        {
            self.ways.calendar_renamed(text(0), to);
        }
        done
    }

    /// A design saved as a website goes among the person's own web pages, which have no other way.
    pub(super) fn site_not_here(&self, design: &str) -> Option<Value> {
        self.showing().filter(|w| self.ways.holds(&w.id, &format!("designs/{design}"))).map(|w| json!({ "ok": false, "message": format!("Switch to {} at the left to save this as a website.", w.other) }))
    }

    fn sheets_app<'a>(&'a self, sheets: &'a Sheets) -> crate::apps::sheets::Sheets<'a> {
        crate::apps::sheets::Sheets { sheets, emit: &self.emit }
    }

    pub(super) fn workbooks_call(&self, method: &str, args: &[Value]) -> Value {
        let first = args.first().and_then(Value::as_str).unwrap_or("");
        let Some(way) = self.showing() else {
            return self.sheets_done(method, args);
        };
        if method == "list" {
            let list = self.sheets_app(&self.sheets).call(method, args);
            return self.ways.overlaid(&way.id, "sheets", list.clone()).unwrap_or(list);
        }
        if !matches!(method, "createWorkbook" | "importXlsx") && self.ways.holds(&way.id, &format!("sheets/{first}")) {
            if method == "renameWorkbook" {
                return self.not_here(&way);
            }
            let mut done = self.sheets_app(&self.sheets_of_way(&way.id)).call(method, args);
            if done["cells"].is_array() {
                done["way"] = json!({ "id": way.id, "name": way.name });
            }
            return done;
        }
        self.sheets_done(method, args)
    }

    fn sheets_done(&self, method: &str, args: &[Value]) -> Value {
        let done = self.sheets_app(&self.sheets).call(method, args);
        if method == "shift" { self.cells_follow(args, &done); }
        // A sheet with another name is told of only here: what holds a workbook holds it by the workbook's name.
        if method == "renameSheet" && let (Some(book), Some(was), Some(now)) = (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), done["sheet"].as_str()) {
            self.cards_follow(&[(format!("sheets/{book}/{was}"), format!("sheets/{book}/{now}"))]);
        }
        done
    }

    fn not_here(&self, way: &Way) -> Value {
        json!({ "ok": false, "message": format!("Switch to {} at the left to move, rename or delete this.", way.other) })
    }

    /// Tells the window which things to read again: `things` as workspace paths.
    fn read_again(&self, things: &[String]) {
        for (app, names) in Ways::things_by_app(things) {
            for name in names {
                self.say_changed(app, name, "undo");
            }
        }
    }

    fn say_changed(&self, app: &str, name: &str, by: &str) {
        let what = match app {
            "sheets" => json!({ "workbook": name, "by": by }),
            "tasks" => json!({ "list": name.trim_end_matches(".md"), "by": by }),
            "calendar" => json!({ "calendar": name.trim_end_matches(".ics"), "by": by }),
            _ => json!({ "path": name, "by": by }),
        };
        (self.emit)(&format!("mobius:{app}-changed"), what);
    }

    fn ways_changed(&self, space: &str, started: Option<&str>) {
        let showing = lock(&self.way_showing).clone();
        (self.emit)("mobius:ways-changed", json!({ "space": space, "showing": showing, "started": started }));
    }

    /// The window's calls: a space's ways, how one differs, and showing, keeping, leaving or putting one back.
    pub(super) fn ways_call(&self, method: &str, args: &[Value]) -> Value {
        let id = args.first().and_then(Value::as_str).unwrap_or("");
        let ways = &self.ways;
        let result: Result<Value, String> = match method {
            "of" => Ok(json!({ "ways": ways.of(id), "showing": *lock(&self.way_showing) })),
            "compare" => ways.differences(id, &self.calendar).map(|rows| json!({ "ok": true, "rows": rows })),
            "plan" => ways.plan(id, &self.calendar, &self.own_addresses()).map(|mut plan| { plan["ok"] = json!(true); plan }),
            // The way showing: every window's pages and sheets come from it from now on. Null is the real one.
            "show" => {
                let way = ways.get(id).filter(|w| w.state == State::Open);
                let was = std::mem::replace(&mut *lock(&self.way_showing), way.as_ref().map(|w| w.id.clone()));
                let before = was.as_deref().and_then(|w| ways.get(w));
                for w in before.iter().chain(way.iter()) {
                    self.ways_changed(&w.space, None);
                    // Tasks are read in more places than Tasks: the calendar, Home and a space's goal.
                    if w.things.iter().any(|t| t.starts_with("tasks/")) {
                        (self.emit)("mobius:tasks-changed", json!({ "list": null, "by": "undo" }));
                    }
                    if ways.has_events(&w.id) {
                        (self.emit)("mobius:calendar-changed", json!({ "calendar": null, "by": "undo" }));
                    }
                }
                Ok(json!({ "ok": true, "showing": way.map(|w| w.id) }))
            }
            // A page as it really is, to mark what differs in it.
            "real" => match thing_of(id) {
                Some(path) if path.ends_with(".md") => Ok(json!({ "ok": true, "text": std::fs::read_to_string(self.data_dir.join("workspace").join(path)).ok() })),
                _ => Err("that is not a page".into()),
            },
            "keep" => {
                let ids = |i: usize| -> Vec<String> { args.get(i).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_owned).collect()).unwrap_or_default() };
                let me = self.own_addresses();
                let tell = ways.guests_to_tell(id, &self.calendar, &me);
                ways.keep(id, &Choice { mine: ids(1), tell: ids(2), me: me.clone() }, &self.calendar).and_then(|written| {
                    // It, and any other that was left for it: the apps show the real one.
                    if self.showing().is_none() {
                        *lock(&self.way_showing) = None;
                    }
                    let way = ways.get(id).ok_or("That way is not there any more.")?;
                    let not_drafted = self.put_in_drafts(ways.take_drafts(id), &tell, &me);
                    self.read_again(&written);
                    self.ways_changed(&way.space, None);
                    Ok(json!({ "ok": true, "written": written, "notDrafted": not_drafted }))
                })
            }
            "leave" | "again" => ways.set_state(id, if method == "leave" { State::Aside } else { State::Open }).map(|way| {
                if method == "leave" {
                    self.stop_showing(id);
                }
                self.ways_changed(&way.space, None);
                json!({ "ok": true })
            }),
            "remove" => ways.get(id).ok_or_else(|| "That way is not there any more.".to_owned()).and_then(|way| {
                self.stop_showing(id);
                ways.remove(id)?;
                self.ways_changed(&way.space, None);
                Ok(json!({ "ok": true }))
            }),
            _ => return json!({ "ok": false, "message": "unknown" }),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "message": message }))
    }

    fn own_addresses(&self) -> Vec<String> {
        self.mail.accounts().as_array().into_iter().flatten().filter_map(|a| a["email"].as_str().map(str::to_owned)).collect()
    }

    /// The emails of a way just kept, as suggested drafts: Mobius's own, and one to the guests of each event that
    /// moved and that Mobius wrote nothing to. Nothing is sent. Gives whom one could not be written to.
    fn put_in_drafts(&self, mut drafts: Vec<Value>, told: &[mobius_workspace::calendar::over::Change], me: &[String]) -> Vec<String> {
        let written = |drafts: &[Value], email: &str| drafts.iter().any(|d| d["to"].as_str().is_some_and(|to| to.to_lowercase().contains(&email.to_lowercase())));
        for event in told {
            let to: Vec<String> = event.guests(me).into_iter().map(|p| p.email).filter(|e| !written(&drafts, e)).collect();
            let news = match (event.days(), event.now.is_empty()) {
                (_, true) => "is off".to_owned(),
                (Some((_, day)), _) => format!("moves to {day}"),
                _ => continue,
            };
            if !to.is_empty() {
                let title = event.title();
                drafts.push(json!({ "to": to.join(", "), "subject": format!("{title} {news}"), "body": format!("Hi,\n\n{title} {news}. Does that work for you?\n"), "why": "It has guests, and nobody has told them yet." }));
            }
        }
        let failed: Vec<String> = drafts.iter().filter(|d| self.mail.save_draft(d, "mobius").is_err()).map(|d| d["to"].as_str().unwrap_or("").to_owned()).collect();
        if failed.len() < drafts.len() {
            (self.emit)("mobius:mail-changed", json!({ "by": "assistant" }));
        }
        failed
    }

    fn stop_showing(&self, id: &str) {
        let mut showing = lock(&self.way_showing);
        if showing.as_deref() == Some(id) {
            *showing = None;
        }
    }

    /// A tool of a chat that is trying another way. None: it only looks at something the copy does not hold, and runs
    /// as it always does.
    pub(super) fn tool_in_way(&self, tool: &str, args: &Value, conversation: &str, heard: Option<&Heard>) -> Option<Result<Value, String>> {
        if tool == crate::spaces::ways_tools::START {
            return Some(self.start_way(args, conversation));
        }
        let way = self.way_of_turn(conversation);
        if tool == crate::spaces::ways_tools::SAY {
            let Some(way) = way else { return Some(Err("No other way is being tried in this thread. ways.start starts one.".into())) };
            return Some(self.say_facts(&way, args));
        }
        let way = way?;
        let (id, workspace) = (way.id.as_str(), self.ways.workspace(&way.id));
        let text = |key: &str| args.get(key).and_then(Value::as_str).unwrap_or("");
        let path = text("path").trim().trim_start_matches('/').replace('\\', "/");
        let path_held = self.ways.holds(id, &path);
        let said = |r: Result<String, String>| Some(r.map(Value::String));
        match tool {
            "files.write" | "files.edit" => {
                let path = if tool == "files.write" { self.workspace.in_a_folder(&path).unwrap_or(path) } else { path };
                let Some(thing) = thing_of(&path) else { return Some(Err(only_these(&way))) };
                if let Err(e) = self.ways.hold(id, &thing) {
                    return Some(Err(e));
                }
                let mut args = args.clone();
                args["path"] = json!(path);
                let before = std::fs::read_to_string(workspace.root().join(&path)).ok();
                let mut done = workspace.run(tool, &args);
                if let Ok(said) = done.as_mut() {
                    let now = std::fs::read_to_string(workspace.root().join(&path)).unwrap_or_default();
                    let change = crate::apps::Changed { root: workspace.root(), path: &path, before: before.as_deref(), now: &now };
                    let sums = if path.ends_with(".md") { mobius_workspace::facts::after_change(&path, before.as_deref(), &now) } else { None };
                    let checks = crate::apps::checks_after(tool, &path);
                    let wrong: String = sums.into_iter().chain(checks.iter().filter_map(|check| check(&change))).collect();
                    said.push_str(&crate::apps::made::said(&change));
                    said.push_str(&self.again.say(id, &path, wrong, || checks.iter().all(|check| check(&crate::apps::Changed { before: None, ..change }).is_none())));
                    self.changed_here(&thing);
                }
                said(done)
            }
            "files.read" | "files.read_document" | "facts.check" if path_held => match tool {
                "files.read" => said(workspace.run(tool, args)),
                "facts.check" => said(mobius_workspace::facts::run(workspace.root(), args)),
                _ => said(mobius_workspace::reading::run(workspace.root(), args)),
            },
            _ if path_held && look::is_look_tool(tool) => said(if tool == look::picture::PICTURE { look::picture::run(workspace.root(), args) } else { look::run(workspace.root(), args, look::text::shared()) }),
            _ if mobius_workspace::design::is_design_tool(tool) => {
                let design = text("design").trim().trim_start_matches("designs/").trim_end_matches(".json");
                let thing = format!("designs/{design}.json");
                if !self.ways.holds(id, &thing) {
                    if !self.workspace.root().join(&thing).is_file() {
                        return Some(Err(format!("there is no design {design}")));
                    }
                    if let Err(e) = self.ways.hold(id, &thing) {
                        return Some(Err(e));
                    }
                }
                let before = std::fs::read_to_string(workspace.root().join(&thing)).ok();
                let mut done = mobius_workspace::design::Designs::new(workspace.root()).run(tool, args);
                if let Ok(said) = done.as_mut() {
                    if let Some(seen) = look::after_change(workspace.root(), &thing, before.as_deref(), look::text::shared()) {
                        said.push_str(&seen);
                    }
                    self.changed_here(&thing);
                }
                said(done)
            }
            _ if is_task_tool(tool) => self.tasks_tool_in_way(&way, tool, args, heard).map(|r| r.map(Value::String)),
            _ if is_calendar_tool(tool) && tool != "calendar.suggest" => {
                let done = self.ways.calendar(id, &self.calendar).run(tool, args);
                if done.is_ok() && matches!(tool, "calendar.add" | "calendar.update") {
                    let calendar = Some(text("calendar").trim()).filter(|c| !c.is_empty()).unwrap_or(DEFAULT_CALENDAR);
                    self.changed_here(&format!("calendar/{calendar}.ics"));
                }
                said(done)
            }
            "mail.draft" => said(self.draft_in_way(&way, args)),
            // What only looks through everything looks at the real files, and says which have a copy here.
            "files.list" | "files.search" | "notes.search" | "search.everything" | "search.similar" | "sheets.list" => {
                let done = if tool == "sheets.list" { self.sheets.run(tool, args) } else { self.workspace.run_closed(tool, args, &self.closed_in(conversation)) };
                said(done.map(|said| with_copies(&said, &way)))
            }
            _ if tool.starts_with("sheets.") => {
                let name = mobius_workspace::notes::file_name_for(text("workbook"));
                let thing = format!("sheets/{name}");
                if tool == "sheets.write" {
                    if let Err(e) = self.ways.hold(id, &thing) {
                        return Some(Err(e));
                    }
                } else if !self.ways.holds(id, &thing) {
                    return None;
                }
                let sheets = self.sheets_of_way(id);
                let done = if crate::data::data_tools::is_data_tool(tool) { crate::data::data_tools::run(tool, args, &sheets, &self.databases) } else { sheets.run(tool, args) };
                if done.is_ok() && tool == "sheets.write" {
                    self.changed_here(&thing);
                }
                said(done)
            }
            _ if crate::spaces::ways_tools::refused(tool, may_change_workspace(tool)) => Some(Err(only_these(&way))),
            _ => None,
        }
    }

    /// Mobius's Tasks tools in a way: they change its copy of a list, made when they first do.
    fn tasks_tool_in_way(&self, way: &Way, tool: &str, args: &Value, heard: Option<&Heard>) -> Option<Result<String, String>> {
        let list = args.get("list").and_then(Value::as_str).map(str::trim).filter(|l| !l.is_empty());
        let mine = self.ways.tasks(&way.id);
        let holds = |list: &str| self.ways.holds(&way.id, &list_file(list));
        if tool == "tasks.list" {
            if let Some(list) = list {
                return holds(list).then(|| mine.run(tool, args));
            }
            let all = self.tasks.run(tool, args).map(|all| {
                let mut lists: Vec<Value> = serde_json::from_str(&all).unwrap_or_default();
                for name in way.things.iter().filter_map(|t| t.strip_prefix("tasks/")?.strip_suffix(".md")) {
                    let Some(this) = mine.run(tool, &json!({ "list": name })).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) else { continue };
                    match lists.iter_mut().find(|l| l["list"] == name) { Some(l) => *l = this, None => lists.push(this) }
                }
                Value::Array(lists).to_string()
            });
            return Some(all);
        }
        let list = list.unwrap_or(DEFAULT_LIST);
        if self.tasks.is_mirrored(list) {
            return Some(Err(format!("{list} is kept on an account's server, so it has no other way. {}", only_these(way))));
        }
        // A task is changed only in a list that is there: the real tool says what is wrong.
        if tool == "tasks.update" && !holds(list) && self.tasks.read(list).is_err() {
            return None;
        }
        let thing = list_file(list);
        if let Err(e) = self.ways.hold(&way.id, &thing) {
            return Some(Err(e));
        }
        let done = mine.run_heard(tool, args, heard);
        if done.is_ok() {
            self.changed_here(&thing);
        }
        Some(done)
    }

    /// An email written while trying another way: it waits with the way, and goes in Drafts only if that is kept.
    fn draft_in_way(&self, way: &Way, args: &Value) -> Result<String, String> {
        let text = |key: &str| args.get(key).and_then(Value::as_str).map(str::trim).unwrap_or("");
        if text("body").is_empty() {
            return Err("body is the email's text".into());
        }
        let mut draft = args.clone();
        // An answer goes to whoever wrote, under their subject: said here so the person sees whom it is to before keeping.
        if !text("replyTo").is_empty() {
            let message = self.mail.read(text("replyTo"), false)?;
            if text("to").is_empty() {
                draft["to"] = message["from"]["email"].clone();
            }
            if text("subject").is_empty() {
                draft["subject"] = json!(format!("Re: {}", message["subject"].as_str().unwrap_or("")));
            }
        }
        if draft["to"].as_str().is_none_or(|to| to.trim().is_empty()) {
            return Err("to is whom the email is for".into());
        }
        self.ways.add_draft(&way.id, draft)?;
        let wrong = mobius_workspace::facts::in_draft(text("body")).map(|w| format!("\n\n{w}")).unwrap_or_default();
        Ok(format!("Kept with \"{}\". It goes in Drafts only if the person keeps this way, and it is not sent.{wrong}", way.name))
    }

    /// Mobius changed a thing in a way: the window reads it again, as it does after any change of Mobius's.
    fn changed_here(&self, thing: &str) {
        if let Some((app, name)) = thing.split_once('/') {
            self.say_changed(app, name, "assistant");
        }
    }

    fn start_way(&self, args: &Value, conversation: &str) -> Result<Value, String> {
        let given = lock(&self.given_ways).get(conversation).cloned().and_then(|id| self.ways.get(&id));
        if let Some(way) = given.filter(|w| w.state == State::Open) {
            let text = |key: &str| args.get(key).and_then(Value::as_str).unwrap_or("").trim();
            let named = text("from").is_empty() || text("from").eq_ignore_ascii_case(&way.name);
            if named {
                let way = self.ways.rename(&way.id, text("name"), text("other"))?;
                lock(&self.given_ways).remove(conversation);
                self.ways_changed(&way.space, None);
                return Ok(self.way_said(&way));
            }
            // Built on another way instead: the one given goes, unless something was changed in it.
            if self.ways.differences(&way.id, &self.calendar).is_ok_and(|rows| rows.is_empty()) {
                self.take_way_back(conversation, &way);
            }
        }
        self.make_way(args, conversation).map(|way| self.way_said(&way))
    }

    fn make_way(&self, args: &Value, conversation: &str) -> Result<Way, String> {
        let space = self.projects.project_of(conversation).and_then(|id| self.projects.list().into_iter().find(|p| p.id == id)).ok_or("This thread is not in a space. Another way can be tried in a space only: the person chooses one at the left, or makes one, and asks there.")?;
        let text = |key: &str| args.get(key).and_then(Value::as_str).unwrap_or("");
        let mut things: Vec<String> = space.items.iter().filter_map(|i| thing_held(&i.app, &i.reference)).collect();
        // The list its goal is in, too.
        things.extend(space.list.as_deref().map(list_file));
        let way = self.ways.start(&space.id, text("name"), text("other"), Some(text("from")), &things, u64::try_from(now_ms()).unwrap_or(0))?;
        lock(&self.turn_ways).insert(conversation.to_owned(), way.id.clone());
        self.ways_changed(&space.id, Some(&way.id));
        Ok(way)
    }

    /// What Mobius is told of the way it now works in.
    fn way_said(&self, way: &Way) -> Value {
        let holds = if way.things.is_empty() { "The space holds nothing that can be copied yet, so it starts empty; what you write is made there.".to_owned() } else { format!("It holds: {}.", way.things.iter().cloned().collect::<Vec<_>>().join(", ")) };
        // Seen in one table, so they are named the same way.
        let facts: Vec<String> = self.ways.open_in(&way.space).into_iter().filter(|w| w.id != way.id).flat_map(|w| w.facts).map(|f| f.name).collect();
        let same = if facts.is_empty() { String::new() } else { format!(" Give it the facts the other way has, by the same names: {}.", facts.join(", ")) };
        Value::String(format!("Trying \"{}\" beside \"{}\". {holds} Change what the idea touches with files.edit, files.write, design.edit, sheets.write, tasks.update and tasks.add at those paths, and calendar.update and calendar.add for its events: they change this way only. Then call ways.compare.{same}", way.name, way.other))
    }

    fn say_facts(&self, way: &Way, args: &Value) -> Result<Value, String> {
        let facts: Vec<Fact> = args.get("facts").and_then(Value::as_array).into_iter().flatten().filter_map(|f| serde_json::from_value(f.clone()).ok()).collect();
        self.ways.set_facts(&way.id, facts)?;
        let rows = self.ways.differences(&way.id, &self.calendar)?;
        self.ways_changed(&way.space, None);
        Ok(Value::String(json!({ "real": way.other, "this": way.name, "differs": rows, "note": format!("The person sees both side by side on the space's Home and keeps one there. Say in a line or two what it comes to, and what else would have to change that is not here: only {COVERED} are.") }).to_string()))
    }
}
