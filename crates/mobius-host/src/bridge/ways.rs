//! Try it both ways (docs/design/both-ways.md): the one place that knows which way is showing, and sends each app's
//! files and Mobius's own tools to that way's copy.
use super::*;
use mobius_workspace::notes::Notes;
use mobius_workspace::sheets::Sheets;
use mobius_workspace::ways::{Fact, State, Way, Ways, thing_of};

/// The apps whose files can be tried another way so far, by the folder they are in.
const FOLDERS: [&str; 3] = ["docs", "notes", "sheets"];

/// Said when something the copy does not cover is asked for.
fn only_these(way: &Way) -> String {
    format!("Not done: this chat is trying \"{}\", where only documents, notes and sheets can be changed, so nothing real is touched. Carry on without it, and tell the person what else would have to change if they keep it.", way.name)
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
        let mut turns = lock(&self.turn_ways);
        match way {
            Some(w) => { turns.insert(conversation.to_owned(), w.id); }
            None => { turns.remove(conversation); }
        }
    }

    /// Added to a turn's instructions: how to try another way in a space, or that this turn is in one.
    pub(super) fn way_note(&self, conversation: &str) -> Option<String> {
        if let Some(way) = self.way_of_turn(conversation) {
            return Some(format!(
                "The person is trying this project another way, called \"{}\", beside \"{}\", which is the real one. In this chat files.read, files.write, files.edit and the sheets tools work on \"{}\"'s own copy of its documents, notes and workbooks, at their usual paths. Nothing real changes, and tools that would change anything else are turned down. When you have changed something, call ways.compare with the facts that decide between the two. The person keeps one of them on the space's Home.",
                way.name, way.other, way.name
            ));
        }
        self.projects.project_of(conversation).map(|_| "When the person asks what would happen if something about the project were different (\"what if we move it to March?\") and its documents, notes or workbooks would change, call ways.start first: it makes a second copy to change, so nothing real is touched. A plain question that changes nothing needs no copy.".to_owned())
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

    /// Docs or Notes, asked by the window: from the way showing for the pages it holds, else from the real ones.
    pub(super) fn pages_call(&self, folder: &str, method: &str, args: &[Value]) -> Value {
        let (real, event): (&Notes, &str) = if folder == "docs" { (&self.docs, "mobius:docs-changed") } else { (&self.notes, "mobius:notes-changed") };
        let first = args.first().and_then(Value::as_str).unwrap_or("");
        let place = |p: &str| format!("{folder}/{p}");
        let Some(way) = self.showing() else {
            let done = self.notes_call(real, event, method, args);
            if matches!(method, "move" | "renameNotebook")
                && let Some(to) = done.get("path").or_else(|| done.get("name")).and_then(Value::as_str)
            {
                let _ = self.ways.moved(&place(first), &place(to));
            }
            return done;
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

    pub(super) fn workbooks_call(&self, method: &str, args: &[Value]) -> Value {
        let first = args.first().and_then(Value::as_str).unwrap_or("");
        let Some(way) = self.showing() else {
            let done = self.sheets_call(&self.sheets, method, args);
            if method == "renameWorkbook"
                && let Some(to) = done.get("name").or_else(|| done.get("workbook")).and_then(Value::as_str)
            {
                let _ = self.ways.moved(&format!("sheets/{first}"), &format!("sheets/{to}"));
            }
            return done;
        };
        if method == "list" {
            let list = self.sheets_call(&self.sheets, method, args);
            return self.ways.overlaid(&way.id, "sheets", list.clone()).unwrap_or(list);
        }
        if !matches!(method, "createWorkbook" | "importXlsx") && self.ways.holds(&way.id, &format!("sheets/{first}")) {
            if method == "renameWorkbook" {
                return self.not_here(&way);
            }
            let mut done = self.sheets_call(&self.sheets_of_way(&way.id), method, args);
            if done["cells"].is_array() {
                done["way"] = json!({ "id": way.id, "name": way.name });
            }
            return done;
        }
        self.sheets_call(&self.sheets, method, args)
    }

    fn not_here(&self, way: &Way) -> Value {
        json!({ "ok": false, "message": format!("Switch to {} at the left to move, rename or delete this.", way.other) })
    }

    /// Tells the window which things to read again: `things` as workspace paths.
    fn read_again(&self, things: &[String]) {
        for (app, names) in Ways::things_by_app(things) {
            for name in names {
                let what = if app == "sheets" { json!({ "workbook": name, "by": "undo" }) } else { json!({ "path": name, "by": "undo" }) };
                (self.emit)(&format!("mobius:{app}-changed"), what);
            }
        }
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
            "compare" => ways.differences(id).map(|rows| json!({ "ok": true, "rows": rows })),
            "plan" => ways.plan(id).map(|mut plan| { plan["ok"] = json!(true); plan }),
            // The way showing: every window's pages and sheets come from it from now on. Null is the real one.
            "show" => {
                let way = ways.get(id).filter(|w| w.state == State::Open);
                let was = std::mem::replace(&mut *lock(&self.way_showing), way.as_ref().map(|w| w.id.clone()));
                let before = was.as_deref().and_then(|w| ways.get(w));
                for w in before.iter().chain(way.iter()) {
                    self.ways_changed(&w.space, None);
                }
                Ok(json!({ "ok": true, "showing": way.map(|w| w.id) }))
            }
            // A page as it really is, to mark what differs in it.
            "real" => match thing_of(id) {
                Some(path) if path.ends_with(".md") => Ok(json!({ "ok": true, "text": std::fs::read_to_string(self.data_dir.join("workspace").join(path)).ok() })),
                _ => Err("that is not a page".into()),
            },
            "keep" => {
                let mine: Vec<String> = args.get(1).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_owned).collect()).unwrap_or_default();
                ways.keep(id, &mine).and_then(|written| {
                    self.stop_showing(id);
                    let way = ways.get(id).ok_or("That way is not there any more.")?;
                    self.read_again(&written);
                    self.ways_changed(&way.space, None);
                    Ok(json!({ "ok": true, "written": written }))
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

    fn stop_showing(&self, id: &str) {
        let mut showing = lock(&self.way_showing);
        if showing.as_deref() == Some(id) {
            *showing = None;
        }
    }

    /// A tool of a chat that is trying another way. None: it only looks at something the copy does not hold, and runs
    /// as it always does.
    pub(super) fn tool_in_way(&self, tool: &str, args: &Value, conversation: &str) -> Option<Result<Value, String>> {
        if tool == crate::ways_tools::START {
            return Some(self.start_way(args, conversation));
        }
        let way = self.way_of_turn(conversation);
        if tool == crate::ways_tools::SAY {
            let Some(way) = way else { return Some(Err("No other way is being tried in this chat. ways.start starts one.".into())) };
            return Some(self.say_facts(&way, args));
        }
        let way = way?;
        let (id, workspace) = (way.id.as_str(), self.ways.workspace(&way.id));
        let text = |key: &str| args.get(key).and_then(Value::as_str).unwrap_or("");
        let path = text("path").trim().trim_start_matches('/').replace('\\', "/");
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
                    if path.ends_with(".md")
                        && let Ok(now) = std::fs::read_to_string(workspace.root().join(&path))
                        && let Some(wrong) = mobius_workspace::facts::after_change(&path, before.as_deref(), &now)
                    {
                        said.push_str(&wrong);
                    }
                    self.changed_here(&thing);
                }
                said(done)
            }
            "files.read" | "files.read_document" | "facts.check" if self.ways.holds(id, &path) => match tool {
                "files.read" => said(workspace.run(tool, args)),
                "facts.check" => said(mobius_workspace::facts::run(workspace.root(), args)),
                _ => said(mobius_workspace::reading::run(workspace.root(), args)),
            },
            // What only looks through everything looks at the real files, and says which have a copy here.
            "files.list" | "files.search" | "notes.search" | "search.everything" | "search.similar" | "sheets.list" => {
                let done = if tool == "sheets.list" { self.sheets.run(tool, args) } else { self.workspace.run(tool, args) };
                said(done.map(|said| format!("{said}\n\nThis is how things really are. These have a copy in \"{}\": read them again before going by their words: {}.", way.name, way.things.iter().cloned().collect::<Vec<_>>().join(", "))))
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
                let done = if crate::data_tools::is_data_tool(tool) { crate::data_tools::run(tool, args, &sheets, &self.databases) } else { sheets.run(tool, args) };
                if done.is_ok() && tool == "sheets.write" {
                    self.changed_here(&thing);
                }
                said(done)
            }
            _ if crate::ways_tools::refused(tool, may_change_workspace(tool)) => Some(Err(only_these(&way))),
            _ => None,
        }
    }

    /// Mobius changed a thing in a way: the window reads it again, as it does after any change of Mobius's.
    fn changed_here(&self, thing: &str) {
        if let Some((app, name)) = thing.split_once('/') {
            let what = if app == "sheets" { json!({ "workbook": name, "by": "assistant" }) } else { json!({ "path": name, "by": "assistant" }) };
            (self.emit)(&format!("mobius:{app}-changed"), what);
        }
    }

    fn start_way(&self, args: &Value, conversation: &str) -> Result<Value, String> {
        let space = self.projects.project_of(conversation).and_then(|id| self.projects.list().into_iter().find(|p| p.id == id)).ok_or("This chat is not in a space. Another way can be tried in a space only: the person chooses one at the left, or makes one, and asks there.")?;
        let text = |key: &str| args.get(key).and_then(Value::as_str).unwrap_or("");
        let things: Vec<String> = space.items.iter().filter(|i| FOLDERS.contains(&i.app.as_str())).filter_map(|i| {
            let r: Value = serde_json::from_str(&i.reference).ok()?;
            Some(format!("{}/{}", i.app, r[if i.app == "sheets" { "workbook" } else { "path" }].as_str()?))
        }).collect();
        let way = self.ways.start(&space.id, text("name"), text("other"), &things, u64::try_from(now_ms()).unwrap_or(0))?;
        lock(&self.turn_ways).insert(conversation.to_owned(), way.id.clone());
        self.ways_changed(&space.id, Some(&way.id));
        let holds = if way.things.is_empty() { "The space holds no documents, notes or workbooks yet, so it starts empty; what you write is made there.".to_owned() } else { format!("It holds: {}.", way.things.iter().cloned().collect::<Vec<_>>().join(", ")) };
        Ok(Value::String(format!("Trying \"{}\" beside \"{}\". {holds} Change what the idea touches with files.edit, files.write and sheets.write at those paths: they change this way only. Then call ways.compare.", way.name, way.other)))
    }

    fn say_facts(&self, way: &Way, args: &Value) -> Result<Value, String> {
        let facts: Vec<Fact> = args.get("facts").and_then(Value::as_array).into_iter().flatten().filter_map(|f| serde_json::from_value(f.clone()).ok()).collect();
        self.ways.set_facts(&way.id, facts)?;
        let rows = self.ways.differences(&way.id)?;
        self.ways_changed(&way.space, None);
        Ok(Value::String(json!({ "real": way.other, "this": way.name, "differs": rows, "note": "The person sees both side by side on the space's Home and keeps one there. Say in a line or two what it comes to, and what else would change that is not a document, a note or a sheet." }).to_string()))
    }
}
