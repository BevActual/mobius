//! Code and the terminal.
use super::*;

impl Bridge {
    /// The Code app: projects in `code/`, their files, and the person's test command for each.
    /// Code projects changed by other apps (another editor, git, a script) show in Code: an open file with nothing
    /// typed reads again. Watched once the Code folder exists (at start, or once Code is first used).
    pub(super) fn watch_code(&self) {
        let mut watching = lock(&self.code_watcher);
        let root = self.data_dir.join("workspace").join("code");
        if watching.is_some() || !root.is_dir() {
            return;
        }
        let emit = self.emit.clone();
        *watching = crate::apps::code::code_watch::watch(&root, Arc::new(move |project: &str, path: Option<&str>| {
            emit("mobius:code-changed", json!({ "project": project, "path": path, "by": "another app" }));
        }));
    }

    /// Linked Code folders are watched as they are linked and stop being watched when taken off the list.
    pub(super) fn watch_linked_code(&self) {
        let linked = self.code.linked();
        let mut watching = lock(&self.code_linked_watchers);
        watching.retain(|name, (folder, _)| linked.iter().any(|(n, f)| n == name && f == folder));
        for (name, folder) in linked {
            if watching.contains_key(&name) {
                continue;
            }
            let emit = self.emit.clone();
            let watch = crate::apps::code::code_watch::watch_project(&folder, &name, Arc::new(move |project: &str, path: Option<&str>| {
                emit("mobius:code-changed", json!({ "project": project, "path": path, "by": "another app" }));
            }));
            watching.insert(name, (folder, watch));
        }
    }

    /// A folder the person chose in the system's dialog (tests name theirs).
    fn chosen_folder(&self) -> Option<PathBuf> {
        std::env::var_os("MOBIUS_TEST_CODE_FOLDER").map(PathBuf::from).or_else(|| self.dialogs.get().and_then(|d| d.pick_folder()))
    }

    pub(super) fn code_call(&self, method: &str, args: &[Value]) -> Value {
        self.watch_code();
        self.watch_linked_code();
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let code = &self.code;
        let need = || "a project and a file are needed".to_owned();
        // Local history (code_history.rs): what a file held before its first save here is kept first.
        let history = self.data_dir.join("code-history");
        if let ("save", Some(p), Some(f)) = (method, text(0), text(1))
            && let Ok(dir) = code.project_dir(p)
            && mobius_workspace::checkpoints::is_inner_path(f)
        {
            crate::apps::code::code_history::before_save(&history, p, f, &dir.join(f));
        }
        let result = match method {
            "projects" => code.projects(),
            "createProject" => text(0).ok_or_else(|| "a name is needed".to_owned()).and_then(|n| code.create_project(n)),
            // A folder elsewhere on the computer, opened where it is. Only the system's folder dialog names it, so
            // nothing the window or the agent writes can open a folder (tests name theirs in MOBIUS_TEST_CODE_FOLDER).
            "openFolder" => {
                match self.chosen_folder() {
                    Some(folder) => code.link_folder(&folder).map(|mut v| {
                        v["ok"] = json!(true);
                        v
                    }),
                    None => Ok(json!({ "ok": false, "cancelled": true })),
                }
            }
            // Where the folder of a project that is gone from its place is now, and what was typed in it kept elsewhere:
            // each names its place in the same dialog.
            "folderIsAt" => match (text(0), self.chosen_folder()) {
                (Some(p), Some(folder)) => code.is_at(p, &folder, text(1)).map(|name| json!({ "ok": true, "name": name })),
                (Some(_), None) => Ok(json!({ "ok": false, "cancelled": true })),
                _ => Err(need()),
            },
            "saveCopies" => match (text(0), args.get(1).and_then(Value::as_array)) {
                (Some(p), Some(files)) => match self.chosen_folder() {
                    Some(folder) => {
                        let files: Vec<(String, String)> = files.iter().filter_map(|f| Some((f["path"].as_str()?.to_owned(), f["text"].as_str()?.to_owned()))).collect();
                        mobius_workspace::code_found::save_copies(p, &folder, &files).map(|at| mobius_workspace::code_found::copied(&at, files.len()))
                    }
                    None => Ok(json!({ "ok": false, "cancelled": true })),
                },
                _ => Err(need()),
            },
            // Off the list of projects; the folder and its files stay where they are.
            "forgetFolder" => text(0).ok_or_else(need).and_then(|p| code.unlink(p)),
            // A repository copied from its address into a new project (the system's git, with the person's own
            // sign-in for it).
            "clone" => text(0).ok_or_else(|| "the repository's address is needed".to_owned()).and_then(|url| crate::apps::code::code_git::clone(url, code.root(), text(1))),
            // A remote project's note of where it lives (code_remote.rs) is Mobius's, not one of its files.
            "tree" => text(0).ok_or_else(need).and_then(|p| code.tree(p)).map(|mut t| {
                if let Some(list) = t["entries"].as_array_mut() {
                    list.retain(|e| e["path"].as_str() != Some(crate::apps::code::code_remote::MARKER));
                }
                t
            }),
            "read" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.read(p, f),
                _ => Err(need()),
            },
            "save" => match (text(0), text(1), text(2), args.get(3).unwrap_or(&Value::Null)) {
                (Some(p), Some(f), Some(t), base @ (Value::Null | Value::Number(_))) => code.save(p, f, t, base.as_u64()),
                _ => Err("that cannot be saved".to_owned()),
            },
            // Remote folders (see code_remote.rs): one copied here as a project, copied again on Pull, and where it is.
            "remoteOpen" => match (text(0), text(1), text(2), text(3)) {
                (Some(name), Some(kind), Some(target), Some(path)) => crate::apps::code::code_remote::remote_of(kind, target, path).and_then(|r| {
                    let name = name.trim();
                    if !mobius_workspace::code::project_ok(name) {
                        return Err("a project name is one folder name".to_owned());
                    }
                    let dir = code.root().join(name);
                    if dir.exists() {
                        return Err(format!("there is a project called {name} already"));
                    }
                    crate::apps::code::code_remote::pull(&r, &dir).inspect_err(|_| { let _ = std::fs::remove_dir_all(&dir); })?;
                    Ok(json!({ "ok": true, "name": name, "remote": r.label() }))
                }),
                _ => Err("a name, a kind, a host and a folder are needed".to_owned()),
            },
            "remotePull" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).and_then(|dir| match crate::apps::code::code_remote::find(&dir) {
                Some((r, root, _)) => crate::apps::code::code_remote::pull(&r, &root).map(|()| json!({ "ok": true, "project": text(0) })),
                None => Err("this project is not a remote folder".to_owned()),
            }),
            "remoteInfo" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).map(|dir| match crate::apps::code::code_remote::find(&dir) {
                Some((r, _, _)) => json!({ "remote": r.to_json(), "label": r.label() }),
                None => json!({ "remote": null }),
            }),
            "createFile" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.create_file(p, f),
                _ => Err(need()),
            },
            "removeFile" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.remove_file(p, f),
                _ => Err(need()),
            },
            "testCommand" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p).map(|dir| json!({ "command": self.code_tests.get(p), "suggested": crate::apps::code::code_tests::suggested_command(&dir) }))),
            "setTestCommand" => match (text(0), text(1)) {
                (Some(p), Some(c)) => code.project_dir(p).and_then(|_| self.code_tests.set(p, c)).map(|()| json!({ "ok": true })),
                _ => Err("a project and a command are needed".to_owned()),
            },
            // The project's folder served on this computer, for its preview in the Browser beside Code.
            // Its pages report their errors and the element the person picks as `mobius:code-preview`.
            "preview" => text(0).ok_or_else(need).and_then(|p| self.serve_preview(p)).map(|url| json!({ "url": url })),
            "stopPreview" => text(0).ok_or_else(need).map(|p| { self.code_previews.stop(p); json!({ "ok": true }) }),
            // Tells the preview's open pages to reload, or to let the person pick an element (or stop).
            "previewSay" => match (text(0), text(1).and_then(crate::apps::code::code_preview::Say::parse)) {
                (Some(p), Some(what)) => self.code_previews.say(p, what).map(|pages| json!({ "ok": true, "pages": pages })).ok_or_else(|| "the preview is not running".to_owned()),
                _ => Err("a project and reload, pick or stopPick are needed".to_owned()),
            },
            "git" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).map(|dir| crate::apps::code::code_git::status(&dir)),
            "gitBase" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.project_dir(p).map(|dir| crate::apps::code::code_git::head_text(&dir, f)),
                _ => Err(need()),
            },
            "gitDiff" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).map(|dir| crate::apps::code::code_git::diff(&dir, 20_000)),
            "commit" => match (text(0), text(1)) {
                // Amending adds to the last commit instead, keeping its message when none is given.
                (Some(p), Some(m)) => code.project_dir(p).and_then(|dir| if args.get(2).and_then(Value::as_bool).unwrap_or(false) { crate::apps::code::code_git::amend(&dir, m) } else { crate::apps::code::code_git::commit(&dir, m) }),
                _ => Err("a project and a message are needed".to_owned()),
            },
            // A file's changes one by one, and staging or unstaging some of them.
            "parts" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.project_dir(p).and_then(|dir| crate::apps::code::code_git::parts(&dir, f)),
                _ => Err(need()),
            },
            "stageParts" => match (text(0), text(1), args.get(2).and_then(Value::as_array)) {
                (Some(p), Some(f), Some(ids)) => {
                    let ids: Vec<&str> = ids.iter().filter_map(Value::as_str).collect();
                    code.project_dir(p).and_then(|dir| crate::apps::code::code_git::stage_parts(&dir, f, &ids, args.get(3).and_then(Value::as_bool).unwrap_or(true)))
                }
                _ => Err(need()),
            },
            // A rebase, cherry-pick or revert started; it changes files as a merge does.
            "gitBegin" => match (text(0), text(1), text(2)) {
                (Some(p), Some(kind), Some(target)) => code.project_dir(p).and_then(|dir| crate::apps::code::code_git::begin(&dir, kind, target)).inspect(|_| {
                    (self.emit)("mobius:code-changed", json!({ "project": p, "path": null, "by": "person" }));
                }),
                _ => Err(need()),
            },
            "push" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).and_then(|dir| crate::apps::code::code_git::push(&dir)),
            "fetch" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).and_then(|dir| crate::apps::code::code_git::fetch(&dir)),
            // Search by what the code does (code_index.rs): the best passages for words.
            "find" => match (text(0), text(1)) {
                (Some(p), Some(q)) => code.project_dir(p).and_then(|dir| crate::apps::code::code_index::CodeIndex::shared().find(&dir, q, args.get(2).and_then(Value::as_u64).unwrap_or(20).clamp(1, 40) as usize)),
                _ => Err("a project and words to find are needed".to_owned()),
            },
            "stashes" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).and_then(|dir| crate::apps::code::code_git::stashes(&dir)),
            // Pull, stash and its way back change files on disk: every app reads them again.
            "pull" | "stash" | "unstash" | "dropStash" => text(0).ok_or_else(need).and_then(|p| {
                let dir = code.project_dir(p)?;
                let index = args.get(1).and_then(Value::as_u64).unwrap_or(0);
                let done = match method {
                    "pull" => crate::apps::code::code_git::pull(&dir),
                    "stash" => crate::apps::code::code_git::stash(&dir, text(1).unwrap_or("")),
                    "unstash" => crate::apps::code::code_git::unstash(&dir, index, args.get(2).and_then(Value::as_bool).unwrap_or(false)),
                    _ => crate::apps::code::code_git::drop_stash(&dir, index),
                };
                if done.is_ok() && method != "dropStash" {
                    (self.emit)("mobius:code-changed", json!({ "project": p, "path": null, "by": "person" }));
                }
                done
            }),
            "branches" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).and_then(|dir| crate::apps::code::code_git::branches(&dir)),
            // The person's own choices, from Code's Changes: switch or start a branch, put a file back. The files that
            // change are read again by every app, as for any change on disk.
            "switchBranch" => match (text(0), text(1)) {
                (Some(p), Some(name)) => code.project_dir(p).and_then(|dir| match text(3) {
                    // A new branch at a commit picked in History.
                    Some(id) => crate::apps::code::code_git::switch_new_at(&dir, name, id),
                    None => crate::apps::code::code_git::switch(&dir, name, args.get(2).and_then(Value::as_bool).unwrap_or(false)),
                }).inspect(|_| {
                    (self.emit)("mobius:code-changed", json!({ "project": p, "path": null, "by": "person" }));
                }),
                _ => Err("a project and a branch are needed".to_owned()),
            },
            "history" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).map(|dir| crate::apps::code::code_git::history(&dir, 300, text(1), text(2))),
            // Who last changed each line of a file, as it is typed now.
            "blame" => match (text(0), text(1), text(2)) {
                (Some(p), Some(f), Some(t)) => code.project_dir(p).and_then(|dir| crate::apps::code::code_git::blame(&dir, f, t)),
                _ => Err(need()),
            },
            "showCommit" => match (text(0), text(1)) {
                (Some(p), Some(id)) => code.project_dir(p).and_then(|dir| crate::apps::code::code_git::show(&dir, id)),
                _ => Err(need()),
            },
            // Search across the project's files (Code's Search panel), and Replace all in the files the person chose.
            "search" => match (text(0), args.get(1)) {
                (Some(p), Some(q)) => code.project_dir(p).and_then(|dir| crate::apps::code::code_search::search(&dir, &crate::apps::code::code_search::Query::from_args(q), 2000)),
                _ => Err(need()),
            },
            "replace" => match (text(0), args.get(1), text(2)) {
                (Some(p), Some(q), Some(with)) => {
                    let only: Option<Vec<String>> = args.get(3).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_owned).collect());
                    code.project_dir(p).and_then(|dir| crate::apps::code::code_search::replace(&dir, &crate::apps::code::code_search::Query::from_args(q), with, only.as_deref())).inspect(|_| {
                        (self.emit)("mobius:code-changed", json!({ "project": p, "path": null, "by": "person" }));
                    })
                }
                _ => Err(need()),
            },
            // A notebook's cell, run in its own kernel (see code_notebook.rs); Stop ends the kernel and a cell running.
            // Pull requests, through the person's own gh (code_github.rs). Answers are given as they are, failures too.
            "prList" => return text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).map_or_else(|e| json!({ "ok": false, "message": e }), |dir| crate::apps::code::code_github::list(&dir)),
            "prView" => return match (text(0).map(|p| code.project_dir(p)), text(1)) {
                (Some(Ok(dir)), Some(n)) => crate::apps::code::code_github::view(&dir, n),
                _ => json!({ "ok": false, "message": "Which pull request?" }),
            },
            "prCheckout" => {
                let out = match (text(0).map(|p| code.project_dir(p)), text(1)) {
                    (Some(Ok(dir)), Some(n)) => crate::apps::code::code_github::checkout(&dir, n),
                    _ => json!({ "ok": false, "message": "Which pull request?" }),
                };
                if out["ok"] == json!(true) {
                    (self.emit)("mobius:code-changed", json!({ "project": text(0), "by": "person" }));
                }
                return out;
            }
            // A code task's own worktree (launcher › Start a task, in Code): a branch and a folder beside the project, listed
            // as a project of its own, so the agent's changes there are checkpointed and kept like any other.
            "taskWorktree" => match (text(0), text(1)) {
                (Some(p), Some(words)) => code.project_dir(p).and_then(|dir| {
                    let slug = crate::apps::code::code_git::slug_of(words);
                    let mut name = format!("{p} task {slug}");
                    let mut n = 2;
                    while code.root().join(&name).exists() {
                        name = format!("{p} task {slug} {n}");
                        n += 1;
                    }
                    if !mobius_workspace::code::project_ok(&name) {
                        return Err("That task cannot be named as a folder.".to_owned());
                    }
                    let made = crate::apps::code::code_git::worktree_add(&dir, &code.root().join(&name), &slug)?;
                    Ok(json!({ "ok": true, "project": name, "branch": made["branch"] }))
                }),
                _ => Err("a project and the task are needed".to_owned()),
            },
            "removeWorktree" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).and_then(|dir| crate::apps::code::code_git::worktree_remove(&dir)),
            "prCreate" => return match (text(0).map(|p| code.project_dir(p)), text(1)) {
                (Some(Ok(dir)), Some(title)) => crate::apps::code::code_github::create(&dir, title, text(2).unwrap_or("")),
                _ => json!({ "ok": false, "message": "Which project?" }),
            },
            "prChecks" => return match text(0).map(|p| code.project_dir(p)) {
                Some(Ok(dir)) => crate::apps::code::code_github::checks(&dir),
                _ => json!({ "ok": false, "message": "Which project?" }),
            },
            "prComment" => return match (text(0).map(|p| code.project_dir(p)), text(1), text(2)) {
                (Some(Ok(dir)), Some(n), Some(body)) => crate::apps::code::code_github::comment(&dir, n, body, args.get(3).and_then(Value::as_u64)),
                _ => json!({ "ok": false, "message": "Which pull request?" }),
            },
            // The project's own tool servers (.vscode/mcp.json, .cursor/mcp.json, .mcp.json): what they would run, and
            // whether the person said yes to this file. They start only after that yes (code_mcp.rs).
            "projectServers" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).map(|dir| match crate::apps::code::code_mcp::read(&dir) {
                None => json!({ "ok": true, "servers": [] }),
                Some(found) => {
                    let trusted = crate::apps::code::code_mcp::trusted(&self.data_dir.join("code-mcp-trusted.json")).get(&*dir.to_string_lossy()) == Some(&found.fingerprint);
                    let status = self.mcp.status();
                    let running: Vec<String> = status["running"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(str::to_owned)).collect();
                    let failed = |n: &str| status["failed"].as_array().into_iter().flatten().find(|f| f["server"] == n).and_then(|f| f["error"].as_str().map(str::to_owned));
                    json!({
                        "ok": true,
                        "file": found.file,
                        "trusted": trusted,
                        "servers": found.servers.iter().map(|(name, c)| json!({ "name": name, "what": crate::apps::code::code_mcp::what(c), "running": running.contains(name), "error": failed(name) })).collect::<Vec<_>>(),
                        "skipped": found.skipped.iter().map(|(n, why)| json!({ "name": n, "why": why })).collect::<Vec<_>>(),
                    })
                }
            }),
            // Yes (start them, now and whenever the project opens while the file is the same) or no (stop them).
            "startProjectServers" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).and_then(|dir| {
                let found = crate::apps::code::code_mcp::read(&dir).ok_or_else(|| "This project lists no tool servers.".to_owned())?;
                crate::apps::code::code_mcp::trust(&self.data_dir.join("code-mcp-trusted.json"), &dir, Some(&found.fingerprint))?;
                let started: Vec<Value> = found.servers.iter().map(|(name, c)| match self.mcp.start_config(name, c, &self.core) {
                    Ok(()) => json!({ "name": name, "ok": true }),
                    Err(e) => json!({ "name": name, "ok": false, "error": e }),
                }).collect();
                Ok(json!({ "ok": true, "started": started }))
            }),
            "stopProjectServers" => text(0).ok_or_else(need).and_then(|p| code.project_dir(p)).map(|dir| {
                let _ = crate::apps::code::code_mcp::trust(&self.data_dir.join("code-mcp-trusted.json"), &dir, None);
                if let Some(found) = crate::apps::code::code_mcp::read(&dir) {
                    for name in found.servers.keys() {
                        self.mcp.stop_one(name, &self.core);
                    }
                }
                json!({ "ok": true })
            }),
            "readImage" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.read_image(p, f),
                _ => Err(need()),
            },
            "localHistory" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.project_dir(p).map(|_| crate::apps::code::code_history::list(&history, p, f)),
                _ => Err(need()),
            },
            "localVersion" => match (text(0), text(1), args.get(2).and_then(Value::as_u64)) {
                (Some(p), Some(f), Some(when)) => code.project_dir(p).and_then(|_| crate::apps::code::code_history::read(&history, p, f, when)),
                _ => Err(need()),
            },
            "notebookRun" => match (text(0), text(1), text(2)) {
                (Some(p), Some(f), Some(c)) => code.project_dir(p).map(|dir| self.notebooks.run(&dir, &format!("{p}/{f}"), c)),
                _ => Err(need()),
            },
            "notebookStop" => match (text(0), text(1)) {
                (Some(p), Some(f)) => Ok(self.notebooks.stop(&format!("{p}/{f}"))),
                _ => Err(need()),
            },
            // Debugging the project's program (see code_debug.rs); lines from 1, what happens comes as mobius:code-debug.
            "debugStart" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.project_dir(p).map(|dir| self.debugger.start(&dir, p, f, args.get(2).unwrap_or(&Value::Null), args.get(3).unwrap_or(&Value::Null))),
                _ => Err(need()),
            },
            // A program that is running already, by its debugger's port or its process id.
            "debugAttach" => match (text(0), text(1), args.get(2).and_then(Value::as_u64)) {
                (Some(p), Some(kind), Some(number)) => code.project_dir(p).map(|dir| self.debugger.attach(&dir, p, kind, number, args.get(3).unwrap_or(&Value::Null), args.get(4).unwrap_or(&Value::Null))),
                _ => Err(need()),
            },
            "debugErrors" => text(0).ok_or_else(need).map(|p| self.debugger.errors(p, args.get(1).unwrap_or(&Value::Null))),
            "debugBreakpoints" => match (text(0), text(1)) {
                (Some(p), Some(f)) => Ok(self.debugger.breakpoints(p, f, args.get(2).unwrap_or(&Value::Null))),
                _ => Err(need()),
            },
            "debugStep" => match (text(0), text(1)) {
                (Some(p), Some(kind)) => Ok(self.debugger.step(p, kind)),
                _ => Err(need()),
            },
            "debugFrame" => match (text(0), args.get(1).and_then(Value::as_i64)) {
                (Some(p), Some(frame)) => Ok(self.debugger.frame(p, frame)),
                _ => Err(need()),
            },
            "debugVariables" => match (text(0), args.get(1).and_then(Value::as_i64)) {
                (Some(p), Some(reference)) => Ok(self.debugger.variables(p, reference)),
                _ => Err(need()),
            },
            "debugEvaluate" => match (text(0), text(1)) {
                (Some(p), Some(expression)) => Ok(self.debugger.evaluate(p, expression, args.get(2).and_then(Value::as_i64))),
                _ => Err(need()),
            },
            // The person's own language servers and debuggers (code_tools.rs), and the built-in ones as found here.
            "tools" => {
                let dir = text(0).and_then(|p| code.project_dir(p).ok()).map_or_else(|| self.data_dir.join("workspace"), |d| d);
                let mut overview = crate::apps::code::code_tools::overview(&dir, &self.code_tools);
                overview["extensions"] = self.code_extensions.overview();
                Ok(overview)
            }
            // Extensions from Open VSX: found, installed (only their snippets and file endings are taken), removed.
            "extSearch" => text(0).ok_or_else(need).and_then(|q| self.code_extensions.search(q)),
            "extInstall" => text(0).ok_or_else(need).and_then(|id| self.code_extensions.install(id)).map(|e| json!({ "ok": true, "id": e.id, "name": e.name })),
            "grammar" => text(0).ok_or_else(need).map(|file| self.code_extensions.grammar_for(file)),
            "extRemove" => text(0).ok_or_else(need).and_then(|id| self.code_extensions.remove(id)).map(|()| json!({ "ok": true })),
            "addTool" => args.first().ok_or_else(need).and_then(|t| self.code_tools.add(t)).map(|tool| {
                self.languages.tools_changed();
                json!({ "ok": true, "tool": tool })
            }),
            "removeTool" => match (text(0), text(1)) {
                (Some(kind), Some(name)) => self.code_tools.remove(kind, name).map(|()| {
                    self.languages.tools_changed();
                    json!({ "ok": true })
                }),
                _ => Err(need()),
            },
            "debugState" => text(0).ok_or_else(need).map(|p| self.debugger.state(p)),
            "debugStop" => text(0).ok_or_else(need).map(|p| self.debugger.stop(p)),
            // Merging a branch into the current one, and settling a merge (or rebase, cherry-pick) git is in the middle of.
            "merge" => match (text(0), text(1)) {
                (Some(p), Some(name)) => code.project_dir(p).and_then(|dir| crate::apps::code::code_git::merge(&dir, name)).inspect(|_| {
                    (self.emit)("mobius:code-changed", json!({ "project": p, "path": null, "by": "person" }));
                }),
                _ => Err("a project and a branch are needed".to_owned()),
            },
            "mergeFinish" | "mergeAbort" => text(0).ok_or_else(need).and_then(|p| {
                code.project_dir(p).and_then(|dir| if method == "mergeFinish" { crate::apps::code::code_git::finish(&dir) } else { crate::apps::code::code_git::abort(&dir) }).inspect(|_| {
                    (self.emit)("mobius:code-changed", json!({ "project": p, "path": null, "by": "person" }));
                })
            }),
            // Staging for the next commit (`stage`) or taking files out of it (`unstage`); the files stay as they are.
            "stage" | "unstage" => match (text(0), args.get(1).and_then(Value::as_array)) {
                (Some(p), Some(files)) => {
                    let files: Vec<&str> = files.iter().filter_map(Value::as_str).collect();
                    code.project_dir(p).and_then(|dir| crate::apps::code::code_git::stage(&dir, &files, method == "stage")).inspect(|_| {
                        (self.emit)("mobius:code-changed", json!({ "project": p, "path": null, "by": "person" }));
                    })
                }
                _ => Err(need()),
            },
            "discard" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.project_dir(p).and_then(|dir| crate::apps::code::code_git::discard(&dir, f)).inspect(|_| {
                    (self.emit)("mobius:code-changed", json!({ "project": p, "path": f, "by": "person" }));
                }),
                _ => Err(need()),
            },
            // The person's own command, typed in Code's console: theirs to run, so nothing asks.
            "runCommand" => match (text(0), text(1).map(str::trim).filter(|c| !c.is_empty() && c.len() <= 2000 && !c.contains(['\n', '\r', '\0']))) {
                (Some(p), Some(command)) => code.project_dir(p).map(|dir| {
                    let result = crate::apps::code::code_tests::run(&dir, command, crate::apps::code::code_tests::COMMAND_TIMEOUT);
                    (self.emit)("mobius:code-console", json!({ "project": p, "command": command, "result": result, "by": "person" }));
                    result
                }),
                _ => Err("a project and a one-line command are needed".to_owned()),
            },
            "processes" => text(0).ok_or_else(need).map(|p| self.processes.list(p)),
            "start" => match (text(0), text(1)) {
                (Some(p), Some(c)) => code.project_dir(p).and_then(|dir| self.processes.start(&dir, p, c, "person")),
                _ => Err("a project and a command are needed".to_owned()),
            },
            "stopProcess" => args.first().and_then(Value::as_u64).ok_or_else(|| "which one?".to_owned()).and_then(|i| self.processes.stop(i)),
            // Stop on the Tests panel: the run going in the project, with all it started.
            "stopTests" => text(0).ok_or_else(need).map(|p| json!({ "ok": true, "stopped": self.code_tests.stop(p) })),
            "runTests" => text(0).ok_or_else(need).and_then(|p| {
                let dir = code.project_dir(p)?;
                let command = self.code_tests.get(p).ok_or("Choose a test command first.")?;
                let mut ran = command.clone();
                // A Run button in the editor's margin narrows the person's command to one test with what it adds.
                if let Some(extra) = text(1).filter(|e| !e.trim().is_empty()) {
                    ran.push_str(&crate::apps::code::code_tests::narrowing(extra)?);
                }
                self.code_tests.fresh(None, Some(p));
                let stop = self.code_tests.started(p);
                let result = crate::apps::code::code_tests::run_until(&dir, &ran, crate::apps::code::code_tests::TIMEOUT, &stop);
                self.code_tests.ended(p, &stop);
                (self.emit)("mobius:code-tests", json!({ "project": p, "running": false, "result": result, "command": command, "ran": ran, "by": "person" }));
                Ok(result)
            }),
            // Language smarts: what a file holds now, and questions about a place in it (see code_lsp.rs).
            "lspSync" => match (text(0), text(1), text(2)) {
                (Some(p), Some(f), Some(t)) => code.project_dir(p).map(|dir| self.languages.sync(&dir, p, f, t, args.get(3).and_then(Value::as_bool).unwrap_or(false))),
                _ => Err(need()),
            },
            "lspClose" => match (text(0), text(1)) {
                (Some(p), Some(f)) => code.project_dir(p).map(|dir| self.languages.close(&dir, p, f)),
                _ => Err(need()),
            },
            "lspProblems" => text(0).ok_or_else(need).map(|p| self.languages.problems(p)),
            "lspStop" => text(0).ok_or_else(need).map(|p| {
                self.languages.stop_project(p);
                json!({ "ok": true })
            }),
            // Suggestions as you type, from the model running on this computer (see code_suggest.rs). MOBIUS_CODE_SUGGEST_URL
            // points them at another server (the tests' stand-in).
            "suggest" => match (text(0), text(1), text(2)) {
                (Some(f), Some(before), Some(after)) => {
                    let base = std::env::var("MOBIUS_CODE_SUGGEST_URL").ok().filter(|u| !u.trim().is_empty()).or_else(|| {
                        let status = self.models.get()?.status();
                        (status.pointer("/runtime/state").and_then(Value::as_str) == Some("ready")).then(|| status.pointer("/runtime/baseUrl").and_then(Value::as_str).map(str::to_owned)).flatten()
                    });
                    Ok(match base {
                        Some(url) if self.only_here.may_ask(&url, "that model").is_err() => json!({ "ok": false, "reason": "no-model", "message": mobius_agent::only_here::refusal("a model at another address") }),
                        Some(url) => crate::apps::code::code_suggest::suggest(&url, f, before, after),
                        None => json!({ "ok": false, "reason": "no-model", "message": "No model is running on this computer. Start a coder model, such as Qwen2.5-Coder, in Settings, Models." }),
                    })
                }
                _ => Err(need()),
            },
            "lspAsk" => match (text(0), text(1), text(2), args.get(3).and_then(Value::as_u64), args.get(4).and_then(Value::as_u64)) {
                (Some(p), Some(f), Some(kind), Some(line), Some(character)) => code.project_dir(p).map(|dir| named_places(code, kind, self.languages.ask(&dir, p, f, kind, (line, character), text(5)))),
                _ => Err(need()),
            },
            // A rename's changes to files other than the open one, made on disk as the person's own.
            "applyEdits" => match (text(0), args.get(1).and_then(Value::as_array)) {
                (Some(p), Some(files)) => {
                    let mut changed = vec![];
                    for file in files {
                        let (Some(f), Some(edits)) = (file.get("path").and_then(Value::as_str), file.get("edits").and_then(Value::as_array)) else { continue };
                        let Some(before) = code.read(p, f).ok().and_then(|r| r.get("text").and_then(Value::as_str).map(str::to_owned)) else { continue };
                        let after = crate::apps::code::code_lsp::apply_edits(&before, edits);
                        if after != before && code.save(p, f, &after, None).is_ok() {
                            (self.emit)("mobius:code-changed", json!({ "project": p, "path": f, "by": "person" }));
                            changed.push(f.to_owned());
                        }
                    }
                    Ok(json!({ "ok": true, "changed": changed }))
                }
                _ => Err("a project and changes are needed".to_owned()),
            },
            _ => return json!({ "ok": false, "message": "unknown" }),
        };
        if let ("save", Ok(_), Some(p), Some(f)) = (method, &result, text(0), text(1))
            && let Ok(dir) = code.project_dir(p)
        {
            crate::apps::code::code_history::after_save(&history, p, f, &dir.join(f));
        }
        // A remote project's files go to its remote as they are saved, made or removed here.
        let result = match (method, &result, text(0), text(1)) {
            ("save" | "createFile" | "removeFile", Ok(_), Some(p), Some(f)) => match code.project_dir(p).ok().and_then(|dir| crate::apps::code::code_remote::find(&dir).map(|(r, root, _)| (r, root))) {
                Some((r, root)) => {
                    let sent = if method == "removeFile" { crate::apps::code::code_remote::remove(&r, f) } else { crate::apps::code::code_remote::push(&r, &root, f) };
                    sent.map_err(|e| format!("Saved on this computer, but not on {}: {e}", r.label())).and(result)
                }
                None => result,
            },
            _ => result,
        };
        match result {
            Ok(value) => {
                if matches!(method, "createProject" | "save" | "createFile" | "removeFile" | "commit" | "push" | "remoteOpen" | "remotePull" | "openFolder" | "forgetFolder" | "folderIsAt" | "clone") {
                    (self.emit)("mobius:code-changed", json!({ "project": value.get("project").or_else(|| value.get("name")), "path": value.get("path"), "by": "person" }));
                }
                value
            }
            Err(message) => json!({ "ok": false, "conflict": message == "changed elsewhere", "gone": message == "that project is not there", "message": message }),
        }
    }

    /// The Terminal app: the person's commands in a folder of the workspace, one line at a time, ones that keep
    /// running, and real terminals (a shell on a pty). Nothing here is the agent's: it has no tool for this app.
    pub(super) fn terminal_call(&self, method: &str, args: &[Value]) -> Value {
        const KEY: &str = ":terminal";
        let text = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or("");
        let failed = |e: String| json!({ "ok": false, "message": e });
        let root = self.data_dir.join("workspace");
        let one_line = |c: &str| { let c = c.trim(); (!c.is_empty() && c.len() <= 2000 && !c.contains(['\n', '\r', '\0'])).then(|| c.to_owned()) };
        match method {
            "places" => json!(crate::apps::code::terminal::places(&root)),
            "complete" => crate::apps::code::terminal::complete(&root, text(0), text(1)).map(|names| json!({ "ok": true, "names": names })).unwrap_or_else(failed),
            "resolve" => crate::apps::code::terminal::resolve(&root, text(0), text(1)).map(|cwd| json!({ "ok": true, "cwd": cwd })).unwrap_or_else(failed),
            "run" => match (crate::apps::code::terminal::resolve(&root, text(0), ""), one_line(text(1))) {
                (Ok(cwd), Some(command)) => {
                    let mut result = crate::apps::code::code_tests::run(&crate::apps::code::terminal::dir(&root, &cwd), &command, crate::apps::code::code_tests::COMMAND_TIMEOUT);
                    result["cwd"] = json!(cwd);
                    result
                }
                (Err(e), _) => failed(e),
                (_, None) => failed("a command is one line".into()),
            },
            "start" => match (crate::apps::code::terminal::resolve(&root, text(0), ""), one_line(text(1))) {
                (Ok(cwd), Some(command)) => self.processes.start(&crate::apps::code::terminal::dir(&root, &cwd), KEY, &command, "person").unwrap_or_else(failed),
                (Err(e), _) => failed(e),
                (_, None) => failed("a command is one line".into()),
            },
            // A command typed at the prompt: run as a process of its own, so what it prints shows as it comes and it
            // can be stopped; it is not one of the commands that keep running.
            "begin" => match (crate::apps::code::terminal::resolve(&root, text(0), ""), one_line(text(1))) {
                (Ok(cwd), Some(command)) => self.processes.start(&crate::apps::code::terminal::dir(&root, &cwd), ":terminal-line", &command, "person").unwrap_or_else(failed),
                (Err(e), _) => failed(e),
                (_, None) => failed("a command is one line".into()),
            },
            "output" => args.first().and_then(Value::as_u64).map_or_else(|| failed("which one?".into()), |id| self.processes.output(id).unwrap_or_else(failed)),
            "processes" => self.processes.list(KEY),
            // Real terminals (terminal_pty.rs): a shell on a pty that the person types into. What they print comes as
            // `mobius:terminal-output` events and their ending as `mobius:terminal-exit`. The agent has no way in.
            "shells" => json!(crate::apps::code::terminal_pty::shells()),
            "open" => match crate::apps::code::terminal::resolve(&root, text(0), "") {
                Ok(cwd) => {
                    let size = |i: usize, or: u64| args.get(i).and_then(Value::as_u64).unwrap_or(or);
                    self.terminals.open(&crate::apps::code::terminal::dir(&root, &cwd), &cwd, text(1), size(2, 80), size(3, 24)).unwrap_or_else(failed)
                }
                Err(e) => failed(e),
            },
            "write" => args.first().and_then(Value::as_u64).map_or_else(|| failed("which one?".into()), |id| self.terminals.write(id, text(1)).unwrap_or_else(failed)),
            "resize" => args.first().and_then(Value::as_u64).map_or_else(
                || failed("which one?".into()),
                |id| self.terminals.resize(id, args.get(1).and_then(Value::as_u64).unwrap_or(80), args.get(2).and_then(Value::as_u64).unwrap_or(24)).unwrap_or_else(failed),
            ),
            "read" => args.first().and_then(Value::as_u64).map_or_else(|| failed("which one?".into()), |id| self.terminals.read(id).unwrap_or_else(failed)),
            "sessions" => self.terminals.list(),
            "close" => args.first().and_then(Value::as_u64).map_or_else(|| failed("which one?".into()), |id| self.terminals.close(id).unwrap_or_else(failed)),
            "stop" => args.first().and_then(Value::as_u64).map_or_else(|| failed("which one?".into()), |id| self.processes.stop(id).unwrap_or_else(failed)),
            _ => failed("unknown call".into()),
        }
    }
}
