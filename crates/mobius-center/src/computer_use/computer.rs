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
/// The program the person is in (the window in front, when it isn't Mobius) with its controls: read before the model
/// is first asked in a Mobius Live turn, so the first thing the model does can be the step itself.
pub const FRONT: &str = "computer.front";
pub const READ: &str = "computer.read";
pub const OPEN: &str = "computer.open";
pub const FOCUS: &str = "computer.focus";
/// A picture of a window, with its controls marked and numbered, for when the outline says little.
pub const LOOK: &str = "computer.look";
/// Point something out on the real screen: a ring round a control and a short label, for a few seconds.
pub const POINT: &str = "computer.point";
pub const CLICK: &str = "computer.click";
/// A click at a point, for what is drawn without controls (a game board, a canvas, a map). Apart from computer.click
/// so that computer.click can require a control's name: with the name optional, a small local model left it out of
/// most clicks (5 of 8 named it on the PC; 8 of 8 once it was required), then copied its own nameless clicks.
pub const CLICK_AT: &str = "computer.click_at";
pub const TYPE: &str = "computer.type";
pub const KEYS: &str = "computer.keys";
pub const SCROLL: &str = "computer.scroll";
/// Several clicks, typing, keys and scrolls in one window, one after another, each checked as it goes: one model call
/// for a run of steps whose outcome is clear (fill a form, open a menu and pick an item), instead of one per step.
pub const STEPS: &str = "computer.steps";
/// The most steps in one computer.steps.
pub const MAX_STEPS: usize = 8;
/// A click that sends, pays, deletes or confirms: asked about every time (a floor in the core).
pub const COMMIT: &str = "computer.commit";

/// The longest text typed in one call.
pub const MAX_TYPED: usize = 4000;

/// The most controls of one window given to the model at once.
pub const MAX_CONTROLS: usize = 400;
/// The longest name or value of a control given to the model.
const MAX_TEXT: usize = 200;

/// What a check box holds.
pub const TICKED: &str = "ticked";
pub const NOT_TICKED: &str = "not ticked";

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
    /// What it holds, for a field, a box or a slider; `TICKED` or `NOT_TICKED` for a check box. Never filled for a password field.
    pub value: Option<String>,
    /// Where it is on the screen: left, top, width, height in pixels.
    pub bounds: (i32, i32, i32, i32),
    pub enabled: bool,
    pub focused: bool,
    /// A password field: its value is never read, whatever the system offers.
    pub password: bool,
}

/// What a click or typing is aimed at: a control found by its name (and kind, and which of several with that name),
/// or a point on the screen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    Control { name: String, role: Option<String>, index: usize },
    Point { x: i32, y: i32 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Button {
    Left,
    Right,
}

/// One thing Mobius does in a window.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Action {
    /// Press a control: by its own action where it has one (a button's Invoke, a box's Toggle), else a mouse click.
    Click { target: Target, button: Button, double: bool },
    /// Type text, into the control named (filling it) or where the keyboard is.
    Type { target: Option<Target>, text: String },
    /// Press keys together, modifiers first: ["ctrl", "s"].
    /// `asked` once the person said yes to these very keys.
    Keys { keys: Vec<String>, asked: bool },
    /// Scroll the wheel over a control or point, by lines: positive is down or right.
    Scroll { target: Target, lines: i32, sideways: bool },
}

/// What the person did with their own hands while Mobius was acting.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Person {
    /// They moved the mouse or pressed a key: Mobius pauses, as Take over does.
    TookOver,
    /// They pressed Esc twice: Mobius stops.
    Stopped,
}

/// What the person did with their own hands while Mobius watches a job (watching.rs).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Hand {
    Click { at: (i32, i32), window: u64, right: bool, double: bool },
    /// Enter, Tab, Esc, Delete, or a combination with Ctrl, Alt or the Windows key. Never what is typed letter by letter.
    Keys(Vec<String>),
}

/// What the screen shows while Mobius acts: the frame, and its pointer with a label where it is acting. Or, when it
/// points something out (`hold`), no frame: the pointer and label, and a ring round `area`, held for that long.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Mark {
    pub point: Option<(i32, i32)>,
    pub label: String,
    /// The control pointed at, left, top, width, height on the screen: a ring is drawn round it.
    pub area: Option<(i32, i32, i32, i32)>,
    /// Pointing, not acting: how long it stays on the screen.
    pub hold: Option<std::time::Duration>,
    /// What the person pointed at while they spoke, in order, each with its name: a ring in Mobius's colors goes round
    /// the last, and a quieter one round those before it.
    pub meant: Vec<((i32, i32, i32, i32), String)>,
}

/// A picture of a window as the screen shows it: where its top left corner is on the screen, its size in pixels, and
/// its pixels as red, green, blue, alpha, row by row from the top.
#[derive(Debug, Clone, PartialEq)]
pub struct Shot {
    pub left: i32,
    pub top: i32,
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
    /// How large the program draws itself, as a share of its size on the screen. Not 1 for a program that doesn't know
    /// this screen's scale: Windows enlarges it on the screen, but its picture can come out at its own size.
    pub own_scale: f32,
}

/// Where a picture of a window was taken on the screen, its size there, and how much smaller it was sent.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Seen {
    pub left: i32,
    pub top: i32,
    pub width: u32,
    pub height: u32,
    pub scale: f32,
}

impl Seen {
    /// A point on the picture, as a point on the screen.
    fn on_screen(&self, x: i32, y: i32) -> (i32, i32) {
        let s = if self.scale > 0.0 { self.scale } else { 1.0 };
        (self.left + (x as f32 / s).round() as i32, self.top + (y as f32 / s).round() as i32)
    }
    fn holds(&self, (x, y): (i32, i32)) -> bool {
        x >= self.left && y >= self.top && x < self.left + self.width as i32 && y < self.top + self.height as i32
    }
}

static LOOKS: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<u64, Seen>>> = std::sync::LazyLock::new(Default::default);

/// What only the window system can do. Each call can fail with words for the model ("That window has closed.").
pub trait Computer: Send + Sync {
    /// The control a target is, in the window (the control under a point, for a point).
    fn find(&self, _window: u64, _target: &Target) -> Result<Control, String> {
        Err(NO_ACTING.into())
    }
    /// The control text for a target goes into: the target itself, or the field it is the label of. The label's words are
    /// often what is asked for ("Shed notes"), and typing at them went to whatever box had the keyboard.
    fn find_field(&self, window: u64, target: &Target) -> Result<Control, String> {
        let control = self.find(window, target)?;
        if only_words(&control) { Err(not_a_field(&control)) } else { Ok(control) }
    }
    /// Do one thing in the window, bringing it to the front first.
    fn act(&self, _window: u64, _action: &Action) -> Result<(), String> {
        Err(NO_ACTING.into())
    }
    /// Where the person's pointer is on the screen, and the window it is over. `None` when that is Mobius's own.
    fn pointer(&self) -> Option<((i32, i32), u64)> {
        None
    }
    /// Show the frame and pointer while Mobius acts, or take them away (`None`).
    fn show(&self, _mark: Option<&Mark>) {}
    /// A picture of the window as it is on the screen now.
    fn capture(&self, _window: u64) -> Result<Shot, String> {
        Err("Mobius cannot take pictures of windows on this system yet. Use computer.read.".into())
    }
    /// Keep where the last picture of a window was taken and how it was scaled, so a point measured on it can be put
    /// on the screen. Kept for the whole program; a fake keeps its own.
    fn saw(&self, window: u64, seen: Seen) {
        if let Ok(mut looks) = LOOKS.lock() {
            if looks.len() > 64 {
                looks.clear();
            }
            looks.insert(window, seen);
        }
    }
    /// The last picture of a window, as `saw` kept it.
    fn seen(&self, window: u64) -> Option<Seen> {
        LOOKS.lock().ok()?.get(&window).copied()
    }
    /// How often to look again after acting, and for how long at most, while waiting for the window to change.
    fn settle_times(&self) -> (std::time::Duration, std::time::Duration) {
        (std::time::Duration::from_millis(SETTLE_POLL_MS), std::time::Duration::from_millis(SETTLE_MOST_MS))
    }
    /// Whether this computer hears programs say they changed (Windows' accessibility events), so the wait after a
    /// step can end soon after the last of them instead of polling the window until it holds still.
    fn hears_changes(&self) -> bool {
        false
    }
    /// When the program acted in last said something in it changed, since the last step began.
    fn last_change(&self, _window: u64) -> Option<std::time::Instant> {
        None
    }
    /// Start telling `on_person` when the person's own mouse or keyboard is used while Mobius acts.
    fn watch(&self, _on_person: std::sync::Arc<dyn Fn(Person) + Send + Sync>) {}
    /// Tell `on_hand` each click and key combination of the person's own, or stop (`None`).
    fn record(&self, _on_hand: Option<std::sync::Arc<dyn Fn(Hand) + Send + Sync>>) {}
    /// The windows a person could switch to, front first.
    fn windows(&self) -> Result<Vec<Window>, String>;
    /// The controls of one window, in tree order, at most `limit` of them.
    fn read(&self, window: u64, limit: usize) -> Result<Vec<Control>, String>;
    /// Every field of the window that could hold a password, wherever it is in the outline and however long that is:
    /// `look` covers those in its picture. An error when that can't be known for sure; then no picture is given.
    fn fields(&self, window: u64) -> Result<Vec<Control>, String> {
        let controls = self.read(window, MAX_CONTROLS)?;
        if controls.len() >= MAX_CONTROLS {
            return Err("It has more controls than can be read at once.".into());
        }
        Ok(fields_of(&controls))
    }
    /// Start an app by its name ("excel", "notepad", "Microsoft Word"), or bring it forward if it is running.
    fn open(&self, app: &str) -> Result<(), String>;
    /// Bring a window to the front.
    fn focus(&self, window: u64) -> Result<(), String>;
    /// The control with the keyboard in the window. The outline's own focused flag can point at the page around a
    /// field (Edge, on the PC), so a shell that can ask Windows for the focused element says so here.
    fn focused(&self, window: u64) -> Option<Control> {
        self.read(window, MAX_CONTROLS).ok()?.into_iter().find(|c| c.focused)
    }
    /// The control keys go to now, while the window is in front. A combo box that only offers its choices, and can't be
    /// typed in, is a `CHOICES` here.
    fn keyboard(&self, window: u64) -> Option<Control> {
        self.focused(window)
    }
    /// The control with this exact name, found even where it is scrolled out of view, scrolled into view and read
    /// again (UI Automation's ScrollItem pattern). `None` when the shell can't, or there isn't exactly one: a reflex
    /// then scrolls the list itself.
    fn reveal(&self, _window: u64, _name: &str) -> Option<Control> {
        None
    }
}

thread_local! {
    /// Why the last reflex on this thread went to the model, for its turn-timings row.
    static REFLEX_MISS: std::cell::RefCell<Option<String>> = const { std::cell::RefCell::new(None) };
}

fn missed(why: impl Into<String>) {
    REFLEX_MISS.with(|m| *m.borrow_mut() = Some(why.into()));
}

/// Why the last reflex on this thread was handed to the model, once.
#[must_use]
pub fn take_reflex_miss() -> Option<String> {
    REFLEX_MISS.with(|m| m.borrow_mut().take())
}

/// After acting, the window is read again this often until it changes and then holds still for `SETTLE_QUIET_MS`, for
/// at most `SETTLE_MOST_MS`. Looking often, and finishing as soon as the window holds still, is a good part of what
/// makes a step feel instant (docs/design/instant.md): it was 150 ms between looks, one look still and 2 s at most.
/// A step that changes nothing the outline shows (a game drawn on a canvas, a scroll at the end) waits the whole time,
/// so it is short: on Andrew's PC a click's change showed within 0.3 to 0.4 s, while steps that changed nothing cost
/// 1.3 to 1.6 s at 1.2 s. A program slower than this is read again by the model, which the message says.
const SETTLE_POLL_MS: u64 = 40;
const SETTLE_MOST_MS: u64 = 700;
/// How long the window must look the same, after it changed, to count as still (at least one more look).
const SETTLE_QUIET_MS: u64 = 100;
/// The most lines of what changed given back after acting.
const MAX_CHANGES: usize = 12;

/// The most things numbered on a picture of a web page.
const MAX_PAGE_MARKS: usize = 120;
/// The most controls marked and numbered on a picture.
const MAX_MARKS: usize = 60;
/// A picture's longest side, in pixels, and the most bytes it may be once encoded (it goes to the model as text).
const LOOK_EDGE: u32 = 1280;
const LOOK_BYTES: usize = 600_000;

/// How long a pointed-out control stays ringed on the screen.
const POINT_HOLD_SECS: u64 = 8;

const NO_ACTING: &str = "Mobius cannot act in other programs on this system yet.";

pub fn is_computer_tool(name: &str) -> bool {
    matches!(name, WINDOWS | FRONT | READ | LOOK | POINT | OPEN | FOCUS | CLICK | CLICK_AT | TYPE | KEYS | SCROLL | STEPS | COMMIT)
}

/// The tools that change something in another program (all but looking).
pub fn is_acting_tool(name: &str) -> bool {
    matches!(name, CLICK | CLICK_AT | TYPE | KEYS | SCROLL | STEPS | COMMIT)
}

/// Words on a control that mean pressing it sends, pays, deletes, installs or confirms something: those go through
/// computer.commit, which the person is asked about every time.
const RISKY: &[&str] = &[
    "send", "submit", "pay", "purchase", "buy", "order", "checkout", "check out", "delete", "remove", "erase", "uninstall", "install", "transfer",
    "confirm", "sign", "publish", "post", "share", "reply", "forward", "accept", "approve", "format", "reset", "empty", "discard", "wipe", "donate", "subscribe",
];

/// Whether a control with this name commits something, by its words ("Send", "Place order", "Delete forever").
pub fn is_risky(name: &str) -> bool {
    let lower = name.to_lowercase();
    let words: Vec<&str> = lower.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
    RISKY.iter().any(|risky| {
        let parts: Vec<&str> = risky.split(' ').collect();
        words.windows(parts.len()).any(|w| w == parts.as_slice())
    })
}

/// Key names Mobius may press. Letters, digits and these.
const KEY_NAMES: &[&str] = &[
    "ctrl", "shift", "alt", "win", "enter", "tab", "esc", "escape", "space", "backspace", "delete", "home", "end", "pageup", "pagedown", "up", "down", "left", "right", "insert",
    "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
];

/// "Ctrl+Shift+S" as key names, modifiers first, checked: at most four keys, each known.
pub fn parse_keys(keys: &str) -> Result<Vec<String>, String> {
    let parts: Vec<String> = keys.split('+').map(|k| k.trim().to_lowercase()).filter(|k| !k.is_empty()).collect();
    if parts.is_empty() || parts.len() > 4 {
        return Err("keys is one combination of up to four keys, such as \"ctrl+s\" or \"enter\".".into());
    }
    for key in &parts {
        let single = key.chars().count() == 1 && key.chars().all(|c| c.is_ascii_alphanumeric() || ",./;'[]-=`\\".contains(c));
        if !single && !KEY_NAMES.contains(&key.as_str()) {
            return Err(format!("\"{key}\" is not a key Mobius knows. Use names such as ctrl, shift, alt, enter, tab, esc, f5, or one letter."));
        }
    }
    Ok(parts)
}

/// Keys that send, delete or close without asking in common programs: they go through the person each time.
fn risky_keys(keys: &[String]) -> bool {
    let has = |k: &str| keys.iter().any(|x| x == k);
    (has("ctrl") && has("enter")) || (has("alt") && has("s")) || has("delete") || (has("alt") && has("f4")) || (has("ctrl") && has("d") && has("shift"))
}

/// The kind of a combo box that can't be typed in (`Computer::keyboard`).
pub const CHOICES: &str = "drop-down list";

/// The kind of a web page when none of its fields has the keyboard (`Computer::keyboard`).
pub const PAGE: &str = "page";

/// Whether a control only shows something, so that nothing can be typed in it.
pub fn only_words(control: &Control) -> bool {
    matches!(control.role.as_str(), "text" | "image" | "tooltip" | "separator" | "title bar" | "status bar" | "progress bar")
}

/// Why nothing is typed in a control that only shows something.
pub fn not_a_field(control: &Control) -> String {
    format!("Nothing was typed: {} is not a field, and no field says it is its label. Read the window for the field's own name, or click in the field and type with no \"control\".", described(control))
}

/// What a field held before typing, when it no longer does, so it can be said and put back.
fn replaced(before: Option<&str>, now: Option<&str>) -> String {
    const MOST: usize = 1000;
    let (Some(before), Some(now)) = (before.map(str::trim), now) else { return String::new() };
    if before.is_empty() || now.contains(before) {
        return String::new();
    }
    let kept: String = before.chars().take(MOST).collect();
    let more = if kept.len() < before.len() { "… (its start)" } else { "" };
    format!(" This replaced what was there: \"{kept}\"{more}. Tell the person if they didn't ask for that.")
}

/// Whether keys can take words out of a field: rubbing out, cutting, and pasting over what is selected.
fn takes_words_out(keys: &[String]) -> bool {
    match keys.last().map(String::as_str) {
        Some("backspace" | "delete") => true,
        Some("x" | "v") => keys.len() == 2 && keys[0] == "ctrl",
        _ => false,
    }
}

/// What keys took out of a field, when it was more than a letter, so it can be said and put back.
fn removed(before: &str, now: &str) -> String {
    const MOST: usize = 1000;
    let (was, is): (Vec<char>, Vec<char>) = (before.chars().collect(), now.chars().collect());
    let start = was.iter().zip(&is).take_while(|(a, b)| a == b).count();
    let end = was[start..].iter().rev().zip(is[start..].iter().rev()).take_while(|(a, b)| a == b).count();
    let gone: String = was[start..was.len() - end].iter().collect();
    let gone = gone.trim();
    if gone.chars().count() < 2 {
        return String::new();
    }
    let kept: String = gone.chars().take(MOST).collect();
    let more = if kept.len() < gone.len() { "… (its start)" } else { "" };
    format!(" This took out: \"{kept}\"{more}. Tell the person if they didn't ask for that.")
}

/// Whether text may be typed at the control that has the keyboard, asked before a key is sent. Anywhere but in a field
/// the keys do something: a space presses a button or ticks a box, a letter picks from a list or is a button's
/// shortcut. Figures and signs alone may go to a button, as on a calculator. What draws itself (a canvas, a game, a
/// sheet's cells) takes keys as it always did.
pub fn takes_text(control: &Control, text: &str) -> Result<(), String> {
    if control.password {
        return Err("That is a password field. Mobius never types passwords: ask the person to type it themselves.".into());
    }
    let presses = match control.role.as_str() {
        "button" => text.chars().any(|c| c.is_alphabetic() || c.is_whitespace()),
        CHOICES | "split button" | "check box" | "radio button" | "link" | "menu" | "menu bar" | "menu item" | "tabs" | "tab" | "list" | "list item" | "tree" | "tree item" | "slider" => true,
        _ => false,
    };
    if !presses {
        return Ok(());
    }
    Err(format!("Nothing was typed: the keyboard is on {}, where typing would press or change it. Name the field to fill in \"control\", or click it first.", described(control)))
}

/// Whether keys may be pressed at the control that has the keyboard without asking: Enter and Space press it, so on one
/// that sends, pays or deletes they go through the person, as a click there does.
pub fn takes_keys(control: &Control, keys: &[String]) -> Result<(), String> {
    let field = matches!(control.role.as_str(), "edit" | "combo box");
    if field || !is_pressable(&control.role) || !is_risky(&control.name) || !keys.iter().any(|k| k == "enter" || k == "space") {
        return Ok(());
    }
    Err(format!("Nothing was pressed: the keyboard is on {}, which {} would press. Use computer.commit with these keys, so the person is asked first.", described(control), keys.join("+")))
}

/// The properties of a tool aimed at a control or a point, with its own beside them.
fn target_props(app: &Value, window: &Value, own: Value) -> Value {
    let mut props = json!({ "app": app, "window": window,
        "control": { "type": "string", "description": "The control's name, as computer.read shows it." },
        "role": { "type": "string", "description": "Its kind as computer.read shows it (\"button\", \"edit\"), when several share the name." },
        "index": { "type": "integer", "description": "Which of several with that name and kind, from 1." },
        "x": { "type": "integer" }, "y": { "type": "integer" } });
    if let (Some(p), Some(o)) = (props.as_object_mut(), own.as_object()) {
        p.extend(o.clone());
    }
    props
}

pub fn tool_descriptions() -> Vec<Value> {
    let aim = "Aim with control (and role or index when several share the name), or with x and y on the screen.";
    let app = json!({ "type": "string", "description": "The app, as computer.windows names it (\"excel\", \"chrome\")." });
    let window = json!({ "type": "integer", "description": "The window's id, as computer.windows gives it." });
    vec![
        json!({ "name": WINDOWS, "capability": "computer.list",
            "description": "List the windows open on this computer, front first: each one's app, title and id. Use it before reading or acting in another program.",
            "input_schema": { "type": "object", "properties": {} } }),
        json!({ "name": FRONT, "capability": "computer.read",
            "description": "The program the person is working in now (the window in front, when it is not Mobius), with its controls as computer.read gives them, what their pointer is on, and the other windows open. Mobius Live gives it with what the person says, so you can act at once; when they add \"this\" or \"that\" while you work, call it to see what they point at.",
            "input_schema": { "type": "object", "properties": {} } }),
        json!({ "name": READ, "capability": "computer.read", "resource_arg": "app",
            "description": "Read one window of another program: its controls (buttons, fields, lists, text) with their names, values and positions, as an indented outline. Password fields are listed without their value. Use this to see what is on screen in that program.",
            "input_schema": { "type": "object", "properties": { "app": app, "window": window }, "required": ["app", "window"] } }),
        json!({ "name": LOOK, "capability": "computer.read", "resource_arg": "app",
            "description": "See one window of another program as a picture, with its controls marked by numbered boxes and listed by number with their centres on the picture. Use it when computer.read shows little (a game, a drawing, a web page drawn by the program itself) or to check how something looks. Password fields are covered. Click a marked control by its name with computer.click, and a spot without one with computer.click_at and x and y on this picture.",
            "input_schema": { "type": "object", "properties": { "app": app, "window": window }, "required": ["app", "window"] } }),
        json!({ "name": POINT, "capability": "computer.read", "resource_arg": "app",
            "description": format!("Point something out to the person on their screen, in another program's window: a ring round the control and a short label beside it, for {POINT_HOLD_SECS} seconds. Use it to show where something is (\"This is the Export button\") rather than to act. {aim}"),
            "input_schema": { "type": "object", "properties": target_props(&app, &window, json!({ "label": { "type": "string", "description": "A few words shown beside it, such as \"Export is here\"." } })), "required": ["app", "window", "label"] } }),
        json!({ "name": OPEN, "capability": "computer.open", "resource_arg": "app",
            "description": "Start a program on this computer, or bring it forward if it is already running. With behind, one that is running is left where it is, and you are told its window to work in.",
            "input_schema": { "type": "object", "properties": { "app": { "type": "string", "description": "The program's name: \"excel\", \"notepad\", \"Microsoft Word\"." },
                "behind": { "type": "boolean", "description": "true when the person wants to keep what they have in front, or asked for this to happen behind it." } }, "required": ["app"] } }),
        json!({ "name": FOCUS, "capability": "computer.focus", "resource_arg": "app",
            "description": "Bring one window of another program to the front.",
            "input_schema": { "type": "object", "properties": { "app": app, "window": window }, "required": ["app", "window"] } }),
        json!({ "name": CLICK, "capability": "computer.act", "resource_arg": "app",
            "description": "Click a control in another program's window, named as computer.read or computer.look shows it (\"Square 3-4\", \"Save\"); add role or index when several share the name. To click a spot that has no name (a game board, a drawing, a map), use computer.click_at. Buttons that send, pay, delete, install or confirm are refused here: use computer.commit for those. Its result says what changed in the window, so there is no need to read or look again unless that is unclear; when you already know the next steps, do them all in one computer.steps.",
            "input_schema": { "type": "object", "properties": { "control": { "type": "string", "description": "The control's name, as computer.read shows it." }, "app": app, "window": window,
                "role": { "type": "string", "description": "Its kind as computer.read shows it (\"button\", \"edit\"), when several share the name." },
                "index": { "type": "integer", "description": "Which of several with that name and kind, from 1." },
                "button": { "type": "string", "enum": ["left", "right"], "description": "left unless a menu is wanted" }, "double": { "type": "boolean" } },
                "required": ["control", "app", "window"] } }),
        json!({ "name": CLICK_AT, "capability": "computer.act", "resource_arg": "app",
            "description": "Click a spot in another program's window, for something drawn without a name of its own (a spot on a game board, a canvas or a map). x and y are measured on the window's last picture from computer.look, from its top left corner, as you see it; add \"on\": \"screen\" for a point on the screen instead. Anything with a name is clicked with computer.click. A point on a button that sends, pays, deletes or confirms is refused: use computer.commit.",
            "input_schema": { "type": "object", "properties": { "app": app, "window": window,
                "x": { "type": "integer", "description": "Across, in pixels on the picture." }, "y": { "type": "integer", "description": "Down, in pixels on the picture." },
                "on": { "type": "string", "enum": ["picture", "screen"], "description": "What x and y are measured on: the last picture (the default) or the screen." },
                "button": { "type": "string", "enum": ["left", "right"], "description": "left unless a menu is wanted" }, "double": { "type": "boolean" } },
                "required": ["app", "window", "x", "y"] } }),
        json!({ "name": TYPE, "capability": "computer.act", "resource_arg": "app",
            "description": format!("Type text in another program's window. Name a field to fill it (what was in it is replaced), or name none to type where the keyboard is. {aim} Never into a password field: the person types those."),
            "input_schema": { "type": "object", "properties": target_props(&app, &window, json!({ "text": { "type": "string", "description": "What to type." } })), "required": ["app", "window", "text"] } }),
        json!({ "name": KEYS, "capability": "computer.act", "resource_arg": "app",
            "description": "Press a key or a combination in another program's window, such as \"enter\", \"tab\", \"ctrl+s\" or \"alt+f\". Combinations that send or delete (ctrl+enter, alt+s, delete) need computer.commit.",
            "input_schema": { "type": "object", "properties": { "app": app, "window": window, "keys": { "type": "string" } }, "required": ["app", "window", "keys"] } }),
        json!({ "name": SCROLL, "capability": "computer.act", "resource_arg": "app",
            "description": format!("Scroll in another program's window, over a control or a point. {aim} Name nothing to scroll the window's main list or page."),
            "input_schema": { "type": "object", "properties": target_props(&app, &window, json!({ "lines": { "type": "integer", "description": "How far: positive scrolls down (or right), negative up (or left)." }, "sideways": { "type": "boolean" } })), "required": ["app", "window", "lines"] } }),
        json!({ "name": STEPS, "capability": "computer.act", "resource_arg": "app",
            "description": format!("Do up to {MAX_STEPS} steps in one window of another program, one after another, in one call: clicks, typing, keys and scrolls, each written as computer.click, computer.click_at, computer.type, computer.keys or computer.scroll would take it, with \"do\" naming which. Use it whenever you already know the next few steps (fill several fields, open a menu then pick an item) instead of calling one tool per step: it is much faster. Each step is checked before it runs (its control must be there) and waits for the window to settle; the run stops at the first step that fails, and says what each step changed. After a job on several things, look once at the result against what was asked, then say how many were done and name any that were not or that you are not sure of. Steps that send, pay, delete or confirm are refused here as in computer.click: use computer.commit for those."),
            "input_schema": { "type": "object", "properties": { "app": app, "window": window, "steps": { "type": "array", "maxItems": MAX_STEPS, "items": { "type": "object",
                "properties": { "do": { "type": "string", "enum": ["click", "click_at", "type", "keys", "scroll"] }, "control": { "type": "string" }, "role": { "type": "string" }, "index": { "type": "integer" }, "x": { "type": "integer" }, "y": { "type": "integer" },
                    "text": { "type": "string" }, "keys": { "type": "string" }, "lines": { "type": "integer" }, "sideways": { "type": "boolean" }, "button": { "type": "string", "enum": ["left", "right"] }, "double": { "type": "boolean" } },
                "required": ["do"] } } }, "required": ["app", "window", "steps"] } }),
        json!({ "name": COMMIT, "capability": "computer.commit", "resource_arg": "app",
            "description": "Press a control that sends, pays, deletes, installs or confirms something (Send, Place order, Delete), or press keys that do (keys). The person is asked every time, with what it is.",
            "input_schema": { "type": "object", "properties": { "app": app, "window": window, "control": { "type": "string", "description": "The control's name, as computer.read shows it." }, "role": { "type": "string" }, "index": { "type": "integer" }, "keys": { "type": "string", "description": "Instead of a control: keys that send or delete, such as \"ctrl+enter\"." } }, "required": ["app", "window"] } }),
    ]
}

/// Run one of the tools. `computer` is the window system; `None` where Mobius cannot use the computer.
pub fn run(computer: &dyn Computer, tool: &str, args: &Value) -> Result<String, String> {
    match tool {
        WINDOWS => Ok(windows_text(&computer.windows()?)),
        OPEN => {
            let app = text_arg(args, "app")?;
            if args.get("behind").and_then(Value::as_bool).unwrap_or(false) {
                if let Some(w) = computer.windows()?.into_iter().find(|w| same_app(&w.app, app)) {
                    return Ok(format!("{} is already running, and was left where it is: window {} \"{}\"{}.", w.app, w.id, cut(&w.title), if w.minimized { ", minimized" } else { "" }));
                }
                computer.open(app)?;
                return Ok(format!("Opened {app}. It was not running, and a program that starts comes to the front. Use computer.windows to find its window."));
            }
            computer.open(app)?;
            Ok(format!("Opened {app}. Use computer.windows to find its window."))
        }
        FRONT => front(computer, args.get("ring").and_then(Value::as_bool).unwrap_or(false)),
        READ | FOCUS => {
            let window = find_window(computer, args)?;
            if tool == FOCUS {
                computer.focus(window.id)?;
                return Ok(format!("Brought \"{}\" ({}) to the front.", window.title, window.app));
            }
            let controls = computer.read(window.id, MAX_CONTROLS + 1)?;
            let mut text = controls_text(&window, &controls);
            if drawn(&controls) {
                text.push_str("This window says little about itself as an outline: computer.look shows it as a picture.\n");
            }
            Ok(text)
        }
        LOOK => look(computer, args),
        POINT => point(computer, args),
        CLICK | CLICK_AT | TYPE | KEYS | SCROLL | COMMIT => act(computer, tool, args).map(|said| with_new_picture(computer, args, said)),
        STEPS => steps(computer, args, &|| true).map(|said| with_new_picture(computer, args, said)),
        _ => Err("unknown tool".into()),
    }
}

/// Reflexes (docs/design/instant.md): a plain command the person says to Mobius Live ("click Save", "scroll down",
/// "press Enter", "type hello") done at once on this computer, without asking the model, when what it means is
/// certain: one command, aimed at the program in front, naming exactly one control there that doesn't send, pay,
/// delete or confirm. Anything else (two steps, a name that fits several controls or none, a risky button, a password
/// field) is `None`, and goes to the model as before. The result says what was done, for the Live bar and the model.
pub fn reflex(computer: &dyn Computer, said: &str) -> Option<Result<String, String>> {
    let _ = take_reflex_miss();
    let command = Reflex::parse(said)?;
    let windows = computer.windows().ok()?;
    // The whole desktop: these need no program in front, as Alt+Tab and the Start menu don't.
    match &command {
        Reflex::Open(name) => {
            let lower = name.to_lowercase();
            let by_app: Vec<&Window> = windows.iter().filter(|w| same_app(&w.app, name)).collect();
            let by_title: Vec<&Window> = windows.iter().filter(|w| w.title.to_lowercase().contains(&lower)).collect();
            let found = if by_app.is_empty() { (by_title.len() == 1).then(|| by_title[0]) } else { Some(by_app[0]) };
            return Some(match found {
                Some(w) => computer.focus(w.id).map(|()| format!("Brought {} \"{}\" forward (window {}).", w.app, cut(&w.title), w.id)),
                None => computer.open(name).map(|()| format!("Opened {name}. Use computer.windows to find its window.")),
            });
        }
        Reflex::NextWindow(next) => {
            let mut others = windows.iter().filter(|w| !w.focused && !w.minimized);
            let w = if *next { others.next() } else { others.last() }?;
            return Some(computer.focus(w.id).map(|()| format!("Brought {} \"{}\" forward (window {}).", w.app, cut(&w.title), w.id)));
        }
        _ => {}
    }
    let window = windows.iter().find(|w| w.focused && !w.minimized)?;
    let base = json!({ "app": window.app, "window": window.id });
    let with = |more: Value| {
        let mut args = base.clone();
        if let (Some(a), Some(m)) = (args.as_object_mut(), more.as_object()) {
            a.extend(m.clone());
        }
        args
    };
    // Typing goes only into a field, and not a password field (those the person types). After a menu closes the
    // keyboard can sit on the menu bar, where typing opens menus: that is for the model (seen on the PC).
    let in_a_field = || -> Option<()> {
        let Some(focused) = computer.keyboard(window.id) else {
            missed("no control has the keyboard");
            return None;
        };
        let ok = !focused.password && matches!(focused.role.as_str(), "edit" | "document" | "combo box");
        if !ok {
            missed(format!("the keyboard is on {} {:?}, not a field", focused.role, focused.name));
        }
        ok.then_some(())
    };
    match command {
        Reflex::Keys(keys) => Some(act(computer, KEYS, &with(json!({ "keys": keys })))),
        Reflex::KeysTimes(keys, n) => {
            // The presses go one after another; only the last waits for the window to settle (waiting after each cost
            // 1.2 s of 1.76 s for three on the PC).
            let parsed = match parse_keys(&keys) {
                Ok(k) => k,
                Err(e) => return Some(Err(e)),
            };
            if let Some(Err(e)) = computer.keyboard(window.id).map(|c| takes_keys(&c, &parsed)) {
                return Some(Err(e));
            }
            for _ in 1..n {
                let acting = std::time::Instant::now();
                let pressed = computer.act(window.id, &Action::Keys { keys: parsed.clone(), asked: false });
                spend(|s| s.act_ms += ms_since(acting));
                if let Err(e) = pressed {
                    return Some(Err(e));
                }
                std::thread::sleep(std::time::Duration::from_millis(30));
            }
            let last = match act(computer, KEYS, &with(json!({ "keys": keys }))) {
                Ok(said) => said,
                Err(e) => return Some(Err(e)),
            };
            // What the last press changed is what the person sees now.
            let changed = last.split_once('.').map_or("", |(_, rest)| rest);
            Some(Ok(format!("Pressed {keys} {n} times in {}.{changed}", window.app)))
        }
        Reflex::TypeThen(text, key) => {
            in_a_field()?;
            let typed = match act(computer, TYPE, &with(json!({ "text": text }))) {
                Ok(said) => said,
                Err(e) => return Some(Err(e)),
            };
            let typed_line = typed.split_once('\n').map_or(typed.as_str(), |(first, _)| first).trim_end_matches(NOTHING_CHANGED).trim();
            Some(act(computer, KEYS, &with(json!({ "keys": key }))).map(|pressed| format!("{typed_line}\n{pressed}")))
        }
        Reflex::FindPress(name) => find_and_press(computer, window, &name),
        Reflex::Desktop(keys) => Some(act(computer, KEYS, &with(json!({ "keys": keys })))),
        Reflex::Open(_) | Reflex::NextWindow(_) => None,
        Reflex::Type(text) => {
            in_a_field()?;
            Some(act(computer, TYPE, &with(json!({ "text": text }))))
        }
        Reflex::Scroll(lines) => {
            let controls = computer.read(window.id, MAX_CONTROLS).ok()?;
            let whole = controls.iter().find(|c| c.depth == 0 && c.bounds.2 > 0 && c.bounds.3 > 0)?;
            let (x, y) = center(whole);
            // A scroll that moved nothing (in WPF after a menu closed, 3 times of 3 on the PC) is not done: the model
            // looks at why, rather than the Live bar saying it scrolled.
            match act(computer, SCROLL, &with(json!({ "x": x, "y": y, "lines": lines }))) {
                Ok(said) if said.contains(NOTHING_CHANGED) => None,
                other => Some(other),
            }
        }
        // "Click this": what the pointer is on, in the program in front.
        Reflex::Press(name) if matches!(name.as_str(), "this" | "that" | "here" | "this one" | "that one" | "this button" | "that button" | "right here") => {
            let ((x, y), over) = *pointing::rested(computer).last()?;
            let control = (over == window.id).then(|| computer.find(window.id, &Target::Point { x, y }).ok()).flatten()?;
            if is_risky(&control.name) || !control.enabled {
                return None;
            }
            Some(act(computer, CLICK, &with(json!({ "x": x, "y": y }))))
        }
        Reflex::Press(name) => {
            // Only in the program in front: "click Save" pressed Save in another window on the PC, which nobody meant.
            let fits = named_controls(computer, window, &name);
            let [control] = fits.as_slice() else { return None };
            if is_risky(&control.name) {
                return None;
            }
            Some(press(computer, window, control))
        }
    }
}

/// The pressable, enabled controls of a window with this name (as `plain` compares names). A control read twice (an
/// open menu shows up under the window and as its own pop-up) counts once.
fn named_controls(computer: &dyn Computer, window: &Window, name: &str) -> Vec<Control> {
    let wanted = plain(name);
    let mut fits: Vec<Control> = computer.read(window.id, MAX_CONTROLS).unwrap_or_default().into_iter().filter(|c| c.depth > 0 && is_pressable(&c.role) && c.enabled && !c.password && plain(&c.name) == wanted).collect();
    let mut seen: Vec<(String, (i32, i32, i32, i32))> = Vec::new();
    fits.retain(|c| {
        let key = (c.role.clone(), c.bounds);
        let fresh = !seen.contains(&key);
        seen.push(key);
        fresh
    });
    fits
}

fn press(computer: &dyn Computer, window: &Window, control: &Control) -> Result<String, String> {
    act(computer, CLICK, &json!({ "app": window.app, "window": window.id, "control": control.name, "role": control.role }))
}

/// "find the rope in the list and click it": the one item with that name, scrolling the window's main list down until
/// it shows (or the list stops moving), then clicked. More than one, a risky name, or not found is for the model.
fn find_and_press(computer: &dyn Computer, window: &Window, name: &str) -> Option<Result<String, String>> {
    if is_risky(name) {
        missed("a risky name");
        return None;
    }
    // Asked of Windows first: the item even out of view, scrolled to in one step.
    if let Some(control) = computer.reveal(window.id, name).filter(|c| plain(&c.name) == plain(name) && is_pressable(&c.role) && c.enabled && !c.password && !is_risky(&c.name)) {
        return Some(press(computer, window, &control).map(|said| format!("Scrolled to it. {said}")));
    }
    let mut scrolls = 0;
    loop {
        let fits = named_controls(computer, window, name);
        match fits.as_slice() {
            [control] => {
                if is_risky(&control.name) {
                    missed("a risky name");
                    return None;
                }
                let found = if scrolls == 0 { String::new() } else { format!("Found it after scrolling {scrolls} times. ") };
                return Some(press(computer, window, control).map(|said| format!("{found}{said}")));
            }
            [] => {}
            more => {
                missed(format!("{} controls have that name", more.len()));
                return None;
            }
        }
        if scrolls >= MOST_FIND_SCROLLS {
            missed(format!("not found in {MOST_FIND_SCROLLS} scrolls"));
            return None;
        }
        let Some(Target::Point { x, y }) = main_scroll_point(computer, window) else {
            missed("no list to scroll");
            return None;
        };
        match act(computer, SCROLL, &json!({ "app": window.app, "window": window.id, "x": x, "y": y, "lines": 6 })) {
            // The end of the list: it isn't there (or it is named otherwise), so the model looks.
            Ok(said) if said.contains(NOTHING_CHANGED) => {
                missed(format!("not found; the list stopped moving after {scrolls} scrolls (at {x},{y})"));
                return None;
            }
            Ok(_) => scrolls += 1,
            Err(e) => {
                missed(format!("scrolling failed: {e}"));
                return None;
            }
        }
    }
}

/// A name as it is compared: lower case, words only ("Save…" and "save" are the same).
fn plain(name: &str) -> String {
    name.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}

/// One plain command, as a reflex understands it.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Reflex {
    /// Click the control with this name.
    Press(String),
    /// Press these keys, as computer.keys takes them ("enter", "ctrl+s").
    Keys(String),
    /// Type this where the keyboard is.
    Type(String),
    /// Scroll the window in front by this many lines: positive is down.
    Scroll(i32),
    /// Bring this program's window forward, or start it: "open Spotify", "switch to Chrome".
    Open(String),
    /// Bring the next window (or the one before) forward, as Alt+Tab would.
    NextWindow(bool),
    /// Keys for the whole desktop, pressed with the window in front: show the desktop, snap, minimise, maximise.
    Desktop(&'static str),
    /// Press these keys this many times: "press down 3 times".
    KeysTimes(String, u32),
    /// Type this, then press this key: "type 42 and press Enter".
    TypeThen(String, String),
    /// Find the item with this name, scrolling the main list until it shows, and click it: "find the rope in the list
    /// and click it".
    FindPress(String),
}

/// The most times a reflex presses a key: more is a plan for the model.
const MOST_PRESSES: u32 = 10;
/// The most times a reflex scrolls looking for an item.
const MOST_FIND_SCROLLS: usize = 12;

/// "3 times", "twice", "three times" at the end of what was said: the words before it and how many.
fn times_of(words: &[&str]) -> Option<(usize, u32)> {
    let number = |w: &str| -> Option<u32> {
        w.parse().ok().or_else(|| ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].iter().position(|n| *n == w).and_then(|i| u32::try_from(i + 1).ok()))
    };
    match words {
        [.., "once"] => Some((words.len() - 1, 1)),
        [.., "twice"] => Some((words.len() - 1, 2)),
        [.., n, "times" | "time"] => number(n).map(|n| (words.len() - 2, n)),
        _ => None,
    }
}

/// What is said for the whole desktop, and the keys Windows does it with.
const DESKTOP: &[(&str, &str)] = &[
    ("show desktop", "win+d"), ("show the desktop", "win+d"), ("hide everything", "win+d"),
    ("snap left", "win+left"), ("snap this left", "win+left"), ("snap it left", "win+left"), ("snap right", "win+right"), ("snap this right", "win+right"), ("snap it right", "win+right"),
    ("minimise", "win+down"), ("minimize", "win+down"), ("minimise this", "win+down"), ("minimize this", "win+down"), ("minimise it", "win+down"), ("minimize it", "win+down"), ("minimise this window", "win+down"), ("minimize this window", "win+down"),
    ("maximise", "win+up"), ("maximize", "win+up"), ("maximise this", "win+up"), ("maximize this", "win+up"), ("maximise it", "win+up"), ("maximize it", "win+up"), ("make it bigger", "win+up"), ("full window", "win+up"),
];

/// Keys a reflex presses when said by name, and how computer.keys names them.
const REFLEX_KEYS: &[(&str, &str)] = &[
    ("enter", "enter"), ("return", "enter"), ("tab", "tab"), ("escape", "esc"), ("esc", "esc"), ("space", "space"), ("spacebar", "space"),
    ("backspace", "backspace"), ("up", "up"), ("down", "down"), ("left", "left"), ("right", "right"),
    ("up arrow", "up"), ("down arrow", "down"), ("left arrow", "left"), ("right arrow", "right"), ("arrow up", "up"), ("arrow down", "down"), ("arrow left", "left"), ("arrow right", "right"), ("page up", "pageup"), ("page down", "pagedown"),
    ("home", "home"), ("end", "end"), ("f5", "f5"), ("control s", "ctrl+s"), ("ctrl s", "ctrl+s"), ("control z", "ctrl+z"), ("ctrl z", "ctrl+z"), ("undo", "ctrl+z"),
    ("control c", "ctrl+c"), ("ctrl c", "ctrl+c"), ("control v", "ctrl+v"), ("ctrl v", "ctrl+v"), ("control a", "ctrl+a"), ("ctrl a", "ctrl+a"),
];

/// The most words a reflex command has: longer is a request for the model.
const REFLEX_WORDS: usize = 8;

impl Reflex {
    /// "find the rope in the list and click it", "scroll to Settings and click it": one item named in a few words.
    fn find_press(text: &str) -> Option<Self> {
        let rest = ["find ", "scroll to ", "look for ", "scroll down to "].iter().find_map(|lead| text.strip_prefix(lead))?;
        let name = [" and click it", " and click on it", " and select it", " and pick it", " then click it", " and then click it", " and click"].iter().find_map(|tail| rest.strip_suffix(tail))?;
        let mut name = name.trim();
        for place in [" in the list", " on the list", " in the menu", " in the table", " on the page", " in the window"] {
            name = name.strip_suffix(place).unwrap_or(name).trim();
        }
        let name = name.strip_prefix("the ").unwrap_or(name).trim();
        let words: Vec<&str> = name.split_whitespace().collect();
        let plain = !words.is_empty() && words.len() <= 5 && !words.iter().any(|w| matches!(*w, "and" | "then" | "every" | "all" | "first" | "last" | "cheapest" | "best"));
        plain.then(|| Reflex::FindPress(name.to_owned()))
    }

    fn parse(said: &str) -> Option<Self> {
        let said = said.trim().trim_end_matches(['.', '!', '?']).trim();
        if said.is_empty() || said.contains('\n') {
            return None;
        }
        // Typing keeps what was said as it was said ("type Hello, Sam" types those words); only "type" is matched.
        if said.get(..5).is_some_and(|w| w.eq_ignore_ascii_case("type ")) {
            let typed = said[5..].trim();
            // "type 42 and press Enter": the words, then the key. Only Enter and Tab, the keys that finish a field.
            let ends_with = |tail: &str| typed.len() > tail.len() && typed.is_char_boundary(typed.len() - tail.len()) && typed[typed.len() - tail.len()..].eq_ignore_ascii_case(tail);
            for (then, key) in [("enter", "enter"), ("return", "enter"), ("tab", "tab")] {
                for join in [", and then press ", " and then press ", ", then press ", ", and press ", " and press ", " then press ", " and hit "] {
                    for tail in [format!("{join}the {then} key"), format!("{join}{then} key"), format!("{join}the {then}"), format!("{join}{then}")] {
                        if ends_with(&tail) {
                            let text = typed[..typed.len() - tail.len()].trim();
                            return (!text.is_empty()).then(|| Reflex::TypeThen(text.to_owned(), key.to_owned()));
                        }
                    }
                }
            }
            return (!typed.is_empty()).then(|| Reflex::Type(typed.to_owned()));
        }
        if said.contains(['\n', ',', ';']) {
            return None;
        }
        let mut text = said.to_lowercase();
        for lead in ["hey mobius ", "mobius ", "ok mobius ", "please ", "can you ", "could you ", "now "] {
            if let Some(r) = text.strip_prefix(lead) {
                text = r.trim().to_owned();
            }
        }
        let text = text.strip_suffix(" please").unwrap_or(&text).trim().to_owned();
        if let Some(found) = Self::find_press(&text) {
            let Reflex::FindPress(name) = found else { return Some(found) };
            // The name as it was said: Windows finds a row of a long list (WPF's) only by its exact casing.
            let lower = said.to_lowercase();
            let as_said = (lower.len() == said.len()).then(|| lower.find(&name).map(|at| said[at..at + name.len()].to_owned())).flatten();
            return Some(Reflex::FindPress(as_said.unwrap_or(name)));
        }
        let words: Vec<&str> = text.split_whitespace().collect();
        if words.len() > REFLEX_WORDS {
            return None;
        }
        // Two things at once is for the model: "click File and then Save".
        if words.iter().any(|w| matches!(*w, "and" | "then" | "after" | "before" | "until" | "if" | "every" | "all")) {
            return None;
        }
        let joined = words.join(" ");
        if let Some((_, keys)) = DESKTOP.iter().find(|(said, _)| *said == joined) {
            return Some(Reflex::Desktop(keys));
        }
        match joined.as_str() {
            "next window" | "other window" | "switch windows" | "switch window" => return Some(Reflex::NextWindow(true)),
            "previous window" | "last window" | "back to the last window" => return Some(Reflex::NextWindow(false)),
            _ => {}
        }
        for lead in ["open ", "start ", "launch ", "switch to ", "go to ", "bring up "] {
            if let Some(name) = joined.strip_prefix(lead) {
                // A program by its name, in a word or three: not "the report" or "my last email".
                let name = name.trim_end_matches(" app").trim();
                let plain_name = name.split(' ').count() <= 3 && name.chars().all(|c| c.is_alphanumeric() || c == ' ' || c == '-' || c == '+');
                let article = name.split(' ').next().is_some_and(|w| matches!(w, "the" | "my" | "a" | "an" | "this" | "that" | "it" | "last" | "new"));
                return (plain_name && !article && !name.is_empty()).then(|| Reflex::Open(name.to_owned()));
            }
        }
        match words.first().copied()? {
            "scroll" => {
                let rest: Vec<&str> = words[1..].iter().copied().filter(|w| !matches!(*w, "a" | "bit" | "little" | "some" | "more")).collect();
                let lines = if words.iter().any(|w| matches!(*w, "bit" | "little")) { 3 } else { 6 };
                match rest.as_slice() {
                    [] | ["down"] => Some(Reflex::Scroll(lines)),
                    ["up"] => Some(Reflex::Scroll(-lines)),
                    _ => None,
                }
            }
            "click" | "press" | "tap" | "hit" | "select" | "choose" | "pick" => {
                let mut name: Vec<&str> = words[1..].to_vec();
                if name.first() == Some(&"on") {
                    name.remove(0);
                }
                if name.first() == Some(&"the") {
                    name.remove(0);
                }
                let joined = name.join(" ");
                let key_named = |joined: &str| REFLEX_KEYS.iter().find(|(said, _)| *said == joined || format!("{said} key") == joined).map(|(_, keys)| (*keys).to_owned());
                if let Some(keys) = key_named(&joined) {
                    return matches!(words[0], "press" | "hit").then_some(Reflex::Keys(keys));
                }
                // "press down 3 times": a key, a few times.
                if let Some((before, n)) = times_of(&name)
                    && let Some(keys) = key_named(&name[..before].join(" "))
                {
                    return (matches!(words[0], "press" | "hit") && (1..=MOST_PRESSES).contains(&n)).then_some(Reflex::KeysTimes(keys, n));
                }
                if matches!(name.last(), Some(&("button" | "tab" | "link" | "box"))) && name.len() > 1 {
                    name.pop();
                }
                (!name.is_empty()).then(|| Reflex::Press(name.join(" ")))
            }
            "undo" if words.len() == 1 => Some(Reflex::Keys("ctrl+z".into())),
            _ => None,
        }
    }
}

/// The most controls of the window in front given with what the person says: enough for most windows, and short
/// enough that every Live turn carries it without slowing the model.
const FRONT_CONTROLS: usize = 200;

/// The window in front with its controls, and the other windows. An error when Mobius itself is in front (no other
/// program's window has the keyboard), so a Live turn about Mobius's own apps carries nothing about other programs.
fn front(computer: &dyn Computer, ring: bool) -> Result<String, String> {
    let windows = computer.windows()?;
    let window = windows.iter().find(|w| w.focused && !w.minimized).ok_or("Mobius itself is in front: no other program is.")?;
    let controls = computer.read(window.id, FRONT_CONTROLS + 1)?;
    let mut text = format!("The person is in {} now. ", window.app);
    let shown: Vec<Control> = controls.iter().take(FRONT_CONTROLS).cloned().collect();
    text.push_str(&controls_text(window, &shown));
    if controls.len() > FRONT_CONTROLS {
        text.push_str(&format!("… and more controls not shown (the first {FRONT_CONTROLS} are above): computer.read gives the rest.\n"));
    }
    if drawn(&controls) {
        text.push_str("This window says little about itself as an outline: computer.look shows it as a picture.\n");
    }
    text.push_str(&pointed_at(computer, &windows, window, &controls, ring).unwrap_or_default());
    let others: Vec<Window> = windows.iter().filter(|w| w.id != window.id).take(8).cloned().collect();
    if !others.is_empty() {
        text.push_str(&format!("Also open: {}", windows_text(&others).trim_start_matches("Windows, front first:\n")));
    }
    Ok(text)
}

/// What the person's pointer was on while they spoke, for "add this to my budget" and "swap that for this one": each
/// control it rested on, and what that belongs to when it is a small part of the window (a product's picture, with its
/// name and price). `ring` shows on the screen what was taken, so a wrong guess is seen before anything is done with it.
fn pointed_at(computer: &dyn Computer, windows: &[Window], front: &Window, controls: &[Control], ring: bool) -> Option<String> {
    const MEANS: &str = "\"This\", \"that\" or \"here\" most likely means that; if it could mean something else, ask.\n";
    let mut told: Vec<String> = Vec::new();
    let mut meant: Vec<((i32, i32, i32, i32), String)> = Vec::new();
    for (at, id) in pointing::rested(computer) {
        let Some(window) = windows.iter().find(|w| w.id == id && !w.minimized) else { continue };
        let found = (id == front.id).then(|| under(controls, at)).flatten();
        let (control, part_of) = match found {
            Some((i, whole)) => (controls[i].clone(), &controls[whole]),
            // Past the controls read, or in another window: asked for by the point alone.
            None => match computer.find(id, &Target::Point { x: at.0, y: at.1 }) {
                Ok(control) => (control, &controls[..0]),
                Err(_) => continue,
            },
        };
        let place = if id == front.id { String::new() } else { format!(", in {} \"{}\" (window {})", window.app, cut(&window.title), window.id) };
        let mut text = format!("{}{place}", control_line(&Control { depth: 0, ..control.clone() }, true));
        let parts: Vec<String> = part_of.iter().filter(|c| says_something(c)).take(MAX_PART).map(|c| control_line(&Control { depth: 1, ..c.clone() }, true)).collect();
        if !parts.is_empty() {
            text.push_str(&format!(". It belongs with:\n{}", parts.join("\n")));
        }
        // Moving about on one thing is still that one thing.
        if told.last() != Some(&text) {
            let name = part_of.iter().chain([&control]).map(|c| c.name.trim()).find(|n| !n.is_empty()).unwrap_or_default();
            meant.push((part_of.first().map_or(control.bounds, |c| c.bounds), name.chars().take(40).collect()));
            told.push(text);
        }
    }
    if ring && !meant.is_empty() {
        computer.show(Some(&Mark { hold: Some(MEANT_HOLD), meant, ..Mark::default() }));
    }
    Some(match told.as_slice() {
        [] => return None,
        [one] => format!("Their pointer is on {one}\n{MEANS}"),
        many => format!(
            "While they spoke their pointer rested on these, in order:\n{}\n{}",
            many.iter().enumerate().map(|(i, t)| format!("{}. {t}", i + 1)).collect::<Vec<_>>().join("\n"),
            "\"This\", \"that\" and \"here\" most likely mean these, in the order they were said; if it could mean something else, ask.\n"
        ),
    })
}

/// How long the rings round what the person pointed at stay.
const MEANT_HOLD: std::time::Duration = std::time::Duration::from_millis(2500);

/// Where the person's pointer is while they speak to Mobius Live. It is looked at only then, only its place is kept, and
/// it is forgotten when the message is sent or a few seconds later.
pub mod pointing {
    use super::Computer;
    use std::sync::{Arc, Mutex, PoisonError};
    use std::time::{Duration, Instant};

    /// A place on the screen and the window there.
    pub type Place = ((i32, i32), u64);

    const EVERY: Duration = Duration::from_millis(60);
    /// How long the pointer has to stay to count as pointing at something, rather than passing over it.
    const REST: Duration = Duration::from_millis(260);
    /// How far it may stray meanwhile, in pixels.
    const NEAR: i32 = 24;
    /// Nobody speaks longer than this in one go (talk.ts cuts a stretch at 30 s).
    const LONGEST: Duration = Duration::from_secs(40);
    /// How long after someone stopped speaking their pointing is still what they meant: their words are being written.
    const KEPT: Duration = Duration::from_secs(8);
    const MOST: usize = 4;

    #[derive(Default)]
    struct Trail {
        /// Which stretch of speech this is: an older one's thread stops when a new one starts.
        stretch: u64,
        speaking: bool,
        ended: Option<Instant>,
        seen: Vec<(Instant, Place)>,
    }

    static TRAIL: Mutex<Trail> = Mutex::new(Trail { stretch: 0, speaking: false, ended: None, seen: Vec::new() });

    fn trail() -> std::sync::MutexGuard<'static, Trail> {
        TRAIL.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The person started speaking: their pointer is followed until `stop`.
    pub fn start(computer: Arc<dyn Computer>) {
        let stretch = {
            let mut t = trail();
            *t = Trail { stretch: t.stretch + 1, speaking: true, ended: None, seen: Vec::new() };
            t.stretch
        };
        let _ = std::thread::Builder::new().name("mobius-pointing".into()).spawn(move || {
            let began = Instant::now();
            while began.elapsed() < LONGEST {
                let at = computer.pointer();
                {
                    let mut t = trail();
                    if t.stretch != stretch || !t.speaking {
                        return;
                    }
                    if let Some(at) = at {
                        t.seen.push((Instant::now(), at));
                    }
                }
                std::thread::sleep(EVERY);
            }
        });
    }

    /// They stopped speaking.
    pub fn stop() {
        let mut t = trail();
        t.speaking = false;
        t.ended = Some(Instant::now());
    }

    /// What they pointed at while they last spoke, in order, and it is forgotten; else where the pointer is now.
    pub(super) fn rested(computer: &dyn Computer) -> Vec<Place> {
        let seen = {
            let mut t = trail();
            let fresh = t.speaking || t.ended.is_some_and(|at| at.elapsed() < KEPT);
            let seen = std::mem::take(&mut t.seen);
            if fresh { seen } else { Vec::new() }
        };
        let rests = rests(&seen);
        if rests.is_empty() { computer.pointer().into_iter().collect() } else { rests }
    }

    /// The places the pointer stayed at, in order, the last few of them.
    pub(super) fn rests(seen: &[(Instant, Place)]) -> Vec<Place> {
        let mut out: Vec<Place> = Vec::new();
        let mut from = 0;
        let near = |a: Place, b: Place| a.1 == b.1 && (a.0.0 - b.0.0).abs() <= NEAR && (a.0.1 - b.0.1).abs() <= NEAR;
        for i in 0..seen.len() {
            if !near(seen[from].1, seen[i].1) {
                from = i;
            }
            let last = i + 1 == seen.len() || !near(seen[from].1, seen[i + 1].1);
            if last && seen[i].0.duration_since(seen[from].0) >= REST {
                let place = seen[i].1;
                if !out.last().is_some_and(|p| near(*p, place)) {
                    out.push(place);
                }
            }
        }
        out.split_off(out.len().saturating_sub(MOST))
    }
}

/// The most controls told of what the pointer is on.
const MAX_PART: usize = 10;

fn says_something(c: &Control) -> bool {
    !c.name.trim().is_empty() || c.value.as_deref().is_some_and(|v| !v.trim().is_empty())
}

/// The control under a point, by its place in the outline, and the outline of what it belongs to: the nearest thing
/// round it that says two things or more, if that is at most a quarter of the window (else nothing).
fn under(controls: &[Control], (x, y): (i32, i32)) -> Option<(usize, std::ops::Range<usize>)> {
    let holds = |c: &Control| x >= c.bounds.0 && y >= c.bounds.1 && x < c.bounds.0 + c.bounds.2 && y < c.bounds.1 + c.bounds.3;
    let area = |c: &Control| i64::from(c.bounds.2.max(0)) * i64::from(c.bounds.3.max(0));
    let whole = controls.iter().find(|c| c.depth == 0).map_or(0, area);
    let hit = controls.iter().enumerate().filter(|(_, c)| c.depth > 0 && holds(c)).max_by_key(|(i, c)| (c.depth, -area(c), *i))?.0;
    let subtree = |i: usize| i..controls[i + 1..].iter().position(|c| c.depth <= controls[i].depth).map_or(controls.len(), |n| i + 1 + n);
    let mut at = hit;
    loop {
        if area(&controls[at]) * 4 > whole {
            return Some((hit, hit..hit));
        }
        let part = subtree(at);
        if controls[part.clone()].iter().filter(|c| says_something(c)).count() >= 2 {
            return Some((hit, part));
        }
        match controls[..at].iter().rposition(|c| c.depth < controls[at].depth) {
            Some(parent) if controls[parent].depth > 0 => at = parent,
            _ => return Some((hit, hit..hit)),
        }
    }
}

/// Run computer.steps: each step as its own tool would, in order, stopping at the first that fails or when
/// `keep_going` says the person took over or stopped Mobius. What each step did and changed is said, numbered.
pub fn steps(computer: &dyn Computer, args: &Value, keep_going: &dyn Fn() -> bool) -> Result<String, String> {
    let list = args.get("steps").and_then(Value::as_array).ok_or("steps is needed: a list of what to do.")?;
    if list.is_empty() {
        return Err("steps is empty.".into());
    }
    if list.len() > MAX_STEPS {
        return Err(format!("That is more than {MAX_STEPS} steps. Do the first ones, see what changed, then the rest."));
    }
    // Every step is checked for its shape before any runs: a run never stops half way for a typo.
    let mut tools = Vec::with_capacity(list.len());
    for (i, step) in list.iter().enumerate() {
        let tool = match step.get("do").and_then(Value::as_str) {
            Some("click") => CLICK,
            Some("click_at") => CLICK_AT,
            Some("type") => TYPE,
            Some("keys") => KEYS,
            Some("scroll") => SCROLL,
            Some(other) => return Err(format!("Step {}: \"{other}\" is not a step. Use click, click_at, type, keys or scroll (computer.commit for what sends or deletes).", i + 1)),
            None => return Err(format!("Step {}: say what to do with \"do\".", i + 1)),
        };
        if !step.is_object() {
            return Err(format!("Step {} is not an object.", i + 1));
        }
        tools.push(tool);
    }
    let mut said = Vec::new();
    for (i, (step, tool)) in list.iter().zip(tools).enumerate() {
        if i > 0 && !keep_going() {
            said.push(format!("Stopped before step {}: the person took over or stopped Mobius.", i + 1));
            break;
        }
        let mut merged = step.clone();
        if let (Some(m), Some(a)) = (merged.as_object_mut(), args.as_object()) {
            for key in ["app", "window"] {
                if let Some(v) = a.get(key) {
                    m.insert(key.to_owned(), v.clone());
                }
            }
        }
        match act(computer, tool, &merged) {
            Ok(text) => said.push(format!("{}. {text}", i + 1)),
            Err(e) if i == 0 => return Err(format!("Step 1: {e}")),
            Err(e) => {
                said.push(format!("{}. {}{e}", i + 1, mobius_agent::proof::NOT_DONE));
                if i + 1 < list.len() {
                    said.push(format!("Steps {} to {} were not done.", i + 2, list.len()));
                }
                break;
            }
        }
    }
    Ok(said.join("\n"))
}

/// A window with this few controls or fewer reads as almost nothing: the model is told it can look instead.
const THIN: usize = 3;

/// Whether a window is mostly one drawn picture (a game, a canvas), which its outline can't describe: at most `THIN`
/// controls besides the window itself and its title bar (whose buttons and menu every window has: on the PC a
/// drawn game read as 10 controls, 7 of them the title bar's), or one plain area with nothing inside covering most
/// of it.
fn drawn(controls: &[Control]) -> bool {
    let area = |c: &Control| i64::from(c.bounds.2.max(0)) * i64::from(c.bounds.3.max(0));
    let whole = controls.iter().find(|c| c.depth == 0).map_or(0, area);
    let mut own = 0;
    let mut bar: Option<u16> = None;
    for (i, c) in controls.iter().enumerate() {
        if bar.is_some_and(|d| c.depth > d) {
            continue;
        }
        bar = None;
        if c.depth == 0 {
            continue;
        }
        if c.role == "title bar" {
            bar = Some(c.depth);
            continue;
        }
        own += 1;
        let empty = controls.get(i + 1).is_none_or(|next| next.depth <= c.depth);
        if whole > 0 && empty && matches!(c.role.as_str(), "pane" | "custom" | "image" | "document" | "group") && area(c) * 10 >= whole * 6 {
            return true;
        }
    }
    own <= THIN
}

/// The control's name, under `control` or a word a model might use for it instead (a small model on the PC sent
/// `target` and `name` four times, each refused as no target at all).
fn control_name(args: &Value) -> Option<&str> {
    ["control", "name", "target", "element"].iter().find_map(|k| args.get(*k).and_then(Value::as_str).map(str::trim).filter(|n| !n.is_empty()))
}

fn target_of(args: &Value) -> Result<Option<Target>, String> {
    if let Some(name) = control_name(args) {
        let role = args.get("role").and_then(Value::as_str).map(str::trim).filter(|r| !r.is_empty()).map(str::to_owned);
        let index = args.get("index").and_then(Value::as_u64).map_or(1, |i| i.max(1)) as usize;
        return Ok(Some(Target::Control { name: name.to_owned(), role, index }));
    }
    match (args.get("x").and_then(Value::as_i64), args.get("y").and_then(Value::as_i64)) {
        (Some(x), Some(y)) => Ok(Some(Target::Point { x: i32::try_from(x).map_err(|_| "x is off the screen")?, y: i32::try_from(y).map_err(|_| "y is off the screen")? })),
        (None, None) => Ok(None),
        _ => Err("Give both x and y, or name the control.".into()),
    }
}

/// Where computer.click_at clicks on the screen. Models measure on the picture they were shown (seen on the PC: every
/// point the bench's model gave was on the picture, and a screen point there missed the window), so that is the
/// default once the window has been looked at; "on": "screen" takes the point as it is.
fn click_at_point(computer: &dyn Computer, window: &Window, args: &Value, (x, y): (i32, i32)) -> Result<Target, String> {
    let on_screen = args.get("on").and_then(Value::as_str) == Some("screen");
    let seen = computer.seen(window.id);
    let at = match (&seen, on_screen) {
        (Some(seen), false) => {
            let (w, h) = ((seen.width as f32 * seen.scale).round() as i32, (seen.height as f32 * seen.scale).round() as i32);
            if x < 0 || y < 0 || x >= w || y >= h {
                return Err(format!("{x},{y} is off the window's picture, which is {w}x{h}: measure from its top left corner. For a point on the screen, add \"on\": \"screen\"."));
            }
            seen.on_screen(x, y)
        }
        (None, false) => return Err("Look at the window first with computer.look, then give x and y on its picture (or add \"on\": \"screen\" for a point on the screen).".into()),
        (_, true) => (x, y),
    };
    if on_screen && let Some(seen) = seen.filter(|s| !s.holds(at)) {
        return Err(format!("{x},{y} on the screen is outside that window, which is at {},{} and {}x{} there. Points on its picture need no \"on\".", seen.left, seen.top, seen.width, seen.height));
    }
    Ok(Target::Point { x: at.0, y: at.1 })
}

/// What a scroll with nothing named goes over: the biggest list, table, tree or document in the window, else the
/// middle of the window. All four scrolls in the bench's Inventory game named nothing, were refused, and the turn
/// went round in circles.
fn main_scroll_point(computer: &dyn Computer, window: &Window) -> Option<Target> {
    let controls = computer.read(window.id, MAX_CONTROLS).ok()?;
    let area = |c: &&Control| i64::from(c.bounds.2.max(0)) * i64::from(c.bounds.3.max(0));
    let lists = controls.iter().filter(|c| c.depth > 0 && matches!(c.role.as_str(), "list" | "tree" | "table" | "data grid" | "document" | "grid") && area(c) > 0);
    let whole = || controls.iter().find(|c| c.depth == 0 && area(c) > 0);
    let pick = lists.max_by_key(area).or_else(whole)?;
    let (x, y) = center(pick);
    Some(Target::Point { x, y })
}

fn center(c: &Control) -> (i32, i32) {
    (c.bounds.0 + c.bounds.2 / 2, c.bounds.1 + c.bounds.3 / 2)
}

fn described(c: &Control) -> String {
    if c.name.trim().is_empty() { c.role.clone() } else { format!("{} \"{}\"", c.role, cut(&c.name)) }
}

fn act(computer: &dyn Computer, tool: &str, args: &Value) -> Result<String, String> {
    let window = find_window(computer, args)?;
    let mut target = target_of(args)?;
    // computer.click given a point still clicks it (an older chat, or a step), though it now asks for a name.
    if tool == CLICK_AT {
        let Some(Target::Point { x, y }) = target else {
            return Err(r#"computer.click_at clicks a spot: give "x" and "y" on the window's picture. To click a control by its name, use computer.click with {"control": "its name"}."#.into());
        };
        target = Some(click_at_point(computer, &window, args, (x, y))?);
    }
    if tool == SCROLL && target.is_none() {
        target = main_scroll_point(computer, &window);
    }
    let in_app = format!("in {}", window.app);
    // Keys: checked, and those that send or delete go through the person.
    if tool == KEYS || (tool == COMMIT && args.get("keys").is_some()) {
        let keys = parse_keys(text_arg(args, "keys")?)?;
        if tool == KEYS && risky_keys(&keys) {
            return Err(format!("{} can send or delete in many programs. Use computer.commit with these keys, so the person is asked first.", keys.join("+")));
        }
        let asked = tool == COMMIT;
        let on = computer.keyboard(window.id);
        if !asked && let Some(on) = &on {
            takes_keys(on, &keys)?;
        }
        computer.show(Some(&Mark { point: None, label: format!("Pressing {}", keys.join("+")) , ..Mark::default() }));
        let before = act_watching(computer, &window, &Action::Keys { keys: keys.clone(), asked })?;
        let settled = settle(computer, &window, &before);
        // A field that had words is looked at again after keys that can take them out.
        let gone = on.filter(|c| takes_words_out(&keys) && !c.password).and_then(|c| {
            let now = computer.keyboard(window.id).filter(|n| n.role == c.role && n.name == c.name && !n.password)?;
            Some(removed(c.value.as_deref()?, now.value.as_deref().unwrap_or_default()))
        });
        return Ok(format!("Pressed {} {in_app}.{}{settled}", keys.join("+"), gone.unwrap_or_default()));
    }
    let control = match &target {
        Some(t) if tool == TYPE => Some(computer.find_field(window.id, t)?),
        Some(t) => Some(computer.find(window.id, t)?),
        None => None,
    };
    // Typing with no field named goes to whatever has the keyboard, which is said.
    let keyboard = if tool == TYPE && target.is_none() { computer.keyboard(window.id) } else { None };
    let what = control.as_ref().or(keyboard.as_ref()).map_or_else(|| "where the keyboard is".to_owned(), described);
    let point = control.as_ref().map(center);
    match tool {
        TYPE => {
            if control.as_ref().is_some_and(|c| c.password) {
                return Err("That is a password field. Mobius never types passwords: ask the person to type it themselves.".into());
            }
            let text = args.get("text").and_then(Value::as_str).ok_or("text is needed")?;
            if text.chars().count() > MAX_TYPED {
                return Err(format!("That is more than {MAX_TYPED} characters. Type it in parts."));
            }
            if let Some(on) = &keyboard {
                takes_text(on, text)?;
            }
            computer.show(Some(&Mark { point, label: format!("Typing in {what}") , ..Mark::default() }));
            let before = act_watching(computer, &window, &Action::Type { target: target.clone(), text: text.to_owned() })?;
            let settled = settle(computer, &window, &before);
            let field = control.as_ref().or(keyboard.as_ref());
            let was = field.and_then(|c| c.value.as_deref()).filter(|v| !v.trim().is_empty());
            // Looked at again only where there was something to lose.
            let now = was.and_then(|_| match &target {
                Some(t) => computer.find_field(window.id, t).ok(),
                None => computer.keyboard(window.id),
            });
            let gone = replaced(was, now.filter(|c| field.is_some_and(|f| f.role == c.role && f.name == c.name)).and_then(|c| c.value).as_deref());
            let nowhere = if keyboard.as_ref().is_some_and(|c| c.role == PAGE) {
                " No field on the page had the keyboard, so the text may have gone nowhere: check, and to fill a field name it in \"control\"."
            } else {
                ""
            };
            Ok(format!("Typed {} characters in {what} {in_app}.{nowhere}{gone}{settled}", text.chars().count()))
        }
        SCROLL => {
            let target = target.ok_or(r#"Nothing in that window scrolls by itself: say what to scroll over, {"control": "its name"}."#)?;
            let lines = args.get("lines").and_then(Value::as_i64).ok_or("lines is needed")?.clamp(-50, 50) as i32;
            let sideways = args.get("sideways").and_then(Value::as_bool).unwrap_or(false);
            computer.show(Some(&Mark { point, label: "Scrolling".into() , ..Mark::default() }));
            let before = act_watching(computer, &window, &Action::Scroll { target, lines, sideways })?;
            Ok(format!("Scrolled {lines} lines over {what} {in_app}.{}", settle(computer, &window, &before)))
        }
        _ => {
            let (target, control) = target.zip(control).ok_or(r#"Say what to click: {"control": "its name as computer.read or computer.look shows it"}. For a spot with no name, use computer.click_at with "x" and "y"."#)?;
            if matches!(tool, CLICK | CLICK_AT) && is_risky(&control.name) {
                return Err(format!("{} looks like it sends, pays, deletes or confirms something. Use computer.commit for it, so the person is asked first.", described(&control)));
            }
            if !control.enabled {
                return Err(format!("{} is disabled.", described(&control)));
            }
            let button = if args.get("button").and_then(Value::as_str) == Some("right") { Button::Right } else { Button::Left };
            let double = args.get("double").and_then(Value::as_bool).unwrap_or(false);
            computer.show(Some(&Mark { point, label: format!("Clicking {what}") , ..Mark::default() }));
            let before = act_watching(computer, &window, &Action::Click { target, button, double })?;
            Ok(format!("Clicked {what} {in_app}.{}", settle(computer, &window, &before)))
        }
    }
}

/// What a window shows, to tell whether acting changed it: its controls, and which windows are open. `None` for
/// controls when the window has gone. Where the controls are (`places`) is kept only for a scroll, whose change is
/// that things moved: without it a scroll that moved the view looked like nothing happened until the wait ran out
/// (1.2 s on the PC). For other steps a scroll they cause is not the change looked for.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Snapshot {
    controls: Option<Vec<String>>,
    places: Option<Vec<(i32, i32, i32, i32)>>,
    /// For a window that is mostly one drawn picture (a game, a canvas: hardly any controls), a fingerprint of its
    /// pixels, since its controls never change: in the bench's maze every arrow key said nothing changed, and the
    /// model decided the keys were broken.
    picture: Option<u64>,
    windows: Vec<Window>,
}

fn snapshot(computer: &dyn Computer, window: u64, placed: bool) -> Snapshot {
    let read = computer.read(window, MAX_CONTROLS).ok();
    let controls = read.as_ref().map(|cs| cs.iter().map(|c| control_line(c, false)).collect());
    let thin = read.as_ref().is_some_and(|cs| drawn(cs));
    let places = read.filter(|_| placed).map(|cs| cs.iter().map(|c| c.bounds).collect());
    let picture = thin.then(|| computer.capture(window).ok()).flatten().map(|shot| {
        use std::hash::{Hash, Hasher};
        let mut h = std::collections::hash_map::DefaultHasher::new();
        (shot.width, shot.height, &shot.rgba).hash(&mut h);
        h.finish()
    });
    let windows = computer.windows().unwrap_or_default().into_iter().map(|w| Window { focused: false, ..w }).collect();
    Snapshot { controls, places, picture, windows }
}

/// Where one computer step's own time went, for turn-timings.jsonl: reading the window before (`read_ms`), the act
/// itself with bringing the window forward (`act_ms`), and waiting for the window to change and hold still
/// (`wait_ms`). Kept per thread, as a tool runs on one; the host takes it after each tool (scripts/task-speed).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Spent {
    pub read_ms: u64,
    pub act_ms: u64,
    pub wait_ms: u64,
}

thread_local! {
    static SPENT: std::cell::Cell<Spent> = const { std::cell::Cell::new(Spent { read_ms: 0, act_ms: 0, wait_ms: 0 }) };
}

fn spend(add: impl FnOnce(&mut Spent)) {
    SPENT.with(|cell| {
        let mut spent = cell.get();
        add(&mut spent);
        cell.set(spent);
    });
}

fn ms_since(started: std::time::Instant) -> u64 {
    u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX)
}

/// The time this thread's computer steps spent since the last take, and start counting again.
#[must_use]
pub fn take_spent() -> Spent {
    SPENT.with(|cell| cell.replace(Spent::default()))
}

/// Note what the window shows, then act in it.
fn act_watching(computer: &dyn Computer, window: &Window, action: &Action) -> Result<Snapshot, String> {
    let started = std::time::Instant::now();
    let before = snapshot(computer, window.id, matches!(action, Action::Scroll { .. }));
    let read = ms_since(started);
    let acting = std::time::Instant::now();
    let done = computer.act(window.id, action);
    spend(|s| {
        s.read_ms += read;
        s.act_ms += ms_since(acting);
    });
    done?;
    Ok(before)
}

/// Wait for the window to change and hold still (or for the time to run out), then say in a few lines what changed:
/// so the model knows at once whether its step worked, without a fixed wait or reading the whole window again.
fn settle(computer: &dyn Computer, window: &Window, before: &Snapshot) -> String {
    let (poll, most) = computer.settle_times();
    let started = std::time::Instant::now();
    // Where the program says what changed, the wait ends on that (a scroll's moving and a drawn window's picture
    // raise no events worth trusting, so those poll).
    if computer.hears_changes() && before.places.is_none() && before.picture.is_none()
        && let Some(said) = settle_on_events(computer, window, before, started, most)
    {
        spend(|s| s.wait_ms += ms_since(started));
        return said;
    }
    let quiet = std::time::Duration::from_millis(SETTLE_QUIET_MS).min(most);
    let mut last: Option<Snapshot> = None;
    // When the window last looked different from the look before.
    let mut moved = started;
    loop {
        std::thread::sleep(poll);
        let now = snapshot(computer, window.id, before.places.is_some());
        let changed = now != *before;
        if changed && last.as_ref() == Some(&now) {
            if moved.elapsed() >= quiet {
                break;
            }
        } else {
            moved = std::time::Instant::now();
        }
        last = changed.then_some(now);
        if started.elapsed() >= most {
            break;
        }
    }
    spend(|s| s.wait_ms += ms_since(started));
    match last {
        None => format!(" {NOTHING_CHANGED} within {} seconds (if the program is slow, read it again).", most.as_secs_f32()),
        Some(after) => format!("\n{}", changes(before, &after)),
    }
}

/// How a step's result begins its last part when the window did not change, so a reflex can tell.
const NOTHING_CHANGED: &str = mobius_agent::proof::UNCHANGED;
/// The line that says a drawn window's picture changed, after which the new picture is attached.
const PICTURE_CHANGED: &str = "The picture in the window changed";

/// After the program's last event, how long nothing more is heard before the window is read.
const EVENT_QUIET_MS: u64 = 50;
/// How long a step that changes nothing waits for a first event.
const NO_EVENT_MS: u64 = 200;
const EVENT_POLL_MS: u64 = 10;

/// Wait on the program's own events: read the window once they have been quiet a moment, or once none came at all.
/// `None` hands back to polling: when the events came but the window doesn't look changed yet (focus moving, a
/// window brought forward, then the real change later), or the window changed without saying so.
fn settle_on_events(computer: &dyn Computer, window: &Window, before: &Snapshot, started: std::time::Instant, most: std::time::Duration) -> Option<String> {
    let quiet = std::time::Duration::from_millis(EVENT_QUIET_MS);
    let none = std::time::Duration::from_millis(NO_EVENT_MS).min(most);
    loop {
        std::thread::sleep(std::time::Duration::from_millis(EVENT_POLL_MS));
        match computer.last_change(window.id) {
            Some(at) if at.elapsed() >= quiet => {
                let now = snapshot(computer, window.id, false);
                return (now != *before).then(|| format!("\n{}", changes(before, &now)));
            }
            None if started.elapsed() >= none => {
                let now = snapshot(computer, window.id, false);
                return (now == *before).then(|| format!(" {NOTHING_CHANGED} within {} seconds (if the program is slow, read it again).", none.as_secs_f32()));
            }
            _ if started.elapsed() >= most => return None,
            _ => {}
        }
    }
}

/// What changed between two looks at a window, as short lines: windows opened and closed, whether the view scrolled,
/// controls that appeared (+) and went (-).
fn changes(before: &Snapshot, after: &Snapshot) -> String {
    let mut lines = Vec::new();
    if let (Some(was), Some(now)) = (&before.places, &after.places)
        && was != now
    {
        lines.push("The view scrolled.".to_owned());
    }
    if let (Some(was), Some(now)) = (before.picture, after.picture)
        && was != now
    {
        // Which picture it is now, so the same key moving a game on each time is not taken for going in circles.
        lines.push(format!("{PICTURE_CHANGED} (now picture {:06x}).", now & 0xff_ffff));
    }
    for w in after.windows.iter().filter(|w| !before.windows.iter().any(|b| b.id == w.id)) {
        lines.push(format!("A window opened: {} \"{}\" window {}", w.app, cut(&w.title), w.id));
    }
    for w in before.windows.iter().filter(|w| !after.windows.iter().any(|a| a.id == w.id)) {
        lines.push(format!("A window closed: {} \"{}\" window {}", w.app, cut(&w.title), w.id));
    }
    for w in after.windows.iter().filter(|w| before.windows.iter().any(|b| b.id == w.id && b.title != w.title)) {
        lines.push(format!("A window's title is now \"{}\" (window {})", cut(&w.title), w.id));
    }
    match (&before.controls, &after.controls) {
        (Some(was), Some(now)) => {
            let mut gone: Vec<&String> = was.iter().collect();
            let mut added = Vec::new();
            for line in now {
                match gone.iter().position(|g| *g == line) {
                    Some(i) => {
                        gone.remove(i);
                    }
                    None => added.push(line),
                }
            }
            lines.extend(added.iter().map(|l| format!("+ {}", l.trim_start())));
            lines.extend(gone.iter().map(|l| format!("- {}", l.trim_start())));
        }
        (Some(_), None) => lines.push("This window can no longer be read: it may have closed.".into()),
        _ => {}
    }
    let more = lines.len().saturating_sub(MAX_CHANGES);
    lines.truncate(MAX_CHANGES);
    let mut out = format!("What changed:\n{}", lines.join("\n"));
    if more > 0 {
        out.push_str(&format!("\n… and {more} more changes: read the window to see it all."));
    }
    out
}

/// A picture of the window with its controls boxed and numbered, and the numbered list, as a result whose picture the
/// agent hands to the model as a picture.
fn look(computer: &dyn Computer, args: &Value) -> Result<String, String> {
    let window = find_window(computer, args)?;
    let controls = computer.read(window.id, MAX_CONTROLS).unwrap_or_default();
    // Asked for before and after the picture, so a field that moves or appears while it is taken is covered too.
    let mut fields = fields_of(&controls);
    fields.extend(computer.fields(window.id).map_err(no_picture)?);
    let mut shot = computer.capture(window.id)?;
    fields.extend(computer.fields(window.id).map_err(no_picture)?);
    if shot.width == 0 || shot.height == 0 || shot.rgba.len() != shot.width as usize * shot.height as usize * 4 {
        return Err("The picture of that window came back empty. Is it minimised? Use computer.focus first.".into());
    }
    // A password can be on the screen in plain letters ("Show password"), so its field is painted over before anything
    // else is made from the picture.
    let small = picture::drawn_small(&shot);
    let mut covered = false;
    for field in fields.iter().filter(|c| secret(c)) {
        // Where it is on the screen, and where it is at the program's own size, whenever that differs: a bit too much
        // covered is better than a password missed.
        covered |= picture::cover(&mut shot, field.bounds);
        if (shot.own_scale - 1.0).abs() > f32::EPSILON {
            let own = picture::at_own_size(&shot, field.bounds);
            covered |= picture::cover(&mut shot, own);
        }
    }
    if small {
        picture::enlarge(&mut shot);
    }
    let inside = |c: &Control| {
        let (x, y, w, h) = c.bounds;
        w > 0 && h > 0 && x + w > shot.left && y + h > shot.top && x < shot.left + shot.width as i32 && y < shot.top + shot.height as i32
    };
    let marks: Vec<&Control> = controls.iter().filter(|c| c.depth > 0 && is_pressable(&c.role) && inside(c)).take(MAX_MARKS).collect();
    let mut edge = LOOK_EDGE;
    let (png, w, h) = loop {
        let (w, h, mut pixels) = picture::scaled(&shot, edge);
        let scale = w as f32 / shot.width as f32;
        for (i, c) in marks.iter().enumerate() {
            let (x, y, cw, ch) = c.bounds;
            let at = |v: i32, origin: i32| ((v - origin) as f32 * scale).round() as i32;
            picture::mark(&mut pixels, w, h, (at(x, shot.left), at(y, shot.top), (cw as f32 * scale).round() as i32, (ch as f32 * scale).round() as i32), i + 1);
        }
        let png = picture::png(&pixels, w, h)?;
        if png.len() <= LOOK_BYTES || edge <= 480 {
            break (png, w, h);
        }
        edge = edge * 3 / 4;
    };
    computer.saw(window.id, Seen { left: shot.left, top: shot.top, width: shot.width, height: shot.height, scale: w as f32 / shot.width as f32 });
    use base64::Engine as _;
    let url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png));
    let mut text = format!("{} \"{}\" window {}: a picture {w}x{h} of it is attached.", window.app, cut(&window.title), window.id);
    if covered {
        text.push_str(" Password fields are covered on it: Mobius never reads them.");
    }
    if marks.is_empty() {
        text.push_str(" No controls are marked on it: click a spot with computer.click_at and x and y measured on this picture.");
    } else {
        text.push_str(" Marked controls, by number, with their centres on this picture (click them by name with computer.click):\n");
        let scale = w as f32 / shot.width as f32;
        for (i, c) in marks.iter().enumerate() {
            let (cx, cy) = center(c);
            let (x, y) = (((cx - shot.left) as f32 * scale).round() as i32, ((cy - shot.top) as f32 * scale).round() as i32);
            text.push_str(&format!("#{} {} at {x},{y}{}\n", i + 1, described(c), if c.enabled { "" } else { " (disabled)" }));
        }
    }
    Ok(json!({ "text": text, "pictures": [url] }).to_string())
}

/// Why no picture of a window is given: a password showing in it could not be ruled out.
fn no_picture(why: String) -> String {
    format!("No picture of that window: Mobius could not tell where its password fields are, so one could show. {why} Read it with computer.read, or ask the person.")
}

/// When acting changed a drawn window's picture, the new picture comes back with the result, as computer.look gives
/// it: in the bench's drawn games the model looked again after every step, a model call of its own each time (5.8 s
/// a step with the look against about 3 s without). Nothing is added when the picture can't be taken.
fn with_new_picture(computer: &dyn Computer, args: &Value, said: String) -> String {
    if !said.contains(PICTURE_CHANGED) {
        return said;
    }
    let Some(seen) = look(computer, args).ok().and_then(|l| serde_json::from_str::<Value>(&l).ok()) else { return said };
    let Some(url) = seen["pictures"][0].as_str() else { return said };
    let about = seen["text"].as_str().unwrap_or_default();
    json!({ "text": format!("{said}\nThe window now, as computer.look would show it: {about}"), "pictures": [url] }).to_string()
}

/// Ring a control (or a spot) on the screen with a label, without acting.
fn point(computer: &dyn Computer, args: &Value) -> Result<String, String> {
    let window = find_window(computer, args)?;
    let target = target_of(args)?.ok_or("Name the control to point at, or give x and y.")?;
    let label: String = text_arg(args, "label")?.chars().take(60).collect();
    let control = computer.find(window.id, &target)?;
    let (point, area, what) = match target {
        Target::Point { x, y } => ((x, y), None, format!("{x},{y}")),
        Target::Control { .. } => (center(&control), Some(control.bounds), described(&control)),
    };
    computer.show(Some(&Mark { point: Some(point), label, area, hold: Some(std::time::Duration::from_secs(POINT_HOLD_SECS)), ..Mark::default() }));
    Ok(format!("Pointed at {what} in {} for {POINT_HOLD_SECS} seconds.", window.app))
}

/// Controls worth a number on a picture: the ones a person presses, fills or picks.
fn is_pressable(role: &str) -> bool {
    matches!(role, "button" | "edit" | "check box" | "radio button" | "combo box" | "link" | "menu item" | "tab" | "list item" | "tree item" | "split button" | "slider" | "spinner" | "row" | "header item")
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

/// A field whose text is never read: marked as a password, or, since some programs don't mark theirs, named like one or
/// showing only dots.
pub fn secret(control: &Control) -> bool {
    const NAMES: [&str; 11] = ["password", "passwort", "passcode", "passphrase", "pin", "cvv", "cvc", "secret", "token", "2fa", "otp"];
    let name = control.name.to_lowercase();
    let dots = control.value.as_deref().map(str::trim).is_some_and(|v| !v.is_empty() && v.chars().all(|c| matches!(c, '•' | '●' | '*' | '∙' | '·')));
    control.password || (matches!(control.role.as_str(), "edit" | "document" | "combo box") && (dots || name.split(|c: char| !c.is_alphanumeric()).any(|word| NAMES.contains(&word))))
}

/// The controls of an outline, in tree order, that a password could be typed in. A document with controls in it is a
/// page, not a field: one titled "Reset your password" is not covered whole.
fn fields_of(controls: &[Control]) -> Vec<Control> {
    let page = |i: usize, c: &Control| c.role == "document" && controls.get(i + 1).is_some_and(|next| next.depth > c.depth);
    controls.iter().enumerate().filter(|(i, c)| c.password || (matches!(c.role.as_str(), "edit" | "document" | "combo box") && !page(*i, c))).map(|(_, c)| c.clone()).collect()
}

/// One control as a line of the outline: indent, role, "name", = value, [where] when asked for, and its state.
fn control_line(c: &Control, place: bool) -> String {
    let mut line = "  ".repeat(usize::from(c.depth.min(30)));
    line.push_str(&c.role);
    if !c.name.trim().is_empty() {
        line.push_str(&format!(" \"{}\"", cut(&c.name)));
    }
    if secret(c) {
        line.push_str(" (password field, not read)");
    } else if let Some(value) = c.value.as_deref().filter(|v| !v.trim().is_empty()) {
        line.push_str(&format!(" = \"{}\"", cut(value)));
    }
    if place {
        let (x, y, w, h) = c.bounds;
        line.push_str(&format!(" [{x},{y} {w}x{h}]"));
    }
    if !c.enabled {
        line.push_str(" disabled");
    }
    if c.focused {
        line.push_str(" focused");
    }
    line
}

/// A window's controls as an indented outline, one per line: role, "name", = value, [where], and its state.
pub fn controls_text(window: &Window, controls: &[Control]) -> String {
    let mut out = format!("{} \"{}\" window {}:\n", window.app, cut(&window.title), window.id);
    for c in controls.iter().take(MAX_CONTROLS) {
        out.push_str(&control_line(c, true));
        out.push('\n');
    }
    if controls.len() > MAX_CONTROLS {
        out.push_str(&format!("… and more controls not shown (the first {MAX_CONTROLS} are above).\n"));
    }
    out
}

/// Pixels (red, green, blue, alpha, row by row from the top) as a PNG file.
///
/// # Errors
/// When the pixels are not as many as the size says.
pub fn png(pixels: &[u8], w: u32, h: u32) -> Result<Vec<u8>, String> {
    picture::png(pixels, w, h)
}

/// A picture of a web page (a PNG of what is in view) as `browser.look` gives it: what is secret painted over, the things
/// that can be used boxed with their numbers, as a `data:` address. `looked` is what the page's script answered.
///
/// # Errors
/// When the picture can't be read or made.
pub fn page_picture(bytes: &[u8], looked: &Value) -> Result<String, String> {
    use base64::Engine as _;
    let unread = |_| "the picture of the page could not be read".to_owned();
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::normalize_to_color8() | png::Transformations::ALPHA);
    let mut reader = decoder.read_info().map_err(unread)?;
    let mut pixels = vec![0; reader.output_buffer_size().ok_or("the picture of the page is too large")?];
    let info = reader.next_frame(&mut pixels).map_err(unread)?;
    pixels.truncate(info.buffer_size());
    let rgba = match info.color_type {
        png::ColorType::Rgba => pixels,
        png::ColorType::GrayscaleAlpha => pixels.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(),
        _ => return Err("the picture of the page is of a kind Mobius does not know".into()),
    };
    let mut shot = Shot { left: 0, top: 0, width: info.width, height: info.height, rgba, own_scale: 1.0 };
    let wide = looked.pointer("/view/0").and_then(Value::as_f64).filter(|w| *w > 0.0).ok_or("the page has no size")?;
    let boxes = |key: &str, skip: usize| -> Vec<Vec<f64>> { looked.get(key).and_then(Value::as_array).into_iter().flatten().filter_map(|b| b.as_array().filter(|b| b.len() == 4 + skip).map(|b| b.iter().filter_map(Value::as_f64).collect())).collect() };
    // The page counts in its own pixels; its picture is as large as the screen shows it.
    let on = |scale: f64, b: &[f64]| ((b[0] * scale).round() as i32, (b[1] * scale).round() as i32, (b[2] * scale).round() as i32, (b[3] * scale).round() as i32);
    let scale = f64::from(shot.width) / wide;
    for b in boxes("covers", 0) {
        picture::cover(&mut shot, on(scale, &b));
    }
    let mut edge = LOOK_EDGE;
    loop {
        let (w, h, mut pixels) = picture::scaled(&shot, edge);
        for b in boxes("marks", 1).iter().take(MAX_PAGE_MARKS) {
            picture::mark(&mut pixels, w, h, on(f64::from(w) / wide, &b[1..]), b[0] as usize);
        }
        let png = picture::png(&pixels, w, h)?;
        if png.len() <= LOOK_BYTES || edge <= 480 {
            return Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png)));
        }
        edge = edge * 3 / 4;
    }
}

/// Making the picture computer.look gives: scaled down, controls boxed and numbered, encoded as PNG.
mod picture {
    use super::Shot;

    /// The marks' colour: Mobius's violet, and the white of the numbers.
    const MARK: [u8; 3] = [124, 92, 255];
    const INK: [u8; 3] = [255, 255, 255];
    /// Digits 0 to 9, three pixels wide and five high, a row to a byte (the low three bits, left to right).
    const DIGITS: [[u8; 5]; 10] = [
        [7, 5, 5, 5, 7],
        [2, 6, 2, 2, 7],
        [7, 1, 7, 4, 7],
        [7, 1, 7, 1, 7],
        [5, 5, 7, 1, 1],
        [7, 4, 7, 1, 7],
        [7, 4, 7, 5, 7],
        [7, 1, 1, 1, 1],
        [7, 5, 7, 5, 7],
        [7, 5, 7, 1, 7],
    ];
    /// How many screen pixels one pixel of a digit is.
    const DOT: i32 = 2;

    /// What a password field is painted over with, and how far past its edges.
    const COVER: [u8; 4] = [70, 70, 78, 255];
    const PAST: i32 = 3;

    /// Paints over a control, given where it is on the screen. Whether any of it was on the picture.
    pub fn cover(shot: &mut Shot, (x, y, w, h): (i32, i32, i32, i32)) -> bool {
        if w <= 0 || h <= 0 {
            return false;
        }
        let part = |from: i32, long: i32, origin: i32, most: u32| {
            let at = |v: i64| v.clamp(0, i64::from(most)) as usize;
            let start = i64::from(from) - i64::from(origin);
            (at(start - i64::from(PAST)), at(start + i64::from(long) + i64::from(PAST)))
        };
        let ((left, right), (top, bottom)) = (part(x, w, shot.left, shot.width), part(y, h, shot.top, shot.height));
        for row in top..bottom {
            for column in left..right {
                let i = (row * shot.width as usize + column) * 4;
                shot.rgba[i..i + 4].copy_from_slice(&COVER);
            }
        }
        left < right && top < bottom
    }

    /// A place on the screen, where the program's own size puts it in the picture.
    pub fn at_own_size(shot: &Shot, (x, y, w, h): (i32, i32, i32, i32)) -> (i32, i32, i32, i32) {
        let own = |v: i32| (v as f32 * shot.own_scale).floor() as i32;
        (shot.left + own(x - shot.left), shot.top + own(y - shot.top), own(w) + 2, own(h) + 2)
    }

    /// How much of the shot, from its top left corner, a program drawing at its own size fills.
    fn own_size(shot: &Shot) -> (usize, usize) {
        let own = |v: u32| ((v as f32 * shot.own_scale).ceil() as usize + 1).min(v as usize);
        (own(shot.width), own(shot.height))
    }

    /// Whether the window was surely drawn at its own, smaller size: nothing at all is drawn past that.
    pub fn drawn_small(shot: &Shot) -> bool {
        let (width, (w, h)) = (shot.width as usize, own_size(shot));
        shot.own_scale > 0.0
            && shot.own_scale < 1.0
            && shot.rgba.chunks_exact(width * 4).enumerate().all(|(y, row)| row[if y < h { w * 4 } else { 0 }..].chunks_exact(4).all(|p| p[..3] == [0, 0, 0]))
            && shot.rgba.chunks_exact(4).any(|p| p[..3] != [0, 0, 0])
    }

    /// A window drawn small, enlarged to its size on the screen as Windows does, so every place in it is where the
    /// screen has it: the marks, and a spot clicked on the picture.
    pub fn enlarge(shot: &mut Shot) {
        let (width, height) = (shot.width as usize, shot.height as usize);
        let mut out = vec![0u8; shot.rgba.len()];
        for y in 0..height {
            let from = (((y as f32 + 0.5) * shot.own_scale) as usize).min(height - 1) * width;
            for x in 0..width {
                let i = (from + (((x as f32 + 0.5) * shot.own_scale) as usize).min(width - 1)) * 4;
                let o = (y * width + x) * 4;
                out[o..o + 4].copy_from_slice(&shot.rgba[i..i + 4]);
            }
        }
        shot.rgba = out;
        shot.own_scale = 1.0;
    }

    /// The shot scaled so its longest side is at most `edge` (averaging the pixels each new one covers).
    pub fn scaled(shot: &Shot, edge: u32) -> (u32, u32, Vec<u8>) {
        let longest = shot.width.max(shot.height);
        if longest <= edge {
            return (shot.width, shot.height, shot.rgba.clone());
        }
        let (w, h) = (((u64::from(shot.width) * u64::from(edge)) / u64::from(longest)).max(1) as u32, ((u64::from(shot.height) * u64::from(edge)) / u64::from(longest)).max(1) as u32);
        let mut out = vec![0u8; w as usize * h as usize * 4];
        for y in 0..h {
            let (y0, y1) = (y * shot.height / h, ((y + 1) * shot.height / h).max(y * shot.height / h + 1));
            for x in 0..w {
                let (x0, x1) = (x * shot.width / w, ((x + 1) * shot.width / w).max(x * shot.width / w + 1));
                let mut sum = [0u32; 4];
                for sy in y0..y1.min(shot.height) {
                    for sx in x0..x1.min(shot.width) {
                        let i = (sy as usize * shot.width as usize + sx as usize) * 4;
                        for (k, s) in sum.iter_mut().enumerate() {
                            *s += u32::from(shot.rgba[i + k]);
                        }
                    }
                }
                let n = ((y1.min(shot.height) - y0) * (x1.min(shot.width) - x0)).max(1);
                let o = (y as usize * w as usize + x as usize) * 4;
                for k in 0..4 {
                    out[o + k] = (sum[k] / n) as u8;
                }
            }
        }
        (w, h, out)
    }

    fn put(pixels: &mut [u8], w: u32, h: u32, x: i32, y: i32, colour: [u8; 3]) {
        if x < 0 || y < 0 || x >= w as i32 || y >= h as i32 {
            return;
        }
        let i = (y as usize * w as usize + x as usize) * 4;
        pixels[i..i + 3].copy_from_slice(&colour);
        pixels[i + 3] = 255;
    }

    /// A box round a control (two pixels wide) and its number on a tab at the box's top left corner.
    pub fn mark(pixels: &mut [u8], w: u32, h: u32, (x, y, bw, bh): (i32, i32, i32, i32), number: usize) {
        for t in 0..2 {
            for i in x..x + bw {
                put(pixels, w, h, i, y + t, MARK);
                put(pixels, w, h, i, y + bh - 1 - t, MARK);
            }
            for j in y..y + bh {
                put(pixels, w, h, x + t, j, MARK);
                put(pixels, w, h, x + bw - 1 - t, j, MARK);
            }
        }
        let digits: Vec<usize> = number.to_string().bytes().map(|b| usize::from(b - b'0')).collect();
        let (tab_w, tab_h) = (digits.len() as i32 * 4 * DOT + DOT, 7 * DOT);
        // The tab sits above the box where there is room, else just inside it.
        let (tx, ty) = (x.clamp(0, (w as i32 - tab_w).max(0)), if y - tab_h >= 0 { y - tab_h } else { y.max(0) });
        for j in ty..ty + tab_h {
            for i in tx..tx + tab_w {
                put(pixels, w, h, i, j, MARK);
            }
        }
        for (n, d) in digits.iter().enumerate() {
            for (row, bits) in DIGITS[*d].iter().enumerate() {
                for col in 0..3 {
                    if bits & (4 >> col) != 0 {
                        for dy in 0..DOT {
                            for dx in 0..DOT {
                                put(pixels, w, h, tx + DOT + (n as i32 * 4 + col) * DOT + dx, ty + DOT + row as i32 * DOT + dy, INK);
                            }
                        }
                    }
                }
            }
        }
    }

    pub fn png(pixels: &[u8], w: u32, h: u32) -> Result<Vec<u8>, String> {
        let mut out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut out, w, h);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder.set_compression(png::Compression::Fast);
            let mut writer = encoder.write_header().map_err(|e| format!("The picture could not be made: {e}"))?;
            writer.write_image_data(pixels).map_err(|e| format!("The picture could not be made: {e}"))?;
        }
        Ok(out)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn a_picture_of_a_page_has_its_things_numbered_and_its_secrets_covered() {
        // A white page 100 wide, pictured at twice its size.
        let white = png(&[255; 200 * 120 * 4], 200, 120).unwrap();
        let looked = json!({ "view": [100, 60], "marks": [[7, 10, 20, 30, 10]], "covers": [[60, 30, 20, 10]] });
        let url = page_picture(&white, &looked).unwrap();
        use base64::Engine as _;
        let bytes = base64::engine::general_purpose::STANDARD.decode(url.strip_prefix("data:image/png;base64,").unwrap()).unwrap();
        let mut reader = png::Decoder::new(std::io::Cursor::new(bytes)).read_info().unwrap();
        let mut out = vec![0; reader.output_buffer_size().unwrap()];
        reader.next_frame(&mut out).unwrap();
        let at = |x: usize, y: usize| [out[(y * 200 + x) * 4], out[(y * 200 + x) * 4 + 1], out[(y * 200 + x) * 4 + 2]];
        assert_eq!(at(20, 50), [124, 92, 255], "the box round the numbered thing");
        assert_eq!(at(140, 70), [70, 70, 78], "the secret is painted over");
        assert_eq!(at(190, 110), [255, 255, 255], "the rest is as it was");
        assert!(page_picture(b"not a picture", &looked).is_err());
    }

    struct Fake {
        windows: Vec<Window>,
        controls: Vec<Control>,
        did: Mutex<Vec<String>>,
        /// What acting does to the window: controls that appear, and a window that opens.
        after_act: Option<(Vec<Control>, Option<Window>)>,
        acted: Mutex<bool>,
        /// Whether a scroll moves the controls inside the window (10 px a line), and how far it has.
        scrolls: bool,
        scrolled: Mutex<i32>,
        /// Whether acting changes the window's pixels, as a game's drawing does.
        paints: bool,
        looks: Mutex<std::collections::HashMap<u64, Seen>>,
        /// Controls out of view, which only `reveal` finds.
        hidden: Vec<Control>,
        /// Hearing the program's events: how long after acting its event comes (`None`: none comes), and when it did.
        hears: Option<Option<u64>>,
        heard: Mutex<Option<std::time::Instant>>,
        most_ms: u64,
        /// Where the person's pointer is, and over which window.
        pointer: Option<((i32, i32), u64)>,
    }
    impl Computer for Fake {
        fn windows(&self) -> Result<Vec<Window>, String> {
            let mut windows = self.windows.clone();
            if *self.acted.lock().unwrap()
                && let Some((_, Some(w))) = &self.after_act
            {
                windows.insert(0, w.clone());
            }
            Ok(windows)
        }
        fn read(&self, window: u64, limit: usize) -> Result<Vec<Control>, String> {
            self.did.lock().unwrap().push(format!("read {window}"));
            let mut controls = self.controls.clone();
            if *self.acted.lock().unwrap()
                && let Some((more, _)) = &self.after_act
            {
                controls.extend(more.iter().cloned());
            }
            let by = *self.scrolled.lock().unwrap() * 10;
            for c in controls.iter_mut().filter(|c| c.depth > 0) {
                c.bounds.1 -= by;
            }
            Ok(controls.into_iter().take(limit).collect())
        }
        fn settle_times(&self) -> (std::time::Duration, std::time::Duration) {
            (std::time::Duration::from_millis(1), std::time::Duration::from_millis(self.most_ms))
        }
        fn hears_changes(&self) -> bool {
            self.hears.is_some()
        }
        fn last_change(&self, _window: u64) -> Option<std::time::Instant> {
            self.heard.lock().unwrap().filter(|at| *at <= std::time::Instant::now())
        }
        fn capture(&self, _window: u64) -> Result<Shot, String> {
            let shade = if self.paints && *self.acted.lock().unwrap() { 10 } else { 240 };
            Ok(Shot { left: 0, top: 0, width: 200, height: 120, rgba: vec![shade; 200 * 120 * 4], own_scale: 1.0 })
        }
        fn saw(&self, window: u64, seen: Seen) {
            self.looks.lock().unwrap().insert(window, seen);
        }
        fn seen(&self, window: u64) -> Option<Seen> {
            self.looks.lock().unwrap().get(&window).copied()
        }
        fn open(&self, app: &str) -> Result<(), String> {
            self.did.lock().unwrap().push(format!("open {app}"));
            Ok(())
        }
        fn focus(&self, window: u64) -> Result<(), String> {
            self.did.lock().unwrap().push(format!("focus {window}"));
            Ok(())
        }
        fn find(&self, _window: u64, target: &Target) -> Result<Control, String> {
            match target {
                Target::Control { name, .. } => {
                    let mut shown = self.read(0, usize::MAX)?;
                    shown.extend(self.hidden.iter().cloned());
                    shown.into_iter().find(|c| c.name.eq_ignore_ascii_case(name)).ok_or_else(|| format!("No control called \"{name}\"."))
                }
                Target::Point { x, y } => {
                    let holds = |c: &&Control| c.depth > 0 && *x >= c.bounds.0 && *y >= c.bounds.1 && *x < c.bounds.0 + c.bounds.2 && *y < c.bounds.1 + c.bounds.3;
                    Ok(self.controls.iter().rfind(holds).unwrap_or(&self.controls[0]).clone())
                }
            }
        }
        fn act(&self, window: u64, action: &Action) -> Result<(), String> {
            self.did.lock().unwrap().push(format!("act {window} {action:?}"));
            *self.acted.lock().unwrap() = true;
            if let Some(Some(after)) = self.hears {
                *self.heard.lock().unwrap() = Some(std::time::Instant::now() + std::time::Duration::from_millis(after));
            }
            if let Action::Scroll { lines, .. } = action
                && self.scrolls
            {
                *self.scrolled.lock().unwrap() += lines;
            }
            Ok(())
        }
        fn pointer(&self) -> Option<((i32, i32), u64)> {
            self.pointer
        }
        fn show(&self, mark: Option<&Mark>) {
            let mut did = self.did.lock().unwrap();
            did.push(format!("show {}", mark.map_or("none", |m| m.label.as_str())));
            did.extend(mark.iter().flat_map(|m| &m.meant).map(|(area, name)| format!("show ring {name} {area:?}")));
        }
        fn reveal(&self, _window: u64, name: &str) -> Option<Control> {
            let found = self.hidden.iter().find(|c| c.name.eq_ignore_ascii_case(name)).cloned();
            if found.is_some() {
                self.did.lock().unwrap().push(format!("reveal {name}"));
            }
            found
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
            after_act: None,
            acted: Mutex::new(false),
            scrolls: false,
            scrolled: Mutex::new(0),
            paints: false,
            looks: Mutex::new(std::collections::HashMap::new()),
            hidden: Vec::new(),
            hears: None,
            heard: Mutex::new(None),
            most_ms: 20,
            pointer: None,
        }
    }

    /// What the fake did, without the reading done to see what changed.
    fn done(f: &Fake) -> Vec<String> {
        f.did.lock().unwrap().iter().filter(|d| !d.starts_with("read")).cloned().collect()
    }

    #[test]
    fn what_the_pointer_is_on_goes_with_what_the_person_says() {
        let c = |depth, role: &str, name: &str, bounds| Control { depth, role: role.into(), name: name.into(), bounds, enabled: true, ..Control::default() };
        let mut f = fake();
        f.controls = vec![
            c(0, "window", "Shop", (0, 0, 800, 600)),
            c(1, "list", "Desks", (0, 0, 800, 500)),
            c(2, "list item", "", (0, 0, 200, 200)),
            c(3, "image", "", (0, 0, 200, 120)),
            c(3, "text", "Oak desk", (10, 130, 100, 20)),
            c(3, "text", "$740", (10, 160, 100, 20)),
            c(2, "list item", "", (200, 0, 200, 200)),
            c(3, "text", "Walnut desk", (210, 130, 100, 20)),
        ];
        // On the picture, which has no name: the product it belongs to is told, and not the one beside it.
        f.pointer = Some(((60, 60), 11));
        let text = run(&f, FRONT, &json!({})).unwrap();
        let told = text.split("Their pointer is on ").nth(1).unwrap();
        assert!(told.starts_with("image [0,0 200x120]. It belongs with:\n  text \"Oak desk\" [10,130 100x20]\n  text \"$740\""), "{told}");
        assert!(!told.contains("Walnut"), "{told}");
        // On empty space in the big list: only the list is named, not everything in it.
        f.pointer = Some(((600, 400), 11));
        let text = run(&f, FRONT, &json!({})).unwrap();
        let told = text.split("Their pointer is on ").nth(1).unwrap();
        assert!(told.starts_with("list \"Desks\"") && !told.contains("belongs with"), "{told}");
        // Over Mobius, or nothing known: nothing is said.
        f.pointer = None;
        assert!(!run(&f, FRONT, &json!({})).unwrap().contains("pointer is on"));
        // The ring goes round the whole product, only when asked for.
        assert!(!f.did.lock().unwrap().iter().any(|d| d.starts_with("show")));
        f.pointer = Some(((60, 60), 11));
        run(&f, FRONT, &json!({ "ring": true })).unwrap();
        assert!(f.did.lock().unwrap().contains(&"show ring Oak desk (0, 0, 200, 200)".to_owned()), "{:?}", f.did.lock().unwrap());
        // A password field is named, never read.
        let mut f = fake();
        f.pointer = Some(((20, 55), 11));
        let text = run(&f, FRONT, &json!({})).unwrap();
        assert!(text.contains("Their pointer is on edit \"PIN\" (password field, not read)") && !text.contains("1234"), "{text}");
    }

    #[test]
    fn the_pointer_points_where_it_rests_not_where_it_passes() {
        let began = std::time::Instant::now();
        let at = |ms: u64, x: i32| (began + std::time::Duration::from_millis(ms), ((x, 100), 11));
        // It rests on one thing, crosses another, and rests on a third.
        let mut seen: Vec<_> = (0..8).map(|i| at(i * 60, 100 + (i as i32 % 3) * 5)).collect();
        seen.extend([at(480, 200), at(540, 320), at(600, 420)]);
        seen.extend((0..8).map(|i| at(660 + i * 60, 500)));
        let places: Vec<i32> = pointing::rests(&seen).iter().map(|p| p.0.0).collect();
        assert_eq!(places, [105, 500]);
        // Never still: nothing is taken from it.
        let seen: Vec<_> = (0..20).map(|i| at(i * 60, i as i32 * 60)).collect();
        assert!(pointing::rests(&seen).is_empty());
        assert!(pointing::rests(&[]).is_empty());
    }

    #[test]
    fn click_this_presses_what_the_pointer_is_on_unless_it_sends_or_pays() {
        let mut f = fake();
        f.controls.push(Control { depth: 1, role: "button".into(), name: "Bold".into(), bounds: (200, 20, 40, 24), enabled: true, ..Control::default() });
        f.controls.push(Control { depth: 1, role: "button".into(), name: "Send".into(), bounds: (300, 20, 40, 24), enabled: true, ..Control::default() });
        f.pointer = Some(((210, 30), 11));
        assert!(reflex(&f, "click this").unwrap().unwrap().starts_with("Clicked button \"Bold\""));
        f.pointer = Some(((310, 30), 11));
        assert!(reflex(&f, "click that button").is_none(), "for the model, which asks");
        // In another window than the one in front, or nowhere known: the model.
        f.pointer = Some(((210, 30), 22));
        assert!(reflex(&f, "click this").is_none());
        f.pointer = None;
        assert!(reflex(&f, "click this").is_none());
    }

    #[test]
    fn plain_commands_are_reflexes_and_anything_more_is_for_the_model() {
        let p = |s: &str| Reflex::parse(s);
        assert_eq!(p("Click Save."), Some(Reflex::Press("save".into())));
        assert_eq!(p("hey mobius click on the Save button please"), Some(Reflex::Press("save".into())));
        assert_eq!(p("press the play button"), Some(Reflex::Press("play".into())));
        assert_eq!(p("Press Enter"), Some(Reflex::Keys("enter".into())));
        assert_eq!(p("hit the escape key"), Some(Reflex::Keys("esc".into())));
        assert_eq!(p("press control s"), Some(Reflex::Keys("ctrl+s".into())));
        assert_eq!(p("undo"), Some(Reflex::Keys("ctrl+z".into())));
        // "click enter" is a control called Enter, not the key.
        assert_eq!(p("click enter"), None);
        assert_eq!(p("scroll down"), Some(Reflex::Scroll(6)));
        assert_eq!(p("scroll up a bit"), Some(Reflex::Scroll(-3)));
        assert_eq!(p("Type Hello, Sam and Jo"), Some(Reflex::Type("Hello, Sam and Jo".into())));
        // Two steps, a condition, or a request: the model.
        assert_eq!(p("click File and then Save"), None);
        assert_eq!(p("click save, then close it"), None);
        assert_eq!(p("click every box"), None);
        assert_eq!(p("scroll down until you see the total"), None);
        assert_eq!(p("can you find the cheapest flight"), None);
        assert_eq!(p("click the third button from the left in the top toolbar"), None);
        assert_eq!(p(""), None);
    }

    #[test]
    fn typing_then_a_key_a_key_a_few_times_and_finding_an_item_are_reflexes_too() {
        let p = |s: &str| Reflex::parse(s);
        assert_eq!(p("type 42 and press Enter"), Some(Reflex::TypeThen("42".into(), "enter".into())));
        assert_eq!(p("Type Hello, Sam, then press the tab key"), Some(Reflex::TypeThen("Hello, Sam".into(), "tab".into())));
        assert_eq!(p("Type Hello, Sam, then press tab"), Some(Reflex::TypeThen("Hello, Sam".into(), "tab".into())));
        assert_eq!(p("type café and hit return"), Some(Reflex::TypeThen("café".into(), "enter".into())));
        assert_eq!(p("type press enter"), Some(Reflex::Type("press enter".into())));
        assert_eq!(p("press down 3 times"), Some(Reflex::KeysTimes("down".into(), 3)));
        assert_eq!(p("press the down arrow twice"), Some(Reflex::KeysTimes("down".into(), 2)));
        assert_eq!(p("hit right five times"), Some(Reflex::KeysTimes("right".into(), 5)));
        assert_eq!(p("press down 40 times"), None, "a long run is a plan");
        assert_eq!(p("click down 3 times"), None);
        assert_eq!(p("find the iron rope in the list and click it"), Some(Reflex::FindPress("iron rope".into())));
        assert_eq!(p("Find Copper boots in the list and click it"), Some(Reflex::FindPress("Copper boots".into())), "as said, for Windows");
        assert_eq!(p("scroll to Settings and click it"), Some(Reflex::FindPress("Settings".into())));
        assert_eq!(p("find the cheapest flight and click it"), None);
        assert_eq!(p("find my report"), None);
    }

    #[test]
    fn a_reflex_scrolls_the_list_until_the_item_shows_then_clicks_it() {
        let mut f = fake();
        f.controls.insert(0, Control { depth: 0, role: "window".into(), name: "Shop".into(), bounds: (0, 0, 400, 300), enabled: true, ..Control::default() });
        f.controls.push(Control { depth: 1, role: "list".into(), name: "Items".into(), bounds: (0, 40, 400, 200), enabled: true, ..Control::default() });
        f.scrolls = true;
        // The item is in the outline only once the list has scrolled (a long list shows what is in view).
        f.after_act = Some((vec![Control { depth: 2, role: "list item".into(), name: "Iron rope".into(), bounds: (10, 120, 200, 20), enabled: true, ..Control::default() }], None));
        let said = reflex(&f, "find the iron rope in the list and click it").unwrap().unwrap();
        assert!(said.starts_with("Found it after scrolling 1 times. Clicked list item \"Iron rope\""), "{said}");
        let did = done(&f);
        assert!(did.iter().any(|d| d.starts_with("act 11 Scroll")) && did.last().unwrap().starts_with("act 11 Click"), "{did:?}");
        // Not there, and the list does not move: the model looks, and the timing row says why.
        let mut f = fake();
        f.controls.push(Control { depth: 1, role: "list".into(), name: "Items".into(), bounds: (0, 40, 400, 200), enabled: true, ..Control::default() });
        assert_eq!(reflex(&f, "find the iron rope and click it"), None);
        let why = take_reflex_miss().unwrap();
        assert!(why.starts_with("not found; the list stopped moving after 0 scrolls"), "{why}");
        // Windows finds it out of view (the bench's Inventory, 68 rows down): one step, no scrolling of our own.
        f.hidden.push(Control { depth: 2, role: "list item".into(), name: "Copper boots".into(), bounds: (10, 120, 200, 20), enabled: true, ..Control::default() });
        f.after_act = Some((f.hidden.clone(), None));
        let said = reflex(&f, "find Copper boots in the list and click it").unwrap().unwrap();
        assert!(said.starts_with("Scrolled to it. Clicked list item \"Copper boots\""), "{said}");
        let did = done(&f);
        let from = did.iter().position(|d| d.starts_with("reveal")).unwrap();
        assert!(!did[from..].iter().any(|d| d.starts_with("act 11 Scroll")), "{did:?}");
    }

    #[test]
    fn a_reflex_presses_a_key_a_few_times_and_types_then_presses_enter() {
        let f = fake();
        let said = reflex(&f, "press down 3 times").unwrap().unwrap();
        assert!(said.starts_with("Pressed down 3 times in excel."), "{said}");
        assert_eq!(done(&f).iter().filter(|d| d.starts_with("act 11 Keys")).count(), 3);
        let f = fake();
        let said = reflex(&f, "type 42 and press enter").unwrap().unwrap();
        assert!(said.starts_with("Typed 2 characters") && said.contains("Pressed enter"), "{said}");
        let did: Vec<String> = done(&f).into_iter().filter(|d| d.starts_with("act")).collect();
        assert!(did[0].starts_with("act 11 Type") && did[1].starts_with("act 11 Keys"), "{did:?}");
    }

    #[test]
    fn a_reflex_clicks_the_one_control_named_in_the_program_in_front() {
        let mut f = fake();
        f.controls.push(Control { depth: 2, role: "button".into(), name: "Save…".into(), value: None, bounds: (10, 110, 60, 24), enabled: true, focused: false, password: false });
        f.after_act = Some((vec![Control { depth: 1, role: "text".into(), name: "Saved".into(), ..Control::default() }], None));
        let text = reflex(&f, "click save").unwrap().unwrap();
        assert!(text.starts_with("Clicked button \"Save…\" in excel."), "{text}");
        assert!(done(&f).iter().any(|d| d.starts_with("act 11 Click")));
    }

    #[test]
    fn a_step_says_where_its_time_went_and_the_count_starts_again_once_taken() {
        let _ = take_spent();
        let f = fake();
        run(&f, TYPE, &json!({ "app": "excel", "window": 11, "text": "hi" })).unwrap();
        let spent = take_spent();
        // Nothing changed, so the step waited the whole settle time.
        assert!(spent.wait_ms >= f.settle_times().1.as_millis() as u64 - 5, "{spent:?}");
        assert_eq!(take_spent(), Spent::default());
        // Reading alone acts on nothing and waits for nothing.
        run(&f, READ, &json!({ "app": "excel", "window": 11 })).unwrap();
        assert_eq!(take_spent(), Spent::default());
    }

    #[test]
    fn a_scroll_counts_the_view_moving_and_a_reflex_scroll_that_moved_nothing_goes_to_the_model() {
        let mut f = fake();
        f.controls.insert(0, Control { depth: 0, role: "window".into(), name: "Budget".into(), bounds: (0, 0, 400, 300), enabled: true, ..Control::default() });
        f.scrolls = true;
        let said = reflex(&f, "scroll down").unwrap().unwrap();
        assert!(said.contains("What changed:\nThe view scrolled."), "{said}");
        assert!(!said.contains("+ "), "the same controls, only moved: {said}");
        // Nothing moved: the Live bar doesn't say it scrolled, the model looks at why.
        f.scrolls = false;
        *f.scrolled.lock().unwrap() = 0;
        assert_eq!(reflex(&f, "scroll down"), None);
        assert_eq!(done(&f).iter().filter(|d| d.starts_with("act 11 Scroll")).count(), 2);
        // Typing that moves the view is still nothing changed: only a scroll counts where things are.
        let f = fake();
        let said = run(&f, TYPE, &json!({ "app": "excel", "window": 11, "text": "hi" })).unwrap();
        assert!(said.contains(NOTHING_CHANGED), "{said}");
    }

    #[test]
    fn a_reflex_leaves_risky_unclear_disabled_and_password_steps_to_the_model() {
        let mut f = fake();
        f.controls.push(Control { depth: 2, role: "button".into(), name: "Send".into(), value: None, bounds: (10, 110, 60, 24), enabled: true, focused: false, password: false });
        f.controls.push(Control { depth: 2, role: "button".into(), name: "Copy".into(), value: None, bounds: (10, 140, 60, 24), enabled: true, focused: false, password: false });
        f.controls.push(Control { depth: 3, role: "button".into(), name: "Copy".into(), value: None, bounds: (90, 140, 60, 24), enabled: true, focused: false, password: false });
        assert_eq!(reflex(&f, "click send"), None, "sends: the model asks first");
        assert_eq!(reflex(&f, "click copy"), None, "two of them: the model picks");
        assert_eq!(reflex(&f, "click submit"), None, "disabled");
        assert_eq!(reflex(&f, "click nothing like this"), None);
        // Typing where a password field has the keyboard.
        let mut f = fake();
        for c in &mut f.controls {
            c.focused = c.password;
        }
        assert_eq!(reflex(&f, "type 1234"), None);
        assert!(done(&f).iter().all(|d| !d.starts_with("act")), "{:?}", done(&f));
    }

    #[test]
    fn desktop_reflexes_switch_open_and_arrange_windows() {
        let p = |s: &str| Reflex::parse(s);
        assert_eq!(p("Open Spotify"), Some(Reflex::Open("spotify".into())));
        assert_eq!(p("switch to chrome"), Some(Reflex::Open("chrome".into())));
        assert_eq!(p("open the report"), None);
        assert_eq!(p("open my last email"), None);
        assert_eq!(p("show desktop"), Some(Reflex::Desktop("win+d")));
        assert_eq!(p("snap this left"), Some(Reflex::Desktop("win+left")));
        assert_eq!(p("minimize this window"), Some(Reflex::Desktop("win+down")));
        assert_eq!(p("next window"), Some(Reflex::NextWindow(true)));
        // A running program comes forward, even when Mobius is in front; another one starts.
        let mut f = fake();
        for w in &mut f.windows {
            w.focused = false;
        }
        assert!(reflex(&f, "switch to notepad").unwrap().unwrap().starts_with("Brought notepad \"todo.txt\" forward"));
        assert!(reflex(&f, "open budget").unwrap().unwrap().starts_with("Brought excel"), "by its title");
        assert!(reflex(&f, "open spotify").unwrap().unwrap().starts_with("Opened spotify"));
        assert!(reflex(&f, "next window").unwrap().unwrap().contains("excel"), "the next one that isn't minimised");
        assert_eq!(done(&f), ["focus 22", "focus 11", "open spotify", "focus 11"]);
        // Snapping needs a program in front to snap.
        assert_eq!(reflex(&f, "snap left"), None);
        let f = fake();
        assert!(reflex(&f, "snap left").unwrap().unwrap().starts_with("Pressed win+left in excel."));
    }

    #[test]
    fn a_reflex_types_only_into_a_field_and_counts_a_menu_read_twice_once() {
        // The keyboard on the menu bar after a menu closed (Notepad on the PC): typing there opens menus.
        let mut f = fake();
        for c in &mut f.controls {
            c.focused = false;
        }
        f.controls.push(Control { depth: 1, role: "menu item".into(), name: "File".into(), value: None, bounds: (0, 0, 40, 20), enabled: true, focused: true, password: false });
        assert_eq!(reflex(&f, "type hello"), None);
        assert!(reflex(&fake(), "type hello").unwrap().unwrap().starts_with("Typed 5 characters"));
        // An open menu's Save, read under the window and again as the menu's own pop-up: one control.
        let mut f = fake();
        let save = Control { depth: 3, role: "menu item".into(), name: "Save".into(), value: None, bounds: (0, 40, 120, 22), enabled: true, focused: false, password: false };
        f.controls.extend([save.clone(), Control { depth: 1, ..save }]);
        assert!(reflex(&f, "click save").unwrap().unwrap().starts_with("Clicked menu item \"Save\""));
    }

    #[test]
    fn a_reflex_needs_another_program_in_front() {
        let mut f = fake();
        for w in &mut f.windows {
            w.focused = false;
        }
        assert_eq!(reflex(&f, "press enter"), None);
        assert!(front(&f, false).is_err());
    }

    #[test]
    fn the_program_in_front_is_read_with_the_other_windows() {
        let text = run(&fake(), FRONT, &json!({})).unwrap();
        assert!(text.starts_with("The person is in excel now. excel \"Budget.xlsx - Excel\" window 11:"), "{text}");
        assert!(text.contains("edit \"Amount\" = \"42.50\""));
        assert!(text.contains("Also open: - notepad \"todo.txt\" window 22 (minimised)"), "{text}");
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
    fn a_program_that_runs_stays_behind_when_asked_to() {
        let f = fake();
        let said = run(&f, OPEN, &json!({ "app": "notepad", "behind": true })).unwrap();
        assert!(said.starts_with("notepad is already running, and was left where it is: window 22 "), "{said}");
        assert!(f.did.lock().unwrap().is_empty(), "nothing came forward");
        // One that doesn't run is started, and Mobius is told that it comes to the front.
        assert!(run(&f, OPEN, &json!({ "app": "word", "behind": true })).unwrap().contains("comes to the front"));
        assert_eq!(*f.did.lock().unwrap(), ["open word"]);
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
        // computer.front reads whichever program is in front, so it has no app to name: it runs only as a Live read,
        // and only while computer use is on, which covers every program (access.rs).
        for tool in tool_descriptions() {
            if tool["name"] != WINDOWS && tool["name"] != FRONT {
                assert_eq!(tool["resource_arg"], "app", "{}", tool["name"]);
            }
        }
    }

    fn fake_with_send() -> Fake {
        let mut f = fake();
        f.controls.push(Control { depth: 2, role: "button".into(), name: "Send now".into(), enabled: true, bounds: (100, 100, 40, 20), ..Control::default() });
        f.controls.push(Control { depth: 2, role: "button".into(), name: "Open".into(), enabled: true, bounds: (200, 100, 40, 20), ..Control::default() });
        f
    }

    #[test]
    fn a_click_finds_its_control_shows_where_it_acts_and_says_what_it_did() {
        let f = fake_with_send();
        let said = run(&f, CLICK, &json!({ "app": "excel", "window": 11, "control": "Open" })).unwrap();
        assert!(said.starts_with("Clicked button \"Open\" in excel."));
        let did = done(&f);
        assert_eq!(did[0], "show Clicking button \"Open\"");
        assert!(did[1].starts_with("act 11 Click { target: Control { name: \"Open\", role: None, index: 1 }, button: Left, double: false }"));
    }

    #[test]
    fn a_click_named_under_another_word_still_finds_its_control_and_one_with_no_target_says_how() {
        let f = fake_with_send();
        for key in ["name", "target"] {
            assert!(run(&f, CLICK, &json!({ "app": "excel", "window": 11, key: "Open" })).unwrap().starts_with("Clicked button \"Open\""), "{key}");
        }
        let said = run(&f, CLICK, &json!({ "app": "excel", "window": 11 })).unwrap_err();
        assert!(said.contains(r#"{"control": "#), "{said}");
    }

    #[test]
    fn a_click_that_would_send_or_delete_must_go_through_commit() {
        let f = fake_with_send();
        let refused = run(&f, CLICK, &json!({ "app": "excel", "window": 11, "control": "Send now" })).unwrap_err();
        assert!(refused.contains("computer.commit"));
        assert!(done(&f).is_empty());
        run(&f, COMMIT, &json!({ "app": "excel", "window": 11, "control": "Send now" })).unwrap();
        assert!(f.did.lock().unwrap().iter().any(|d| d.contains("Send now")));
    }

    #[test]
    fn mobius_never_types_into_a_password_field_nor_clicks_a_disabled_control() {
        let f = fake();
        assert!(run(&f, TYPE, &json!({ "app": "excel", "window": 11, "control": "PIN", "text": "1234" })).unwrap_err().contains("password"));
        assert!(run(&f, CLICK, &json!({ "app": "excel", "window": 11, "control": "Submit" })).unwrap_err().contains("computer.commit"), "Submit is risky before it is disabled");
        assert!(done(&f).is_empty());
        let said = run(&f, TYPE, &json!({ "app": "excel", "window": 11, "control": "Amount", "text": "99" })).unwrap();
        assert!(said.starts_with("Typed 2 characters in edit \"Amount\" in excel. Nothing in the window changed"), "{said}");
    }

    #[test]
    fn typing_goes_to_a_field_and_says_what_it_replaced() {
        let typed = |f: &Fake, args: Value| {
            let mut all = json!({ "app": "excel", "window": 11, "text": "Moss" });
            all.as_object_mut().unwrap().extend(args.as_object().unwrap().clone());
            run(f, TYPE, &all)
        };
        // A label is no field.
        let mut f = fake();
        f.controls[2] = Control { role: "text".into(), name: "Shed notes:".into(), ..f.controls[2].clone() };
        let refused = typed(&f, json!({ "control": "Shed notes:" })).unwrap_err();
        assert!(refused.contains("Nothing was typed: text \"Shed notes:\" is not a field"), "{refused}");
        assert!(done(&f).is_empty());
        // A page with no field in use takes keys (a word game does), and it is said.
        f.controls[0] = Control { role: PAGE.into(), name: "Garden".into(), value: None, ..f.controls[0].clone() };
        assert!(typed(&f, json!({})).unwrap().contains("may have gone nowhere"));
        assert_eq!(replaced(Some("Old words"), Some("Moss")), " This replaced what was there: \"Old words\". Tell the person if they didn't ask for that.");
        for (before, now) in [(Some("Old words"), Some("Old words, Moss")), (Some(" "), Some("Moss")), (None, Some("Moss")), (Some("Old words"), None)] {
            assert_eq!(replaced(before, now), "");
        }
        assert!(replaced(Some(&"a".repeat(1200)), Some("")).contains("(its start)"));
    }

    #[test]
    fn keys_that_take_words_out_say_which() {
        assert_eq!(removed("Moss and fern", ""), " This took out: \"Moss and fern\". Tell the person if they didn't ask for that.");
        assert_eq!(removed("Moss and fern", "Moss"), " This took out: \"and fern\". Tell the person if they didn't ask for that.");
        assert_eq!(removed("Moss and fern", "Pasted"), " This took out: \"Moss and fern\". Tell the person if they didn't ask for that.");
        // One letter, or nothing, is not worth saying.
        assert_eq!(removed("Moss", "Mos"), "");
        assert_eq!(removed("Moss", "Moss and more"), "");
        let keys = |k: &str| k.split('+').map(str::to_owned).collect::<Vec<_>>();
        for (pressed, takes) in [("ctrl+x", true), ("backspace", true), ("ctrl+delete", true), ("ctrl+v", true), ("ctrl+a", false), ("x", false), ("right", false)] {
            assert_eq!(takes_words_out(&keys(pressed)), takes, "{pressed}");
        }
        // The field is the one with the keyboard; the fake changes nothing, so nothing is said to be gone.
        let f = fake();
        assert!(!run(&f, KEYS, &json!({ "app": "excel", "window": 11, "keys": "backspace" })).unwrap().contains("took out"));
    }

    #[test]
    fn nothing_is_typed_or_pressed_where_it_would_send() {
        let on = |role: &str, name: &str| {
            let mut f = fake();
            f.controls[0] = Control { role: role.into(), name: name.into(), ..f.controls[0].clone() };
            f
        };
        let typed = |f: &Fake, text: &str| run(f, TYPE, &json!({ "app": "excel", "window": 11, "text": text }));
        for role in ["button", CHOICES, "check box", "radio button", "link", "menu item", "tab", "list item"] {
            let f = on(role, "Garden part");
            let refused = typed(&f, "Moss Grower").unwrap_err();
            assert!(refused.contains("Nothing was typed") && refused.contains(&format!("{role} \"Garden part\"")), "{refused}");
            assert!(done(&f).is_empty(), "{role}");
        }
        // Fields, documents, sheets and what draws itself take text; a calculator's button takes figures.
        for role in ["edit", "document", "combo box", "row", "pane", "control", "window"] {
            let said = typed(&on(role, "Garden part"), "Moss Grower").unwrap();
            assert!(said.starts_with(&format!("Typed 11 characters in {role} \"Garden part\" in excel.")), "{said}");
        }
        assert!(typed(&on("button", "Seven"), "12+3=").is_ok());
        assert!(typed(&on("button", "Send"), "12 3").is_err());
        // Enter and Space on a button that sends are asked about, as a click on it is; elsewhere they go.
        let press = |f: &Fake, tool: &str, keys: &str| run(f, tool, &json!({ "app": "excel", "window": 11, "keys": keys }));
        for keys in ["enter", "space"] {
            let f = on("button", "Send");
            assert!(press(&f, KEYS, keys).unwrap_err().contains("computer.commit"));
            assert!(done(&f).is_empty());
            assert!(press(&f, COMMIT, keys).is_ok());
            assert!(press(&on("button", "Next"), KEYS, keys).is_ok());
            assert!(press(&on("edit", "Send to"), KEYS, keys).is_ok());
        }
        assert!(press(&on("button", "Send"), KEYS, "tab").is_ok());
    }

    #[test]
    fn keys_are_checked_and_those_that_send_or_delete_are_asked_about() {
        assert_eq!(parse_keys("Ctrl+Shift+S").unwrap(), ["ctrl", "shift", "s"]);
        assert!(parse_keys("ctrl+banana").is_err());
        assert!(parse_keys("").is_err());
        let f = fake();
        assert!(run(&f, KEYS, &json!({ "app": "excel", "window": 11, "keys": "ctrl+enter" })).unwrap_err().contains("computer.commit"));
        assert!(run(&f, KEYS, &json!({ "app": "excel", "window": 11, "keys": "delete" })).is_err());
        assert!(run(&f, KEYS, &json!({ "app": "excel", "window": 11, "keys": "ctrl+s" })).unwrap().starts_with("Pressed ctrl+s in excel."));
        assert!(run(&f, COMMIT, &json!({ "app": "excel", "window": 11, "keys": "ctrl+enter" })).unwrap().starts_with("Pressed ctrl+enter in excel."));
    }

    #[test]
    fn steps_run_in_order_and_stop_at_the_first_that_fails() {
        let f = fake();
        let said = run(&f, STEPS, &json!({ "app": "excel", "window": 11, "steps": [
            { "do": "type", "control": "Amount", "text": "99" },
            { "do": "keys", "keys": "ctrl+s" },
            { "do": "click", "control": "Submit" },
            { "do": "keys", "keys": "tab" },
        ] })).unwrap();
        assert!(said.starts_with("1. Typed 2 characters in edit \"Amount\" in excel."), "{said}");
        assert!(said.contains("\n2. Pressed ctrl+s in excel."), "{said}");
        assert!(said.contains("\n3. Not done:") && said.contains("computer.commit"), "{said}");
        assert!(said.ends_with("Steps 4 to 4 were not done."), "{said}");
        assert_eq!(done(&f).iter().filter(|d| d.starts_with("act")).count(), 2, "the risky click and the step after it never ran");
        // A typo anywhere stops the run before anything happens; the first step failing is an error.
        let f = fake();
        assert!(run(&f, STEPS, &json!({ "app": "excel", "window": 11, "steps": [{ "do": "type", "control": "Amount", "text": "1" }, { "do": "commit" }] })).unwrap_err().starts_with("Step 2"));
        assert!(run(&f, STEPS, &json!({ "app": "excel", "window": 11, "steps": [{ "do": "type", "control": "PIN", "text": "1" }] })).unwrap_err().contains("password"));
        assert!(run(&f, STEPS, &json!({ "app": "excel", "window": 11, "steps": [] })).is_err());
        assert!(done(&f).is_empty());
        // The person taking over stops the run between steps.
        let said = steps(&f, &json!({ "app": "excel", "window": 11, "steps": [{ "do": "keys", "keys": "tab" }, { "do": "keys", "keys": "tab" }] }), &|| false).unwrap();
        assert!(said.contains("Stopped before step 2"), "{said}");
        assert_eq!(done(&f).iter().filter(|d| d.starts_with("act")).count(), 1);
        assert!(is_acting_tool(STEPS) && is_computer_tool(STEPS));
        assert!(tool_descriptions().iter().any(|d| d["name"] == STEPS && d["capability"] == "computer.act"));
    }

    #[test]
    fn risky_words_are_whole_words() {
        for name in ["Send", "Place order", "Delete forever", "Check out", "Pay $40", "Install update"] {
            assert!(is_risky(name), "{name}");
        }
        for name in ["Sender", "Ordered list", "Undo", "Open", "Signature", "Postcode"] {
            assert!(!is_risky(name), "{name}");
        }
    }

    #[test]
    fn acting_needs_both_x_and_y_or_a_name() {
        let f = fake();
        assert!(run(&f, CLICK, &json!({ "app": "excel", "window": 11, "x": 5 })).is_err());
        assert!(run(&f, CLICK, &json!({ "app": "excel", "window": 11 })).unwrap_err().contains("computer.click_at"));
    }

    #[test]
    fn a_click_needs_a_name_and_a_spot_without_one_is_clicked_at_a_point() {
        let tools = tool_descriptions();
        let schema = |name: &str| tools.iter().find(|t| t["name"] == name).unwrap()["input_schema"].clone();
        assert_eq!(schema(CLICK)["required"], json!(["control", "app", "window"]), "a name the model can't leave out");
        assert!(schema(CLICK)["properties"].get("x").is_none());
        assert_eq!(schema(CLICK_AT)["required"], json!(["app", "window", "x", "y"]));
        assert!(is_acting_tool(CLICK_AT) && is_computer_tool(CLICK_AT));
        let f = fake_with_send();
        assert!(run(&f, CLICK_AT, &json!({ "app": "excel", "window": 11, "x": 220, "y": 110, "on": "screen" })).unwrap().starts_with("Clicked "));
        assert!(run(&f, CLICK_AT, &json!({ "app": "excel", "window": 11, "control": "Open" })).unwrap_err().contains("computer.click with"));
        assert!(run(&f, CLICK_AT, &json!({ "app": "excel", "window": 11, "x": 20, "y": 10 })).unwrap_err().contains("computer.look"), "a picture point needs a picture");
        // A point still works in computer.click, for older chats and steps.
        assert!(run(&f, CLICK, &json!({ "app": "excel", "window": 11, "x": 220, "y": 110 })).is_ok());
        let said = run(&f, STEPS, &json!({ "app": "excel", "window": 11, "steps": [{ "do": "click_at", "x": 220, "y": 110, "on": "screen" }] })).unwrap();
        assert!(said.starts_with("1. Clicked "), "{said}");
    }

    #[test]
    fn click_at_takes_points_on_the_picture_the_model_was_shown() {
        let f = fake_with_send();
        f.saw(11, Seen { left: 500, top: 300, width: 400, height: 200, scale: 0.5 });
        run(&f, CLICK_AT, &json!({ "app": "excel", "window": 11, "x": 50, "y": 20 })).unwrap();
        assert!(done(&f).iter().any(|d| d.contains("Point { x: 600, y: 340 }")), "{:?}", done(&f));
        let off = run(&f, CLICK_AT, &json!({ "app": "excel", "window": 11, "x": 250, "y": 20 })).unwrap_err();
        assert!(off.contains("off the window's picture, which is 200x100"), "{off}");
        let outside = run(&f, CLICK_AT, &json!({ "app": "excel", "window": 11, "x": 50, "y": 20, "on": "screen" })).unwrap_err();
        assert!(outside.contains("outside that window"), "{outside}");
        // computer.look keeps what it showed.
        let f = fake_with_send();
        run(&f, LOOK, &json!({ "app": "excel", "window": 11 })).unwrap();
        assert_eq!(f.seen(11), Some(Seen { left: 0, top: 0, width: 200, height: 120, scale: 1.0 }));
    }

    #[test]
    fn a_scroll_naming_nothing_goes_over_the_main_list() {
        let mut f = fake();
        f.controls.insert(0, Control { depth: 0, role: "window".into(), name: "Budget".into(), bounds: (0, 0, 400, 300), enabled: true, ..Control::default() });
        f.controls.push(Control { depth: 1, role: "list".into(), name: "Items".into(), bounds: (100, 100, 200, 100), enabled: true, ..Control::default() });
        run(&f, SCROLL, &json!({ "app": "excel", "window": 11, "lines": 3 })).unwrap();
        assert!(done(&f).iter().any(|d| d.contains("Point { x: 200, y: 150 }")), "{:?}", done(&f));
        f.controls.pop();
        run(&f, SCROLL, &json!({ "app": "excel", "window": 11, "lines": 3 })).unwrap();
        assert!(done(&f).iter().any(|d| d.contains("Point { x: 200, y: 150 }") && d.contains("lines: 3")), "the window's middle with no list");
    }

    #[test]
    fn a_drawn_window_counts_its_picture_changing() {
        let mut f = fake();
        f.controls.truncate(1);
        f.paints = true;
        let said: Value = serde_json::from_str(&run(&f, KEYS, &json!({ "app": "excel", "window": 11, "keys": "right" })).unwrap()).unwrap();
        let text = said["text"].as_str().unwrap();
        assert!(text.starts_with("Pressed right in excel.") && text.contains(PICTURE_CHANGED), "{text}");
        assert!(text.contains("The window now, as computer.look would show it: excel"), "{text}");
        assert!(said["pictures"][0].as_str().unwrap().starts_with("data:image/png;base64,"), "the new picture comes with it");
        let mut f = fake();
        f.controls.truncate(1);
        let said = run(&f, KEYS, &json!({ "app": "excel", "window": 11, "keys": "right" })).unwrap();
        assert!(said.contains(NOTHING_CHANGED), "{said}");
    }

    #[test]
    fn the_wait_ends_soon_after_the_programs_last_event() {
        let shown = || Control { depth: 1, role: "text".into(), name: "Saved".into(), enabled: true, ..Control::default() };
        // An event, then the change: read once it has been quiet, long before the most the wait may take.
        let mut f = fake_with_send();
        f.most_ms = 2000;
        f.hears = Some(Some(30));
        f.after_act = Some((vec![shown()], None));
        let started = std::time::Instant::now();
        let said = run(&f, CLICK, &json!({ "app": "excel", "window": 11, "control": "Open" })).unwrap();
        assert!(said.contains("What changed:\n+ text \"Saved\""), "{said}");
        assert!(started.elapsed() < std::time::Duration::from_millis(600), "{:?}", started.elapsed());
        // No event and no change: nothing changed, said after a short wait.
        let mut f = fake_with_send();
        f.most_ms = 2000;
        f.hears = Some(None);
        let started = std::time::Instant::now();
        let said = run(&f, CLICK, &json!({ "app": "excel", "window": 11, "control": "Open" })).unwrap();
        assert!(said.contains("Nothing in the window changed within 0.2 seconds"), "{said}");
        assert!(started.elapsed() < std::time::Duration::from_millis(600), "{:?}", started.elapsed());
        // A change with no event (a program that doesn't say): seen by polling.
        let mut f = fake_with_send();
        f.most_ms = 300;
        f.hears = Some(None);
        f.after_act = Some((vec![shown()], None));
        assert!(run(&f, CLICK, &json!({ "app": "excel", "window": 11, "control": "Open" })).unwrap().contains("+ text \"Saved\""));
        // An event with nothing to show for it (focus moving): polling carries on to the end.
        let mut f = fake_with_send();
        f.most_ms = 300;
        f.hears = Some(Some(0));
        let started = std::time::Instant::now();
        let said = run(&f, CLICK, &json!({ "app": "excel", "window": 11, "control": "Open" })).unwrap();
        assert!(said.contains("Nothing in the window changed within 0.3 seconds"), "{said}");
        assert!(started.elapsed() >= std::time::Duration::from_millis(290));
    }

    #[test]
    fn a_game_with_a_title_bar_or_one_big_canvas_is_drawn() {
        let c = |depth: u16, role: &str, bounds: (i32, i32, i32, i32)| Control { depth, role: role.into(), bounds, enabled: true, ..Control::default() };
        let mut game = vec![c(0, "window", (0, 0, 800, 600)), c(1, "title bar", (0, 0, 800, 30))];
        for _ in 0..4 {
            game.push(c(2, "button", (700, 0, 30, 30)));
        }
        game.push(c(2, "menu bar", (0, 0, 30, 30)));
        game.push(c(3, "menu item", (0, 0, 30, 30)));
        game.push(c(1, "pane", (0, 30, 400, 100)));
        assert!(drawn(&game), "the title bar's controls don't count");
        game.extend([c(1, "button", (0, 0, 9, 9)), c(1, "button", (0, 0, 9, 9)), c(1, "button", (0, 0, 9, 9))]);
        assert!(!drawn(&game));
        game.push(c(1, "pane", (0, 30, 800, 570)));
        assert!(drawn(&game), "one empty area over most of it");
        game.push(c(2, "button", (10, 40, 50, 20)));
        assert!(!drawn(&game), "an area with controls inside is an ordinary window");
    }

    #[test]
    fn after_acting_mobius_waits_for_the_window_to_change_and_says_what_changed() {
        let mut f = fake_with_send();
        let dialog = Window { id: 33, app: "excel".into(), title: "Save As".into(), focused: true, minimized: false };
        f.after_act = Some((vec![Control { depth: 1, role: "text".into(), name: "Saved".into(), enabled: true, ..Control::default() }], Some(dialog)));
        let said = run(&f, CLICK, &json!({ "app": "excel", "window": 11, "control": "Open" })).unwrap();
        assert!(said.contains("What changed:\nA window opened: excel \"Save As\" window 33\n+ text \"Saved\""), "{said}");
        assert!(!said.contains("- "), "nothing went: {said}");
    }

    #[test]
    fn a_thin_window_points_to_a_picture_and_a_picture_marks_its_controls() {
        let mut f = fake();
        f.controls.truncate(1);
        assert!(run(&f, READ, &json!({ "app": "excel", "window": 11 })).unwrap().contains("computer.look"));
        let f = fake_with_send();
        let result: Value = serde_json::from_str(&run(&f, LOOK, &json!({ "app": "excel", "window": 11 })).unwrap()).unwrap();
        let text = result["text"].as_str().unwrap();
        assert!(text.contains("a picture 200x120 of it is attached"), "{text}");
        assert!(text.contains("#1 edit \"Amount\" at 60,32"), "{text}");
        assert!(text.contains("#3 button \"Submit\" at 40,92 (disabled)"), "{text}");
        assert!(text.contains("#4 button \"Send now\" at 120,110"), "{text}");
        assert!(!text.contains("Open"), "a control off the picture is not marked: {text}");
        let url = result["pictures"][0].as_str().unwrap();
        assert!(url.starts_with("data:image/png;base64,iVBORw0KGgo"));
    }

    /// A result's picture, unpacked: its width and its pixels.
    fn seen_in(result: &str) -> (usize, Vec<u8>) {
        use base64::Engine as _;
        let result: Value = serde_json::from_str(result).unwrap();
        let url = result["pictures"][0].as_str().unwrap();
        let bytes = base64::engine::general_purpose::STANDARD.decode(url.trim_start_matches("data:image/png;base64,")).unwrap();
        let mut reader = png::Decoder::new(std::io::Cursor::new(bytes)).read_info().unwrap();
        let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
        let size = reader.next_frame(&mut pixels).unwrap();
        (size.width as usize, pixels)
    }

    #[test]
    fn a_password_showing_in_plain_letters_is_never_in_a_picture() {
        // The fake draws every pixel in one shade: what is left of it inside a field is what a model would have read.
        let left = |(width, pixels): &(usize, Vec<u8>), (x, y, w, h): (usize, usize, usize, usize), shade: u8| {
            (y..y + h).flat_map(|row| (x..x + w).map(move |column| (row * width + column) * 4)).filter(|i| pixels[*i..*i + 3] == [shade; 3]).count()
        };
        let args = json!({ "app": "excel", "window": 11 });
        // Marked as a password, and one that shows its letters and is only named like one.
        let mut f = fake();
        f.controls.push(Control { depth: 1, role: "edit".into(), name: "Bank password".into(), value: Some("hunter2".into()), bounds: (120, 50, 70, 24), enabled: true, ..Control::default() });
        let said = run(&f, LOOK, &args).unwrap();
        assert!(said.contains("Password fields are covered on it") && !said.contains("hunter2"), "{said}");
        let seen = seen_in(&said);
        assert_eq!(left(&seen, (10, 50, 100, 24), 240), 0, "the marked one");
        assert_eq!(left(&seen, (120, 50, 70, 24), 240), 0, "the one that shows its letters");
        assert!(left(&seen, (30, 22, 78, 20), 240) > 1000, "another field stays readable");

        // In the picture that comes with a step, too, and on a big window made smaller.
        f.controls.truncate(2);
        f.controls[0].role = "text".into();
        f.paints = true;
        let said = run(&f, CLICK_AT, &json!({ "app": "excel", "window": 11, "x": 150, "y": 100, "on": "screen" })).unwrap();
        assert!(said.contains(PICTURE_CHANGED), "{said}");
        assert_eq!(left(&seen_in(&said), (10, 50, 100, 24), 10), 0, "after a step");
        let mut shot = Shot { left: -500, top: 30, width: 4000, height: 1000, rgba: vec![240; 4000 * 1000 * 4], own_scale: 1.0 };
        assert!(picture::cover(&mut shot, (-400, 130, 801, 31)));
        assert!(!picture::cover(&mut shot, (5000, 130, 80, 30)) && !picture::cover(&mut shot, (0, 0, 0, 0)));
        let (w, _, pixels) = picture::scaled(&shot, 1000);
        assert_eq!(left(&(w as usize, pixels), (25, 25, 201, 8), 240), 0, "scaled");
    }

    #[test]
    fn a_program_that_does_not_know_the_screens_scale_is_shown_at_its_size_with_its_passwords_covered() {
        const FIELD: [u8; 4] = [255, 0, 255, 255];
        // A window 200 by 120 on the screen, with a password field at 80,40 that is 60 by 20.
        let field = Control { role: "edit".into(), password: true, bounds: (80, 40, 60, 20), enabled: true, ..Control::default() };
        for own_scale in [1.0, 0.8, 2.0 / 3.0, 96.0 / 168.0, 0.5] {
            // The picture as such a program draws it: at its own size in the top left corner, and black past that.
            let mut shot = Shot { left: 300, top: 200, width: 200, height: 120, rgba: vec![0; 200 * 120 * 4], own_scale };
            for (i, pixel) in shot.rgba.chunks_exact_mut(4).enumerate() {
                let (x, y) = ((i % 200) as f32 / own_scale, (i / 200) as f32 / own_scale);
                if x < 200.0 && y < 120.0 {
                    pixel.copy_from_slice(if (80.0..140.0).contains(&x) && (40.0..60.0).contains(&y) { &FIELD } else { &[240; 4] });
                }
            }
            let (x, y, w, h) = field.bounds;
            let on_screen = (300 + x, 200 + y, w, h);
            assert_eq!(picture::drawn_small(&shot), own_scale < 1.0, "{own_scale}");
            // Before it is enlarged, both places are enough on their own.
            let place = if own_scale < 1.0 { picture::at_own_size(&shot, on_screen) } else { on_screen };
            assert!(picture::cover(&mut shot, place));
            assert!(!shot.rgba.chunks_exact(4).any(|p| p == FIELD), "covered at {own_scale}");
            if own_scale < 1.0 {
                picture::enlarge(&mut shot);
            }
            let at = |x: usize, y: usize| shot.rgba[(y * 200 + x) * 4];
            assert_eq!((at(110, 50), at(20, 50), at(110, 100), at(197, 117)), (70, 240, 240, 240), "where the screen has it, at {own_scale}");
        }
    }

    #[test]
    fn no_picture_is_given_when_a_password_field_could_be_missed() {
        let args = json!({ "app": "excel", "window": 11 });
        // An outline cut short at its limit.
        let mut f = fake();
        f.controls = vec![f.controls[2].clone(); MAX_CONTROLS + 1];
        let said = run(&f, LOOK, &args).unwrap_err();
        assert!(said.starts_with("No picture of that window") && said.contains("computer.read"), "{said}");
        // A page titled like a password field isn't one: only the field in it is covered.
        let c = |depth, role: &str, name: &str, bounds| Control { depth, role: role.into(), name: name.into(), bounds, enabled: true, ..Control::default() };
        let page = [c(0, "document", "Reset your password", (0, 0, 200, 120)), c(1, "edit", "New password", (10, 10, 50, 20)), c(0, "document", "Token", (0, 0, 9, 9))];
        assert_eq!(fields_of(&page).iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["New password", "Token"]);
    }

    #[test]
    fn a_big_window_is_scaled_down_and_marks_draw_inside_the_picture() {
        let shot = Shot { left: 0, top: 0, width: 4000, height: 1000, rgba: vec![0; 4000 * 1000 * 4], own_scale: 1.0 };
        let (w, h, mut pixels) = picture::scaled(&shot, 1000);
        assert_eq!((w, h), (1000, 250));
        picture::mark(&mut pixels, w, h, (-20, -20, 2000, 2000), 123);
        picture::mark(&mut pixels, w, h, (10, 10, 30, 30), 7);
        assert_eq!(&pixels[(10 * 1000 + 20) * 4..(10 * 1000 + 20) * 4 + 3], &[124, 92, 255]);
        assert!(picture::png(&pixels, w, h).unwrap().len() < LOOK_BYTES);
    }

    #[test]
    fn pointing_rings_a_control_with_a_label_and_does_nothing_to_it() {
        let f = fake_with_send();
        let said = run(&f, POINT, &json!({ "app": "excel", "window": 11, "control": "Open", "label": "Open is here" })).unwrap();
        assert_eq!(said, "Pointed at button \"Open\" in excel for 8 seconds.");
        assert_eq!(done(&f), ["show Open is here"]);
        assert!(run(&f, POINT, &json!({ "app": "excel", "window": 11, "control": "Open" })).is_err(), "a label is needed");
    }
}
