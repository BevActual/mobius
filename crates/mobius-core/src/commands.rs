//! Commands that only look: what Auto lets a command run without asking (as Codex's "known safe" commands do).
//!
//! Deliberately small and strict. A command qualifies only when it is one plain program call, with nothing a shell
//! would treat specially (no `;`, `&`, `|`, redirection, substitution or variables), and the program is one that only
//! reads: listing, showing and searching files, or git's read-only subcommands. Builds and tests run code, so they are
//! not here; the person can always allow one exactly.

/// Programs that only read, with any arguments except the ones in `REFUSED_ARGS`.
const READERS: [&str; 30] = [
    "ls", "dir", "pwd", "cat", "type", "head", "tail", "wc", "echo", "tree", "which", "where", "whoami", "hostname", "rg", "grep", "findstr", "file", "stat", "du", "df",
    "get-childitem", "gci", "get-content", "gc", "select-string", "get-location", "test-path", "resolve-path", "get-item",
];

/// Git's subcommands that only read.
const GIT_READERS: [&str; 8] = ["status", "log", "diff", "show", "rev-parse", "ls-files", "blame", "describe"];

/// Programs whose version alone may be asked.
const VERSIONED: [&str; 13] = ["node", "npm", "npx", "pnpm", "yarn", "cargo", "rustc", "python", "python3", "py", "go", "dotnet", "git"];

/// Arguments that make a reader run or write something (`rg --pre`, `find -exec`, `git diff --output`).
const REFUSED_ARGS: [&str; 12] = ["--pre", "-exec", "-execdir", "-delete", "-ok", "-okdir", "-fprint", "-fprintf", "-fls", "--output", "--ext-diff", "-o"];

/// Characters a shell (sh, cmd or PowerShell) treats specially.
const SPECIAL: [char; 14] = [';', '&', '|', '>', '<', '`', '$', '(', ')', '\n', '\r', '%', '{', '}'];

/// Whether `command` only looks, so Auto may run it without asking.
#[must_use]
pub fn is_known_safe(command: &str) -> bool {
    if command.len() > 1000 || command.chars().any(|c| SPECIAL.contains(&c)) {
        return false;
    }
    let words: Vec<&str> = command.split_whitespace().collect();
    let Some(first) = words.first() else { return false };
    let program = program_name(first);
    let args = &words[1..];
    if args.iter().any(|a| REFUSED_ARGS.iter().any(|r| a.eq_ignore_ascii_case(r) || a.to_ascii_lowercase().starts_with(&format!("{r}=")))) {
        return false;
    }
    if VERSIONED.contains(&program.as_str()) && matches!(args, ["--version"] | ["-v"] | ["-V"] | ["version"]) {
        return true;
    }
    match program.as_str() {
        "git" => args.first().is_some_and(|sub| GIT_READERS.contains(sub)),
        "find" => true,
        p => READERS.contains(&p),
    }
}

/// The program's bare name: no folder, no `.exe`, lower case. A program named by a path is not trusted to be the
/// one its name says, so its name is left with the path and matches nothing.
fn program_name(word: &str) -> String {
    let word = word.trim_matches(['"', '\'']);
    if word.contains(['/', '\\']) {
        return word.to_owned();
    }
    let lower = word.to_ascii_lowercase();
    lower.strip_suffix(".exe").map(str::to_owned).unwrap_or(lower)
}

#[cfg(test)]
mod tests {
    use super::is_known_safe;

    #[test]
    fn reading_commands_are_safe() {
        for c in ["git status", "git log --oneline -5", "git diff HEAD~1", "ls -la", "dir", "Get-ChildItem -Recurse src", "rg TODO src", "cat README.md", "node --version", "find . -name *.rs", "GIT.EXE status"] {
            assert!(is_known_safe(c), "{c}");
        }
    }

    #[test]
    fn anything_that_runs_writes_or_chains_is_not() {
        for c in [
            "", "git push", "git branch -D main", "git -c core.pager=x log", "rm -rf build", "npm test", "cargo build", "ls; rm -rf /", "cat a && del b", "git status | sh", "echo hi > a.txt",
            "echo $(whoami)", "type %USERPROFILE%", "find . -delete", "find . -exec rm {} ;", "rg --pre=evil x", "git diff --output=x", "./ls", "C:\\tools\\git.exe status", "python script.py",
            "Remove-Item x", "node -e 1", "sed -i s/a/b/ f",
        ] {
            assert!(!is_known_safe(c), "{c}");
        }
    }
}
