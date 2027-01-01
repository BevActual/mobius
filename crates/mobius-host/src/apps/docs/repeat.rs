//! A document's folder that others can repeat (docs/guide/a-folder-others-can-repeat.md): the paper, the sheets its
//! numbers come from as CSV, its notebooks with the files they read, what they need, and the papers it cites. It opens
//! without Mobius. Before it is saved it can be tried: the notebooks run from the start in an empty folder that holds
//! nothing else, and the document's numbers and figures are held against what comes out.
use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};

use mobius_workspace::follow::linked;
use mobius_workspace::sheets::Sheets;
use serde_json::{Value, json};

use crate::apps::code::code_notebook::{Lang, Notebooks};
use crate::data::sheet_sql::PREFIX;

const TABLES: &str = include_str!("repeat/mobius_tables.py");
const TABLES_FILE: &str = "mobius_tables.py";
/// The most a folder holds besides its papers and sheets, and the most files.
const MOST_BYTES: u64 = 2 << 30;
const MOST_FILES: usize = 2000;

/// What the folder is made from.
pub struct Repeat<'a> {
    pub workspace: PathBuf,
    pub sheets: &'a Sheets,
    pub papers: &'a mobius_workspace::papers::Papers,
    pub kernels: &'a Notebooks,
}

enum From {
    Made(Vec<u8>),
    Copy(PathBuf),
}

struct Book {
    /// In the workspace (`notebooks/Lab/Fit.ipynb`), and in the folder.
    path: String,
    to: String,
    title: String,
    lang: Lang,
    /// The notebook as it goes out, and as it is kept: only its SQL cells differ.
    out: Value,
    kept: Value,
}

/// The folder before it is written.
#[derive(Default)]
struct Folder {
    files: Vec<(String, From)>,
    books: Vec<Book>,
    sheets: Vec<String>,
    /// Files put in because a notebook reads them.
    read: Vec<String>,
    /// What others won't have, each in words.
    notes: Vec<String>,
    bytes: u64,
}

impl Folder {
    fn has(&self, to: &str) -> bool {
        self.files.iter().any(|(t, _)| t.eq_ignore_ascii_case(to))
    }

    fn copy(&mut self, from: &Path, to: String) {
        if self.has(&to) {
            return;
        }
        let size = from.metadata().map_or(0, |m| m.len());
        if self.files.len() >= MOST_FILES || self.bytes + size > MOST_BYTES {
            self.note(format!("{to} is left out: the folder would be too big."));
            return;
        }
        self.bytes += size;
        self.read.push(to.clone());
        self.files.push((to, From::Copy(from.to_owned())));
    }

    fn note(&mut self, words: String) {
        if !self.notes.contains(&words) {
            self.notes.push(words);
        }
    }

    fn write(&self, into: &Path) -> Result<(), String> {
        for (to, from) in &self.files {
            let file = into.join(to);
            std::fs::create_dir_all(file.parent().unwrap_or(into)).map_err(|e| e.to_string())?;
            match from {
                From::Made(bytes) => std::fs::write(&file, bytes),
                From::Copy(at) => std::fs::copy(at, &file).map(|_| ()),
            }
            .map_err(|e| format!("{to}: {e}"))?;
        }
        Ok(())
    }
}

/// A notebook's figure in a document, from its picture's comment (notebook-figure.ts).
#[derive(Debug, PartialEq)]
struct Figure {
    path: String,
    cell: String,
    n: usize,
}

fn figures(markdown: &str) -> Vec<Figure> {
    let said = |s: &str| percent_encoding::percent_decode_str(s).decode_utf8_lossy().into_owned();
    markdown
        .split("<!-- picture: ")
        .skip(1)
        .filter_map(|rest| {
            let look = rest.split(" -->").next()?;
            let mut from = look.split(';').map(str::trim).find_map(|p| p.strip_prefix("from "))?.split(' ');
            Some(Figure { path: said(from.next()?), cell: said(from.next()?), n: from.next()?.parse().ok()? })
        })
        .filter(|f| f.path.starts_with("notebooks/") && inside(&f.path))
        .collect()
}

fn inside(path: &str) -> bool {
    !path.contains('\\') && !path.split('/').any(|p| p.is_empty() || p.starts_with('.'))
}

fn source_of(cell: &Value) -> String {
    match &cell["source"] {
        Value::Array(a) => a.iter().filter_map(Value::as_str).collect(),
        v => v.as_str().unwrap_or_default().to_owned(),
    }
}

/// `%%sql sheet:Budget` and its query; the name is empty when none was given.
fn sql_of(source: &str) -> Option<(String, String)> {
    let rest = source.trim_start().strip_prefix("%%sql")?;
    if rest.chars().next().is_some_and(|c| !c.is_whitespace()) {
        return None;
    }
    let (name, query) = rest.split_once('\n').unwrap_or((rest, ""));
    Some((name.trim().trim_matches(['"', '\'']).to_owned(), query.trim().trim_end_matches(';').to_owned()))
}

/// Text as a Python string.
fn python(s: &str) -> String {
    if s.contains('\n') && !s.contains("\"\"\"") && !s.contains('\\') && !s.ends_with('"') { format!("\"\"\"\n{s}\n\"\"\"") } else { serde_json::to_string(s).unwrap_or_default() }
}

fn csv(rows: &[Vec<String>]) -> Vec<u8> {
    let cell = |v: &String| if v.contains([',', '"', '\n', '\r']) || v.trim() != v { format!("\"{}\"", v.replace('"', "\"\"")) } else { v.clone() };
    rows.iter().map(|r| r.iter().map(cell).collect::<Vec<_>>().join(",") + "\n").collect::<String>().into_bytes()
}

/// The words in quotes in some code: any of them may name a file it reads.
fn quoted(code: &str) -> Vec<String> {
    let mut out = vec![];
    for line in code.lines() {
        let mut rest = line;
        while let Some(at) = rest.find(['"', '\'']) {
            let mark = rest.as_bytes()[at] as char;
            let after = &rest[at + 1..];
            let Some(end) = after.find(mark) else { break };
            if end > 0 {
                out.push(after[..end].replace("\\\\", "\\"));
            }
            rest = &after[end + 1..];
        }
    }
    out
}

/// Modules some Python asks for: `import a.b, c` and `from d import e`.
fn asked(code: &str) -> Vec<String> {
    code.lines()
        .flat_map(|l| {
            let l = l.trim_start();
            let first = |s: &str| s.trim().split(['.', ' ', ';', '#']).next().unwrap_or_default().to_owned();
            if let Some(r) = l.strip_prefix("import ") { r.split(',').map(first).collect() } else { l.strip_prefix("from ").map(|r| vec![first(r)]).unwrap_or_default() }
        })
        .filter(|m| !m.is_empty())
        .collect()
}

/// Puts what a notebook reads beside itself in the folder: files its code names, and modules of its own.
fn read_beside(folder: &mut Folder, dir: &Path, at: &str, title: &str, code: &str) {
    let mut left = vec![code.to_owned()];
    let mut seen = BTreeSet::new();
    while let Some(code) = left.pop() {
        let own = asked(&code).into_iter().flat_map(|m| [format!("{m}.py"), m]).filter(|m| { let p = dir.join(m); if m.ends_with(".py") { p.is_file() } else { p.join("__init__.py").is_file() } });
        for name in quoted(&code).into_iter().chain(own.collect::<Vec<_>>()) {
            if name.len() > 300 || !seen.insert(name.clone()) {
                continue;
            }
            let path = Path::new(&name);
            if path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
                // Read from elsewhere on this computer: trying it here would find it, and others would not.
                if name.len() > 3 && dir.join(path).is_file() {
                    folder.note(format!("{title} reads {name}, which is outside its own folder. Others won’t have it. Put it beside the notebook."));
                }
                continue;
            }
            if name.trim_matches(['.', '/', '\\', ' ']).is_empty() || path.components().any(|c| c.as_os_str().to_string_lossy().starts_with('.') && c != Component::CurDir) {
                continue;
            }
            let mut found = vec![dir.join(path)];
            while let Some(file) = found.pop() {
                let Ok(meta) = file.symlink_metadata() else { continue };
                if meta.is_dir() {
                    found.extend(std::fs::read_dir(&file).into_iter().flatten().filter_map(Result::ok).filter(|e| !e.file_name().to_string_lossy().starts_with(['.', '_'])  || e.file_name() == "__init__.py").map(|e| e.path()));
                } else if meta.is_file() && let Ok(rel) = file.strip_prefix(dir) {
                    if file.extension().is_some_and(|e| e == "ipynb") {
                        continue;
                    }
                    if file.extension().is_some_and(|e| e == "py") && let Ok(more) = std::fs::read_to_string(&file) {
                        left.push(more);
                    }
                    let rel: Vec<String> = rel.components().filter(|c| *c != Component::CurDir).map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
                    folder.copy(&file, format!("{at}{}", rel.join("/")));
                }
            }
        }
    }
}

/// Asks Python what some code needs: its own version, and each package from elsewhere with the version here.
const NEEDS: &str = r#"
import ast, json, platform, sys
try:
    from importlib import metadata
    packages = metadata.packages_distributions()
except Exception:
    packages = {}
names = set()
for code in json.loads(SOURCES):
    try:
        tree = ast.parse(code)
    except SyntaxError:
        continue
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            names.update(a.name.split('.')[0] for a in n.names)
        elif isinstance(n, ast.ImportFrom) and not n.level and n.module:
            names.add(n.module.split('.')[0])
need = []
for name in sorted(names - set(getattr(sys, 'stdlib_module_names', ())) - set(json.loads(OWN))):
    held = packages.get(name)
    need.append([held[0], metadata.version(held[0])] if held else [name, None])
print(json.dumps({'python': platform.python_version(), 'packages': need}))
"#;

impl Repeat<'_> {
    fn folder(&self, markdown: &str) -> Result<Folder, String> {
        let mut folder = Folder::default();
        let mut books: Vec<String> = vec![];
        let mut workbooks: Vec<String> = vec![];
        let add = |list: &mut Vec<String>, what: &str| if !list.iter().any(|w| w == what) { list.push(what.to_owned()); };
        for path in linked::linked(markdown).iter().filter_map(|l| l.from["path"].as_str().map(str::to_owned)).chain(figures(markdown).into_iter().map(|f| f.path)) {
            if !inside(&path) {
                continue;
            }
            if path.starts_with("notebooks/") {
                add(&mut books, &path);
            } else if let Some(book) = path.strip_prefix("sheets/").and_then(|p| p.split('/').next()) {
                add(&mut workbooks, book);
            }
        }
        // Notebooks of one folder stand at the top, where they find each other's files; of more, each folder in its own.
        let homes: BTreeSet<&str> = books.iter().filter_map(|b| b.rsplit_once('/').map(|x| x.0)).collect();
        let apart = homes.len() > 1;
        let mut tables: BTreeSet<String> = BTreeSet::new();
        for path in &books {
            let (home, name) = path.rsplit_once('/').unwrap_or(("", path));
            let title = name.trim_end_matches(".ipynb").to_owned();
            let Some(kept) = std::fs::read_to_string(self.workspace.join(path)).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) else {
                folder.note(format!("The notebook {title} isn’t there any more."));
                continue;
            };
            let at = if apart { format!("{}/", home.strip_prefix("notebooks/").unwrap_or(home)) } else { String::new() };
            let lang = Lang::of(kept["metadata"]["kernelspec"]["name"].as_str().or_else(|| kept["metadata"]["language_info"]["name"].as_str()).unwrap_or("python3"));
            let mut out = kept.clone();
            let mut code = String::new();
            let mut n = 0;
            for cell in out["cells"].as_array_mut().into_iter().flatten().filter(|c| c["cell_type"] == "code") {
                let source = source_of(cell);
                let Some((from, query)) = sql_of(&source) else { code.push_str(&source); code.push('\n'); continue };
                let sheet = from.get(..PREFIX.len()).filter(|p| p.eq_ignore_ascii_case(PREFIX)).map(|_| from[PREFIX.len()..].trim().to_owned());
                if lang == Lang::JavaScript {
                    let (words, had) = (format!("This query ran in Mobius on {}:\n\n```sql\n{query}\n```", sheet.as_deref().unwrap_or(&from)), cell["id"].clone());
                    *cell = json!({ "cell_type": "markdown", "metadata": {}, "source": words });
                    if !had.is_null() {
                        cell["id"] = had;
                    }
                } else if sheet.is_some() {
                    let book = sheet.clone().unwrap_or_default();
                    cell["source"] = json!(format!("from mobius_tables import sheet_sql\nsheet_sql({}, {})", python(&book), python(&query)));
                    tables.insert(at.clone());
                } else {
                    n += 1;
                    let shop = if from.is_empty() { "database" } else { &from };
                    let resource = cell["outputs"].as_array().into_iter().flatten().map(|o| &o["data"]["application/vnd.dataresource+json"]).find(|r| r.is_object()).cloned();
                    let Some(r) = resource else {
                        folder.note(format!("A query on {shop} in {title} has no rows yet. Run it first, and its rows go along."));
                        cell["source"] = json!(source.lines().map(|l| format!("# {l}\n")).collect::<String>());
                        continue;
                    };
                    let columns: Vec<String> = r["schema"]["fields"].as_array().into_iter().flatten().filter_map(|f| f["name"].as_str().map(str::to_owned)).collect();
                    let say = |v: &Value| match v { Value::Null => String::new(), Value::String(s) => s.clone(), v => v.to_string() };
                    let mut rows = vec![columns.clone()];
                    rows.extend(r["data"].as_array().into_iter().flatten().map(|row| columns.iter().map(|c| say(&row[c])).collect()));
                    let file = format!("{} query {n}.csv", mobius_workspace::notes::file_name_for(&format!("{title} {shop}")));
                    folder.note(match r["total"].as_u64().filter(|t| *t as usize > rows.len() - 1) {
                        Some(total) => format!("Only the first {} of {total} rows of a query on {shop} go along. The database stays here.", rows.len() - 1),
                        None => format!("The rows a query gave from {shop} go along as they were. The database stays here."),
                    });
                    folder.files.push((format!("data/{file}"), From::Made(csv(&rows))));
                    cell["source"] = json!(format!("# The rows of this query in Mobius, on {shop}:\n{}from mobius_tables import kept_rows\nkept_rows({})", query.lines().map(|l| format!("#   {l}\n")).collect::<String>(), python(&file)));
                    tables.insert(at.clone());
                }
                if let Some(book) = sheet {
                    let real = self.sheets.list().ok().and_then(|l| l.as_array()?.iter().filter_map(|w| w["name"].as_str()).find(|n| n.eq_ignore_ascii_case(&book)).map(str::to_owned));
                    add(&mut workbooks, real.as_deref().unwrap_or(&book));
                }
            }
            read_beside(&mut folder, &self.workspace.join(home), &at, &title, &code);
            let to = format!("{at}{name}");
            if apart && folder.has(&to) {
                continue;
            }
            folder.files.push((to.clone(), From::Made(serde_json::to_vec_pretty(&out).map_err(|e| e.to_string())?)));
            folder.books.push(Book { path: path.clone(), to, title, lang, out, kept });
        }
        for at in tables {
            folder.files.push((format!("{at}{TABLES_FILE}"), From::Made(TABLES.into())));
        }
        for book in workbooks {
            match self.sheets.values(&book) {
                Ok(all) => {
                    for (sheet, rows) in all.iter().filter(|(_, r)| r.iter().any(|r| r.iter().any(|v| !v.is_empty()))) {
                        folder.files.push((format!("data/{book}/{sheet}.csv"), From::Made(csv(rows))));
                    }
                    folder.sheets.push(book);
                }
                Err(_) => folder.note(format!("The workbook {book} isn’t there any more.")),
            }
        }
        Ok(folder)
    }

    /// What the notebooks need: Python's version and their packages, asked of the Python here. None of their code runs.
    fn needs(&self, folder: &mut Folder) -> Value {
        let mut node = false;
        let mut sources: Vec<String> = vec![];
        for b in &folder.books {
            if b.lang == Lang::JavaScript { node = true; continue; }
            sources.extend(cells(&b.out).map(|(_, s)| s.lines().filter(|l| !l.starts_with(['%', '!'])).collect::<Vec<_>>().join("\n")));
        }
        let own: Vec<String> = folder.files.iter().filter_map(|(to, _)| to.strip_suffix(".py")).map(|t| t.rsplit('/').find(|p| *p != "__init__").unwrap_or(t).to_owned()).collect();
        sources.extend(folder.files.iter().filter(|(to, _)| to.ends_with(".py")).filter_map(|(_, f)| match f { From::Copy(p) => std::fs::read_to_string(p).ok(), From::Made(_) => None }));
        if sources.is_empty() {
            return json!({ "node": node });
        }
        let literal = |v: &Vec<String>| serde_json::to_string(&serde_json::to_string(v).unwrap_or_default()).unwrap_or_default();
        let code = NEEDS.replace("SOURCES", &literal(&sources)).replace("OWN", &literal(&own));
        let got = self.kernels.run_in(&std::env::temp_dir(), "repeat/needs", Lang::Python, &code);
        self.kernels.stop("repeat/needs");
        let mut said = got["stdout"].as_str().and_then(|s| serde_json::from_str::<Value>(s.trim()).ok()).unwrap_or_else(|| json!({ "python": null, "packages": [] }));
        for p in said["packages"].as_array().into_iter().flatten().filter(|p| p[1].is_null()) {
            folder.note(format!("{} isn’t installed on this computer, so its version isn’t known.", p[0].as_str().unwrap_or_default()));
        }
        said["node"] = json!(node);
        said
    }

    /// What would be in the folder. Runs none of the notebooks.
    pub fn plan(&self, markdown: &str) -> Result<Value, String> {
        let mut folder = self.folder(markdown)?;
        let needs = self.needs(&mut folder);
        Ok(json!({
            "ok": true,
            "notebooks": folder.books.iter().map(|b| b.title.clone()).collect::<Vec<_>>(),
            "sheets": folder.sheets, "files": folder.read, "needs": needs, "notes": folder.notes,
            "papers": self.papers.cited_bibtex(markdown)?.1,
            "numbers": linked::linked(markdown).len(), "figures": figures(markdown).len(),
        }))
    }

    /// Runs the notebooks from the start in an empty folder, and holds the document's numbers and figures against them.
    pub fn check(&self, markdown: &str, key: &str) -> Result<Value, String> {
        let folder = self.folder(markdown)?;
        let empty = tempfile::tempdir().map_err(|e| e.to_string())?;
        folder.write(empty.path())?;
        // The run's own answers, laid out as the workspace is, so that a number is looked for as it always is.
        let after = tempfile::tempdir().map_err(|e| e.to_string())?;
        let pictures = |book: &Value, cell: &str| -> Vec<String> {
            let png = |o: &Value| match &o["data"]["image/png"] { Value::String(s) => Some(s.split_whitespace().collect::<String>()), Value::Array(a) => Some(a.iter().filter_map(Value::as_str).collect::<String>().split_whitespace().collect()), _ => None };
            book["cells"].as_array().into_iter().flatten().filter(|c| c["id"] == cell).flat_map(|c| c["outputs"].as_array().into_iter().flatten().filter_map(png).collect::<Vec<_>>()).collect()
        };
        let mut ran: Vec<(&str, Value)> = vec![];
        for book in &folder.books {
            let dir = empty.path().join(&book.to);
            let dir = dir.parent().unwrap_or(empty.path());
            let mut now = book.out.clone();
            let mut n = 0;
            for cell in now["cells"].as_array_mut().into_iter().flatten().filter(|c| c["cell_type"] == "code") {
                n += 1;
                let source = source_of(cell);
                let got = self.kernels.run_in(dir, key, book.lang, &source);
                if got["ok"] != true {
                    self.kernels.stop(key);
                    return Ok(json!({ "ok": true, "stopped": got["stopped"] == true, "missing": got["missing"], "message": got["message"] }));
                }
                if got["error"].is_object() {
                    self.kernels.stop(key);
                    return Ok(json!({ "ok": true, "error": { "notebook": book.title, "cell": n, "name": got["error"]["ename"], "says": got["error"]["evalue"] } }));
                }
                let mut outputs = vec![json!({ "output_type": "stream", "name": "stdout", "text": got["stdout"] })];
                if got["result"].is_string() {
                    outputs.push(json!({ "output_type": "execute_result", "data": { "text/plain": got["result"] }, "metadata": {} }));
                }
                outputs.extend(got["images"].as_array().into_iter().flatten().map(|i| json!({ "output_type": "display_data", "data": { "image/png": i }, "metadata": {} })));
                cell["outputs"] = json!(outputs);
            }
            // Each notebook starts with nothing of the one before.
            self.kernels.stop(key);
            let to = after.path().join(&book.path);
            std::fs::create_dir_all(to.parent().unwrap_or(after.path())).map_err(|e| e.to_string())?;
            std::fs::write(&to, now.to_string()).map_err(|e| e.to_string())?;
            ran.push((&book.path, now));
        }
        let (mut same, mut differ) = (0, vec![]);
        for l in linked::linked(markdown) {
            let held = linked::held(after.path(), self.sheets, &l.from, &l.text);
            if held["gone"] == true {
                differ.push(json!({ "was": l.text, "now": null, "reads": l.reads }));
            } else if let Some(to) = held["to"].as_str() {
                differ.push(json!({ "was": l.text, "now": to, "reads": l.reads }));
            } else {
                same += 1;
            }
        }
        let (mut drawn, mut otherwise) = (0, 0);
        for f in figures(markdown) {
            let kept = folder.books.iter().find(|b| b.path == f.path).and_then(|b| pictures(&b.kept, &f.cell).into_iter().nth(f.n));
            let now = ran.iter().find(|(p, _)| *p == f.path).and_then(|(_, b)| pictures(b, &f.cell).into_iter().nth(f.n));
            if kept.is_some() && kept == now { drawn += 1; } else { otherwise += 1; }
        }
        Ok(json!({ "ok": true, "numbers": same, "differ": differ, "figures": drawn, "redrawn": otherwise }))
    }

    /// Writes the folder into Exports: `paper` is the document as Word and, where one can be made, as PDF. `tried`: what
    /// came of running it, in the window's words, for the folder's own page.
    pub fn save(&self, markdown: &str, title: &str, paper: Vec<(String, Vec<u8>)>, tried: Option<&str>) -> Result<Value, String> {
        let mut folder = self.folder(markdown)?;
        let needs = self.needs(&mut folder);
        let (bib, papers) = self.papers.cited_bibtex(markdown)?;
        if papers > 0 {
            folder.files.push(("references.bib".into(), From::Made(bib.into_bytes())));
        }
        let packages: Vec<(&str, Option<&str>)> = needs["packages"].as_array().into_iter().flatten().filter_map(|p| Some((p[0].as_str()?, p[1].as_str()))).collect();
        if !packages.is_empty() {
            let lines: String = packages.iter().map(|(n, v)| v.map_or_else(|| format!("{n}\n"), |v| format!("{n}=={v}\n"))).collect();
            folder.files.push(("requirements.txt".into(), From::Made(lines.into_bytes())));
        }
        let page = read_me(title, &paper.iter().map(|p| p.0.as_str()).collect::<Vec<_>>(), &folder, &needs, !packages.is_empty(), papers, tried);
        for (name, bytes) in paper {
            folder.files.push((name, From::Made(bytes)));
        }
        if !folder.has("README.md") {
            folder.files.push(("README.md".into(), From::Made(page.into_bytes())));
        }
        let exports = self.workspace.join(mobius_workspace::notes::EXPORTS);
        std::fs::create_dir_all(&exports).map_err(|e| e.to_string())?;
        // Made beside its place and then given its name: a folder half written is never there under it.
        let made = tempfile::Builder::new().prefix(".making-").tempdir_in(&exports).map_err(|e| e.to_string())?;
        folder.write(made.path())?;
        let stem = mobius_workspace::notes::file_name_for(title);
        let name = (1..1000).map(|n| if n == 1 { stem.clone() } else { format!("{stem} {n}") }).find(|n| !exports.join(n).exists()).ok_or("there are too many folders of that name")?;
        std::fs::rename(made.path(), exports.join(&name)).map_err(|e| e.to_string())?;
        let _ = made.keep();
        Ok(json!({ "ok": true, "saved": format!("{}/{name}", mobius_workspace::notes::EXPORTS), "name": name }))
    }
}

fn cells(book: &Value) -> impl Iterator<Item = (usize, String)> + '_ {
    book["cells"].as_array().into_iter().flatten().enumerate().filter(|(_, c)| c["cell_type"] == "code").map(|(n, c)| (n, source_of(c)))
}

/// The folder's own page: what each thing is and how to run it, for someone who has never heard of Mobius.
fn read_me(title: &str, paper: &[&str], folder: &Folder, needs: &Value, packages: bool, papers: usize, tried: Option<&str>) -> String {
    let mut out = format!("# {}\n\nEverything behind this paper, to read or to run again.\n\n", title.replace('\n', " "));
    let mut row = |what: &str, is: &str| out.push_str(&format!("- `{what}`: {is}\n"));
    for p in paper {
        row(p, "the paper");
    }
    for b in &folder.books {
        row(&b.to, "a notebook the paper’s numbers or figures come from");
    }
    for s in &folder.sheets {
        row(&format!("data/{s}/"), "its measurements or figures, a CSV file for each sheet, with the values worked out");
    }
    for f in &folder.read {
        row(f, "read by a notebook");
    }
    if packages {
        row("requirements.txt", "the packages the notebooks need, with their versions");
    }
    if papers > 0 {
        row("references.bib", "the papers it cites, as BibTeX");
    }
    if !folder.books.is_empty() {
        out.push_str("\n## Run it again\n\n");
        if let Some(v) = needs["python"].as_str() {
            out.push_str(&format!("It was made with Python {v}. In this folder:\n\n```\n{}pip install jupyter\njupyter lab\n```\n\nOpen a notebook and choose Run, Run All Cells.\n", if packages { "pip install -r requirements.txt\n" } else { "" }));
        }
        if needs["node"] == true {
            out.push_str("\nA notebook in JavaScript needs Node.js and a JavaScript kernel for Jupyter.\n");
        }
        if let Some(t) = tried {
            out.push_str(&format!("\n{t}\n"));
        }
    }
    if !folder.notes.is_empty() {
        out.push_str("\n## Worth knowing\n\n");
        for n in &folder.notes {
            out.push_str(&format!("- {n}\n"));
        }
    }
    out
}

#[cfg(test)]
mod tests;
