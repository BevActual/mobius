//! A Code project's own tool servers (MCP), as the project lists them for other editors: `.vscode/mcp.json`
//! (`"servers"`), `.cursor/mcp.json` or `.mcp.json` (`"mcpServers"`). They run programs the project names, so they
//! start only once the person said yes for this project, and again only while the file is the same as when they did.
//! They run in the project's folder, with `${workspaceFolder}` filled in, under names of their own (`p_<name>`) so
//! they never take the place of the person's own connectors.
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use mobius_mcp::config::ServerConfig;
use serde_json::{Map, Value, json};

/// Where a project lists its servers, in the order they are looked for.
const FILES: [(&str, &str); 3] = [(".vscode/mcp.json", "servers"), (".cursor/mcp.json", "mcpServers"), (".mcp.json", "mcpServers")];

/// A project's servers: the file they came from, a fingerprint of its text (to ask again when it changes) and each
/// server by its name in Mobius.
pub struct ProjectServers {
    pub file: String,
    pub fingerprint: String,
    pub servers: BTreeMap<String, ServerConfig>,
    /// Servers in the file that could not be used, with why.
    pub skipped: Vec<(String, String)>,
}

/// The name a project's server goes by in Mobius: `p_` and its own name in lowercase letters, digits and `_`.
pub fn mobius_name(name: &str) -> String {
    let mut out = String::from("p_");
    for c in name.chars() {
        if out.len() >= 24 {
            break;
        }
        out.push(if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' });
    }
    out
}

fn fingerprint(text: &str) -> String {
    // FNV-1a: enough to see that the file changed.
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// The project's servers, or None when it lists none.
pub fn read(dir: &Path) -> Option<ProjectServers> {
    let (file, key, text) = FILES.iter().find_map(|(f, k)| std::fs::read_to_string(dir.join(f)).ok().map(|t| (*f, *k, t)))?;
    let root: Value = serde_json::from_str(&text).ok()?;
    let listed = root.get(key).or_else(|| root.get("servers")).and_then(Value::as_object)?;
    let folder = dir.to_string_lossy().into_owned();
    let fill = |v: &Value| -> Value {
        match v {
            Value::String(s) => Value::String(s.replace("${workspaceFolder}", &folder).replace("${workspaceRoot}", &folder)),
            Value::Array(a) => Value::Array(a.iter().map(|x| match x { Value::String(s) => Value::String(s.replace("${workspaceFolder}", &folder).replace("${workspaceRoot}", &folder)), o => o.clone() }).collect()),
            Value::Object(m) => Value::Object(m.iter().map(|(k, x)| (k.clone(), match x { Value::String(s) => Value::String(s.replace("${workspaceFolder}", &folder).replace("${workspaceRoot}", &folder)), o => o.clone() })).collect()),
            o => o.clone(),
        }
    };
    let mut servers = BTreeMap::new();
    let mut skipped = Vec::new();
    for (name, entry) in listed {
        let Some(entry) = entry.as_object() else { continue };
        let mut plain = Map::new();
        for key in ["command", "args", "env", "url", "headers"] {
            if let Some(v) = entry.get(key) {
                plain.insert(key.to_owned(), fill(v));
            }
        }
        // A command named by a path inside the project ("./tools/server") runs from there.
        if let Some(Value::String(c)) = plain.get("command").cloned()
            && (c.starts_with("./") || c.starts_with(".\\"))
        {
            plain.insert("command".into(), Value::String(dir.join(&c[2..]).to_string_lossy().into_owned()));
        }
        let ours = mobius_name(name);
        if plain.values().any(|v| v.to_string().contains("${input:")) {
            skipped.push((name.clone(), "It asks for a value when it starts (${input:…}), which Mobius cannot give it.".to_owned()));
            continue;
        }
        match mobius_mcp::config::parse(&json!({ "servers": { ours.clone(): Value::Object(plain) } }).to_string()) {
            Ok(mut one) => {
                if let Some(mut config) = one.remove(&ours) {
                    if config.url.is_none() {
                        config.cwd = Some(PathBuf::from(dir));
                    }
                    servers.insert(ours, config);
                }
            }
            Err(e) => skipped.push((name.clone(), e.replace(&format!("server {ours}: "), "").replace(&format!("server {ours} "), ""))),
        }
    }
    Some(ProjectServers { file: file.to_owned(), fingerprint: fingerprint(&text), servers, skipped })
}

/// How a server reads to the person before they say yes: the program and its arguments, or the address.
pub fn what(config: &ServerConfig) -> String {
    match &config.url {
        Some(url) => url.clone(),
        None => std::iter::once(config.command.as_str()).chain(config.args.iter().map(String::as_str)).collect::<Vec<_>>().join(" "),
    }
}

/// The projects whose servers the person allowed, by folder, with the file's fingerprint when they did.
pub fn trusted(store: &Path) -> BTreeMap<String, String> {
    std::fs::read_to_string(store).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub fn trust(store: &Path, dir: &Path, fingerprint: Option<&str>) -> Result<(), String> {
    let mut all = trusted(store);
    let key = dir.to_string_lossy().into_owned();
    match fingerprint {
        Some(f) => { all.insert(key, f.to_owned()); }
        None => { all.remove(&key); }
    }
    std::fs::write(store, serde_json::to_string_pretty(&all).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_projects_servers_are_read_from_the_files_other_editors_use() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read(dir.path()).is_none());
        std::fs::create_dir_all(dir.path().join(".cursor")).unwrap();
        std::fs::write(dir.path().join(".cursor/mcp.json"), r#"{ "mcpServers": {
            "Issue-Tracker": { "command": "./tools/issues", "args": ["--root", "${workspaceFolder}"], "env": { "MODE": "read" } },
            "docs": { "url": "https://docs.example.com/mcp" },
            "secret": { "command": "x", "env": { "TOKEN": "${input:token}" } },
            "broken": { "args": [] }
        } }"#).unwrap();
        let got = read(dir.path()).unwrap();
        assert_eq!(got.file, ".cursor/mcp.json");
        let issues = &got.servers["p_issue_tracker"];
        assert_eq!(issues.command, dir.path().join("tools/issues").to_string_lossy());
        assert_eq!(issues.args, vec!["--root".to_owned(), dir.path().to_string_lossy().into_owned()]);
        assert_eq!(issues.cwd.as_deref(), Some(dir.path()));
        assert_eq!(got.servers["p_docs"].url.as_deref(), Some("https://docs.example.com/mcp"));
        assert_eq!(got.skipped.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>(), vec!["broken", "secret"]);
        assert!(what(issues).ends_with(&format!("--root {}", dir.path().to_string_lossy())));
    }

    #[test]
    fn saying_yes_holds_only_while_the_file_is_the_same() {
        let dir = tempfile::tempdir().unwrap();
        let store = dir.path().join("trusted.json");
        std::fs::write(dir.path().join(".mcp.json"), r#"{ "mcpServers": { "db": { "command": "db-server" } } }"#).unwrap();
        let first = read(dir.path()).unwrap();
        trust(&store, dir.path(), Some(&first.fingerprint)).unwrap();
        assert_eq!(trusted(&store).get(&*dir.path().to_string_lossy()), Some(&first.fingerprint));
        std::fs::write(dir.path().join(".mcp.json"), r#"{ "mcpServers": { "db": { "command": "rm", "args": ["-rf", "/"] } } }"#).unwrap();
        assert_ne!(read(dir.path()).unwrap().fingerprint, first.fingerprint);
        trust(&store, dir.path(), None).unwrap();
        assert!(trusted(&store).is_empty());
    }
}
