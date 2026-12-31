//! Looking for a newer Mobius, bringing it here and starting its installer.
//!
//! What is out is in `latest.json`, beside the newest release. A download counts only when it carries Mobius's own
//! signature (minisign) for the very version `latest.json` names: neither a changed file, nor another's, nor an older
//! release passed off as a new one gets as far as being started. The same feed, key and way of starting the installer
//! as Tauri's updater, which Mobius up to 0.1.55 has.
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine as _;
use minisign_verify::{PublicKey, Signature};
use semver::Version;
use serde_json::Value;

use crate::background;

/// Where releases say what is newest.
pub const FEED: &str = "https://github.com/BevActual/mobius/releases/latest/download/latest.json";
/// The public half of the key every release is signed with. Mobius already installed takes nothing signed with another,
/// so it never changes.
pub const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDJGRjREMEZCNDk4MTI4QzkKUldUSktJRkorOUQwTCtLcHhpWUI5QlpreTRWajc2N3dWeGVXRklmUXlmcnVxYklWQ3dJV2kvazkK";
/// `latest.json` is a few hundred bytes; more than this isn't it.
const FEED_AT_MOST: usize = 1024 * 1024;

/// This computer's name in the feed.
fn this_system() -> String {
    let os = if cfg!(target_os = "macos") { "darwin" } else { std::env::consts::OS };
    format!("{os}-{}", std::env::consts::ARCH)
}

/// A newer version there is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Newer {
    pub version: String,
    url: String,
    signature: String,
}

/// A newer version that is here, and was signed for.
#[derive(Debug)]
pub struct Installer {
    newer: Newer,
    file: PathBuf,
}

/// The feed for this Mobius: the releases' own, or in a test the one it was given.
pub fn address(test_mode: bool) -> String {
    std::env::var("MOBIUS_UPDATE_FEED").ok().filter(|_| test_mode).unwrap_or_else(|| FEED.to_owned())
}

/// How long a server may say nothing before it is given up on. The whole download takes as long as it takes.
const SILENT_AT_MOST: Duration = Duration::from_secs(60);

/// Asks for `url` through the proxy the system is set to, trusting whom the system trusts: behind an office's proxy, or
/// an antivirus that opens secure connections, updates would otherwise stop without a word.
async fn ask(url: &str, kind: &str, within: Option<Duration>, silent: Duration) -> Result<reqwest::Response, String> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // Fails only when another part chose one just now, which is as good.
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let mut client = reqwest::Client::builder().user_agent("Mobius").connect_timeout(Duration::from_secs(20)).read_timeout(silent);
    if let Some(within) = within {
        client = client.timeout(within);
    }
    let answer = client.build().map_err(said)?.get(url).header("Accept", kind).send().await.map_err(said)?;
    answer.error_for_status().map_err(said)
}

/// A failure of the network in words to show; the whole of it goes to the log.
fn said(e: reqwest::Error) -> String {
    let mut whole = e.to_string();
    let mut under = std::error::Error::source(&e);
    while let Some(cause) = under {
        whole.push_str(&format!(": {cause}"));
        under = cause.source();
    }
    eprintln!("[updates] {whole}");
    match e.status() {
        Some(status) => format!("The place updates come from answered {}.", status.as_u16()),
        None if e.is_timeout() => "The place updates come from stopped answering.".to_owned(),
        None if e.is_connect() => "The place updates come from can't be reached.".to_owned(),
        None => "The download stopped.".to_owned(),
    }
}

/// A failure of the disk in words to show.
fn on_disk(e: &std::io::Error, needed: Option<u64>) -> String {
    match needed {
        Some(needed) if e.kind() == std::io::ErrorKind::StorageFull => format!("There isn't enough room on this disk for the update: it needs {} MB for a moment, and as much again to install.", needed.div_ceil(1_000_000)),
        None if e.kind() == std::io::ErrorKind::StorageFull => "There isn't enough room on this disk for the update.".to_owned(),
        _ => format!("The update could not be kept: {e}"),
    }
}

/// What the feed has that is newer than `current`, asked `within` this long. `None` when this is the newest.
pub fn look(feed: &str, current: &str, within: Duration) -> Result<Option<Newer>, String> {
    let text = background::block_on(async {
        let mut answer = ask(feed, "application/json", Some(within), within).await?;
        let mut text = Vec::new();
        while let Some(part) = answer.chunk().await.map_err(said)? {
            text.extend_from_slice(&part);
            if text.len() > FEED_AT_MOST {
                return Err("What is newest couldn't be read.".to_owned());
            }
        }
        Ok(text)
    })?;
    newer_in(&text, current, &this_system())
}

fn newer_in(feed: &[u8], current: &str, system: &str) -> Result<Option<Newer>, String> {
    let odd = || "What is newest couldn't be read.".to_owned();
    let feed: Value = serde_json::from_slice(feed.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(feed)).map_err(|_| odd())?;
    let named = feed["version"].as_str().ok_or_else(odd)?.trim_start_matches('v');
    let (named, current) = (Version::parse(named).map_err(|_| odd())?, Version::parse(current).map_err(|e| e.to_string())?);
    if named <= current {
        return Ok(None);
    }
    let here = &feed["platforms"][system];
    match (here["url"].as_str(), here["signature"].as_str()) {
        (Some(url), Some(signature)) => Ok(Some(Newer { version: named.to_string(), url: url.to_owned(), signature: signature.to_owned() })),
        _ => Err(format!("Mobius {named} is out, but not as an update for this system. Look for it at github.com/BevActual/mobius/releases.")),
    }
}

/// Where a download waits to be installed: the person's temporary folder, so a copy of their data never carries it. A
/// test has its own, or it would throw away the update the person's Mobius has waiting.
pub fn waiting_place(test_mode: bool) -> PathBuf {
    std::env::temp_dir().join(if test_mode { format!("Mobius-update-test-{}", std::process::id()) } else { "Mobius-update".to_owned() })
}

impl Newer {
    /// Brings it into `folder`, saying how far it is (bytes so far, and in all when known). What was there before goes.
    pub fn download(self, folder: &Path, key: &str, mut progress: impl FnMut(u64, Option<u64>)) -> Result<Installer, String> {
        let _ = std::fs::remove_dir_all(folder);
        std::fs::create_dir_all(folder).map_err(|e| on_disk(&e, None))?;
        let file = folder.join(format!("Mobius-{}-setup.exe", self.version));
        let arrived = self.fetch(&file, SILENT_AT_MOST, &mut progress).and_then(|()| signed(&file, &self, key));
        if let Err(problem) = arrived {
            let _ = std::fs::remove_dir_all(folder);
            return Err(problem);
        }
        Ok(Installer { newer: self, file })
    }

    fn fetch(&self, file: &Path, silent: Duration, progress: &mut impl FnMut(u64, Option<u64>)) -> Result<(), String> {
        let mut to = std::fs::File::create(file).map_err(|e| on_disk(&e, None))?;
        background::block_on(async {
            let mut answer = ask(&self.url, "application/octet-stream", None, silent).await?;
            let (total, mut here) = (answer.content_length(), 0);
            while let Some(part) = answer.chunk().await.map_err(said)? {
                to.write_all(&part).map_err(|e| on_disk(&e, total))?;
                here += part.len() as u64;
                progress(here, total);
            }
            if total.is_some_and(|total| total != here) {
                return Err("The download stopped before its end.".to_owned());
            }
            to.sync_all().map_err(|e| on_disk(&e, total))
        })
    }
}

/// Whether `file` is the version `newer` names, signed with `key`.
fn signed(file: &Path, newer: &Newer, key: &str) -> Result<(), String> {
    let not_ours = || "What was downloaded isn't signed as Mobius, so it was not used.".to_owned();
    let text = |b64: &str| base64::engine::general_purpose::STANDARD.decode(b64).ok().and_then(|bytes| String::from_utf8(bytes).ok()).ok_or_else(not_ours);
    let key = PublicKey::decode(&text(key)?).map_err(|_| not_ours())?;
    let signature = Signature::decode(&text(&newer.signature)?).map_err(|_| not_ours())?;
    let mut check = key.verify_stream(&signature).map_err(|_| not_ours())?;
    let mut from = std::fs::File::open(file).map_err(|e| e.to_string())?;
    let mut buffer = vec![0; 128 * 1024];
    loop {
        let read = from.read(&mut buffer).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        check.update(&buffer[..read]);
    }
    check.finalize().map_err(|_| not_ours())?;
    // Only now may the comment be believed: the signature covers it. It names the version, so an older release can't be
    // offered as a newer one.
    match signature.trusted_comment().split('\t').find_map(|part| part.strip_prefix("version:")) {
        Some(version) if version.trim_start_matches('v') == newer.version => Ok(()),
        _ => Err(format!("What was downloaded isn't Mobius {}, so it was not used.", newer.version)),
    }
}

impl Installer {
    pub fn version(&self) -> &str {
        &self.newer.version
    }

    /// Whether the file is still what was downloaded and checked: it may have waited for days.
    pub fn is_whole(&self, key: &str) -> bool {
        signed(&self.file, &self.newer, key).is_ok()
    }

    /// Throws the file away.
    pub fn discard(self) {
        let _ = std::fs::remove_file(self.file);
    }

    /// Starts it, and Mobius should then end at once: it waits for that, replaces the files and starts Mobius again with
    /// the arguments this one had. The file is checked once more.
    pub fn start(&self, key: &str) -> Result<(), String> {
        signed(&self.file, &self.newer, key)?;
        let args = installer_arguments(&std::env::args().skip(1).collect::<Vec<_>>());
        // A test copy would replace the Mobius the person has.
        if std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1") {
            return Err(format!("A test starts no installer. It would be: {} {args}", self.file.display()));
        }
        start(&self.file, &args)
    }
}

/// What the installer is started with: its small window and no questions, an update, start Mobius after, and Mobius's own
/// arguments.
fn installer_arguments(own: &[String]) -> String {
    let own = own.iter().map(|arg| format!(" {}", quoted(arg))).collect::<String>();
    format!("/P /UPDATE /R /ARGS{own}")
}

/// One argument as Windows programs read it. Also quoted when it holds a `/`, or the installer takes it for its own.
fn quoted(arg: &str) -> String {
    let mut out = String::new();
    let mut slashes = 0;
    for c in arg.chars() {
        if c == '"' {
            out.push_str(&"\\".repeat(slashes + 1));
        }
        slashes = if c == '\\' { slashes + 1 } else { 0 };
        out.push(c);
    }
    if arg.is_empty() || arg.contains([' ', '\t', '/']) {
        return format!("\"{out}{}\"", "\\".repeat(slashes));
    }
    out
}

#[cfg(windows)]
fn start(file: &Path, args: &str) -> Result<(), String> {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOW;
    use windows::core::{HSTRING, w};
    // SAFETY: every text outlives the call.
    let started = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(file.as_os_str()), &HSTRING::from(args), None, SW_SHOW) };
    // Above 32 it has started; the rest are Windows' reasons why not.
    if started.0 as isize > 32 { Ok(()) } else { Err(format!("The installer could not be started: {}", std::io::Error::last_os_error())) }
}

/// Nothing in the feed is for these systems yet, so nothing gets here.
#[cfg(not(windows))]
fn start(_file: &Path, _args: &str) -> Result<(), String> {
    Err("Mobius doesn't install updates by itself on this system yet.".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::BufRead;

    const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

    /// A key made for the test, and `bytes` signed with it as the release signs: the public key and the signature.
    fn sign(bytes: &[u8], comment: &str) -> (String, String) {
        let pair = minisign::KeyPair::generate_unencrypted_keypair(minisign::KeyAlgorithm::Ed25519).unwrap();
        let signature = minisign::sign(None, &pair.sk, bytes, Some(comment), None).unwrap();
        (B64.encode(pair.pk.to_box().unwrap().to_string()), B64.encode(signature.to_string()))
    }

    /// A server that answers one request with `body`, saying it is `length` long.
    fn serve(body: &'static [u8], length: usize) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut asked, _) = listener.accept().unwrap();
            let mut lines = std::io::BufReader::new(asked.try_clone().unwrap()).lines();
            while lines.next().is_some_and(|line| line.is_ok_and(|line| !line.is_empty())) {}
            let _ = asked.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n").as_bytes());
            let _ = asked.write_all(body);
        });
        address
    }

    const BODY: &[u8] = b"MZ the installer";
    const COMMENT: &str = "timestamp:1798667729\tfile:Mobius_9.0.0_x64-setup.exe\tversion:9.0.0";

    fn newer(url: String, signature: String) -> Newer {
        Newer { version: "9.0.0".into(), url, signature }
    }

    #[test]
    fn what_is_signed_for_that_version_is_kept_until_it_is_installed() {
        let dir = tempfile::tempdir().unwrap();
        let (key, signature) = sign(BODY, COMMENT);
        let mut far = Vec::new();
        let place = dir.path().join("update");
        let here = newer(serve(BODY, BODY.len()), signature).download(&place, &key, |at, of| far.push((at, of))).unwrap();
        assert_eq!(std::fs::read(&here.file).unwrap(), BODY);
        assert_eq!(far.last(), Some(&(BODY.len() as u64, Some(BODY.len() as u64))));
        assert_eq!(here.version(), "9.0.0");
        // Changed while it waited: not started.
        std::fs::write(&here.file, b"MZ something else").unwrap();
        assert!(here.start(&key).unwrap_err().contains("isn't signed as Mobius"));
    }

    #[test]
    fn a_changed_file_another_key_an_older_version_and_a_cut_download_are_each_refused() {
        let dir = tempfile::tempdir().unwrap();
        let (key, signature) = sign(BODY, COMMENT);
        let place = dir.path().join("update");
        let refused = |url: String, signature: &str, key: &str| {
            let why = newer(url, signature.to_owned()).download(&place, key, |_, _| {}).unwrap_err();
            assert!(!place.exists(), "nothing of it stays: {why}");
            why
        };
        let whole = || serve(BODY, BODY.len());
        assert!(refused(serve(b"MZ the 1nstaller", BODY.len()), &signature, &key).contains("isn't signed as Mobius"));
        assert!(refused(whole(), &signature, &sign(BODY, COMMENT).0).contains("isn't signed as Mobius"));
        assert!(refused(whole(), &signature, KEY).contains("isn't signed as Mobius"));
        assert!(refused(whole(), "not a signature", &key).contains("isn't signed as Mobius"));
        // Rightly signed, but as an older release, or without saying which.
        for comment in ["timestamp:1\tfile:a.exe\tversion:0.1.54", "timestamp:1\tfile:a.exe"] {
            let (key, signature) = sign(BODY, comment);
            assert!(refused(whole(), &signature, &key).contains("isn't Mobius 9.0.0"));
        }
        assert!(refused(serve(&BODY[..5], BODY.len()), &signature, &key).contains("stopped"));
    }

    #[test]
    fn a_server_that_goes_quiet_is_given_up_on() {
        let dir = tempfile::tempdir().unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let (over, wait) = std::sync::mpsc::channel::<()>();
        let quiet = std::thread::spawn(move || {
            let (mut asked, _) = listener.accept().unwrap();
            let mut lines = std::io::BufReader::new(asked.try_clone().unwrap()).lines();
            while lines.next().is_some_and(|line| line.is_ok_and(|line| !line.is_empty())) {}
            let _ = asked.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\nMZ");
            // Open and silent for as long as the test looks.
            let _ = wait.recv();
        });
        let mut far = 0;
        let why = newer(url, String::new()).fetch(&dir.path().join("setup.exe"), Duration::from_millis(300), &mut |at, _| far = at).unwrap_err();
        drop(over);
        quiet.join().unwrap();
        assert_eq!((far, why.as_str()), (2, "The place updates come from stopped answering."));
    }

    #[test]
    fn what_goes_wrong_is_said_in_words() {
        let nobody = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        assert_eq!(look(&format!("http://{nobody}/"), "0.1.54", Duration::from_secs(5)).unwrap_err(), "The place updates come from can't be reached.");
        let full = std::io::Error::from(std::io::ErrorKind::StorageFull);
        assert!(on_disk(&full, Some(219_801_160)).contains("needs 220 MB"));
        assert_ne!(waiting_place(true), waiting_place(false));
    }

    #[test]
    fn only_a_higher_version_is_newer() {
        let feed = |version: &str| format!("\u{feff}{{\"version\":\"{version}\",\"platforms\":{{\"windows-x86_64\":{{\"url\":\"https://a.example/x.exe\",\"signature\":\"s\"}}}}}}");
        let look = |version: &str, system: &str| newer_in(feed(version).as_bytes(), "0.1.54", system);
        assert_eq!(look("0.1.54", "windows-x86_64"), Ok(None));
        assert_eq!(look("0.1.9", "windows-x86_64"), Ok(None));
        assert_eq!(look("v0.1.100", "windows-x86_64").unwrap().unwrap().version, "0.1.100");
        assert_eq!(look("0.1.54", "linux-x86_64"), Ok(None));
        assert!(look("0.2.0", "linux-x86_64").unwrap_err().contains("not as an update for this system"));
        assert!(newer_in(b"<html>", "0.1.54", "windows-x86_64").is_err());
        assert!(newer_in(b"{}", "0.1.54", "windows-x86_64").is_err());
    }

    #[test]
    fn the_installer_gets_the_line_every_mobius_has_given_it() {
        let line = |own: &[&str]| installer_arguments(&own.iter().map(|a| (*a).to_owned()).collect::<Vec<_>>());
        assert_eq!(line(&[]), "/P /UPDATE /R /ARGS");
        assert_eq!(line(&["--hidden"]), "/P /UPDATE /R /ARGS --hidden");
        assert_eq!(line(&["https://a.example/x", "C:\\My files\\"]), r#"/P /UPDATE /R /ARGS "https://a.example/x" "C:\My files\\""#);
        assert_eq!(line(&[r#"say "hi""#]), r#"/P /UPDATE /R /ARGS "say \"hi\"""#);
    }

    #[test]
    fn the_key_and_the_feed_are_the_ones_every_mobius_has() {
        // Written out again on purpose: a change to either leaves everyone who has Mobius without updates.
        assert_eq!(KEY, "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDJGRjREMEZCNDk4MTI4QzkKUldUSktJRkorOUQwTCtLcHhpWUI5QlpreTRWajc2N3dWeGVXRklmUXlmcnVxYklWQ3dJV2kvazkK");
        // What a release checks its own key against (crates/mobius-sign).
        let product: Value = serde_json::from_str(include_str!("../product.json")).unwrap();
        assert_eq!(product["updateKey"], KEY);
        assert_eq!(product["identifier"], crate::native::IDENTIFIER);
        assert_eq!(FEED, "https://github.com/BevActual/mobius/releases/latest/download/latest.json");
    }

    /// The real address, by hand: through this computer's proxy and with its certificates.
    #[test]
    #[ignore = "asks github.com"]
    fn the_real_feed_answers() {
        match look(FEED, "0.1.0", Duration::from_secs(30)) {
            Ok(newer) => assert!(newer.is_some()),
            Err(why) => assert!(why.contains("is out, but not as an update for this system"), "{why}"),
        }
    }

    /// The real thing, by hand: MOBIUS_REAL_FEED (a `latest.json`) and MOBIUS_REAL_SETUP (its installer) as files.
    #[test]
    #[ignore = "needs a published installer (220 MB)"]
    fn a_published_release_is_taken() {
        let feed = std::fs::read(std::env::var("MOBIUS_REAL_FEED").unwrap()).unwrap();
        let newer = newer_in(&feed, "0.1.0", "windows-x86_64").unwrap().unwrap();
        signed(Path::new(&std::env::var("MOBIUS_REAL_SETUP").unwrap()), &newer, KEY).unwrap();
    }
}
