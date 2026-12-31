//! Remote folders in Code: a project whose files live on another machine over SSH, or in WSL on Windows. Code keeps a
//! copy of the folder in `<workspace>/code/<name>` (so the editor, search and language servers work on real files) and:
//! - copies it from the remote when opened and on Pull (`tar` over the connection);
//! - writes each saved file back at once;
//! - runs the project's commands (tests, the Console, tasks, the terminal in it) there, in the same folder.
//!
//! The connection is the system's own `ssh` (OpenSSH, with the person's keys and config) or `wsl.exe`; Mobius keeps no
//! passwords. A project is remote when its folder holds `.mobius-remote.json`.

use serde_json::{json, Value};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub const MARKER: &str = ".mobius-remote.json";
/// Not copied from the remote: installed packages and build output, which belong to the machine they were made on.
const SKIP: [&str; 5] = ["node_modules", "target", ".venv", "venv", "__pycache__"];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Remote {
    /// `ssh` (target: `user@host`, or a Host from ~/.ssh/config) or `wsl` (target: a distribution; empty for the default).
    pub kind: String,
    pub target: String,
    /// The folder on the remote, absolute.
    pub path: String,
}

impl Remote {
    pub fn to_json(&self) -> Value {
        json!({ "kind": self.kind, "target": self.target, "path": self.path })
    }

    /// What a person sees: `ssh dev@box:/srv/app` or `WSL Ubuntu:/home/me/app`.
    pub fn label(&self) -> String {
        if self.kind == "wsl" { format!("WSL {}:{}", if self.target.is_empty() { "default" } else { &self.target }, self.path) } else { format!("{}:{}", self.target, self.path) }
    }
}

/// A word for a POSIX shell, in single quotes.
pub fn quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

fn target_ok(kind: &str, target: &str) -> bool {
    match kind {
        // A host, user@host or config alias; never something ssh would read as an option.
        "ssh" => !target.is_empty() && !target.starts_with('-') && target.len() <= 200 && target.chars().all(|c| c.is_ascii_alphanumeric() || "@.-_:[]".contains(c)),
        // A stand-in for tests: this computer's own shell.
        "local" => cfg!(test) || std::env::var_os("MOBIUS_REMOTE_LOCAL").is_some(),
        "wsl" => target.len() <= 100 && !target.starts_with('-') && target.chars().all(|c| c.is_ascii_alphanumeric() || ".-_".contains(c)),
        _ => false,
    }
}

/// Checks what a person typed for a remote folder.
pub fn remote_of(kind: &str, target: &str, path: &str) -> Result<Remote, String> {
    let (kind, target, path) = (kind.trim(), target.trim(), path.trim().trim_end_matches('/'));
    if !target_ok(kind, target) {
        return Err(if kind == "ssh" { "the host is a name like dev@example.com".into() } else { "that is not a WSL distribution's name".into() });
    }
    if !path.starts_with('/') || path.contains('\0') || path.contains('\n') {
        return Err("the folder is a full path on the remote, like /home/me/app".into());
    }
    Ok(Remote { kind: kind.to_owned(), target: target.to_owned(), path: if path.is_empty() { "/".into() } else { path.to_owned() } })
}

/// The remote a project folder (or a folder inside one) belongs to, and where inside the project it is.
pub fn find(dir: &Path) -> Option<(Remote, PathBuf, String)> {
    let mut at = Some(dir);
    let mut rel: Vec<String> = vec![];
    while let Some(d) = at {
        if let Ok(text) = std::fs::read_to_string(d.join(MARKER)) {
            let v: Value = serde_json::from_str(&text).ok()?;
            let r = remote_of(v["kind"].as_str()?, v["target"].as_str().unwrap_or(""), v["path"].as_str()?).ok()?;
            rel.reverse();
            return Some((r, d.to_path_buf(), rel.join("/")));
        }
        rel.push(d.file_name()?.to_string_lossy().into_owned());
        at = d.parent();
        if rel.len() > 40 {
            return None;
        }
    }
    None
}

/// A shell script run on the remote: over ssh, or in WSL. `MOBIUS_REMOTE_LOCAL=1` (for tests) runs it on this
/// computer's own shell instead (as does the `local` kind tests use), so a "remote" is a local folder.
pub fn command(r: &Remote, script: &str) -> Command {
    if r.kind == "local" || std::env::var_os("MOBIUS_REMOTE_LOCAL").is_some() {
        let mut c = Command::new("sh");
        c.arg("-c").arg(script);
        return c;
    }
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut c = if r.kind == "wsl" {
        let mut c = Command::new("wsl.exe");
        if !r.target.is_empty() {
            c.args(["-d", &r.target]);
        }
        c.args(["--", "sh", "-c", script]);
        c
    } else {
        let mut c = Command::new("ssh");
        // Never a password prompt nobody can answer: keys (or an agent) only, and a host it knows.
        c.args(["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "--", &r.target, script]);
        c
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

/// A project's command, run on its remote in the same folder; None for a project that is not remote.
pub fn wrap(dir: &Path, line: &str) -> Option<Command> {
    let (r, _, rel) = find(dir)?;
    let at = if rel.is_empty() { r.path.clone() } else { format!("{}/{rel}", r.path) };
    // A login shell's PATH (nvm, cargo, pyenv), as a terminal there would have.
    let script = format!("cd {} && exec \"${{SHELL:-sh}}\" -lc {}", quote(&at), quote(line));
    Some(command(&r, &script))
}

fn failed(what: &str, out: &std::process::Output) -> String {
    let said = String::from_utf8_lossy(&out.stderr);
    let last = said.trim().lines().last().unwrap_or("").trim();
    if last.is_empty() { format!("{what} failed") } else { format!("{what} failed: {last}") }
}

/// Copies the remote folder into `local` (over what is there), skipping installed packages and build output. Git's own
/// folder is copied only the first time: after that, commits made here (and not pushed yet) are this copy's, never
/// replaced by the remote's.
pub fn pull(r: &Remote, local: &Path) -> Result<(), String> {
    std::fs::create_dir_all(local).map_err(|e| e.to_string())?;
    let keep_git = local.join(".git").exists();
    let skip: String = SKIP.iter().chain(if keep_git { [".git"].iter() } else { [].iter() }).map(|s| format!(" --exclude={}", quote(s))).collect();
    let out = command(r, &format!("cd {} && tar -cf -{skip} .", quote(&r.path))).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).output().map_err(|e| format!("could not connect: {e}"))?;
    if !out.status.success() {
        return Err(failed("Copying from the remote", &out));
    }
    let mut tar = Command::new("tar");
    tar.arg("-xf").arg("-").arg("-C").arg(local).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        tar.creation_flags(0x0800_0000);
    }
    let mut child = tar.spawn().map_err(|e| format!("tar would not start: {e}"))?;
    child.stdin.take().ok_or("tar would not start")?.write_all(&out.stdout).map_err(|e| e.to_string())?;
    let done = child.wait_with_output().map_err(|e| e.to_string())?;
    if !done.status.success() {
        return Err(failed("Unpacking", &done));
    }
    mobius_save::whole(local.join(MARKER), format!("{}\n", r.to_json())).map_err(|e| e.to_string())
}

/// Writes one file of the project (a path inside it, with `/`) to the remote.
pub fn push(r: &Remote, local: &Path, path: &str) -> Result<(), String> {
    if path == MARKER {
        return Ok(());
    }
    let bytes = std::fs::read(local.join(path)).map_err(|e| e.to_string())?;
    let target = format!("{}/{path}", r.path);
    let folder = target.rsplit_once('/').map_or("/", |(d, _)| d).to_owned();
    let mut child = command(r, &format!("mkdir -p {} && cat > {}", quote(&folder), quote(&target))).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e| format!("could not connect: {e}"))?;
    child.stdin.take().ok_or("could not connect")?.write_all(&bytes).map_err(|e| e.to_string())?;
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if out.status.success() { Ok(()) } else { Err(failed("Writing to the remote", &out)) }
}

/// Removes one file of the project from the remote.
pub fn remove(r: &Remote, path: &str) -> Result<(), String> {
    let out = command(r, &format!("rm -f -- {}", quote(&format!("{}/{path}", r.path)))).stdin(Stdio::null()).output().map_err(|e| format!("could not connect: {e}"))?;
    if out.status.success() { Ok(()) } else { Err(failed("Removing on the remote", &out)) }
}

/// Whether any Code project in the workspace is a remote folder.
pub fn any(workspace: &Path) -> bool {
    std::fs::read_dir(workspace.join("code")).is_ok_and(|list| list.flatten().any(|e| e.path().join(MARKER).is_file()))
}

/// Sends what Mobius changed in the workspace (paths like `code/<project>/src/a.ts`) to the remotes of the projects
/// that are remote: each file still there is written, each one gone is removed. Failures are only logged: the person
/// still has the change here, and Pull or the next save sends it.
pub fn send_changes(workspace: &Path, changed: &[String]) {
    let mut remotes: std::collections::HashMap<String, Option<(Remote, PathBuf)>> = std::collections::HashMap::new();
    for path in changed {
        let mut parts = path.splitn(3, '/');
        let (Some("code"), Some(project), Some(inner)) = (parts.next(), parts.next(), parts.next()) else { continue };
        if inner == MARKER || inner.is_empty() {
            continue;
        }
        let at = remotes.entry(project.to_owned()).or_insert_with(|| {
            let dir = workspace.join("code").join(project);
            std::fs::read_to_string(dir.join(MARKER)).ok().and_then(|_| find(&dir)).map(|(r, root, _)| (r, root))
        });
        let Some((r, root)) = at else { continue };
        let sent = if root.join(inner).is_file() { push(r, root, inner) } else { remove(r, inner) };
        if let Err(e) = sent {
            eprintln!("[code remote] {project}/{inner}: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remotes_are_checked_and_found_from_inside_a_project() {
        assert!(remote_of("ssh", "dev@box.example.com", "/srv/app").is_ok());
        assert!(remote_of("ssh", "-oProxyCommand=x", "/srv/app").is_err());
        assert!(remote_of("ssh", "box", "relative/path").is_err());
        assert!(remote_of("wsl", "", "/home/me/app").is_ok());
        assert_eq!(quote("it's"), "'it'\\''s'");
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("app");
        std::fs::create_dir_all(project.join("src/lib")).unwrap();
        std::fs::write(project.join(MARKER), r#"{"kind":"ssh","target":"box","path":"/srv/app"}"#).unwrap();
        let (r, root, rel) = find(&project.join("src/lib")).unwrap();
        assert_eq!((r.target.as_str(), root, rel.as_str()), ("box", project.clone(), "src/lib"));
        assert!(find(dir.path()).is_none());
        assert_eq!(r.label(), "box:/srv/app");
    }

    #[test]
    fn a_local_stand_in_copies_writes_and_runs_there() {
        // Safe to set here: only the remote tests read it, and each wants it on.
        let dir = tempfile::tempdir().unwrap();
        let far = dir.path().join("far");
        std::fs::create_dir_all(far.join("src")).unwrap();
        std::fs::create_dir_all(far.join("node_modules/x")).unwrap();
        std::fs::write(far.join("src/a.txt"), "hello").unwrap();
        let r = remote_of("local", "", far.to_str().unwrap()).unwrap();
        let near = dir.path().join("near");
        pull(&r, &near).unwrap();
        assert_eq!(std::fs::read_to_string(near.join("src/a.txt")).unwrap(), "hello");
        assert!(!near.join("node_modules").exists());
        // Git's folder comes the first time only; after that this copy's own is kept.
        std::fs::create_dir_all(far.join(".git")).unwrap();
        std::fs::write(far.join(".git/HEAD"), "far").unwrap();
        std::fs::create_dir_all(near.join(".git")).unwrap();
        std::fs::write(near.join(".git/HEAD"), "near").unwrap();
        pull(&r, &near).unwrap();
        assert_eq!(std::fs::read_to_string(near.join(".git/HEAD")).unwrap(), "near");
        std::fs::create_dir_all(near.join("docs")).unwrap();
        std::fs::write(near.join("docs/b.txt"), "written here").unwrap();
        push(&r, &near, "docs/b.txt").unwrap();
        assert_eq!(std::fs::read_to_string(far.join("docs/b.txt")).unwrap(), "written here");
        let out = wrap(&near.join("src"), "pwd && ls").unwrap().output().unwrap();
        let said = String::from_utf8_lossy(&out.stdout);
        assert!(said.contains("far/src") && said.contains("a.txt"), "{said}");
        remove(&r, "docs/b.txt").unwrap();
        assert!(!far.join("docs/b.txt").exists());
        // What Mobius changed in the workspace goes there too: a new file written, a removed one removed.
        let workspace = dir.path().join("ws");
        std::fs::create_dir_all(workspace.join("code")).unwrap();
        pull(&r, &workspace.join("code/app")).unwrap();
        std::fs::write(workspace.join("code/app/new.txt"), "by Mobius").unwrap();
        std::fs::remove_file(workspace.join("code/app/src/a.txt")).unwrap();
        assert!(any(&workspace));
        send_changes(&workspace, &["code/app/new.txt".into(), "code/app/src/a.txt".into(), "notes/x.md".into()]);
        assert_eq!(std::fs::read_to_string(far.join("new.txt")).unwrap(), "by Mobius");
        assert!(!far.join("src/a.txt").exists());
    }
}
