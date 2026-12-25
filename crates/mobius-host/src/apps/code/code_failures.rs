//! What failed, read out of a test or build run's output: each failing test or error as a name, a place
//! (`file:line`) and a one-line message, so the agent and the person see "Failing: …" before the whole log.
//!
//! Reads the usual runners and checkers as they print by default: cargo test (and rustc errors), Jest, Vitest,
//! pytest, go test (and go build errors), tsc and ESLint (stylish and unix). Anything else gives an empty list and the
//! output speaks for itself. The output is the project's own and untrusted: this only cuts lines out of it.
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Value, json};

/// The most failures listed; the rest are counted.
pub const MAX_LISTED: usize = 20;
/// How long a message may be in the list.
const MAX_MESSAGE: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Failure {
    /// The test's name (`tests::adds`, `sum › adds two`, `tests/test_x.py::test_a`), or none for an error in a file.
    pub name: Option<String>,
    pub file: Option<String>,
    pub line: Option<u32>,
    pub message: String,
}

impl Failure {
    fn new(name: Option<&str>, file: Option<&str>, line: Option<u32>, message: &str) -> Failure {
        Failure { name: name.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty()), file: file.map(str::to_owned), line, message: one_line(message) }
    }

    pub fn to_json(&self) -> Value {
        json!({ "name": self.name, "file": self.file, "line": self.line, "message": self.message })
    }

    /// `name - file:line - message`, leaving out what is not known.
    pub fn describe(&self) -> String {
        let mut parts: Vec<String> = Vec::new();
        if let Some(n) = &self.name {
            parts.push(n.clone());
        }
        match (&self.file, self.line) {
            (Some(f), Some(l)) => parts.push(format!("{f}:{l}")),
            (Some(f), None) => parts.push(f.clone()),
            _ => {}
        }
        if !self.message.is_empty() {
            parts.push(self.message.clone());
        }
        parts.join(" - ")
    }
}

fn one_line(text: &str) -> String {
    let t = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() > MAX_MESSAGE { format!("{}…", t.chars().take(MAX_MESSAGE - 1).collect::<String>()) } else { t }
}

macro_rules! re {
    ($name:ident, $pattern:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($pattern).expect("a valid pattern"));
    };
}

// cargo test: `thread 'tests::adds' panicked at src/lib.rs:10:5:` then the message (Rust 1.73+), or the older
// `thread 'tests::adds' panicked at 'message', src/lib.rs:10:5`.
re!(RUST_PANIC, r"^thread '([^']+)' panicked at (?:'(.*)', )?([^\s:][^:]*?):(\d+)(?::\d+)?:?\s*$");
// rustc: `error[E0308]: mismatched types` then ` --> src/main.rs:4:18`.
re!(RUST_ERROR, r"^error(?:\[(E\d+)\])?: (.+)$");
re!(RUST_AT, r"^\s*--> ([^:]+?):(\d+):\d+");
// Jest: ` FAIL  tests/sum.test.js`, `  ● sum › adds two`, then `at … (tests/sum.test.js:4:21)`.
re!(JEST_FILE, r"^\s*FAIL\s+(\S+)\s*$");
re!(JEST_NAME, r"^\s*● (.+)$");
re!(JS_AT, r"\(?((?:[A-Za-z]:)?[^\s():]+\.(?:[cm]?[jt]sx?|vue|svelte)):(\d+):\d+\)?\s*$");
// Vitest: ` FAIL  tests/sum.test.ts > sum > adds two`, the error, then ` ❯ tests/sum.test.ts:4:21`.
re!(VITEST_FAIL, r"^\s*FAIL\s+(\S+) > (.+)$");
re!(VITEST_AT, r"^\s*❯ ((?:[A-Za-z]:)?[^\s:]+):(\d+):\d+");
// pytest: `FAILED tests/test_x.py::test_a - assert 1 == 2` / `ERROR tests/test_x.py - ImportError`.
re!(PYTEST, r"^(FAILED|ERROR) (\S+?)(?: - (.*))?$");
// go test: `--- FAIL: TestAdd (0.00s)` then `    sum_test.go:8: got 3, want 4`; go build: `./sum.go:5:2: undefined: x`.
re!(GO_FAIL, r"^\s*--- FAIL: (\S+)");
re!(GO_AT, r"^\s+([\w./-]+\.go):(\d+): (.+)$");
re!(GO_BUILD, r"^(\.?/?[\w./-]+\.go):(\d+):\d+: (.+)$");
// tsc: `src/a.ts(3,5): error TS2322: …` or, pretty, `src/a.ts:3:5 - error TS2322: …`.
re!(TSC, r"^((?:[A-Za-z]:)?[^\s(:]+\.[cm]?[jt]sx?)(?:\((\d+),\d+\):|:(\d+):\d+ -) error (TS\d+): (.+)$");
// ESLint stylish: a file on its own line, then `  3:5  error  message  rule`; unix: `src/a.ts:3:5: message [Error/rule]`.
re!(ESLINT_FILE, r"^((?:[A-Za-z]:)?[/\\]?[^\s:]+\.[cm]?[jt]sx?|(?:[A-Za-z]:)?[/\\][^:]+\.[cm]?[jt]sx?)\s*$");
re!(ESLINT_ROW, r"^\s+(\d+):\d+\s+error\s+(.+?)(?:\s{2,}(\S+))?\s*$");
re!(ESLINT_UNIX, r"^((?:[A-Za-z]:)?[^\s:]+\.[cm]?[jt]sx?):(\d+):\d+: (.+) \[Error(?:/(\S+))?\]$");

/// The failures in a run's output, in the order they were printed, without repeats. `dir`, the project's folder,
/// is taken off paths printed in full.
pub fn failures(output: &str, dir: Option<&Path>) -> Vec<Failure> {
    let lines: Vec<&str> = output.lines().collect();
    let mut out: Vec<Failure> = Vec::new();
    let mut add = |f: Failure| {
        if !out.iter().any(|o| o.name == f.name && o.file == f.file && o.line == f.line) {
            out.push(f);
        }
    };
    let next_text = |from: usize, stop: &dyn Fn(&str) -> bool| -> Option<&str> {
        lines.iter().skip(from).take(12).take_while(|l| !stop(l)).map(|l| l.trim()).find(|l| !l.is_empty())
    };
    let mut jest_file: Option<String> = None;
    let mut eslint_file: Option<String> = None;
    for (i, line) in lines.iter().enumerate() {
        if let Some(c) = RUST_PANIC.captures(line) {
            let message = c.get(2).map(|m| m.as_str().to_owned()).or_else(|| next_text(i + 1, &|l| l.starts_with("note:") || l.starts_with("----")).map(str::to_owned)).unwrap_or_default();
            add(Failure::new(Some(&c[1]), Some(&c[3]), c[4].parse().ok(), &message));
            continue;
        }
        if let Some(c) = RUST_ERROR.captures(line)
            && let Some(at) = lines.iter().skip(i + 1).take(3).find_map(|l| RUST_AT.captures(l))
        {
            let message = match c.get(1) {
                Some(code) => format!("{} ({})", &c[2], code.as_str()),
                None => c[2].to_owned(),
            };
            add(Failure::new(None, Some(&at[1]), at[2].parse().ok(), &message));
            continue;
        }
        if let Some(c) = VITEST_FAIL.captures(line) {
            let file = c[1].to_owned();
            let name = c[2].replace(" > ", " › ");
            let mut message = String::new();
            let mut at: Option<(String, u32)> = None;
            for l in lines.iter().skip(i + 1).take(40) {
                if VITEST_FAIL.is_match(l) || l.trim_start().starts_with('⎯') && !message.is_empty() && at.is_some() {
                    break;
                }
                if let Some(a) = VITEST_AT.captures(l) {
                    at = Some((a[1].to_owned(), a[2].parse().unwrap_or(0)));
                    break;
                }
                if message.is_empty() && !l.trim().is_empty() && !l.trim_start().starts_with('⎯') {
                    message = l.trim().to_owned();
                }
            }
            let (file, line) = at.map_or((file, None), |(f, l)| (f, Some(l)));
            add(Failure::new(Some(&name), Some(&file), line, &message));
            continue;
        }
        if let Some(c) = JEST_FILE.captures(line) {
            jest_file = Some(c[1].to_owned());
            continue;
        }
        if let Some(c) = JEST_NAME.captures(line) {
            let mut message = String::new();
            let mut at: Option<(String, u32)> = None;
            for l in lines.iter().skip(i + 1).take(60) {
                if JEST_NAME.is_match(l) || JEST_FILE.is_match(l) {
                    break;
                }
                let t = l.trim();
                if message.is_empty() && !t.is_empty() {
                    message = t.to_owned();
                }
                if t.starts_with("at ")
                    && let Some(a) = JS_AT.captures(t)
                    && !a[1].contains("node_modules")
                {
                    at = Some((a[1].to_owned(), a[2].parse().unwrap_or(0)));
                    break;
                }
            }
            let (file, line) = match at {
                Some((f, l)) => (Some(f), Some(l)),
                None => (jest_file.clone(), None),
            };
            add(Failure::new(Some(&c[1]), file.as_deref(), line, &message));
            continue;
        }
        if let Some(c) = PYTEST.captures(line) {
            let id = &c[2];
            let file = id.split("::").next().unwrap_or(id);
            if !file.ends_with(".py") {
                continue;
            }
            // The line the traceback ends on in that file: `tests/test_x.py:5: AssertionError`.
            let prefix = format!("{file}:");
            let at = lines.iter().rev().filter_map(|l| l.strip_prefix(&prefix)).find_map(|rest| rest.split(':').next().and_then(|n| n.parse::<u32>().ok()));
            let name = if &c[1] == "ERROR" && !id.contains("::") { None } else { Some(id) };
            add(Failure::new(name, Some(file), at, c.get(3).map_or("", |m| m.as_str())));
            continue;
        }
        if let Some(c) = GO_FAIL.captures(line) {
            let at = lines.iter().skip(i + 1).take(10).take_while(|l| !GO_FAIL.is_match(l)).find_map(|l| GO_AT.captures(l));
            match at {
                Some(a) => add(Failure::new(Some(&c[1]), Some(&a[1]), a[2].parse().ok(), &a[3])),
                None => add(Failure::new(Some(&c[1]), None, None, "")),
            }
            continue;
        }
        if let Some(c) = GO_BUILD.captures(line) {
            add(Failure::new(None, Some(c[1].trim_start_matches("./")), c[2].parse().ok(), &c[3]));
            continue;
        }
        if let Some(c) = TSC.captures(line) {
            let at = c.get(2).or_else(|| c.get(3)).and_then(|m| m.as_str().parse().ok());
            add(Failure::new(None, Some(&c[1]), at, &format!("{} ({})", &c[5], &c[4])));
            continue;
        }
        if let Some(c) = ESLINT_UNIX.captures(line) {
            let message = match c.get(4) { Some(rule) => format!("{} ({})", &c[3], rule.as_str()), None => c[3].to_owned() };
            add(Failure::new(None, Some(&c[1]), c[2].parse().ok(), &message));
            continue;
        }
        if let Some(c) = ESLINT_FILE.captures(line) {
            eslint_file = Some(c[1].to_owned());
            continue;
        }
        if let Some(file) = &eslint_file
            && let Some(c) = ESLINT_ROW.captures(line)
        {
            let message = match c.get(3) { Some(rule) => format!("{} ({})", &c[2], rule.as_str()), None => c[2].to_owned() };
            add(Failure::new(None, Some(file), c[1].parse().ok(), &message));
            continue;
        }
        if line.trim().is_empty() {
            eslint_file = None;
        }
    }
    if let Some(dir) = dir {
        for f in &mut out {
            if let Some(file) = &f.file {
                f.file = Some(relative(file, dir));
            }
        }
    }
    out
}

/// A path printed in full as the project's own, from its folder, with `/`.
fn relative(file: &str, dir: &Path) -> String {
    let path = Path::new(file);
    let real = std::fs::canonicalize(dir).ok();
    let inside = path.strip_prefix(dir).ok().or_else(|| real.as_deref().and_then(|d| path.strip_prefix(d).ok()));
    match inside {
        Some(rest) => rest.to_string_lossy().replace('\\', "/"),
        None => file.replace('\\', "/"),
    }
}

/// The list as the agent reads it, atop a failed run's output: `Failing:` and one line each.
pub fn summary(found: &[Failure]) -> Option<String> {
    if found.is_empty() {
        return None;
    }
    let mut text = String::from("Failing:");
    for f in found.iter().take(MAX_LISTED) {
        text.push_str("\n- ");
        text.push_str(&f.describe());
    }
    if found.len() > MAX_LISTED {
        text.push_str(&format!("\n- and {} more", found.len() - MAX_LISTED));
    }
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn described(output: &str) -> Vec<String> {
        failures(output, None).iter().map(Failure::describe).collect()
    }

    #[test]
    fn cargo_test_and_rustc() {
        let out = "running 2 tests\ntest tests::adds ... FAILED\n\nfailures:\n\n---- tests::adds stdout ----\n\nthread 'tests::adds' panicked at src/lib.rs:10:5:\nassertion `left == right` failed\n  left: 3\n right: 4\nnote: run with `RUST_BACKTRACE=1`\n\n---- tests::old stdout ----\nthread 'tests::old' panicked at 'boom', src/old.rs:3:9\n";
        assert_eq!(described(out), ["tests::adds - src/lib.rs:10 - assertion `left == right` failed", "tests::old - src/old.rs:3 - boom"]);
        let build = "   Compiling p v0.1.0\nerror[E0308]: mismatched types\n --> src/main.rs:4:18\n  |\n4 |     let x: u8 = \"a\";\n\nwarning: unused\n --> src/a.rs:1:1\nerror: could not compile `p`\n";
        assert_eq!(described(build), ["src/main.rs:4 - mismatched types (E0308)"]);
    }

    #[test]
    fn jest_and_vitest() {
        let jest = " FAIL  tests/sum.test.js\n  sum\n    ✕ adds two (3 ms)\n\n  ● sum › adds two\n\n    expect(received).toBe(expected) // Object.is equality\n\n    Expected: 4\n    Received: 3\n\n      at Object.toBe (node_modules/x/y.js:1:1)\n      at Object.<anonymous> (tests/sum.test.js:4:21)\n\nTests: 1 failed, 1 total\n";
        assert_eq!(described(jest), ["sum › adds two - tests/sum.test.js:4 - expect(received).toBe(expected) // Object.is equality"]);
        let vitest = "⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯\n\n FAIL  tests/sum.test.ts > sum > adds two\nAssertionError: expected 3 to be 4 // Object.is equality\n\n- Expected\n+ Received\n\n ❯ tests/sum.test.ts:4:21\n      2| \n\n⎯⎯⎯⎯[1/1]⎯\n\n Test Files  1 failed (1)\n";
        assert_eq!(described(vitest), ["sum › adds two - tests/sum.test.ts:4 - AssertionError: expected 3 to be 4 // Object.is equality"]);
    }

    #[test]
    fn pytest_and_go() {
        let py = "____ test_a ____\n\n    def test_a():\n>       assert 1 == 2\nE       assert 1 == 2\n\ntests/test_x.py:5: AssertionError\n=== short test summary info ===\nFAILED tests/test_x.py::test_a - assert 1 == 2\nERROR tests/test_y.py - ImportError: no module\n=== 1 failed ===\n";
        assert_eq!(described(py), ["tests/test_x.py::test_a - tests/test_x.py:5 - assert 1 == 2", "tests/test_y.py - ImportError: no module"]);
        let go = "--- FAIL: TestAdd (0.00s)\n    sum_test.go:8: got 3, want 4\nFAIL\nFAIL\texample.com/sum\t0.002s\n";
        assert_eq!(described(go), ["TestAdd - sum_test.go:8 - got 3, want 4"]);
        assert_eq!(described("# example.com/sum\n./sum.go:5:2: undefined: x\n"), ["sum.go:5 - undefined: x"]);
    }

    #[test]
    fn tsc_and_eslint() {
        assert_eq!(described("src/a.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.\n"), ["src/a.ts:3 - Type 'string' is not assignable to type 'number'. (TS2322)"]);
        assert_eq!(described("src/b.tsx:7:1 - error TS2304: Cannot find name 'x'.\n"), ["src/b.tsx:7 - Cannot find name 'x'. (TS2304)"]);
        let dir = Path::new("/home/me/p");
        let stylish = "\n/home/me/p/src/a.ts\n  3:5   error    'x' is assigned a value but never used  no-unused-vars\n  4:1   warning  Unexpected console statement           no-console\n\n✖ 2 problems (1 error, 1 warning)\n";
        assert_eq!(failures(stylish, Some(dir)).iter().map(Failure::describe).collect::<Vec<_>>(), ["src/a.ts:3 - 'x' is assigned a value but never used (no-unused-vars)"]);
        assert_eq!(described("src/a.ts:3:5: 'x' is never used [Error/no-unused-vars]\n"), ["src/a.ts:3 - 'x' is never used (no-unused-vars)"]);
    }

    #[test]
    fn nothing_known_gives_nothing_and_the_list_is_cut() {
        assert!(failures("all good\n3 passed\n", None).is_empty());
        assert_eq!(summary(&[]), None);
        let many: Vec<Failure> = (0..25).map(|i| Failure::new(Some(&format!("t{i}")), None, None, "no")).collect();
        let text = summary(&many).unwrap();
        assert!(text.starts_with("Failing:\n- t0 - no\n"));
        assert!(text.ends_with("- and 5 more"));
        assert_eq!(text.lines().count(), 22);
    }
}
