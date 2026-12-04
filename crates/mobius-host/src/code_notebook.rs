//! Notebooks in Code: each open notebook (`.ipynb`) has a kernel of its own, a Python process that runs its cells one at
//! a time in one shared namespace, so a cell sees what earlier ones defined. The kernel is a short driver Mobius writes
//! (no Jupyter needed): a cell's printed output, the value of its last expression, matplotlib figures as PNG and any
//! error come back as one line of JSON.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex};

/// The driver: reads `{"code": ...}` lines, answers `{"stdout", "result", "images", "error"}` lines.
const DRIVER: &str = r#"
import sys, json, io, traceback, contextlib, base64, ast
g = {'__name__': '__main__'}
out = sys.stdout
for line in sys.stdin:
    code = json.loads(line).get('code', '')
    buf = io.StringIO()
    images, result, error = [], None, None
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
    except BaseException as e:
        tb = traceback.format_exception(type(e), e, e.__traceback__)
        error = {'ename': type(e).__name__, 'evalue': str(e), 'traceback': ''.join(t for t in tb if 'File "<string>"' not in t)}
    if 'matplotlib.pyplot' in sys.modules:
        try:
            plt = sys.modules['matplotlib.pyplot']
            for n in plt.get_fignums():
                b = io.BytesIO()
                plt.figure(n).savefig(b, format='png', bbox_inches='tight')
                images.append(base64.b64encode(b.getvalue()).decode())
            plt.close('all')
        except Exception:
            pass
    out.write(json.dumps({'stdout': buf.getvalue(), 'result': result, 'images': images, 'error': error}) + '\n')
    out.flush()
"#;

struct Kernel {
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

impl Notebooks {
    fn kernel(&self, dir: &Path, key: &str) -> Result<Arc<Kernel>, String> {
        let mut all = self.kernels.lock().map_err(|_| "busy")?;
        if let Some(k) = all.get(key) {
            let alive = k.child.lock().map(|mut c| matches!(c.try_wait(), Ok(None))).unwrap_or(false);
            if alive {
                return Ok(Arc::clone(k));
            }
            all.remove(key);
        }
        let python = crate::code_debug::python(dir).ok_or("Python is not on this computer (install it from python.org, or add a .venv to the project)")?;
        let mut cmd = Command::new(python);
        cmd.args(["-u", "-c", DRIVER]).current_dir(dir).env("MPLBACKEND", "Agg").env("PYTHONIOENCODING", "utf-8").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let mut child = cmd.spawn().map_err(|e| format!("Python would not start: {e}"))?;
        let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else { return Err("Python would not start".into()) };
        let k = Arc::new(Kernel { child: Arc::new(Mutex::new(child)), io: Arc::new(Mutex::new((input, BufReader::new(output)))) });
        all.insert(key.to_owned(), Arc::clone(&k));
        Ok(k)
    }

    /// Runs one cell in the notebook's kernel (started when there is none) and waits for what it gives back.
    pub fn run(&self, dir: &Path, key: &str, code: &str) -> Value {
        let k = match self.kernel(dir, key) {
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
            // Stopped (or it ended): its variables are gone, and the next run starts a new one.
            _ => json!({ "ok": false, "stopped": true, "message": "Stopped. The notebook's variables were cleared." }),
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
    }
}
