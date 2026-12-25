//! The MCP servers a person configured (`mcp.json` in the data folder): started in the background, their tools handed
//! to the core like any other, and run when the core says a call is allowed.
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use mobius_mcp::hub::Hub;
use serde_json::{Value, json};

use crate::process::CoreProcess;

#[derive(Default)]
pub struct McpState {
    hub: Mutex<Option<Arc<Hub>>>,
    failed: Mutex<Vec<(String, String)>>,
    problem: Mutex<Option<String>>,
    starting: AtomicBool,
    /// Held while servers are started or stopped, so two changes never race.
    changing: Mutex<()>,
    /// Where connectors at an address keep their sign-ins; none in tests that never sign in.
    secrets: Mutex<Option<Arc<dyn crate::sign_in::secrets::Secrets>>>,
    pub sign_ins: Arc<crate::assistant::mcp_sign_in::SignIns>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl McpState {
    /// The secret store connectors at an address keep their sign-ins in. Set before they start.
    pub fn use_secrets(&self, secrets: Arc<dyn crate::sign_in::secrets::Secrets>) {
        *lock(&self.secrets) = Some(secrets);
    }

    fn tokens_for(&self, name: &str, config: &mobius_mcp::config::ServerConfig) -> Option<Arc<dyn mobius_mcp::client::Tokens>> {
        let secrets = lock(&self.secrets).clone()?;
        config.url.is_some().then(|| Arc::new(crate::assistant::mcp_sign_in::Kept::new(secrets, name)) as Arc<dyn mobius_mcp::client::Tokens>)
    }

    /// Where a connector that asked for a sign-in says its sign-in is described, if it asked.
    pub fn sign_in_pointer(&self, name: &str) -> Option<String> {
        lock(&self.failed).iter().find(|(s, _)| s == name).and_then(|(_, e)| mobius_mcp::client::sign_in_needed(e)).map(str::to_owned)
    }

    /// Which servers run, which did not start (and why), and whether the file itself could not be used. One that
    /// needs the person to sign in says so (`signIn`), and whether that sign-in is open in the browser now.
    pub fn status(&self) -> Value {
        let running = lock(&self.hub).as_ref().map(|h| h.servers()).unwrap_or_default();
        let failed: Vec<Value> = lock(&self.failed)
            .iter()
            .map(|(server, error)| match mobius_mcp::client::sign_in_needed(error) {
                Some(_) => json!({ "server": server, "error": "It needs you to sign in.", "signIn": true, "signingIn": self.sign_ins.waiting(server) }),
                None => json!({ "server": server, "error": error }),
            })
            .collect();
        json!({ "running": running, "failed": failed, "problem": lock(&self.problem).clone() })
    }

    pub fn run(&self, tool: &str, args: &Value) -> Result<String, String> {
        // Not held while the call runs: a slow server must not block the others.
        let hub = lock(&self.hub).clone().ok_or("unknown tool")?;
        hub.run(tool, args)
    }

    /// Start the configured servers (once) and register their tools with the core (every time the core becomes ready).
    pub fn begin(self: &Arc<Self>, config: PathBuf, core: Arc<CoreProcess>) {
        let this = self.clone();
        std::thread::spawn(move || {
            if lock(&this.hub).is_none() && !this.starting.swap(true, Ordering::SeqCst) {
                let _changing = lock(&this.changing);
                this.start(&config);
            }
            let hub = lock(&this.hub).clone();
            for tool in hub.iter().flat_map(|h| h.descriptions()) {
                let _ = core.call("tools.register_external", tool, Duration::from_secs(5));
            }
        });
    }

    /// Start one server from mcp.json now (Abilities: a connector just added, or Start again on one that failed or
    /// runs), and hand its tools to the core. A running one is restarted. Waits for the server's handshake.
    pub fn start_one(&self, config: &std::path::Path, name: &str, core: &CoreProcess) -> Result<(), String> {
        let servers = std::fs::read_to_string(config).map_err(|_| "mcp.json could not be read".to_owned()).and_then(|t| mobius_mcp::config::parse(&t))?;
        let server = servers.get(name).ok_or_else(|| format!("There is no connector called {name} in mcp.json."))?;
        self.start_config(name, server, core)
    }

    /// Start one server from its settings (a Code project's own, say) and hand its tools to the core. A running one
    /// with the name is restarted. Waits for the server's handshake.
    pub fn start_config(&self, name: &str, server: &mobius_mcp::config::ServerConfig, core: &CoreProcess) -> Result<(), String> {
        let _changing = lock(&self.changing);
        let mut next = lock(&self.hub).as_deref().cloned().unwrap_or_default();
        let gone = next.stop_server(name);
        let started = next.start_server_with(name, server, self.tokens_for(name, server));
        lock(&self.failed).retain(|(s, _)| s != name);
        for tool in gone {
            let _ = core.call("tools.unregister_external", json!({ "name": tool }), Duration::from_secs(5));
        }
        if let Err(error) = &started {
            lock(&self.failed).push((name.to_owned(), error.clone()));
        }
        for tool in next.descriptions_of(Some(name)) {
            let _ = core.call("tools.register_external", tool, Duration::from_secs(5));
        }
        *lock(&self.hub) = Some(Arc::new(next));
        started
    }

    /// Stop one server now (Abilities: a connector removed): its tools leave the core and its program ends.
    pub fn stop_one(&self, name: &str, core: &CoreProcess) {
        let _changing = lock(&self.changing);
        lock(&self.failed).retain(|(s, _)| s != name);
        let Some(mut next) = lock(&self.hub).as_deref().cloned() else { return };
        for tool in next.stop_server(name) {
            let _ = core.call("tools.unregister_external", json!({ "name": tool }), Duration::from_secs(5));
        }
        *lock(&self.hub) = Some(Arc::new(next));
    }

    fn start(&self, config: &std::path::Path) {
        let text = match std::fs::read_to_string(config) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return,
            Err(_) => {
                *lock(&self.problem) = Some("mcp.json could not be read".into());
                return;
            }
        };
        match mobius_mcp::config::parse(&text) {
            Ok(servers) => {
                let (hub, failed) = Hub::start_with(&servers, &|name| servers.get(name).and_then(|c| self.tokens_for(name, c)));
                *lock(&self.failed) = failed;
                *lock(&self.hub) = Some(Arc::new(hub));
            }
            Err(problem) => *lock(&self.problem) = Some(problem),
        }
    }
}

/// The servers listed in mcp.json now, by name; none when there is no file or it cannot be used.
pub fn configured(config: &std::path::Path) -> Vec<String> {
    std::fs::read_to_string(config).ok().and_then(|t| mobius_mcp::config::parse(&t).ok()).map(|s| s.into_keys().collect()).unwrap_or_default()
}

/// The file as it is, or a new one with no servers. A file that is not JSON is never overwritten.
fn read_root(config: &std::path::Path) -> Result<Value, String> {
    match std::fs::read_to_string(config) {
        Ok(text) => {
            let root: Value = serde_json::from_str(&text).map_err(|_| "mcp.json is not valid JSON, so it was left as it is. Fix it in the data folder first.".to_owned())?;
            if !root.is_object() {
                return Err("mcp.json is not a JSON object, so it was left as it is.".into());
            }
            Ok(root)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({ "servers": {} })),
        Err(_) => Err("mcp.json could not be read".into()),
    }
}

/// Write the file only if Mobius can start everything in it, keeping whatever else it holds.
fn write_root(config: &std::path::Path, root: &Value) -> Result<(), String> {
    let text = serde_json::to_string_pretty(root).map_err(|e| e.to_string())?;
    mobius_mcp::config::parse(&text)?;
    let tmp = config.with_extension("json.tmp");
    std::fs::write(&tmp, format!("{text}\n")).map_err(|_| "mcp.json could not be written".to_owned())?;
    std::fs::rename(&tmp, config).map_err(|_| "mcp.json could not be written".to_owned())
}

/// Add a server to mcp.json (Abilities › Add a Connector). The caller starts it.
pub fn add_server(config: &std::path::Path, name: &str, command: &str, args: &[String], env: &serde_json::Map<String, Value>) -> Result<(), String> {
    if !mobius_mcp::config::is_server_name(name) {
        return Err("Use a short name in lowercase letters, digits and _, starting with a letter (such as github).".into());
    }
    if command.trim().is_empty() {
        return Err("Give the command that runs the server, or its address.".into());
    }
    // An address is a connector over HTTP: no program to run, and it may ask the person to sign in.
    let address = command.trim();
    let remote = address.starts_with("https://") || address.starts_with("http://");
    if remote && !mobius_mcp::config::is_server_url(address) {
        return Err("A connector's address must be https (or http on this computer).".into());
    }
    let mut root = read_root(config)?;
    let Some(object) = root.as_object_mut() else { return Err("mcp.json is not a JSON object, so it was left as it is.".into()) };
    let servers = object.entry("servers").or_insert_with(|| json!({}));
    let Some(servers) = servers.as_object_mut() else { return Err("mcp.json's \"servers\" is not an object, so it was left as it is.".into()) };
    if servers.contains_key(name) {
        return Err(format!("There is already a connector called {name}."));
    }
    let mut entry = serde_json::Map::new();
    if remote {
        entry.insert("url".into(), json!(address));
        servers.insert(name.to_owned(), Value::Object(entry));
        return write_root(config, &root);
    }
    entry.insert("command".into(), json!(command.trim()));
    if !args.is_empty() {
        entry.insert("args".into(), json!(args));
    }
    if !env.is_empty() {
        entry.insert("env".into(), Value::Object(env.clone()));
    }
    servers.insert(name.to_owned(), Value::Object(entry));
    write_root(config, &root)
}

/// Take a server out of mcp.json, giving back its entry so it can be put back (Undo). The caller stops it.
pub fn remove_server(config: &std::path::Path, name: &str) -> Result<Value, String> {
    let mut root = read_root(config)?;
    let removed = root.get_mut("servers").and_then(Value::as_object_mut).and_then(|s| s.remove(name));
    let Some(entry) = removed else { return Err(format!("There is no connector called {name} in mcp.json.")) };
    write_root(config, &root)?;
    Ok(entry)
}
