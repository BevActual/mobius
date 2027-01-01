//! The tools the agent uses in Mobius, run here.
use super::*;

/// A tool as the core takes it: what only the host reads of it stays here.
pub(super) fn for_the_core(mut tool: Value) -> Value {
    if let Some(tool) = tool.as_object_mut() { tool.remove(crate::spaces::apart::NAMES); }
    tool
}

impl Bridge {
    /// A tool the core has allowed and the application must run: only the browser's, and only while a window is open.
    pub fn host_request(&self, method: &str, params: &Value) -> Result<Value, String> {
        if method != "host.tool" {
            return Err("method not found".into());
        }
        // How long each tool took, when it was a second or more: a turn whose reply never came can be traced to it.
        // One that is still running after a few seconds is said too, with the step it is on, as it may never end.
        let started = std::time::Instant::now();
        let _ = crate::computer_use::computer::take_spent();
        let name = params.get("tool").and_then(Value::as_str).unwrap_or("?").to_owned();
        let stage = Arc::new(std::sync::atomic::AtomicU8::new(0));
        let watched = (stage.clone(), name.clone());
        let _ = std::thread::Builder::new().name("mobius-tool-watch".into()).spawn(move || {
            // Said at 3, 10 and 30 seconds.
            for (seconds, wait) in [(3u64, 3u64), (10, 7), (30, 20)] {
                std::thread::sleep(std::time::Duration::from_secs(wait));
                let step = match watched.0.load(std::sync::atomic::Ordering::Relaxed) {
                    0 => "waiting for the checkpoint before the turn",
                    1 => "running",
                    _ => return,
                };
                eprintln!("[slow] tool {} still {step} after {seconds} s", watched.1);
            }
        });
        let begun = self.begin_step(params, &name);
        if !crate::assistant::made::is_made_tool(&name) { self.made.new_try(params.get("conversation").and_then(Value::as_str).unwrap_or("")); }
        let out = self.run_host_tool(params, &stage);
        self.mark_step(params, &name, out.is_ok(), begun);
        stage.store(2, std::sync::atomic::Ordering::Relaxed);
        slow("tool", &name, started);
        let mut row = json!({ "step": "tool", "conversation": params["conversation"], "name": name, "ms": started.elapsed().as_millis(), "ok": out.is_ok() });
        // A computer step says where its time went: reading the window, acting (with bringing it forward), waiting for it.
        let spent = crate::computer_use::computer::take_spent();
        if spent != crate::computer_use::computer::Spent::default() {
            row["read_ms"] = json!(spent.read_ms);
            row["act_ms"] = json!(spent.act_ms);
            row["wait_ms"] = json!(spent.wait_ms);
        }
        self.note_timing(row);
        out
    }

    pub(super) fn run_host_tool(&self, params: &Value, stage: &std::sync::atomic::AtomicU8) -> Result<Value, String> {
        // Nothing that may change the workspace runs before the checkpoint at the start of the turn is taken. Reads,
        // looks and computer steps don't wait for it: on the PC the first computer.front of a turn waited 0.3 s.
        if params.get("tool").and_then(Value::as_str).is_none_or(may_change_workspace) {
            let waited = std::time::Instant::now();
            wait_for_marks(&self.marking);
            slow("tool", "waiting for the checkpoint before the turn", waited);
        }
        stage.store(1, std::sync::atomic::Ordering::Relaxed);
        let tool = params.get("tool").and_then(Value::as_str).filter(|t| mobius_mcp::hub::is_mcp_tool(t) || is_host_tool(t)).ok_or("unknown tool")?;
        let args = params.get("arguments").cloned().unwrap_or(Value::Null);
        let conversation = params.get("conversation").and_then(Value::as_str).unwrap_or("");
        self.path_opens(tool, &args)?;
        self.in_this_space(tool, &args, conversation)?;
        // A chat trying something another way changes that way's copy, and nothing real.
        if let Some(done) = self.tool_in_way(tool, &args, params.get("conversation").and_then(Value::as_str).unwrap_or(""), mobius_workspace::said_days::Heard::from_params(params).as_ref()) {
            return done;
        }
        if crate::computer_use::computer::is_computer_tool(tool) {
            if self.preference("computerUse") != Value::Bool(true) {
                return Err("Using the computer is off. The person can turn it on in Settings > Safety > Let Mobius use this computer.".into());
            }
            let computer = self.computer.get().ok_or("Mobius cannot use the computer on this system yet.")?;
            if crate::computer_use::computer::is_acting_tool(tool)
                && let Some(conversation) = params.get("conversation").and_then(Value::as_str)
            {
                *lock(&self.computer_acting) = Some((conversation.to_owned(), std::time::Instant::now(), false));
            }
            if tool == crate::computer_use::computer::STEPS {
                // Between steps: still this turn's to act (the person hasn't taken over or stopped it), and the clock
                // that tells Mobius's acting from the person's own input starts again.
                let conversation = params.get("conversation").and_then(Value::as_str).map(str::to_owned);
                let keep_going = || match &conversation {
                    None => true,
                    Some(c) => match lock(&self.computer_acting).as_mut() {
                        Some((acting, at, paused)) if acting == c && !*paused => {
                            *at = std::time::Instant::now();
                            true
                        }
                        _ => false,
                    },
                };
                return crate::computer_use::computer::steps(computer.as_ref(), &args, &keep_going).map(Value::String);
            }
            return crate::computer_use::computer::run(computer.as_ref(), tool, &args).map(Value::String);
        }
        if mobius_mcp::hub::is_mcp_tool(tool) {
            return self.mcp.run(tool, &args).map(Value::String);
        }
        if crate::assistant::schedules::is_schedule_tool(tool) {
            let result = self.schedules.run(tool, &args).map(Value::String);
            if result.is_ok() && tool == "schedules.add" {
                (self.emit)("mobius:schedules-changed", Value::Null);
            }
            return result;
        }
        if crate::watching::is_watch_tool(tool) {
            return self.watch_tool(tool, &args, conversation).map(Value::String);
        }
        if crate::assistant::settings_tools::is_settings_tool(tool) {
            return self.settings_tool(tool, &args).map(Value::String);
        }
        if crate::data::data_tools::is_data_tool(tool) {
            return crate::data::data_tools::run(tool, &args, &self.sheets, &self.databases).map(Value::String);
        }
        if tool == crate::assistant::compared::TABLE {
            return self.compare_pages(&args, conversation).map(Value::String);
        }
        if crate::assistant::web::is_web_tool(tool) {
            let allow_private = self.preference("agentPrivateUrls") == Value::Bool(true);
            let result = crate::assistant::web::run(tool, &args, allow_private);
            // The core says when this turn may read the notes: a small model looks on the web for what a note holds.
            if tool == "web.search"
                && params.get("notes") == Some(&Value::Bool(true))
                && let Some(note) = args.get("query").and_then(Value::as_str).and_then(|q| self.notes.answering(q))
            {
                return Ok(Value::String(crate::assistant::web::with_note(result, &note).to_string()));
            }
            return result.map(Value::String);
        }
        if mobius_workspace::skills::is_skill_tool(tool) {
            // `app:<name>` is one of Mobius's own guides to an app's files, not one of the person's skills.
            if tool == "skills.read"
                && let Some(name) = args.get("name").and_then(Value::as_str)
                && let Some(guide) = if args.get("handed") == Some(&Value::Bool(true)) { crate::assistant::workspace_guide::guide_to_hand(name) } else { crate::assistant::workspace_guide::app_guide(name).map(str::to_owned) }
            {
                return Ok(Value::String(guide));
            }
            // "rooms" for "app:rooms": a small model leaves the first part out. A skill of the person's comes first.
            return self.skills.run(tool, &args).or_else(|why| match args["name"].as_str().and_then(|n| crate::assistant::workspace_guide::app_guide(&format!("app:{n}"))) {
                Some(guide) if tool == "skills.read" => Ok(guide.to_owned()),
                _ => Err(why),
            }).map(Value::String);
        }
        if crate::assistant::made::is_made_tool(tool) {
            return self.make_card(&args, conversation).map(Value::String);
        }
        if crate::assistant::show::is_show_tool(tool) {
            return self.show(tool, &args, params.get("conversation").and_then(Value::as_str).unwrap_or("")).map(Value::String);
        }
        if crate::assistant::memory::is_memory_tool(tool) {
            // In a project's thread, what Mobius would remember is for the project: a proposed line on its memory page
            // in the Wiki, dashed there until the person keeps it. Personal memory is only for conversations outside.
            let conversation = params.get("conversation").and_then(Value::as_str).unwrap_or("");
            if tool == "memory.remember"
                && let Some(project) = self.projects.project_of(conversation).and_then(|id| self.projects.list().into_iter().find(|p| p.id == id))
            {
                let text = args.get("text").and_then(Value::as_str).unwrap_or("");
                let page = format!("Projects/{}.md", crate::spaces::projects::folder_of(&project.name));
                self.wiki_incoming.offer("Mobius", Some(&page), text)?;
                (self.emit)("mobius:wiki-changed", json!({ "path": page, "by": "assistant" }));
                return Ok(Value::String(format!("Proposed for the {} project's memory. It waits on the project's page until the person keeps it.", project.name)));
            }
            let result = self.memory.run(tool, &args).map(Value::String);
            if result.is_ok() {
                (self.emit)("mobius:memory-changed", Value::Null);
            }
            return result;
        }
        if crate::making::shots::is_shot_tool(tool) {
            return self.shot_tool(&args).map(Value::String);
        }
        if crate::making::images::is_image_tool(tool) {
            return self.image_tool(&args).map(Value::String);
        }
        if mobius_workspace::reading::is_reading_tool(tool) {
            return mobius_workspace::reading::run(&self.data_dir.join("workspace"), &args).map(Value::String);
        }
        if tool == mobius_workspace::facts::CALC {
            return mobius_workspace::facts::calc(&args).map(Value::String);
        }
        if mobius_workspace::facts::is_facts_tool(tool) {
            return mobius_workspace::facts::run(&self.data_dir.join("workspace"), &args).map(Value::String);
        }
        if tool == mobius_workspace::look::picture::PICTURE {
            return mobius_workspace::look::picture::run(&self.data_dir.join("workspace"), &args).map(Value::String);
        }
        if mobius_workspace::look::is_look_tool(tool) {
            return mobius_workspace::look::run(&self.data_dir.join("workspace"), &args, mobius_workspace::look::text::shared()).map(Value::String);
        }
        if let Some(answer) = self.app_tool(tool, &args, params) {
            return answer.map(|said| self.only_this_space(tool, said, conversation));
        }
        if crate::sound::hearing::is_audio_tool(tool) {
            let here = (crate::sound::hearing::listens(tool) && self.hears_here_now()).then(|| Arc::clone(&self.device_listener));
            let listener = if crate::sound::hearing::listens(tool) && here.is_none() { self.hearing_model() } else { Err(crate::sound::hearing::NO_LISTENER.to_owned()) };
            return crate::sound::hearing::run(tool, &args, &HearingSource { workspace: &self.workspace, songs: &self.songs, music: &self.music, listener, here, speaker_print: self.device_voice.speaker_print() }).map(Value::String);
        }
        if crate::spaces::projects_tools::is_project_tool(tool) {
            let result = crate::spaces::projects_tools::run(&self.projects, tool, &args, self.projects.project_of(conversation).as_deref()).map(|v| Value::String(v.to_string()));
            if result.is_ok() && tool == crate::spaces::projects_tools::UPDATE {
                (self.emit)("mobius:projects-changed", Value::Null);
            }
            return result;
        }
        if mobius_workspace::files::is_file_tool(tool) {
            let path = args.get("path").and_then(Value::as_str).unwrap_or("").replace('\\', "/");
            // Where a new page with no folder goes, so the app it lands in hears of it by its real path.
            let path = if tool == "files.write" { self.workspace.in_a_folder(&path).unwrap_or(path) } else { path };
            let written = matches!(tool, "files.write" | "files.edit");
            let checked = written && path.ends_with(".md");
            let checks = if written { crate::apps::checks_after(tool, &path) } else { Vec::new() };
            let before = if written { std::fs::read_to_string(self.workspace.root().join(&path)).ok() } else { None };
            let conversation = params.get("conversation").and_then(Value::as_str).unwrap_or("");
            let now = || self.workspace.bytes(&path);
            let mut moved = Vec::new();
            let mut result = {
                // Held from the look at whether the page changed to the new one in its place.
                // A move holds it until the move is remembered, so the window's save of the same page comes before or after.
                let _turn = matches!(tool, "files.write" | "files.move" | "files.rename").then(mobius_workspace::saving::turn);
                if tool == "files.write" && self.hands.outdated(conversation, &path, now().as_deref()) {
                    return Err(format!("{path} changed since you last read it: the person or another thread changed it. Nothing was written. Read it again with files.read, then make your change to what it says now, with files.edit where you can."));
                }
                let result = self.workspace.run_closed(tool, &args, &self.closed_in(conversation));
                if result.is_ok() && matches!(tool, "files.read" | "files.write") {
                    self.hands.saw(conversation, &path, now().as_deref());
                }
                if let Ok(said) = &result {
                    moved = super::moved::by_tool(tool, said);
                    self.remember_moved(&moved);
                }
                result
            };
            // Mobius looks at what it made, and checks its dates and sums: what the change got wrong comes back with
            // the result, to fix in the same turn.
            if written && let Ok(said) = result.as_mut() && let Ok(now) = std::fs::read_to_string(self.workspace.root().join(&path)) {
                let change = crate::apps::Changed { root: self.workspace.root(), path: &path, before: before.as_deref(), now: &now };
                let sums = if checked { mobius_workspace::facts::after_change(&path, before.as_deref(), &now) } else { None };
                let mut wrong: String = checks.iter().filter_map(|check| check(&change)).collect();
                if !wrong.is_empty() {
                    wrong.push_str(&crate::apps::made::guide_for(&path));
                }
                said.push_str(&crate::apps::made::said(&change));
                said.push_str(&self.again.say(conversation, &path, format!("{}{wrong}", sums.unwrap_or_default()), || {
                    let whole = crate::apps::Changed { before: None, ..change };
                    checks.iter().all(|check| check(&whole).is_none()) && (!checked || mobius_workspace::facts::after_change(&path, None, &now).is_none())
                }));
            }
            self.moved(&moved);
            let result = result.map(Value::String);
            if result.is_ok() && matches!(tool, "files.write" | "files.edit") {
                // Each app's card says what it keeps and how a change of it is told.
                for thing in mobius_apps::things().filter(|t| t.holds(&path)) {
                    let (event, said) = thing.changed(Some(&path), "assistant");
                    (self.emit)(&event, said);
                }
            }
            return result;
        }
        let browser = self.browser.get().ok_or("no window is open")?.clone();
        let prefs = self.preference("agentPrivateUrls");
        let pages = self.pages.clone();
        let page_asks = self.page_asks.clone();
        let conversation = params.get("conversation").and_then(Value::as_str).unwrap_or("");
        let deps = BrowserTools { browser: browser.clone(), allow_private: Box::new(move || prefs == Value::Bool(true)), own_file: Box::new(move |url| pages.file_of(url)), draw_over: Box::new(crate::computer_use::computer::page_picture), file_for: self.files_for_a_page(conversation), page_asks: Box::new(move |tab| lock(&page_asks).of_tab(tab).map(mobius_browser::page_asks::Asked::told)) };
        let result = run_browser_tool(tool, &args, &deps)?;
        self.mark_driver(&browser, tool, &args, &result, conversation);
        Ok(Value::String(match self.sign_in_needed(&browser, tool, conversation) {
            // The note goes in the result, which stays JSON when it is JSON.
            Some(site) => {
                let note = format!("This page asks for a sign-in to {site}. Mobius never signs in and never sees passwords. If the task needs it, ask the person with the ask tool to sign in on the page, with the choices \"I'm in\" and \"Stop the job\". When they are in, look at the page again and go on.");
                match serde_json::from_str::<Value>(&result) {
                    Ok(Value::Object(mut fields)) => {
                        fields.insert("signInNeeded".into(), json!(note));
                        Value::Object(fields).to_string()
                    }
                    _ => format!("{result}\n\n{note}"),
                }
            }
            None => result,
        }))
    }

    /// The workspace files a conversation may give a web page: those it may read itself.
    fn files_for_a_page(&self, conversation: &str) -> mobius_browser::deps::FileFor {
        use base64::Engine as _;
        /// A page gets its files as one piece of text, so very large ones are for the person to give.
        const MOST: usize = 25 * 1024 * 1024;
        let workspace = mobius_workspace::files::Workspace::new(self.data_dir.join("workspace"), self.data_dir.join("checkpoints"));
        let closed = self.closed_in(conversation);
        Box::new(move |path| {
            let path = mobius_core::core::tidy_path(path);
            if closed.space_of(&path).is_some() || closed.from_lists(&path) {
                return Err(format!("\"{path}\" may not be read here, so it was not given to the page"));
            }
            workspace.opens(&path)?;
            let bytes = workspace.bytes(&path).ok_or(format!("there is no file \"{path}\" in the workspace"))?;
            if bytes.len() > MOST {
                return Err(format!("\"{path}\" is over 25 MB: ask the person to attach it on the page"));
            }
            let name = path.rsplit('/').next().unwrap_or(&path);
            Ok(json!({ "name": name, "type": mobius_browser::deps::kind_of_file(name), "data": base64::engine::general_purpose::STANDARD.encode(&bytes) }))
        })
    }

    /// The apps' folders nothing is looked for in, for a conversation: by the person's levels and its space's.
    pub(super) fn closed_in(&self, conversation: &str) -> mobius_workspace::files::Closed {
        let spaces = self.projects.list();
        let here = self.projects.project_of(conversation).and_then(|id| spaces.iter().find(|p| p.id == id));
        let mut closed = crate::assistant::access::closed(&self.preference("appAccess"), &here.map(|p| p.rules.clone()).unwrap_or_default());
        if let Some(here) = here {
            // A chat an agent was given on the side has what the chat it was asked from has.
            let asked_from = here.sides.iter().find(|s| s.conversation == conversation).map(|s| s.parent.as_str());
            let brought: Vec<String> = [Some(conversation), asked_from].into_iter().flatten().flat_map(|c| self.brought.things_of(c)).collect();
            closed.apart = crate::spaces::apart::elsewhere(&spaces, &here.id, &brought);
        }
        closed
    }

    /// Refuses what is kept in another space, for a chat in one: the person brings it in by attaching or opening it
    /// (spaces/apart.rs). Adding a task to a list there reads nothing of it.
    fn in_this_space(&self, tool: &str, args: &Value, conversation: &str) -> Result<(), String> {
        static NAMED: std::sync::LazyLock<std::collections::HashMap<String, Vec<(String, String)>>> =
            std::sync::LazyLock::new(|| host_tools().filter_map(|t| Some((t["name"].as_str()?.to_owned(), crate::spaces::apart::named_by(&t)))).filter(|(_, by)| !by.is_empty()).collect());
        let named: Vec<(&str, &str)> = NAMED.get(tool).into_iter().flatten().filter_map(|(arg, before)| Some((args.get(arg)?.as_str()?.trim(), before.as_str()))).filter(|(name, _)| !name.is_empty()).collect();
        if named.is_empty() { return Ok(()); }
        let closed = self.closed_in(conversation);
        match named.into_iter().find_map(|(name, before)| crate::spaces::apart::space_of(&closed, before, name)) {
            Some((space, path)) => Err(format!("{path} is kept in the person's space \"{}\", and this thread is in another. It reads what is in other spaces only when the person attaches or opens it here, so nothing was read or changed. If you need it, ask them to.", crate::spaces::projects::fenced(space))),
            None => Ok(()),
        }
    }

    /// Takes what is kept in another space out of an answer that goes through everything an app has.
    fn only_this_space(&self, tool: &str, said: Value, conversation: &str) -> Value {
        let place: fn(&Value) -> Option<String> = match tool {
            "tasks.list" => |one| Some(format!("tasks/{}.md", one["name"].as_str().or_else(|| one["list"].as_str())?)),
            "comments.list" => |one| one["page"].as_str().map(str::to_owned),
            _ => return said,
        };
        let Some(Value::Array(all)) = said.as_str().and_then(|s| serde_json::from_str(s).ok()) else { return said };
        let closed = self.closed_in(conversation);
        if closed.apart.is_empty() { return said; }
        Value::String(Value::Array(all.into_iter().filter(|one| place(one).is_none_or(|p| closed.space_of(&p).is_none())).collect()).to_string())
    }

    /// Refuses a workspace path that would open another folder than the one the core judged it by (another spelling of
    /// its name, on Windows). Some tools read the file themselves, so it is held here for all of them.
    fn path_opens(&self, tool: &str, args: &Value) -> Result<(), String> {
        static PATHS: std::sync::LazyLock<std::collections::HashMap<String, String>> = std::sync::LazyLock::new(|| {
            host_tools()
                .filter(|t| t["capability"].as_str().is_some_and(|c| c.starts_with("files.")) && t["resource_folder"].is_null())
                .filter_map(|t| Some((t["name"].as_str()?.to_owned(), t["resource_arg"].as_str()?.to_owned())))
                .collect()
        });
        // These work on a file under a permission of their own, which an app's level says nothing of.
        let apart = match tool {
            crate::sound::hearing::LISTEN => Some("path"),
            crate::sound::hearing::COMPARE => Some("folder"),
            "drives.write" => Some("from"),
            _ => None,
        };
        let Some(path) = apart.or_else(|| PATHS.get(tool).map(String::as_str)).and_then(|arg| args.get(arg)).and_then(Value::as_str) else { return Ok(()) };
        let path = mobius_core::core::tidy_path(path);
        self.workspace.opens(&path)?;
        if apart.is_some() && crate::assistant::access::closed(&self.preference("appAccess"), &std::collections::BTreeMap::new()).from_lists(&path) {
            return Err(format!("The person set {}/ to Off, so nothing there is opened.", path.split('/').next().unwrap_or_default()));
        }
        Ok(())
    }

    /// A tool of an app (crate::apps), run there with only what the app is given.
    fn app_tool(&self, tool: &str, args: &Value, params: &Value) -> Option<Result<Value, String>> {
        use crate::apps;
        let emit = &self.emit;
        let conversation = params.get("conversation").and_then(Value::as_str).unwrap_or("");
        if apps::code::is_tool(tool) {
            let code = apps::code::Code { projects: &self.code, processes: &self.processes, terminals: &self.terminals, tests: &self.code_tests, conversation, emit };
            return Some(code.tool(tool, args));
        }
        if apps::code::code_preview::is_preview_tool(tool) {
            return Some(self.check_preview(args, conversation).map(Value::String));
        }
        if apps::database::database::is_db_tool(tool) {
            return Some(apps::database::tool(&self.databases, emit, tool, args));
        }
        if apps::messages::messages_tools::is_messages_tool(tool) {
            return Some(self.messages.run_tool(tool, args).map(|v| Value::String(v.to_string())));
        }
        if apps::music::song_make::is_song_tool(tool) {
            return Some(self.song_tool(args).map(Value::String));
        }
        if apps::music::bass::is_bass_tool(tool) {
            return Some(apps::music::tool(&self.workspace, emit, args));
        }
        if apps::video::is_tool(tool) {
            return Some(apps::video::tool(&self.video, &self.data_dir.join("workspace"), emit, tool, args));
        }
        if apps::video::motion_tools::is_motion_tool(tool) {
            return Some(apps::video::motion_tool(&self.motion, args));
        }
        if apps::docs::publish_tools::is_publish_tool(tool) {
            return Some(apps::docs::publish_tool(&self.publish, args));
        }
        if apps::docs::pdf_tools::is_pdf_tool(tool) {
            return Some(apps::docs::pdf_tool(&self.pdfs, &self.pdf_fills, emit, args));
        }
        if mobius_workspace::photos::is_photo_tool(tool) {
            return Some(apps::photo::tool(&self.photos, emit, tool, args));
        }
        if mobius_workspace::paint_tools::is_paint_tool(tool) {
            return Some(apps::paint::tool(&self.paint, emit, tool, args));
        }
        if mobius_workspace::design::is_design_tool(tool) {
            return Some(apps::design::tool(&self.data_dir.join("workspace"), emit, tool, args));
        }
        if mobius_workspace::contacts::is_contact_tool(tool) {
            return Some(apps::contacts::tool(&self.contacts, emit, tool, args));
        }
        if apps::maps::is_map_tool(tool) {
            return Some(self.streets.tool(args));
        }
        if mobius_workspace::health::is_health_tool(tool) {
            return Some(apps::health::tool(&self.health, emit, tool, args));
        }
        if apps::files::drives::is_drive_tool(tool) {
            return Some(apps::files::drives_tool(&self.drives, &self.workspace, emit, tool, args));
        }
        if apps::cad::cad_tools::is_cad_tool(tool) {
            return Some(self.cad_app(|cad| cad.tool(tool, args)));
        }
        if apps::three_d::scene_tools::is_scene_tool(tool) {
            return Some(apps::three_d::tool(&self.scene, &self.scene_looks, emit, tool, args));
        }
        if apps::play::is_play_tool(tool) {
            return Some(self.play_app().tool(tool, args));
        }
        if apps::circuits::circuit_tools::is_circuit_tool(tool) {
            return Some(self.circuits_app().tool(tool, args));
        }
        if apps::tasks::is_tool(tool) {
            let tasks = apps::tasks::Tasks { tasks: &self.tasks, calendar: &self.calendar, emit };
            return Some(tasks.tool(tool, args, mobius_workspace::said_days::Heard::from_params(params).as_ref()));
        }
        if apps::mail::is_tool(tool) {
            let mail = apps::mail::Mail { mail: &self.mail, calendar: &self.calendar, ask_each: &|job| self.ask_for_mail(job), emit };
            return Some(mail.tool(tool, args, conversation));
        }
        if mobius_workspace::calendar::is_calendar_tool(tool) {
            return Some(apps::calendar::tool(&self.calendar, emit, tool, args));
        }
        if apps::sheets::is_tool(tool) {
            let sheets = apps::sheets::Sheets { sheets: &self.sheets, emit };
            return Some(sheets.tool(tool, args, &self.hands, conversation));
        }
        if apps::docs::comments::is_comment_tool(tool) {
            return Some(apps::docs::comments::Commented { notes: &self.notes, docs: &self.docs, emit }.tool(tool, args));
        }
        if apps::docs::papers_web::is_paper_tool(tool) {
            return Some(self.papers_app().tool(tool, args));
        }
        None
    }

    pub(super) fn papers_app(&self) -> crate::apps::docs::papers::Papers<'_> {
        crate::apps::docs::papers::Papers { papers: &self.papers, browser: self.browser.get().map(|b| &**b), workspace: self.data_dir.join("workspace"), emit: &self.emit }
    }

    /// CAD, with what it is given.
    pub(super) fn cad_app<T>(&self, work: impl FnOnce(&crate::apps::cad::Cad) -> T) -> T {
        let attach = |part: &str, name: &str, bytes: &[u8]| self.notes_call(&self.cad, "mobius:cad-changed", "attach", &[json!(part), json!(name), json!(mobius_workspace::photos::base64_encode(bytes))]);
        work(&crate::apps::cad::Cad { cad: &self.cad, attach: &attach })
    }

    pub(super) fn play_app(&self) -> crate::apps::play::Play<'_> {
        crate::apps::play::Play { games: &self.play, covers: self.data_dir.join("play-covers"), emit: &self.emit }
    }

    pub(super) fn circuits_app(&self) -> crate::apps::circuits::Circuits<'_> {
        crate::apps::circuits::Circuits { circuits: &self.circuits, cad: &self.cad, workspace: &self.workspace, emit: &self.emit }
    }

    /// Show a list, a day, a mail conversation, a page of Notes or a document beside the person's work: the window brings the piece up, for the
    /// conversation it is open on only (background work never brings pieces).
    pub(super) fn show(&self, tool: &str, args: &Value, conversation: &str) -> Result<String, String> {
        let arg = |k: &str| args.get(k).and_then(Value::as_str).map(str::trim).unwrap_or("");
        if tool == crate::assistant::show::POINT {
            let what: String = arg("what").chars().take(80).collect();
            if what.is_empty() {
                return Err("Say what to point at: its name as it shows on the screen.".into());
            }
            let label: String = arg("label").chars().take(60).collect();
            (self.emit)("mobius:show-point", json!({ "conversation": conversation, "what": what, "label": label }));
            return Ok(format!("Pointing at \"{what}\" on the screen for a few seconds, if it is showing."));
        }
        let (piece, said) = match tool {
            crate::assistant::show::LIST => {
                let list = arg("list");
                let lists = self.tasks.lists()?;
                let name = lists.as_array().into_iter().flatten().filter_map(|l| l["name"].as_str()).find(|n| n.eq_ignore_ascii_case(list)).ok_or_else(|| format!("There is no list called {list}. tasks.list gives their names."))?.to_owned();
                (json!({ "kind": "tasks.list", "item": name }), format!("Showing {name} beside the person's work."))
            }
            crate::assistant::show::DAY => {
                let day = crate::assistant::show::day(arg("date")).ok_or("date must be \"today\" or a day written YYYY-MM-DD")?;
                (json!({ "kind": "calendar.day", "item": day }), format!("Showing {day} beside the person's work."))
            }
            crate::assistant::show::NOTE => {
                let path = crate::assistant::show::note_path(arg("path")).ok_or("path must be a page of Notes, as notes.search gives it: notes/<notebook>/<page>.md")?;
                let page = self.notes.read(&path).map_err(|_| format!("There is no page at notes/{path}. notes.search gives their paths."))?;
                let title = crate::assistant::show::note_title(&path, page["content"].as_str().unwrap_or(""));
                (json!({ "kind": "notes.page", "item": path, "title": title }), format!("Showing the page \"{title}\" beside the person's work."))
            }
            crate::assistant::show::DOC => {
                let path = crate::assistant::show::doc_path(arg("path")).ok_or("path must be a document of Docs: docs/<folder>/<document>.md")?;
                let doc = self.docs.read(&path).map_err(|_| format!("There is no document at docs/{path}. files.list on docs/ gives their paths."))?;
                let title = crate::assistant::show::note_title(&path, doc["content"].as_str().unwrap_or(""));
                (json!({ "kind": "docs.page", "item": path, "title": title }), format!("Showing the document \"{title}\" beside the person's work."))
            }
            _ => {
                let id = arg("id");
                let message = self.mail.read(id, false)?;
                let subject = message["subject"].as_str().filter(|s| !s.is_empty()).unwrap_or("(no subject)").to_owned();
                (json!({ "kind": "mail.thread", "item": id, "title": subject }), format!("Showing the conversation \"{subject}\" beside the person's work."))
            }
        };
        let mut event = piece;
        event["conversation"] = json!(conversation);
        (self.emit)("mobius:show-piece", event);
        Ok(said)
    }

    pub(super) fn register_tools(&self) {
        for tool in host_tools() {
            let _ = self.core.call("tools.register_external", for_the_core(tool), Duration::from_secs(5));
        }
        self.mcp.begin(self.data_dir.join("mcp.json"), self.core.clone());
        // The search over everything the person wrote is built now, in the background, so the first question does not
        // wait for it (a search that comes meanwhile waits for this one instead of reading every file again).
        let index = self.workspace.index();
        let _ = std::thread::Builder::new().name("mobius-index".into()).spawn(move || {
            if let Err(e) = index.refresh() { eprintln!("[mobius] the search index could not be built: {e}"); }
        });
    }

    /// Mobius reading or changing its own settings for the person (settings_tools.rs: only the safe ones).
    pub(super) fn settings_tool(&self, tool: &str, args: &Value) -> Result<String, String> {
        use crate::assistant::settings_tools::{Kept, READ, changed, read, split, voice};
        let (looks, prefs) = (lock(&self.appearance).get(), lock(&self.preferences).get());
        if tool == READ {
            return Ok(read(&looks, &prefs));
        }
        let mut args = args.clone();
        let said = voice(&mut args, &prefs, self.device_voice.ready(crate::sound::voice_local::NANO_MODEL))?;
        let wanted = split(&args)?;
        let mut done = Vec::new();
        let mut refused = Vec::new();
        for (kept, store, name, before, change) in [(Kept::Appearance, &self.appearance, "appearance", &looks, wanted.appearance), (Kept::Preferences, &self.preferences, "preferences", &prefs, wanted.preferences)] {
            if change.is_empty() {
                continue;
            }
            let after = self.change(store, name, &Value::Object(change.clone()));
            // The store refuses a whole change when one value does not fit.
            if change.iter().any(|(field, value)| after[field] != *value) {
                refused.extend(change.keys().cloned());
            } else {
                done.extend(changed(kept, before, &after));
            }
        }
        if !done.is_empty() {
            (self.emit)("mobius:settings-changed-by-mobius", json!(done));
        }
        if !refused.is_empty() {
            return Err(format!("Not changed, a value does not fit: {}. settings.read says what each can be.{}", refused.join(", "), if done.is_empty() { String::new() } else { format!(" Changed: {}", json!(done)) }));
        }
        Ok(if done.is_empty() { "It was already set that way.".into() } else { format!("Changed: {}. {said}{}The person can undo it.", json!(done), if said.is_empty() { "" } else { " " }) })
    }
}
