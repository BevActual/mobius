//! Notebooks (in Code, and the Notebook app): each open notebook (`.ipynb`) has a kernel of its own, a Python or Node
//! process on this computer that runs its cells one at a time in one shared namespace, so a cell sees what earlier ones
//! defined. The kernel is a short driver Mobius writes (no Jupyter needed): a cell's printed output, the value of its
//! last expression, a table when that value is one (a pandas DataFrame, a list of records), matplotlib figures as PNG
//! and any error come back as one line of JSON. Asked `{"vars": true}` instead, a kernel lists the notebook's variables
//! (name, type, size and a short look at the value), for the Notebook's Variables panel.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex};

/// The most rows of a table a cell gives back; `total` says how many there were.
const TABLE_ROWS: usize = 500;

/// The Python driver: reads `{"code": ...}` lines, answers `{"stdout", "result", "table", "images", "error"}` lines.
const DRIVER: &str = r#"
import sys, json, io, traceback, contextlib, base64, ast, types
g = {'__name__': '__main__'}
out = sys.stdout
ROWS = __ROWS__
def cell(v):
    if v is None or isinstance(v, (bool, int, float, str)):
        return None if isinstance(v, float) and v != v else v
    return str(v)
def table(v):
    try:
        if hasattr(v, 'columns') and hasattr(v, 'head') and hasattr(v, 'values'):
            cols = [str(c) for c in v.columns]
            head = v.head(ROWS)
            idx = getattr(v, 'index', None)
            named = idx is not None and getattr(idx, 'name', None) is not None
            rows = [[cell(x) for x in r] for r in head.values.tolist()]
            if named:
                cols = [str(idx.name)] + cols
                rows = [[cell(i)] + r for i, r in zip(head.index.tolist(), rows)]
            return {'columns': cols, 'rows': rows, 'total': len(v)}
        if isinstance(v, list) and v and all(isinstance(r, dict) for r in v):
            cols = []
            for r in v:
                for k in r:
                    if str(k) not in cols:
                        cols.append(str(k))
            return {'columns': cols, 'rows': [[cell(r.get(c)) for c in cols] for r in v[:ROWS]], 'total': len(v)}
    except Exception:
        return None
    return None
def size(v):
    try:
        shape = getattr(v, 'shape', None)
        if isinstance(shape, tuple):
            return ' × '.join(str(n) for n in shape)
        if isinstance(v, (str, bytes)) or not hasattr(v, '__len__'):
            return ''
        return str(len(v))
    except Exception:
        return ''
def look(v):
    try:
        cols = getattr(v, 'columns', None)
        if cols is not None and hasattr(v, 'shape'):
            return ', '.join(str(c) for c in list(cols)[:12])
        t = repr(v)
    except Exception:
        return ''
    t = ' '.join(t.split())
    return t if len(t) <= 120 else t[:119] + '…'
SKIP = (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, types.MethodType, type)
def names():
    got = []
    for k, v in list(g.items()):
        if k.startswith('_') or isinstance(v, SKIP) or k in ('In', 'Out', 'exit', 'quit', 'get_ipython'):
            continue
        got.append({'name': k, 'type': type(v).__name__, 'size': size(v), 'value': look(v)})
        if len(got) >= 200:
            break
    return got
for line in sys.stdin:
    ask = json.loads(line)
    if ask.get('vars'):
        out.write(json.dumps({'vars': names()}) + '\n')
        out.flush()
        continue
    code = ask.get('code', '')
    buf = io.StringIO()
    images, result, tab, error = [], None, None, None
    try:
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            tree = ast.parse(code, '<cell>', 'exec')
            last = None
            if tree.body and isinstance(tree.body[-1], ast.Expr):
                last = ast.Expression(tree.body.pop().value)
            exec(compile(tree, '<cell>', 'exec'), g)
            if last is not None:
                value = eval(compile(last, '<cell>', 'eval'), g)
                if value is not None:
                    result = repr(value)
                    tab = table(value)
    except BaseException as e:
        tb = traceback.format_exception(type(e), e, e.__traceback__)
        error = {'ename': type(e).__name__, 'evalue': str(e), 'traceback': ''.join(t for t in tb if 'File "<string>"' not in t)}
    if 'matplotlib.pyplot' in sys.modules:
        try:
            plt = sys.modules['matplotlib.pyplot']
            for n in plt.get_fignums():
                b = io.BytesIO()
                # Twice as fine as it is shown, so a figure is sharp on every screen.
                f = plt.figure(n)
                f.savefig(b, format='png', bbox_inches='tight', dpi=2 * f.dpi, facecolor=f.get_facecolor())
                images.append(base64.b64encode(b.getvalue()).decode())
            plt.close('all')
        except Exception:
            pass
    out.write(json.dumps({'stdout': buf.getvalue(), 'result': result, 'table': tab, 'images': images, 'error': error}) + '\n')
    out.flush()
"#;

/// The Node driver: the same lines as Python's. Cells run in one `vm` context, so a top-level `const` or `function`
/// stays for the next cell; a cell's value is its last statement's, awaited when it is a promise. `require` and the
/// person's own modules work as in a script beside the notebook.
const NODE_DRIVER: &str = r#"
const vm = require('vm'), util = require('util'), path = require('path'), readline = require('readline');
const { createRequire } = require('module');
const ROWS = __ROWS__;
let buf = '';
const say = (...a) => { buf += util.format(...a) + '\n'; };
const quiet = { log: say, info: say, warn: say, error: say, debug: say, table: (v) => { buf += util.inspect(v) + '\n'; } };
const g = { console: quiet, require: createRequire(path.join(process.cwd(), 'notebook.js')), process, Buffer, URL, URLSearchParams, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval, clearInterval, structuredClone, fetch: globalThis.fetch };
g.globalThis = g;
const ctx = vm.createContext(g);
const cell = (v) => (v === null || v === undefined ? null : ['number', 'string', 'boolean'].includes(typeof v) ? (typeof v === 'number' && !Number.isFinite(v) ? null : v) : String(v));
function table(v) {
  if (!Array.isArray(v) || !v.length || !v.every((r) => r && typeof r === 'object' && !Array.isArray(r))) return null;
  const cols = [];
  for (const r of v) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  return { columns: cols, rows: v.slice(0, ROWS).map((r) => cols.map((c) => cell(r[c]))), total: v.length };
}
// A cell's top-level `const`, `let` and `class` are not properties of the context, so their names are kept from the
// cells to list them; `var` and `function` are, and are found there too.
const base = new Set(Object.keys(g));
const declared = new Set();
const DECL = /^(?:export\s+)?(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm;
function names() {
  const got = [];
  for (const n of new Set([...Object.keys(g).filter((k) => !base.has(k) && k !== 'globalThis'), ...declared])) {
    let v;
    try { v = new vm.Script(`typeof ${n} === 'undefined' ? undefined : ${n}`).runInContext(ctx); } catch { continue; }
    if (v === undefined || typeof v === 'function' || n.startsWith('_')) continue;
    const type = v === null ? 'null' : Array.isArray(v) ? 'Array' : typeof v === 'object' ? (v.constructor && v.constructor.name) || 'Object' : typeof v;
    const size = Array.isArray(v) || typeof v === 'string' ? (Array.isArray(v) ? String(v.length) : '') : v instanceof Map || v instanceof Set ? String(v.size) : '';
    let value = util.inspect(v, { depth: 1, breakLength: Infinity, maxArrayLength: 12, maxStringLength: 120 }).replace(/\s+/g, ' ');
    if (value.length > 120) value = value.slice(0, 119) + '…';
    got.push({ name: n, type, size, value });
    if (got.length >= 200) break;
  }
  return got;
}
const lines = readline.createInterface({ input: process.stdin });
(async () => {
  for await (const line of lines) {
    let code = '', ask = {};
    try { ask = JSON.parse(line); code = ask.code || ''; } catch {}
    if (ask.vars) { process.stdout.write(JSON.stringify({ vars: names() }) + '\n'); continue; }
    for (const m of code.matchAll(DECL)) declared.add(m[1]);
    buf = '';
    let result = null, tab = null, error = null;
    try {
      let value = new vm.Script(code, { filename: 'cell.js' }).runInContext(ctx);
      if (value && typeof value.then === 'function') value = await value;
      if (value !== undefined) { result = util.inspect(value, { depth: 4, breakLength: 100 }); tab = table(value); }
    } catch (e) {
      const err = e instanceof Error || (e && e.stack) ? e : new Error(String(e));
      const stack = String(err.stack || '').split('\n').filter((l) => !/node:|driver/.test(l)).join('\n');
      error = { ename: err.name || 'Error', evalue: err.message || String(e), traceback: stack };
    }
    process.stdout.write(JSON.stringify({ stdout: buf, result, table: tab, images: [], error }) + '\n');
  }
})();
"#;

/// The language a notebook's cells are written in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lang {
    Python,
    JavaScript,
}

impl Lang {
    /// From the notebook's kernel name or language (`python3`, `javascript`, `node`...): Python unless it says otherwise.
    pub fn of(name: &str) -> Lang {
        let n = name.to_ascii_lowercase();
        if n.contains("javascript") || n == "js" || n.contains("node") || n.contains("typescript") { Lang::JavaScript } else { Lang::Python }
    }
}

struct Kernel {
    lang: Lang,
    child: Arc<Mutex<Child>>,
    io: Arc<Mutex<(ChildStdin, BufReader<ChildStdout>)>>,
}

#[derive(Default)]
pub struct Notebooks {
    kernels: Mutex<HashMap<String, Arc<Kernel>>>,
}

fn kill(child: &Arc<Mutex<Child>>) {
    if let Ok(mut c) = child.lock() {
        let _ = c.kill();
        let _ = c.wait();
    }
}

/// Why a kernel ended by itself, when that can be told: the exit code it gave, waited for briefly.
fn ended_why(child: &Arc<Mutex<Child>>, lang: Lang) -> Option<String> {
    for _ in 0..20 {
        if let Some(status) = child.lock().ok()?.try_wait().ok()? {
            return Some(why_ended(status.code(), lang));
        }
        std::thread::sleep(std::time::Duration::from_millis(25));
    }
    None
}

/// The words for a kernel that ended with `code`. Only the Store's shortcut is told apart: a kernel stopped by hand
/// also ends with a code of its own on Windows.
fn why_ended(code: Option<i32>, lang: Lang) -> String {
    match (code, lang) {
        (Some(9009), Lang::Python) => "Python is not installed: Windows only has the Microsoft Store's shortcut to it. Install Python from python.org (or the Store), or add a .venv beside the notebook.".to_owned(),
        _ => "Stopped. The notebook's variables were cleared.".to_owned(),
    }
}

impl Notebooks {
    fn kernel(&self, dir: &Path, key: &str, lang: Lang) -> Result<Arc<Kernel>, String> {
        let mut all = self.kernels.lock().map_err(|_| "busy")?;
        if let Some(k) = all.get(key) {
            let alive = k.child.lock().map(|mut c| matches!(c.try_wait(), Ok(None))).unwrap_or(false);
            if alive && k.lang == lang {
                return Ok(Arc::clone(k));
            }
            // A notebook that changed language starts again in the new one.
            kill(&k.child);
            all.remove(key);
        }
        let rows = TABLE_ROWS.to_string();
        let mut cmd = match lang {
            Lang::Python => {
                let python = crate::code_debug::python(dir).ok_or("Python is not on this computer (install it from python.org, or add a .venv beside the notebook)")?;
                let mut cmd = Command::new(python);
                cmd.args(["-u", "-c", &DRIVER.replace("__ROWS__", &rows)]).env("MPLBACKEND", "Agg").env("PYTHONIOENCODING", "utf-8");
                cmd
            }
            Lang::JavaScript => {
                let node = crate::code_lsp::find_program(dir, "node").ok_or("Node.js is not on this computer (install it from nodejs.org)")?;
                let mut cmd = Command::new(node);
                cmd.args(["-e", &NODE_DRIVER.replace("__ROWS__", &rows)]);
                cmd
            }
        };
        cmd.current_dir(dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let name = if lang == Lang::Python { "Python" } else { "Node.js" };
        let mut child = cmd.spawn().map_err(|e| format!("{name} would not start: {e}"))?;
        let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else { return Err(format!("{name} would not start")) };
        let k = Arc::new(Kernel { lang, child: Arc::new(Mutex::new(child)), io: Arc::new(Mutex::new((input, BufReader::new(output)))) });
        all.insert(key.to_owned(), Arc::clone(&k));
        Ok(k)
    }

    /// Runs one Python cell in the notebook's kernel (started when there is none) and waits for what it gives back.
    pub fn run(&self, dir: &Path, key: &str, code: &str) -> Value {
        self.run_in(dir, key, Lang::Python, code)
    }

    /// Runs one cell in `lang` in the notebook's kernel (started, or started again in `lang`, when needed).
    pub fn run_in(&self, dir: &Path, key: &str, lang: Lang, code: &str) -> Value {
        let k = match self.kernel(dir, key, lang) {
            Ok(k) => k,
            Err(e) => return json!({ "ok": false, "message": e }),
        };
        let Ok(mut io) = k.io.lock() else { return json!({ "ok": false, "message": "busy" }) };
        let (input, output) = &mut *io;
        let mut line = json!({ "code": code }).to_string();
        line.push('\n');
        if input.write_all(line.as_bytes()).and_then(|()| input.flush()).is_err() {
            return json!({ "ok": false, "message": "the kernel stopped" });
        }
        let mut answer = String::new();
        match output.read_line(&mut answer) {
            Ok(n) if n > 0 => match serde_json::from_str::<Value>(&answer) {
                Ok(mut v) => {
                    v["ok"] = json!(true);
                    v
                }
                Err(_) => json!({ "ok": false, "message": "the kernel said something it should not" }),
            },
            // Stopped (or it ended): its variables are gone, and the next run starts a new one. A kernel that ended by
            // itself says why when it can: Windows' "python" with no Python installed is the Microsoft Store's
            // shortcut, which ends at once with 9009.
            _ => json!({ "ok": false, "stopped": true, "message": ended_why(&k.child, k.lang).unwrap_or_else(|| "Stopped. The notebook's variables were cleared.".to_owned()) }),
        }
    }

    /// The variables of a notebook's kernel, when it has one and no cell is running (`[]` otherwise: asking never
    /// starts a kernel or waits behind a cell).
    pub fn vars(&self, key: &str) -> Value {
        let k = self.kernels.lock().ok().and_then(|all| all.get(key).cloned());
        let Some(k) = k else { return json!({ "ok": true, "vars": [] }) };
        let Ok(mut io) = k.io.try_lock() else { return json!({ "ok": true, "vars": [], "busy": true }) };
        let (input, output) = &mut *io;
        if input.write_all(b"{\"vars\": true}\n").and_then(|()| input.flush()).is_err() {
            return json!({ "ok": true, "vars": [] });
        }
        let mut answer = String::new();
        match output.read_line(&mut answer).ok().filter(|n| *n > 0).and_then(|_| serde_json::from_str::<Value>(&answer).ok()) {
            Some(v) => json!({ "ok": true, "vars": v.get("vars").cloned().unwrap_or_else(|| json!([])) }),
            None => json!({ "ok": true, "vars": [] }),
        }
    }

    /// Stops a notebook's kernel, and with it a cell that is running.
    pub fn stop(&self, key: &str) -> Value {
        let k = self.kernels.lock().ok().and_then(|mut all| all.remove(key));
        if let Some(k) = k {
            kill(&k.child);
        }
        json!({ "ok": true })
    }

    pub fn stop_all(&self) {
        let all: Vec<Arc<Kernel>> = self.kernels.lock().map(|mut a| a.drain().map(|(_, k)| k).collect()).unwrap_or_default();
        for k in all {
            kill(&k.child);
        }
    }
}

impl Drop for Notebooks {
    fn drop(&mut self) {
        self.stop_all();
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_kernel_that_ends_by_itself_says_why() {
        assert!(super::why_ended(Some(9009), super::Lang::Python).starts_with("Python is not installed"));
        assert!(super::why_ended(Some(1), super::Lang::JavaScript).starts_with("Stopped."));
        assert!(super::why_ended(None, super::Lang::Python).starts_with("Stopped."));
    }

    use super::*;

    #[test]
    fn cells_share_a_kernel_and_give_back_output_values_and_errors() {
        let dir = tempfile::tempdir().unwrap();
        if crate::code_debug::python(dir.path()).is_none() {
            return;
        }
        let nb = Notebooks::default();
        let a = nb.run(dir.path(), "p/a.ipynb", "x = 6\nprint('hi')");
        assert_eq!(a["ok"], true);
        assert_eq!(a["stdout"], "hi\n");
        assert_eq!(a["result"], Value::Null);
        let b = nb.run(dir.path(), "p/a.ipynb", "x * 7");
        assert_eq!(b["result"], "42");
        let c = nb.run(dir.path(), "p/a.ipynb", "1 / 0");
        assert_eq!(c["error"]["ename"], "ZeroDivisionError");
        // Another notebook has a kernel of its own.
        let d = nb.run(dir.path(), "p/b.ipynb", "'x' in globals()");
        assert_eq!(d["result"], "False");
        nb.stop("p/a.ipynb");
        let e = nb.run(dir.path(), "p/a.ipynb", "'x' in globals()");
        assert_eq!(e["result"], "False");
        // A list of records comes back as a table too.
        let f = nb.run(dir.path(), "p/a.ipynb", "[{'city': 'Oslo', 'n': 2}, {'city': 'Rome', 'n': 3.5, 'sun': True}]");
        assert_eq!(f["table"]["columns"], json!(["city", "n", "sun"]));
        assert_eq!(f["table"]["rows"][0], json!(["Oslo", 2, null]));
        assert_eq!(f["table"]["total"], 2);
        // Its variables: values, not modules or functions; a notebook with no kernel has none (and none is started).
        nb.run(dir.path(), "p/a.ipynb", "import os\ndef f(): pass\nnums = [1, 2, 3]\nname = 'Oslo'");
        let v = nb.vars("p/a.ipynb");
        let vars = v["vars"].as_array().unwrap();
        let names: Vec<&str> = vars.iter().filter_map(|x| x["name"].as_str()).collect();
        assert_eq!(names, ["nums", "name"], "{v}");
        assert_eq!(vars[0]["type"], "list");
        assert_eq!(vars[0]["size"], "3");
        assert_eq!(vars[1]["value"], "'Oslo'");
        assert_eq!(nb.vars("p/none.ipynb")["vars"], json!([]));
        assert!(nb.kernels.lock().unwrap().get("p/none.ipynb").is_none());
    }

    #[test]
    fn javascript_cells_share_a_context_await_promises_and_give_tables() {
        let dir = tempfile::tempdir().unwrap();
        if crate::code_lsp::find_program(dir.path(), "node").is_none() {
            return;
        }
        let nb = Notebooks::default();
        let a = nb.run_in(dir.path(), "n.ipynb", Lang::JavaScript, "const x = 6; console.log('hi', x)");
        assert_eq!(a["ok"], true, "{a}");
        assert_eq!(a["stdout"], "hi 6\n");
        assert_eq!(a["result"], Value::Null);
        let b = nb.run_in(dir.path(), "n.ipynb", Lang::JavaScript, "Promise.resolve(x * 7)");
        assert_eq!(b["result"], "42");
        let c = nb.run_in(dir.path(), "n.ipynb", Lang::JavaScript, "[{a: 1, b: 'x'}, {a: 2}]");
        assert_eq!(c["table"]["columns"], json!(["a", "b"]));
        assert_eq!(c["table"]["rows"][1], json!([2, null]));
        let d = nb.run_in(dir.path(), "n.ipynb", Lang::JavaScript, "nope()");
        assert_eq!(d["error"]["ename"], "ReferenceError");
        // Its variables, `const` ones included; functions are left out.
        nb.run_in(dir.path(), "n.ipynb", Lang::JavaScript, "let list = [1, 2]; var city = 'Oslo'; function f() {}");
        let v = nb.vars("n.ipynb");
        let vars = v["vars"].as_array().unwrap();
        let find = |n: &str| vars.iter().find(|x| x["name"] == n).cloned();
        assert_eq!(find("x").unwrap()["value"], "6", "{v}");
        assert_eq!(find("list").unwrap()["size"], "2");
        assert_eq!(find("city").unwrap()["type"], "string");
        assert!(find("f").is_none());
        // Changing language starts again: JavaScript's names are gone.
        if crate::code_debug::python(dir.path()).is_some() {
            let e = nb.run_in(dir.path(), "n.ipynb", Lang::Python, "'x' in globals()");
            assert_eq!(e["result"], "False");
        }
        assert_eq!(Lang::of("javascript"), Lang::JavaScript);
        assert_eq!(Lang::of("python3"), Lang::Python);
    }
}
