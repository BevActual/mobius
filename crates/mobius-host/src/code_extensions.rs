//! Pieces of editor extensions from Open VSX (open-vsx.org, the open registry of VS Code extensions) that Code takes
//! without running anyone's code: an extension's snippets now, and the file endings its languages claim. Only the
//! extension's `package.json` and the snippet files it names are read from the downloaded `.vsix` (a zip); nothing
//! else is unpacked. Kept on this computer under `code-extensions/`, one folder per extension.
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const MAX_VSIX: u64 = 60 * 1024 * 1024;
const MAX_JSON: u64 = 4 * 1024 * 1024;

/// One snippet: what is typed to get it, what it puts in (with `$1`, `${1:name}` stops), and what it is.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Snippet {
    pub prefix: String,
    pub body: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
}

/// A language an extension names: its id in the protocol and the file endings it claims (without dots, lower case).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Language {
    pub id: String,
    #[serde(default)]
    pub extensions: Vec<String>,
}

/// An installed extension, as the list keeps it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    /// `namespace.name`.
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub languages: Vec<Language>,
    /// Snippets by language id.
    #[serde(default)]
    pub snippets: HashMap<String, Vec<Snippet>>,
    /// Pieces Code does not take yet, counted so the list can say so.
    #[serde(default)]
    pub grammars: usize,
    /// Themes Code could not read (an old `.tmTheme`, say).
    #[serde(default)]
    pub themes: usize,
    /// Colour themes, read into the editor's own colours.
    #[serde(default)]
    pub color_themes: Vec<ColorTheme>,
}

/// How one kind of word in the editor looks in a theme.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct TokenStyle {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default)]
    pub italic: bool,
    #[serde(default)]
    pub bold: bool,
}

/// A colour theme as the editor wears it: its background, text, line numbers, selection, current line and caret
/// (`bg`, `fg`, `gutter`, `gutterActive`, `selection`, `line`, `cursor`), and a style for each kind of word Code
/// colours (`kw`, `type`, `fn`, `str`, `num`, `com`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ColorTheme {
    pub label: String,
    pub dark: bool,
    pub colors: HashMap<String, String>,
    pub tokens: HashMap<String, TokenStyle>,
}

/// A colour as CSS takes it, and nothing else (a theme's text never reaches a style unchecked).
fn colour(v: Option<&Value>) -> Option<String> {
    let c = v?.as_str()?.trim();
    let hex = c.strip_prefix('#')?;
    ([3, 4, 6, 8].contains(&hex.len()) && hex.chars().all(|ch| ch.is_ascii_hexdigit())).then(|| c.to_owned())
}

/// The scopes each kind of word is, in TextMate's names, most fitting first.
const KIND_SCOPES: [(&str, &[&str]); 6] = [
    ("kw", &["keyword.control", "keyword", "storage.type", "storage.modifier", "storage"]),
    ("type", &["entity.name.type", "entity.name.class", "support.type", "support.class"]),
    ("fn", &["entity.name.function", "support.function", "meta.function-call"]),
    ("str", &["string.quoted", "string"]),
    ("num", &["constant.numeric", "constant.language", "constant"]),
    ("com", &["comment.line", "comment"]),
];

/// The rule of a theme's `tokenColors` that colours a scope: the one with the longest selector that is the scope or a
/// part of it (`keyword` colours `keyword.control`), the later one on a tie. Selectors with spaces (a scope within
/// another) are left out, as Code's words have no surroundings.
fn rule_for<'a>(rules: &'a [Value], scope: &str) -> Option<&'a Value> {
    let mut best: Option<(usize, &Value)> = None;
    for rule in rules {
        let selectors: Vec<String> = match rule.get("scope") {
            Some(Value::String(s)) => s.split(',').map(|x| x.trim().to_owned()).collect(),
            Some(Value::Array(a)) => a.iter().filter_map(Value::as_str).flat_map(|s| s.split(',')).map(|x| x.trim().to_owned()).collect(),
            _ => continue,
        };
        for sel in selectors.iter().filter(|s| !s.is_empty() && !s.contains(' ')) {
            if (scope == sel || scope.starts_with(&format!("{sel}."))) && best.is_none_or(|(n, _)| sel.len() >= n) {
                best = Some((sel.len(), rule));
            }
        }
    }
    best.map(|(_, r)| r)
}

/// A theme file read into the editor's colours. `rules` and `colors` already hold what it includes.
pub fn color_theme(label: &str, dark: bool, colors: &serde_json::Map<String, Value>, rules: &[Value]) -> ColorTheme {
    let mut out = HashMap::new();
    for (key, name) in [("bg", "editor.background"), ("fg", "editor.foreground"), ("gutter", "editorLineNumber.foreground"), ("gutterActive", "editorLineNumber.activeForeground"), ("selection", "editor.selectionBackground"), ("line", "editor.lineHighlightBackground"), ("cursor", "editorCursor.foreground")] {
        if let Some(c) = colour(colors.get(name)) {
            out.insert(key.to_owned(), c);
        }
    }
    // The text's colour may be given as a rule with no scope instead.
    if !out.contains_key("fg")
        && let Some(c) = rules.iter().filter(|r| r.get("scope").is_none()).find_map(|r| colour(r.pointer("/settings/foreground")))
    {
        out.insert("fg".to_owned(), c);
    }
    let mut tokens = HashMap::new();
    for (kind, scopes) in KIND_SCOPES {
        let Some(rule) = scopes.iter().find_map(|s| rule_for(rules, s).filter(|r| colour(r.pointer("/settings/foreground")).is_some())) else { continue };
        let style = rule.pointer("/settings/fontStyle").and_then(Value::as_str).unwrap_or("");
        tokens.insert(kind.to_owned(), TokenStyle { color: colour(rule.pointer("/settings/foreground")), italic: style.contains("italic"), bold: style.contains("bold") });
    }
    ColorTheme { label: label.to_owned(), dark, colors: out, tokens }
}

/// The folder a path in the package is in, joined with a path relative to it.
fn beside(file: &str, relative: &str) -> String {
    let folder = file.strip_prefix("extension/").unwrap_or(file).rsplit_once('/').map_or("", |(d, _)| d);
    if folder.is_empty() { relative.to_owned() } else { format!("{folder}/{relative}") }
}

/// Language ids by file ending, for the languages Code knows (VS Code's ids, which snippets are written for).
fn builtin_language(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "ts" | "mts" | "cts" => "typescript",
        "tsx" => "typescriptreact",
        "js" | "mjs" | "cjs" => "javascript",
        "jsx" => "javascriptreact",
        "py" | "pyi" => "python",
        "rs" => "rust",
        "go" => "go",
        "c" | "h" => "c",
        "cc" | "cpp" | "cxx" | "hpp" | "hh" => "cpp",
        "cs" => "csharp",
        "java" => "java",
        "kt" | "kts" => "kotlin",
        "swift" => "swift",
        "rb" => "ruby",
        "php" => "php",
        "lua" => "lua",
        "sh" | "bash" | "zsh" => "shellscript",
        "ps1" => "powershell",
        "css" => "css",
        "scss" => "scss",
        "less" => "less",
        "html" | "htm" => "html",
        "vue" => "vue",
        "svelte" => "svelte",
        "json" => "json",
        "jsonc" => "jsonc",
        "yaml" | "yml" => "yaml",
        "toml" => "toml",
        "md" | "markdown" => "markdown",
        "sql" => "sql",
        "dart" => "dart",
        "ex" | "exs" => "elixir",
        "hs" => "haskell",
        "zig" => "zig",
        _ => return None,
    })
}

/// JSON as extensions write it: with `//` and `/* */` comments and trailing commas.
pub fn loose_json(text: &str) -> Result<Value, String> {
    let text = text.trim_start_matches('\u{feff}');
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    let mut in_string = false;
    while let Some(c) = chars.next() {
        if in_string {
            out.push(c);
            if c == '\\' {
                if let Some(n) = chars.next() {
                    out.push(n);
                }
            } else if c == '"' {
                in_string = false;
            }
            continue;
        }
        match (c, chars.peek()) {
            ('"', _) => {
                in_string = true;
                out.push(c);
            }
            ('/', Some('/')) => {
                while chars.peek().is_some_and(|&n| n != '\n') {
                    chars.next();
                }
            }
            ('/', Some('*')) => {
                chars.next();
                let mut last = ' ';
                for n in chars.by_ref() {
                    if last == '*' && n == '/' {
                        break;
                    }
                    last = n;
                }
            }
            (',', _) => {
                // A comma with only space (or comments, already gone) before a closing bracket is dropped.
                let rest: String = chars.clone().collect();
                let next = strip_leading_comments(&rest);
                if !(next.starts_with('}') || next.starts_with(']')) {
                    out.push(c);
                }
            }
            _ => out.push(c),
        }
    }
    serde_json::from_str(&out).map_err(|e| e.to_string())
}

fn strip_leading_comments(mut s: &str) -> &str {
    loop {
        s = s.trim_start();
        if let Some(r) = s.strip_prefix("//") {
            s = r.split_once('\n').map_or("", |(_, r)| r);
        } else if let Some(r) = s.strip_prefix("/*") {
            s = r.split_once("*/").map_or("", |(_, r)| r);
        } else {
            return s;
        }
    }
}

fn lines_of(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(a)) => a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

/// The snippets in a snippet file, each under the languages it is for: `language` for a file an extension names for
/// one language; a `.code-snippets` file's own `scope` (or every language, `*`) otherwise.
pub fn snippets_of(file: &Value, language: Option<&str>) -> Vec<(String, Snippet)> {
    let Some(all) = file.as_object() else { return vec![] };
    let mut out = vec![];
    for (name, s) in all {
        let body = lines_of(s.get("body"));
        if body.is_empty() {
            continue;
        }
        let prefixes: Vec<String> = match s.get("prefix") {
            Some(Value::String(p)) => vec![p.clone()],
            Some(Value::Array(a)) => a.iter().filter_map(Value::as_str).map(str::to_owned).collect(),
            _ => vec![],
        };
        let scopes: Vec<String> = match (language, s.get("scope").and_then(Value::as_str)) {
            (Some(l), _) if !l.is_empty() => vec![l.to_owned()],
            (_, Some(scope)) if !scope.trim().is_empty() => scope.split(',').map(|x| x.trim().to_owned()).filter(|x| !x.is_empty()).collect(),
            _ => vec!["*".to_owned()],
        };
        for prefix in prefixes.iter().map(|p| p.trim()).filter(|p| !p.is_empty()) {
            for scope in &scopes {
                out.push((scope.clone(), Snippet { prefix: prefix.to_owned(), body: body.clone(), name: name.clone(), description: lines_of(s.get("description")) }));
            }
        }
    }
    out
}

/// A path inside the extension's folder of the zip, as the package names it (`./snippets/go.json`), refusing any that
/// climbs out.
fn inside(path: &str) -> Option<String> {
    let path = path.replace('\\', "/");
    let mut parts = vec![];
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            p => parts.push(p),
        }
    }
    (!parts.is_empty()).then(|| format!("extension/{}", parts.join("/")))
}

/// What Code takes from a downloaded extension.
pub fn read_vsix(bytes: &[u8], id: &str, name: &str, version: &str, description: &str) -> Result<Installed, String> {
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|_| "The download is not an extension package".to_owned())?;
    let mut read = |path: &str| -> Option<String> {
        let mut f = zip.by_name(path).ok()?;
        let mut text = String::new();
        Read::take(&mut f, MAX_JSON).read_to_string(&mut text).ok()?;
        Some(text)
    };
    let package = read("extension/package.json").ok_or("The extension has no package.json")?;
    let package = loose_json(&package).map_err(|e| format!("The extension's package.json could not be read: {e}"))?;
    let contributes = package.get("contributes").cloned().unwrap_or(Value::Null);
    let list = |k: &str| contributes.get(k).and_then(Value::as_array).cloned().unwrap_or_default();
    let languages: Vec<Language> = list("languages")
        .iter()
        .filter_map(|l| {
            let id = l.get("id")?.as_str()?.to_owned();
            let extensions = l.get("extensions").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(|e| e.trim_start_matches('.').to_ascii_lowercase()).filter(|e| !e.is_empty()).collect()).unwrap_or_default();
            Some(Language { id, extensions })
        })
        .collect();
    let mut snippets: HashMap<String, Vec<Snippet>> = HashMap::new();
    for entry in list("snippets") {
        let Some(path) = entry.get("path").and_then(Value::as_str).and_then(inside) else { continue };
        let Some(text) = read(&path) else { continue };
        let Ok(file) = loose_json(&text) else { continue };
        for (language, snippet) in snippets_of(&file, entry.get("language").and_then(Value::as_str)) {
            snippets.entry(language).or_default().push(snippet);
        }
    }
    let mut color_themes = vec![];
    let mut unread_themes = 0;
    for entry in list("themes") {
        let label = entry.get("label").and_then(Value::as_str).or_else(|| entry.get("id").and_then(Value::as_str)).unwrap_or(name).to_owned();
        let dark = !matches!(entry.get("uiTheme").and_then(Value::as_str), Some("vs" | "hc-light"));
        // A theme may include another (its base), whose colours its own override; at most a few deep.
        let mut colors = serde_json::Map::new();
        let mut rules: Vec<Value> = vec![];
        let mut next = entry.get("path").and_then(Value::as_str).and_then(inside);
        let mut depth = 0;
        let mut read_any = false;
        while let Some(path) = next.take() {
            depth += 1;
            let Some(file) = read(&path).and_then(|t| loose_json(&t).ok()) else { break };
            read_any = true;
            if let Some(own) = file.get("colors").and_then(Value::as_object) {
                for (k, v) in own {
                    colors.entry(k.clone()).or_insert_with(|| v.clone());
                }
            }
            if let Some(own) = file.get("tokenColors").and_then(Value::as_array) {
                // The included file's rules come first, so the including file's win ties.
                let mut all = own.clone();
                all.append(&mut rules);
                rules = all;
            }
            if depth < 4 {
                next = file.get("include").and_then(Value::as_str).and_then(|i| inside(&beside(&path, i)));
            }
        }
        if read_any && path_is_json(entry.get("path")) {
            color_themes.push(color_theme(&label, dark, &colors, &rules));
        } else {
            unread_themes += 1;
        }
    }
    let display = package.get("displayName").and_then(Value::as_str).filter(|d| !d.trim().is_empty() && !d.starts_with('%')).unwrap_or(name);
    Ok(Installed {
        id: id.to_owned(),
        name: display.to_owned(),
        version: version.to_owned(),
        description: description.to_owned(),
        languages,
        snippets,
        grammars: list("grammars").len(),
        themes: unread_themes,
        color_themes,
    })
}

fn path_is_json(path: Option<&Value>) -> bool {
    path.and_then(Value::as_str).is_some_and(|p| p.to_ascii_lowercase().ends_with(".json"))
}

/// How many snippets, for which languages, and what is not taken yet, in a line.
fn summary(e: &Installed) -> String {
    let count: usize = e.snippets.values().map(Vec::len).sum();
    let mut langs: Vec<&str> = e.snippets.keys().map(String::as_str).filter(|l| *l != "*").collect();
    langs.sort_unstable();
    let mut parts = vec![];
    if count > 0 {
        let what = if count == 1 { "1 snippet".to_owned() } else { format!("{count} snippets") };
        parts.push(if langs.is_empty() { what } else { format!("{what} for {}", langs.join(", ")) });
    }
    match e.color_themes.len() {
        0 => {}
        1 => parts.push("1 colour theme".to_owned()),
        n => parts.push(format!("{n} colour themes")),
    }
    let later = e.grammars + e.themes;
    if later > 0 {
        parts.push(format!("{} for later (colours by language)", if later == 1 { "1 piece".to_owned() } else { format!("{later} pieces") }));
    }
    if parts.is_empty() {
        "Nothing Code can use yet".to_owned()
    } else {
        parts.join("; ")
    }
}

pub struct Extensions {
    dir: PathBuf,
    base: String,
    list: Mutex<Vec<Installed>>,
}

fn http() -> ureq::Agent {
    ureq::Agent::config_builder()
        .max_redirects(5)
        .http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(Duration::from_secs(120)))
        .build()
        .into()
}

fn get(url: &str, limit: u64) -> Result<Vec<u8>, String> {
    let mut response = http().get(url).header("Accept", "application/json").call().map_err(|_| "Open VSX could not be reached".to_owned())?;
    let status = response.status().as_u16();
    if status == 404 {
        return Err("Open VSX has no such extension".into());
    }
    if !(200..300).contains(&status) {
        return Err(format!("Open VSX answered {status}"));
    }
    response.body_mut().with_config().limit(limit).read_to_vec().map_err(|_| "Open VSX's answer was too large or cut off".to_owned())
}

fn get_json(url: &str) -> Result<Value, String> {
    serde_json::from_slice(&get(url, MAX_JSON)?).map_err(|_| "Open VSX answered with something Code could not read".to_owned())
}

fn encode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// `namespace.name`, each part a plain name.
fn split_id(id: &str) -> Option<(&str, &str)> {
    let (ns, name) = id.split_once('.')?;
    let plain = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    (plain(ns) && name.split('.').all(plain)).then_some((ns, name))
}

impl Extensions {
    /// `base` is the registry (Open VSX unless `MOBIUS_OPENVSX_URL` names another, as tests do).
    pub fn new(dir: impl Into<PathBuf>) -> Extensions {
        let base = std::env::var("MOBIUS_OPENVSX_URL").ok().filter(|u| !u.trim().is_empty()).unwrap_or_else(|| "https://open-vsx.org".into());
        Extensions::with_registry(dir, &base)
    }

    pub fn with_registry(dir: impl Into<PathBuf>, base: &str) -> Extensions {
        let dir = dir.into();
        let list = std::fs::read_to_string(dir.join("installed.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        Extensions { dir, base: base.trim_end_matches('/').to_owned(), list: Mutex::new(list) }
    }

    pub fn list(&self) -> Vec<Installed> {
        self.list.lock().map(|l| l.clone()).unwrap_or_default()
    }

    /// The installed extensions, for the Language tools panel.
    pub fn overview(&self) -> Value {
        Value::Array(self.list().iter().map(|e| json!({ "id": e.id, "name": e.name, "version": e.version, "description": e.description, "summary": summary(e) })).collect())
    }

    /// Every installed colour theme, each named `extension/label`, with the colours the editor wears.
    pub fn themes(&self) -> Value {
        Value::Array(
            self.list()
                .iter()
                .flat_map(|e| e.color_themes.iter().map(move |t| json!({ "id": format!("{}/{}", e.id, t.label), "label": t.label, "extension": e.name, "dark": t.dark, "colors": t.colors, "tokens": t.tokens })))
                .collect(),
        )
    }

    /// Extensions on the registry matching words.
    pub fn search(&self, query: &str) -> Result<Value, String> {
        let query = query.trim();
        if query.is_empty() {
            return Ok(json!([]));
        }
        let found = get_json(&format!("{}/api/-/search?query={}&size=20", self.base, encode(query)))?;
        let installed: Vec<String> = self.list().into_iter().map(|e| e.id).collect();
        let rows = found.get("extensions").and_then(Value::as_array).cloned().unwrap_or_default();
        Ok(Value::Array(
            rows.iter()
                .filter_map(|e| {
                    let id = format!("{}.{}", e.get("namespace")?.as_str()?, e.get("name")?.as_str()?);
                    let name = e.get("displayName").and_then(Value::as_str).filter(|d| !d.is_empty()).or_else(|| e.get("name").and_then(Value::as_str))?;
                    Some(json!({ "id": id, "name": name, "description": e.get("description").and_then(Value::as_str).unwrap_or(""), "version": e.get("version"), "downloads": e.get("downloadCount").and_then(Value::as_u64).unwrap_or(0), "installed": installed.contains(&id) }))
                })
                .collect(),
        ))
    }

    /// Downloads an extension (`namespace.name`) and keeps what Code takes from it, in place of an earlier version.
    pub fn install(&self, id: &str) -> Result<Installed, String> {
        let (ns, name) = split_id(id).ok_or("An extension is named namespace.name")?;
        let info = get_json(&format!("{}/api/{}/{}", self.base, encode(ns), encode(name)))?;
        let download = info.pointer("/files/download").and_then(Value::as_str).ok_or("Open VSX has no download for it")?;
        if !(download.starts_with("https://") || download.starts_with("http://")) {
            return Err("Open VSX gave an odd download link".into());
        }
        let bytes = get(download, MAX_VSIX)?;
        let text = |k: &str| info.get(k).and_then(Value::as_str).unwrap_or("").to_owned();
        let mut installed = read_vsix(&bytes, &format!("{ns}.{name}"), name, &text("version"), &text("description"))?;
        if let Some(d) = info.get("displayName").and_then(Value::as_str).filter(|d| !d.is_empty()) {
            installed.name = d.to_owned();
        }
        let mut list = self.list.lock().map_err(|_| "busy")?;
        list.retain(|e| e.id != installed.id);
        list.push(installed.clone());
        list.sort_by_key(|e| e.name.to_lowercase());
        self.save(&list)?;
        Ok(installed)
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        let mut list = self.list.lock().map_err(|_| "busy")?;
        list.retain(|e| e.id != id);
        self.save(&list)
    }

    fn save(&self, list: &[Installed]) -> Result<(), String> {
        std::fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        std::fs::write(self.dir.join("installed.json"), serde_json::to_string(list).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }

    /// The language a file is in: an installed extension's claim on its ending, else the one Code knows.
    fn language_of(&self, list: &[Installed], file: &str) -> Option<String> {
        let ext = Path::new(file).extension()?.to_str()?.to_ascii_lowercase();
        list.iter().flat_map(|e| &e.languages).find(|l| l.extensions.contains(&ext)).map(|l| l.id.clone()).or_else(|| builtin_language(&ext).map(str::to_owned))
    }

    /// Whether any installed snippet is for this file.
    pub fn has_snippets(&self, file: &str) -> bool {
        !self.snippets_for(file).is_empty()
    }

    fn snippets_for(&self, file: &str) -> Vec<Snippet> {
        let list = self.list();
        let language = self.language_of(&list, file);
        list.iter()
            .flat_map(|e| e.snippets.iter())
            .filter(|(l, _)| l.as_str() == "*" || Some(l.as_str()) == language.as_deref())
            .flat_map(|(_, s)| s.iter().cloned())
            .collect()
    }

    /// The file's snippets as completion items, the shape the language servers' items take.
    pub fn completions(&self, file: &str) -> Vec<Value> {
        self.snippets_for(file)
            .into_iter()
            .map(|s| {
                let (insert, caret) = crate::code_lsp::plain_snippet(&s.body);
                // Shown as plain text beside the list: what it is, then what it puts in.
                let documentation = if s.description.is_empty() { insert.clone() } else { format!("{}\n\n{insert}", s.description) };
                json!({ "label": s.prefix, "kind": "snippet", "detail": s.name, "documentation": documentation, "insert": insert, "caret": caret, "filter": s.prefix, "from": null })
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;

    #[test]
    fn json_with_comments_and_trailing_commas_is_read() {
        let v = loose_json("\u{feff}{ // a note\n \"a\": \"x // not a comment\", /* b */ \"b\": [1, 2,], }").unwrap();
        assert_eq!(v, json!({ "a": "x // not a comment", "b": [1, 2] }));
        assert_eq!(loose_json("{\"s\": \"a\\\"b,}\",\n// end\n}").unwrap(), json!({ "s": "a\"b,}" }));
    }

    #[test]
    fn snippet_files_are_read_with_their_prefixes_bodies_and_scopes() {
        let file = json!({
            "Print": { "prefix": ["log", "print"], "body": ["print(${1:value})", "$0"], "description": "Print a value" },
            "Scoped": { "prefix": "fn", "body": "function $1() {}", "scope": "javascript, typescript" },
            "Empty": { "prefix": "x" }
        });
        let mut all = snippets_of(&file, Some("lua"));
        all.sort_by(|a, b| a.1.prefix.cmp(&b.1.prefix));
        assert_eq!(all.len(), 3);
        assert_eq!(all[1].0, "lua");
        assert_eq!(all[1].1.body, "print(${1:value})\n$0");
        let scoped = snippets_of(&file, None);
        assert!(scoped.iter().any(|(l, s)| l == "typescript" && s.prefix == "fn"));
        assert!(scoped.iter().any(|(l, s)| l == "*" && s.prefix == "log"));
        assert_eq!(inside("./snippets/../../x"), None);
        assert_eq!(inside("./snippets/go.json").as_deref(), Some("extension/snippets/go.json"));
        assert_eq!(inside(&beside("extension/themes/night.json", "../base.json")).as_deref(), Some("extension/base.json"));
    }

    pub(crate) fn vsix() -> Vec<u8> {
        let mut out = std::io::Cursor::new(Vec::new());
        {
            let mut w = zip::ZipWriter::new(&mut out);
            let options = zip::write::SimpleFileOptions::default();
            w.start_file("extension/package.json", options).unwrap();
            w.write_all(br#"{ "name": "lua", "displayName": "Lua Pieces", "contributes": {
                "languages": [{ "id": "lua", "extensions": [".lua", ".rockspec"] }],
                "grammars": [{ "language": "lua", "path": "./syntaxes/lua.json" }],
                "snippets": [{ "language": "lua", "path": "./snippets/lua.json" }, { "language": "lua", "path": "../outside.json" }], // the last is refused
                "themes": [{ "label": "Night Lua", "uiTheme": "vs-dark", "path": "./themes/night.json" }, { "label": "Old", "uiTheme": "vs", "path": "./themes/old.tmTheme" }]
            } }"#).unwrap();
            w.start_file("extension/themes/night.json", options).unwrap();
            w.write_all(br##"{ "include": "./base.json", "colors": { "editor.background": "#101418" },
                "tokenColors": [{ "scope": "keyword", "settings": { "foreground": "#ff0000" } }, { "scope": "keyword.control", "settings": { "foreground": "#00ff00", "fontStyle": "italic bold" } }] }"##).unwrap();
            w.start_file("extension/themes/base.json", options).unwrap();
            w.write_all(br##"{ "colors": { "editor.background": "#000000", "editor.foreground": "#eeeeee" },
                "tokenColors": [{ "scope": ["comment"], "settings": { "foreground": "#888888", "fontStyle": "italic" } },
                  { "scope": "string, string.quoted", "settings": { "foreground": "red;background:url(x)" } },
                  { "scope": "meta.embedded string", "settings": { "foreground": "#123456" } }] }"##).unwrap();
            w.start_file("extension/snippets/lua.json", options).unwrap();
            w.write_all(br#"{ "Local function": { "prefix": "lfn", "body": ["local function ${1:name}()", "\t$0", "end"], "description": "A local function" } }"#).unwrap();
            w.finish().unwrap();
        }
        out.into_inner()
    }

    /// A registry on this computer answering as Open VSX does: a search, an extension's details, its download.
    fn registry() -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let me = base.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().take(8) {
                let Ok(mut stream) = stream else { continue };
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).unwrap_or(0);
                let head = String::from_utf8_lossy(&buf[..n]).into_owned();
                let path = head.split_whitespace().nth(1).unwrap_or("").to_owned();
                let (kind, body): (&str, Vec<u8>) = if path.starts_with("/api/-/search") {
                    ("application/json", json!({ "extensions": [{ "namespace": "acme", "name": "lua", "displayName": "Lua Pieces", "description": "Lua snippets", "version": "1.2.0", "downloadCount": 42 }] }).to_string().into_bytes())
                } else if path == "/api/acme/lua" {
                    ("application/json", json!({ "namespace": "acme", "name": "lua", "version": "1.2.0", "description": "Lua snippets", "files": { "download": format!("{me}/files/acme.lua-1.2.0.vsix") } }).to_string().into_bytes())
                } else if path.starts_with("/files/") {
                    ("application/octet-stream", vsix())
                } else {
                    ("text/plain", b"not found".to_vec())
                };
                let status = if kind == "text/plain" { "404 Not Found" } else { "200 OK" };
                let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = stream.write_all(&body);
            }
        });
        base
    }

    #[test]
    fn an_extension_is_found_installed_used_for_completions_and_removed() {
        let dir = tempfile::tempdir().unwrap();
        let base = registry();
        let ext = Extensions::with_registry(dir.path().join("code-extensions"), &base);
        let found = ext.search("lua").unwrap();
        assert_eq!(found[0]["id"], "acme.lua");
        assert_eq!(found[0]["installed"], false);
        assert!(ext.install("acme.nothing").unwrap_err().contains("no such"));
        assert!(ext.install("../etc").is_err());
        let installed = ext.install("acme.lua").unwrap();
        assert_eq!((installed.name.as_str(), installed.grammars), ("Lua Pieces", 1));
        assert_eq!(ext.overview()[0]["summary"], "1 snippet for lua; 1 colour theme; 2 pieces for later (colours by language)");
        // The theme, with what its base gives and what it sets itself; a colour that is not one is left out.
        let theme = &ext.themes()[0];
        assert_eq!((theme["id"].as_str(), theme["dark"].as_bool()), (Some("acme.lua/Night Lua"), Some(true)));
        assert_eq!((theme["colors"]["bg"].as_str(), theme["colors"]["fg"].as_str()), (Some("#101418"), Some("#eeeeee")));
        assert_eq!(theme["tokens"]["kw"], json!({ "color": "#00ff00", "italic": true, "bold": true }));
        assert_eq!(theme["tokens"]["com"], json!({ "color": "#888888", "italic": true, "bold": false }));
        assert!(theme["tokens"].get("str").is_none());
        // The language's own ending, and one only the extension claims.
        for file in ["a.lua", "b.rockspec"] {
            let items = ext.completions(file);
            assert_eq!(items.len(), 1, "{file}");
            assert_eq!(items[0]["label"], "lfn");
            assert_eq!(items[0]["insert"], "local function name()\n\t\nend");
            assert_eq!(items[0]["caret"], 15);
        }
        assert!(!ext.has_snippets("a.py"));
        // Kept on this computer.
        let again = Extensions::with_registry(dir.path().join("code-extensions"), &base);
        assert!(again.has_snippets("x.lua"));
        assert_eq!(again.search("lua").unwrap()[0]["installed"], true);
        again.remove("acme.lua").unwrap();
        assert!(Extensions::with_registry(dir.path().join("code-extensions"), &base).list().is_empty());
    }
}
