//! `mobius-runner`: Mobius with no window, on a machine the person leaves on, that does the jobs on their job list
//! (docs/design/mobius-job-runner.md). It joins sync like another computer and runs the same agent as the desktop.
//!
//! ```text
//! mobius-runner --data <folder> join <server> <pairing code or recovery key>
//! mobius-runner --data <folder> sign-in <team link> <email> <password file>
//! mobius-runner --data <folder> agent <base url> <model> [<key file>]
//! mobius-runner --data <folder> run
//! ```
//!
//! Its keys are kept in `<folder>/secrets.json`, readable only by the user it runs as: a server has no keychain. Logs
//! go to stderr. `run` goes on until it is stopped.

use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use mobius_host::{Bridge, CoreProcess, Options, Status};
use serde_json::{Value, json};

const USAGE: &str = "mobius-runner --data <folder> (join <server> <code> | sign-in <team link> <email> <password file> | agent <base url> <model> [<key file>] | run)";

fn fail(why: &str) -> ! {
    eprintln!("mobius-runner: {why}");
    std::process::exit(2);
}

/// A file's first line, for a password or key given as a file so it stays out of the process list and shell history.
fn first_line(file: &str) -> String {
    std::fs::read_to_string(file).unwrap_or_else(|e| fail(&format!("can't read {file}: {e}"))).lines().next().unwrap_or("").trim().to_owned()
}

/// The keys' file, made readable by its owner only before anything goes in it.
fn secrets_file(data: &Path) -> PathBuf {
    let file = data.join("secrets.json");
    if !file.exists() {
        mobius_save::whole(&file, "{}").unwrap_or_else(|e| fail(&format!("can't make {}: {e}", file.display())));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600));
    }
    file
}

/// This runner's id on the job list: random, made once, kept with its data.
fn runner_id(data: &Path) -> String {
    let file = data.join("runner-id");
    if let Ok(id) = std::fs::read_to_string(&file) {
        let id = id.trim().to_owned();
        if id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit()) {
            return id;
        }
    }
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).unwrap_or_else(|e| fail(&e.to_string()));
    let id: String = b.iter().map(|x| format!("{x:02x}")).collect();
    mobius_save::whole(&file, &id).unwrap_or_else(|e| fail(&e.to_string()));
    id
}

fn name() -> String {
    let host = std::env::var("HOSTNAME").ok().filter(|h| !h.trim().is_empty()).unwrap_or_else(|| "server".into());
    format!("Runner on {}", host.trim())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (data, rest) = match args.as_slice() {
        [flag, data, rest @ ..] if flag == "--data" => (PathBuf::from(data), rest.to_vec()),
        _ => fail(USAGE),
    };
    std::fs::create_dir_all(&data).unwrap_or_else(|e| fail(&format!("can't make {}: {e}", data.display())));
    let core_bin = std::env::var_os("MOBIUS_CORE_BIN").map_or_else(
        || {
            let name = if cfg!(windows) { "mobius-cored.exe" } else { "mobius-cored" };
            std::env::current_exe().ok().and_then(|exe| exe.parent().map(|dir| dir.join(name))).unwrap_or_else(|| PathBuf::from(name))
        },
        PathBuf::from,
    );
    let slot: Arc<OnceLock<Arc<Bridge>>> = Arc::new(OnceLock::new());
    let (status_slot, note_slot, request_slot) = (slot.clone(), slot.clone(), slot.clone());
    let core = Arc::new(CoreProcess::start(Options {
        binary: core_bin,
        args: mobius_host::start::core_args(&data, &data, false),
        on_status: Arc::new(move |status: Status| {
            if let Some(b) = status_slot.get() {
                b.on_core_status(status);
            }
        }),
        on_notification: Arc::new(move |method, params| {
            if let Some(b) = note_slot.get() {
                b.on_core_notification(method, params);
            }
        }),
        on_request: Some(Arc::new(move |method, params| match request_slot.get() {
            Some(b) => b.host_request(method, params),
            None => Err("not ready".to_owned()),
        })),
        log: Arc::new(|line| eprintln!("[core] {line}")),
    }));
    let secrets = Arc::new(mobius_host::sign_in::secrets::FileSecrets::new(secrets_file(&data)));
    // Nothing shows: what the host would tell a window is logged when it matters.
    let emit: Arc<dyn Fn(&str, Value) + Send + Sync> = Arc::new(|event: &str, payload: Value| {
        if matches!(event, "mobius:server-sync" | "mobius:agent-started" | "mobius:schedule-ran") {
            eprintln!("[{event}] {payload}");
        }
    });
    let bridge = Arc::new(Bridge::new(core.clone(), data.clone(), emit, secrets));
    let _ = slot.set(bridge.clone());
    bridge.on_core_status(core.status());
    let call = |ns: &str, method: &str, args: &[Value]| -> Value {
        match bridge.call(ns, method, args) {
            Ok(v) if v["ok"] == json!(false) => fail(v["message"].as_str().or(v["error"].as_str()).unwrap_or("that didn't work")),
            Ok(v) => v,
            Err(e) => fail(&format!("{e:?}")),
        }
    };
    let rest: Vec<&str> = rest.iter().map(String::as_str).collect();
    match rest.as_slice() {
        ["join", server, code] => {
            call("serverSync", "setUp", &[json!(server), Value::Null, json!(code)]);
            println!("Joined. Start it with: mobius-runner --data {} run", data.display());
        }
        ["sign-in", link, email, password_file] => {
            call("serverSync", "signInTeam", &[json!(link), json!(email), json!(first_line(password_file))]);
            println!("Signed in. Start it with: mobius-runner --data {} run", data.display());
        }
        ["agent", base_url, model, key @ ..] => {
            let key = key.first().map(|f| first_line(f));
            call("agent", "configure", &[json!({ "baseUrl": base_url, "model": model, "apiKey": key })]);
            println!("The runner's agent is {model}.");
        }
        ["run"] => {
            if call("serverSync", "status", &[])["on"] != json!(true) {
                fail("join a server first (mobius-runner --data <folder> join <server> <code>)");
            }
            bridge.start_schedules();
            bridge.start_runner(&runner_id(&data));
            eprintln!("[runner] taking jobs as {}", name());
            loop {
                std::thread::park();
            }
        }
        _ => fail(USAGE),
    }
    core.stop_shared();
}
