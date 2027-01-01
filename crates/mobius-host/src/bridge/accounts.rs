//! Signing in to the services Mobius works with, and the calls about those accounts.
use super::*;

impl Bridge {
    /// Sign in once per task: after Mobius opened or used a page, whether the page now asks for a password on
    /// a site this conversation has no sign-in for. If so the window is told, so it can ask the person (Sign in / Not
    /// now), and the site is returned.
    pub(super) fn sign_in_needed(&self, browser: &mobius_browser::tabs::Browser, tool: &str, conversation: &str) -> Option<String> {
        if conversation.is_empty() || !(tool == "browser.open" || mobius_browser::tools::ACTING.contains(&tool)) {
            return None;
        }
        let tab = browser.active_id()?;
        let url = browser.list().into_iter().find(|t| t.0 == tab).map(|t| t.1)?;
        let asks = browser.eval(&tab, "!!document.querySelector('input[type=password]')").ok()?.as_bool() == Some(true);
        if !asks {
            return None;
        }
        let answer = self.core.call("signins.has", json!({ "conversation": conversation, "site": url }), Duration::from_secs(5)).ok()?;
        if answer["signedIn"] == true {
            return None;
        }
        let site = answer["site"].as_str()?.to_owned();
        (self.emit)("mobius:signin-needed", json!({ "conversation": conversation, "site": site, "tab": tab }));
        Some(site)
    }

    /// The window's side of sign-ins: what the task is signed in to, the person signing in, and Sign out now.
    pub(super) fn signins_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or("");
        let rpc = match method {
            "list" => "signins.list",
            "signedIn" => "signins.add",
            "signOut" => "signins.sign_out",
            _ => return json!({ "ok": false, "error": "unknown call" }),
        };
        let params = if method == "list" { json!({ "conversation": text(0) }) } else { json!({ "conversation": text(0), "site": text(1) }) };
        match self.core.call(rpc, params, Duration::from_secs(5)) {
            Ok(result) => {
                if method != "list" {
                    (self.emit)("mobius:signins-changed", json!({ "conversation": text(0) }));
                }
                json!({ "ok": true, "sites": result["sites"] })
            }
            Err(_) => json!({ "ok": false, "error": "The core is not answering." }),
        }
    }

    /// Use this Claude Code CLI (a fake one in tests). Does nothing unless the test hooks are on.
    pub fn use_claude_for_tests(&self, command: &Path) {
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            *lock(&self.claude_command) = Some(command.to_path_buf());
        }
    }

    /// Sign in to OpenRouter at this pretend site. Does nothing unless the test hooks are on.
    pub fn use_openrouter_for_tests(&self, site: &str) {
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            *lock(&self.key_sign_in) = Arc::new(crate::sign_in::key_sign_in::KeySignIn::new(site));
        }
    }

    /// Sign in to Hugging Face at this pretend site, with this client id. Does nothing unless the test hooks are on.
    pub fn use_hugging_face_for_tests(&self, site: &str, client_id: &str) {
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            *lock(&self.hf_sign_in) = Arc::new(crate::sign_in::device_sign_in::DeviceSignIn::new("Hugging Face", site, client_id, crate::sign_in::device_sign_in::HUGGING_FACE_SCOPES).polling_every(std::time::Duration::from_millis(200)));
        }
    }

    /// Sign in with GitHub at this pretend site, and use this Copilot CLI. Does nothing unless the test hooks are on.
    /// Called once the bridge is shared, so work on other threads (Antigravity's turns) can report back through it.
    pub fn share_self(self: &Arc<Self>) {
        let _ = self.me.set(Arc::downgrade(self));
    }

    /// Test hook: Antigravity is a stand-in CLI.
    pub fn use_antigravity_for_tests(&self, command: &Path) {
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            self.antigravity.use_command(command);
        }
    }

    /// Where Antigravity's progress goes: through the same door as the core's, so a turn is checkpointed, noticed and
    /// shown like Mobius's own. Before the bridge is shared it goes straight to the window.
    pub(super) fn antigravity_notify(&self) -> crate::model::antigravity::Notify {
        let (me, emit) = (self.me.get().cloned(), self.emit.clone());
        Arc::new(move |method: &str, params: &Value| match me.as_ref().and_then(std::sync::Weak::upgrade) {
            Some(bridge) => bridge.on_core_notification(method, params),
            None => {
                if let Some(n) = agent::parse_notification(method, params) {
                    emit("mobius:agent-notification", n);
                }
            }
        })
    }

    /// How an Antigravity conversation reaches the rest of Mobius: its progress, the core (which decides each call to
    /// Mobius's tools), and the application's tools themselves.
    pub(super) fn antigravity_links(&self) -> crate::model::antigravity::Links {
        let core = self.core.clone();
        let me = self.me.get().cloned();
        crate::model::antigravity::Links {
            notify: self.antigravity_notify(),
            core: Arc::new(move |method: &str, params: Value| core.call(method, params, Duration::from_secs(30)).map_err(|e| match e {
                crate::process::CallError::Rpc(e) => e.message,
                _ => "Mobius's core is not answering.".to_owned(),
            })),
            run_tool: Arc::new(move |params: &Value| match me.as_ref().and_then(std::sync::Weak::upgrade) {
                Some(bridge) => bridge.host_request("host.tool", params),
                None => Err("Mobius is not ready yet.".into()),
            }),
        }
    }

    /// Whether this conversation goes to Antigravity: it already is Antigravity's, or Antigravity is the model in use
    /// (and no agent of the person's has a model of its own for it).
    pub(super) fn goes_to_antigravity(&self, conversation: &str, own_model: bool) -> bool {
        // The model picked now decides, so picking another model moves an Antigravity chat off Antigravity (its
        // quota or failures no longer stop the chat). Only a turn Antigravity is still working on stays with it.
        // Google's program asks Google. With Only this computer on, a model here answers in its place, or nobody does.
        if self.only_here.is_on() {
            return false;
        }
        self.antigravity.working(conversation) || (!own_model && self.agent.base_url().eq_ignore_ascii_case(crate::model::providers::ANTIGRAVITY_ADDRESS))
    }

    pub fn use_copilot_for_tests(&self, site: &str, client_id: &str, command: &Path) {
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            self.copilot.use_site_for_tests(site, client_id);
            *lock(&self.copilot_command) = Some(command.to_path_buf());
        }
    }

    /// Use Google Drive at this pretend Google, as this app. Does nothing unless the test hooks are on.
    pub fn use_google_drive_for_tests(&self, app: crate::apps::files::google_drive::App, at: crate::apps::files::google_drive::Endpoints) {
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            *lock(&self.google_drive) = Arc::new(crate::apps::files::google_drive::GoogleDrive::new(Some(app), at, self.secrets.clone(), &self.data_dir.join("google-drive.json")));
        }
    }

    /// Files' "Open from Google Drive". Every answer is what was asked for or `{ ok: false, message }`; a pick's
    /// result comes later as `mobius:google-drive-changed` with the files `opened` and those that `failed`.
    /// Settings › Accounts: the accounts signed in to once, and one sign-in for several apps. How it ends comes as
    /// `mobius:accounts-sign-in`; each app that kept it also says so in its own event.
    pub(super) fn accounts_call(&self, method: &str, args: &[Value]) -> Value {
        let ids = Arc::clone(&self.identities);
        let field = |k: &str| args.first().and_then(|a| a.get(k)).and_then(Value::as_str).unwrap_or("");
        let result: Result<Value, String> = match method {
            "list" => Ok(json!(ids.list())),
            "status" => Ok(ids.status()),
            "cancel" => {
                ids.cancel();
                Ok(json!({ "ok": true }))
            }
            "remember" => {
                ids.remember(field("provider"), field("email"));
                Ok(json!({ "ok": true }))
            }
            "forget" => {
                ids.forget(field("provider"), field("email"));
                Ok(json!({ "ok": true }))
            }
            "signIn" => {
                let apps: Vec<crate::sign_in::identities::App> = args.first().and_then(|a| a.get("apps")).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).filter_map(crate::sign_in::identities::App::parse).collect()).unwrap_or_default();
                let emit = self.emit.clone();
                let done: Arc<dyn Fn(Result<Value, String>) + Send + Sync> = Arc::new(move |kept: Result<Value, String>| match kept {
                    Ok(done) => {
                        let on = |app: &str| done.get("on").and_then(Value::as_array).is_some_and(|a| a.iter().any(|x| x == app));
                        if on("calendar") {
                            emit("mobius:calendar-sign-in", json!({ "ok": true, "account": { "id": done["calendar"], "name": done["email"] } }));
                        }
                        if on("files") {
                            emit("mobius:google-drive-changed", Value::Null);
                            emit("mobius:drives-changed", json!({ "drive": "", "path": "", "by": "person" }));
                        }
                        emit("mobius:accounts-sign-in", json!({ "ok": true, "account": done }));
                    }
                    Err(message) if message == "cancelled" => {}
                    Err(message) => emit("mobius:accounts-sign-in", json!({ "ok": false, "message": message })),
                });
                let calendar = Arc::clone(&self.calendar_accounts);
                match field("provider") {
                    "google" => {
                        let drive = lock(&self.google_drive).clone();
                        let drive = drive.status().get("setUp").and_then(Value::as_bool).unwrap_or(false).then_some(drive);
                        ids.google_sign_in(&apps, calendar, drive, done).map(|url| json!({ "url": url }))
                    }
                    "microsoft" => ids.microsoft_sign_in(&apps, calendar, Arc::clone(&self.drives), done).map(|url| json!({ "url": url })),
                    _ => Err("Choose Google or Microsoft.".to_owned()),
                }
            }
            other => Err(format!("unknown accounts method {other}")),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "message": message }))
    }

    pub(super) fn google_drive_call(&self, method: &str, args: &[Value]) -> Value {
        use crate::apps::files::google_drive::CHANGED;
        let google = lock(&self.google_drive).clone();
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let emit = self.emit.clone();
        let result: Result<Value, String> = match method {
            "status" => Ok(google.status()),
            "signIn" => google.start_sign_in(Arc::new(move |_| emit("mobius:google-drive-changed", Value::Null))).map(|p| json!(p)),
            "cancel" => {
                google.cancel();
                Ok(json!({ "ok": true }))
            }
            "signOut" => {
                // Google ends every app's access when one token is revoked, so a sign-in Calendar shares is only forgotten.
                if google.account().is_some_and(|email| self.calendar_accounts.find("google", &email).is_some()) { google.forget_sign_in() } else { google.sign_out() }
                emit("mobius:google-drive-changed", Value::Null);
                Ok(json!({ "ok": true }))
            }
            "links" => Ok(json!(google.links())),
            "linkOf" => Ok(text(0).and_then(|p| google.link_of(p)).map_or(Value::Null, |l| json!(l))),
            "forget" => text(0).ok_or_else(|| "Which file?".to_owned()).and_then(|p| google.forget(p)).map(|()| json!({ "ok": true })),
            "saveBack" => text(0).ok_or_else(|| "Which file?".to_owned()).and_then(|path| {
                let bytes = self.workspace.read_file(path, crate::apps::files::drives::MAX_FILE)?;
                let link = google.save_back(path, &bytes)?;
                emit("mobius:google-drive-changed", json!({ "saved": link }));
                Ok(json!({ "ok": true, "link": link }))
            }),
            // Pick on Google Drive, then copy each file into `folder` (default "Google Drive"), never over anything.
            "open" => {
                let folder = text(0).map(|f| f.trim_matches('/').to_owned()).filter(|f| !f.is_empty()).unwrap_or_else(|| "Google Drive".to_owned());
                let (me, data_dir) = (google.clone(), self.data_dir.clone());
                google
                    .start_pick(Arc::new(move |picked: Result<Vec<String>, String>| {
                        let workspace = mobius_workspace::files::Workspace::new(data_dir.join("workspace"), data_dir.join("checkpoints"));
                        let (opened, failed) = match picked {
                            Ok(ids) => me.open_into(&workspace, &folder, &ids),
                            Err(e) => (Vec::new(), vec![json!({ "message": e })]),
                        };
                        emit("mobius:google-drive-changed", json!({ "opened": opened, "failed": failed }));
                    }))
                    .map(|p| json!(p))
            }
            _ => Err(format!("Google Drive cannot {method}.")),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "conflict": message == CHANGED, "message": message }))
    }

    /// Sign in to ChatGPT at this pretend OpenAI. Does nothing unless the test hooks are on.
    pub fn use_chatgpt_for_tests(&self, issuer: &str) {
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            *lock(&self.chatgpt) = Arc::new(crate::sign_in::chatgpt::ChatGpt::new(issuer, &format!("{}/v1", issuer.trim_end_matches('/')), self.secrets.clone()));
        }
    }

    pub(super) fn chatgpt_call(&self, method: &str, sub: &crate::model::providers::Subscription, model: Option<&str>) -> Value {
        let chatgpt = lock(&self.chatgpt).clone();
        let active = self.agent.base_url().eq_ignore_ascii_case(sub.address);
        match method {
            "accountStatus" => {
                let mut status = chatgpt.status();
                status["active"] = json!(active);
                status
            }
            "signIn" => {
                let emit = self.emit.clone();
                match chatgpt.start_sign_in(Arc::new(move |_| emit("mobius:providers-changed", Value::Null))) {
                    Ok(pending) => json!({ "ok": true, "url": pending.url }),
                    Err(e) => failed(e),
                }
            }
            "cancelSignIn" => {
                chatgpt.cancel_sign_in();
                json!({ "ok": true })
            }
            "signOut" => {
                chatgpt.sign_out();
                if active {
                    self.agent.mark_stopped();
                }
                (self.emit)("mobius:providers-changed", Value::Null);
                json!({ "ok": true })
            }
            // The account's own list when OpenAI gives it, else the usual ones.
            "models" => json!({ "ok": true, "models": chatgpt.models().unwrap_or_else(|_| crate::model::providers::CHATGPT_MODELS.iter().map(|(id, _)| (*id).to_owned()).collect()) }),
            "use" => {
                let Some(model) = model.map(str::trim).filter(|m| !m.is_empty()) else { return failed("Choose a model.") };
                if model.len() > 100 || !model.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | ':' | '/')) {
                    return failed("That is not a ChatGPT model.");
                }
                if let Err(e) = self.keep_own_server() {
                    return failed(e);
                }
                let result = self.agent.use_endpoint(sub.address, model, None);
                (self.emit)("mobius:providers-changed", Value::Null);
                (self.emit)("mobius:agent-settings", self.agent.settings());
                result
            }
            _ => failed("unknown"),
        }
    }

    /// Google Antigravity in Settings: whether its CLI is here and signed in, its sign-in, and using it.
    pub(super) fn antigravity_call(&self, method: &str, sub: &crate::model::providers::Subscription) -> Value {
        match method {
            "accountStatus" => {
                let mut status = mobius_claude::antigravity::status(self.antigravity.command().as_deref());
                status["active"] = json!(self.agent.base_url().eq_ignore_ascii_case(sub.address));
                status
            }
            // The CLI's own sign-in, in a window of its own: Mobius never sees it.
            "signIn" => {
                let Some(program) = self.antigravity.program() else { return failed(mobius_claude::antigravity::INSTALL_HINT) };
                if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
                    lock(&self.signed_in_with).push(program.display().to_string());
                    return json!({ "ok": true });
                }
                #[cfg(windows)]
                let started = std::process::Command::new("cmd").args(["/C", "start", "Antigravity sign-in", "cmd", "/K"]).arg(&program).spawn();
                #[cfg(not(windows))]
                let started = std::process::Command::new(&program).spawn();
                match started {
                    Ok(_) => json!({ "ok": true }),
                    Err(e) => failed(format!("Could not open the sign-in: {e}")),
                }
            }
            "models" => json!({ "ok": true, "models": mobius_claude::antigravity::MODELS.iter().map(|(id, _)| *id).collect::<Vec<_>>() }),
            "use" => {
                if self.antigravity.program().is_none() {
                    return failed(mobius_claude::antigravity::INSTALL_HINT);
                }
                if let Err(e) = self.keep_own_server() {
                    return failed(e);
                }
                let result = self.agent.use_endpoint(sub.address, mobius_claude::antigravity::MODELS[0].0, None);
                (self.emit)("mobius:providers-changed", Value::Null);
                (self.emit)("mobius:agent-settings", self.agent.settings());
                result
            }
            "useFallback" | "useQuick" | "useLive" => failed("Antigravity works as its own agent, so it cannot stand in for another model."),
            _ => failed("unknown"),
        }
    }

    pub(super) fn copilot_call(&self, method: &str, sub: &crate::model::providers::Subscription, model: Option<&str>) -> Value {
        let active = self.agent.base_url().eq_ignore_ascii_case(sub.address);
        let command = lock(&self.copilot_command).clone();
        match method {
            "accountStatus" => {
                let mut status = self.copilot.status(command.as_deref());
                status["active"] = json!(active);
                status
            }
            "signIn" => {
                let emit = self.emit.clone();
                match self.copilot.start_sign_in(Arc::new(move || emit("mobius:providers-changed", Value::Null))) {
                    Ok((url, code)) => json!({ "ok": true, "url": url, "code": code }),
                    Err(e) => failed(e),
                }
            }
            "cancelSignIn" => {
                self.copilot.cancel_sign_in();
                json!({ "ok": true })
            }
            "signOut" => {
                self.copilot.sign_out();
                if active {
                    self.agent.mark_stopped();
                }
                (self.emit)("mobius:providers-changed", Value::Null);
                json!({ "ok": true })
            }
            "useFallback" => failed("GitHub Copilot cannot be the second model yet. Choose another."),
            "models" => json!({ "ok": true, "models": mobius_claude::copilot::MODELS.iter().map(|(id, _)| *id).collect::<Vec<_>>() }),
            "use" => {
                let Some(model) = model.map(str::trim).filter(|m| !m.is_empty()) else { return failed("Choose a model.") };
                if model.len() > 100 || !model.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_')) {
                    return failed("That is not a Copilot model.");
                }
                if self.copilot.token().is_none() {
                    return failed(mobius_claude::copilot::SIGN_IN_HINT);
                }
                if let Err(e) = self.keep_own_server() {
                    return failed(e);
                }
                let result = self.agent.use_endpoint(sub.address, model, None);
                (self.emit)("mobius:providers-changed", Value::Null);
                (self.emit)("mobius:agent-settings", self.agent.settings());
                result
            }
            _ => failed("unknown"),
        }
    }

    /// What sign-ins would have opened (test hooks only).
    pub fn sign_ins_for_tests(&self) -> Vec<String> {
        lock(&self.signed_in_with).clone()
    }

    /// Sign in to a subscription: its own app's sign-in, in a window of its own. Mobius never handles the account.
    pub(super) fn sign_in(&self, id: &str) -> Value {
        if crate::model::providers::find_subscription(id).is_none() {
            return failed("That is not a plan Mobius can sign in to.");
        }
        let command = lock(&self.claude_command).clone();
        let Some(program) = mobius_claude::cli::find(command.as_deref()) else { return failed(mobius_claude::cli::INSTALL_HINT) };
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            lock(&self.signed_in_with).push(format!("{} auth login", program.display()));
            return json!({ "ok": true });
        }
        #[cfg(windows)]
        let started = std::process::Command::new("cmd").args(["/C", "start", "Claude Code sign-in", "cmd", "/K"]).arg(&program).args(["auth", "login"]).spawn();
        #[cfg(not(windows))]
        let started = std::process::Command::new(&program).args(["auth", "login"]).spawn();
        match started {
            Ok(_) => json!({ "ok": true }),
            Err(e) => failed(format!("Could not open the sign-in: {e}")),
        }
    }

    /// Which MCP servers are running, which failed to start and why (for the settings page).
    /// The servers' state, with what changed in mcp.json since Mobius opened: `waiting` start when it opens again,
    /// `leaving` stop then.
    /// Start signing in to connector `name` (one at an address in mcp.json): the page to open in the browser. When
    /// the browser comes back the connector is started with its sign-in, and the window told (`mobius:connector-sign-in`).
    pub(super) fn connector_sign_in(&self, name: &str) -> Value {
        let config = self.data_dir.join("mcp.json");
        let servers = match std::fs::read_to_string(&config).map_err(|_| "mcp.json could not be read".to_owned()).and_then(|t| mobius_mcp::config::parse(&t)) {
            Ok(s) => s,
            Err(error) => return json!({ "ok": false, "error": error }),
        };
        let Some(address) = servers.get(name).and_then(|c| c.url.clone()) else {
            return json!({ "ok": false, "error": format!("{name} isn't a connector at an address, so there is nothing to sign in to.") });
        };
        let pointed = self.mcp.sign_in_pointer(name).filter(|p| *p != address);
        let (mcp, core, emit, server) = (Arc::clone(&self.mcp), Arc::clone(&self.core), self.emit.clone(), name.to_owned());
        let started = self.mcp.sign_ins.start(
            name,
            &address,
            pointed.as_deref(),
            Arc::clone(&self.secrets),
            Arc::new(move |kept: Result<(), String>| {
                let outcome = kept.and_then(|()| mcp.start_one(&config, &server, &core));
                match outcome {
                    Ok(()) => emit("mobius:connector-sign-in", json!({ "server": server, "ok": true })),
                    Err(message) => emit("mobius:connector-sign-in", json!({ "server": server, "ok": false, "message": message })),
                }
            }),
        );
        match started {
            Ok(url) => json!({ "ok": true, "url": url, "status": self.mcp_status() }),
            Err(error) => json!({ "ok": false, "error": error }),
        }
    }

    pub fn mcp_status(&self) -> Value {
        let mut status = self.mcp.status();
        let listed = crate::assistant::mcp::configured(&self.data_dir.join("mcp.json"));
        let names = |key: &str, field: Option<&str>| -> Vec<String> {
            status[key].as_array().map(|a| a.iter().filter_map(|v| field.map_or(v.as_str(), |f| v[f].as_str()).map(str::to_owned)).collect()).unwrap_or_default()
        };
        let started: Vec<String> = names("running", None).into_iter().chain(names("failed", Some("server"))).collect();
        let waiting: Vec<&String> = listed.iter().filter(|n| !started.contains(n)).collect();
        let leaving: Vec<&String> = if status["problem"].is_null() { started.iter().filter(|n| !listed.contains(n)).collect() } else { Vec::new() };
        status["waiting"] = json!(waiting);
        status["leaving"] = json!(leaving);
        status
    }
}
