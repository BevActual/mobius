//! Calls from the window about the Browser's settings, history and bookmarks, and Reader.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn browser_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match (namespace, method) {
            ("history", "get") => {
                let query: String = arg(0).as_str().unwrap_or("").chars().take(200).collect();
                let h = lock(&self.history);
                let rows = if query.trim().is_empty() { h.list(200) } else { h.search(&query, 200) };
                Ok(json!({ "enabled": h.enabled(), "entries": rows.iter().map(|e| e.to_json()).collect::<Vec<_>>() }))
            }
            ("history", "remove") => Ok(self.with_url(arg(0), |url| lock(&self.history).remove(url), "history-changed")),
            ("history", "clear") => {
                lock(&self.history).clear();
                (self.emit)("mobius:history-changed", Value::Null);
                Ok(Value::Null)
            }
            ("history", "setEnabled") => {
                if let Some(on) = arg(0).as_bool() {
                    lock(&self.history).set_enabled(on);
                    (self.emit)("mobius:history-changed", Value::Null);
                }
                Ok(Value::Null)
            }
            ("sitePermissions", "waiting") => Ok(Value::Array(lock(&self.site_permissions).waiting().iter().map(crate::apps::browser::site_permissions::Asked::to_json).collect())),
            ("sitePermissions", "answer") => {
                let id = arg(0).as_u64().ok_or_else(|| BridgeError::Invalid("which request?".into()))?;
                let answered = lock(&self.site_permissions).answer(id, arg(1).as_bool().unwrap_or(false), arg(2).as_bool().unwrap_or(false));
                self.site_permissions_changed();
                Ok(json!(answered))
            }
            ("sitePermissions", "pageMenu") => Ok(lock(&self.page_menus).to_json()),
            ("sitePermissions", "answerMenu") => {
                let id = arg(0).as_u64().ok_or_else(|| BridgeError::Invalid("which menu?".into()))?;
                let command = arg(1).as_i64().and_then(|c| i32::try_from(c).ok());
                let answered = lock(&self.page_menus).answer(id, command);
                self.page_menu_changed();
                Ok(json!(answered))
            }
            ("sitePermissions", "pageAsks") => Ok(Value::Array(lock(&self.page_asks).waiting().iter().map(crate::apps::browser::page_asks::Asked::to_json).collect())),
            ("sitePermissions", "answerPage") => {
                let id = arg(0).as_u64().ok_or_else(|| BridgeError::Invalid("which ask?".into()))?;
                let text = |v: &Value| v.as_str().unwrap_or("").to_owned();
                let reply = crate::apps::browser::page_asks::Reply { ok: arg(1).as_bool().unwrap_or(false), text: text(&arg(2)["text"]), user: text(&arg(2)["user"]), password: text(&arg(2)["password"]) };
                let answered = lock(&self.page_asks).answer(id, reply, arg(2)["quiet"].as_bool().unwrap_or(false));
                self.page_asks_changed();
                Ok(json!(answered))
            }
            ("browserSettings", "get") => Ok(json!(*lock(&self.browser_settings))),
            ("browserSettings", "set") => {
                self.change_browser_settings(|s| s.patched(&arg(0))).map_err(BridgeError::Invalid)
            }
            // Ads and trackers on the page a tab shows, and allowing or blocking them on its site.
            ("browserSettings", "blocking") => Ok(self.blocking_on(arg(0).as_str().unwrap_or(""))),
            ("browserSettings", "blockHere") => Ok(self.block_here(arg(0).as_str().unwrap_or(""), arg(1).as_bool().unwrap_or(true))),
            // The folder downloads go to, from the system's folder picker (the end-to-end tests name theirs instead).
            ("browserSettings", "chooseFolder") => {
                let named = std::env::var_os("MOBIUS_TEST_DOWNLOAD_FOLDER").filter(|_| std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1")).map(PathBuf::from);
                Ok(match named.or_else(|| self.dialogs.get().and_then(|d| d.pick_folder())) {
                    Some(folder) => json!(folder.to_string_lossy()),
                    None => Value::Null,
                })
            }
            ("browserSettings", "clear") => {
                let what = crate::apps::browser::browser_settings::Clear::from_json(&arg(0));
                if what.history {
                    lock(&self.history).clear();
                    (self.emit)("mobius:history-changed", Value::Null);
                }
                if what.cookies || what.cache {
                    match self.browser_hooks.get() {
                        Some(hooks) => (hooks.clear)(what).map_err(BridgeError::Invalid)?,
                        None => return Err(BridgeError::NotAvailable("Pages are not shown by Chromium here.".into())),
                    }
                }
                Ok(Value::Bool(true))
            }
            ("sitePermissions", "list") => Ok(lock(&self.site_permissions).list()),
            ("sitePermissions", "forget") => {
                let forgot = lock(&self.site_permissions).forget(arg(0).as_str().unwrap_or(""));
                (self.emit)("mobius:site-permissions-kept", lock(&self.site_permissions).list());
                let had = forgot.is_some();
                self.take_back_grants(forgot.into_iter().collect());
                Ok(json!(had))
            }
            ("bookmarks", "get") => {
                let query: String = arg(0).as_str().unwrap_or("").chars().take(200).collect();
                let b = lock(&self.bookmarks);
                let rows = if query.trim().is_empty() { b.list(mobius_store::bookmarks::MAX_BOOKMARKS) } else { b.search(&query, 500) };
                Ok(Value::Array(rows.iter().map(|e| e.to_json()).collect()))
            }
            // The bookmarks manager and the bookmarks bar: folders, a page's place and name.
            ("bookmarks", "folders") => Ok(json!(lock(&self.bookmarks).folders())),
            ("bookmarks", "place") => {
                let (url, folder) = (arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or(""));
                let placed = lock(&self.bookmarks).place(url, folder, arg(2).as_str());
                (self.emit)("mobius:bookmarks-changed", Value::Null);
                Ok(json!(placed))
            }
            ("bookmarks", "rename") => {
                let renamed = lock(&self.bookmarks).rename(arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or(""));
                (self.emit)("mobius:bookmarks-changed", Value::Null);
                Ok(json!(renamed))
            }
            ("bookmarks", "renameFolder") => {
                let moved = lock(&self.bookmarks).rename_folder(arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or(""));
                (self.emit)("mobius:bookmarks-changed", Value::Null);
                Ok(json!(moved))
            }
            ("bookmarks", "removeFolder") => {
                let gone = lock(&self.bookmarks).remove_folder(arg(0).as_str().unwrap_or(""));
                (self.emit)("mobius:bookmarks-changed", Value::Null);
                Ok(json!(gone))
            }
            ("bookmarks", "remove") => Ok(self.with_url(arg(0), |url| lock(&self.bookmarks).remove(url), "bookmarks-changed")),
            // Settings > Browser > Bring over: bookmarks and history from Chrome, Edge or Brave on this computer.
            ("browserImport", "sources") => Ok(crate::apps::browser::browser_import::sources_json()),
            ("browserImport", "run") => Ok(self.import_from_browser(arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or(""), arg(2))),

            // Reader keeps pages the person chose to read later; fetching one is their request, not the agent's.
            ("reading", "fetch") => Ok(crate::assistant::web::fetch_article(arg(0).as_str().unwrap_or("")).unwrap_or_else(|e| json!({ "ok": false, "message": e }))),
            // Reader's feeds (RSS, Atom, newsletters): one JSON file beside the lists, `reading/feeds.json`, read and
            // written whole by the window. At the folder's top, outside every list, so never listed as an article; not hidden, so it syncs.
            ("reading", "feeds") => Ok(json!({ "text": std::fs::read_to_string(self.data_dir.join("workspace").join("reading").join("feeds.json")).unwrap_or_default() })),
            ("reading", "setFeeds") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) if text.len() > 4_000_000 => json!({ "ok": false, "message": "too many feeds to keep" }),
                Some(text) if serde_json::from_str::<Value>(text).is_ok_and(|v| v.is_object()) => {
                    let dir = self.data_dir.join("workspace").join("reading");
                    let tmp = dir.join(".feeds.json.part");
                    match std::fs::create_dir_all(&dir).and_then(|()| std::fs::write(&tmp, text)).and_then(|()| std::fs::rename(&tmp, dir.join("feeds.json"))) {
                        Ok(()) => json!({ "ok": true }),
                        Err(e) => json!({ "ok": false, "message": e.to_string() }),
                    }
                }
                _ => json!({ "ok": false, "message": "the feeds must be a JSON object" }),
            }),
            // The feeds as OPML (the list every feed reader brings in), saved in Exports for another reader.
            ("reading", "exportFeeds") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) if text.len() <= 4_000_000 && text.trim_start().starts_with("<?xml") && text.contains("<opml") => match save_export(&self.data_dir.join("workspace"), "Feeds", "opml", text.as_bytes()) {
                    Ok(path) => json!({ "ok": true, "path": path }),
                    Err(e) => json!({ "ok": false, "message": e }),
                },
                _ => json!({ "ok": false, "message": "that is not an OPML list" }),
            }),
            ("reading", _) => Ok(self.notes_call(&self.reading, "mobius:reading-changed", method, args)),
            ("bookmarks", "toggle") => Ok(self.toggle_bookmark()),
            _ => not_listed(namespace, method),
        }
    }
}
