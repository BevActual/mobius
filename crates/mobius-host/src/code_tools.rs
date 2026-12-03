//! The person's own language tools for Code: a language server or a debugger they name for files of some endings,
//! for a language Mobius does not know or in place of the one it would pick. Kept on this computer
//! (`code-tools.json`), since the programs are this computer's. Language servers speak the Language Server Protocol
//! over their input and output (code_lsp.rs); debuggers the Debug Adapter Protocol (code_debug.rs). This is how Code
//! takes what an editor's extension would bring, without running anyone's extension code.
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tool {
    /// `server` or `debugger`.
    pub kind: String,
    pub name: String,
    /// File endings, without dots, in lower case.
    pub extensions: Vec<String>,
    /// The program and its arguments, as typed (`gopls`, `jdtls --stdio`, a path in quotes).
    pub command: String,
    /// The language's name in the protocol, when it is not the ending (`go`, `java`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language_id: Option<String>,
    /// For a debugger: what it is asked to launch, with `${file}`, `${folder}` and `${relativeFile}` filled in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub launch: Option<Value>,
}

/// A command line split into words: spaces part them, quotes keep them together.
pub fn words(command: &str) -> Vec<String> {
    let mut out = vec![];
    let mut word = String::new();
    let mut quote: Option<char> = None;
    let mut any = false;
    for c in command.chars() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), c) => word.push(c),
            (None, '"' | '\'') => {
                quote = Some(c);
                any = true;
            }
            (None, c) if c.is_whitespace() => {
                if any || !word.is_empty() {
                    out.push(std::mem::take(&mut word));
                }
                any = false;
            }
            (None, c) => word.push(c),
        }
    }
    if any || !word.is_empty() {
        out.push(word);
    }
    out
}

/// Where a command's program is: a path as given (from the project's folder when it is relative), else looked for
/// as the built-in tools are.
pub fn program_of(dir: &Path, program: &str) -> Option<PathBuf> {
    if program.contains('/') || program.contains('\\') {
        let p = Path::new(program);
        let full = if p.is_absolute() { p.to_owned() } else { dir.join(p) };
        return full.is_file().then_some(full);
    }
    crate::code_lsp::find_program(dir, program)
}

/// A debugger's launch settings for a file, with the places filled in.
pub fn launch_for(tool: &Tool, dir: &Path, file: &str) -> Value {
    let template = tool.launch.clone().unwrap_or_else(|| json!({ "request": "launch", "program": "${file}", "cwd": "${folder}" }));
    let (full, folder) = (dir.join(file).to_string_lossy().into_owned(), dir.to_string_lossy().into_owned());
    fn fill(v: &Value, f: &dyn Fn(&str) -> String) -> Value {
        match v {
            Value::String(s) => Value::String(f(s)),
            Value::Array(a) => Value::Array(a.iter().map(|x| fill(x, f)).collect()),
            Value::Object(o) => Value::Object(o.iter().map(|(k, x)| (k.clone(), fill(x, f))).collect()),
            other => other.clone(),
        }
    }
    let mut launch = fill(&template, &|s| s.replace("${file}", &full).replace("${folder}", &folder).replace("${relativeFile}", file));
    if launch.get("request").is_none() {
        launch["request"] = json!("launch");
    }
    launch
}

fn ending(file: &str) -> String {
    Path::new(file).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase()
}

/// Every tool Code would use, for the Language tools panel: the built-in ones (found on this computer, or what to
/// install) and the person's own.
pub fn overview(dir: &Path, tools: &Tools) -> Value {
    let found = |programs: &[&str]| programs.iter().find_map(|p| crate::code_lsp::find_program(dir, p).map(|_| (*p).to_owned()));
    let servers: Vec<Value> = crate::code_lsp::LANGUAGES
        .iter()
        .map(|l| {
            let commands = l.commands();
            let names: Vec<&str> = commands.iter().filter_map(|c| c.split(' ').next()).collect();
            let (endings, install) = match l.key {
                "typescript" => (".ts .tsx .js .jsx", "npm install -g typescript-language-server typescript"),
                "python" => (".py", "npm install -g pyright"),
                "rust" => (".rs", "rustup component add rust-analyzer"),
                "go" => (".go", "go install golang.org/x/tools/gopls@latest"),
                "c" => (".c .cpp .h", "Install LLVM, which brings clangd"),
                _ => (match l.key { "css" => ".css .scss .less", "html" => ".html", _ => ".json" }, "npm install -g vscode-langservers-extracted"),
            };
            json!({ "name": l.name, "endings": endings, "uses": names.join(" or "), "found": found(&names), "install": install })
        })
        .collect();
    let python = [".venv", "venv"].iter().any(|v| dir.join(v).is_dir()) || found(&["python3", "python"]).is_some();
    let debuggers = json!([
        { "name": "JavaScript and TypeScript", "endings": ".js .mjs .ts", "uses": "Node's inspector", "found": found(&["node"]), "install": "Install Node.js" },
        { "name": "Python", "endings": ".py", "uses": "debugpy", "found": if python { Value::from("python") } else { Value::Null }, "install": "pip install debugpy" },
        { "name": "Rust, C and C++", "endings": ".rs .c .cpp", "uses": "lldb-dap or gdb", "found": found(&["lldb-dap", "lldb-vscode", "gdb"]), "install": "Install LLVM (lldb-dap) or gdb 14 or later" },
    ]);
    let own: Vec<Value> = tools
        .list()
        .iter()
        .map(|t| {
            let first = words(&t.command).into_iter().next().unwrap_or_default();
            json!({ "kind": t.kind, "name": t.name, "endings": t.extensions.iter().map(|e| format!(".{e}")).collect::<Vec<_>>().join(" "), "command": t.command, "languageId": t.language_id, "launch": t.launch, "found": program_of(dir, &first).is_some() })
        })
        .collect();
    json!({ "servers": servers, "debuggers": debuggers, "own": own })
}

pub struct Tools {
    file: PathBuf,
    list: Mutex<Vec<Tool>>,
}

impl Tools {
    pub fn new(file: impl Into<PathBuf>) -> Tools {
        let file = file.into();
        let list = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        Tools { file, list: Mutex::new(list) }
    }

    pub fn list(&self) -> Vec<Tool> {
        self.list.lock().map(|l| l.clone()).unwrap_or_default()
    }

    /// The person's tool of this kind for a file, if they named one for its ending.
    pub fn for_file(&self, kind: &str, file: &str) -> Option<Tool> {
        let ext = ending(file);
        if ext.is_empty() {
            return None;
        }
        self.list.lock().ok()?.iter().find(|t| t.kind == kind && t.extensions.contains(&ext)).cloned()
    }

    /// Adds a tool, in place of one of the same kind and name.
    pub fn add(&self, tool: &Value) -> Result<Tool, String> {
        let text = |k: &str| tool.get(k).and_then(Value::as_str).map(str::trim).unwrap_or("").to_owned();
        let kind = text("kind");
        if kind != "server" && kind != "debugger" {
            return Err("A tool is a language server or a debugger".into());
        }
        let name = text("name");
        let command = text("command");
        if name.is_empty() || words(&command).is_empty() {
            return Err("A tool needs a name and a command".into());
        }
        let extensions: Vec<String> = text("extensions").split(|c: char| c == ',' || c.is_whitespace()).map(|e| e.trim().trim_start_matches("*.").trim_start_matches('.').to_ascii_lowercase()).filter(|e| !e.is_empty() && e.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')).collect();
        if extensions.is_empty() {
            return Err("Name the file endings it is for, such as .go".into());
        }
        let language_id = Some(text("languageId")).filter(|l| !l.is_empty());
        let launch = match tool.get("launch") {
            Some(Value::String(s)) if !s.trim().is_empty() => Some(serde_json::from_str::<Value>(s).map_err(|e| format!("The launch settings are not JSON: {e}"))?).filter(Value::is_object),
            Some(v @ Value::Object(_)) => Some(v.clone()),
            _ => None,
        };
        let tool = Tool { kind, name, extensions, command, language_id, launch };
        let mut list = self.list.lock().map_err(|_| "busy")?;
        list.retain(|t| !(t.kind == tool.kind && t.name.eq_ignore_ascii_case(&tool.name)));
        list.push(tool.clone());
        self.save(&list)?;
        Ok(tool)
    }

    pub fn remove(&self, kind: &str, name: &str) -> Result<(), String> {
        let mut list = self.list.lock().map_err(|_| "busy")?;
        list.retain(|t| !(t.kind == kind && t.name == name));
        self.save(&list)
    }

    fn save(&self, list: &[Tool]) -> Result<(), String> {
        if let Some(parent) = self.file.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(&self.file, serde_json::to_string_pretty(list).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commands_split_into_words_with_quotes_kept_together() {
        assert_eq!(words("jdtls  --stdio"), vec!["jdtls", "--stdio"]);
        assert_eq!(words("\"C:\\Program Files\\x\\srv.exe\" --stdio ''"), vec!["C:\\Program Files\\x\\srv.exe", "--stdio", ""]);
        assert!(words("   ").is_empty());
    }

    #[test]
    fn tools_are_kept_found_by_ending_and_replaced_by_name() {
        let dir = tempfile::tempdir().unwrap();
        let tools = Tools::new(dir.path().join("code-tools.json"));
        let go = tools.add(&json!({ "kind": "server", "name": "Go", "extensions": ".go, *.MOD", "command": "gopls" })).unwrap();
        assert_eq!(go.extensions, vec!["go", "mod"]);
        assert_eq!(tools.for_file("server", "cmd/main.go").map(|t| t.name), Some("Go".into()));
        assert_eq!(tools.for_file("debugger", "cmd/main.go"), None);
        assert!(tools.add(&json!({ "kind": "server", "name": "x", "extensions": "", "command": "x" })).unwrap_err().contains("endings"));
        assert!(tools.add(&json!({ "kind": "debugger", "name": "x", "extensions": "go", "command": "x", "launch": "{nope" })).unwrap_err().contains("JSON"));
        tools.add(&json!({ "kind": "server", "name": "go", "extensions": "go", "command": "gopls -rpc.trace" })).unwrap();
        // Kept on disk: a new start reads it back.
        let again = Tools::new(dir.path().join("code-tools.json"));
        assert_eq!(again.list().len(), 1);
        assert_eq!(again.list()[0].command, "gopls -rpc.trace");
        again.remove("server", "go").unwrap();
        assert!(Tools::new(dir.path().join("code-tools.json")).list().is_empty());
    }

    #[test]
    fn a_debuggers_launch_has_its_places_filled_in() {
        let tool = Tool { kind: "debugger".into(), name: "d".into(), extensions: vec!["go".into()], command: "d".into(), language_id: None, launch: Some(json!({ "mode": "debug", "program": "${file}", "args": ["${relativeFile}"] })) };
        let dir = Path::new("/p");
        let launch = launch_for(&tool, dir, "cmd/main.go");
        assert_eq!(launch["program"], dir.join("cmd/main.go").to_string_lossy().as_ref());
        assert_eq!((launch["args"][0].as_str(), launch["request"].as_str()), (Some("cmd/main.go"), Some("launch")));
        let plain = launch_for(&Tool { launch: None, ..tool }, dir, "a.go");
        assert_eq!(plain["cwd"], dir.to_string_lossy().as_ref());
    }
}
