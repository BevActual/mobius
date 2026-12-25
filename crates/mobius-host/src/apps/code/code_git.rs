//! Git for a Code project that is a repository: what changed, a commit, and a push. The project's own history is
//! used (the checkpoints the agent's turns are undone with are kept apart). The agent's `code.commit` and `code.push`
//! always go through the usual approvals; no per-app setting lets them run without asking.
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use serde_json::{Value, json};

pub fn is_git_tool(name: &str) -> bool {
    matches!(name, "code.commit" | "code.push")
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![
        json!({ "name": "code.commit", "capability": "code.commit", "resource_arg": "project",
            "description": "Commit everything changed in a Code project that is a git repository, with a short message saying what and why. The person is asked first.",
            "input_schema": { "type": "object", "properties": { "project": { "type": "string" }, "message": { "type": "string", "description": "One line, under 72 characters, then an optional paragraph." } }, "required": ["project", "message"] } }),
        json!({ "name": "code.push", "capability": "code.push", "resource_arg": "project",
            "description": "Push a Code project's current branch to its remote. The person is asked first.",
            "input_schema": { "type": "object", "properties": { "project": { "type": "string" } }, "required": ["project"] } }),
    ]
}

fn git(dir: &Path, args: &[&str], timeout: Duration) -> Result<String, String> {
    git_bytes(dir, args, timeout).map(|out| String::from_utf8_lossy(&out).trim().to_owned())
}

/// What git printed, as it printed it (a file's text keeps its last newline).
fn git_bytes(dir: &Path, args: &[&str], timeout: Duration) -> Result<Vec<u8>, String> {
    let mut done = git_given(dir, args, None, timeout);
    // Another git (the person's terminal, another editor) holds the index for a moment while it reads: these steps take
    // it before they do anything, so they can wait for it. A lock that stays is git's to explain.
    if matches!(args.first(), Some(&("add" | "commit" | "switch" | "restore" | "reset" | "rm"))) {
        for wait in [50, 100, 200, 400, 800] {
            if !done.as_ref().is_err_and(|e| e.contains("index.lock") && e.contains("File exists")) {
                break;
            }
            std::thread::sleep(Duration::from_millis(wait));
            done = git_given(dir, args, None, timeout);
        }
    }
    done
}

/// The same, with something for git to read on its input.
fn git_given(dir: &Path, args: &[&str], input: Option<Vec<u8>>, timeout: Duration) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new("git");
    cmd.args(args).current_dir(dir).stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped()).env("GIT_TERMINAL_PROMPT", "0").env("GIT_OPTIONAL_LOCKS", "0");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let started = std::time::Instant::now();
    let mut child = cmd.spawn().map_err(|_| "Git is not installed on this computer.".to_owned())?;
    if let (Some(bytes), Some(mut stdin)) = (input, child.stdin.take()) {
        // Written on a thread of its own, so a git that answers while it reads cannot hold both up.
        std::thread::spawn(move || {
            use std::io::Write;
            let _ = stdin.write_all(&bytes);
        });
    }
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(child.wait_with_output());
    });
    let out = rx.recv_timeout(timeout).map_err(|_| "Git took too long.".to_owned())?.map_err(|e| e.to_string())?;
    let took = started.elapsed();
    if took > Duration::from_secs(1) {
        eprintln!("[mobius] git {} took {} ms", args.first().unwrap_or(&""), took.as_millis());
    }
    let text = |b: &[u8]| String::from_utf8_lossy(b).trim().to_owned();
    if out.status.success() {
        Ok(out.stdout)
    } else {
        let err = text(&out.stderr);
        Err(if err.is_empty() { text(&out.stdout) } else { err }.chars().take(2000).collect())
    }
}

const QUICK: Duration = Duration::from_secs(20);
/// A rebase may replay many commits.
const REPLAY: Duration = Duration::from_secs(120);

/// What git said went wrong, as one line for the person: its hints and its `error:` left out.
fn plainly(said: &str, otherwise: &str) -> String {
    said.lines().find(|l| !l.trim().is_empty() && !l.starts_with("hint:")).unwrap_or(otherwise).trim_start_matches("error: ").trim_start_matches("fatal: ").to_owned()
}

/// Whether the project is a repository, its branch, and its changed files (`M`, `A`, `D`, `?`...). One git call:
/// on Windows each one costs a process start, and Code reads this after every save and commit.
pub fn status(dir: &Path) -> Value {
    if !dir.join(".git").exists() {
        return json!({ "repo": false });
    }
    let out = git(dir, &["status", "--porcelain=v1", "--branch", "--untracked-files=all"], QUICK).unwrap_or_default();
    let mut lines = out.lines();
    let (branch, ahead, behind) = lines.next().and_then(|l| l.strip_prefix("## ")).map(branch_line).unwrap_or_default();
    let changes: Vec<Value> = lines
        .filter(|l| l.len() > 3)
        .take(500)
        // `staged`: some of it is in the next commit (the index column); `unstaged`: some of it is not yet.
        .map(|l| {
            let (x, y) = (l.as_bytes()[0], l.as_bytes()[1]);
            json!({ "status": l[..2].trim(), "path": l[3..].trim_matches('"'), "staged": x != b' ' && x != b'?', "unstaged": y != b' ' })
        })
        .collect();
    json!({ "repo": true, "branch": branch, "changes": changes, "ahead": ahead, "behind": behind, "doing": doing(dir), "head": head(dir) })
}

/// Where git keeps this checkout's own state: `.git`, or for a worktree the folder its `.git` file names.
fn git_dir(dir: &Path) -> PathBuf {
    let g = dir.join(".git");
    match std::fs::read_to_string(&g).ok().and_then(|t| t.trim().strip_prefix("gitdir:").map(|p| dir.join(p.trim()))) {
        Some(own) => own,
        None => g,
    }
}

/// The last commit's id, read from git's files (no process to start), so History knows when there is something new to
/// read. Null when git keeps the branch packed; it is written out again by the next commit.
fn head(dir: &Path) -> Option<String> {
    let g = git_dir(dir);
    let read = |p: PathBuf| std::fs::read_to_string(p).ok().map(|t| t.trim().to_owned());
    let at = read(g.join("HEAD"))?;
    let Some(branch) = at.strip_prefix("ref: ") else { return Some(at) };
    // A worktree's branches are in the repository it belongs to.
    let shared = read(g.join("commondir")).map_or_else(|| g.clone(), |c| g.join(c));
    read(shared.join(branch))
}

/// What git is in the middle of, when it is: a merge, a rebase, a cherry-pick or a revert, with what it brings in.
/// Null when nothing is going on.
fn doing(dir: &Path) -> Value {
    let g = git_dir(dir);
    let read = |name: &str| std::fs::read_to_string(g.join(name)).ok().map(|t| t.trim().to_owned());
    if g.join("MERGE_HEAD").is_file() {
        // `Merge branch 'feature'` (or `... into main`), else the commit merged.
        let msg = read("MERGE_MSG").unwrap_or_default();
        let from = msg.lines().next().and_then(|l| l.split('\'').nth(1)).map(str::to_owned).or_else(|| read("MERGE_HEAD").map(|h| h.chars().take(7).collect()));
        return json!({ "kind": "merge", "from": from });
    }
    for folder in ["rebase-merge", "rebase-apply"] {
        if g.join(folder).is_dir() {
            let onto = read(&format!("{folder}/onto")).map(|h| h.chars().take(7).collect::<String>());
            return json!({ "kind": "rebase", "from": onto });
        }
    }
    if g.join("CHERRY_PICK_HEAD").is_file() {
        return json!({ "kind": "cherry-pick", "from": read("CHERRY_PICK_HEAD").map(|h| h.chars().take(7).collect::<String>()) });
    }
    if g.join("REVERT_HEAD").is_file() {
        return json!({ "kind": "revert", "from": read("REVERT_HEAD").map(|h| h.chars().take(7).collect::<String>()) });
    }
    Value::Null
}

/// The files git has in conflict now.
fn conflicted(dir: &Path) -> Vec<String> {
    git(dir, &["diff", "--name-only", "--diff-filter=U"], QUICK).unwrap_or_default().lines().filter(|l| !l.is_empty()).map(str::to_owned).collect()
}

/// Merges a branch into the current one. When files conflict the merge stays open (`conflicts` says how many) for the
/// person to settle each, then finish or abort it.
pub fn merge(dir: &Path, name: &str) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    let name = name.trim();
    branch_ok(dir, name)?;
    match git(dir, &["merge", "--no-edit", name], QUICK) {
        Ok(_) => Ok(json!({ "ok": true, "conflicts": 0 })),
        Err(_) if !doing(dir).is_null() => Ok(json!({ "ok": true, "conflicts": conflicted(dir).len() })),
        Err(e) => Err(plainly(&e, "Git would not merge.")),
    }
}

/// Starts a rebase of this branch onto another, or brings in (`cherry-pick`) or undoes (`revert`) one commit. When
/// files conflict it stays open, as a merge does, to settle, then finish or abort.
pub fn begin(dir: &Path, kind: &str, target: &str) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    if let Some(under_way) = doing(dir)["kind"].as_str() {
        return Err(format!("A {under_way} is under way: finish or abort it first."));
    }
    let target = target.trim();
    let mut args = match kind {
        "rebase" => {
            branch_ok(dir, target)?;
            vec!["-c", "core.editor=true", "rebase"]
        }
        "cherry-pick" => vec!["-c", "core.editor=true", "cherry-pick"],
        "revert" => vec!["-c", "core.editor=true", "revert", "--no-edit"],
        _ => return Err("Git has no such step here.".into()),
    };
    if kind != "rebase" {
        if !is_commit_id(target) {
            return Err("That is not a commit.".into());
        }
        // A merge has two parents: what it brought into the branch it was made on is what is taken or undone.
        if git(dir, &["rev-list", "--parents", "-n1", target], QUICK)?.split_whitespace().count() > 2 {
            args.extend(["-m", "1"]);
        }
    }
    args.push(target);
    match git(dir, &args, REPLAY) {
        Ok(_) => Ok(json!({ "ok": true, "conflicts": 0 })),
        Err(e) => {
            if doing(dir).is_null() {
                return Err(plainly(&e, "Git would not do that."));
            }
            let left = conflicted(dir).len();
            // Nothing in conflict and nothing to commit: the branch already has (or no longer has) what it changes.
            if left == 0 && kind != "rebase" && git(dir, &["diff", "--cached", "--quiet"], QUICK).is_ok() {
                abort(dir)?;
                return Err(if kind == "revert" { "There is nothing to undo: this branch no longer has what that commit changed." } else { "This branch already has what that commit changes." }.into());
            }
            Ok(json!({ "ok": true, "conflicts": left }))
        }
    }
}

fn is_commit_id(id: &str) -> bool {
    (4..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_hexdigit())
}

/// Finishes what git is in the middle of, once no file is in conflict: the merge's commit, or the rebase or
/// cherry-pick carried on, with git's own message.
pub fn finish(dir: &Path) -> Result<Value, String> {
    let kind = doing(dir)["kind"].as_str().map(str::to_owned).ok_or("Nothing is being merged.")?;
    let left = conflicted(dir);
    if !left.is_empty() {
        return Err(format!("{} still in conflict: settle {} first, then stage {}.", if left.len() == 1 { format!("{} is", left[0]) } else { format!("{} files are", left.len()) }, if left.len() == 1 { "it" } else { "each" }, if left.len() == 1 { "it" } else { "them" }));
    }
    let said = match kind.as_str() {
        "merge" => git(dir, &["commit", "--no-edit"], QUICK),
        other => git(dir, &["-c", "core.editor=true", other, "--continue"], REPLAY),
    };
    if let Err(e) = said {
        // A rebase goes on to its next commit, which may conflict as well: that is the next thing to settle.
        let left = conflicted(dir).len();
        return if left > 0 { Ok(json!({ "ok": true, "conflicts": left, "doing": doing(dir) })) } else { Err(plainly(&e, "Git would not finish.")) };
    }
    Ok(json!({ "ok": true, "conflicts": 0, "doing": doing(dir) }))
}

/// Gives up what git is in the middle of: the files go back to how they were before it started.
pub fn abort(dir: &Path) -> Result<Value, String> {
    let kind = doing(dir)["kind"].as_str().map(str::to_owned).ok_or("Nothing is being merged.")?;
    git(dir, &[kind.as_str(), "--abort"], QUICK)?;
    Ok(json!({ "ok": true }))
}

/// `## main...origin/main [ahead 2, behind 1]`, `## main`, `## No commits yet on main` or `## HEAD (no branch)`:
/// the branch (empty when detached) and how many commits are not pushed (none without an upstream).
fn branch_line(line: &str) -> (String, Option<u64>, Option<u64>) {
    if line.starts_with("HEAD (no branch)") {
        return (String::new(), None, None);
    }
    let line = line.strip_prefix("No commits yet on ").or_else(|| line.strip_prefix("Initial commit on ")).unwrap_or(line);
    let (name, rest) = line.split_once(' ').unwrap_or((line, ""));
    let count = |word: &str| rest.split_once(word).and_then(|(_, n)| n.split(|c: char| !c.is_ascii_digit()).next()).and_then(|n| n.parse().ok()).unwrap_or(0);
    match name.split_once("...") {
        Some((branch, _)) => (branch.to_owned(), Some(count("ahead ")), Some(count("behind "))),
        None => (name.to_owned(), None, None),
    }
}

/// A file as the last commit has it, for the editor's change marks: `text` is null for a file the commit does not
/// have (new, or no commit yet) or one that is not text.
pub fn head_text(dir: &Path, path: &str) -> Value {
    if !dir.join(".git").exists() {
        return json!({ "repo": false });
    }
    if path.is_empty() || path.starts_with(['/', '\\']) || path.split(['/', '\\']).any(|p| p == "..") {
        return json!({ "repo": true, "text": null });
    }
    let text = git_bytes(dir, &["show", &format!("HEAD:./{}", path.replace('\\', "/"))], QUICK).ok().and_then(|b| String::from_utf8(b).ok());
    json!({ "repo": true, "text": text })
}

/// What changed since the last commit, as one unified diff for a review: tracked files' changes, then each new file
/// whole. Cut at `limit` bytes (on a line), with `truncated` saying so.
pub fn diff(dir: &Path, limit: usize) -> Value {
    if !dir.join(".git").exists() {
        return json!({ "repo": false });
    }
    let tracked = git_bytes(dir, &["diff", "HEAD", "--no-color", "--no-ext-diff", "-U3"], QUICK)
        .or_else(|_| git_bytes(dir, &["diff", "--no-color", "--no-ext-diff", "-U3"], QUICK))
        .map(|b| String::from_utf8_lossy(&b).into_owned())
        .unwrap_or_default();
    let mut out = tracked;
    let new = git(dir, &["ls-files", "--others", "--exclude-standard"], QUICK).unwrap_or_default();
    for path in new.lines().filter(|p| !p.is_empty()).take(50) {
        if out.len() >= limit {
            break;
        }
        let Some(text) = std::fs::read(dir.join(path)).ok().and_then(|b| String::from_utf8(b).ok()) else { continue };
        let lines: Vec<&str> = text.lines().collect();
        out.push_str(&format!("diff --git a/{path} b/{path}\nnew file\n--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{} @@\n", lines.len()));
        for l in lines {
            out.push('+');
            out.push_str(l);
            out.push('\n');
        }
    }
    let truncated = out.len() > limit;
    if truncated {
        let mut cut = limit;
        while !out.is_char_boundary(cut) {
            cut -= 1;
        }
        cut = out[..cut].rfind('\n').map_or(cut, |n| n + 1);
        out.truncate(cut);
    }
    json!({ "repo": true, "diff": out, "truncated": truncated })
}

/// Commits everything changed. Refused with nothing to commit, or a message that is empty or too long.
pub fn commit(dir: &Path, message: &str) -> Result<Value, String> {
    let message = message.trim();
    if message.is_empty() || message.len() > 5000 {
        return Err("A commit needs a message of a line or a few.".into());
    }
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    // What the person staged is what goes in; with nothing staged, everything changed does.
    let staged = git(dir, &["diff", "--cached", "--quiet"], QUICK).is_err();
    if !staged {
        git(dir, &["add", "-A"], QUICK)?;
    }
    // Commit straight away and ask why only if it is refused: two git calls instead of four.
    let said = match git(dir, &["commit", "-m", message], QUICK) {
        Ok(said) => said,
        Err(_) if git(dir, &["diff", "--cached", "--quiet"], QUICK).is_ok() => return Err("There is nothing to commit.".into()),
        Err(e) => return Err(e),
    };
    // Its first line is `[main (root-commit) 1a2b3c4] Subject`.
    let id = said.lines().next().and_then(|l| l.strip_prefix('[')).and_then(|l| l.split(']').next()).and_then(|l| l.split_whitespace().last()).map(str::to_owned);
    let id = match id {
        Some(id) if id.chars().all(|c| c.is_ascii_hexdigit()) => id,
        _ => git(dir, &["rev-parse", "--short", "HEAD"], QUICK)?,
    };
    Ok(json!({ "ok": true, "commit": id }))
}

/// Adds to the last commit what is staged, and gives it this message (its own stays when `message` is empty). Unlike
/// a new commit, nothing that is not staged goes in, so a message can be put right on its own.
pub fn amend(dir: &Path, message: &str) -> Result<Value, String> {
    let message = message.trim();
    if message.len() > 5000 {
        return Err("A commit needs a message of a line or a few.".into());
    }
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    if let Some(under_way) = doing(dir)["kind"].as_str() {
        return Err(format!("A {under_way} is under way: finish or abort it first."));
    }
    if git(dir, &["rev-parse", "--verify", "-q", "HEAD"], QUICK).is_err() {
        return Err("There is no commit to amend yet.".into());
    }
    let staged = git(dir, &["diff", "--cached", "--quiet"], QUICK).is_err();
    if !staged && message.is_empty() {
        return Err("Stage something to add to the last commit, or give it a new message.".into());
    }
    let mut args = vec!["commit", "-q", "--amend"];
    if message.is_empty() { args.push("--no-edit") } else { args.extend(["-m", message]) }
    git(dir, &args, QUICK).map_err(|e| plainly(&e, "Git would not amend the commit."))?;
    Ok(json!({ "ok": true, "commit": git(dir, &["rev-parse", "--short", "HEAD"], QUICK)? }))
}

/// One change of a file between what git compares: `count` lines from `start` (from 1; with none, after `start`) on
/// each side, the lines of the new side, and a name that changes when the change does.
struct Part {
    id: String,
    old: (usize, usize),
    new: (usize, usize),
    lines: Vec<u8>,
}

/// The changes of a file that can be taken one by one: from what is staged to the file (`Unstaged`), or between the
/// last commit and what is staged, either way round. None for a file that is new, deleted or not text.
fn parts_of(dir: &Path, path: &str, which: &[&str]) -> Result<Vec<Part>, String> {
    let mut args = vec!["--literal-pathspecs", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "-U0"];
    args.extend_from_slice(which);
    args.extend(["--", path]);
    let out = git_bytes(dir, &args, QUICK)?;
    let mut parts: Vec<Part> = vec![];
    let mut added = false;
    for line in out.split_inclusive(|b| *b == b'\n') {
        if let Some(head) = line.strip_prefix(b"@@ -") {
            let head = String::from_utf8_lossy(head);
            let mut sides = head.split(" @@").next().unwrap_or("").split(" +").map(|s| {
                let (start, count) = s.split_once(',').unwrap_or((s, "1"));
                Some((start.trim().parse::<usize>().ok()?, count.trim().parse::<usize>().ok()?))
            });
            let (Some(Some(old)), Some(Some(new))) = (sides.next(), sides.next()) else { return Err("Git's changes could not be read.".into()) };
            parts.push(Part { id: format!("{}:{}:{}:{}", old.0, old.1, new.0, new.1), old, new, lines: vec![] });
            continue;
        }
        let Some(part) = parts.last_mut() else {
            if line.starts_with(b"--- /dev/null") || line.starts_with(b"+++ /dev/null") {
                return Ok(vec![]);
            }
            continue;
        };
        use std::hash::{DefaultHasher, Hash, Hasher};
        let mut h = DefaultHasher::new();
        (&part.id, line).hash(&mut h);
        part.id = format!("{:016x}", h.finish());
        if let Some(text) = line.strip_prefix(b"+") {
            part.lines.extend_from_slice(text);
            added = true;
        } else if line.starts_with(b"\\") {
            // "\ No newline at end of file", about the line above it.
            if added && part.lines.ends_with(b"\n") {
                part.lines.pop();
            }
        } else {
            added = false;
        }
    }
    Ok(parts)
}

/// A text with some changes made to it: each takes its old lines away and puts its new ones there.
fn with_parts(text: &[u8], parts: &[&Part]) -> Result<Vec<u8>, String> {
    let lines: Vec<&[u8]> = text.split_inclusive(|b| *b == b'\n').collect();
    let mut out = Vec::with_capacity(text.len());
    let mut at = 0;
    for p in parts {
        // With no old lines, the new ones go after line `start`.
        let from = if p.old.1 == 0 { p.old.0 } else { p.old.0.saturating_sub(1) };
        let (Some(before), true) = (lines.get(at..from), from + p.old.1 <= lines.len()) else { return Err(MOVED.into()) };
        before.iter().for_each(|l| out.extend_from_slice(l));
        if p.old.1 == 0 && !p.lines.is_empty() && !out.is_empty() && !out.ends_with(b"\n") {
            out.push(b'\n');
        }
        out.extend_from_slice(&p.lines);
        at = from + p.old.1;
    }
    lines[at..].iter().for_each(|l| out.extend_from_slice(l));
    Ok(out)
}

const MOVED: &str = "The file has changed since: look at its changes again.";

/// A file's changes one by one: `unstaged` ones can go in the next commit, `staged` ones are in it. Lines are from 1;
/// an unstaged change's `new` side is the file now, a staged one's `old` side the last commit.
pub fn parts(dir: &Path, path: &str) -> Result<Value, String> {
    if !dir.join(".git").exists() || !safe_path(path) {
        return Ok(json!({ "ok": true, "unstaged": [], "staged": [] }));
    }
    let path = path.replace('\\', "/");
    let shown = |parts: Vec<Part>| -> Vec<Value> { parts.into_iter().map(|p| json!({ "id": p.id, "old": [p.old.0, p.old.1], "new": [p.new.0, p.new.1] })).collect() };
    // What is staged is read as the way back out of it, whose names `stage_parts` takes; its sides are turned round.
    let staged: Vec<Value> = parts_of(dir, &path, &["--cached", "-R"])?.into_iter().map(|p| json!({ "id": p.id, "old": [p.new.0, p.new.1], "new": [p.old.0, p.old.1] })).collect();
    Ok(json!({ "ok": true, "unstaged": shown(parts_of(dir, &path, &[])?), "staged": staged }))
}

/// Puts some of a file's changes in the next commit (`stage`), or takes them out of it; the file itself does not
/// change. The changes are named as `parts` gave them, so one that is no longer there is refused.
pub fn stage_parts(dir: &Path, path: &str, ids: &[&str], stage: bool) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    if !safe_path(path) || ids.is_empty() {
        return Err("Those changes cannot be staged.".into());
    }
    let path = &path.replace('\\', "/");
    let all = parts_of(dir, path, if stage { &[] } else { &["--cached", "-R"] })?;
    let chosen: Vec<&Part> = all.iter().filter(|p| ids.contains(&p.id.as_str())).collect();
    if chosen.len() != ids.len() {
        return Err(MOVED.into());
    }
    // `100644 <object> 0<tab>path`; a file in conflict has several.
    let entry = git(dir, &["--literal-pathspecs", "ls-files", "-s", "--", path], QUICK)?;
    let mut words = entry.split_whitespace();
    let (Some(mode), Some(object), Some("0"), 1) = (words.next(), words.next(), words.next(), entry.lines().count()) else {
        return Err("Settle this file's conflicts first.".into());
    };
    let text = with_parts(&git_bytes(dir, &["cat-file", "blob", object], QUICK)?, &chosen)?;
    let made = git_given(dir, &["hash-object", "-w", "--stdin"], Some(text), QUICK)?;
    git(dir, &["update-index", "--cacheinfo", &format!("{mode},{},{path}", String::from_utf8_lossy(&made).trim())], QUICK)?;
    Ok(json!({ "ok": true }))
}

/// The repository's local branches, the current one first, then the newest.
pub fn branches(dir: &Path) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    // The name first: git's output is trimmed, which would eat a leading blank (%(HEAD) is a space but on the current).
    let out = git(dir, &["branch", "--format=%(refname:short)%09%(committerdate:unix)%09%(HEAD)"], QUICK)?;
    let mut list: Vec<Value> = out
        .lines()
        .filter_map(|l| {
            let mut parts = l.split('\t');
            let (name, when, head) = (parts.next()?, parts.next().and_then(|w| w.parse::<i64>().ok()).unwrap_or(0), parts.next().unwrap_or(""));
            (!name.starts_with('(') && !name.is_empty()).then(|| json!({ "name": name, "current": head.trim() == "*", "when": when }))
        })
        .collect();
    list.sort_by_key(|b| (!b["current"].as_bool().unwrap_or(false), -b["when"].as_i64().unwrap_or(0)));
    list.truncate(200);
    Ok(json!({ "branches": list }))
}

/// A branch name git takes: checked by git itself, and never one that reads as an option.
fn branch_ok(dir: &Path, name: &str) -> Result<(), String> {
    if name.is_empty() || name.len() > 200 || name.starts_with('-') || git(dir, &["check-ref-format", "--branch", name], QUICK).is_err() {
        return Err(format!("\"{name}\" cannot be a branch name."));
    }
    Ok(())
}

/// Switches to a branch, or starts a new one from here (`create`). What is not committed comes along, as with
/// `git switch`; when it would be overwritten, git refuses and says why.
pub fn switch(dir: &Path, name: &str, create: bool) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    let name = name.trim();
    branch_ok(dir, name)?;
    let args: Vec<&str> = if create { vec!["switch", "-q", "-c", name] } else { vec!["switch", "-q", name] };
    switched(git(dir, &args, QUICK), name)
}

/// Starts a branch at a commit and switches to it. What is not committed comes along, or git refuses and says why.
pub fn switch_new_at(dir: &Path, name: &str, id: &str) -> Result<Value, String> {
    let name = name.trim();
    branch_ok(dir, name)?;
    if !is_commit_id(id) {
        return Err("That is not a commit.".into());
    }
    switched(git(dir, &["switch", "-q", "-c", name, id], QUICK), name)
}

fn switched(done: Result<String, String>, name: &str) -> Result<Value, String> {
    done.map_err(|e| {
        let line = e.lines().find(|l| !l.trim().is_empty() && !l.starts_with("hint:")).unwrap_or("Git would not switch branches.");
        line.trim_start_matches("error: ").trim_start_matches("fatal: ").to_owned()
    })?;
    Ok(json!({ "ok": true, "branch": name }))
}

/// A few words as a branch and folder name: lower case letters and digits joined by dashes, at most 40 long.
pub fn slug_of(words: &str) -> String {
    let mut out = String::new();
    for c in words.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
        if out.len() >= 40 {
            break;
        }
    }
    let out = out.trim_end_matches('-').to_owned();
    if out.is_empty() { "task".to_owned() } else { out }
}

/// Starts a git worktree for a task Mobius works on in the background: a new branch `mobius/<slug>` from what is
/// checked out in `dir` now, in the folder `at` (beside the project, so Code lists it as a project of its own). What
/// is not committed in the project stays there: the task starts from the last commit.
pub fn worktree_add(dir: &Path, at: &Path, slug: &str) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("A code task needs a git repository: this project is not one.".into());
    }
    if at.exists() {
        return Err("A folder of that name is already there.".into());
    }
    let mut branch = format!("mobius/{slug}");
    let mut n = 2;
    while git(dir, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")], QUICK).is_ok() {
        branch = format!("mobius/{slug}-{n}");
        n += 1;
    }
    branch_ok(dir, &branch)?;
    let path = at.to_str().ok_or("That folder cannot be named.")?;
    git(dir, &["worktree", "add", "-q", "-b", &branch, path, "HEAD"], Duration::from_secs(120)).map_err(|e| {
        e.lines().find(|l| l.starts_with("fatal:") || l.starts_with("error:")).unwrap_or("Git would not make a worktree.").trim_start_matches("fatal: ").trim_start_matches("error: ").to_owned()
    })?;
    Ok(json!({ "ok": true, "branch": branch }))
}

/// A repository's address as people paste it: `https://host/owner/repo(.git)`, `ssh://…` or `git@host:owner/repo`.
/// Anything git could read as an option, or another of its transports (`ext::`, `file://`), is refused. Tests may
/// clone a folder on this computer.
pub fn clone_url_ok(url: &str) -> bool {
    let url = url.trim();
    if url.is_empty() || url.len() > 500 || url.starts_with('-') || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    let scp = url.split_once(':').is_some_and(|(who, path)| who.contains('@') && !who.contains('/') && !path.is_empty() && !path.starts_with("//"));
    url.starts_with("https://") || url.starts_with("http://") || url.starts_with("ssh://") || scp || (cfg!(test) || std::env::var_os("MOBIUS_TEST").is_some()) && Path::new(url).is_absolute()
}

/// The project name a repository's address gives: its last part without `.git`.
pub fn clone_name(url: &str) -> String {
    let last = url.trim().trim_end_matches(['/', '\\']).rsplit(['/', '\\', ':']).next().unwrap_or("");
    let last = last.strip_suffix(".git").unwrap_or(last);
    let name = mobius_workspace::notes::file_name_for(last).trim_start_matches('.').to_owned();
    if name.is_empty() { "Repository".to_owned() } else { name }
}

/// Copies a repository into a new project in `code_root`, named `name` or after the repository. Git asks for
/// nothing in a terminal: a private repository needs the person's sign-in for it already set up (Git Credential
/// Manager, or an SSH key).
pub fn clone(url: &str, code_root: &Path, name: Option<&str>) -> Result<Value, String> {
    let url = url.trim();
    if !clone_url_ok(url) {
        return Err("That isn't a repository address. Paste one like https://github.com/owner/repo.".into());
    }
    let base = name.map(str::trim).filter(|n| !n.is_empty()).map(mobius_workspace::notes::file_name_for).unwrap_or_else(|| clone_name(url));
    if !mobius_workspace::code::project_ok(&base) {
        return Err("A project name is one folder name.".into());
    }
    std::fs::create_dir_all(code_root).map_err(|e| e.to_string())?;
    let mut chosen = base.clone();
    let mut n = 2;
    while code_root.join(&chosen).exists() {
        chosen = format!("{base} {n}");
        n += 1;
    }
    let at = code_root.join(&chosen);
    let path = at.to_str().ok_or("That folder cannot be named.")?.to_owned();
    git(code_root, &["-c", "protocol.ext.allow=never", "clone", "--quiet", "--", url, &path], Duration::from_secs(900)).map_err(|e| {
        let _ = std::fs::remove_dir_all(&at);
        let line = e.lines().find(|l| l.starts_with("fatal:")).unwrap_or(&e).trim_start_matches("fatal: ").trim().to_owned();
        if line.contains("could not read Username") || line.contains("Authentication failed") || line.contains("Permission denied") {
            "Git couldn't sign in to that repository. Sign in to it with git once (or add an SSH key), then try again.".to_owned()
        } else {
            line
        }
    })?;
    Ok(json!({ "ok": true, "name": chosen, "project": chosen }))
}

/// Whether `dir` is a worktree made from another checkout (its `.git` is a file pointing there), not a repository itself.
pub fn is_worktree(dir: &Path) -> bool {
    dir.join(".git").is_file()
}

/// Takes a task's worktree away: its folder goes, what it committed stays on its branch in the project.
pub fn worktree_remove(dir: &Path) -> Result<Value, String> {
    if !is_worktree(dir) {
        return Err("Only a task's own worktree can be removed here.".into());
    }
    let common = git(dir, &["rev-parse", "--path-format=absolute", "--git-common-dir"], QUICK)?;
    let main = Path::new(common.trim()).parent().ok_or("Its project could not be found.")?.to_path_buf();
    let path = dir.to_str().ok_or("That folder cannot be named.")?.to_owned();
    git(&main, &["worktree", "remove", "--force", &path], Duration::from_secs(60))?;
    Ok(json!({ "ok": true }))
}

/// `history` of every branch: no branch can have this name.
pub const ALL_BRANCHES: &str = "*";

/// The names on a commit, from git's `%D` with whole ref names: branches here and on remotes, and tags. `here` is the
/// branch checked out (or HEAD itself, when none is).
fn refs_of(names: &str) -> Vec<Value> {
    names
        .split(", ")
        .filter_map(|name| {
            let (here, name) = name.strip_prefix("HEAD -> ").map_or((false, name), |n| (true, n));
            if name == "HEAD" {
                return Some(json!({ "name": "HEAD", "kind": "head", "here": true }));
            }
            let (kind, name) = if let Some(n) = name.strip_prefix("refs/heads/") {
                ("branch", n)
            } else if let Some(n) = name.strip_prefix("refs/remotes/") {
                ("remote", n)
            } else {
                ("tag", name.strip_prefix("tag: refs/tags/")?)
            };
            // A remote's own HEAD only says which of its branches is the main one.
            (kind != "remote" || !name.ends_with("/HEAD")).then(|| json!({ "name": name, "kind": kind, "here": here }))
        })
        .collect()
}

/// The latest commits of the current branch (or of `branch`), newest first: id, subject, author, when (seconds), and
/// whether it is pushed, with the commits it was made from and the branches and tags on it. Another branch's are only
/// those the current one does not have; `ALL_BRANCHES` is every branch's, the remotes' too.
pub fn history(dir: &Path, limit: usize, path: Option<&str>, branch: Option<&str>) -> Value {
    if !dir.join(".git").exists() {
        return json!({ "repo": false });
    }
    let n = format!("-n{}", limit.clamp(1, 500));
    // One file's history follows it across renames.
    let mut args = vec!["log", &n, "--decorate=full", "--format=%h%x09%ct%x09%an%x09%p%x09%D%x09%s"];
    let all = path.is_none() && branch == Some(ALL_BRANCHES);
    if all {
        args.extend(["--branches", "--remotes", "HEAD"]);
    }
    let beyond = branch.filter(|b| !all && branch_ok(dir, b).is_ok()).map(|b| format!("HEAD..refs/heads/{b}"));
    if let Some(range) = &beyond {
        args.push(range);
    }
    if let Some(p) = path.filter(|p| safe_path(p)) {
        args.extend(["--follow", "--", p]);
    }
    let out = git(dir, &args, QUICK).unwrap_or_default();
    let upstream = git(dir, &["rev-parse", "--abbrev-ref", "@{u}"], QUICK).is_ok();
    let pushed: std::collections::HashSet<String> = if upstream {
        git(dir, &["rev-list", "--abbrev-commit", &n, if all { "--remotes" } else { "@{u}" }], QUICK).map(|o| o.lines().map(str::to_owned).collect()).unwrap_or_default()
    } else {
        Default::default()
    };
    let commits: Vec<Value> = out
        .lines()
        .filter_map(|l| {
            let mut p = l.splitn(6, '\t');
            let (id, when, author) = (p.next()?, p.next()?.parse::<i64>().ok()?, p.next()?);
            let (parents, refs, subject) = (p.next()?.split_whitespace().collect::<Vec<_>>(), refs_of(p.next()?), p.next().unwrap_or(""));
            Some(json!({ "id": id, "when": when, "author": author, "subject": subject, "pushed": pushed.contains(id), "parents": parents, "refs": refs }))
        })
        .collect();
    json!({ "repo": true, "commits": commits })
}

/// Who last changed each line of a file as it is typed now (`text`, which may differ from the file on disk): for
/// each line the commit's short id, or "" for a line not committed yet, and each commit's author, time and subject.
pub fn blame(dir: &Path, path: &str, text: &str) -> Result<Value, String> {
    if !dir.join(".git").exists() || !safe_path(path) {
        return Err("This file is not in a repository.".into());
    }
    let tmp = std::env::temp_dir().join(format!("mobius-blame-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos())));
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    let contents = tmp.to_string_lossy().into_owned();
    let out = git(dir, &["blame", "--porcelain", "--contents", &contents, "--", path], QUICK);
    let _ = std::fs::remove_file(&tmp);
    Ok(blame_of(&out?))
}

/// `git blame --porcelain` as lines and commits.
pub fn blame_of(porcelain: &str) -> Value {
    let mut lines: Vec<Value> = Vec::new();
    let mut commits = serde_json::Map::new();
    let mut current = String::new();
    let mut about: (String, i64, String) = (String::new(), 0, String::new());
    for line in porcelain.lines() {
        if line.starts_with('\t') {
            let short: String = if current.chars().all(|c| c == '0') { String::new() } else { current.chars().take(7).collect() };
            if !short.is_empty() && !commits.contains_key(&short) && !about.0.is_empty() {
                commits.insert(short.clone(), json!({ "author": about.0, "when": about.1, "subject": about.2 }));
            }
            lines.push(json!(short));
            continue;
        }
        let mut words = line.splitn(2, ' ');
        let (head, rest) = (words.next().unwrap_or(""), words.next().unwrap_or(""));
        if head.len() == 40 && head.chars().all(|c| c.is_ascii_hexdigit()) {
            if head != current {
                current = head.to_owned();
                about = (String::new(), 0, String::new());
            }
            continue;
        }
        match head {
            "author" => about.0 = rest.chars().take(100).collect(),
            "author-time" => about.1 = rest.parse().unwrap_or(0),
            "summary" => about.2 = rest.chars().take(200).collect(),
            _ => {}
        }
    }
    json!({ "ok": true, "lines": lines, "commits": commits })
}

/// One commit: its whole message and the files it changed, with lines added and removed.
pub fn show(dir: &Path, id: &str) -> Result<Value, String> {
    if !is_commit_id(id) {
        return Err("That is not a commit.".into());
    }
    let message = git(dir, &["log", "-n1", "--format=%B", id], QUICK)?;
    // A merge shows what it brought into the branch it was made on; git alone would list only what it settled.
    let numstat = git(dir, &["show", "-m", "--first-parent", "--numstat", "--format=", id], QUICK)?;
    let files: Vec<Value> = numstat
        .lines()
        .filter_map(|l| {
            let mut p = l.splitn(3, '\t');
            let (added, removed, path) = (p.next()?, p.next()?, p.next()?);
            Some(json!({ "path": path, "added": added.parse::<u64>().ok(), "removed": removed.parse::<u64>().ok() }))
        })
        .collect();
    Ok(json!({ "id": id, "message": message, "files": files }))
}

/// Puts a file back as the last commit has it, throwing away what changed since; a file the commit does not have is
/// removed. The person asked, on that file; nothing else changes.
pub fn discard(dir: &Path, path: &str) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    if !safe_path(path) {
        return Err("That file cannot be put back.".into());
    }
    let tracked = git(dir, &["ls-files", "--error-unmatch", "--", path], QUICK).is_ok();
    let in_head = git(dir, &["cat-file", "-e", &format!("HEAD:./{path}")], QUICK).is_ok();
    if in_head {
        git(dir, &["restore", "--source=HEAD", "--staged", "--worktree", "--", path], QUICK)?;
    } else {
        if tracked {
            git(dir, &["rm", "-q", "--cached", "--", path], QUICK)?;
        }
        let file = dir.join(path);
        if file.is_file() {
            std::fs::remove_file(&file).map_err(|e| e.to_string())?;
        }
    }
    Ok(json!({ "ok": true, "path": path }))
}

/// A path the person named in a project: inside it, and not git's own folder.
fn safe_path(path: &str) -> bool {
    !(path.is_empty() || path.starts_with(['/', '\\', '-']) || path.contains(':') || path.split(['/', '\\']).any(|p| p == ".." || p == ".git"))
}

/// Stages files for the next commit (`stage`), or takes them out of it again (`!stage`), as they are on disk now. The
/// files themselves do not change. A commit then takes only what is staged.
pub fn stage(dir: &Path, paths: &[&str], stage: bool) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    if paths.is_empty() || paths.len() > 500 || !paths.iter().all(|p| safe_path(p)) {
        return Err("Those files cannot be staged.".into());
    }
    let mut args: Vec<&str> = if stage {
        vec!["add", "-A", "--"]
    } else if git(dir, &["rev-parse", "--verify", "-q", "HEAD"], QUICK).is_ok() {
        vec!["restore", "--staged", "--"]
    } else {
        // No commit yet: nothing to restore from, so the files leave the index.
        vec!["rm", "-q", "-r", "--cached", "--"]
    };
    args.extend_from_slice(paths);
    git(dir, &args, QUICK)?;
    Ok(json!({ "ok": true }))
}

/// Pushes the current branch to its upstream (or to `origin` under the same name, the first time).
pub fn push(dir: &Path) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    let branch = git(dir, &["symbolic-ref", "--short", "HEAD"], QUICK)?;
    let has_upstream = git(dir, &["rev-parse", "--abbrev-ref", "@{u}"], QUICK).is_ok();
    let args: Vec<&str> = if has_upstream { vec!["push", "-q"] } else { vec!["push", "-q", "-u", "origin", branch.as_str()] };
    git(dir, &args, Duration::from_secs(120))?;
    Ok(json!({ "ok": true, "branch": branch }))
}

/// Asks the remote what is new (git fetch), so the branch knows how far behind it is. Nothing here changes.
pub fn fetch(dir: &Path) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    git(dir, &["fetch", "-q", "--prune"], Duration::from_secs(120))?;
    Ok(status(dir))
}

/// Brings in what is new on the branch's remote (git pull, merging). When files conflict the merge stays open, as
/// Merge leaves it, for the person to settle.
pub fn pull(dir: &Path) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    if git(dir, &["rev-parse", "--abbrev-ref", "@{u}"], QUICK).is_err() {
        return Err("This branch has no remote branch to pull from yet: push it first.".into());
    }
    match git(dir, &["pull", "-q", "--no-rebase", "--no-edit"], Duration::from_secs(120)) {
        Ok(_) => Ok(json!({ "ok": true, "conflicts": 0 })),
        Err(e) => {
            let left = conflicted(dir).len();
            if left > 0 { Ok(json!({ "ok": true, "conflicts": left })) } else { Err(e) }
        }
    }
}

/// Puts the changes not yet committed aside (git stash, new files too), leaving the files as the last commit has them.
pub fn stash(dir: &Path, message: &str) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Err("This project is not a git repository.".into());
    }
    let msg = message.trim();
    let mut args = vec!["stash", "push", "-q", "--include-untracked"];
    if !msg.is_empty() {
        args.extend(["-m", msg]);
    }
    let before = stashes(dir)?["stashes"].as_array().map_or(0, Vec::len);
    git(dir, &args, QUICK)?;
    if stashes(dir)?["stashes"].as_array().map_or(0, Vec::len) == before {
        return Err("There are no changes to put aside.".into());
    }
    Ok(json!({ "ok": true }))
}

/// The changes put aside, newest first: `index` (0 is the newest), what it says and when.
pub fn stashes(dir: &Path) -> Result<Value, String> {
    if !dir.join(".git").exists() {
        return Ok(json!({ "stashes": [] }));
    }
    let out = git(dir, &["stash", "list", "--format=%gd%x1f%gs%x1f%cr"], QUICK).unwrap_or_default();
    let list: Vec<Value> = out.lines().take(100).filter_map(|l| {
        let mut parts = l.split('\u{1f}');
        let name = parts.next()?;
        let index: u64 = name.strip_prefix("stash@{")?.strip_suffix('}')?.parse().ok()?;
        let said = parts.next().unwrap_or("");
        // "On main: message" or "WIP on main: abc123 subject"
        let (on, what) = said.split_once(": ").unwrap_or(("", said));
        let branch = on.rsplit(' ').next().unwrap_or("");
        Some(json!({ "index": index, "message": what, "branch": branch, "when": parts.next().unwrap_or("") }))
    }).collect();
    Ok(json!({ "stashes": list }))
}

/// Brings changes put aside back into the files: `keep` leaves them in the list too (apply), else they leave it (pop).
pub fn unstash(dir: &Path, index: u64, keep: bool) -> Result<Value, String> {
    let name = format!("stash@{{{index}}}");
    let verb = if keep { "apply" } else { "pop" };
    match git(dir, &["stash", verb, "-q", &name], QUICK) {
        Ok(_) => Ok(json!({ "ok": true, "conflicts": 0 })),
        Err(e) => {
            let left = conflicted(dir).len();
            if left > 0 { Ok(json!({ "ok": true, "conflicts": left })) } else { Err(e) }
        }
    }
}

/// Throws away changes put aside.
pub fn drop_stash(dir: &Path, index: u64) -> Result<Value, String> {
    git(dir, &["stash", "drop", "-q", &format!("stash@{{{index}}}")], QUICK)?;
    Ok(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {

    #[test]
    fn clones_from_an_address_into_a_new_project() {
        assert!(clone_url_ok("https://github.com/owner/repo.git"));
        assert!(clone_url_ok("git@github.com:owner/repo.git"));
        assert!(clone_url_ok("ssh://git@host/owner/repo"));
        for bad in ["", "--upload-pack=x", "ext::sh -c touch", "file:///etc", "C:relative", "https://a b"] {
            assert!(!clone_url_ok(bad), "{bad}");
        }
        assert_eq!(clone_name("https://github.com/owner/site.git"), "site");
        assert_eq!(clone_name("git@github.com:owner/site"), "site");
        assert_eq!(clone_name("https://github.com/owner/site/"), "site");
        assert_eq!(clone_name(r"D:\a\repos\tiny-lib"), "tiny-lib");

        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source");
        std::fs::create_dir_all(&source).unwrap();
        for args in [&["init", "-q", "-b", "main"][..], &["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "first"][..]] {
            git(&source, args, QUICK).unwrap();
        }
        std::fs::write(source.join("a.txt"), "a").unwrap();
        git(&source, &["add", "a.txt"], QUICK).unwrap();
        git(&source, &["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "a"], QUICK).unwrap();
        let code_root = dir.path().join("code");
        let url = source.to_str().unwrap();
        assert_eq!(clone(url, &code_root, None).unwrap()["name"], "source");
        assert_eq!(std::fs::read_to_string(code_root.join("source/a.txt")).unwrap(), "a");
        assert_eq!(clone(url, &code_root, None).unwrap()["name"], "source 2", "a second copy gets its own name");
        assert!(clone(&dir.path().join("missing").to_string_lossy(), &code_root, Some("gone")).is_err());
        assert!(!code_root.join("gone").exists(), "a failed copy leaves nothing behind");
    }
    use super::*;

    /// A repository with one commit of `a.txt`.
    fn repo_with(text: &str) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for args in [&["init", "-q", "-b", "main"][..], &["config", "user.email", "t@example.com"], &["config", "user.name", "T"], &["config", "core.autocrlf", "false"]] {
            git(dir.path(), args, QUICK).unwrap();
        }
        std::fs::write(dir.path().join("a.txt"), text).unwrap();
        commit(dir.path(), "First").unwrap();
        dir
    }
    fn staged_text(dir: &Path) -> String {
        String::from_utf8(git_bytes(dir, &["show", ":a.txt"], QUICK).unwrap()).unwrap()
    }
    fn ids(list: &Value) -> Vec<String> {
        list.as_array().unwrap().iter().map(|p| p["id"].as_str().unwrap().to_owned()).collect()
    }

    #[test]
    fn part_of_a_file_is_staged_committed_and_taken_out_again() {
        let repo = repo_with("one\n\n\ntwo\n\n\nthree\nlast");
        let dir = repo.path();
        // Taken away at the top, put in after a blank line like its neighbours, and an end without a newline changed.
        std::fs::write(dir.join("a.txt"), "\n\ntwo\n\n\n\nthree\nlast\nmore").unwrap();
        let seen = parts(dir, "a.txt").unwrap();
        let un = ids(&seen["unstaged"]);
        assert_eq!((un.len(), ids(&seen["staged"]).len()), (3, 0), "{seen}");
        assert_eq!(seen["unstaged"][0]["old"], json!([1, 1]));
        // The middle one alone: the rest of the file in the index stays as the commit has it.
        stage_parts(dir, "a.txt", &[&un[1]], true).unwrap();
        assert_eq!(staged_text(dir), "one\n\n\ntwo\n\n\n\nthree\nlast");
        assert!(stage_parts(dir, "a.txt", &[&un[1]], true).is_err(), "it is staged already");
        let seen = parts(dir, "a.txt").unwrap();
        assert_eq!((ids(&seen["unstaged"]).len(), ids(&seen["staged"]).len()), (2, 1));
        stage_parts(dir, "a.txt", &[&ids(&seen["unstaged"])[1]], true).unwrap();
        assert_eq!(staged_text(dir), "one\n\n\ntwo\n\n\n\nthree\nlast\nmore");
        // Out again, the first staged only.
        let seen = parts(dir, "a.txt").unwrap();
        stage_parts(dir, "a.txt", &[&ids(&seen["staged"])[0]], false).unwrap();
        assert_eq!(staged_text(dir), "one\n\n\ntwo\n\n\nthree\nlast\nmore");
        commit(dir, "The end").unwrap();
        assert_eq!(git(dir, &["show", "HEAD:a.txt"], QUICK).unwrap(), "one\n\n\ntwo\n\n\nthree\nlast\nmore");
        assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "\n\ntwo\n\n\n\nthree\nlast\nmore", "the file is as it was");
        let left = parts(dir, "a.txt").unwrap();
        assert_eq!((ids(&left["unstaged"]).len(), ids(&left["staged"]).len()), (2, 0));
        // A new file goes in whole, and a path out of the project is not looked at.
        std::fs::write(dir.join("new.txt"), "x\n").unwrap();
        assert!(ids(&parts(dir, "new.txt").unwrap()["unstaged"]).is_empty());
        assert!(ids(&parts(dir, "../a.txt").unwrap()["unstaged"]).is_empty());
    }

    #[test]
    fn a_tasks_worktree_knows_what_is_under_way_and_its_last_commit() {
        let repo = repo_with("one\n");
        let beside = tempfile::tempdir().unwrap();
        let task = beside.path().join("task");
        worktree_add(repo.path(), &task, "fix").unwrap();
        std::fs::write(task.join("a.txt"), "task\n").unwrap();
        commit(&task, "Task").unwrap();
        let full = git(&task, &["rev-parse", "HEAD"], QUICK).unwrap();
        assert_eq!(status(&task)["head"], json!(full));
        std::fs::write(repo.path().join("a.txt"), "main\n").unwrap();
        commit(repo.path(), "Main").unwrap();
        assert_ne!(status(repo.path())["head"], json!(full));
        assert_eq!(begin(&task, "rebase", "main").unwrap()["conflicts"], 1);
        assert_eq!(status(&task)["doing"]["kind"], "rebase");
        assert!(status(repo.path())["doing"].is_null());
        abort(&task).unwrap();
        assert_eq!(status(&task)["head"], json!(full));
    }

    #[test]
    fn a_windows_files_parts_are_staged_as_git_keeps_its_lines() {
        let repo = repo_with("one\ntwo\nthree\n");
        let dir = repo.path();
        git(dir, &["config", "core.autocrlf", "true"], QUICK).unwrap();
        std::fs::write(dir.join("a.txt"), "ONE\r\ntwo\r\nTHREE\r\n").unwrap();
        let un = ids(&parts(dir, "a.txt").unwrap()["unstaged"]);
        assert_eq!(un.len(), 2);
        stage_parts(dir, "a.txt", &[&un[1]], true).unwrap();
        assert_eq!(staged_text(dir), "one\ntwo\nTHREE\n");
    }

    #[test]
    fn the_last_commit_is_amended_with_what_is_staged_or_only_its_message() {
        let repo = repo_with("one\n");
        let dir = repo.path();
        assert!(amend(dir, "").is_err());
        std::fs::write(dir.join("a.txt"), "two\n").unwrap();
        // A new message alone leaves what is not staged out.
        amend(dir, "Start").unwrap();
        assert_eq!(git(dir, &["show", "HEAD:a.txt"], QUICK).unwrap(), "one");
        assert_eq!(git(dir, &["log", "--format=%s"], QUICK).unwrap(), "Start");
        stage(dir, &["a.txt"], true).unwrap();
        amend(dir, "").unwrap();
        assert_eq!(git(dir, &["show", "HEAD:a.txt"], QUICK).unwrap(), "two");
        assert_eq!(git(dir, &["log", "--format=%s"], QUICK).unwrap(), "Start");
    }

    #[test]
    fn a_commit_waits_for_another_git_to_let_go_of_the_index() {
        let repo = repo_with("one\n");
        let dir = repo.path();
        std::fs::write(dir.join("a.txt"), "two\n").unwrap();
        let lock = dir.join(".git/index.lock");
        std::fs::write(&lock, "").unwrap();
        let held = lock.clone();
        let other = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(200));
            std::fs::remove_file(held).unwrap();
        });
        commit(dir, "Second").unwrap();
        other.join().unwrap();
        // One left behind by a git that crashed is said, not waited for without end, and never removed.
        std::fs::write(dir.join("a.txt"), "three\n").unwrap();
        std::fs::write(&lock, "").unwrap();
        assert!(commit(dir, "Third").unwrap_err().contains("index.lock"));
        assert!(lock.exists());
    }

    #[test]
    fn every_branch_s_history_has_its_parents_and_names() {
        let repo = repo_with("one\n");
        let dir = repo.path();
        let id = |of: &str| git(dir, &["rev-parse", "--short", of], QUICK).unwrap();
        switch(dir, "feature", true).unwrap();
        std::fs::write(dir.join("b.txt"), "b\n").unwrap();
        commit(dir, "Add b").unwrap();
        switch(dir, "main", false).unwrap();
        std::fs::write(dir.join("c.txt"), "c\n").unwrap();
        commit(dir, "Add c").unwrap();
        git(dir, &["tag", "v1"], QUICK).unwrap();
        let subjects = |h: &Value| h["commits"].as_array().unwrap().iter().map(|c| c["subject"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
        assert!(!subjects(&history(dir, 10, None, None)).contains(&"Add b".to_owned()), "this branch alone");
        let all = history(dir, 10, None, Some(ALL_BRANCHES));
        assert_eq!(all["commits"].as_array().unwrap().len(), 3);
        let named = |h: &Value, s: &str| h["commits"].as_array().unwrap().iter().find(|c| c["subject"] == s).unwrap().clone();
        assert_eq!(named(&all, "Add b")["refs"], json!([{ "name": "feature", "kind": "branch", "here": false }]));
        assert_eq!(named(&all, "Add b")["parents"], json!([id("main~1")]));
        assert_eq!(named(&all, "Add c")["refs"], json!([{ "name": "main", "kind": "branch", "here": true }, { "name": "v1", "kind": "tag", "here": false }]));
        // A merge has two parents, and shows what it brought in.
        git(dir, &["merge", "-q", "--no-ff", "-m", "Merge feature", "feature"], QUICK).unwrap();
        let merge = named(&history(dir, 10, None, None), "Merge feature");
        assert_eq!(merge["parents"], json!([id("main~1"), id("feature")]));
        assert_eq!(show(dir, merge["id"].as_str().unwrap()).unwrap()["files"], json!([{ "path": "b.txt", "added": 1, "removed": 0 }]));
        // A branch started at an older commit has that commit's files.
        assert!(switch_new_at(dir, "-x", &id("feature")).is_err());
        assert!(switch_new_at(dir, "old", "HEAD~1").is_err());
        switch_new_at(dir, "old", &id("feature")).unwrap();
        assert_eq!(status(dir)["branch"], "old");
        assert!(!dir.join("c.txt").exists());
        assert_eq!(refs_of("HEAD, refs/remotes/origin/HEAD, refs/remotes/origin/main"), [json!({ "name": "HEAD", "kind": "head", "here": true }), json!({ "name": "origin/main", "kind": "remote", "here": false })]);
    }

    #[test]
    fn a_rebase_a_pick_and_a_revert_start_stop_at_conflicts_and_finish() {
        let repo = repo_with("one\n");
        let dir = repo.path();
        let id = |of: &str| git(dir, &["rev-parse", "--short", of], QUICK).unwrap();
        switch(dir, "feature", true).unwrap();
        for (text, said) in [("feature 1\n", "F1"), ("feature 2\n", "F2")] {
            std::fs::write(dir.join("a.txt"), text).unwrap();
            commit(dir, said).unwrap();
        }
        std::fs::write(dir.join("b.txt"), "b\n").unwrap();
        commit(dir, "Add b").unwrap();
        switch(dir, "main", false).unwrap();
        // Another branch's history is what this one does not have.
        let theirs = history(dir, 10, None, Some("feature"));
        assert_eq!(theirs["commits"].as_array().unwrap().iter().map(|c| c["subject"].as_str().unwrap()).collect::<Vec<_>>(), ["Add b", "F2", "F1"]);
        let add_b = id("feature");
        assert_eq!(begin(dir, "cherry-pick", &add_b).unwrap()["conflicts"], 0);
        assert!(dir.join("b.txt").is_file());
        assert!(begin(dir, "cherry-pick", &add_b).unwrap_err().contains("already has"));
        assert!(status(dir)["doing"].is_null(), "nothing is left open");
        assert_eq!(begin(dir, "revert", &id("HEAD")).unwrap()["conflicts"], 0);
        assert!(!dir.join("b.txt").exists());
        std::fs::write(dir.join("a.txt"), "main\n").unwrap();
        // What is not committed is not rebased over: git says so.
        assert!(begin(dir, "rebase", "feature").is_err());
        commit(dir, "M").unwrap();
        // Both of feature's first commits conflict with main: each is settled in turn.
        switch(dir, "feature", false).unwrap();
        assert_eq!(begin(dir, "rebase", "main").unwrap()["conflicts"], 1);
        assert!(begin(dir, "revert", &id("HEAD")).unwrap_err().contains("under way"));
        std::fs::write(dir.join("a.txt"), "both 1\n").unwrap();
        stage(dir, &["a.txt"], true).unwrap();
        assert_eq!(finish(dir).unwrap()["conflicts"], 1, "the next commit conflicts too");
        std::fs::write(dir.join("a.txt"), "both 2\n").unwrap();
        stage(dir, &["a.txt"], true).unwrap();
        let done = finish(dir).unwrap();
        assert!(done["doing"].is_null(), "{done}");
        assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "both 2\n");
        assert_eq!(history(dir, 10, None, None)["commits"].as_array().unwrap().iter().take(4).map(|c| c["subject"].as_str().unwrap()).collect::<Vec<_>>(), ["F2", "F1", "M", "Revert \"Add b\""], "git leaves out the commit main had taken already");
        // A merge is undone against the branch it was made on, and bad names never reach git.
        switch(dir, "main", false).unwrap();
        git(dir, &["merge", "-q", "--no-ff", "--no-edit", "feature"], QUICK).unwrap();
        begin(dir, "revert", &id("HEAD")).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "main\n");
        assert!(begin(dir, "revert", "--abort").is_err() && begin(dir, "rebase", "-i").is_err() && begin(dir, "reset", "main").is_err());
    }

    #[test]
    fn a_task_gets_a_worktree_on_a_branch_of_its_own_and_it_can_be_removed() {
        let dir = tempfile::tempdir().unwrap();
        let work = dir.path().join("app");
        std::fs::create_dir(&work).unwrap();
        for args in [&["init", "-q", "-b", "main"][..], &["config", "user.email", "t@example.com"], &["config", "user.name", "T"]] {
            git(&work, args, QUICK).unwrap();
        }
        std::fs::write(work.join("a.txt"), "one").unwrap();
        commit(&work, "First").unwrap();
        assert_eq!(slug_of("  Fix the login bug!! (urgent) "), "fix-the-login-bug-urgent");
        assert_eq!(slug_of("???"), "task");
        let at = dir.path().join("app task fix-login");
        let made = worktree_add(&work, &at, "fix-login").unwrap();
        assert_eq!(made["branch"], "mobius/fix-login");
        assert!(is_worktree(&at) && !is_worktree(&work));
        assert_eq!(std::fs::read_to_string(at.join("a.txt")).unwrap(), "one");
        assert_eq!(status(&at)["branch"], "mobius/fix-login");
        // A second task of the same name gets a branch of its own.
        assert_eq!(worktree_add(&work, &dir.path().join("app task fix-login 2"), "fix-login").unwrap()["branch"], "mobius/fix-login-2");
        assert!(worktree_add(&work, &at, "other").is_err());
        std::fs::write(at.join("b.txt"), "two").unwrap();
        commit(&at, "Add b").unwrap();
        assert!(worktree_remove(&work).is_err());
        worktree_remove(&at).unwrap();
        assert!(!at.exists());
        // What it committed stays on its branch.
        assert!(git(&work, &["rev-parse", "--verify", "mobius/fix-login"], QUICK).is_ok());
        assert!(worktree_add(&dir.path().join("nowhere"), &dir.path().join("x"), "x").is_err());
    }

    #[test]
    fn behind_is_counted_pull_brings_it_in_and_changes_go_aside_and_back() {
        let dir = tempfile::tempdir().unwrap();
        let remote = dir.path().join("remote.git");
        let (a, b) = (dir.path().join("a"), dir.path().join("b"));
        git(dir.path(), &["init", "-q", "--bare", "-b", "main", remote.to_str().unwrap()], QUICK).unwrap();
        for work in [&a, &b] {
            git(dir.path(), &["clone", "-q", remote.to_str().unwrap(), work.to_str().unwrap()], QUICK).unwrap();
            for args in [&["config", "user.email", "t@example.com"][..], &["config", "user.name", "T"], &["checkout", "-q", "-B", "main"]] {
                git(work, args, QUICK).unwrap();
            }
        }
        std::fs::write(a.join("one.txt"), "one").unwrap();
        commit(&a, "One").unwrap();
        push(&a).unwrap();
        git(&b, &["fetch", "-q"], QUICK).unwrap();
        git(&b, &["branch", "-q", "--set-upstream-to=origin/main", "main"], QUICK).unwrap_or_default();
        git(&b, &["reset", "-q", "--hard", "origin/main"], QUICK).unwrap();
        std::fs::write(a.join("two.txt"), "two").unwrap();
        commit(&a, "Two").unwrap();
        push(&a).unwrap();
        let s = fetch(&b).unwrap();
        assert_eq!((s["ahead"].as_u64(), s["behind"].as_u64()), (Some(0), Some(1)));
        // Work in progress goes aside, the pull comes in, and the work comes back.
        std::fs::write(b.join("draft.txt"), "draft").unwrap();
        stash(&b, "my draft").unwrap();
        assert!(!b.join("draft.txt").exists());
        assert_eq!(stashes(&b).unwrap()["stashes"][0]["message"], "my draft");
        assert_eq!(stash(&b, "").unwrap_err(), "There are no changes to put aside.");
        assert_eq!(pull(&b).unwrap()["conflicts"], 0);
        assert_eq!(std::fs::read_to_string(b.join("two.txt")).unwrap(), "two");
        assert_eq!(status(&b)["behind"].as_u64(), Some(0));
        unstash(&b, 0, true).unwrap();
        assert_eq!(std::fs::read_to_string(b.join("draft.txt")).unwrap(), "draft");
        assert_eq!(stashes(&b).unwrap()["stashes"].as_array().unwrap().len(), 1);
        drop_stash(&b, 0).unwrap();
        assert_eq!(stashes(&b).unwrap()["stashes"], json!([]));
        assert!(pull(&dir.path().join("nowhere")).is_err());
    }

    #[test]
    fn a_repository_is_read_committed_and_pushed() {
        let dir = tempfile::tempdir().unwrap();
        let remote = dir.path().join("remote.git");
        let work = dir.path().join("work");
        std::fs::create_dir(&work).unwrap();
        assert_eq!(status(&work)["repo"], false);
        assert!(commit(&work, "x").is_err());
        git(dir.path(), &["init", "-q", "--bare", remote.to_str().unwrap()], QUICK).unwrap();
        for args in [&["init", "-q", "-b", "main"][..], &["config", "user.email", "t@example.com"], &["config", "user.name", "T"], &["remote", "add", "origin", remote.to_str().unwrap()]] {
            git(&work, args, QUICK).unwrap();
        }
        std::fs::write(work.join("a.txt"), "one").unwrap();
        let s = status(&work);
        assert_eq!(s["branch"], "main");
        assert_eq!(s["changes"], json!([{ "status": "??", "path": "a.txt", "staged": false, "unstaged": true }]));
        assert!(commit(&work, "  ").is_err());
        assert!(commit(&work, "Add a").unwrap()["commit"].as_str().is_some());
        assert_eq!(commit(&work, "again").unwrap_err(), "There is nothing to commit.");
        assert_eq!(push(&work).unwrap()["branch"], "main");
        assert_eq!(status(&work)["ahead"], 0);
        std::fs::write(work.join("a.txt"), "two").unwrap();
        commit(&work, "Change a").unwrap();
        let s = status(&work);
        assert_eq!((s["branch"].as_str(), s["ahead"].as_u64(), s["changes"].as_array().map(Vec::len)), (Some("main"), Some(1), Some(0)));
    }

    #[test]
    fn branches_are_listed_switched_and_started_history_read_and_a_file_put_back() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        if git(d, &["init", "-q", "-b", "main"], QUICK).is_err() {
            return;
        }
        let _ = git(d, &["config", "user.email", "test@example.com"], QUICK);
        let _ = git(d, &["config", "user.name", "Test"], QUICK);
        std::fs::write(d.join("a.txt"), "one\n").unwrap();
        commit(d, "First\n\nWhy it was done.").unwrap();
        let list = branches(d).unwrap();
        assert_eq!((list["branches"][0]["name"].as_str(), list["branches"][0]["current"].as_bool()), (Some("main"), Some(true)));
        // A new branch from here, then back; a name git would refuse, or one like an option, is refused first.
        switch(d, "fix/split-cents", true).unwrap();
        assert_eq!(status(d)["branch"], "fix/split-cents");
        assert!(switch(d, "-x", true).is_err());
        assert!(switch(d, "a..b", true).unwrap_err().contains("cannot be a branch name"));
        assert!(switch(d, "nope", false).is_err());
        std::fs::write(d.join("a.txt"), "two\n").unwrap();
        commit(d, "Second").unwrap();
        let names: Vec<(String, bool)> = branches(d).unwrap()["branches"].as_array().unwrap().iter().map(|b| (b["name"].as_str().unwrap().to_owned(), b["current"].as_bool().unwrap())).collect();
        assert_eq!(names, [("fix/split-cents".to_owned(), true), ("main".to_owned(), false)]);
        switch(d, "main", false).unwrap();
        let names: Vec<(String, bool)> = branches(d).unwrap()["branches"].as_array().unwrap().iter().map(|b| (b["name"].as_str().unwrap().to_owned(), b["current"].as_bool().unwrap())).collect();
        assert_eq!(names, [("main".to_owned(), true), ("fix/split-cents".to_owned(), false)]);
        switch(d, "fix/split-cents", false).unwrap();
        let h = history(d, 10, None, None);
        let commits = h["commits"].as_array().unwrap();
        assert_eq!(commits.len(), 2);
        assert_eq!((commits[0]["subject"].as_str(), commits[0]["author"].as_str(), commits[0]["pushed"].as_bool()), (Some("Second"), Some("Test"), Some(false)));
        let first = show(d, commits[1]["id"].as_str().unwrap()).unwrap();
        assert_eq!(first["message"], "First\n\nWhy it was done.");
        assert_eq!(first["files"], json!([{ "path": "a.txt", "added": 1, "removed": 0 }]));
        assert!(show(d, "HEAD; rm").is_err());
        switch(d, "main", false).unwrap();
        assert_eq!(std::fs::read_to_string(d.join("a.txt")).unwrap(), "one\n");
        // Discard: a changed file goes back to the commit, a new one goes, and nothing outside is touched.
        std::fs::write(d.join("a.txt"), "changed\n").unwrap();
        std::fs::write(d.join("new.txt"), "new\n").unwrap();
        discard(d, "a.txt").unwrap();
        discard(d, "new.txt").unwrap();
        assert_eq!(std::fs::read_to_string(d.join("a.txt")).unwrap(), "one\n");
        assert!(!d.join("new.txt").exists());
        assert_eq!(status(d)["changes"], json!([]));
        for bad in ["../x", "/etc/passwd", ".git/config", "-f", "C:x"] {
            assert!(discard(d, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn staged_files_are_all_a_commit_takes_and_can_be_taken_out_again() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        if git(d, &["init", "-q", "-b", "main"], QUICK).is_err() {
            return;
        }
        let _ = git(d, &["config", "user.email", "test@example.com"], QUICK);
        let _ = git(d, &["config", "user.name", "Test"], QUICK);
        std::fs::write(d.join("a.txt"), "one\n").unwrap();
        // Before the first commit too: staged, then out again.
        stage(d, &["a.txt"], true).unwrap();
        assert_eq!(status(d)["changes"][0]["status"], "A");
        stage(d, &["a.txt"], false).unwrap();
        assert_eq!(status(d)["changes"][0]["status"], "??");
        commit(d, "First").unwrap();
        std::fs::write(d.join("a.txt"), "two\n").unwrap();
        std::fs::write(d.join("b.txt"), "new\n").unwrap();
        stage(d, &["b.txt"], true).unwrap();
        let s = status(d);
        let of = |p: &str| s["changes"].as_array().unwrap().iter().find(|c| c["path"] == p).map(|c| c["status"].as_str().unwrap().to_owned());
        assert_eq!((of("a.txt").as_deref(), of("b.txt").as_deref()), (Some("M"), Some("A")));
        let flags = |p: &str| s["changes"].as_array().unwrap().iter().find(|c| c["path"] == p).map(|c| (c["staged"].as_bool().unwrap(), c["unstaged"].as_bool().unwrap()));
        assert_eq!((flags("a.txt"), flags("b.txt")), (Some((false, true)), Some((true, false))));
        commit(d, "Only b").unwrap();
        assert_eq!(status(d)["changes"], json!([{ "status": "M", "path": "a.txt", "staged": false, "unstaged": true }]), "the unstaged change stays out");
        assert_eq!(std::fs::read_to_string(d.join("a.txt")).unwrap(), "two\n");
        stage(d, &["a.txt"], true).unwrap();
        stage(d, &["a.txt"], false).unwrap();
        assert_eq!(std::fs::read_to_string(d.join("a.txt")).unwrap(), "two\n", "unstaging keeps the file as it is");
        for bad in [&["../x"][..], &["-A"], &[".git/config"], &[]] {
            assert!(stage(d, bad, true).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn a_merge_that_conflicts_stays_open_until_each_file_is_settled_then_finishes_or_aborts() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        if git(d, &["init", "-q", "-b", "main"], QUICK).is_err() {
            return;
        }
        let _ = git(d, &["config", "user.email", "test@example.com"], QUICK);
        let _ = git(d, &["config", "user.name", "Test"], QUICK);
        std::fs::write(d.join("a.txt"), "one\n").unwrap();
        commit(d, "First").unwrap();
        switch(d, "other", true).unwrap();
        std::fs::write(d.join("a.txt"), "theirs\n").unwrap();
        commit(d, "Theirs").unwrap();
        switch(d, "main", false).unwrap();
        std::fs::write(d.join("a.txt"), "mine\n").unwrap();
        commit(d, "Mine").unwrap();
        assert!(status(d)["doing"].is_null());
        assert_eq!(merge(d, "other").unwrap()["conflicts"], 1);
        assert_eq!(status(d)["doing"], json!({ "kind": "merge", "from": "other" }));
        assert!(std::fs::read_to_string(d.join("a.txt")).unwrap().contains("<<<<<<<"));
        assert!(finish(d).unwrap_err().contains("a.txt is still in conflict"));
        // Abort puts everything back as it was.
        abort(d).unwrap();
        assert!(status(d)["doing"].is_null());
        assert_eq!(std::fs::read_to_string(d.join("a.txt")).unwrap(), "mine\n");
        // Again, settled this time: the file written and staged, then the merge's commit.
        merge(d, "other").unwrap();
        std::fs::write(d.join("a.txt"), "mine\ntheirs\n").unwrap();
        stage(d, &["a.txt"], true).unwrap();
        finish(d).unwrap();
        assert!(status(d)["doing"].is_null());
        assert!(git(d, &["log", "-1", "--format=%s"], QUICK).unwrap().starts_with("Merge branch 'other'"));
        assert!(finish(d).is_err() && abort(d).is_err(), "nothing going on");
        assert!(merge(d, "-x").is_err());
    }

    #[test]
    fn the_branch_line_gives_the_branch_and_what_is_not_pushed() {
        assert_eq!(branch_line("main"), ("main".into(), None, None));
        assert_eq!(branch_line("No commits yet on main"), ("main".into(), None, None));
        assert_eq!(branch_line("feature/x...origin/feature/x"), ("feature/x".into(), Some(0), Some(0)));
        assert_eq!(branch_line("main...origin/main [ahead 12, behind 1]"), ("main".into(), Some(12), Some(1)));
        assert_eq!(branch_line("main...origin/main [behind 3]"), ("main".into(), Some(0), Some(3)));
        assert_eq!(branch_line("HEAD (no branch)"), (String::new(), None, None));
    }

    #[test]
    fn a_review_gets_changes_and_new_files_as_one_diff_cut_to_size() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        assert_eq!(diff(d, 1000), json!({ "repo": false }));
        if git(d, &["init", "-q"], QUICK).is_err() {
            return;
        }
        let _ = git(d, &["config", "user.email", "test@example.com"], QUICK);
        let _ = git(d, &["config", "user.name", "Test"], QUICK);
        std::fs::write(d.join("a.js"), "one\ntwo\n").unwrap();
        commit(d, "first").unwrap();
        std::fs::write(d.join("a.js"), "one\n2\n").unwrap();
        std::fs::write(d.join("b.js"), "new\n").unwrap();
        let all = diff(d, 10_000);
        let text = all["diff"].as_str().unwrap();
        assert!(text.contains("-two\n+2\n"), "{text}");
        assert!(text.contains("+++ b/b.js\n@@ -0,0 +1,1 @@\n+new\n"), "{text}");
        assert_eq!(all["truncated"], false);
        let cut = diff(d, 40);
        assert_eq!(cut["truncated"], true);
        assert!(cut["diff"].as_str().unwrap().len() <= 40 && cut["diff"].as_str().unwrap().ends_with('\n'));
    }

    #[test]
    fn the_last_commits_text_keeps_its_last_newline() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        if git(d, &["init", "-q"], QUICK).is_err() {
            return;
        }
        let _ = git(d, &["config", "user.email", "test@example.com"], QUICK);
        let _ = git(d, &["config", "user.name", "Test"], QUICK);
        std::fs::create_dir_all(d.join("src")).unwrap();
        std::fs::write(d.join("src/a.js"), "one\ntwo\n").unwrap();
        assert_eq!(head_text(d, "src/a.js")["text"], Value::Null);
        commit(d, "first").unwrap();
        std::fs::write(d.join("src/a.js"), "changed").unwrap();
        assert_eq!(head_text(d, "src/a.js")["text"], "one\ntwo\n");
        assert_eq!(head_text(d, "../x")["text"], Value::Null);
        assert_eq!(head_text(&d.join("src"), "a.js"), json!({ "repo": false }));
    }

    #[test]
    fn blame_reads_lines_and_commits() {
        let a = "a".repeat(40);
        let z = "0".repeat(40);
        let porcelain = format!("{a} 1 1 2\nauthor Ann\nauthor-time 100\nsummary First\nfilename x\n\tone\n{a} 2 2\n\ttwo\n{z} 3 3 1\nauthor Not Committed Yet\nauthor-time 200\nsummary Version of x\n\tthree\n");
        assert_eq!(blame_of(&porcelain), json!({ "ok": true, "lines": ["aaaaaaa", "aaaaaaa", ""], "commits": { "aaaaaaa": { "author": "Ann", "when": 100, "subject": "First" } } }));
        assert!(!safe_path("../x") && !safe_path("-n") && !safe_path("/etc") && safe_path("src/a.ts"));
    }
}

