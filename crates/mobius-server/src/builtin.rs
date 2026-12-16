//! Team chat run by the server itself (`--chat-built-in`, docs/design/own-chat-and-calls.md step 1), so a team starts
//! one program instead of setting up a Matrix homeserver beside it. The homeserver is Tuwunel (Apache-2.0), the same
//! build the desktop app runs for its local space: downloaded once from Mobius's own GitHub release and checked against
//! the SHA-256 pinned below (never against anything fetched), or a copy the team names with `--tuwunel <file>`.
//!
//! It runs on 127.0.0.1 only, with federation off and its data in `<data>/chat`; the Mobius server passes chat through
//! to it as it does for a homeserver run beside it. Its registration token is made here and never leaves the server. If
//! it stops, it is started again (waiting longer each time, up to a minute); it stops when the server does.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use sha2::{Digest, Sha256};

/// Where the builds are published: a prerelease that is never Latest (`.github/workflows/homeserver.yml`).
const RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/homeserver-tuwunel-2f0587000ae5/";
/// Each computer's build and its SHA-256, as `crates/mobius-host/src/homeserver.rs` pins them. A download that doesn't
/// match is thrown away.
const BUILDS: &[(&str, &str, &str)] = &[
    ("windows-x86_64", "tuwunel-2f0587000ae5-x86_64-pc-windows-msvc.gz", "ab7442ff09c5cff6c3103589411f6e79ade2fe3c9b69a39e8c3365196a6aa221"),
    ("macos-aarch64", "tuwunel-2f0587000ae5-aarch64-apple-darwin.gz", "7fb96fbfc60dcb178b1eca3d1b471647c1737b51586a25a0a346f8a07a3fa4eb"),
    ("linux-x86_64", "tuwunel-2f0587000ae5-x86_64-unknown-linux-gnu.gz", "0bb7dcf8e49f668fa9b2c58714f100d64845d8d3ab50483d971f5b9f3a8986ce"),
    ("linux-aarch64", "tuwunel-2f0587000ae5-aarch64-unknown-linux-gnu.gz", "32692a9da4ca2af9b5a485b0b22b493e6827cc63070ed891bbb7b3d80c006221"),
];
/// The name the download is kept under: a new pin is a new file, so an old build is never run by mistake.
const PROGRAM: &str = "tuwunel-2f0587000ae5";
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
    child: Arc<Mutex<Option<Child>>>,
    stop: Arc<AtomicBool>,
}

impl BuiltIn {
    /// Starts the homeserver kept in `<data>/chat` (fetching it the first time unless `given`), waits until it answers,
    /// and keeps it running. `name` is the chat's server name; the first one used is kept, and a different one later is
    /// refused, since every account's id ends with it.
    pub fn start(data: &Path, given: Option<PathBuf>, name: Option<&str>) -> Result<BuiltIn, String> {
        let dir = data.join("chat");
        std::fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
        let name = server_name(&dir, name)?;
        let program = match given {
            Some(file) if file.is_file() => file,
            Some(file) => return Err(format!("There is no homeserver at {}.", file.display())),
            None => {
                let key = format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH);
                let Some((_, file, sha)) = BUILDS.iter().find(|(k, _, _)| *k == key) else {
                    return Err(format!("There is no built-in chat for {key} yet. Give a Tuwunel program with --tuwunel <file>, or run one beside the server and use --chat."));
                };
                fetch(&dir, RELEASE, file, sha)?
            }
        };
        let token = secret(&dir.join("registration-token"))?;
        let port = port(&dir)?;
        let url = format!("http://127.0.0.1:{port}");
        let command = Launch { program, dir: dir.clone(), name, port, token: token.clone() };
        let child = command.run_until_it_answers(&url)?;
        let child = Arc::new(Mutex::new(Some(child)));
        let stop = Arc::new(AtomicBool::new(false));
        let (watched, stopping, at) = (child.clone(), stop.clone(), url.clone());
        std::thread::Builder::new()
            .name("mobius-chat".into())
            .spawn(move || keep_running(&command, &at, &watched, &stopping))
            .map_err(|e| e.to_string())?;
        Ok(BuiltIn { url, token, child, stop })
    }
}

impl Drop for BuiltIn {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(mut child) = lock(&self.child).take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// How the homeserver is started: the same each time, so a restart finds its data, port and token.
struct Launch {
    program: PathBuf,
    dir: PathBuf,
    name: String,
    port: u16,
    token: String,
}

impl Launch {
    fn spawn(&self) -> Result<Child, String> {
        let log = std::fs::OpenOptions::new().create(true).append(true).open(self.dir.join("chat.log")).map_err(|e| format!("Could not open the chat's log: {e}"))?;
        let mut command = Command::new(&self.program);
        command
            .env("TUWUNEL_SERVER_NAME", &self.name)
            .env("TUWUNEL_DATABASE_PATH", self.dir.join("data"))
            .env("TUWUNEL_ADDRESS", "127.0.0.1")
            .env("TUWUNEL_PORT", self.port.to_string())
            .env("TUWUNEL_ALLOW_FEDERATION", "false")
            .env("TUWUNEL_ALLOW_REGISTRATION", "true")
            .env("TUWUNEL_REGISTRATION_TOKEN", &self.token)
            .env("TUWUNEL_NEW_USER_DISPLAYNAME_SUFFIX", "")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(log);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        command.spawn().map_err(|e| format!("The chat's homeserver could not start: {e}"))
    }

    fn run_until_it_answers(&self, url: &str) -> Result<Child, String> {
        let mut child = self.spawn()?;
        let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(2))).build().into();
        let deadline = Instant::now() + START_WAIT;
        loop {
            if agent.get(&format!("{url}/_matrix/client/versions")).call().is_ok() {
                return Ok(child);
            }
            if let Ok(Some(status)) = child.try_wait() {
                return Err(format!("The chat's homeserver stopped as it started ({status}). Its log is {}.", self.dir.join("chat.log").display()));
            }
            if Instant::now() > deadline {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The chat's homeserver didn't answer in time.".into());
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}

/// Starts the homeserver again whenever it stops, waiting 2 seconds the first time and up to a minute after repeated
/// stops (a run that lasted 10 minutes counts as well again).
fn keep_running(launch: &Launch, url: &str, child: &Mutex<Option<Child>>, stop: &AtomicBool) {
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
        eprintln!("The chat's homeserver stopped ({status}); starting it again in {} s.", wait.as_secs());
        let until = Instant::now() + wait;
        while Instant::now() < until {
            if stop.load(Ordering::SeqCst) {
                return;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        wait = (wait * 2).min(Duration::from_secs(60));
        since = Instant::now();
        match launch.run_until_it_answers(url) {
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
            std::fs::write(&file, &name).map_err(|e| format!("Could not keep the chat's name: {e}"))?;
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
    std::fs::write(file, &token).map_err(|e| format!("Could not keep {}: {e}", file.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o600));
    }
    Ok(token)
}

/// The port the homeserver listens on: the same each time while it is free.
fn port(dir: &Path) -> Result<u16, String> {
    let file = dir.join("port");
    if let Some(port) = std::fs::read_to_string(&file).ok().and_then(|t| t.trim().parse::<u16>().ok()) {
        if std::net::TcpListener::bind(("127.0.0.1", port)).is_ok() {
            return Ok(port);
        }
    }
    let port = std::net::TcpListener::bind(("127.0.0.1", 0)).and_then(|l| l.local_addr()).map_err(|e| format!("No port was free for the chat: {e}"))?.port();
    std::fs::write(&file, port.to_string()).map_err(|e| format!("Could not keep the chat's port: {e}"))?;
    Ok(port)
}

/// The homeserver program in `dir`, downloaded from `release` the first time and checked against `sha` before it is
/// unpacked. A download that doesn't match is removed and never run.
fn fetch(dir: &Path, release: &str, file: &str, sha: &str) -> Result<PathBuf, String> {
    let program = dir.join(format!("{PROGRAM}{}", std::env::consts::EXE_SUFFIX));
    if program.is_file() {
        return Ok(program);
    }
    println!("Downloading the chat's homeserver (once)…");
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(15))).timeout_recv_body(Some(Duration::from_secs(120))).build().into();
    let mut response = agent.get(&format!("{release}{file}")).call().map_err(|e| format!("The chat's homeserver could not be downloaded: {e}"))?;
    let packed = dir.join(format!("{PROGRAM}.gz.part"));
    let mut out = std::fs::File::create(&packed).map_err(|e| format!("Could not save the chat's homeserver: {e}"))?;
    let mut reader = response.body_mut().with_config().limit(MAX_BYTES).reader();
    let (mut hasher, mut buffer) = (Sha256::new(), vec![0u8; 256 * 1024]);
    loop {
        let n = reader.read(&mut buffer).map_err(|e| format!("The download of the chat's homeserver was cut off: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
        out.write_all(&buffer[..n]).map_err(|e| format!("Could not save the chat's homeserver: {e}"))?;
    }
    drop(out);
    let got: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if got != sha {
        let _ = std::fs::remove_file(&packed);
        return Err("The chat's homeserver that was downloaded isn't the one Mobius expects, so it wasn't used.".into());
    }
    let part = dir.join(format!("{PROGRAM}.part"));
    let unpacked = std::fs::File::open(&packed).and_then(|f| {
        let mut gz = flate2::read::GzDecoder::new(f).take(MAX_BYTES * 8);
        let mut to = std::fs::File::create(&part)?;
        std::io::copy(&mut gz, &mut to)?;
        to.sync_all()
    });
    let _ = std::fs::remove_file(&packed);
    unpacked.map_err(|e| format!("Could not unpack the chat's homeserver: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o755)).map_err(|e| format!("Could not unpack the chat's homeserver: {e}"))?;
    }
    std::fs::rename(&part, &program).map_err(|e| format!("Could not unpack the chat's homeserver: {e}"))?;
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
        let wrong = fetch(dir.path(), &serve_once(packed.clone()), "hs.gz", &sha(b"something else")).unwrap_err();
        assert!(wrong.contains("isn't the one"), "{wrong}");
        assert!(std::fs::read_dir(dir.path()).unwrap().next().is_none(), "nothing is left from a download that didn't match");
        let program = fetch(dir.path(), &serve_once(packed.clone()), "hs.gz", &sha(&packed)).unwrap();
        assert_eq!(std::fs::read(&program).unwrap(), b"pretend homeserver");
        // Already here: not fetched again (nothing is serving now).
        assert_eq!(fetch(dir.path(), "http://127.0.0.1:9/", "hs.gz", "x").unwrap(), program);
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
        let first = port(dir.path()).unwrap();
        assert_eq!(port(dir.path()).unwrap(), first);
    }

    #[cfg(unix)]
    #[test]
    fn a_homeserver_that_stops_at_once_says_where_its_log_is() {
        let dir = tempfile::tempdir().unwrap();
        let failed = BuiltIn::start(dir.path(), Some(PathBuf::from("/bin/false")), None).err().unwrap();
        assert!(failed.contains("stopped as it started") && failed.contains("chat.log"), "{failed}");
        let missing = BuiltIn::start(dir.path(), Some(dir.path().join("nope")), None).err().unwrap();
        assert!(missing.contains("There is no homeserver"), "{missing}");
    }
}
