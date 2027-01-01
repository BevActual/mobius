//! Calls from the window about the window itself, what the person set, and what was used.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn window_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match (namespace, method) {
            ("core", "getStatus") => Ok(json!(self.core.status().word())),
            ("window", "quickEntryActive") => Ok(json!(lock(&self.quick).as_ref().is_some_and(QuickEntry::active))),
            ("window", "launcherKeyActive") => Ok(json!(lock(&self.launcher_key).as_ref().is_some_and(QuickEntry::active))),
            ("app", "about") => Ok(self.about()),
            // The computer's regional format ("en-GB"), which dates and times follow; the web view only knows its language.
            ("app", "locale") => Ok(system_locale().map_or(Value::Null, Value::String)),
            ("app", "openDataFolder") => {
                if let Some(d) = self.dialogs.get() {
                    d.open_path(&self.data_dir);
                }
                Ok(Value::Null)
            }
            ("app", "removeData") => Ok(self.remove_data()),
            ("window", _) => Ok(Value::Null),
            ("appearance", "get") => Ok(lock(&self.appearance).get()),
            ("appearance", "set") => Ok(self.change(&self.appearance, "appearance", arg(0))),
            ("preferences", "get") => Ok(lock(&self.preferences).get()),
            ("preferences", "set") => Ok(self.change(&self.preferences, "preferences", arg(0))),
            // A backup of the settings (Settings > Advanced), saved in Exports. Only a Mobius settings file is written: a
            // JSON object that says what it is, under 1 MB. It never holds keys or passwords (those stay in the keychain).
            ("preferences", "saveBackup") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(text), name) if text.len() <= 1_000_000 && serde_json::from_str::<Value>(text).ok().is_some_and(|v| v.get("format").and_then(Value::as_str) == Some("mobius-settings")) => {
                    match save_export(&self.data_dir.join("workspace"), name.unwrap_or("Mobius settings"), "json", text.as_bytes()) {
                        Ok(path) => json!({ "ok": true, "path": path }),
                        Err(e) => json!({ "ok": false, "message": e }),
                    }
                }
                _ => json!({ "ok": false, "message": "that is not a Mobius settings file" }),
            }),

            // What an app has to say (a task's time, an event's alert, new mail): told by the system while Mobius is in the
            // background, as the person chose for that app, and not in quiet hours; the window shows its own pill while it has the focus.
            ("notices", "remind") => {
                let words = |i: usize, most: usize| arg(i).as_str().unwrap_or("").trim().chars().take(most).collect::<String>();
                let (title, body) = (words(0, 120), words(1, 200));
                if title.is_empty() {
                    return Ok(failed("a reminder needs words"));
                }
                if self.focused() {
                    return Ok(json!({ "ok": true, "shown": false }));
                }
                let app = arg(2).as_str().unwrap_or("calendar").to_owned();
                Ok(json!({ "ok": true, "shown": self.tell_for(&app, title, body, arg(3).as_object().map(|o| Value::Object(o.clone()))) }))
            }
            ("share", "status") => Ok(self.mcp_server.status()),
            ("share", "token") => Ok(self.mcp_server.reveal_token().map_or(Value::Null, Value::String)),
            ("share", "renewToken") => Ok(self.mcp_server.renew_token()),
            ("share", "set") => {
                let v = arg(0);
                let flag = |k: &str| v.get(k).and_then(Value::as_bool);
                let port = match v.get("port") {
                    None | Some(Value::Null) => None,
                    Some(p) => match p.as_u64().and_then(|p| u16::try_from(p).ok()) {
                        Some(p) => Some(p),
                        None => return Ok(failed("Use a port from 1024 to 65535.")),
                    },
                };
                Ok(self.mcp_server.set(flag("enabled"), flag("allowChanges"), port))
            }
            ("usage", "query") => {
                let range = arg(0);
                let day = |k: &str| range.get(k).and_then(Value::as_str).filter(|d| crate::model::usage::is_day(d)).map(str::to_owned);
                let (Some(from), Some(to)) = (day("from"), day("to")) else { return Ok(failed("Give the days as YYYY-MM-DD.")) };
                if self.fetch_prices && self.prices.stale() {
                    let (prices, emit) = (Arc::clone(&self.prices), self.emit.clone());
                    std::thread::spawn(move || {
                        if prices.refresh() {
                            emit("mobius:usage-changed", json!({}));
                        }
                    });
                }
                Ok(self.usage.query(&from, &to, &self.prices.prices()))
            }
            ("usage", "month") => {
                self.look_at_month();
                Ok(self.month())
            },
            ("usage", "exportCsv") => {
                let today = chrono::Local::now().format("%Y-%m-%d").to_string();
                Ok(match crate::model::usage::export_csv(&self.data_dir.join("workspace"), arg(0).as_str().unwrap_or(""), &today) {
                    Ok(path) => json!({ "ok": true, "path": path }),
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            ("usage", "clear") => {
                self.usage.clear();
                self.look_at_month();
                (self.emit)("mobius:usage-changed", json!({}));
                Ok(ok(json!({})))
            }
            ("surface", "setBounds") => {
                if let Some(b) = self.browser.get() {
                    b.set_bounds(parse_bounds(arg(0)));
                }
                Ok(Value::Null)
            }
            // Peek: where the card over the pages is.
            ("surface", "setPeekBounds") => {
                if let Some(b) = self.browser.get() {
                    b.set_peek_bounds(parse_bounds(arg(0)));
                }
                Ok(Value::Null)
            }
            // Split view: where the page beside goes.
            ("surface", "setBesideBounds") => {
                if let Some(b) = self.browser.get() {
                    b.set_beside_bounds(parse_bounds(arg(0)));
                }
                Ok(Value::Null)
            }
            ("context", "page") => Ok(self.context_page()),
            ("context", "file") => Ok(self.context_file()),
            ("context", "selection") => Ok(self.context_selection()),
            _ => not_listed(namespace, method),
        }
    }
}
