//! Plays the Live game bench with computer.play and the real quick model, without Windows or a graphics card: the
//! page runs in a headless browser (scripts/live-bench/decision/page.mjs) and stands in for a program's window.
//!
//!   MOBIUS_DECISION_ENGINE=<folder> cargo run -p mobius-host --example decision_play -- <game> [seed]
//!
//! The game's number of moves right is real; its speed is not (each move counts as 0.8 s).
use mobius_host::computer::{self, Action, Computer, Control, Shot, Target, Window};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

const WINDOW: u64 = 1;
/// The page is a little way into the window, under a browser's own bar.
const BAR: i32 = 80;

struct Page {
    pipes: Mutex<(ChildStdin, BufReader<ChildStdout>)>,
    _child: Child,
}

impl Page {
    fn open(seed: &str) -> Result<Self, String> {
        let mut child = Command::new("node").args(["scripts/live-bench/decision/page.mjs", seed]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
        let (input, output) = child.stdin.take().zip(child.stdout.take()).ok_or("no pipes")?;
        Ok(Self { pipes: Mutex::new((input, BufReader::new(output))), _child: child })
    }

    fn ask(&self, request: &Value) -> Result<Value, String> {
        let mut pipes = self.pipes.lock().map_err(|e| e.to_string())?;
        writeln!(pipes.0, "{request}").map_err(|e| e.to_string())?;
        let mut line = String::new();
        pipes.1.read_line(&mut line).map_err(|e| e.to_string())?;
        let said: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
        said["error"].as_str().map_or_else(|| Ok(said["said"].clone()), |e| Err(e.to_owned()))
    }
}

fn at_depth(said: &Value) -> u16 {
    said.as_u64().and_then(|d| u16::try_from(d).ok()).unwrap_or(2)
}

fn control(depth: u16, role: &str, name: &str, bounds: (i32, i32, i32, i32)) -> Control {
    Control { depth, role: role.into(), name: name.into(), bounds, enabled: true, ..Control::default() }
}

impl Computer for Page {
    fn windows(&self) -> Result<Vec<Window>, String> {
        Ok(vec![Window { id: WINDOW, app: "msedge".into(), title: "Mobius Live game bench".into(), focused: true, minimized: false }])
    }
    fn read(&self, _window: u64, limit: usize) -> Result<Vec<Control>, String> {
        let whole = (0, 0, 1280, 800 + BAR);
        let mut all = vec![control(0, "window", "Mobius Live game bench", whole), control(1, "button", "Reload", (0, 0, 40, 40)), control(1, "edit", "Address", (40, 0, 900, 40)), control(1, "document", "Mobius Live game bench", (0, BAR, 1280, 800))];
        for c in self.ask(&json!({ "do": "read" }))?.as_array().into_iter().flatten() {
            let at = |i: usize| c["bounds"][i].as_i64().unwrap_or(0) as i32;
            let mut one = control(at_depth(&c["depth"]), c["role"].as_str().unwrap_or_default(), c["name"].as_str().unwrap_or_default(), (at(0), at(1) + BAR, at(2), at(3)));
            one.value = c["value"].as_str().map(str::to_owned);
            one.enabled = c["enabled"] == true;
            one.focused = c["focused"] == true;
            all.push(one);
        }
        all.truncate(limit);
        Ok(all)
    }
    fn find(&self, window: u64, target: &Target) -> Result<Control, String> {
        let all = self.read(window, usize::MAX)?;
        match target {
            Target::Control { name, role, index } => {
                all.into_iter().filter(|c| c.name.eq_ignore_ascii_case(name) && role.as_ref().is_none_or(|r| *r == c.role)).nth(index - 1).ok_or_else(|| format!("No control called \"{name}\"."))
            }
            Target::Point { x, y } => {
                let holds = |c: &&Control| *x >= c.bounds.0 && *y >= c.bounds.1 && *x < c.bounds.0 + c.bounds.2 && *y < c.bounds.1 + c.bounds.3;
                all.iter().rfind(holds).cloned().ok_or_else(|| "Nothing there.".into())
            }
        }
    }
    fn act(&self, window: u64, action: &Action) -> Result<(), String> {
        let request = match action {
            Action::Click { target: Target::Point { x, y }, .. } => json!({ "do": "click", "x": x, "y": y - BAR }),
            Action::Click { target, .. } => {
                let c = self.find(window, target)?;
                let Target::Control { index, .. } = target else { return Err("a name".into()) };
                json!({ "do": "click", "name": c.name, "role": c.role, "index": index })
            }
            Action::Keys { keys, .. } => json!({ "do": "key", "key": keys.join("+") }),
            _ => return Err("not in this test".into()),
        };
        println!("  {request}");
        self.ask(&request).map(|_| ())
    }
    fn capture(&self, _window: u64) -> Result<Shot, String> {
        use base64::Engine as _;
        let png = base64::engine::general_purpose::STANDARD.decode(self.ask(&json!({ "do": "picture" }))?.as_str().unwrap_or_default()).map_err(|e| e.to_string())?;
        let mut reader = png::Decoder::new(std::io::Cursor::new(png)).read_info().map_err(|e| e.to_string())?;
        let mut pixels = vec![0; reader.output_buffer_size().ok_or("too big")?];
        let info = reader.next_frame(&mut pixels).map_err(|e| e.to_string())?;
        let each = info.color_type.samples();
        let mut rgba = vec![230; (info.width * BAR as u32 * 4) as usize];
        rgba.extend(pixels.chunks_exact(each).flat_map(|p| [p[0], p[1], p[2], 255]));
        Ok(Shot { left: 0, top: 0, width: info.width, height: info.height + BAR as u32, rgba, own_scale: 1.0 })
    }
    fn open(&self, _app: &str) -> Result<(), String> {
        Ok(())
    }
    fn focus(&self, _window: u64) -> Result<(), String> {
        Ok(())
    }
}

/// What a chat's model would say for each game, having read the page: its button, and the arguments.
fn plan(game: &str) -> Option<(&'static str, Value)> {
    Some(match game {
        "lights" => ("Lights", json!({ "goal": "Click the lit square", "follow": "(round" })),
        "lights-drawn" => ("Lights, drawn", json!({ "goal": "Click the yellow square in the picture", "find": "the yellow square", "control": "Game picture" })),
        "maze" => ("Maze", json!({ "goal": "Move the yellow dot to the green exit at the bottom right. Walls block it.", "keys": ["up", "down", "left", "right"], "moves": 20 })),
        "menus" => ("Menus", json!({ "goal": "Change the setting the task line asks for. The settings are behind tabs.", "follow": "(round" })),
        "inventory" => ("Inventory", json!({ "goal": "Click the item in the list that the task line names", "follow": "(round" })),
        _ => return None,
    })
}

fn main() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let game = args.next().unwrap_or_else(|| "lights".into());
    let page = Page::open(&args.next().unwrap_or_else(|| "7".into()))?;
    let (button, own) = plan(&game).ok_or("lights, lights-drawn, maze, menus or inventory")?;
    let start = page.read(WINDOW, usize::MAX)?.into_iter().find(|c| c.role == "button" && c.name.starts_with(button) && (button != "Lights" || !c.name.starts_with("Lights, drawn"))).ok_or("no such game")?;
    page.ask(&json!({ "do": "click", "name": start.name, "role": "button", "index": 1 }))?;
    let mut call = json!({ "app": "msedge", "window": WINDOW, "until": "Done." });
    if let (Some(call), Some(own)) = (call.as_object_mut(), own.as_object()) {
        call.extend(own.clone());
    }
    // One run lasts three minutes at most, which without a graphics card is about fifteen moves: called again, as the
    // chat's model would.
    for _ in 0..6 {
        let said = computer::run(&page, "computer.play", &call)?;
        println!("{said}\n");
        if said.contains("It is over") || !said.contains("seconds had passed") {
            break;
        }
    }
    println!("RESULT {}", page.ask(&json!({ "do": "result" }))?);
    Ok(())
}
