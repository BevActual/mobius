//! Formatting a Code project's file with the project's own formatter, when it has one: Prettier installed in the
//! project (`node_modules/.bin`), or Ruff or Black for Python. A project's formatter knows the project's own settings
//! (`.prettierrc`, `pyproject.toml`), which a language server's formatting does not, so it comes first; without one,
//! formatting is the language server's (code_lsp.rs). Nothing is downloaded or installed.
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

/// How long a formatter may take on one file.
const TIMEOUT: Duration = Duration::from_secs(10);
/// Files larger than this are not given to a formatter.
const MAX_TEXT: usize = 4 * 1024 * 1024;

/// The files Prettier formats, by extension.
const PRETTIER: &[&str] = &["js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts", "css", "scss", "less", "html", "htm", "vue", "json", "jsonc", "json5", "md", "markdown", "mdx", "yaml", "yml", "graphql", "gql", "hbs", "handlebars"];

/// A project's formatter for one file: its name, where it is, and its arguments (it reads the file's text on its
/// input and writes the formatted text on its output).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Formatter {
    pub name: &'static str,
    program: PathBuf,
    args: Vec<String>,
}

fn extension(file: &str) -> String {
    Path::new(file).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase()
}

/// A program in one of these folders, by its name (with Windows' own endings there).
fn in_folders(folders: &[PathBuf], program: &str) -> Option<PathBuf> {
    let names: Vec<String> = if cfg!(windows) { [".exe", ".cmd", ".bat"].iter().map(|e| format!("{program}{e}")).collect() } else { vec![program.to_owned()] };
    folders.iter().flat_map(|d| names.iter().map(move |n| d.join(n))).find(|p| p.is_file())
}

/// The project's formatter for `file`, if it has one. Prettier only when the project installed it; Ruff, then Black,
/// from the project's own virtual environment or this computer's path.
pub fn formatter_of(dir: &Path, file: &str) -> Option<Formatter> {
    let ext = extension(file);
    if PRETTIER.contains(&ext.as_str())
        && let Some(program) = in_folders(&[dir.join("node_modules").join(".bin")], "prettier")
    {
        return Some(Formatter { name: "Prettier", program, args: vec!["--stdin-filepath".into(), file.into()] });
    }
    if ext == "py" || ext == "pyi" {
        let venv = |name: &str| if cfg!(windows) { dir.join(name).join("Scripts") } else { dir.join(name).join("bin") };
        let path = std::env::var_os("PATH").unwrap_or_default();
        let folders: Vec<PathBuf> = [venv(".venv"), venv("venv")].into_iter().chain(std::env::split_paths(&path)).collect();
        if let Some(program) = in_folders(&folders, "ruff") {
            return Some(Formatter { name: "Ruff", program, args: vec!["format".into(), "--stdin-filename".into(), file.into(), "-".into()] });
        }
        if let Some(program) = in_folders(&folders, "black") {
            return Some(Formatter { name: "Black", program, args: vec!["--quiet".into(), "--stdin-filename".into(), file.into(), "-".into()] });
        }
    }
    None
}

/// The text formatted by the formatter, run in the project's folder; or what went wrong, in a line.
pub fn run(dir: &Path, formatter: &Formatter, text: &str) -> Result<String, String> {
    if text.len() > MAX_TEXT {
        return Err("This file is too large to format".into());
    }
    let mut cmd = Command::new(&formatter.program);
    cmd.args(&formatter.args).current_dir(dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).env("NO_COLOR", "1").env("FORCE_COLOR", "0");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    let mut child = spawn_when_free(&mut cmd).map_err(|e| format!("{} would not start: {e}", formatter.name))?;
    let mut input = child.stdin.take().ok_or("no input")?;
    let given = text.to_owned();
    let writer = std::thread::spawn(move || {
        let _ = input.write_all(given.as_bytes());
    });
    let mut stdout = child.stdout.take().ok_or("no output")?;
    let stderr = child.stderr.take().ok_or("no output")?;
    let out = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = stdout.read_to_end(&mut b);
        b
    });
    let err = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = stderr.take(64 * 1024).read_to_end(&mut b);
        b
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() < TIMEOUT => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{} took too long", formatter.name));
            }
        }
    };
    let _ = writer.join();
    let out = out.join().unwrap_or_default();
    let err = String::from_utf8_lossy(&err.join().unwrap_or_default()).into_owned();
    if !status.success() {
        let line = err.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("it stopped with an error");
        return Err(format!("{} could not format this file: {}", formatter.name, line.chars().take(300).collect::<String>()));
    }
    String::from_utf8(out).map_err(|_| format!("{} gave back text that is not UTF-8", formatter.name))
}

/// The change from `before` to `after` as one edit of whole lines: the lines both share at the start and the end are
/// left alone, so the place being typed at stays where it was when formatting did not touch it. Empty when nothing
/// changed. Places are lines and columns, as the language server's edits are.
pub fn edits_between(before: &str, after: &str) -> Value {
    if before == after {
        return json!([]);
    }
    let old: Vec<&str> = before.split_inclusive('\n').collect();
    let new: Vec<&str> = after.split_inclusive('\n').collect();
    let start = old.iter().zip(&new).take_while(|(a, b)| a == b).count();
    let end = old[start..].iter().rev().zip(new[start..].iter().rev()).take_while(|(a, b)| a == b).count();
    let text: String = new[start..new.len() - end].concat();
    json!([{ "line": start, "character": 0, "endLine": old.len() - end, "endCharacter": 0, "text": text }])
}

/// Start the program, again a few times while it is "text file busy" (ETXTBSY): on Linux a program file just written
/// can still be held open for writing by a child another thread is starting at that moment, until that child runs.
fn spawn_when_free(cmd: &mut Command) -> std::io::Result<std::process::Child> {
    const TEXT_FILE_BUSY: i32 = 26;
    let mut tries = 0;
    loop {
        match cmd.spawn() {
            Err(e) if e.raw_os_error() == Some(TEXT_FILE_BUSY) && tries < 10 && cfg!(unix) => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            other => return other,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Applies one edit as the editor does: a line past the end is the end.
    fn apply(text: &str, edits: &Value) -> String {
        let Some(e) = edits.as_array().and_then(|a| a.first()) else { return text.to_owned() };
        let mut starts = vec![0];
        starts.extend(text.match_indices('\n').map(|(i, _)| i + 1));
        let at = |line: u64| starts.get(usize::try_from(line).unwrap()).copied().unwrap_or(text.len());
        let (from, to) = (at(e["line"].as_u64().unwrap()), at(e["endLine"].as_u64().unwrap()));
        format!("{}{}{}", &text[..from], e["text"].as_str().unwrap(), &text[to..])
    }

    #[test]
    fn a_format_is_one_edit_of_the_lines_that_changed() {
        assert_eq!(edits_between("a\n", "a\n"), json!([]));
        for (before, after) in [("a\nb\nc\n", "a\nB\nc\n"), ("x=1", "x = 1\n"), ("", "a\n"), ("a\nb\n", "a\n"), ("a\n  b\nc", "a\nb\nc\n"), ("é\n😀b\n", "é\n😀 b\n")] {
            let edits = edits_between(before, after);
            assert_eq!(apply(before, &edits), after, "{before:?} -> {after:?}");
        }
        let one = edits_between("a\nb\nc\n", "a\nB\nc\n");
        assert_eq!(one, json!([{ "line": 1, "character": 0, "endLine": 2, "endCharacter": 0, "text": "B\n" }]), "the lines around stay");
    }

    #[test]
    fn prettier_only_when_the_project_installed_it() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(formatter_of(dir.path(), "src/app.ts"), None);
        let bin = dir.path().join("node_modules/.bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join(if cfg!(windows) { "prettier.cmd" } else { "prettier" }), "").unwrap();
        let found = formatter_of(dir.path(), "src/app.ts").unwrap();
        assert_eq!((found.name, found.args.clone()), ("Prettier", vec!["--stdin-filepath".to_owned(), "src/app.ts".to_owned()]));
        assert!(formatter_of(dir.path(), "styles/site.CSS").is_some());
        assert_eq!(formatter_of(dir.path(), "main.rs"), None, "Rust formats through its language server");
    }

    #[test]
    fn python_uses_the_projects_own_ruff_first() {
        let dir = tempfile::tempdir().unwrap();
        let bin = if cfg!(windows) { dir.path().join(".venv/Scripts") } else { dir.path().join(".venv/bin") };
        std::fs::create_dir_all(&bin).unwrap();
        for name in ["black", "ruff"] {
            std::fs::write(bin.join(if cfg!(windows) { format!("{name}.exe") } else { name.to_owned() }), "").unwrap();
        }
        let found = formatter_of(dir.path(), "app/main.py").unwrap();
        assert_eq!(found.name, "Ruff");
        assert_eq!(found.program, bin.join(if cfg!(windows) { "ruff.exe" } else { "ruff" }));
    }

    #[cfg(unix)]
    #[test]
    fn a_formatter_reads_the_text_and_its_errors_come_back_in_a_line() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("fmt");
        std::fs::write(&script, "#!/bin/sh\nif [ \"$1\" = bad ]; then echo 'SyntaxError: Unexpected token (1:3)' >&2; exit 2; fi\ntr a-z A-Z\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let good = Formatter { name: "Prettier", program: script.clone(), args: vec![] };
        assert_eq!(run(dir.path(), &good, "let a\n").unwrap(), "LET A\n");
        let bad = Formatter { name: "Prettier", program: script, args: vec!["bad".into()] };
        assert_eq!(run(dir.path(), &bad, "x").unwrap_err(), "Prettier could not format this file: SyntaxError: Unexpected token (1:3)");
    }
}
