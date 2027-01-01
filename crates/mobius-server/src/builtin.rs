//! Team chat and calls run by the server itself (`--chat-built-in`, `--calls-built-in`, docs/design/own-chat-and-calls.md
//! step 1), so a team starts one program instead of setting up a Matrix homeserver and a LiveKit server beside it. The
//! homeserver is Tuwunel (Apache-2.0), the same build the desktop app runs for its local space: downloaded once from
//! Mobius's own GitHub release and checked against the SHA-256 pinned below (never against anything fetched), or a copy
//! the team names with `--tuwunel <file>`.
//!
//! It runs on 127.0.0.1 only, with federation off and its data in `<data>/chat`; the Mobius server passes chat through
//! to it as it does for a homeserver run beside it. Its registration token is made here and never leaves the server. If
//! it stops, it is started again (waiting longer each time, up to a minute); it stops when the server does.
//!
//! Calls are LiveKit's own server (Apache-2.0), re-published unchanged by `.github/workflows/livekit.yml` and pinned the
//! same way. Its signalling answers on 127.0.0.1 and is reached through this server's `/livekit` address; its media uses
//! its own TCP and UDP ports (7881 and 7882 unless `--calls-ports <tcp>,<udp>` says otherwise), which the team opens in its firewall.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use sha2::{Digest, Sha256};

/// Where the builds are published: a prerelease that is never Latest (`.github/workflows/homeserver.yml`).
const RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/homeserver-tuwunel-2f0587000ae5/";
/// Each computer's build and its SHA-256, as `crates/mobius-host/src/apps/messages/homeserver.rs` pins them. A download that doesn't
/// match is thrown away.
const BUILDS: &[(&str, &str, &str)] = &[
    ("windows-x86_64", "tuwunel-2f0587000ae5-x86_64-pc-windows-msvc.gz", "ab7442ff09c5cff6c3103589411f6e79ade2fe3c9b69a39e8c3365196a6aa221"),
    ("macos-aarch64", "tuwunel-2f0587000ae5-aarch64-apple-darwin.gz", "7fb96fbfc60dcb178b1eca3d1b471647c1737b51586a25a0a346f8a07a3fa4eb"),
    ("linux-x86_64", "tuwunel-2f0587000ae5-x86_64-unknown-linux-gnu.gz", "0bb7dcf8e49f668fa9b2c58714f100d64845d8d3ab50483d971f5b9f3a8986ce"),
    ("linux-aarch64", "tuwunel-2f0587000ae5-aarch64-unknown-linux-gnu.gz", "32692a9da4ca2af9b5a485b0b22b493e6827cc63070ed891bbb7b3d80c006221"),
];
/// The name the download is kept under: a new pin is a new file, so an old build is never run by mistake.
const PROGRAM: &str = "tuwunel-2f0587000ae5";
/// Where LiveKit's builds are re-published, unchanged but for packing (`.github/workflows/livekit.yml`).
const CALLS_RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/calls-livekit-1.13.11/";
/// LiveKit 1.13.11's own builds, each gzipped alone. There is no Mac build of LiveKit's: on a Mac, `--livekit-server`.
const CALLS_BUILDS: &[(&str, &str, &str)] = &[
    ("linux-x86_64", "livekit-server-1.13.11-x86_64-unknown-linux-gnu.gz", "77ff86736b602d75b2ebf81bc26f5334d40f7fddd7db3176ce93a66f0ae44d7a"),
    ("linux-aarch64", "livekit-server-1.13.11-aarch64-unknown-linux-gnu.gz", "4ae914f613c787f5a403b8ac4f2b7ae24c183a229701ed27bd9b31953717b59d"),
    ("windows-x86_64", "livekit-server-1.13.11-x86_64-pc-windows-msvc.gz", "68f41d5c5ff0ce8fa809ddf6cd00542b897a1bca56d44347a9428cd40457af71"),
];
const CALLS_PROGRAM: &str = "livekit-server-1.13.11";
/// The API key name LiveKit is given (its secret is made here).
pub const CALLS_KEY: &str = "mobius";
/// Larger than any build (about 40 MB packed).
const MAX_BYTES: u64 = 256 * 1024 * 1024;
/// The chat's server name when none is given: the end of every chat id (`@p…:team.mobius.localhost`). Federation is off,
/// so it need not be a real address; it can't change once people have accounts.
pub const DEFAULT_NAME: &str = "team.mobius.localhost";
/// How long the homeserver has to answer when it starts.
const START_WAIT: Duration = Duration::from_secs(60);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The homeserver this server runs. Dropping it stops it.
pub struct BuiltIn {
    /// Where it answers, on 127.0.0.1.
    pub url: String,
    /// Its registration token.
    pub token: String,
    _running: Running,
}

impl BuiltIn {
    /// Starts the homeserver kept in `<data>/chat` (fetching it the first time unless `given`), waits until it answers,
    /// and keeps it running. `name` is the chat's server name; the first one used is kept, and a different one later is
    /// refused, since every account's id ends with it.
    pub fn start(data: &Path, given: Option<PathBuf>, name: Option<&str>) -> Result<BuiltIn, String> {
        let dir = data.join("chat");
        std::fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
        let name = server_name(&dir, name)?;
        let program = program(&dir, given, BUILDS, RELEASE, PROGRAM, "chat", "--tuwunel <file>, or run one beside the server and use --chat")?;
        let token = secret(&dir.join("registration-token"))?;
        let port = port(&dir, "port")?;
        let url = format!("http://127.0.0.1:{port}");
        let env = [
            ("TUWUNEL_SERVER_NAME", name),
            ("TUWUNEL_DATABASE_PATH", dir.join("data").display().to_string()),
            ("TUWUNEL_ADDRESS", "127.0.0.1".to_string()),
            ("TUWUNEL_PORT", port.to_string()),
            ("TUWUNEL_ALLOW_FEDERATION", "false".to_string()),
            ("TUWUNEL_ALLOW_REGISTRATION", "true".to_string()),
            ("TUWUNEL_REGISTRATION_TOKEN", token.clone()),
            ("TUWUNEL_NEW_USER_DISPLAYNAME_SUFFIX", String::new()),
        ];
        let launch = Launch {
            what: "The chat's homeserver",
            program,
            log: dir.join("chat.log"),
            args: Vec::new(),
            env: env.into_iter().map(|(k, v)| (k.to_string(), v)).collect(),
            ready: format!("{url}/_matrix/client/versions"),
        };
        Ok(BuiltIn { url, token, _running: Running::start(launch)? })
    }
}

/// The LiveKit server this server runs for calls. Dropping it stops it.
pub struct BuiltInCalls {
    /// Where its signalling answers, on 127.0.0.1: devices reach it through this server's `/livekit`.
    pub url: String,
    /// The API key and secret passes are signed with.
    pub key: String,
    pub secret: String,
    _running: Running,
}

/// How the calls server is reached for media.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CallsNet {
    /// The TCP port media falls back to when UDP is blocked.
    pub tcp: u16,
    /// The UDP port all media shares.
    pub udp: u16,
    /// The address devices reach this computer at, if given; otherwise LiveKit asks a STUN server, and if it can't
    /// reach one it offers this computer's own addresses (enough on a local network).
    pub ip: Option<String>,
}

impl Default for CallsNet {
    fn default() -> Self {
        CallsNet { tcp: 7881, udp: 7882, ip: None }
    }
}

impl BuiltInCalls {
    /// Starts the LiveKit server kept in `<data>/calls` (fetching it the first time unless `given`), waits until it
    /// answers, and keeps it running.
    pub fn start(data: &Path, given: Option<PathBuf>, net: &CallsNet) -> Result<BuiltInCalls, String> {
        let dir = data.join("calls");
        std::fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
        let program = program(&dir, given, CALLS_BUILDS, CALLS_RELEASE, CALLS_PROGRAM, "calls", "--livekit-server <file>, or run one beside the server and use --livekit")?;
        let secret = secret(&dir.join("api-secret"))?;
        let port = port(&dir, "port")?;
        let url = format!("http://127.0.0.1:{port}");
        let launch = |found: bool| -> Result<Launch, String> {
            let config = dir.join("livekit.yaml");
            std::fs::write(&config, calls_config(port, net, found)).map_err(|e| format!("Could not write the calls server's settings: {e}"))?;
            Ok(Launch {
                what: "The calls server",
                program: program.clone(),
                log: dir.join("calls.log"),
                args: vec!["--config".into(), config.display().to_string()],
                // The secret goes in its environment, never in a file but its own.
                env: vec![("LIVEKIT_KEYS".into(), format!("{CALLS_KEY}: {secret}"))],
                ready: format!("{url}/"),
            })
        };
        let running = match Running::start(launch(net.ip.is_none())?) {
            Ok(r) => r,
            // No STUN server could be reached: offer this computer's own addresses, as on a local network.
            Err(_) if net.ip.is_none() && log_says(&dir.join("calls.log"), "external IP") => {
                eprintln!("Calls can't find this computer's outside address, so they work on the local network only. Give it with --calls-ip <address>.");
                Running::start(launch(false)?)?
            }
            Err(e) => return Err(e),
        };
        Ok(BuiltInCalls { url, key: CALLS_KEY.into(), secret, _running: running })
    }
}

/// LiveKit's settings: signalling on 127.0.0.1 only, media on its own ports, outside address found by STUN when
/// `find_ip` (or the one given).
fn calls_config(port: u16, net: &CallsNet, find_ip: bool) -> String {
    let ip = match &net.ip {
        Some(ip) => format!("  node_ip: {ip}\n"),
        None => format!("  use_external_ip: {find_ip}\n"),
    };
    format!("port: {port}\nbind_addresses: [\"127.0.0.1\"]\nrtc:\n  tcp_port: {}\n  udp_port: {}\n{ip}logging:\n  level: info\n", net.tcp, net.udp)
}

fn log_says(log: &Path, what: &str) -> bool {
    std::fs::read_to_string(log).is_ok_and(|t| t.lines().rev().take(20).any(|l| l.contains(what)))
}

/// The program to run: `given`, or this computer's pinned build, fetched into `dir` the first time.
fn program(dir: &Path, given: Option<PathBuf>, builds: &[(&str, &str, &str)], release: &str, name: &str, what: &str, instead: &str) -> Result<PathBuf, String> {
    match given {
        Some(file) if file.is_file() => Ok(file),
        Some(file) => Err(format!("There is no program at {}.", file.display())),
        None => {
            let key = format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH);
            let Some((_, file, sha)) = builds.iter().find(|(k, _, _)| *k == key) else {
                return Err(format!("There are no built-in {what} for {key} yet. Give a program with {instead}."));
            };
            fetch(dir, release, file, sha, name)
        }
    }
}

/// A program this server runs and starts again when it stops. Dropping it stops it.
struct Running {
    child: Arc<Mutex<Option<Child>>>,
    stop: Arc<AtomicBool>,
}

impl Running {
    fn start(launch: Launch) -> Result<Running, String> {
        let child = launch.run_until_it_answers()?;
        let child = Arc::new(Mutex::new(Some(child)));
        let stop = Arc::new(AtomicBool::new(false));
        let (watched, stopping) = (child.clone(), stop.clone());
        std::thread::Builder::new()
            .name("mobius-built-in".into())
            .spawn(move || keep_running(&launch, &watched, &stopping))
            .map_err(|e| e.to_string())?;
        Ok(Running { child, stop })
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(mut child) = lock(&self.child).take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// How a program is started: the same each time, so a restart finds its data, port and secrets.
struct Launch {
    /// What it is, to start a sentence ("The chat's homeserver").
    what: &'static str,
    program: PathBuf,
    log: PathBuf,
    args: Vec<String>,
    env: Vec<(String, String)>,
    /// An address that answers once it is ready.
    ready: String,
}

impl Launch {
    fn spawn(&self) -> Result<Child, String> {
        let log = std::fs::OpenOptions::new().create(true).append(true).open(&self.log).map_err(|e| format!("Could not open {}: {e}", self.log.display()))?;
        let mut command = Command::new(&self.program);
        command.args(&self.args).envs(self.env.iter().map(|(k, v)| (k, v))).stdin(Stdio::null()).stdout(log.try_clone().map_err(|e| e.to_string())?).stderr(log);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        command.spawn().map_err(|e| format!("{} could not start: {e}", self.what))
    }

    fn run_until_it_answers(&self) -> Result<Child, String> {
        let mut child = self.spawn()?;
        let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(2))).build().into();
        let deadline = Instant::now() + START_WAIT;
        loop {
            if agent.get(&self.ready).call().is_ok() {
                return Ok(child);
            }
            if let Ok(Some(status)) = child.try_wait() {
                return Err(format!("{} stopped as it started ({status}). Its log is {}.", self.what, self.log.display()));
            }
            if Instant::now() > deadline {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{} didn't answer in time.", self.what));
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}

/// Starts the program again whenever it stops, waiting 2 seconds the first time and up to a minute after repeated
/// stops (a run that lasted 10 minutes counts as well again).
fn keep_running(launch: &Launch, child: &Mutex<Option<Child>>, stop: &AtomicBool) {
    let mut wait = Duration::from_secs(2);
    let mut since = Instant::now();
    while !stop.load(Ordering::SeqCst) {
        std::thread::sleep(Duration::from_millis(500));
        let stopped = match lock(child).as_mut() {
            Some(c) => c.try_wait().ok().flatten(),
            None => return,
        };
        let Some(status) = stopped else { continue };
        if since.elapsed() > Duration::from_secs(600) {
            wait = Duration::from_secs(2);
        }
        eprintln!("{} stopped ({status}); starting it again in {} s.", launch.what, wait.as_secs());
        let until = Instant::now() + wait;
        while Instant::now() < until {
            if stop.load(Ordering::SeqCst) {
                return;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        wait = (wait * 2).min(Duration::from_secs(60));
        since = Instant::now();
        match launch.run_until_it_answers() {
            Ok(fresh) => {
                let mut slot = lock(child);
                if stop.load(Ordering::SeqCst) || slot.is_none() {
                    let mut fresh = fresh;
                    let _ = fresh.kill();
                    let _ = fresh.wait();
                    return;
                }
                *slot = Some(fresh);
            }
            Err(e) => eprintln!("{e}"),
        }
    }
}

/// The chat's server name: the one kept in `dir` (and `asked`, if given, must be it), or `asked` or the default,
/// kept from now on.
fn server_name(dir: &Path, asked: Option<&str>) -> Result<String, String> {
    let file = dir.join("server-name");
    let kept = std::fs::read_to_string(&file).ok().map(|t| t.trim().to_owned()).filter(|t| !t.is_empty());
    if let Some(asked) = asked {
        let ok = !asked.is_empty() && asked.len() <= 255 && asked.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == ':');
        if !ok {
            return Err("--chat-name takes a host name, like chat.example.com.".into());
        }
    }
    match (kept, asked) {
        (Some(kept), Some(asked)) if kept != asked => Err(format!("This server's chat is named {kept}; it can't be renamed {asked}, since every chat account's id ends with its name.")),
        (Some(kept), _) => Ok(kept),
        (None, asked) => {
            let name = asked.unwrap_or(DEFAULT_NAME).to_owned();
            mobius_save::whole(&file, &name).map_err(|e| format!("Could not keep the chat's name: {e}"))?;
            Ok(name)
        }
    }
}

/// A random secret kept in `file` (made the first time, readable only by this account on Unix).
fn secret(file: &Path) -> Result<String, String> {
    if let Ok(t) = std::fs::read_to_string(file) {
        if t.trim().len() >= 32 {
            return Ok(t.trim().to_owned());
        }
    }
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    mobius_save::whole(file, &token).map_err(|e| format!("Could not keep {}: {e}", file.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o600));
    }
    Ok(token)
}

/// The port a program listens on, kept in `dir/name`: the same each time while it is free.
fn port(dir: &Path, name: &str) -> Result<u16, String> {
    kept_port(dir, name, |port| std::net::TcpListener::bind(("127.0.0.1", port)).is_ok())
}

/// `port`, with whether a port is free asked of `free`, so a test does not race other tests for ports.
fn kept_port(dir: &Path, name: &str, free: impl Fn(u16) -> bool) -> Result<u16, String> {
    let file = dir.join(name);
    if let Some(port) = std::fs::read_to_string(&file).ok().and_then(|t| t.trim().parse::<u16>().ok()) {
        if free(port) {
            return Ok(port);
        }
    }
    let port = std::net::TcpListener::bind(("127.0.0.1", 0)).and_then(|l| l.local_addr()).map_err(|e| format!("No port was free: {e}"))?.port();
    mobius_save::whole(&file, port.to_string()).map_err(|e| format!("Could not keep {}: {e}", file.display()))?;
    Ok(port)
}

/// The program `name` in `dir`, downloaded from `release` the first time and checked against `sha` before it is
/// unpacked. A download that doesn't match is removed and never run.
fn fetch(dir: &Path, release: &str, file: &str, sha: &str, name: &str) -> Result<PathBuf, String> {
    let program = dir.join(format!("{name}{}", std::env::consts::EXE_SUFFIX));
    if program.is_file() {
        return Ok(program);
    }
    println!("Downloading {name} (once)…");
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(15))).timeout_recv_body(Some(Duration::from_secs(120))).build().into();
    let mut response = agent.get(&format!("{release}{file}")).call().map_err(|e| format!("{name} could not be downloaded: {e}"))?;
    let packed = dir.join(format!("{name}.gz.part"));
    let mut out = std::fs::File::create(&packed).map_err(|e| format!("Could not save {name}: {e}"))?;
    let mut reader = response.body_mut().with_config().limit(MAX_BYTES).reader();
    let (mut hasher, mut buffer) = (Sha256::new(), vec![0u8; 256 * 1024]);
    loop {
        let n = reader.read(&mut buffer).map_err(|e| format!("The download of {name} was cut off: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
        out.write_all(&buffer[..n]).map_err(|e| format!("Could not save {name}: {e}"))?;
    }
    drop(out);
    let got: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if got != sha {
        let _ = std::fs::remove_file(&packed);
        return Err(format!("The {name} that was downloaded isn't the one Mobius expects, so it wasn't used."));
    }
    let part = dir.join(format!("{name}.part"));
    let unpacked = std::fs::File::open(&packed).and_then(|f| {
        let mut gz = flate2::read::GzDecoder::new(f).take(MAX_BYTES * 8);
        let mut to = std::fs::File::create(&part)?;
        std::io::copy(&mut gz, &mut to)?;
        to.sync_all()
    });
    let _ = std::fs::remove_file(&packed);
    unpacked.map_err(|e| format!("Could not unpack {name}: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o755)).map_err(|e| format!("Could not unpack {name}: {e}"))?;
    }
    std::fs::rename(&part, &program).map_err(|e| format!("Could not unpack {name}: {e}"))?;
    Ok(program)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    /// Serves `body` once for any request on 127.0.0.1, and gives the address.
    fn serve_once(body: Vec<u8>) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let at = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            if let Ok((mut s, _)) = listener.accept() {
                let mut req = [0u8; 4096];
                let _ = s.read(&mut req);
                let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = s.write_all(&body);
            }
        });
        format!("http://{at}/")
    }

    fn gz(bytes: &[u8]) -> Vec<u8> {
        let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        e.write_all(bytes).unwrap();
        e.finish().unwrap()
    }

    fn sha(bytes: &[u8]) -> String {
        Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
    }

    #[test]
    fn a_download_is_used_only_when_it_matches_its_pin() {
        let dir = tempfile::tempdir().unwrap();
        let packed = gz(b"pretend homeserver");
        let wrong = fetch(dir.path(), &serve_once(packed.clone()), "hs.gz", &sha(b"something else"), "hs").unwrap_err();
        assert!(wrong.contains("isn't the one"), "{wrong}");
        assert!(std::fs::read_dir(dir.path()).unwrap().next().is_none(), "nothing is left from a download that didn't match");
        let program = fetch(dir.path(), &serve_once(packed.clone()), "hs.gz", &sha(&packed), "hs").unwrap();
        assert_eq!(std::fs::read(&program).unwrap(), b"pretend homeserver");
        // Already here: not fetched again (nothing is serving now).
        assert_eq!(fetch(dir.path(), "http://127.0.0.1:9/", "hs.gz", "x", "hs").unwrap(), program);
    }

    #[test]
    fn the_chat_keeps_its_first_name() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(server_name(dir.path(), None).unwrap(), DEFAULT_NAME);
        assert_eq!(server_name(dir.path(), Some(DEFAULT_NAME)).unwrap(), DEFAULT_NAME);
        let renamed = server_name(dir.path(), Some("chat.example.com")).unwrap_err();
        assert!(renamed.contains("can't be renamed"), "{renamed}");
        let other = tempfile::tempdir().unwrap();
        assert_eq!(server_name(other.path(), Some("chat.example.com")).unwrap(), "chat.example.com");
        assert!(server_name(tempfile::tempdir().unwrap().path(), Some("no spaces please")).is_err());
    }

    #[test]
    fn the_token_and_port_stay_the_same_between_starts() {
        let dir = tempfile::tempdir().unwrap();
        let token = secret(&dir.path().join("registration-token")).unwrap();
        assert_eq!(token.len(), 48);
        assert_eq!(secret(&dir.path().join("registration-token")).unwrap(), token);
        // Whether a port is free is asked of the test, not the machine: other tests take ports meanwhile.
        let first = kept_port(dir.path(), "port", |_| true).unwrap();
        assert_eq!(kept_port(dir.path(), "port", |_| true).unwrap(), first);
    }

    #[test]
    fn calls_settings_keep_signalling_on_this_computer() {
        let net = CallsNet::default();
        let found = calls_config(7000, &net, true);
        assert!(found.contains("port: 7000\nbind_addresses: [\"127.0.0.1\"]") && found.contains("tcp_port: 7881") && found.contains("udp_port: 7882"), "{found}");
        assert!(found.contains("use_external_ip: true") && !found.contains("keys"), "the secret is never written in the settings: {found}");
        assert!(calls_config(7000, &net, false).contains("use_external_ip: false"));
        let given = calls_config(7000, &CallsNet { ip: Some("203.0.113.9".into()), ..net }, true);
        assert!(given.contains("node_ip: 203.0.113.9") && !given.contains("use_external_ip"), "{given}");
    }

    #[cfg(unix)]
    #[test]
    fn a_homeserver_that_stops_at_once_says_where_its_log_is() {
        let dir = tempfile::tempdir().unwrap();
        let failed = BuiltIn::start(dir.path(), Some(PathBuf::from("/bin/false")), None).err().unwrap();
        assert!(failed.contains("stopped as it started") && failed.contains("chat.log"), "{failed}");
        let missing = BuiltIn::start(dir.path(), Some(dir.path().join("nope")), None).err().unwrap();
        assert!(missing.contains("There is no program"), "{missing}");
    }
}
