//! Pull requests in Code, through the person's own GitHub CLI (`gh`, signed in with `gh auth login`): the project's
//! open pull requests, one's description, conversation, review comments and changes, checking one out, and writing a
//! comment or a reply. Mobius keeps no GitHub token; `gh` does the asking as the person. `MOBIUS_GH` names another
//! program to run instead (tests use a stand-in).

use serde_json::{json, Value};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(60);

fn program() -> String {
    std::env::var("MOBIUS_GH").ok().filter(|p| !p.is_empty()).unwrap_or_else(|| "gh".to_owned())
}

/// Runs `gh` in the project with `input` on its standard input; what it printed, or what went wrong as a person reads it.
fn gh(dir: &Path, args: &[&str], input: Option<&str>) -> Result<String, Value> {
    let prog = program();
    let mut cmd = if prog.ends_with(".js") {
        let mut c = Command::new("node");
        c.arg(&prog);
        c
    } else {
        Command::new(&prog)
    };
    cmd.args(args).current_dir(dir).stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped()).env("GH_PROMPT_DISABLED", "1").env("NO_COLOR", "1").env("GH_NO_UPDATE_NOTIFIER", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let mut child = cmd.spawn().map_err(|_| json!({ "ok": false, "missing": true, "message": "Pull requests need the GitHub CLI (gh). Install it from cli.github.com, then sign in with gh auth login." }))?;
    if let (Some(text), Some(mut stdin)) = (input, child.stdin.take()) {
        let _ = stdin.write_all(text.as_bytes());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(child.wait_with_output());
    });
    let out = rx.recv_timeout(TIMEOUT).map_err(|_| json!({ "ok": false, "message": "GitHub took too long to answer." }))?.map_err(|e| json!({ "ok": false, "message": e.to_string() }))?;
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
    }
    let said = String::from_utf8_lossy(&out.stderr).trim().to_owned();
    let signed_out = said.contains("gh auth login") || said.contains("not logged");
    let message = if signed_out { "Sign in to GitHub first: run gh auth login in a terminal.".to_owned() } else if said.is_empty() { "GitHub would not do that.".to_owned() } else { said.lines().last().unwrap_or("").chars().take(400).collect() };
    Err(json!({ "ok": false, "signedOut": signed_out, "message": message }))
}

fn parse(text: &str) -> Result<Value, Value> {
    serde_json::from_str(text).map_err(|_| json!({ "ok": false, "message": "GitHub's answer could not be read." }))
}

/// A pull request's number, as typed or given.
fn number(n: &str) -> Result<String, Value> {
    n.parse::<u64>().map(|n| n.to_string()).map_err(|_| json!({ "ok": false, "message": "Which pull request?" }))
}

/// The project's open pull requests, newest first.
pub fn list(dir: &Path) -> Value {
    let out = gh(dir, &["pr", "list", "--state", "open", "--limit", "50", "--json", "number,title,author,headRefName,isDraft,updatedAt,reviewDecision"], None).and_then(|t| parse(&t));
    match out {
        Ok(prs) => json!({ "ok": true, "prs": prs }),
        Err(e) => e,
    }
}

/// One pull request: its description and conversation, its reviews and the comments on its lines, and its changes as a patch.
pub fn view(dir: &Path, n: &str) -> Value {
    let run = || -> Result<Value, Value> {
        let n = number(n)?;
        let mut pr = parse(&gh(dir, &["pr", "view", &n, "--json", "number,title,body,author,headRefName,baseRefName,url,state,isDraft,comments,reviews,additions,deletions"], None)?)?;
        let comments = gh(dir, &["api", &format!("repos/{{owner}}/{{repo}}/pulls/{n}/comments?per_page=100")], None).and_then(|t| parse(&t)).unwrap_or_else(|_| json!([]));
        pr["lineComments"] = Value::Array(comments.as_array().into_iter().flatten().map(|c| json!({
            "id": c["id"], "path": c["path"], "line": c["line"].as_u64().or_else(|| c["original_line"].as_u64()), "body": c["body"],
            "author": c["user"]["login"], "when": c["created_at"], "replyTo": c["in_reply_to_id"],
        })).collect());
        pr["patch"] = json!(gh(dir, &["pr", "diff", &n, "--color", "never"], None)?);
        pr["ok"] = json!(true);
        Ok(pr)
    };
    run().unwrap_or_else(|e| e)
}

/// Checks the pull request's branch out in the project.
pub fn checkout(dir: &Path, n: &str) -> Value {
    match number(n).and_then(|n| gh(dir, &["pr", "checkout", &n], None)) {
        Ok(_) => json!({ "ok": true }),
        Err(e) => e,
    }
}

/// Writes a comment on the pull request's conversation, or (with `reply_to`) a reply on a line comment's thread.
pub fn comment(dir: &Path, n: &str, body: &str, reply_to: Option<u64>) -> Value {
    if body.trim().is_empty() {
        return json!({ "ok": false, "message": "Write something first." });
    }
    let run = || -> Result<Value, Value> {
        let n = number(n)?;
        let path = match reply_to {
            Some(id) => format!("repos/{{owner}}/{{repo}}/pulls/{n}/comments/{id}/replies"),
            None => format!("repos/{{owner}}/{{repo}}/issues/{n}/comments"),
        };
        gh(dir, &["api", "--method", "POST", &path, "--input", "-"], Some(&json!({ "body": body }).to_string()))?;
        Ok(json!({ "ok": true }))
    };
    run().unwrap_or_else(|e| e)
}

/// Pushes the branch and opens a pull request for it, its title and description as given: its number and address.
pub fn create(dir: &Path, title: &str, body: &str) -> Value {
    let title = title.trim();
    if title.is_empty() || title.len() > 256 {
        return json!({ "ok": false, "message": "A pull request needs a title of a line." });
    }
    let run = || -> Result<Value, Value> {
        let pushed = crate::apps::code::code_git::push(dir).map_err(|e| json!({ "ok": false, "message": e }))?;
        let said = gh(dir, &["pr", "create", "--title", title, "--body-file", "-"], Some(body))?;
        let url = said.lines().rev().map(str::trim).find(|l| l.starts_with("https://")).unwrap_or("").to_owned();
        let number = url.rsplit('/').next().and_then(|n| n.parse::<u64>().ok());
        Ok(json!({ "ok": true, "url": url, "number": number, "branch": pushed["branch"] }))
    };
    run().unwrap_or_else(|e| e)
}

/// One check as a person reads it: its name, pass, fail or pending, and where its log is.
fn check_of(c: &Value) -> Value {
    // A check run says status and conclusion; an older commit status says state.
    let name = c["name"].as_str().or_else(|| c["context"].as_str()).unwrap_or("Check");
    let up = |v: &Value| v.as_str().unwrap_or("").to_ascii_uppercase();
    let (status, conclusion, state) = (up(&c["status"]), up(&c["conclusion"]), up(&c["state"]));
    let result = if !state.is_empty() {
        match state.as_str() { "SUCCESS" => "pass", "PENDING" | "EXPECTED" => "pending", _ => "fail" }
    } else if status != "COMPLETED" {
        "pending"
    } else {
        match conclusion.as_str() { "SUCCESS" | "NEUTRAL" | "SKIPPED" => "pass", _ => "fail" }
    };
    let link = c["detailsUrl"].as_str().or_else(|| c["targetUrl"].as_str()).unwrap_or("");
    json!({ "name": name, "state": result, "link": link })
}

/// The checks on the pull request for the branch checked out here: each one, and the pull request itself.
pub fn checks(dir: &Path) -> Value {
    let run = || -> Result<Value, Value> {
        let pr = parse(&gh(dir, &["pr", "view", "--json", "number,url,state,statusCheckRollup"], None)?)?;
        let list: Vec<Value> = pr["statusCheckRollup"].as_array().into_iter().flatten().map(check_of).collect();
        Ok(json!({ "ok": true, "number": pr["number"], "url": pr["url"], "state": pr["state"], "checks": list }))
    };
    run().unwrap_or_else(|e| e)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_read_as_pass_fail_or_pending() {
        assert_eq!(check_of(&json!({ "name": "test", "status": "COMPLETED", "conclusion": "SUCCESS", "detailsUrl": "https://x/1" })), json!({ "name": "test", "state": "pass", "link": "https://x/1" }));
        assert_eq!(check_of(&json!({ "name": "lint", "status": "COMPLETED", "conclusion": "FAILURE" }))["state"], "fail");
        assert_eq!(check_of(&json!({ "name": "build", "status": "IN_PROGRESS" }))["state"], "pending");
        assert_eq!(check_of(&json!({ "context": "ci/old", "state": "ERROR", "targetUrl": "https://y" })), json!({ "name": "ci/old", "state": "fail", "link": "https://y" }));
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(create(dir.path(), " ", "")["ok"], json!(false));
        assert_eq!(create(dir.path(), "Fix it", "")["ok"], json!(false));
    }

    #[test]
    fn a_missing_gh_says_how_to_get_it_and_numbers_are_checked() {
        let dir = tempfile::tempdir().unwrap();
        // Without gh it says how to get it; with gh, that this folder is not a repository. Either way, not ok.
        assert_eq!(list(dir.path())["ok"], json!(false));
        assert_eq!(checkout(dir.path(), "x")["message"], json!("Which pull request?"));
        assert_eq!(comment(dir.path(), "1", "  ", None)["message"], json!("Write something first."));
    }
}
