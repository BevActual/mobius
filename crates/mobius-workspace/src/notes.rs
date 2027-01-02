//! Notes: notebooks are folders and pages are Markdown files under `<workspace>/notes`, so a page is a real file the
//! person can open anywhere and the assistant's file tools reach it too. A page's title is its first `# ` heading.
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde_json::{Value, json};

use crate::checkpoints::Checkpoints;

type Res<T> = Result<T, String>;
pub(crate) mod find;

mod created;
mod moves;
pub(crate) use moves::LOOSE_GO_TO;

pub const FOLDER: &str = "notes";
pub const MAX_PAGE: usize = 1024 * 1024;
/// The most a JSON file kept this way (a design, a song) may hold.
pub const MAX_FILE: usize = 16 * 1024 * 1024;
/// The most a file of bytes (a PDF) may be.
pub const MAX_BINARY: usize = 200 * 1024 * 1024;
const MAX_NAME: usize = 80;
const MAX_PAGES: usize = 2000;
const MAX_HITS: usize = 100;

pub struct Notes {
    root: PathBuf,
    checkpoints: Checkpoints,
    workspace: PathBuf,
    /// Pages are called by their file name rather than their first heading (a deck's first slide is not its name).
    named_by_file: bool,
    /// Whether pages named by their file still take files beside them (Slides' pictures). Pages named by title always do.
    takes_files: bool,
    /// The pages' file extension, `md` unless another kind of file is kept this way (designs are `json`).
    ext: &'static str,
    /// What a new page holds, from its title.
    starter: fn(&str) -> String,
    /// Whether a save keeps what the page held before, for History. Off where history comes from elsewhere (Wiki).
    keeps_versions: bool,
    /// Music's library of Workbench devices is the `Devices` folder beside the songs' folders: not a folder of songs.
    keeps_devices: bool,
    /// Whether saves of another kind of file (designs) keep versions too, as Markdown pages always do.
    typed_versions: bool,
    /// The workspace whose `Exports` folder copies are saved in, when it is not this one (a way being tried, ways.rs).
    exports_in: Option<PathBuf>,
}

/// Remove a folder: now, or, while Windows still has something in it open (a virus scan or the search index reading a new
/// file can hold it for seconds), moved out of the way at once into the hidden `.trash` beside it and removed as soon as
/// Windows lets go, so the page's files never outlive the page where the person can see them.
fn remove_dir_soon(dir: &Path, trash: &Path) {
    let mut refused = None;
    for wait in [0, 50, 150] {
        std::thread::sleep(std::time::Duration::from_millis(wait));
        match fs::remove_dir_all(dir) {
            Ok(()) => return,
            Err(_) if !dir.exists() => return,
            Err(e) => refused = Some(e),
        }
    }
    // Say why, and who has it: the next run of the log shows what to fix rather than a folder that was not removed.
    let holders = holders_of(dir);
    eprintln!(
        "[mobius] could not remove {} yet ({}); held by {}",
        dir.display(),
        refused.map(|e| format!("{:?}: {e}", e.kind())).unwrap_or_default(),
        if holders.is_empty() { "no program Windows can name".to_owned() } else { holders.join(", ") }
    );
    let _ = fs::create_dir_all(trash);
    let stamp = std::time::SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("files");
    let parked = trash.join(format!("{stamp}-{name}"));
    let left = if fs::rename(dir, &parked).is_ok() { parked } else { dir.to_path_buf() };
    // Tried every tenth of a second, so it goes the moment it is let go, for up to half a minute.
    std::thread::spawn(move || {
        for _ in 0..300 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            if fs::remove_dir_all(&left).is_ok() || !left.exists() {
                return;
            }
        }
        eprintln!("[mobius] could not remove {} (still in use; held by {})", left.display(), holders_of(&left).join(", "));
    });
}

/// The programs holding any file in a folder open, as "name (pid)", from Windows' Restart Manager. Empty elsewhere.
pub(crate) fn holders_of(dir: &Path) -> Vec<String> {
    let mut files = if dir.is_file() { vec![dir.to_path_buf()] } else { Vec::new() };
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for entry in fs::read_dir(&d).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.is_dir() { stack.push(path) } else if files.len() < 64 { files.push(path) }
        }
    }
    holders(&files)
}

/// Who holds a file open, as "name (pid)": the shell fills this in with Windows' Restart Manager (it may use the system's
/// C APIs; this crate does not), so a refused delete says which program to blame.
pub static FILE_HOLDERS: std::sync::OnceLock<fn(&[PathBuf]) -> Vec<String>> = std::sync::OnceLock::new();

fn holders(files: &[PathBuf]) -> Vec<String> {
    FILE_HOLDERS.get().map(|find| find(files)).unwrap_or_default()
}

fn markdown_starter(title: &str) -> String {
    format!("# {title}\n\n")
}

/// A name a person typed, made safe to use as one file or folder name on every system.
pub fn file_name_for(title: &str) -> String {
    const RESERVED: [&str; 22] = ["con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9"];
    let cleaned: String = title.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c }).collect();
    let mut name: String = cleaned.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_NAME).collect();
    name = name.trim_matches(|c: char| c == '.' || c == ' ').to_owned();
    if name.is_empty() || RESERVED.contains(&name.to_lowercase().as_str()) {
        name = format!("Untitled{}", if name.is_empty() { String::new() } else { format!(" {name}") });
    }
    name
}

/// The first `# ` heading, else the file name without `.md`.
/// A line that is one HTML comment and nothing else, such as the `<!-- align: center -->` Docs writes above a
/// centred paragraph: part of the file, never of the page's words.
fn is_comment_line(line: &str) -> bool {
    let t = line.trim();
    t.starts_with("<!--") && t.ends_with("-->") && t.matches("-->").count() == 1
}

pub fn title_of(content: &str, file_stem: &str) -> String {
    let heading = content.lines().map(str::trim).find_map(|l| l.strip_prefix("# ").map(without_look).filter(|t| !t.is_empty()));
    heading.as_deref().unwrap_or(file_stem).chars().take(200).collect()
}

/// A title's words when the whole of it was given a look in Docs (italic, a color, a size): `*Plan*` is called "Plan".
/// Marks inside it stay, since `snake_case` and `2 * 3` are words too.
fn without_look(title: &str) -> String {
    let mut t = title.trim();
    'peel: loop {
        if let Some(inner) = t.strip_prefix("<span style=\"").and_then(|r| r.split_once("\">")).and_then(|(_, r)| r.strip_suffix("</span>")).filter(|r| !r.contains("<span")) {
            t = inner.trim();
            continue;
        }
        for mark in ["**", "~~", "==", "++", "*", "_"] {
            if let Some(inner) = t.strip_prefix(mark).and_then(|r| r.strip_suffix(mark)).filter(|r| !r.is_empty() && !r.trim_matches('*').contains(mark)) {
                t = inner.trim();
                continue 'peel;
            }
        }
        return t.to_owned();
    }
}

/// A new deck: one slide with nothing on it, or its title once it was given one.
fn deck_starter(title: &str) -> String {
    if deck_unnamed(title) { "<!-- slide -->\n".into() } else { format!("## {title}\n") }
}

/// Whether a deck still has the name it was made with: "Untitled deck", "Untitled 2".
pub(crate) fn deck_unnamed(stem: &str) -> bool {
    stem.strip_prefix("Untitled").is_some_and(|rest| {
        let rest = rest.strip_prefix(" deck").unwrap_or(rest);
        rest.is_empty() || rest.strip_prefix(' ').is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
    })
}

/// A deck's title: its file's name, or what its first slide says while nobody has named it (`deckTitle` in
/// `apps/desktop/src/common/library/notes-state.ts` says the same of the open one).
pub(crate) fn deck_title(content: &str, stem: &str) -> String {
    let heading = |l: &str| l.strip_prefix("## ").or_else(|| l.strip_prefix("# ")).map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned);
    let found = deck_unnamed(stem).then(|| content.lines().map(str::trim_end).skip_while(|l| l.is_empty() || *l == "---").take_while(|l| *l != "---").find_map(heading)).flatten();
    found.unwrap_or_else(|| stem.to_owned()).chars().take(200).collect()
}

/// How many links to other pages one page may give the list.
const MAX_LINKS: usize = 100;

/// The other pages a page links to, as Markdown links that work in any editor: `[Plan](Plan.md)` in the same
/// notebook, `[Plan](../Home/Plan.md)` in another, spaces written `%20`. Given as `notebook/page.md`, each once, in
/// the order they come. Web links, pictures, files and links in code are not pages. The same rules as `linksIn` in
/// `apps/desktop/src/common/pages/note-links.ts`.
pub fn links_in(content: &str, from: &str) -> Vec<String> {
    let Some((notebook, _)) = from.split_once('/') else { return Vec::new() };
    let mut out: Vec<String> = Vec::new();
    let mut fenced = false;
    for line in content.lines() {
        if line.trim_start().starts_with("```") {
            fenced = !fenced;
            continue;
        }
        if fenced {
            continue;
        }
        let mut in_code = false;
        let bytes = line.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            match bytes[i] {
                b'`' => in_code = !in_code,
                b']' if !in_code && bytes.get(i + 1) == Some(&b'(') && !is_picture(line, i) => {
                    if let Some(end) = line[i + 2..].find(')') {
                        // `<My Plan.md>` keeps its spaces inside the brackets; otherwise the target ends at a space.
                        let target = moves::target_at(line, i + 2).map_or("", |(a, b)| &line[a..b]);
                        if let Some(page) = page_link(target, notebook)
                            && page != from
                            && !out.contains(&page)
                            && out.len() < MAX_LINKS
                        {
                            out.push(page);
                        }
                        i += 2 + end;
                    }
                }
                _ => {}
            }
            i += 1;
        }
    }
    out
}

/// Whether the `]` at `close` ends a picture's `![…]`.
fn is_picture(line: &str, close: usize) -> bool {
    line[..close].rfind('[').is_some_and(|open| open > 0 && line.as_bytes()[open - 1] == b'!')
}

/// A link's target as `notebook/page.md`, when it is a page: `Plan.md` (this notebook) or `../Home/Plan.md`.
fn page_link(target: &str, notebook: &str) -> Option<String> {
    let target = unescape(target.trim_matches(['<', '>']))?;
    if target.contains(':') || target.starts_with('/') || target.contains('\\') || !target.ends_with(".md") {
        return None;
    }
    let path = match target.strip_prefix("../") {
        Some(rest) => rest.to_owned(),
        None => format!("{notebook}/{}", target.strip_prefix("./").unwrap_or(&target)),
    };
    page_ok(&path, "md").is_some().then_some(path)
}

/// How many tags one page may give the sidebar.
const MAX_TAGS: usize = 50;

/// The `#tags` in a page, as Bear writes them: a `#` at the start of a word, then a letter, then letters, digits, `_`,
/// `-` or `/` (`#kestrel/p2`). Headings (`# Title`), `\#`, links (`page#part`) and code are not tags. The first spelling
/// is kept, a tag written twice in other case is one tag, and they come sorted. The same rules as `tagsIn` in
/// `apps/desktop/src/common/pages/note-tags.ts`.
pub fn tags_in(content: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut fenced = false;
    for line in content.lines() {
        if line.trim_start().starts_with("```") {
            fenced = !fenced;
            continue;
        }
        if fenced {
            continue;
        }
        let chars: Vec<char> = line.chars().collect();
        let mut code = false;
        let mut i = 0;
        while i < chars.len() {
            let c = chars[i];
            if c == '`' {
                code = !code;
            } else if c == '#' && !code && (i == 0 || chars[i - 1].is_whitespace() || chars[i - 1] == '(') && chars.get(i + 1).is_some_and(|n| n.is_alphabetic()) {
                let mut j = i + 1;
                while j < chars.len() && (chars[j].is_alphanumeric() || matches!(chars[j], '_' | '-' | '/')) {
                    j += 1;
                }
                let tag: String = chars[i + 1..j].iter().collect::<String>().trim_end_matches(['-', '/']).chars().take(60).collect();
                if !out.iter().any(|t| t.to_lowercase() == tag.to_lowercase()) && out.len() < MAX_TAGS {
                    out.push(tag);
                }
                i = j;
                continue;
            }
            i += 1;
        }
    }
    out.sort_by_key(|t| t.to_lowercase());
    out
}

/// Whether a page is locked with a password: its words are sealed in a `<!-- mobius-locked: {...} -->` line under its
/// title (`apps/desktop/src/common/library/note-lock.ts`), and only the window that knows the password reads them.
pub fn is_locked(content: &str) -> bool {
    content.lines().any(|l| l.trim_start().starts_with("<!-- mobius-locked:"))
}

/// A page's words as search sees them: a locked page's sealed line is left out, so its base64 never matches a word
/// nor shows as a found line. Only its title is left to find.
pub fn searchable(content: &str) -> std::borrow::Cow<'_, str> {
    if !is_locked(content) {
        return std::borrow::Cow::Borrowed(content);
    }
    std::borrow::Cow::Owned(content.lines().filter(|l| !l.trim_start().starts_with("<!-- mobius-locked:")).collect::<Vec<_>>().join("\n"))
}

/// The first line of a page's text under its title, without Markdown marks, for the list. Empty when there is none.
pub fn preview_of(content: &str) -> String {
    if is_locked(content) {
        return "Locked".to_owned();
    }
    let content = &crate::follow::linked::plain(content);
    let mut fenced = false;
    let mut titled = false;
    for line in content.lines().skip(front_matter_lines(content)) {
        let t = line.trim();
        if t.starts_with("```") {
            fenced = !fenced;
            continue;
        }
        // A footnote's line (`[^1]: Mail · …`) is a source, not the page's words.
        if fenced || t.is_empty() || t.starts_with("|") || t == "---" || t.starts_with("[^") || is_comment_line(t) {
            continue;
        }
        if !titled && t.starts_with("# ") {
            titled = true;
            continue;
        }
        let mut s = t.trim_start_matches('#').trim_start_matches('>').trim();
        for mark in ["- [ ] ", "- [x] ", "- [X] ", "* [ ] ", "* [x] ", "- ", "* ", "+ "] {
            if let Some(rest) = s.strip_prefix(mark) {
                s = rest;
                break;
            }
        }
        let s = s.trim_start_matches(|c: char| c.is_ascii_digit()).strip_prefix(". ").unwrap_or(s);
        let plain = strip_inline_marks(&without_suggestions(&without_footnote_refs(s)));
        if !plain.is_empty() {
            return plain.chars().take(120).collect();
        }
    }
    String::new()
}

/// A line as it reads with its suggestions taken: `{++added++}` words stay, `{--removed--}` ones go.
fn without_suggestions(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(at) = rest.find("{--") {
        let Some(end) = rest[at..].find("--}") else { break };
        out.push_str(&rest[..at]);
        rest = &rest[at + end + 3..];
    }
    out.push_str(rest);
    out.replace("{++", "").replace("++}", "")
}

/// A line without its footnote marks (`[^1]`), as a source's number is not part of what the line says.
fn without_footnote_refs(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(at) = rest.find("[^") {
        match rest[at..].find(']') {
            Some(end) if !rest[at + 2..at + end].is_empty() && !rest[at + 2..at + end].contains(char::is_whitespace) => {
                out.push_str(&rest[..at]);
                rest = &rest[at + end + 1..];
            }
            _ => {
                out.push_str(&rest[..at + 2]);
                rest = &rest[at + 2..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// What a Knowledge page is about, from `kind:` in its front matter (`apps/desktop/src/apps/notes/knowledge/knowledge-page.ts`): one
/// lowercase word such as `person` or `topic`, or None.
pub fn kind_of(content: &str) -> Option<String> {
    let n = front_matter_lines(content);
    if n == 0 {
        return None;
    }
    let line = content.lines().take(n - 1).skip(1).find(|l| l.starts_with("kind:"))?;
    let kind: String = line["kind:".len()..].trim().trim_matches(['"', '\'']).to_lowercase();
    (!kind.is_empty() && kind.len() <= 30 && kind.chars().all(|c| c.is_ascii_lowercase() || c == '-')).then_some(kind)
}

/// How many lines front matter takes at the top of a page (`---`, `key: value` lines, `---`), else 0: it is the
/// page's settings for other apps, not its words. The same test as `FRONT_MATTER` in `apps/desktop/src/common/pages/note-kept.ts`.
fn front_matter_lines(content: &str) -> usize {
    let mut lines = content.lines();
    if lines.next().map(str::trim_end) != Some("---") {
        return 0;
    }
    let Some(first) = lines.next() else { return 0 };
    let key = first.split_once(':').map(|(k, _)| k.trim_end()).unwrap_or("");
    if key.is_empty() || !key.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-') {
        return 0;
    }
    for (i, line) in lines.enumerate() {
        if matches!(line.trim_end(), "---" | "...") {
            return i + 3;
        }
    }
    0
}

/// `**bold**`, `_it_`, `` `code` `` and `[words](link)` as their words.
fn strip_inline_marks(s: &str) -> String {
    let mut out = String::new();
    let chars: Vec<char> = s.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        // A picture says nothing in a line of words: it is left out, alt text and all.
        if c == '!' && chars.get(i + 1) == Some(&'[') && let Some(close) = chars[i..].iter().position(|&x| x == ']').map(|p| p + i) && chars.get(close + 1) == Some(&'(') && let Some(end) = chars[close..].iter().position(|&x| x == ')').map(|p| p + close) {
            i = end + 1;
            continue;
        }
        // ==highlight== and ++underline++ marks, where they hug words (a lone `a == b` stays).
        if matches!(c, '=' | '+') && chars.get(i + 1) == Some(&c) && (chars.get(i + 2).is_some_and(|n| !n.is_whitespace() && *n != c) || (i > 0 && !chars[i - 1].is_whitespace())) {
            i += 2;
            continue;
        }
        if c == '[' && let Some(close) = chars[i..].iter().position(|&x| x == ']').map(|p| p + i) && chars.get(close + 1) == Some(&'(') && let Some(end) = chars[close..].iter().position(|&x| x == ')').map(|p| p + close) {
            out.extend(&chars[i + 1..close]);
            i = end + 1;
            continue;
        }
        if !matches!(c, '*' | '_' | '`' | '~' | '\\') {
            out.push(c);
        }
        i += 1;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn modified_ms(path: &Path) -> u64 {
    fs::metadata(path).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// What a new design holds: one empty phone-sized frame. See `apps/desktop/src/apps/design/design-format.ts` for the format.
pub fn design_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"styles\": [],\n  \"frames\": [\n    { \"id\": \"f1\", \"name\": \"Frame 1\", \"x\": 0, \"y\": 0, \"w\": 393, \"h\": 852, \"fill\": \"#ffffff\", \"radius\": 0, \"children\": [] }\n  ]\n}\n".to_owned()
}

/// What a new Canvas board holds: nothing on it yet. See `apps/desktop/src/apps/whiteboard/board-format.ts`.
pub fn board_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"items\": []\n}\n".to_owned()
}

/// What a new publication holds: one A4 page with margins and a text frame inside them, its story empty. See
/// `apps/desktop/src/apps/docs/publish/publish-format.ts` for the format.
pub fn publication_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"page\": {\"w\": 210, \"h\": 297, \"facing\": false, \"margins\": {\"top\": 15, \"bottom\": 15, \"inside\": 15, \"outside\": 15}, \"bleed\": 3},\n  \"pages\": [\n    {\"items\": [{\"id\": \"t1\", \"kind\": \"text\", \"story\": \"s1\", \"x\": 15, \"y\": 15, \"w\": 180, \"h\": 267}]}\n  ],\n  \"stories\": {\"s1\": \"\"}\n}\n".to_owned()
}

/// What a new composition holds: a 1920 by 1080 stage, four seconds at 30 frames a second, and no layers yet. See
/// `apps/desktop/src/apps/video/motion/motion-format.ts` for the format.
pub fn composition_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"stage\": {\"w\": 1920, \"h\": 1080, \"fps\": 30, \"duration\": 4, \"background\": \"#101418\"},\n  \"layers\": []\n}\n".to_owned()
}

/// What a new scene holds: Blender's start, a cube on the floor, a light and a camera looking at it. See
/// `apps/desktop/src/apps/3d/scene-format.ts` for the format.
pub fn scene_starter(_title: &str) -> String {
    concat!(
        "{\n  \"version\": 1,\n  \"world\": {\"colour\":\"#30343c\",\"strength\":1},\n  \"camera\": \"camera\",\n  \"objects\": [\n",
        "    {\"id\":\"cube\",\"name\":\"Cube\",\"kind\":\"cube\",\"at\":[0,0,1],\"turn\":[0,0,0],\"scale\":[1,1,1],\"material\":{\"colour\":\"#c8c8c8\",\"metal\":0,\"rough\":0.5}},\n",
        "    {\"id\":\"light\",\"name\":\"Light\",\"kind\":\"light\",\"at\":[4.1,1,5.9],\"turn\":[0,0,0],\"scale\":[1,1,1],\"light\":{\"type\":\"point\",\"power\":1000,\"colour\":\"#ffffff\"}},\n",
        "    {\"id\":\"camera\",\"name\":\"Camera\",\"kind\":\"camera\",\"at\":[7.4,-6.9,5],\"turn\":[68.4,0,47],\"scale\":[1,1,1],\"camera\":{\"lens\":50}}\n",
        "  ]\n}\n"
    )
    .to_owned()
}

/// What a new notebook holds: its title as a heading and an empty Python cell, in Jupyter's format (nbformat 4.5), so
/// it opens in Jupyter or VS Code as it is.
pub fn notebook_starter(title: &str) -> String {
    let heading = serde_json::to_string(&format!("# {}", title.trim())).unwrap_or_else(|_| "\"# Notebook\"".into());
    format!(
        concat!(
            "{{\n \"cells\": [\n",
            "  {{\n   \"id\": \"intro\",\n   \"cell_type\": \"markdown\",\n   \"metadata\": {{}},\n   \"source\": [\n    {}\n   ]\n  }},\n",
            "  {{\n   \"id\": \"first\",\n   \"cell_type\": \"code\",\n   \"metadata\": {{}},\n   \"source\": [],\n   \"execution_count\": null,\n   \"outputs\": []\n  }}\n",
            " ],\n",
            " \"metadata\": {{\n  \"kernelspec\": {{\n   \"name\": \"python3\",\n   \"display_name\": \"Python 3\",\n   \"language\": \"python\"\n  }},\n  \"language_info\": {{\n   \"name\": \"python\"\n  }}\n }},\n",
            " \"nbformat\": 4,\n \"nbformat_minor\": 5\n}}\n"
        ),
        heading
    )
}

/// What a new page in Lab holds: a sentence to finish, and the model as it came. See `docs/agent/lab.md` for the format.
pub fn lab_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"model\": \"qwen3-0.6b\",\n  \"text\": \"The capital of France is\",\n  \"changes\": []\n}\n".to_owned()
}

/// What a new circuit holds: nothing yet. See `docs/agent/circuits.md` for the format.
pub fn circuit_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"parts\": [],\n  \"joints\": [],\n  \"wires\": []\n}\n".to_owned()
}

/// What a new home holds (as `starterHome` in apps/desktop/src/apps/rooms/rooms-format.ts): one room of 6 by 4 metres with a door
/// and a window. See `docs/agent/rooms.md` for the format.
pub fn rooms_starter(_title: &str) -> String {
    concat!(
        "{\n  \"version\": 1,\n",
        "  \"levels\": [\n    {\"id\":\"l1\",\"name\":\"Ground floor\",\"z\":0,\"height\":2.7}\n  ],\n",
        "  \"walls\": [\n",
        "    {\"id\":\"w1\",\"level\":\"l1\",\"a\":[0,0],\"b\":[6,0],\"thickness\":0.15},\n",
        "    {\"id\":\"w2\",\"level\":\"l1\",\"a\":[6,0],\"b\":[6,4],\"thickness\":0.15},\n",
        "    {\"id\":\"w3\",\"level\":\"l1\",\"a\":[6,4],\"b\":[0,4],\"thickness\":0.15},\n",
        "    {\"id\":\"w4\",\"level\":\"l1\",\"a\":[0,4],\"b\":[0,0],\"thickness\":0.15}\n  ],\n",
        "  \"openings\": [\n",
        "    {\"id\":\"o1\",\"wall\":\"w1\",\"kind\":\"door\",\"at\":1.2,\"width\":0.9,\"height\":2.1,\"sill\":0},\n",
        "    {\"id\":\"o2\",\"wall\":\"w3\",\"kind\":\"window\",\"at\":3,\"width\":1.2,\"height\":1.2,\"sill\":0.9}\n  ],\n",
        "  \"rooms\": [\n    {\"id\":\"r1\",\"level\":\"l1\",\"name\":\"Living room\",\"at\":[3,2],\"floor\":\"#b98a5a\"}\n  ]\n}\n"
    )
    .to_owned()
}

/// What a new money book holds: one account and a few broad categories, as `starterBook` in
/// `apps/desktop/src/apps/money/money-format.ts` writes it (a test there checks the two agree). Its transactions go beside it,
/// one CSV a year, in `<book> files/`.
pub fn money_starter(_title: &str) -> String {
    concat!(
        "{\n",
        "  \"version\": 1,\n",
        "  \"currency\": \"USD\",\n",
        "  \"accounts\": [\n",
        "    {\"id\":\"a1\",\"name\":\"Everyday account\",\"kind\":\"checking\",\"opening\":0}\n",
        "  ],\n",
        "  \"categories\": [\n",
        "    {\"id\":\"salary\",\"name\":\"Salary\",\"group\":\"Income\",\"income\":true},\n",
        "    {\"id\":\"other-income\",\"name\":\"Other income\",\"group\":\"Income\",\"income\":true},\n",
        "    {\"id\":\"rent\",\"name\":\"Rent or mortgage\",\"group\":\"Home\"},\n",
        "    {\"id\":\"utilities\",\"name\":\"Utilities\",\"group\":\"Home\"},\n",
        "    {\"id\":\"groceries\",\"name\":\"Groceries\",\"group\":\"Food\"},\n",
        "    {\"id\":\"eating-out\",\"name\":\"Eating out\",\"group\":\"Food\"},\n",
        "    {\"id\":\"transport\",\"name\":\"Transport\",\"group\":\"Getting around\"},\n",
        "    {\"id\":\"shopping\",\"name\":\"Shopping\",\"group\":\"Life\"},\n",
        "    {\"id\":\"health\",\"name\":\"Health\",\"group\":\"Life\"},\n",
        "    {\"id\":\"fun\",\"name\":\"Fun\",\"group\":\"Life\"},\n",
        "    {\"id\":\"subscriptions\",\"name\":\"Subscriptions\",\"group\":\"Life\"},\n",
        "    {\"id\":\"travel\",\"name\":\"Travel\",\"group\":\"Life\"},\n",
        "    {\"id\":\"transfer\",\"name\":\"Transfers\",\"group\":\"Transfers\",\"transfer\":true}\n",
        "  ],\n",
        "  \"rules\": []\n",
        "}\n",
    )
    .to_owned()
}

/// What a new deck holds: one plain card and one cloze card, as `starterDeck` in `apps/desktop/src/apps/notes/cards/cards-format.ts`
/// writes it (a test there checks the two agree). Its reviews go beside it as `<deck> files/reviews.csv`.
pub fn cards_starter(_title: &str) -> String {
    concat!(
        "{\n",
        "  \"version\": 1,\n",
        "  \"cards\": [\n",
        "    {\"id\":\"c1\",\"front\":\"What does a card ask?\",\"back\":\"Its front. Its answer is on the back.\"},\n",
        "    {\"id\":\"c2\",\"front\":\"A cloze hides {{c1::a word}} in a sentence.\"}\n",
        "  ]\n",
        "}\n",
    )
    .to_owned()
}

/// What a new form holds: two questions to start from, as `starterForm` in `apps/desktop/src/apps/database/forms/forms-format.ts` writes it
/// (a test there checks the two agree). Its answers go beside it as `<form> files/answers.csv`.
pub fn forms_starter(_title: &str) -> String {
    concat!(
        "{\n",
        "  \"version\": 1,\n",
        "  \"questions\": [\n",
        "    {\"id\":\"q1\",\"kind\":\"text\",\"title\":\"Your name\",\"required\":true},\n",
        "    {\"id\":\"q2\",\"kind\":\"text\",\"title\":\"Email\"}\n",
        "  ]\n",
        "}\n",
    )
    .to_owned()
}

/// What a new typeface holds: a space and the letters H, O, n and o to start from, as `starterFace` in
/// `apps/desktop/src/apps/design/type/type-format.ts` writes it (a test there checks the two agree). What it exports goes beside it in
/// `<family> files/`.
pub fn type_starter(_title: &str) -> String {
    concat!(
        "{\n",
        "  \"version\": 1,\n",
        "  \"unitsPerEm\": 1000,\n",
        "  \"ascender\": 800,\n",
        "  \"descender\": -200,\n",
        "  \"xHeight\": 500,\n",
        "  \"capHeight\": 700,\n",
        "  \"glyphs\": [\n",
        "    {\"name\":\"space\",\"chars\":\" \",\"advance\":260,\"contours\":[]},\n",
        "    {\"name\":\"H\",\"chars\":\"H\",\"advance\":700,\"contours\":[[[80,0],[170,0],[170,310],[530,310],[530,0],[620,0],[620,700],[530,700],[530,390],[170,390],[170,700],[80,700]]]},\n",
        "    {\"name\":\"O\",\"chars\":\"O\",\"advance\":760,\"contours\":[[[380,-10,\"s\"],[546,-10,\"o\"],[680,151,\"o\"],[680,350,\"s\"],[680,549,\"o\"],[546,710,\"o\"],[380,710,\"s\"],[214,710,\"o\"],[80,549,\"o\"],[80,350,\"s\"],[80,151,\"o\"],[214,-10,\"o\"]],[[380,75,\"s\"],[264,75,\"o\"],[170,198,\"o\"],[170,350,\"s\"],[170,502,\"o\"],[264,625,\"o\"],[380,625,\"s\"],[496,625,\"o\"],[590,502,\"o\"],[590,350,\"s\"],[590,198,\"o\"],[496,75,\"o\"]]]},\n",
        "    {\"name\":\"n\",\"chars\":\"n\",\"advance\":555,\"contours\":[[[70,0],[155,0],[155,360,\"s\"],[155,410,\"o\"],[200,440,\"o\"],[265,440,\"s\"],[350,440,\"o\"],[400,410,\"o\"],[400,330,\"s\"],[400,0],[485,0],[485,350,\"s\"],[485,460,\"o\"],[420,520,\"o\"],[320,520,\"s\"],[240,520,\"o\"],[185,480,\"o\"],[155,440],[155,500],[70,500]]]},\n",
        "    {\"name\":\"o\",\"chars\":\"o\",\"advance\":560,\"contours\":[[[280,-10,\"s\"],[402,-10,\"o\"],[500,106,\"o\"],[500,250,\"s\"],[500,394,\"o\"],[402,510,\"o\"],[280,510,\"s\"],[158,510,\"o\"],[60,394,\"o\"],[60,250,\"s\"],[60,106,\"o\"],[158,-10,\"o\"]],[[280,65,\"s\"],[203,65,\"o\"],[140,148,\"o\"],[140,250,\"s\"],[140,352,\"o\"],[203,435,\"o\"],[280,435,\"s\"],[357,435,\"o\"],[420,352,\"o\"],[420,250,\"s\"],[420,148,\"o\"],[357,65,\"o\"]]]}\n",
        "  ],\n",
        "  \"kerning\": []\n",
        "}\n",
    )
    .to_owned()
}

/// A new PDF: one blank A4 page, written with its cross-reference table counted out so every reader opens it.
pub fn pdf_starter(title: &str) -> String {
    let title: String = title.chars().filter(|c| c.is_ascii_alphanumeric() || " -_.,".contains(*c)).take(120).collect();
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_owned(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << >> >>".to_owned(),
        format!("<< /Title ({title}) /Producer (Mobius) >>"),
    ];
    let mut out = String::from("%PDF-1.7\n");
    let mut offsets = Vec::new();
    for (i, body) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.push_str(&format!("{} 0 obj\n{body}\nendobj\n", i + 1));
    }
    let xref = out.len();
    out.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1));
    for at in offsets {
        out.push_str(&format!("{at:010} 00000 n \n"));
    }
    out.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R /Info 4 0 R >>\nstartxref\n{xref}\n%%EOF\n", objects.len() + 1));
    out
}

/// What a new view holds: the tiles most people want first. See `apps/desktop/src/apps/database/views/views-format.ts` for the format.
pub fn view_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"tiles\": [\n    {\"id\":\"t1\",\"kind\":\"mobius\",\"size\":\"wide\"},\n    {\"id\":\"t2\",\"kind\":\"tasks\",\"size\":\"small\",\"show\":\"today\"},\n    {\"id\":\"t3\",\"kind\":\"calendar\",\"size\":\"small\",\"show\":\"today\"},\n    {\"id\":\"t4\",\"kind\":\"mail\",\"size\":\"small\"},\n    {\"id\":\"t5\",\"kind\":\"notes\",\"size\":\"small\"}\n  ]\n}\n".to_owned()
}

/// What a new song holds: tempo, key and length, and no tracks yet. See `apps/desktop/src/apps/music/song-format.ts`.
pub fn song_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"tempo\": 112,\n  \"key\": \"A minor\",\n  \"bars\": 8,\n  \"tracks\": []\n}\n".to_owned()
}

/// A notebook name or a `notebook/page.md` path, checked by shape before it touches the disk.
fn notebook_ok(name: &str) -> bool {
    !name.is_empty() && name == file_name_for(name) && !name.starts_with('.')
}
fn page_ok<'a>(path: &'a str, ext: &str) -> Option<(&'a str, &'a str)> {
    let (notebook, file) = path.split_once('/')?;
    let stem = file.strip_suffix(ext)?.strip_suffix('.')?;
    (notebook_ok(notebook) && !stem.is_empty() && stem == file_name_for(stem) && !file.contains('/')).then_some((notebook, file))
}

impl Notes {
    pub fn new(workspace: impl Into<PathBuf>, checkpoint_store: impl Into<PathBuf>) -> Notes {
        Notes::in_folder(workspace, checkpoint_store, FOLDER)
    }

    /// The same kind of store in another folder of the workspace: Docs keeps its documents in `docs/<folder>/<doc>.md`.
    pub fn in_folder(workspace: impl Into<PathBuf>, checkpoint_store: impl Into<PathBuf>, folder: &str) -> Notes {
        let workspace = workspace.into();
        Notes { root: workspace.join(folder), checkpoints: Checkpoints::new(checkpoint_store), workspace, named_by_file: false, takes_files: false, ext: "md", starter: markdown_starter, keeps_versions: true, keeps_devices: false, typed_versions: false, exports_in: None }
    }

    /// An app's own store by its folder, for the apps whose files can also be tried another way (ways.rs).
    pub fn of_app(workspace: impl Into<PathBuf>, checkpoint_store: impl Into<PathBuf>, folder: &str) -> Notes {
        let notes = Notes::in_folder(workspace, checkpoint_store, folder);
        match folder {
            "slides" => notes.decks().with_files(),
            "designs" => notes.of_files("json", design_starter).with_files().with_versions(),
            "boards" => notes.of_files("json", board_starter).with_files(),
            _ => notes,
        }
    }

    /// Saves keep no versions of their own: the store's history comes from the workspace checkpoints alone.
    pub fn without_kept_versions(mut self) -> Notes {
        self.keeps_versions = false;
        self
    }

    /// Pages called by their file names, as Slides calls its decks.
    pub fn named_by_file(mut self) -> Notes {
        self.named_by_file = true;
        self
    }

    /// Slides' decks: named by their file, and by their first slide until then.
    pub fn decks(mut self) -> Notes {
        self.starter = deck_starter;
        self.named_by_file()
    }

    /// Keeps Music's devices in `Devices` (see [`Notes::devices`]), which the list of songs leaves out.
    pub fn with_devices(mut self) -> Notes {
        self.keeps_devices = true;
        self
    }

    /// Pages named by their file that still take files beside them, as Slides keeps a deck's pictures in `<deck> files/`.
    pub fn with_files(mut self) -> Notes {
        self.takes_files = true;
        self
    }

    /// Pages that are another kind of file, such as designs kept as JSON, each new one holding `starter(title)`.
    pub fn of_files(mut self, ext: &'static str, starter: fn(&str) -> String) -> Notes {
        self.ext = ext;
        self.starter = starter;
        self.named_by_file = true;
        self
    }

    /// Saves of these files keep what they held before, and versions can be named, as Design's version history does.
    pub fn with_versions(mut self) -> Notes {
        self.typed_versions = true;
        self
    }

    fn ensure(&self) -> Res<()> {
        fs::create_dir_all(&self.root).map_err(|e| format!("the folder cannot be used: {e}"))
    }

    /// The real path of a page, refusing anything that is not a plain `notebook/page.md` inside the notes folder.
    fn page(&self, path: &str) -> Res<PathBuf> {
        page_ok(path, self.ext).ok_or("that is not a page")?;
        let full = self.root.join(path);
        let parent = full.parent().ok_or("that is not a page")?;
        if parent.exists() {
            let real_parent = fs::canonicalize(parent).map_err(|e| e.to_string())?;
            let real_root = fs::canonicalize(&self.root).map_err(|e| e.to_string())?;
            if real_parent.parent() != Some(real_root.as_path()) {
                return Err("that is not a page".into());
            }
        }
        Ok(full)
    }

    /// The folder a page is in (a song's folder, where its audio clips' files are).
    ///
    /// # Errors
    /// When `path` is not a page here.
    pub fn folder_of(&self, path: &str) -> Res<PathBuf> {
        self.page(path)?.parent().map(Path::to_path_buf).ok_or_else(|| "that is not a page".into())
    }

    /// Every notebook with its pages, notebooks by name, pages newest first.
    pub fn list(&self) -> Res<Value> {
        self.ensure()?;
        let mut notebooks = Vec::new();
        let mut count = 0;
        let mut dirs: Vec<_> = fs::read_dir(&self.root).map_err(|e| e.to_string())?.filter_map(Result::ok).filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).collect();
        dirs.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
        let mut made = self.created_times();
        let known = made.len();
        for dir in dirs {
            let name = dir.file_name().to_string_lossy().into_owned();
            if !notebook_ok(&name) || (self.keeps_devices && name == DEVICES) {
                continue;
            }
            let mut pages = Vec::new();
            for entry in fs::read_dir(dir.path()).map_err(|e| e.to_string())?.filter_map(Result::ok) {
                let file = entry.file_name().to_string_lossy().into_owned();
                let path = format!("{name}/{file}");
                if !entry.file_type().is_ok_and(|t| t.is_file()) || page_ok(&path, self.ext).is_none() || count >= MAX_PAGES {
                    continue;
                }
                count += 1;
                let stem = file.strip_suffix(self.ext).and_then(|f| f.strip_suffix('.')).unwrap_or(&file);
                // A PDF is not text: only its name and dates are listed.
                let content = if self.is_binary() { String::new() } else { fs::read_to_string(entry.path()).unwrap_or_default() };
                let head: String = content.chars().take(4000).collect();
                let title = if self.named_by_file && self.ext == "md" { deck_title(&head, stem) } else if self.named_by_file { stem.to_owned() } else { title_of(&head, stem) };
                let created = *made.entry(path.clone()).or_insert_with(|| created::first_seen(&entry.path()));
                let mut row = json!({ "path": path, "title": title, "modified": modified_ms(&entry.path()), "created": created });
                // Markdown pages say how they start and what they are tagged with, for the list; JSON files do not.
                if self.ext == "md" && !self.named_by_file {
                    row["preview"] = json!(preview_of(&head));
                    row["tags"] = json!(tags_in(&content));
                    row["links"] = json!(links_in(&content, &path));
                    if let Some(kind) = kind_of(&head) {
                        row["kind"] = json!(kind);
                    }
                }
                pages.push(row);
            }
            pages.sort_by(|a, b| b["modified"].as_u64().cmp(&a["modified"].as_u64()).then(a["path"].as_str().cmp(&b["path"].as_str())));
            notebooks.push(json!({ "name": name, "pages": pages }));
        }
        if made.len() != known {
            self.keep_created_times(&made);
        }
        Ok(Value::Array(notebooks))
    }

    pub fn read(&self, path: &str) -> Res<Value> {
        let file = self.page(path)?;
        // A PDF's bytes come from `read_bytes`; reading it as text gives it as empty, so a store's list still opens it.
        if self.is_binary() {
            if !file.is_file() {
                return Err("that page is not there".into());
            }
            return Ok(json!({ "path": path, "content": "", "modified": modified_ms(&file) }));
        }
        let content = fs::read_to_string(&file).map_err(|_| "that page is not there".to_owned())?;
        Ok(json!({ "path": path, "content": content, "modified": modified_ms(&file) }))
    }

    /// Save what the person typed. Refused if the page changed on disk since `base` (its `modified` when read), so an
    /// edit the assistant made meanwhile is never overwritten silently.
    pub fn save(&self, path: &str, content: &str, base: Option<u64>) -> Res<Value> {
        let _turn = crate::saving::turn();
        // Designs, songs and boards are JSON and grow bigger than any page of writing: a big design holds thousands of layers.
        if content.len() > if self.ext == "md" { MAX_PAGE } else { MAX_FILE } {
            return Err("that page is too long".into());
        }
        let file = self.page(path)?;
        if !file.parent().is_some_and(Path::is_dir) {
            return Err("that notebook is not there".into());
        }
        if let Some(base) = base
            && file.exists()
            && modified_ms(&file) != base
        {
            return Err("changed elsewhere".into());
        }
        // A locked page keeps no earlier versions: they would hold its words unsealed. Locking it takes them away.
        if self.ext == "md" && is_locked(content) {
            if let Some(folder) = self.versions_folder(path) {
                let _ = fs::remove_dir_all(folder);
            }
        } else if (self.ext == "md" || self.typed_versions)
            && self.keeps_versions
            && let Ok(before) = fs::read_to_string(&file)
            && before != content
        {
            self.keep_version(path, &before, modified_ms(&file));
        }
        mobius_save::whole(&file, content).map_err(|e| e.to_string())?;
        Ok(json!({ "path": path, "modified": modified_ms(&file) }))
    }

    pub fn create_notebook(&self, name: &str) -> Res<Value> {
        self.ensure()?;
        let name = file_name_for(name);
        let mut chosen = name.clone();
        let mut n = 2;
        while self.root.join(&chosen).exists() {
            chosen = format!("{name} {n}");
            n += 1;
        }
        fs::create_dir(self.root.join(&chosen)).map_err(|e| e.to_string())?;
        Ok(json!({ "name": chosen }))
    }

    /// Files of this store are bytes, not text (PDF).
    fn is_binary(&self) -> bool {
        self.ext == "pdf"
    }

    /// A file's bytes as base64, for a store of files that are not text (PDF).
    pub fn read_bytes(&self, path: &str) -> Res<Value> {
        let file = self.page(path)?;
        let bytes = fs::read(&file).map_err(|_| "that file is not there".to_owned())?;
        Ok(json!({ "path": path, "base64": to_base64(&bytes), "modified": modified_ms(&file) }))
    }

    /// The bytes of a file kept again, refused if it changed on disk since `base` (as `save` refuses). Written whole to
    /// a hidden file first and then put in place, so a reader never sees half of it.
    pub fn save_bytes(&self, path: &str, bytes: &[u8], base: Option<u64>) -> Res<Value> {
        let _turn = crate::saving::turn();
        if bytes.len() > MAX_BINARY {
            return Err("that file is too big (200 MB at most)".into());
        }
        let file = self.page(path)?;
        if !file.parent().is_some_and(Path::is_dir) {
            return Err("that folder is not there".into());
        }
        if let Some(base) = base
            && file.exists()
            && modified_ms(&file) != base
        {
            return Err("changed elsewhere".into());
        }
        mobius_save::whole(&file, bytes).map_err(|e| e.to_string())?;
        Ok(json!({ "path": path, "modified": modified_ms(&file) }))
    }

    /// A file brought in (from the computer, or made from others), as a new file in `notebook` named after `name`; a
    /// taken name gets a number.
    pub fn add_bytes(&self, notebook: &str, name: &str, bytes: &[u8]) -> Res<Value> {
        if bytes.len() > MAX_BINARY {
            return Err("that file is too big (200 MB at most)".into());
        }
        let stem = name.strip_suffix(&format!(".{}", self.ext)).or_else(|| name.strip_suffix(&format!(".{}", self.ext.to_uppercase()))).unwrap_or(name);
        self.create_page_bytes(notebook, stem, bytes)
    }

    fn create_page_bytes(&self, notebook: &str, title: &str, bytes: &[u8]) -> Res<Value> {
        if !notebook_ok(notebook) || !self.root.join(notebook).is_dir() {
            return Err("that folder is not there".into());
        }
        let stem = file_name_for(if title.trim().is_empty() { "Untitled" } else { title });
        let ext = self.ext;
        let mut path = format!("{notebook}/{stem}.{ext}");
        let mut n = 2;
        while self.root.join(&path).exists() {
            path = format!("{notebook}/{stem} {n}.{ext}");
            n += 1;
        }
        let file = self.page(&path)?;
        fs::OpenOptions::new().write(true).create_new(true).open(&file).and_then(|mut f| std::io::Write::write_all(&mut f, bytes)).map_err(|e| e.to_string())?;
        Ok(json!({ "path": path, "content": "", "modified": modified_ms(&file) }))
    }

    /// A new page titled `title` in `notebook`, never replacing one that exists.
    pub fn create_page(&self, notebook: &str, title: &str) -> Res<Value> {
        self.create_page_with(notebook, title, &|_, starter| Ok(starter.to_owned()))
    }

    /// A new page holding `content` (brought in from elsewhere), named after `title`, numbered when the name is taken.
    pub fn create_page_text(&self, notebook: &str, title: &str, content: &str) -> Res<Value> {
        if content.len() > if self.ext == "md" { MAX_PAGE } else { MAX_FILE } {
            return Err("that is too big to keep as one page".into());
        }
        self.create_page_with(notebook, title, &|_, _| Ok(content.to_owned()))
    }

    /// The notebook (folder) called `name`, made when there is none; its name as kept.
    pub fn ensure_notebook(&self, name: &str) -> Res<String> {
        let kept = file_name_for(name);
        if notebook_ok(&kept) && self.root.join(&kept).is_dir() {
            return Ok(kept);
        }
        self.create_notebook(name)?.get("name").and_then(Value::as_str).map(str::to_owned).ok_or_else(|| "the folder could not be made".to_owned())
    }

    /// A new page whose words `fill` gives, from its path and the usual start, written whole in one go: the file is
    /// never on disk half made (on Windows a watcher or indexer opening it at once can refuse a second write).
    fn create_page_with(&self, notebook: &str, title: &str, fill: &dyn Fn(&str, &str) -> Res<String>) -> Res<Value> {
        if !notebook_ok(notebook) || !self.root.join(notebook).is_dir() {
            return Err("that notebook is not there".into());
        }
        let stem = file_name_for(title);
        let ext = self.ext;
        let mut path = format!("{notebook}/{stem}.{ext}");
        let mut n = 2;
        while self.root.join(&path).exists() {
            path = format!("{notebook}/{stem} {n}.{ext}");
            n += 1;
        }
        let shown = if title.trim().is_empty() { "Untitled" } else { title.trim() };
        let content = fill(&path, &(self.starter)(shown))?;
        let file = self.page(&path)?;
        fs::OpenOptions::new().write(true).create_new(true).open(&file).and_then(|mut f| std::io::Write::write_all(&mut f, content.as_bytes())).map_err(|e| e.to_string())?;
        Ok(json!({ "path": path, "content": content, "modified": modified_ms(&file) }))
    }

    /// Delete a page, its files folder and its comments. A checkpoint is taken first, so it can be brought back. Its kept versions
    /// stay in `.versions` on purpose: a page made again with the same name, or put back, has its History still.
    pub fn remove_page(&self, path: &str) -> Res<Value> {
        let file = self.page(path)?;
        if !file.is_file() {
            return Err("that page is not there".into());
        }
        let folder = self.root.file_name().and_then(|f| f.to_str()).unwrap_or(FOLDER);
        let checkpoint = self.checkpoints.snapshot(&self.workspace, &format!("before deleting {folder}/{path}")).is_ok();
        fs::remove_file(&file).map_err(|e| e.to_string())?;
        // Comments are about this page's words, so they go with it (a new page of the same name starts without them).
        if let Some(comments) = self.comments_file(path) {
            let _ = fs::remove_file(&comments);
            // The hidden folder goes with its last file.
            let _ = comments.parent().map(fs::remove_dir);
        }
        if let Some(files) = self.files_folder(path).filter(|f| f.is_dir()) {
            remove_dir_soon(&files, &self.root.join(".trash"));
        }
        Ok(json!({ "removed": path, "checkpoint": checkpoint }))
    }

    /// Pages whose title or text contains every word of the query (case-insensitive), title matches first.
    pub fn search(&self, query: &str) -> Res<Value> {
        let words: Vec<String> = query.split_whitespace().map(str::to_lowercase).take(10).collect();
        if words.is_empty() {
            return Ok(json!([]));
        }
        let mut hits = Vec::new();
        for notebook in self.list()?.as_array().into_iter().flatten() {
            for page in notebook["pages"].as_array().into_iter().flatten() {
                let path = page["path"].as_str().unwrap_or("");
                let text = if self.is_binary() { String::new() } else { fs::read_to_string(self.root.join(path)).unwrap_or_default() };
                let text = searchable(&text);
                let (lower, title) = (text.to_lowercase(), page["title"].as_str().unwrap_or("").to_lowercase());
                if !words.iter().all(|w| lower.contains(w) || title.contains(w)) {
                    continue;
                }
                let line = text.lines().find(|l| words.iter().any(|w| l.to_lowercase().contains(w))).unwrap_or("").trim().chars().take(160).collect::<String>();
                let in_title = words.iter().all(|w| title.contains(w));
                hits.push((in_title, json!({ "path": path, "title": page["title"], "notebook": notebook["name"], "line": line })));
            }
        }
        hits.sort_by_key(|h| !h.0);
        Ok(Value::Array(hits.into_iter().take(MAX_HITS).map(|h| h.1).collect()))
    }

    /// Where a page's kept versions live: `<folder>/.versions/<notebook>/<page>/<ms>.md` (`.json` for designs). The
    /// leading dot keeps the folder out of the notebook list. Names given to versions are in `names.json` beside them.
    fn versions_folder(&self, path: &str) -> Option<PathBuf> {
        let (notebook, file) = page_ok(path, self.ext)?;
        Some(self.root.join(VERSIONS).join(notebook).join(file.strip_suffix(&format!(".{}", self.ext))?))
    }

    fn version_names(folder: &Path) -> serde_json::Map<String, Value> {
        mobius_save::read_json::<Value>(&folder.join(NAMES)).and_then(|v| v.as_object().cloned()).unwrap_or_default()
    }

    /// Name a version so it is kept for good: the page as it is now (`when` left out), or one already kept. An empty name
    /// takes the name off, and the version is kept only as long as an unnamed one.
    pub fn name_version(&self, path: &str, name: &str, when: Option<u64>) -> Res<Value> {
        let file = self.page(path)?;
        let folder = self.versions_folder(path).ok_or("that is not a page")?;
        let name: String = name.trim().chars().take(MAX_VERSION_NAME).collect();
        let mut names = Self::version_names(&folder);
        let when = match when {
            Some(w) => {
                if !kept_times(&folder, self.ext).contains(&w) {
                    return Err("that version is not there".into());
                }
                w
            }
            None => {
                if name.is_empty() {
                    return Err("a name is needed".into());
                }
                if names.len() >= MAX_NAMED {
                    return Err("too many named versions".into());
                }
                let now = fs::read_to_string(&file).map_err(|_| "that page is not there".to_owned())?;
                let mut w = modified_ms(&file).max(kept_times(&folder, self.ext).last().map_or(0, |l| l + 1));
                while folder.join(format!("{w}.{}", self.ext)).exists() {
                    w += 1;
                }
                fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
                mobius_save::whole(folder.join(format!("{w}.{}", self.ext)), now).map_err(|e| e.to_string())?;
                w
            }
        };
        if name.is_empty() {
            names.remove(&when.to_string());
        } else {
            names.insert(when.to_string(), Value::String(name.clone()));
        }
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        mobius_save::whole(folder.join(NAMES), Value::Object(names).to_string()).map_err(|e| e.to_string())?;
        Ok(json!({ "whenMs": when, "name": name }))
    }

    /// Keep what a page held before a save, at most one version every few minutes (typing saves often), and only the
    /// newest `MAX_KEPT`.
    fn keep_version(&self, path: &str, before: &str, when_ms: u64) {
        let Some(folder) = self.versions_folder(path) else { return };
        let names = Self::version_names(&folder);
        // Named versions are kept for good and do not count towards the few minutes between kept ones.
        let mut kept: Vec<u64> = kept_times(&folder, self.ext).into_iter().filter(|w| !names.contains_key(&w.to_string())).collect();
        if kept.last().is_some_and(|last| when_ms.saturating_sub(*last) < KEEP_EVERY_MS) || folder.join(format!("{when_ms}.{}", self.ext)).exists() {
            return;
        }
        if fs::create_dir_all(&folder).is_err() || mobius_save::whole(folder.join(format!("{when_ms}.{}", self.ext)), before).is_err() {
            return;
        }
        kept.push(when_ms);
        for old in kept.iter().take(kept.len().saturating_sub(MAX_KEPT)) {
            let _ = fs::remove_file(folder.join(format!("{old}.{}", self.ext)));
        }
    }

    /// A text of a page put among its versions, whatever was kept a moment before: the one not chosen when the page was
    /// changed somewhere else while it was being typed in. Never for a locked page, whose words would lie there unsealed.
    /// `replaces` is the one kept for the same question before, which the newer words take the place of.
    pub fn keep_text(&self, path: &str, text: &str, replaces: Option<u64>) -> Res<Value> {
        let now = fs::read_to_string(self.page(path)?).map_err(|_| "that page is not there".to_owned())?;
        if !(self.ext == "md" || self.typed_versions) || !self.keeps_versions || is_locked(&now) || is_locked(text) {
            return Err("this page keeps no versions".into());
        }
        if text.len() > if self.ext == "md" { MAX_PAGE } else { MAX_FILE } {
            return Err("that page is too long".into());
        }
        let folder = self.versions_folder(path).ok_or("that is not a page")?;
        let clock = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX));
        let mut when = clock.max(kept_times(&folder, self.ext).last().map_or(0, |l| l + 1));
        while folder.join(format!("{when}.{}", self.ext)).exists() {
            when += 1;
        }
        if let Some(old) = replaces.filter(|old| folder.join(format!("{old}.{}", self.ext)).is_file()) {
            when = old;
        }
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        mobius_save::whole(folder.join(format!("{when}.{}", self.ext)), text).map_err(|e| e.to_string())?;
        Ok(json!({ "whenMs": when }))
    }

    /// A page's earlier versions, newest first: the ones kept as the person typed, and the page as it was at each
    /// workspace checkpoint (taken before Mobius changes files and before a delete). Versions that are the same as the
    /// page now, or as the version after them, are left out.
    pub fn versions(&self, path: &str) -> Res<Value> {
        let file = self.page(path)?;
        let now = fs::read_to_string(&file).map_err(|_| "that page is not there".to_owned())?;
        // A locked page shows no History: the versions from before it was locked are its words unsealed.
        if is_locked(&now) {
            return Ok(Value::Array(Vec::new()));
        }
        let mut found: Vec<(u64, String, &str)> = Vec::new();
        let mut names = serde_json::Map::new();
        if let Some(folder) = self.versions_folder(path) {
            names = Self::version_names(&folder);
            for when in kept_times(&folder, self.ext) {
                if let Ok(text) = fs::read_to_string(folder.join(format!("{when}.{}", self.ext))) {
                    found.push((when, text, "kept"));
                }
            }
        }
        let folder = self.root.file_name().and_then(|f| f.to_str()).unwrap_or(FOLDER);
        if let Ok(list) = self.checkpoints.list(&self.workspace, 40) {
            for c in list {
                if let Ok(Some(text)) = self.checkpoints.read_at(&self.workspace, &c.id, &format!("{folder}/{path}")) {
                    found.push((c.when * 1000, text, "checkpoint"));
                }
            }
        }
        found.sort_by_key(|b| std::cmp::Reverse(b.0));
        let mut out = Vec::new();
        let mut last = now.clone();
        let mut unnamed = 0;
        for (when, text, source) in found {
            // A named version is always listed, even when it is the same as the page now.
            let name = if source == "kept" { names.get(&when.to_string()).and_then(Value::as_str) } else { None };
            if name.is_none() && (text == last || text == now || unnamed >= MAX_VERSIONS) {
                continue;
            }
            match name {
                Some(name) => out.push(json!({ "whenMs": when, "content": text, "source": source, "name": name })),
                None => {
                    out.push(json!({ "whenMs": when, "content": text, "source": source }));
                    unnamed += 1;
                }
            }
            last = text;
        }
        Ok(Value::Array(out))
    }

    /// The folder beside a page that holds what was added to it: `Battery.md` keeps its pictures in `Battery files/`,
    /// as other Markdown apps do, so the page's links work outside Mobius too.
    /// The files kept with a page as films are kept in a Video project (`Video::in_folder`): the folder of the workspace
    /// they are in, and the project's name there. The folder is there once the page has a file.
    pub fn as_project(&self, path: &str) -> Res<(String, String)> {
        if !self.page(path)?.is_file() {
            return Err("that page is not there".into());
        }
        let files = self.files_folder(path).ok_or("that is not a page")?;
        let (notebook, _) = path.split_once('/').ok_or("that is not a page")?;
        let store = self.root.file_name().and_then(|f| f.to_str()).unwrap_or_default();
        Ok((format!("{store}/{notebook}"), files.file_name().and_then(|f| f.to_str()).unwrap_or_default().to_owned()))
    }

    /// The pages whose files folder holds a file of this name.
    pub fn pages_with(&self, file: &str) -> Vec<String> {
        let mut out = Vec::new();
        for notebook in fs::read_dir(&self.root).into_iter().flatten().flatten().filter(|e| e.path().is_dir()) {
            for files in fs::read_dir(notebook.path()).into_iter().flatten().flatten().filter(|e| e.path().join(file).is_file()) {
                if let (Some(book), Some(stem)) = (notebook.file_name().to_str(), files.file_name().to_str().and_then(|n| n.strip_suffix(" files"))) {
                    out.push(format!("{book}/{stem}.{}", self.ext));
                }
            }
        }
        out
    }

    fn files_folder(&self, path: &str) -> Option<PathBuf> {
        let (notebook, file) = page_ok(path, self.ext)?;
        Some(self.root.join(notebook).join(files_folder_name(file.strip_suffix(&format!(".{}", self.ext))?)))
    }

    /// Add a file to a page: saved in the page's files folder under a safe name (never replacing one there), and the
    /// link to put in the page returned as `ref`, relative to the page and with spaces written `%20`.
    pub fn attach(&self, path: &str, name: &str, base64: &str) -> Res<Value> {
        if self.named_by_file && !self.takes_files {
            return Err("only pages take files".into());
        }
        let page = self.page(path)?;
        if !page.is_file() {
            return Err("that page is not there".into());
        }
        if base64.len() > MAX_ATTACHMENT / 3 * 4 + 4 {
            return Err("that file is too big to add (20 MB at most)".into());
        }
        let bytes = from_base64(base64).ok_or("that file could not be read")?;
        if bytes.len() > MAX_ATTACHMENT {
            return Err("that file is too big to add (20 MB at most)".into());
        }
        let leaf = name.rsplit(['/', '\\']).next().unwrap_or("");
        let (stem, ext) = match leaf.rsplit_once('.') {
            Some((s, e)) if !s.is_empty() && !e.is_empty() && e.len() <= 8 && e.chars().all(|c| c.is_ascii_alphanumeric()) => (s, Some(e.to_ascii_lowercase())),
            _ => (leaf, None),
        };
        let stem = file_name_for(stem);
        let named = |n: u32| {
            let s = if n < 2 { stem.clone() } else { format!("{stem} {n}") };
            ext.as_ref().map_or(s.clone(), |e| format!("{s}.{e}"))
        };
        let folder = self.files_folder(path).ok_or("that is not a page")?;
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let mut n = 1;
        let chosen = loop {
            let candidate = named(n);
            match fs::OpenOptions::new().write(true).create_new(true).open(folder.join(&candidate)) {
                Ok(mut f) => {
                    if let Err(e) = std::io::Write::write_all(&mut f, &bytes) {
                        drop(f);
                        let _ = fs::remove_file(folder.join(&candidate));
                        return Err(e.to_string());
                    }
                    break candidate;
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && n < 1000 => n += 1,
                Err(e) => return Err(e.to_string()),
            }
        };
        let dir = folder.file_name().and_then(|f| f.to_str()).unwrap_or_default();
        Ok(json!({ "path": path, "ref": format!("{}/{}", dir, chosen).replace(' ', "%20"), "name": chosen, "image": ext.as_deref().is_some_and(|e| image_type(e).is_some()) }))
    }

    /// The text files of one kind kept beside a page (`<page> files/*.<ext>`), by name without the kind, in name order:
    /// Money keeps a book's transactions this way, one CSV a year. Files too big to show are left out.
    pub fn texts_beside(&self, path: &str, ext: &str) -> Res<Vec<(String, String)>> {
        if !self.page(path)?.is_file() {
            return Err("that page is not there".into());
        }
        let folder = self.files_folder(path).ok_or("that is not a page")?;
        let suffix = format!(".{ext}");
        let mut out = Vec::new();
        for entry in fs::read_dir(&folder).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(stem) = name.strip_suffix(&suffix) else { continue };
            if stem.is_empty() || name.starts_with('.') || !entry.file_type().is_ok_and(|t| t.is_file()) {
                continue;
            }
            if entry.metadata().map_or(true, |m| m.len() > MAX_ATTACHMENT as u64) {
                continue;
            }
            if let Ok(text) = fs::read_to_string(entry.path()) {
                out.push((stem.to_owned(), text));
            }
        }
        out.sort();
        Ok(out)
    }

    /// A text file written beside a page (`<page> files/<file>`), taking the place of the one there: written whole to
    /// a hidden file first and then put in place, so a reader never sees half of it.
    pub fn put_text_beside(&self, path: &str, file: &str, text: &str) -> Res<Value> {
        self.put_bytes_beside(path, file, text.as_bytes())
    }

    /// Any file written beside a page, taking the place of the one there, as `put_text_beside` writes text.
    pub fn put_bytes_beside(&self, path: &str, file: &str, text: &[u8]) -> Res<Value> {
        if file.is_empty() || file.starts_with('.') || file.contains(['/', '\\', ':']) || file.contains("..") || file != file_name_for(file) {
            return Err("that file name cannot be used".into());
        }
        if text.len() > MAX_ATTACHMENT {
            return Err("that file is too big (20 MB at most)".into());
        }
        if !self.page(path)?.is_file() {
            return Err("that page is not there".into());
        }
        let folder = self.files_folder(path).ok_or("that is not a page")?;
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        mobius_save::whole(folder.join(file), text).map_err(|e| e.to_string())?;
        Ok(json!({ "ok": true, "path": path }))
    }

    /// A folder of text files written beside a page (`<page> files/<folder>/…`), taking the place of the one there:
    /// written whole beside it first and then swapped in. Each file's path is relative, by `/`, at most four deep, with
    /// no part that is empty, hidden, `..` or holds a character a file name cannot.
    pub fn put_folder_beside(&self, path: &str, folder: &str, files: &[(String, String)]) -> Res<Value> {
        let part_ok = |p: &str| !p.is_empty() && !p.starts_with('.') && p == file_name_for(p) && p.len() <= 255;
        if !part_ok(folder) {
            return Err("that folder name cannot be used".into());
        }
        if files.len() > 100_000 || files.iter().map(|(_, t)| t.len()).sum::<usize>() > 4 * MAX_ATTACHMENT {
            return Err("that is too many files (80 MB at most)".into());
        }
        for (rel, _) in files {
            let parts: Vec<&str> = rel.split('/').collect();
            if parts.len() > 4 || !parts.iter().all(|p| part_ok(p)) {
                return Err(format!("the file name {rel} cannot be used"));
            }
        }
        if !self.page(path)?.is_file() {
            return Err("that page is not there".into());
        }
        let beside = self.files_folder(path).ok_or("that is not a page")?;
        let part = beside.join(format!(".{folder}.part"));
        let _ = fs::remove_dir_all(&part);
        let written = (|| -> std::io::Result<()> {
            for (rel, text) in files {
                let to = part.join(rel);
                if let Some(dir) = to.parent() {
                    fs::create_dir_all(dir)?;
                }
                mobius_save::whole(to, text)?;
            }
            fs::create_dir_all(&part)
        })();
        if let Err(e) = written {
            let _ = fs::remove_dir_all(&part);
            return Err(e.to_string());
        }
        let target = beside.join(folder);
        if target.exists() {
            fs::remove_dir_all(&target).map_err(|e| e.to_string())?;
        }
        fs::rename(&part, &target).map_err(|e| {
            let _ = fs::remove_dir_all(&part);
            e.to_string()
        })?;
        Ok(json!({ "ok": true, "path": path, "folder": folder }))
    }

    /// A file a page links to, as a `data:` address the editor can show. Only files in the page's own files folder are
    /// given: a link that leaves it (`..`, a full path, a drive) is refused.
    pub fn asset(&self, path: &str, reference: &str) -> Res<Value> {
        let folder = self.files_folder(path).ok_or("that is not a page")?;
        let dir = folder.file_name().and_then(|f| f.to_str()).unwrap_or_default().to_owned();
        let decoded = unescape(reference).ok_or("that file is not one of this page's")?;
        let leaf = decoded.strip_prefix(&format!("{dir}/")).ok_or("that file is not one of this page's")?;
        if leaf.is_empty() || leaf.starts_with('.') || leaf.contains(['/', '\\', ':']) || leaf.contains("..") {
            return Err("that file is not one of this page's".into());
        }
        let file = folder.join(leaf);
        let size = fs::metadata(&file).map_err(|_| "that file is not there".to_owned())?.len();
        if size > MAX_ATTACHMENT as u64 {
            return Err("that file is too big to show".into());
        }
        let ext = leaf.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
        let kind = image_type(&ext).unwrap_or("application/octet-stream");
        let bytes = fs::read(&file).map_err(|e| e.to_string())?;
        Ok(json!({ "dataUrl": format!("data:{kind};base64,{}", to_base64(&bytes)), "size": size }))
    }

    /// Where a page's comments are kept: inside its notebook (`<notebook>/.comments/<page>.json`), so they sync with
    /// it and reach everyone the notebook is shared with. They were kept beside the notebooks before
    /// (`.comments/<notebook>/<page>.json`): a file found there moves over.
    fn comments_file(&self, path: &str) -> Option<PathBuf> {
        let (notebook, file) = page_ok(path, self.ext)?;
        let name = format!("{}.json", file.strip_suffix(".md")?);
        let kept = self.root.join(notebook).join(COMMENTS).join(&name);
        let old = self.root.join(COMMENTS).join(notebook).join(&name);
        if old.is_file() && !kept.exists() && self.root.join(notebook).is_dir() {
            let _ = fs::create_dir_all(self.root.join(notebook).join(COMMENTS));
            if fs::rename(&old, &kept).is_err() {
                return Some(old);
            }
            // The old folders go once they are empty.
            let _ = fs::remove_dir(self.root.join(COMMENTS).join(notebook));
            let _ = fs::remove_dir(self.root.join(COMMENTS));
        }
        Some(kept)
    }

    /// A page's comments, as kept: a list of `{ id, quote, text, by, whenMs, resolved }`. None yet is an empty list.
    pub fn comments(&self, path: &str) -> Res<Value> {
        self.page(path)?;
        let file = self.comments_file(path).ok_or("that is not a page")?;
        Ok(mobius_save::read_json::<Vec<Value>>(&file).unwrap_or_default().into())
    }

    /// Keep a page's comments. Each is checked: a short id, the quoted words it is about, what was said, who said it.
    pub fn set_comments(&self, path: &str, comments: &Value) -> Res<Value> {
        let page = self.page(path)?;
        if !page.is_file() {
            return Err("that page is not there".into());
        }
        let list = comments.as_array().ok_or("comments are a list")?;
        if list.len() > MAX_COMMENTS {
            return Err("that page has too many comments".into());
        }
        let text = |c: &Value, key: &str, max: usize| c.get(key).and_then(Value::as_str).filter(|t| t.len() <= max).map(str::to_owned);
        let mut kept = Vec::with_capacity(list.len());
        for c in list {
            let id = text(c, "id", 40).filter(|i| !i.is_empty() && i.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-')).ok_or("a comment needs an id")?;
            let said = text(c, "text", 4000).ok_or("a comment needs its words")?;
            let quote = text(c, "quote", 1000).unwrap_or_default();
            let by = text(c, "by", 40).unwrap_or_else(|| "you".into());
            let when = c.get("whenMs").and_then(Value::as_u64).unwrap_or(0);
            let resolved = c.get("resolved").and_then(Value::as_bool).unwrap_or(false);
            let mut one = json!({ "id": id, "quote": quote, "text": said, "by": by, "whenMs": when, "resolved": resolved });
            // A reply names the comment it answers.
            if let Some(to) = text(c, "replyTo", 40).filter(|i| !i.is_empty() && i.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-')) {
                one["replyTo"] = json!(to);
            }
            kept.push(one);
        }
        let file = self.comments_file(path).ok_or("that is not a page")?;
        if kept.is_empty() {
            let _ = fs::remove_file(&file);
            // The dot folder goes with its last file, so a notebook with no comments holds nothing hidden.
            if let Some(parent) = file.parent() {
                let _ = fs::remove_dir(parent);
            }
        } else {
            fs::create_dir_all(file.parent().ok_or("that is not a page")?).map_err(|e| e.to_string())?;
            mobius_save::whole(&file, serde_json::to_string_pretty(&kept).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        }
        Ok(json!({ "path": path, "comments": kept }))
    }

    /// Answer a comment on a page: the reply is kept under it, about the same words. A reply to a reply answers the
    /// comment that started the thread.
    pub fn reply_to_comment(&self, path: &str, id: &str, words: &str, by: &str, when_ms: u64) -> Res<Value> {
        let mut list = self.comments(path)?.as_array().cloned().unwrap_or_default();
        let parent = list.iter().find(|c| c["id"] == id).cloned().ok_or("there is no comment with that id on this page")?;
        let root = parent["replyTo"].as_str().unwrap_or(id).to_owned();
        let words = words.trim();
        if words.is_empty() {
            return Err("a reply needs its words".into());
        }
        let new_id = format!("r{when_ms:x}{}", list.len());
        list.push(json!({ "id": new_id, "quote": parent["quote"], "text": words, "by": by, "whenMs": when_ms, "resolved": false, "replyTo": root }));
        self.set_comments(path, &Value::Array(list))?;
        Ok(json!({ "path": path, "id": new_id, "replyTo": root }))
    }

    /// Resolve a comment, or open it again; its replies go with it.
    pub fn resolve_comment(&self, path: &str, id: &str, resolved: bool) -> Res<Value> {
        let mut list = self.comments(path)?.as_array().cloned().unwrap_or_default();
        let root = list.iter().find(|c| c["id"] == id).map(|c| c["replyTo"].as_str().unwrap_or(id).to_owned()).ok_or("there is no comment with that id on this page")?;
        for c in &mut list {
            if c["id"] == root.as_str() || c["replyTo"] == root.as_str() {
                c["resolved"] = json!(resolved);
            }
        }
        self.set_comments(path, &Value::Array(list))?;
        Ok(json!({ "path": path, "id": root, "resolved": resolved }))
    }

    /// Every page with comments, and its comments: for "answer the comments" with no page named.
    pub fn all_comments(&self) -> Res<Value> {
        let mut out = Vec::new();
        for notebook in self.list()?.as_array().cloned().unwrap_or_default() {
            for page in notebook["pages"].as_array().cloned().unwrap_or_default() {
                let Some(path) = page["path"].as_str() else { continue };
                let comments = self.comments(path)?;
                if comments.as_array().is_some_and(|c| !c.is_empty()) {
                    out.push(json!({ "page": path, "title": page["title"], "comments": comments }));
                }
            }
        }
        Ok(Value::Array(out))
    }

    /// The page as a Word file to send, by name: "Build brief.docx". Its comments stay behind: they are not for whoever
    /// it is sent to. `look`: its paper, page numbers and drawn pictures, as `export` takes them.
    pub fn word_copy(&self, path: &str, look: Option<&Value>) -> Res<(String, Vec<u8>)> {
        let page = self.page(path)?;
        let content = fs::read_to_string(&page).map_err(|_| "that page is not there".to_owned())?;
        if is_locked(&content) {
            return Err("That document is locked.".into());
        }
        let title = title_of(&content, page.file_stem().and_then(|f| f.to_str()).unwrap_or("Untitled"));
        Ok((format!("{}.docx", file_name_for(&title)), self.word_bytes(path, &content, &title, look, &[])?))
    }

    /// A document's text for a copy that leaves Mobius, its citations and reference list in words (papers.rs).
    fn cited(&self, content: &str, mark: &str) -> Res<String> {
        if self.root.file_name().is_some_and(|f| f == "docs") { crate::papers::Papers::new(&self.workspace).written_out(&crate::follow::linked::plain(content), mark) } else { Ok(content.to_owned()) }
    }

    fn word_bytes(&self, path: &str, content: &str, title: &str, look: Option<&Value>, comments: &[crate::docx::WordComment]) -> Res<Vec<u8>> {
        // A Word copy holds its pictures inside, read from the page's own files folder.
        let picture = |link: &str| self.asset_bytes(path, link);
        let content = &self.cited(content, crate::docx::REFERENCE_LINE)?;
        let look = look.map(crate::docx::PageLook::from_json).unwrap_or_default();
        // A page that came in from Word goes back in that file's own look (its styles, page, headers and footers).
        let kept = self.files_folder(path).and_then(|f| fs::read(f.join(WORD_LOOK)).ok()).and_then(|b| crate::docx::read_look(&b));
        crate::docx::markdown_to_docx_keeping(content, title, &look, &picture, comments, kept.as_ref())
    }

    /// Save a copy of a page for someone else, in the workspace's `Exports` folder (never replacing a file there):
    /// `html` is the page as one file with its pictures inside (made by the window), `md` the page's Markdown with its
    /// files folder copied beside it.
    /// A Word copy takes Docs' page setup along (`look`: paper, margins, page numbers, the title at the top).
    pub fn export(&self, path: &str, kind: &str, html: Option<&str>, look: Option<&Value>) -> Res<Value> {
        let page = self.page(path)?;
        let content = fs::read_to_string(&page).map_err(|_| "that page is not there".to_owned())?;
        let stem = page.file_stem().and_then(|f| f.to_str()).unwrap_or("Untitled").to_owned();
        let title = file_name_for(&title_of(&content, &stem));
        let folder = self.exports_in.as_ref().unwrap_or(&self.workspace).join(EXPORTS);
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        if kind == "docx" {
            // Comments go along, each around the words it is about: replies under the comment they answer, and
            // resolved threads marked as done.
            let all = self.comments(path).ok().and_then(|c| c.as_array().cloned()).unwrap_or_default();
            let comments: Vec<crate::docx::WordComment> = all.iter().map(|c| {
                let by = c["by"].as_str().unwrap_or_default();
                let reply_to = c["replyTo"].as_str().and_then(|root| all.iter().position(|o| o["id"] == root));
                crate::docx::WordComment { quote: c["quote"].as_str().unwrap_or_default().to_owned(), text: c["text"].as_str().unwrap_or_default().to_owned(), by: if by == "you" { "You".to_owned() } else { by.to_owned() }, when_ms: c["whenMs"].as_u64().unwrap_or(0), reply_to, resolved: c["resolved"] == true }
            }).collect();
            let bytes = self.word_bytes(path, &content, &title_of(&content, &stem), look, &comments)?;
            let name = write_fresh(&folder, &title, "docx", &bytes)?;
            return Ok(json!({ "path": path, "saved": format!("{EXPORTS}/{name}"), "name": name }));
        }
        let (body, ext) = match kind {
            "html" => (html.filter(|h| h.len() <= MAX_PAGE * 30).ok_or("there is nothing to export")?.to_owned(), "html"),
            "md" => (self.cited(&content, "")?, "md"),
            _ => return Err("that kind of export is not known".into()),
        };
        let name = write_fresh(&folder, &title, ext, body.as_bytes())?;
        // A Markdown copy takes its pictures and files along, so its links still work.
        if ext == "md"
            && let Some(files) = self.files_folder(path).filter(|f| f.is_dir())
        {
            let made_stem = name.strip_suffix(".md").unwrap_or(&name);
            let target = folder.join(files_folder_name(made_stem));
            fs::create_dir_all(&target).map_err(|e| e.to_string())?;
            for entry in fs::read_dir(&files).map_err(|e| e.to_string())?.filter_map(Result::ok) {
                // A file already there (a folder of the same name the person made) is left as it is.
                if entry.file_type().is_ok_and(|t| t.is_file()) && !target.join(entry.file_name()).exists() {
                    let bytes = fs::read(entry.path()).map_err(|e| e.to_string())?;
                    if let Ok(mut f) = fs::OpenOptions::new().write(true).create_new(true).open(target.join(entry.file_name()))
                        && std::io::Write::write_all(&mut f, &bytes).is_err()
                    {
                        drop(f);
                        let _ = fs::remove_file(target.join(entry.file_name()));
                    }
                }
            }
            if made_stem != stem {
                let from = files_folder_name(&stem).replace(' ', "%20");
                let to = files_folder_name(made_stem).replace(' ', "%20");
                let fixed = fs::read_to_string(folder.join(&name)).map_err(|e| e.to_string())?.replace(&format!("]({from}/"), &format!("]({to}/"));
                mobius_save::whole(folder.join(&name), fixed).map_err(|e| e.to_string())?;
            }
        }
        Ok(json!({ "path": path, "saved": format!("{EXPORTS}/{name}"), "name": name }))
    }

    /// A file made from a page, put in the workspace's Exports under a name nothing there has.
    pub fn put_in_exports(&self, title: &str, ext: &str, bytes: &[u8]) -> Res<Value> {
        let folder = self.workspace.join(EXPORTS);
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let name = write_fresh(&folder, &file_name_for(title), ext, bytes)?;
        Ok(json!({ "saved": format!("{EXPORTS}/{name}"), "name": name }))
    }

    /// The bytes of one of a page's own files, by the link written in the page; none for anything outside its folder.
    fn asset_bytes(&self, path: &str, reference: &str) -> Option<Vec<u8>> {
        let file = self.asset_file(path, reference)?;
        (fs::metadata(&file).ok()?.len() <= MAX_ATTACHMENT as u64).then(|| fs::read(file).ok()).flatten()
    }

    /// Where one of a page's own files is (`<page> files/<leaf>`, as the page links it): never outside that folder,
    /// never a link to elsewhere. A clip on a slide plays from here.
    pub fn asset_file(&self, path: &str, reference: &str) -> Option<PathBuf> {
        let folder = self.files_folder(path)?;
        let dir = folder.file_name().and_then(|f| f.to_str())?.to_owned();
        let decoded = unescape(reference)?;
        let leaf = decoded.strip_prefix(&format!("{dir}/"))?;
        if leaf.is_empty() || leaf.starts_with('.') || leaf.contains(['/', '\\', ':']) || leaf.contains("..") {
            return None;
        }
        let file = folder.join(leaf);
        (file.is_file() && !fs::symlink_metadata(&file).is_ok_and(|m| m.file_type().is_symlink())).then_some(file)
    }

    /// A Word file (base64) made into a new page of `notebook`, named after the file, its pictures put in the page's
    /// files folder. The page is new; nothing is replaced.
    pub fn import_docx(&self, notebook: &str, name: &str, base64: &str) -> Res<Value> {
        if base64.len() > crate::docx::MAX_DOCX / 3 * 4 + 4 {
            return Err("that Word file is too big (50 MB at most)".into());
        }
        let bytes = from_base64(base64).ok_or("that file could not be read")?;
        let leaf = name.rsplit(['/', '\\']).next().unwrap_or("");
        let stem = leaf.strip_suffix(".docx").or_else(|| leaf.strip_suffix(".DOCX")).unwrap_or(leaf);
        let title = if stem.trim().is_empty() { "Untitled".to_owned() } else { stem.trim().to_owned() };
        if !notebook_ok(notebook) {
            return Err("that notebook is not there".into());
        }
        self.ensure()?;
        if !self.root.join(notebook).is_dir() {
            fs::create_dir_all(self.root.join(notebook)).map_err(|e| e.to_string())?;
        }
        // The page is written whole, its words and pictures read from the Word file before it exists.
        let word_comments = std::cell::RefCell::new(Vec::new());
        let made = self.create_page_with(notebook, &title, &|path, _| {
            let folder = self.files_folder(path).ok_or("that is not a page")?;
            let dir = folder.file_name().and_then(|f| f.to_str()).unwrap_or_default().to_owned();
            let read = crate::docx::docx_to_markdown(&bytes, &dir)?;
            if !read.pictures.is_empty() {
                fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
                for (picture, data) in &read.pictures {
                    mobius_save::whole(folder.join(picture), data).map_err(|e| e.to_string())?;
                }
            }
            *word_comments.borrow_mut() = read.comments.clone();
            // The file's own look is kept beside the page, for when it goes back to Word.
            if let Some(look) = crate::docx::keep_look(&bytes) {
                fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
                mobius_save::whole(folder.join(WORD_LOOK), look).map_err(|e| e.to_string())?;
            }
            // The page's title is its first heading: a Word file that starts with none gets its file name.
            let starts_titled = read.markdown.lines().find(|l| !l.trim().is_empty() && !is_comment_line(l)).is_some_and(|l| l.starts_with("# "));
            Ok(if starts_titled { read.markdown } else { format!("# {title}\n\n{}", read.markdown) })
        })?;
        let path = made["path"].as_str().ok_or("the page could not be made")?.to_owned();
        let content = made["content"].as_str().unwrap_or_default().to_owned();
        // Word's comments become the page's comments, each about the words it marked, signed by who wrote it there.
        let cut = |t: &str, n: usize| -> String { let mut out = String::new(); for c in t.chars() { if out.len() + c.len_utf8() > n { break; } out.push(c); } out };
        let list: Vec<Value> = word_comments.into_inner().iter().take(MAX_COMMENTS).enumerate().map(|(i, c)| {
            let mut one = json!({ "id": format!("w{}", i + 1), "quote": cut(&c.quote, 1000), "text": cut(&c.text, 4000), "by": if c.by.trim().is_empty() { "Word".to_owned() } else { cut(c.by.trim(), 40) }, "whenMs": c.when_ms, "resolved": c.resolved });
            // A reply in Word is a reply here, under the comment that started its thread.
            if let Some(root) = c.reply_to.filter(|r| *r < MAX_COMMENTS && *r != i) {
                one["replyTo"] = json!(format!("w{}", root + 1));
            }
            one
        }).collect();
        let brought = list.len();
        if brought > 0 {
            self.set_comments(&path, &Value::Array(list))?;
        }
        Ok(json!({ "path": path, "title": title_of(&content, &title), "comments": brought }))
    }

    /// A deck as a PowerPoint file in Exports. `deck` is the deck as the window draws it (pptx.rs says what it holds);
    /// its pictures are read from the deck's own files folder.
    pub fn export_pptx(&self, path: &str, deck: &str) -> Res<Value> {
        let (stem, bytes) = self.pptx_bytes(path, deck)?;
        let folder = self.exports()?;
        let name = write_fresh(&folder, &file_name_for(&stem), "pptx", &bytes)?;
        Ok(json!({ "path": path, "saved": format!("{EXPORTS}/{name}"), "name": name }))
    }

    /// The same as a file to hand on, its name and its bytes: nothing is left in Exports.
    pub fn powerpoint_copy(&self, path: &str, deck: &str) -> Res<(String, Vec<u8>)> {
        let (stem, bytes) = self.pptx_bytes(path, deck)?;
        Ok((format!("{}.pptx", file_name_for(&stem)), bytes))
    }

    fn pptx_bytes(&self, path: &str, deck: &str) -> Res<(String, Vec<u8>)> {
        let page = self.page(path)?;
        if !page.is_file() {
            return Err("that deck is not there".into());
        }
        if deck.len() > crate::pptx::MAX_PPTX {
            return Err("that deck is too big to save".into());
        }
        let deck: Value = serde_json::from_str(deck).map_err(|_| "that deck could not be read".to_owned())?;
        let stem = page.file_stem().and_then(|f| f.to_str()).unwrap_or("Deck").to_owned();
        // A picture PowerPoint can't show (a drawing, WebP) comes drawn by the window, by its link.
        let picture = |link: &str| deck["pictures"][link]["png"].as_str().and_then(from_base64).or_else(|| self.asset_bytes(path, link));
        Ok((stem, crate::pptx::deck_to_pptx(&deck, &picture)?))
    }

    /// A PowerPoint file (base64) made into a new deck of `notebook`, named after the file, its pictures put in the
    /// deck's files folder. Written whole, as a Word file is.
    pub fn import_pptx(&self, notebook: &str, name: &str, base64: &str) -> Res<Value> {
        if base64.len() > crate::pptx::MAX_PPTX / 3 * 4 + 4 {
            return Err("that PowerPoint file is too big (100 MB at most)".into());
        }
        let bytes = from_base64(base64).ok_or("that file could not be read")?;
        let leaf = name.rsplit(['/', '\\']).next().unwrap_or("");
        let stem = leaf.rsplit_once('.').filter(|(_, ext)| ext.eq_ignore_ascii_case("pptx")).map_or(leaf, |(s, _)| s);
        let title = if stem.trim().is_empty() { "Untitled".to_owned() } else { stem.trim().to_owned() };
        if !notebook_ok(notebook) {
            return Err("that folder is not there".into());
        }
        self.ensure()?;
        if !self.root.join(notebook).is_dir() {
            fs::create_dir_all(self.root.join(notebook)).map_err(|e| e.to_string())?;
        }
        let read = crate::pptx::pptx_to_deck(&bytes)?;
        let made = self.create_page_with(notebook, &title, &|path, _| {
            let folder = self.files_folder(path).ok_or("that is not a deck")?;
            let dir = folder.file_name().and_then(|f| f.to_str()).unwrap_or_default().to_owned();
            if !read.pictures.is_empty() {
                fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
                for (picture, data) in &read.pictures {
                    mobius_save::whole(folder.join(picture), data).map_err(|e| e.to_string())?;
                }
            }
            Ok(read.markdown(&dir))
        })?;
        let path = made["path"].as_str().ok_or("the deck could not be made")?.to_owned();
        Ok(json!({ "path": path, "title": title, "slides": read.slides.len() }))
    }

    /// Copies made from these pages go in another workspace's `Exports` folder.
    pub fn exporting_to(mut self, workspace: &Path) -> Notes {
        self.exports_in = Some(workspace.to_path_buf());
        self
    }

    /// The workspace's `Exports` folder, made if needed (refused if it is a link).
    pub fn exports(&self) -> Res<PathBuf> {
        let folder = self.exports_in.as_ref().unwrap_or(&self.workspace).join(EXPORTS);
        if fs::symlink_metadata(&folder).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("the Exports folder is a link".into());
        }
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        Ok(folder)
    }

    /// A sound made from a page (Music's song rendered by the window), saved in `Exports` as WAV under a name not yet
    /// taken there. `base64` is the file; at most `MAX_SOUND_EXPORT` bytes.
    pub fn save_sound_export(&self, path: &str, name: &str, base64: &str) -> Res<Value> {
        if base64.len() > MAX_SOUND_EXPORT / 3 * 4 + 8 {
            return Err("that sound is too big to save".into());
        }
        self.save_sound_bytes(path, name, &crate::photos::base64_decode(base64)?)
    }

    /// A WAV (or, from Music's engine, FLAC or MP3; or a MIDI file) for a page saved in `Exports` under a name not yet taken
    /// there: one the window sent, or one Music's own engine rendered here (which has no size limit of the window's).
    pub fn save_sound_bytes(&self, path: &str, name: &str, bytes: &[u8]) -> Res<Value> {
        if !self.page(path)?.is_file() {
            return Err("that page is not there".into());
        }
        let name = file_name_for(name);
        // A FLAC or MP3 export (Music's engine) is kept as it is; everything else is WAV. An MP3 starts on a frame's
        // sync word, as Mobius's encoder writes no tag before it.
        let ext = if bytes.len() >= 4 && &bytes[..4] == b"fLaC" {
            "flac"
        } else if bytes.len() >= 14 && &bytes[..4] == b"MThd" {
            // A Standard MIDI File (Music's Export Song as MIDI File).
            "mid"
        } else if bytes.len() >= 4 && bytes[0] == 0xFF && bytes[1] & 0xE0 == 0xE0 {
            "mp3"
        } else if bytes.len() >= 4 && &bytes[..4] == b"OggS" {
            "ogg"
        } else {
            "wav"
        };
        let stem = match name.rsplit_once('.') {
            Some((stem, e)) if e.eq_ignore_ascii_case(ext) => stem.trim_end().to_owned(),
            Some(_) => {
                return Err(match ext {
                    "flac" => "a FLAC sound is saved as .flac".into(),
                    "mp3" => "an MP3 sound is saved as .mp3".into(),
                    "mid" => "a MIDI file is saved as .mid".into(),
                    "ogg" => "an Ogg sound is saved as .ogg".into(),
                    _ => "a sound is saved as WAV".into(),
                })
            }
            None => name.clone(),
        };
        if ext == "wav" && (bytes.len() < 12 || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WAVE") {
            return Err("that is not a WAV file".into());
        }
        let stem = if stem.is_empty() { "Untitled".to_owned() } else { stem };
        let name = write_fresh(&self.exports()?, &stem, ext, bytes)?;
        Ok(json!({ "path": path, "saved": format!("{EXPORTS}/{name}"), "name": name }))
    }
}

impl Notes {
    /// The devices folder, made if it is not there yet; refused when it is a link.
    fn devices_dir(&self) -> Res<PathBuf> {
        if !self.keeps_devices {
            return Err("this keeps no devices".into());
        }
        let folder = self.root.join(DEVICES);
        if fs::symlink_metadata(&folder).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("the Devices folder is a link".into());
        }
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        Ok(folder)
    }

    /// Music's saved Workbench devices, newest first: each file's name and what it holds (read as JSON; the window
    /// checks it is a device it can play). A file that is not JSON is listed with an `error`.
    pub fn devices(&self) -> Res<Value> {
        let folder = self.devices_dir()?;
        let mut rows = Vec::new();
        for entry in fs::read_dir(&folder).map_err(|e| e.to_string())?.filter_map(Result::ok).take(MAX_DEVICES) {
            let file = entry.file_name().to_string_lossy().into_owned();
            if !entry.file_type().is_ok_and(|t| t.is_file()) || file.starts_with('.') || !file.ends_with(".json") {
                continue;
            }
            let text = if entry.metadata().is_ok_and(|m| m.len() <= MAX_DEVICE as u64) { fs::read_to_string(entry.path()).unwrap_or_default() } else { String::new() };
            let mut row = json!({ "file": file, "modified": modified_ms(&entry.path()) });
            match serde_json::from_str::<Value>(&text) {
                Ok(v) if v.is_object() => row["device"] = v,
                _ => row["error"] = json!("not a device file"),
            }
            rows.push(row);
        }
        rows.sort_by(|a, b| b["modified"].as_u64().cmp(&a["modified"].as_u64()).then(a["file"].as_str().cmp(&b["file"].as_str())));
        Ok(Value::Array(rows))
    }

    /// Keeps a device (its JSON text) in Devices under its name, or its name with a number when that is taken.
    pub fn save_device(&self, text: &str) -> Res<Value> {
        if text.len() > MAX_DEVICE {
            return Err("that device is too big to keep".into());
        }
        let v: Value = serde_json::from_str(text).map_err(|_| "that is not a device".to_owned())?;
        let name = v.get("name").and_then(Value::as_str).filter(|n| !n.trim().is_empty()).ok_or("a device needs a name")?;
        let pretty = serde_json::to_string_pretty(&v).map_err(|e| e.to_string())? + "\n";
        let file = write_fresh(&self.devices_dir()?, &file_name_for(name), "json", pretty.as_bytes())?;
        Ok(json!({ "file": file, "saved": format!("{DEVICES}/{file}") }))
    }

    /// Takes a device out of Devices, by its file's name.
    pub fn remove_device(&self, file: &str) -> Res<Value> {
        if file != file_name_for(file) || !file.ends_with(".json") || file.starts_with('.') {
            return Err("that is not a device file".into());
        }
        let path = self.devices_dir()?.join(file);
        if !path.is_file() {
            return Err("that device is not there".into());
        }
        fs::remove_file(path).map_err(|e| e.to_string())?;
        Ok(json!({ "ok": true }))
    }
}

/// Write `bytes` as `<stem>.<ext>` in `folder`, or `<stem> 2.<ext>` and so on: never over a file already there.
pub(crate) fn write_fresh(folder: &Path, stem: &str, ext: &str, bytes: &[u8]) -> Res<String> {
    let mut n = 1;
    loop {
        let candidate = if n < 2 { format!("{stem}.{ext}") } else { format!("{stem} {n}.{ext}") };
        match fs::OpenOptions::new().write(true).create_new(true).open(folder.join(&candidate)) {
            Ok(mut f) => {
                if let Err(e) = std::io::Write::write_all(&mut f, bytes) {
                    drop(f);
                    let _ = fs::remove_file(folder.join(&candidate));
                    return Err(e.to_string());
                }
                return Ok(candidate);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && n < 1000 => n += 1,
            Err(e) => return Err(e.to_string()),
        }
    }
}

pub(crate) const VERSIONS: &str = ".versions";
const COMMENTS: &str = ".comments";
/// Music's saved Workbench devices, beside the songs' folders (docs/reference/workbench-plan.md).
pub const DEVICES: &str = "Devices";
const MAX_DEVICES: usize = 500;
const MAX_DEVICE: usize = 256 * 1024;
/// Where exported copies go, in the workspace, so Files shows them.
pub const EXPORTS: &str = "Exports";
/// The largest sound saved from the window: a few minutes of CD-quality stereo WAV.
pub const MAX_SOUND_EXPORT: usize = 64 * 1024 * 1024;
const MAX_COMMENTS: usize = 500;
/// Typing saves every moment; a version is kept at most this often.
const KEEP_EVERY_MS: u64 = 5 * 60 * 1000;
const MAX_KEPT: usize = 50;
const MAX_VERSIONS: usize = 30;
const NAMES: &str = "names.json";
const MAX_NAMED: usize = 200;
const MAX_VERSION_NAME: usize = 120;
pub const MAX_ATTACHMENT: usize = 20 * 1024 * 1024;

/// A link's `%XX` escapes written out (`%20` is a space); `None` if they do not make UTF-8 text.
fn unescape(link: &str) -> Option<String> {
    let bytes = link.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(hex) = link.get(i + 1..i + 3)
            && let Ok(b) = u8::from_str_radix(hex, 16)
        {
            out.push(b);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// `Battery` keeps its files in `Battery files`.
/// In a page's files folder: the look of the Word file the page came from (docx.rs `keep_look`).
pub const WORD_LOOK: &str = "Word look.zip";

pub fn files_folder_name(page_stem: &str) -> String {
    format!("{page_stem} files")
}

/// The times of a page's kept versions, oldest first.
fn kept_times(folder: &Path, ext: &str) -> Vec<u64> {
    let dot = format!(".{ext}");
    let mut times: Vec<u64> = fs::read_dir(folder).into_iter().flatten().filter_map(Result::ok).filter_map(|e| e.file_name().to_str()?.strip_suffix(dot.as_str())?.parse().ok()).collect();
    times.sort_unstable();
    times
}

fn image_type(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub(crate) fn to_base64(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16) | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8) | u32::from(*chunk.get(2).unwrap_or(&0));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(char::from(B64[((n >> (18 - 6 * i)) & 63) as usize]));
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// Plain or `data:…;base64,` text back to bytes; `None` if it is not base64.
pub fn from_base64(text: &str) -> Option<Vec<u8>> {
    let body = text.split_once(";base64,").map_or(text, |(_, b)| b);
    let mut out = Vec::with_capacity(body.len() / 4 * 3);
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in body.bytes().filter(|c| !c.is_ascii_whitespace()) {
        if c == b'=' {
            break;
        }
        let v = B64.iter().position(|&b| b == c)? as u32;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comments_that_cannot_be_read_are_kept_when_new_ones_are() {
        let dir = tempfile::tempdir().unwrap();
        let notes = Notes::new(dir.path().join("work"), dir.path().join("store"));
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Plan").unwrap()["path"].as_str().unwrap().to_owned();
        let one = json!([{ "id": "a", "quote": "", "text": "Blue?", "by": "you", "whenMs": 1, "resolved": false }]);
        notes.set_comments(&path, &one).unwrap();
        let file = notes.comments_file(&path).unwrap();
        fs::write(&file, "[{ half").unwrap();
        assert_eq!(notes.comments(&path).unwrap(), json!([]));
        notes.set_comments(&path, &one).unwrap();
        assert_eq!(notes.comments(&path).unwrap()[0]["text"], "Blue?");
        let kept: Vec<_> = fs::read_dir(file.parent().unwrap()).unwrap().flatten().map(|e| e.path()).filter(|p| p.to_string_lossy().contains(".unreadable-")).collect();
        assert_eq!(kept.len(), 1);
        assert_eq!(fs::read_to_string(&kept[0]).unwrap(), "[{ half");
    }

    #[test]
    fn a_documents_copies_say_its_citations_in_words_and_word_gets_a_bibliography() {
        let dir = std::env::temp_dir().join(format!("mobius-cited-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let papers = crate::papers::Papers::new(&dir.join("workspace"));
        crate::papers::tests::our_styles();
        let paper = papers.add(&json!({ "type": "article-journal", "title": "Building better batteries", "author": [{ "family": "Armand", "given": "M." }, { "family": "Tarascon", "given": "J.-M." }], "issued": { "date-parts": [[2008]] }, "container-title": "Nature", "volume": "451" })).unwrap();
        let key = paper["id"].as_str().unwrap();
        let text = format!("# Cells\n\nThey age [@{key}].\n\n## References\n\n<!-- references: apa -->\n");
        let docs = Notes::in_folder(dir.join("workspace"), dir.join("checkpoints"), "docs");
        docs.create_notebook("Work").unwrap();
        let path = docs.create_page("Work", "Cells").unwrap()["path"].as_str().unwrap().to_owned();
        docs.save(&path, &text, None).unwrap();
        let word = docs.word_bytes(&path, &text, "Cells", None, &[]).unwrap();
        let back = crate::docx::docx_to_markdown(&word, "files").unwrap().markdown;
        assert!(back.contains("They age (Armand & Tarascon, 2008).") && back.contains("*Nature*") && !back.contains("[@"), "{back}");
        let mut doc = String::new();
        std::io::Read::read_to_string(&mut zip::ZipArchive::new(std::io::Cursor::new(word)).unwrap().by_name("word/document.xml").unwrap(), &mut doc).unwrap();
        assert_eq!(doc.matches("w:val=\"Bibliography\"").count(), 1, "{doc}");
        // The document itself keeps the citation; so do pages that are not Docs'.
        assert!(docs.read(&path).unwrap()["content"].as_str().unwrap().contains(&format!("[@{key}]")));
        let notes = Notes::in_folder(dir.join("workspace"), dir.join("checkpoints"), "notes");
        assert_eq!(notes.cited(&text, "").unwrap(), text);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn pdfs_are_kept_as_bytes_listed_by_name_and_saved_only_over_what_was_read() {
        let dir = std::env::temp_dir().join(format!("mobius-pdf-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let pdfs = Notes::in_folder(dir.join("workspace"), dir.join("checkpoints"), "pdf").of_files("pdf", pdf_starter).without_kept_versions().with_files();
        pdfs.create_notebook("Papers").unwrap();
        // A new one is a blank page whose cross-reference table points at each object.
        let made = pdfs.create_page("Papers", "Lease").unwrap();
        let path = made["path"].as_str().unwrap().to_owned();
        assert_eq!(path, "Papers/Lease.pdf");
        let text = fs::read_to_string(dir.join("workspace/pdf").join(&path)).unwrap();
        let xref: usize = text.lines().rev().nth(1).unwrap().parse().unwrap();
        assert!(text[xref..].starts_with("xref"));
        for line in text[xref..].lines().skip(3).take(4) {
            let at: usize = line[..10].parse().unwrap();
            assert!(text[at..].split_whitespace().nth(1) == Some("0"), "{line}");
        }
        // Brought in: the bytes as they were, under a free name.
        let brought = pdfs.add_bytes("Papers", "Lease.PDF", &[0x25, 0x50, 0x44, 0x46, 0xff, 0x00]).unwrap();
        assert_eq!(brought["path"], "Papers/Lease 2.pdf");
        let read = pdfs.read_bytes("Papers/Lease 2.pdf").unwrap();
        assert_eq!(from_base64(read["base64"].as_str().unwrap()).unwrap(), vec![0x25, 0x50, 0x44, 0x46, 0xff, 0x00]);
        // Listed by name without reading them as text; read as text, empty.
        let list = pdfs.list().unwrap();
        assert_eq!(list[0]["pages"].as_array().unwrap().len(), 2);
        assert_eq!(pdfs.read(&path).unwrap()["content"], "");
        // Saved over what was read; refused when it changed since.
        let base = read["modified"].as_u64();
        std::thread::sleep(std::time::Duration::from_millis(20));
        let saved = pdfs.save_bytes("Papers/Lease 2.pdf", b"%PDF-1.7 again", base).unwrap();
        assert!(pdfs.save_bytes("Papers/Lease 2.pdf", b"%PDF-1.7 late", base).unwrap_err().contains("changed elsewhere"));
        assert!(pdfs.save_bytes("Papers/Lease 2.pdf", b"%PDF-1.7 late", saved["modified"].as_u64()).is_ok());
        assert!(pdfs.read_bytes("../x.pdf").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_new_scene_is_a_cube_a_light_and_a_camera() {
        let scene: serde_json::Value = serde_json::from_str(&scene_starter("Untitled scene")).unwrap();
        let kinds: Vec<&str> = scene["objects"].as_array().unwrap().iter().map(|o| o["kind"].as_str().unwrap()).collect();
        assert_eq!(kinds, ["cube", "light", "camera"]);
        assert_eq!(scene["camera"], "camera");
    }

    #[test]
    fn a_new_money_book_is_one_account_and_broad_categories() {
        let book: serde_json::Value = serde_json::from_str(&money_starter("Household")).unwrap();
        assert_eq!(book["accounts"][0]["name"], "Everyday account");
        assert!(book["categories"].as_array().unwrap().iter().any(|c| c["transfer"] == true));
        assert_eq!(book["rules"], serde_json::json!([]));
    }

    #[test]
    fn a_book_keeps_its_years_beside_it() {
        let dir = std::env::temp_dir().join(format!("mobius-money-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let notes = Notes::in_folder(dir.join("workspace"), dir.join("checkpoints"), "money").of_files("json", money_starter).with_files();
        notes.create_notebook("Home").unwrap();
        let made = notes.create_page("Home", "Household").unwrap();
        let path = made["path"].as_str().unwrap().to_owned();
        assert!(notes.texts_beside(&path, "csv").unwrap().is_empty());
        notes.put_text_beside(&path, "2026.csv", "id,date\n").unwrap();
        notes.put_text_beside(&path, "2025.csv", "old").unwrap();
        notes.put_text_beside(&path, "2026.csv", "id,date\nt1,2026-01-02\n").unwrap();
        assert_eq!(notes.texts_beside(&path, "csv").unwrap(), vec![("2025".to_owned(), "old".to_owned()), ("2026".to_owned(), "id,date\nt1,2026-01-02\n".to_owned())]);
        assert!(notes.put_text_beside(&path, "../x.csv", "no").is_err());
        assert!(notes.put_text_beside(&path, ".hidden.csv", "no").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_typeface_exports_a_font_and_a_ufo_folder_beside_it() {
        let dir = std::env::temp_dir().join(format!("mobius-type-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let notes = Notes::in_folder(dir.join("workspace"), dir.join("checkpoints"), "type").of_files("json", type_starter).with_files();
        notes.create_notebook("Mine").unwrap();
        let made = notes.create_page("Mine", "Harbour").unwrap();
        let path = made["path"].as_str().unwrap().to_owned();
        let face: serde_json::Value = serde_json::from_str(&fs::read_to_string(notes.page(&path).unwrap()).unwrap()).unwrap();
        assert_eq!(face["unitsPerEm"], 1000);
        notes.put_bytes_beside(&path, "Harbour.ttf", &[0, 1, 0, 0]).unwrap();
        let files = |names: &[&str]| names.iter().map(|n| ((*n).to_owned(), format!("<{n}>"))).collect::<Vec<_>>();
        notes.put_folder_beside(&path, "Harbour.ufo", &files(&["metainfo.plist", "glyphs/A_.glif", "glyphs/old.glif"])).unwrap();
        notes.put_folder_beside(&path, "Harbour.ufo", &files(&["metainfo.plist", "glyphs/A_.glif"])).unwrap();
        let beside = notes.files_folder(&path).unwrap();
        assert_eq!(fs::read(beside.join("Harbour.ttf")).unwrap(), vec![0, 1, 0, 0]);
        assert_eq!(fs::read_to_string(beside.join("Harbour.ufo/glyphs/A_.glif")).unwrap(), "<glyphs/A_.glif>");
        assert!(!beside.join("Harbour.ufo/glyphs/old.glif").exists(), "the old folder is replaced whole");
        assert!(notes.put_folder_beside(&path, "Harbour.ufo", &files(&["../escape.txt"])).is_err());
        assert!(notes.put_folder_beside(&path, "../Harbour.ufo", &files(&["a.txt"])).is_err());
        assert!(notes.put_folder_beside(&path, "Harbour.ufo", &files(&["glyphs/.hidden"])).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_new_home_is_one_room_with_a_door_and_a_window() {
        let home: serde_json::Value = serde_json::from_str(&rooms_starter("Untitled home")).unwrap();
        assert_eq!(home["walls"].as_array().unwrap().len(), 4);
        let kinds: Vec<&str> = home["openings"].as_array().unwrap().iter().map(|o| o["kind"].as_str().unwrap()).collect();
        assert_eq!(kinds, ["door", "window"]);
        assert_eq!(home["rooms"][0]["name"], "Living room");
    }

    #[test]
    fn a_new_notebook_is_a_heading_and_an_empty_python_cell() {
        let nb: serde_json::Value = serde_json::from_str(&notebook_starter("Sales \"2026\"")).unwrap();
        assert_eq!(nb["cells"][0]["source"][0], "# Sales \"2026\"");
        assert_eq!(nb["cells"][1]["cell_type"], "code");
        assert_eq!(nb["metadata"]["kernelspec"]["name"], "python3");
        assert_eq!(nb["nbformat"], 4);
    }
    use tempfile::TempDir;

    fn setup() -> (TempDir, Notes) {
        let dir = TempDir::new().unwrap();
        let notes = Notes::new(dir.path().join("work"), dir.path().join("store"));
        (dir, notes)
    }

    #[test]
    fn music_keeps_devices_beside_its_songs_and_leaves_them_out_of_the_list() {
        let dir = TempDir::new().unwrap();
        let songs = Notes::in_folder(dir.path().join("w"), dir.path().join("c"), "studio").of_files("json", song_starter).with_devices();
        let made = songs.save_device(r#"{"name":"Tape: Delay","for":"notes","parts":[],"cables":[],"controls":[]}"#).unwrap();
        assert_eq!(made["file"], "Tape Delay.json");
        // The same name again is kept beside it, never over it.
        assert_eq!(songs.save_device(r#"{"name":"Tape: Delay"}"#).unwrap()["file"], "Tape Delay 2.json");
        std::fs::write(dir.path().join("w/studio/Devices/broken.json"), "not json").unwrap();
        let list = songs.devices().unwrap();
        let files: Vec<&str> = list.as_array().unwrap().iter().map(|r| r["file"].as_str().unwrap()).collect();
        assert_eq!(files.len(), 3);
        assert!(list.as_array().unwrap().iter().any(|r| r["device"]["for"] == "notes"));
        assert!(list.as_array().unwrap().iter().any(|r| r["file"] == "broken.json" && r["error"].is_string()));
        // Devices is not a folder of songs.
        songs.create_notebook("Songs").unwrap();
        songs.create_page("Songs", "One").unwrap();
        let names: Vec<String> = songs.list().unwrap().as_array().unwrap().iter().map(|n| n["name"].as_str().unwrap().to_owned()).collect();
        assert_eq!(names, vec!["Songs"]);
        songs.remove_device("Tape Delay 2.json").unwrap();
        assert!(songs.remove_device("../x.json").is_err());
        assert!(songs.save_device("{}").is_err());
        assert_eq!(songs.devices().unwrap().as_array().unwrap().len(), 2);
    }

    #[test]
    fn tags_are_words_that_start_with_a_hash() {
        let page = "# Plan #intitle\n\nCall Sam #kestrel/p2 and #Supplier.\n## Heading\nSee page#part, \\#escaped, `#code` and #42.\n```\n#fenced\n```\n(#inbrackets) #supplier again #trail-\n";
        assert_eq!(tags_in(page), vec!["inbrackets", "intitle", "kestrel/p2", "Supplier", "trail"]);
        assert!(tags_in("# Only a title\n").is_empty());
    }

    #[test]
    fn the_preview_is_the_first_line_under_the_title_without_marks() {
        assert_eq!(preview_of("# Plan\n\n- [ ] Call **Sam** about [the packs](https://x.example)\n"), "Call Sam about the packs");
        // Front matter is the page's settings for other apps, not its words.
        assert_eq!(preview_of("---\ntitle: Plan\ntags: [a]\n---\n\n# Plan\n\nFirst line.\n"), "First line.");
        assert_eq!(preview_of("---\n\nAfter a rule.\n"), "After a rule.");
        // The comment Docs writes above a centred title or paragraph is not the page's words.
        assert_eq!(preview_of("<!-- align: center -->\n# Plan\n\n<!-- align: right -->\nAna Sousa\n"), "Ana Sousa");
        // Suggestions read as they would once taken.
        assert_eq!(preview_of("# Plan\n\nWe meet on {--Friday--}{++Monday++} at the hotel.\n"), "We meet on Monday at the hotel.");
        assert_eq!(preview_of("---\nkind: person\n---\n\n# Sam\n\nRuns supply.[^1] Since 2024.[^2]\n\n[^1]: Mail\n"), "Runs supply. Since 2024.");
        assert_eq!(preview_of("# Sam\n\n[^1]: Mail only\n"), "");
        assert_eq!(kind_of("---\nkind: Person\nfacts:\n  Role: x\n---\n\n# Sam\n").as_deref(), Some("person"));
        assert_eq!(kind_of("---\ntitle: Plan\n---\n# Plan\n"), None);
        assert_eq!(kind_of("# Plan\nkind: person\n"), None);
        assert_eq!(kind_of("---\nkind: \"two words\"\n---\n"), None);
        assert_eq!(preview_of("# Plan\n\n## Week one\n"), "Week one");
        assert_eq!(preview_of("# Plan\n\n1. First `step`\n"), "First step");
        assert_eq!(preview_of("# Plan\n"), "");
        assert_eq!(preview_of("# Battery\n\n![cell](Battery%20files/cell.png)\n\nThe ==cell== is ++cold++, a == b\n"), "The cell is cold, a == b");
        assert_eq!(preview_of("No title, just words\n"), "No title, just words");
    }

    #[test]
    fn the_list_gives_each_page_its_preview_and_tags() -> Result<(), String> {
        let (_dir, notes) = setup();
        notes.create_notebook("Work")?;
        notes.save("Work/Plan.md", "# Plan\n\nShip it #launch\n", None)?;
        let list = notes.list()?;
        let page = &list[0]["pages"][0];
        assert_eq!(page["preview"], "Ship it #launch");
        assert_eq!(page["tags"], json!(["launch"]));
        Ok(())
    }

    #[test]
    fn names_are_made_safe_on_every_system() {
        assert_eq!(file_name_for("Trip: Paris / Rome?"), "Trip Paris Rome");
        assert_eq!(file_name_for("  ..hidden.. "), "hidden");
        assert_eq!(file_name_for(""), "Untitled");
        assert_eq!(file_name_for("CON"), "Untitled CON");
        assert_eq!(file_name_for("a\u{0}b\nc"), "a b c");
        assert_eq!(file_name_for(&"x".repeat(300)).len(), MAX_NAME);
    }

    #[test]
    fn a_notebook_and_pages_are_real_folders_and_files() -> Result<(), String> {
        let (d, n) = setup();
        assert_eq!(n.create_notebook("Work")?["name"], "Work");
        assert_eq!(n.create_notebook("Work")?["name"], "Work 2");
        let page = n.create_page("Work", "Plans for May")?;
        assert_eq!(page["path"], "Work/Plans for May.md");
        assert_eq!(n.create_page("Work", "Plans for May")?["path"], "Work/Plans for May 2.md");
        assert_eq!(std::fs::read_to_string(d.path().join("work/notes/Work/Plans for May.md")).unwrap(), "# Plans for May\n\n");
        let list = n.list()?;
        assert_eq!(list[0]["name"], "Work");
        assert_eq!(list[0]["pages"].as_array().unwrap().len(), 2);
        assert_eq!(list[1]["name"], "Work 2");
        Ok(())
    }

    #[test]
    fn the_title_is_the_first_heading_or_the_file_name() {
        assert_eq!(title_of("intro\n# Real title\n# Second", "file"), "Real title");
        assert_eq!(title_of("no heading", "file"), "file");
        for looks in ["*Plan*", "***Plan***", "**Plan**", "_Plan_", "==Plan==", "<span style=\"color:#c00000\">*Plan*</span>", "*<span style=\"font-size:18pt\">Plan</span>*"] {
            assert_eq!(title_of(&format!("# {looks}"), "file"), "Plan", "{looks}");
        }
        for kept in ["snake_case_name", "**Plan** and **more**", "2 * 3 * 4", "__init__ and __all__"] {
            assert_eq!(title_of(&format!("# {kept}"), "file"), kept);
        }
        assert_eq!(title_of("#   \n", "file"), "file");
        assert_eq!(deck_title("### Q4\n## Results\n\n---\n\n## Next\n", "Untitled deck 2"), "Results");
        assert_eq!(deck_title("<!-- slide -->\n\n---\n\n## Next\n", "Untitled deck"), "Untitled deck");
        assert_eq!(deck_title("## Results\n", "Untitled thoughts"), "Untitled thoughts");
        assert_eq!(deck_title("## Results\n", "Board pack"), "Board pack");
        let (_d, n) = setup();
        n.create_notebook("A").unwrap();
        n.save("A/x.md", "# Groceries\n- milk", None).unwrap();
        assert_eq!(n.list().unwrap()[0]["pages"][0]["title"], "Groceries");
    }

    #[test]
    fn only_plain_pages_inside_notes_can_be_read_or_written() {
        let (d, n) = setup();
        n.create_notebook("A").unwrap();
        std::fs::write(d.path().join("work/secret.md"), "s").unwrap();
        for bad in ["../secret.md", "A/../../secret.md", "A/b/c.md", "A/x.txt", "x.md", "A/.md", "/A/x.md", "A\\x.md", ".git/x.md", "A/CON.md"] {
            assert!(n.read(bad).is_err(), "{bad}");
            assert!(n.save(bad, "x", None).is_err(), "{bad}");
            assert!(n.remove_page(bad).is_err(), "{bad}");
        }
        assert!(n.save("Nope/x.md", "x", None).unwrap_err().contains("notebook"));
        assert!(n.create_page("../A", "x").is_err());
        assert!(n.create_page("Missing", "x").is_err());
    }

    #[test]
    fn a_notebook_that_links_elsewhere_is_not_followed() {
        let (d, n) = setup();
        n.create_notebook("A").unwrap();
        let outside = d.path().join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("s.md"), "# private").unwrap();
        let link = d.path().join("work").join("notes").join("Linked");
        #[cfg(windows)]
        let linked = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(&outside).output().map(|o| o.status.success()).unwrap_or(false);
        #[cfg(not(windows))]
        let linked = std::os::unix::fs::symlink(&outside, &link).is_ok();
        // A junction needs no special rights on Windows, so failing to make one is a broken test, not a skip.
        assert!(linked || !cfg!(windows), "could not make the junction");
        if !linked {
            return;
        }
        assert!(n.read("Linked/s.md").is_err());
        assert!(n.save("Linked/new.md", "x", None).is_err());
        assert!(!outside.join("new.md").exists());
    }

    #[test]
    fn a_save_does_not_overwrite_a_change_made_elsewhere() {
        let (d, n) = setup();
        n.create_notebook("A").unwrap();
        let first = n.create_page("A", "P").unwrap();
        let base = first["modified"].as_u64();
        std::thread::sleep(std::time::Duration::from_millis(30));
        std::fs::write(d.path().join("work/notes/A/P.md"), "# P\nby the assistant").unwrap();
        assert_eq!(n.save("A/P.md", "# P\nby the person", base).unwrap_err(), "changed elsewhere");
        assert!(n.read("A/P.md").unwrap()["content"].as_str().unwrap().contains("assistant"));
        let now = n.read("A/P.md").unwrap()["modified"].as_u64();
        n.save("A/P.md", "# P\nby the person", now).unwrap();
        assert!(n.read("A/P.md").unwrap()["content"].as_str().unwrap().contains("person"));
        assert!(n.save("A/P.md", &"x".repeat(MAX_PAGE + 1), None).is_err());
    }

    #[test]
    fn a_deleted_page_can_be_brought_back_from_its_checkpoint() {
        if std::process::Command::new("git").arg("--version").output().is_err() {
            return;
        }
        let (d, n) = setup();
        n.create_notebook("A").unwrap();
        n.save("A/keep.md", "# Keep\nimportant", None).unwrap();
        assert_eq!(n.remove_page("A/keep.md").unwrap()["checkpoint"], true);
        assert!(n.read("A/keep.md").is_err());
        let ws = std::fs::canonicalize(d.path().join("work")).unwrap();
        let cp = Checkpoints::new(d.path().join("store"));
        let last = cp.list(&ws, 1).unwrap();
        cp.restore(&ws, &last[0].id).unwrap();
        assert!(n.read("A/keep.md").unwrap()["content"].as_str().unwrap().contains("important"));
    }

    #[test]
    fn search_needs_every_word_and_puts_title_matches_first() {
        let (_d, n) = setup();
        n.create_notebook("A").unwrap();
        n.save("A/one.md", "# Shopping\nbuy oat milk", None).unwrap();
        n.save("A/two.md", "# Milk recipes\npancakes", None).unwrap();
        n.save("A/three.md", "# Other\nnothing", None).unwrap();
        let hits = n.search("milk").unwrap();
        let paths: Vec<_> = hits.as_array().unwrap().iter().map(|h| h["path"].as_str().unwrap()).collect();
        assert_eq!(paths, ["A/two.md", "A/one.md"]);
        assert_eq!(hits[1]["line"], "buy oat milk");
        assert_eq!(n.search("oat milk").unwrap().as_array().unwrap().len(), 1);
        assert_eq!(n.search("   ").unwrap(), json!([]));
    }

    #[test]
    fn other_kinds_of_file_are_kept_the_same_way() {
        let dir = TempDir::new().unwrap();
        let designs = Notes::in_folder(dir.path().join("work"), dir.path().join("store"), "designs").of_files("json", design_starter);
        designs.create_notebook("Trip app").unwrap();
        let made = designs.create_page("Trip app", "Home").unwrap();
        assert_eq!(made["path"], "Trip app/Home.json");
        assert!(made["content"].as_str().unwrap().contains("\"frames\""));
        std::fs::write(dir.path().join("work/designs/Trip app/notes.md"), "# not a design").unwrap();
        let list = designs.list().unwrap();
        assert_eq!(list[0]["pages"].as_array().unwrap().len(), 1);
        assert_eq!(list[0]["pages"][0]["title"], "Home");
        assert!(designs.read("Trip app/notes.md").is_err());
    }

    #[test]
    fn a_design_may_be_bigger_than_a_page_of_writing() {
        let dir = TempDir::new().unwrap();
        let designs = Notes::in_folder(dir.path().join("work"), dir.path().join("store"), "designs").of_files("json", design_starter);
        designs.create_notebook("App").unwrap();
        let path = designs.create_page("App", "Big").unwrap()["path"].as_str().unwrap().to_owned();
        let big = format!("{{\"pad\":\"{}\"}}", "x".repeat(MAX_PAGE * 3));
        designs.save(&path, &big, None).unwrap();
        assert_eq!(designs.read(&path).unwrap()["content"].as_str().unwrap().len(), big.len());
        assert!(designs.save(&path, &"x".repeat(MAX_FILE + 1), None).is_err());
    }

    #[test]
    fn designs_keep_versions_and_a_named_one_is_kept_for_good() {
        let dir = TempDir::new().unwrap();
        let designs = Notes::in_folder(dir.path().join("work"), dir.path().join("store"), "designs").of_files("json", design_starter).with_versions();
        designs.create_notebook("App").unwrap();
        let path = designs.create_page("App", "Home").unwrap()["path"].as_str().unwrap().to_owned();
        designs.save(&path, "{\"v\":1}", None).unwrap();
        let named = designs.name_version(&path, "  Before the redesign ", None).unwrap();
        assert_eq!(named["name"], "Before the redesign");
        designs.save(&path, "{\"v\":2}", None).unwrap();
        let v = designs.versions(&path).unwrap();
        let v = v.as_array().unwrap();
        assert_eq!(v[0]["name"], "Before the redesign");
        assert_eq!(v[0]["content"], "{\"v\":1}");
        // The kept files are JSON, and names live beside them, never listed as a design.
        let folder = dir.path().join("work/designs/.versions/App/Home");
        assert!(folder.join("names.json").exists());
        assert!(std::fs::read_dir(&folder).unwrap().filter_map(Result::ok).any(|e| e.file_name().to_string_lossy().ends_with(".json") && e.file_name() != "names.json"));
        assert_eq!(designs.list().unwrap()[0]["pages"].as_array().unwrap().len(), 1);
        // An unnamed version is named, and a name taken off again.
        let when = v[0]["whenMs"].as_u64().unwrap();
        designs.name_version(&path, "", Some(when)).unwrap();
        assert!(designs.versions(&path).unwrap().as_array().unwrap().iter().all(|x| x.get("name").is_none()));
        assert!(designs.name_version(&path, "x", Some(1)).is_err());
        assert!(designs.name_version(&path, " ", None).is_err());
    }

    #[test]
    fn the_text_not_chosen_is_kept_whatever_was_kept_a_moment_before() {
        let dir = tempfile::tempdir().unwrap();
        let notes = Notes::new(dir.path().join("w"), dir.path().join("c"));
        notes.create_notebook("Work").unwrap();
        let made = notes.create_page("Work", "Plan").unwrap();
        let path = made["path"].as_str().unwrap().to_owned();
        notes.save(&path, "# Plan\none\n", None).unwrap();
        notes.save(&path, "# Plan\ntwo\n", None).unwrap();
        let asked = notes.keep_text(&path, "# Plan\nmi\n", None).unwrap();
        // Typed on while the question stands: it takes the place of the one kept for it.
        notes.keep_text(&path, "# Plan\nmine\n", asked["whenMs"].as_u64()).unwrap();
        notes.keep_text(&path, "# Plan\ntheirs\n", None).unwrap();
        let texts: Vec<String> = notes.versions(&path).unwrap().as_array().unwrap().iter().map(|v| v["content"].as_str().unwrap().to_owned()).collect();
        assert_eq!(texts[..2], ["# Plan\ntheirs\n", "# Plan\nmine\n"]);
        assert!(notes.keep_text("Work/Gone.md", "x", None).is_err());
    }

    #[test]
    fn a_save_keeps_what_the_page_held_before_and_versions_list_it_newest_first() {
        let (_d, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let page = notes.create_page("Work", "Plan").unwrap();
        let path = page["path"].as_str().unwrap();
        notes.save(path, "# Plan\n\nfirst\n", None).unwrap();
        // Typing straight after does not keep another version: one at most every few minutes.
        notes.save(path, "# Plan\n\nsecond\n", None).unwrap();
        let v = notes.versions(path).unwrap();
        let v = v.as_array().unwrap();
        assert_eq!(v.len(), 1);
        assert_eq!(v[0]["content"], "# Plan\n\n");
        assert_eq!(v[0]["source"], "kept");
        // An older kept version shows after it; one the same as the page now is left out.
        let folder = notes.versions_folder(path).unwrap();
        fs::write(folder.join("1000.md"), "# Plan\n\nsecond\n").unwrap();
        fs::write(folder.join("500.md"), "# Plan\n\nzero\n").unwrap();
        let v = notes.versions(path).unwrap();
        let texts: Vec<&str> = v.as_array().unwrap().iter().map(|x| x["content"].as_str().unwrap()).collect();
        assert_eq!(texts, vec!["# Plan\n\n", "# Plan\n\nzero\n"]);
        // The versions folder is not a notebook.
        let list = notes.list().unwrap();
        assert_eq!(list.as_array().unwrap().len(), 1);
    }

    #[test]
    fn search_never_matches_a_locked_page_by_its_sealed_words() {
        let (_d, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Diary").unwrap()["path"].as_str().unwrap().to_owned();
        notes.save(&path, "# Diary\n\n<!-- mobius-locked: {\"v\":1,\"data\":\"QmFzZTY0c2VjcmV0\"} -->\n", None).unwrap();
        assert_eq!(notes.search("QmFzZTY0").unwrap(), json!([]));
        assert_eq!(notes.search("mobius-locked").unwrap(), json!([]));
        let hits = notes.search("diary").unwrap();
        assert_eq!(hits[0]["path"], json!(path));
        assert_eq!(hits[0]["line"], "# Diary");
    }

    #[test]
    fn locking_a_page_takes_its_earlier_versions_away_and_keeps_none_while_locked() {
        let (_d, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Diary").unwrap()["path"].as_str().unwrap().to_owned();
        notes.save(&path, "# Diary\n\nsecret words\n", None).unwrap();
        assert_eq!(notes.versions(&path).unwrap().as_array().unwrap().len(), 1);
        let sealed = "# Diary\n\n<!-- mobius-locked: {\"v\":1,\"data\":\"abc\"} -->\n";
        notes.save(&path, sealed, None).unwrap();
        assert!(!notes.versions_folder(&path).unwrap().exists());
        assert_eq!(notes.versions(&path).unwrap().as_array().unwrap().len(), 0);
        notes.save(&path, &sealed.replace("abc", "abd"), None).unwrap();
        assert!(!notes.versions_folder(&path).unwrap().exists());
        assert_eq!(preview_of(sealed), "Locked");
    }

    #[test]
    fn a_file_added_to_a_page_sits_beside_it_and_is_given_back_only_from_there() {
        let (_d, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Battery").unwrap()["path"].as_str().unwrap().to_owned();
        let png = to_base64(b"\x89PNG fake");
        let first = notes.attach(&path, "../../photo one.PNG", &png).unwrap();
        assert_eq!(first["ref"], "Battery%20files/photo%20one.png");
        assert_eq!(first["image"], true);
        let again = notes.attach(&path, "photo one.png", &format!("data:image/png;base64,{png}")).unwrap();
        assert_eq!(again["ref"], "Battery%20files/photo%20one%202.png");
        let shown = notes.asset(&path, "Battery%20files/photo%20one.png").unwrap();
        assert_eq!(notes.asset(&path, "Battery files/photo%20%6Fne.png").unwrap()["dataUrl"], shown["dataUrl"]);
        assert!(notes.asset(&path, "Battery%20files/%2E%2E%2FBattery.md").is_err());
        assert_eq!(shown["dataUrl"], format!("data:image/png;base64,{png}"));
        for bad in ["Battery files/../Battery.md", "../notes/x.png", "/etc/passwd", "C:/x.png", "Battery files/sub/x.png", "Other files/x.png", "Battery files/.hidden"] {
            assert!(notes.asset(&path, bad).is_err(), "{bad} should be refused");
        }
        assert!(notes.attach("../x.md", "a.png", &png).is_err());
        assert!(notes.attach(&path, "big.bin", &"A".repeat(MAX_ATTACHMENT / 3 * 4 + 8)).is_err());
        // The list still has one page, and deleting the page takes its files with it.
        assert_eq!(notes.list().unwrap()[0]["pages"].as_array().unwrap().len(), 1);
        notes.remove_page(&path).unwrap();
        assert!(!notes.root.join("Work/Battery files").exists());
    }

    #[test]
    fn a_deck_takes_pictures_beside_it_and_they_go_when_it_is_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let plain = Notes::in_folder(dir.path().join("workspace"), dir.path().join("checkpoints"), "slides").named_by_file();
        let slides = Notes::in_folder(dir.path().join("workspace"), dir.path().join("checkpoints"), "slides").named_by_file().with_files();
        slides.create_notebook("Presentations").unwrap();
        let path = slides.create_page("Presentations", "Kickoff").unwrap()["path"].as_str().unwrap().to_owned();
        let png = to_base64(b"\x89PNG fake");
        assert!(plain.attach(&path, "site.png", &png).is_err(), "a store named by file takes no files unless asked");
        let added = slides.attach(&path, "site.png", &png).unwrap();
        assert_eq!(added["ref"], "Kickoff%20files/site.png");
        assert_eq!(slides.asset(&path, "Kickoff%20files/site.png").unwrap()["dataUrl"], format!("data:image/png;base64,{png}"));
        for bad in ["../x.md", "../../notes/Work/Battery.md", "/etc/passwd"] {
            assert!(slides.attach(bad, "a.png", &png).is_err(), "{bad} should be refused");
        }
        for bad in ["Kickoff files/../Kickoff.md", "../notes/x.png", "Other files/x.png"] {
            assert!(slides.asset(&path, bad).is_err(), "{bad} should be refused");
        }
        // The files folder is not a deck, and deleting the deck takes it along.
        assert_eq!(slides.list().unwrap()[0]["pages"].as_array().unwrap().len(), 1);
        slides.remove_page(&path).unwrap();
        assert!(!dir.path().join("workspace/slides/Presentations/Kickoff files").exists());
    }

    #[test]
    fn a_design_takes_pictures_beside_it() {
        let dir = tempfile::tempdir().unwrap();
        let designs = Notes::in_folder(dir.path().join("workspace"), dir.path().join("checkpoints"), "designs").of_files("json", design_starter).with_files();
        designs.create_notebook("Trip app").unwrap();
        let path = designs.create_page("Trip app", "Home").unwrap()["path"].as_str().unwrap().to_owned();
        let png = to_base64(b"\x89PNG fake");
        let added = designs.attach(&path, "hero.png", &png).unwrap();
        assert_eq!(added["ref"], "Home%20files/hero.png");
        assert_eq!(designs.asset(&path, "Home%20files/hero.png").unwrap()["dataUrl"], format!("data:image/png;base64,{png}"));
        assert_eq!(designs.list().unwrap()[0]["pages"].as_array().unwrap().len(), 1, "the files folder is not a design");
        designs.remove_page(&path).unwrap();
        assert!(!dir.path().join("workspace/designs/Trip app/Home files").exists());
    }

    #[test]
    fn base64_goes_there_and_back() {
        for bytes in [&b""[..], b"a", b"ab", b"abc", b"abcd", &[0, 255, 128, 7, 9]] {
            assert_eq!(from_base64(&to_base64(bytes)).unwrap(), bytes);
        }
        assert_eq!(to_base64(b"Man"), "TWFu");
        assert!(from_base64("not*base64").is_none());
    }


    #[test]
    fn links_to_other_pages_are_markdown_links_to_their_files() {
        let page = "# Plan\n\nSee [the notes](Supplier%20notes.md), [groceries](../Home/Groceries.md), [again](<Supplier notes.md>) and [the brief](<Launch brief.md>).\n\
            Not [the web](https://x.example/a.md), ![a picture](Plan%20files/a.md), [a file](Plan%20files/q.pdf), `[code](Code.md)`,\n\
            [escape](../../etc/x.md), [self](Plan.md) or [deep](../a/b/c.md).\n```\n[fenced](Fenced.md)\n```\n";
        assert_eq!(links_in(page, "Work/Plan.md"), vec!["Work/Supplier notes.md", "Home/Groceries.md", "Work/Launch brief.md"]);
    }


    #[test]
    fn a_store_without_kept_versions_keeps_none() {
        let dir = TempDir::new().unwrap();
        let wiki = Notes::in_folder(dir.path().join("work"), dir.path().join("store"), "wiki").without_kept_versions();
        wiki.create_notebook("Team").unwrap();
        let path = wiki.create_page("Team", "Battery").unwrap()["path"].as_str().unwrap().to_owned();
        wiki.save(&path, "# Battery\n\nnew\n", None).unwrap();
        assert!(!dir.path().join("work/wiki/.versions").exists());
    }


    #[test]
    fn comments_are_kept_beside_the_page_and_checked() {
        let (_d, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Plan").unwrap()["path"].as_str().unwrap().to_owned();
        assert_eq!(notes.comments(&path).unwrap(), json!([]));
        let one = json!([{ "id": "c1", "quote": "the 23rd", "text": "Is that firm?", "by": "you", "whenMs": 5, "extra": 1 }]);
        notes.set_comments(&path, &one).unwrap();
        let back = notes.comments(&path).unwrap();
        assert_eq!(back[0]["text"], "Is that firm?");
        assert_eq!(back[0]["resolved"], false);
        assert!(back[0].get("extra").is_none());
        assert_eq!(fs::read_to_string(notes.root.join("Work/Plan.md")).unwrap(), "# Plan\n\n");
        assert!(notes.set_comments(&path, &json!([{ "id": "../x", "text": "no" }])).is_err());
        assert!(notes.set_comments(&path, &json!([{ "id": "c2" }])).is_err());
        assert!(notes.set_comments("../x.md", &one).is_err());
        notes.set_comments(&path, &json!([])).unwrap();
        assert_eq!(notes.comments(&path).unwrap(), json!([]));
        // Deleting the page takes its comments; a new page of the same name starts without them.
        notes.set_comments(&path, &one).unwrap();
        notes.remove_page(&path).unwrap();
        let again = notes.create_page("Work", "Plan").unwrap()["path"].as_str().unwrap().to_owned();
        assert_eq!(notes.comments(&again).unwrap(), json!([]));
        assert_eq!(notes.list().unwrap().as_array().unwrap().len(), 1);
    }

    #[test]
    fn a_comment_is_answered_under_it_and_resolved_with_its_replies() {
        let (_d, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Plan").unwrap()["path"].as_str().unwrap().to_owned();
        notes.create_page("Work", "Quiet").unwrap();
        notes.set_comments(&path, &json!([{ "id": "c1", "quote": "the 23rd", "text": "Is that firm?", "by": "you", "whenMs": 5 }])).unwrap();
        let reply = notes.reply_to_comment(&path, "c1", " Yes, signed off on Monday. ", "Mobius", 9).unwrap();
        let first = reply["id"].as_str().unwrap().to_owned();
        // A reply to the reply joins the same thread.
        assert_eq!(notes.reply_to_comment(&path, &first, "Thanks", "you", 10).unwrap()["replyTo"], "c1");
        let back = notes.comments(&path).unwrap();
        assert_eq!(back.as_array().unwrap().len(), 3);
        assert_eq!(back[1], json!({ "id": first, "quote": "the 23rd", "text": "Yes, signed off on Monday.", "by": "Mobius", "whenMs": 9, "resolved": false, "replyTo": "c1" }));
        assert!(notes.reply_to_comment(&path, "c9", "No such", "Mobius", 11).is_err());
        assert!(notes.reply_to_comment(&path, "c1", "  ", "Mobius", 11).is_err());
        // Resolving a reply resolves the thread it is in.
        notes.resolve_comment(&path, &first, true).unwrap();
        assert!(notes.comments(&path).unwrap().as_array().unwrap().iter().all(|c| c["resolved"] == true));
        let all = notes.all_comments().unwrap();
        assert_eq!(all.as_array().unwrap().len(), 1);
        assert_eq!(all[0]["page"], path.as_str());
        assert_eq!(all[0]["title"], "Plan");
    }

    #[test]
    fn a_sound_is_saved_in_exports_as_wav_under_a_fresh_name() {
        let (dir, notes) = setup();
        notes.create_notebook("Songs").unwrap();
        let path = notes.create_page("Songs", "Demo").unwrap()["path"].as_str().unwrap().to_owned();
        let wav = to_base64(b"RIFF\x04\0\0\0WAVEdata");
        let one = notes.save_sound_export(&path, "Demo.wav", &wav).unwrap();
        assert_eq!(one["saved"], "Exports/Demo.wav");
        assert_eq!(one["name"], "Demo.wav");
        assert_eq!(notes.save_sound_export(&path, "Demo", &wav).unwrap()["saved"], "Exports/Demo 2.wav");
        assert_eq!(fs::read(dir.path().join("work/Exports/Demo.wav")).unwrap(), b"RIFF\x04\0\0\0WAVEdata");
        assert!(notes.save_sound_export(&path, "Demo.mp3", &wav).is_err());
        assert!(notes.save_sound_export(&path, "Demo.wav", &to_base64(b"not a wav file")).is_err());
        assert!(notes.save_sound_export("Songs/Nope.md", "Demo.wav", &wav).is_err());
        // A MIDI file is kept as .mid, and only as .mid.
        let mid = to_base64(b"MThd\0\0\0\x06\0\x01\0\x01\x01\xe0MTrk\0\0\0\x04\0\xff\x2f\0");
        assert_eq!(notes.save_sound_export(&path, "Demo.mid", &mid).unwrap()["saved"], "Exports/Demo.mid");
        assert!(notes.save_sound_export(&path, "Demo.wav", &mid).is_err());
        assert!(notes.save_sound_export(&path, "Demo.wav", &"A".repeat(MAX_SOUND_EXPORT / 3 * 4 + 12)).is_err());
        assert_eq!(fs::read_dir(dir.path().join("work/Exports")).unwrap().count(), 3);
    }

    #[test]
    fn an_export_is_a_new_file_in_exports_with_the_pages_files_beside_it() {
        let (dir, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Battery").unwrap()["path"].as_str().unwrap().to_owned();
        let pic = notes.attach(&path, "cell.png", &to_base64(b"png")).unwrap()["ref"].as_str().unwrap().to_owned();
        notes.save(&path, &format!("# Battery pack\n\n![cell]({pic})\n"), None).unwrap();
        let md = notes.export(&path, "md", None, None).unwrap();
        assert_eq!(md["saved"], "Exports/Battery pack.md");
        let out = dir.path().join("work/Exports");
        assert_eq!(fs::read(out.join("Battery pack files/cell.png")).unwrap(), b"png");
        assert_eq!(fs::read_to_string(out.join("Battery pack.md")).unwrap(), "# Battery pack\n\n![cell](Battery%20pack%20files/cell.png)\n");
        let html = notes.export(&path, "html", Some("<h1>Battery pack</h1>"), None).unwrap();
        assert_eq!(html["saved"], "Exports/Battery pack.html");
        // A files folder already there under the copy's name keeps what it holds.
        fs::create_dir_all(out.join("Battery pack 2 files")).unwrap();
        fs::write(out.join("Battery pack 2 files/cell.png"), b"mine").unwrap();
        assert_eq!(notes.export(&path, "md", None, None).unwrap()["saved"], "Exports/Battery pack 2.md");
        assert_eq!(fs::read(out.join("Battery pack 2 files/cell.png")).unwrap(), b"mine");
        assert!(notes.export(&path, "exe", None, None).is_err());
        assert!(notes.export(&path, "html", None, None).is_err());
    }

    #[test]
    fn a_page_goes_out_as_a_word_file_with_its_picture_and_a_word_file_comes_in_as_a_new_page() {
        let (dir, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Battery").unwrap()["path"].as_str().unwrap().to_owned();
        let png: Vec<u8> = [&b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR"[..], &[0, 0, 0, 4, 0, 0, 0, 2, 8, 6, 0, 0, 0]].concat();
        let pic = notes.attach(&path, "cell.png", &to_base64(&png)).unwrap()["ref"].as_str().unwrap().to_owned();
        notes.save(&path, &format!("# Battery pack\n\nThe **cells**:\n\n![cell]({pic})\n\n![away](../../secret.png)\n"), None).unwrap();
        let made = notes.export(&path, "docx", None, None).unwrap();
        assert_eq!(made["saved"], "Exports/Battery pack.docx");
        let bytes = fs::read(dir.path().join("work/Exports/Battery pack.docx")).unwrap();

        let back = notes.import_docx("Imported", "C:\\Users\\me\\Pack notes.docx", &to_base64(&bytes)).unwrap();
        assert_eq!((back["path"].as_str().unwrap(), back["title"].as_str().unwrap()), ("Imported/Pack notes.md", "Battery pack"));
        let page = fs::read_to_string(dir.path().join("work/notes/Imported/Pack notes.md")).unwrap();
        assert_eq!(page, "# Battery pack\n\nThe **cells**:\n\n![cell](Pack%20notes%20files/picture-1.png)\n\n\\[away\\]\n");
        assert_eq!(fs::read(dir.path().join("work/notes/Imported/Pack notes files/picture-1.png")).unwrap(), png);
        // Again: a new page beside it. Not a Word file: refused, and no page is left behind.
        assert_eq!(notes.import_docx("Imported", "Pack notes.docx", &to_base64(&bytes)).unwrap()["path"], "Imported/Pack notes 2.md");
        assert!(notes.import_docx("Imported", "junk.docx", &to_base64(b"junk")).is_err());
        assert!(!dir.path().join("work/notes/Imported/junk.md").exists());
    }

    #[test]
    fn a_drawing_is_shown_as_a_picture_and_goes_to_word_and_powerpoint_as_the_window_drew_it() {
        let (dir, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Plan").unwrap()["path"].as_str().unwrap().to_owned();
        let svg = to_base64(b"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"40\" height=\"20\"/>");
        let pic = notes.attach(&path, "Site plan.svg", &svg).unwrap();
        assert_eq!(pic["image"], true);
        let link = pic["ref"].as_str().unwrap();
        assert_eq!(notes.asset(&path, link).unwrap()["dataUrl"], format!("data:image/svg+xml;base64,{svg}"));
        notes.save(&path, &format!("# Plan\n\n![The site]({link})\n"), None).unwrap();
        let png: Vec<u8> = [&b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR"[..], &[0, 0, 0x0b, 0xb8, 0, 0, 0x05, 0xdc, 8, 6, 0, 0, 0]].concat();
        let drawn = json!({ link: { "png": to_base64(&png), "w": 40, "h": 20 } });
        // In Word it is as big as it is in the document, however large it was drawn.
        notes.export(&path, "docx", None, Some(&json!({ "pictures": drawn }))).unwrap();
        let part = |file: &str, name: &str| {
            let mut zip = zip::ZipArchive::new(fs::File::open(dir.path().join("work/Exports").join(file)).unwrap()).unwrap();
            let mut out = Vec::new();
            std::io::Read::read_to_end(&mut zip.by_name(name).unwrap(), &mut out).unwrap();
            out
        };
        assert_eq!(part("Plan.docx", "word/media/image1.png"), png);
        assert!(String::from_utf8(part("Plan.docx", "word/document.xml")).unwrap().contains("<wp:extent cx=\"381000\" cy=\"190500\"/>"));
        let deck = json!({ "title": "Plan", "pictures": drawn, "slides": [{ "title": "Plan", "picture": link, "fit": "side", "boxes": [{ "kind": "picture", "x": 5, "y": 5, "w": 40, "h": 40, "src": link }] }] });
        notes.export_pptx(&path, &deck.to_string()).unwrap();
        assert_eq!(part("Plan.pptx", "ppt/media/image1.png"), png);
    }

    #[test]
    fn a_pages_comments_live_inside_its_notebook_and_old_ones_move_over() {
        let (dir, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Plan").unwrap()["path"].as_str().unwrap().to_owned();
        let root = dir.path().join("work/notes");
        // Kept the old way, beside the notebooks.
        let old = root.join(".comments/Work/Plan.json");
        fs::create_dir_all(old.parent().unwrap()).unwrap();
        fs::write(&old, r#"[{"id":"c1","quote":"x","text":"Old one","by":"you","whenMs":1,"resolved":false}]"#).unwrap();
        // Read: there, and now inside the notebook, where a shared notebook carries them to everyone in it.
        assert_eq!(notes.comments(&path).unwrap()[0]["text"], "Old one");
        let kept = root.join("Work/.comments/Plan.json");
        assert!(kept.is_file() && !root.join(".comments").exists());
        notes.set_comments(&path, &json!([{ "id": "c2", "quote": "y", "text": "New one", "by": "you", "whenMs": 2 }])).unwrap();
        assert!(fs::read_to_string(&kept).unwrap().contains("New one"));
        // The notebook still lists only its page, and the last comment gone leaves no hidden folder.
        let listed = notes.list().unwrap();
        let work = listed.as_array().unwrap().iter().find(|n| n["name"] == "Work").unwrap();
        assert_eq!(work["pages"].as_array().map(Vec::len), Some(1));
        notes.set_comments(&path, &json!([])).unwrap();
        assert!(!root.join("Work/.comments").exists());
    }

    #[test]
    fn a_thread_of_comments_goes_to_word_and_comes_back_as_a_thread() {
        let (dir, notes) = setup();
        notes.create_notebook("Work").unwrap();
        let path = notes.create_page("Work", "Plan").unwrap()["path"].as_str().unwrap().to_owned();
        notes.save(&path, "# Plan\n\nWe ship on the 23rd, all being well.\n", None).unwrap();
        notes.set_comments(&path, &json!([
            { "id": "c1", "quote": "the 23rd", "text": "Is that firm?", "by": "you", "whenMs": 5000 },
            { "id": "c2", "quote": "all being well", "text": "Drop this.", "by": "Sam", "whenMs": 6000, "resolved": true },
            { "id": "c3", "quote": "the 23rd", "text": "Yes, signed off.", "by": "Priya", "whenMs": 7000, "replyTo": "c1" },
        ])).unwrap();
        let made = notes.export(&path, "docx", None, None).unwrap();
        let bytes = fs::read(dir.path().join("work").join(made["saved"].as_str().unwrap())).unwrap();
        let back = notes.import_docx("Work", "Plan back.docx", &to_base64(&bytes)).unwrap();
        assert_eq!(back["comments"], 3);
        let kept = notes.comments(back["path"].as_str().unwrap()).unwrap();
        assert_eq!(kept, json!([
            { "id": "w1", "quote": "the 23rd", "text": "Is that firm?", "by": "You", "whenMs": 5000, "resolved": false },
            { "id": "w2", "quote": "the 23rd", "text": "Yes, signed off.", "by": "Priya", "whenMs": 7000, "resolved": false, "replyTo": "w1" },
            { "id": "w3", "quote": "all being well", "text": "Drop this.", "by": "Sam", "whenMs": 6000, "resolved": true },
        ]));
    }

    #[test]
    fn a_page_from_word_goes_back_in_that_files_look() {
        let (dir, notes) = setup();
        // A Word file with a header (the title on each page) and Letter paper, as another app might have made it.
        let look = crate::docx::PageLook { letter: true, title_on_top: true, ..crate::docx::PageLook::default() };
        let word = crate::docx::markdown_to_docx("# Brief\n\nOne line.\n", "Acme brief", &look, &|_| None).unwrap();
        let made = notes.import_docx("Work", "Brief.docx", &to_base64(&word)).unwrap();
        let path = made["path"].as_str().unwrap().to_owned();
        assert!(notes.files_folder(&path).unwrap().join(WORD_LOOK).is_file());
        // Changed in Docs, then saved as Word with Docs' own page setup (A4, nothing round the text): the file's own wins.
        notes.save(&path, "# Brief\n\nOne line.\n\nAnd another.\n", None).unwrap();
        let out = notes.export(&path, "docx", None, None).unwrap();
        let bytes = fs::read(dir.path().join("work").join(out["saved"].as_str().unwrap())).unwrap();
        let mut a = zip::ZipArchive::new(std::io::Cursor::new(bytes.as_slice())).unwrap();
        let mut text = String::new();
        std::io::Read::read_to_string(&mut a.by_name("word/header1.xml").unwrap(), &mut text).unwrap();
        assert!(text.contains("Acme brief"), "{text}");
        let mut document = String::new();
        std::io::Read::read_to_string(&mut a.by_name("word/document.xml").unwrap(), &mut document).unwrap();
        assert!(document.contains("w:w=\"12240\"") && document.contains("And another."), "{document}");
        // A page never brought in from Word goes out as before.
        let own = notes.create_page("Work", "Own").unwrap()["path"].as_str().unwrap().to_owned();
        let plain = notes.export(&own, "docx", None, None).unwrap();
        let bytes = fs::read(dir.path().join("work").join(plain["saved"].as_str().unwrap())).unwrap();
        assert!(zip::ZipArchive::new(std::io::Cursor::new(bytes.as_slice())).unwrap().by_name("word/header1.xml").is_err());
    }

}

#[cfg(all(test, windows))]
mod remove_soon_tests {
    use super::remove_dir_soon;
    use std::os::windows::fs::OpenOptionsExt;

    #[test]
    fn a_files_folder_held_open_by_another_program_is_removed_as_soon_as_it_is_let_go() {
        let dir = tempfile::tempdir().unwrap();
        let files = dir.path().join("Work").join("Battery files");
        std::fs::create_dir_all(&files).unwrap();
        std::fs::write(files.join("cell.png"), b"png").unwrap();
        // As a virus scan can: the new file open for reading, sharing reading only, so neither it nor its folder can go yet.
        let held = std::fs::OpenOptions::new().read(true).share_mode(1).open(files.join("cell.png")).unwrap();
        remove_dir_soon(&files, &dir.path().join(".trash"));
        // Longer than the old code waited before giving up for good.
        std::thread::sleep(std::time::Duration::from_millis(2000));
        drop(held);
        let trash = dir.path().join(".trash");
        for _ in 0..80 {
            let parked = std::fs::read_dir(&trash).map(|d| d.count()).unwrap_or(0);
            if !files.exists() && parked == 0 { return; }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        panic!("the files folder was not removed once the file was let go");
    }
}
