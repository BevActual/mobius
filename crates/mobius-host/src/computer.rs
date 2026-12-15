//! Mobius using the computer itself, beyond its own apps (docs/design/computer-control.md).
//!
//! The window system's part (which windows there are, what controls a window has, opening an app) is done by the
//! native shell through [`Computer`]. This module holds what is the same on every system: the tools the model sees,
//! checking what it asks for, and turning a window's controls into text a model can read.
//!
//! It is off until the person turns on "Let Mobius use this computer" (the `computerUse` preference): only then are
//! these tools offered. Each tool names the app it acts in, and the core asks the person about each app the first
//! time ("Always for this app" covers that app only).
use serde_json::{Value, json};

pub const WINDOWS: &str = "computer.windows";
pub const READ: &str = "computer.read";
pub const OPEN: &str = "computer.open";
pub const FOCUS: &str = "computer.focus";

/// The most controls of one window given to the model at once.
pub const MAX_CONTROLS: usize = 400;
/// The longest name or value of a control given to the model.
const MAX_TEXT: usize = 200;

/// A window on the screen, as the window system lists it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Window {
    /// The window system's handle for it, stable while the window is open.
    pub id: u64,
    /// The program it belongs to, by its file name without the extension, lower case: "excel", "chrome".
    pub app: String,
    pub title: String,
    pub focused: bool,
    pub minimized: bool,
}

/// One control of a window (a button, a field, a list item), from the accessibility tree.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Control {
    /// How deep in the window's tree it is: 0 is the window itself.
    pub depth: u16,
    /// What kind of control it is, in plain words: "button", "edit", "list item".
    pub role: String,
    pub name: String,
    /// What it holds, for a field, a box or a slider. Never filled for a password field.
    pub value: Option<String>,
    /// Where it is on the screen: left, top, width, height in pixels.
    pub bounds: (i32, i32, i32, i32),
    pub enabled: bool,
    pub focused: bool,
    /// A password field: its value is never read, whatever the system offers.
    pub password: bool,
}

/// What only the window system can do. Each call can fail with words for the model ("That window has closed.").
pub trait Computer: Send + Sync {
    /// The windows a person could switch to, front first.
    fn windows(&self) -> Result<Vec<Window>, String>;
    /// The controls of one window, in tree order, at most `limit` of them.
    fn read(&self, window: u64, limit: usize) -> Result<Vec<Control>, String>;
    /// Start an app by its name ("excel", "notepad", "Microsoft Word"), or bring it forward if it is running.
    fn open(&self, app: &str) -> Result<(), String>;
    /// Bring a window to the front.
    fn focus(&self, window: u64) -> Result<(), String>;
}

pub fn is_computer_tool(name: &str) -> bool {
    matches!(name, WINDOWS | READ | OPEN | FOCUS)
}

pub fn tool_descriptions() -> Vec<Value> {
    let app = json!({ "type": "string", "description": "The app, as computer.windows names it (\"excel\", \"chrome\")." });
    let window = json!({ "type": "integer", "description": "The window's id, as computer.windows gives it." });
    vec![
        json!({ "name": WINDOWS, "capability": "computer.list",
            "description": "List the windows open on this computer, front first: each one's app, title and id. Use it before reading or acting in another program.",
            "input_schema": { "type": "object", "properties": {} } }),
        json!({ "name": READ, "capability": "computer.read", "resource_arg": "app",
            "description": "Read one window of another program: its controls (buttons, fields, lists, text) with their names, values and positions, as an indented outline. Password fields are listed without their value. Use this to see what is on screen in that program.",
            "input_schema": { "type": "object", "properties": { "app": app, "window": window }, "required": ["app", "window"] } }),
        json!({ "name": OPEN, "capability": "computer.open", "resource_arg": "app",
            "description": "Start a program on this computer, or bring it forward if it is already running.",
            "input_schema": { "type": "object", "properties": { "app": { "type": "string", "description": "The program's name: \"excel\", \"notepad\", \"Microsoft Word\"." } }, "required": ["app"] } }),
        json!({ "name": FOCUS, "capability": "computer.focus", "resource_arg": "app",
            "description": "Bring one window of another program to the front.",
            "input_schema": { "type": "object", "properties": { "app": app, "window": window }, "required": ["app", "window"] } }),
    ]
}

/// Run one of the tools. `computer` is the window system; `None` where Mobius cannot use the computer.
pub fn run(computer: &dyn Computer, tool: &str, args: &Value) -> Result<String, String> {
    match tool {
        WINDOWS => Ok(windows_text(&computer.windows()?)),
        OPEN => {
            let app = text_arg(args, "app")?;
            computer.open(app)?;
            Ok(format!("Opened {app}. Use computer.windows to find its window."))
        }
        READ | FOCUS => {
            let window = find_window(computer, args)?;
            if tool == FOCUS {
                computer.focus(window.id)?;
                return Ok(format!("Brought \"{}\" ({}) to the front.", window.title, window.app));
            }
            let controls = computer.read(window.id, MAX_CONTROLS + 1)?;
            Ok(controls_text(&window, &controls))
        }
        _ => Err("unknown tool".into()),
    }
}

fn text_arg<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).ok_or_else(|| format!("{key} is needed"))
}

/// The window named, checked to belong to the app named: the person allowed that app, so a window of another one is
/// not read under its name.
fn find_window(computer: &dyn Computer, args: &Value) -> Result<Window, String> {
    let app = text_arg(args, "app")?;
    let id = args.get("window").and_then(Value::as_u64).ok_or("window is needed: its id, as computer.windows gives it")?;
    let window = computer.windows()?.into_iter().find(|w| w.id == id).ok_or("That window has closed. Use computer.windows to see what is open now.")?;
    if !same_app(&window.app, app) {
        return Err(format!("That window belongs to {}, not {app}.", window.app));
    }
    Ok(window)
}

/// Whether the app a window belongs to is the one named: "excel" and "EXCEL.EXE" are the same app.
pub fn same_app(window_app: &str, named: &str) -> bool {
    let plain = |s: &str| {
        let s = s.trim().to_lowercase();
        s.strip_suffix(".exe").map(str::to_owned).unwrap_or(s)
    };
    plain(window_app) == plain(named)
}

fn cut(text: &str) -> String {
    let one_line: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if one_line.chars().count() <= MAX_TEXT { one_line } else { format!("{}…", one_line.chars().take(MAX_TEXT).collect::<String>()) }
}

pub fn windows_text(windows: &[Window]) -> String {
    if windows.is_empty() {
        return "No windows are open.".into();
    }
    let mut out = String::from("Windows, front first:\n");
    for w in windows {
        let state = match (w.focused, w.minimized) {
            (true, _) => " (in front)",
            (_, true) => " (minimised)",
            _ => "",
        };
        out.push_str(&format!("- {} \"{}\" window {}{state}\n", w.app, cut(&w.title), w.id));
    }
    out
}

/// A window's controls as an indented outline, one per line: role, "name", = value, [where], and its state.
pub fn controls_text(window: &Window, controls: &[Control]) -> String {
    let mut out = format!("{} \"{}\" window {}:\n", window.app, cut(&window.title), window.id);
    for c in controls.iter().take(MAX_CONTROLS) {
        let mut line = "  ".repeat(usize::from(c.depth.min(30)));
        line.push_str(&c.role);
        if !c.name.trim().is_empty() {
            line.push_str(&format!(" \"{}\"", cut(&c.name)));
        }
        if c.password {
            line.push_str(" (password field, not read)");
        } else if let Some(value) = c.value.as_deref().filter(|v| !v.trim().is_empty()) {
            line.push_str(&format!(" = \"{}\"", cut(value)));
        }
        let (x, y, w, h) = c.bounds;
        line.push_str(&format!(" [{x},{y} {w}x{h}]"));
        if !c.enabled {
            line.push_str(" disabled");
        }
        if c.focused {
            line.push_str(" focused");
        }
        out.push_str(&line);
        out.push('\n');
    }
    if controls.len() > MAX_CONTROLS {
        out.push_str(&format!("… and more controls not shown (the first {MAX_CONTROLS} are above).\n"));
    }
    out
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    struct Fake {
        windows: Vec<Window>,
        controls: Vec<Control>,
        did: Mutex<Vec<String>>,
    }
    impl Computer for Fake {
        fn windows(&self) -> Result<Vec<Window>, String> {
            Ok(self.windows.clone())
        }
        fn read(&self, window: u64, limit: usize) -> Result<Vec<Control>, String> {
            self.did.lock().unwrap().push(format!("read {window}"));
            Ok(self.controls.iter().take(limit).cloned().collect())
        }
        fn open(&self, app: &str) -> Result<(), String> {
            self.did.lock().unwrap().push(format!("open {app}"));
            Ok(())
        }
        fn focus(&self, window: u64) -> Result<(), String> {
            self.did.lock().unwrap().push(format!("focus {window}"));
            Ok(())
        }
    }

    fn fake() -> Fake {
        Fake {
            windows: vec![
                Window { id: 11, app: "excel".into(), title: "Budget.xlsx - Excel".into(), focused: true, minimized: false },
                Window { id: 22, app: "notepad".into(), title: "todo.txt".into(), focused: false, minimized: true },
            ],
            controls: vec![
                Control { depth: 1, role: "edit".into(), name: "Amount".into(), value: Some("42.50".into()), bounds: (10, 20, 100, 24), enabled: true, focused: true, password: false },
                Control { depth: 1, role: "edit".into(), name: "PIN".into(), value: Some("1234".into()), bounds: (10, 50, 100, 24), enabled: true, focused: false, password: true },
                Control { depth: 2, role: "button".into(), name: "Submit".into(), value: None, bounds: (10, 80, 60, 24), enabled: false, focused: false, password: false },
            ],
            did: Mutex::new(Vec::new()),
        }
    }

    #[test]
    fn windows_are_listed_with_app_title_and_id() {
        let text = run(&fake(), WINDOWS, &json!({})).unwrap();
        assert!(text.contains("- excel \"Budget.xlsx - Excel\" window 11 (in front)"));
        assert!(text.contains("- notepad \"todo.txt\" window 22 (minimised)"));
    }

    #[test]
    fn a_window_reads_as_an_outline_and_a_password_is_never_given() {
        let text = run(&fake(), READ, &json!({ "app": "EXCEL.EXE", "window": 11 })).unwrap();
        assert!(text.contains("  edit \"Amount\" = \"42.50\" [10,20 100x24] focused"));
        assert!(text.contains("    button \"Submit\" [10,80 60x24] disabled"));
        assert!(text.contains("edit \"PIN\" (password field, not read)"));
        assert!(!text.contains("1234"));
    }

    #[test]
    fn a_window_of_another_app_is_not_read_under_the_allowed_apps_name() {
        let f = fake();
        assert_eq!(run(&f, READ, &json!({ "app": "excel", "window": 22 })).unwrap_err(), "That window belongs to notepad, not excel.");
        assert!(run(&f, READ, &json!({ "app": "excel", "window": 99 })).unwrap_err().contains("has closed"));
        assert!(f.did.lock().unwrap().is_empty(), "nothing was read");
    }

    #[test]
    fn open_and_focus_reach_the_window_system() {
        let f = fake();
        run(&f, OPEN, &json!({ "app": "notepad" })).unwrap();
        run(&f, FOCUS, &json!({ "app": "notepad", "window": 22 })).unwrap();
        assert_eq!(*f.did.lock().unwrap(), ["open notepad", "focus 22"]);
        assert!(run(&f, OPEN, &json!({ "app": "  " })).is_err());
    }

    #[test]
    fn a_long_window_is_cut_short_and_says_so() {
        let mut f = fake();
        f.controls = (0..MAX_CONTROLS + 5).map(|i| Control { depth: 1, role: "text".into(), name: format!("line {i}"), enabled: true, ..Control::default() }).collect();
        let text = run(&f, READ, &json!({ "app": "excel", "window": 11 })).unwrap();
        assert!(text.contains(&format!("line {}", MAX_CONTROLS - 1)));
        assert!(!text.contains(&format!("line {MAX_CONTROLS}\"")));
        assert!(text.contains("and more controls not shown"));
    }

    #[test]
    fn every_tool_but_the_list_names_its_app_so_each_app_is_asked_about_once() {
        for tool in tool_descriptions() {
            if tool["name"] != WINDOWS {
                assert_eq!(tool["resource_arg"], "app", "{}", tool["name"]);
            }
        }
    }
}
