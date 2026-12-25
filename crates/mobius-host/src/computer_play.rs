//! computer.play, a trial that is off unless `MOBIUS_DECISION_ENGINE` names a folder with a decision model in it: a
//! model that writes nothing and only picks one of the moves it is given, in a fraction of a second. The chat's model
//! plans once (which window, what the goal is, what kind of move, when it is over) and this picks move after move, so
//! a game's round doesn't wait for a whole answer each time (docs/design/live-game-bench.md).
//!
//! Every move is one of computer.rs's own steps, with its checks. What sends, pays or deletes ends the run and goes
//! back to the chat's model, which asks the person.
use crate::computer::{self, CLICK, CLICK_AT, Computer, Control, KEYS, MAX_CONTROLS, Window};
use mobius_agent::proof::{NOT_DONE, UNCHANGED};
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

pub const PLAY: &str = "computer.play";

/// The folder with the model's program, its model file and its `mmproj-` file for pictures.
const FOLDER: &str = "MOBIUS_DECISION_ENGINE";
const PROGRAM: &str = if cfg!(windows) { "sensenova-decision-infer.exe" } else { "sensenova-decision-infer" };

/// How many tokens the model's program keeps room for.
const CONTEXT: &str = "SENSENOVA_DECISION_MAX_CTX";

/// How many moves one run makes at most, and for how long.
const MAX_MOVES: usize = 60;
const MAX_TIME: Duration = Duration::from_secs(180);
/// Moves in a row that change nothing before the run ends.
const MAX_IDLE: usize = 3;
/// The same move with the window just the same is made this often at most.
const MOST_ALIKE: usize = 2;
/// A pick less sure than this is not made: the chat's model decides.
const UNSURE: f64 = 0.3;
/// The model takes at most 255 moves in one question; one of them is stopping.
const MAX_OFFERED: usize = 254;
const MAX_KEYS: usize = 12;
/// How many lines of the window, moves made so far and moves told back at the end.
const MAX_LINES: usize = 300;
const MAX_TOLD: usize = 8;
/// Loading the model, and one pick. Without a graphics card a pick takes about ten seconds.
const LOAD: Duration = Duration::from_secs(120);
const PICK: Duration = Duration::from_secs(60);
const STOP: &str = "stop";

/// Answers one request: questions about a state, as the model's own documentation writes them.
pub trait Picker {
    /// # Errors
    /// When the model could not answer.
    fn pick(&self, request: &Value) -> Result<Value, String>;
}

/// The model's files, when the trial is on.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Files {
    program: PathBuf,
    model: PathBuf,
    pictures: PathBuf,
}

fn files_in(folder: &Path) -> Option<Files> {
    let program = folder.join(PROGRAM);
    let mut weights: Vec<PathBuf> = std::fs::read_dir(folder).ok()?.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "gguf")).collect();
    weights.sort();
    let (pictures, models): (Vec<_>, Vec<_>) = weights.into_iter().partition(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("mmproj")));
    program.is_file().then_some(())?;
    Some(Files { program, model: models.into_iter().next()?, pictures: pictures.into_iter().next()? })
}

fn files() -> Option<Files> {
    files_in(Path::new(&std::env::var_os(FOLDER)?))
}

/// Whether the trial is on: the tool is offered only then.
#[must_use]
pub fn on() -> bool {
    files().is_some()
}

struct Running {
    child: Child,
    input: ChildStdin,
    answers: Receiver<String>,
}

impl Running {
    fn start(files: &Files) -> Result<Self, String> {
        let mut command = Command::new(&files.program);
        command.arg(&files.model).arg(&files.pictures).arg("--worker").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        // Room for the longest window a run reads; all it could hold would take far more of the graphics card's memory.
        if std::env::var_os(CONTEXT).is_none() {
            command.env(CONTEXT, "8192");
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        let mut child = command.spawn().map_err(|e| format!("The quick model could not start: {e}"))?;
        let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else { return Err("The quick model could not start.".into()) };
        let (send, answers) = channel();
        let mut running = Self { child, input, answers };
        std::thread::Builder::new()
            .name("mobius-quick-model".into())
            .spawn(move || {
                for line in BufReader::new(output).lines().map_while(Result::ok) {
                    if send.send(line).is_err() {
                        break;
                    }
                }
            })
            .map_err(|_| "The quick model could not start.".to_owned())?;
        running.answer(LOAD)?;
        Ok(running)
    }

    fn answer(&mut self, wait: Duration) -> Result<Value, String> {
        let line = self.answers.recv_timeout(wait).map_err(|_| "The quick model stopped answering.".to_owned())?;
        let said: Value = serde_json::from_str(&line).map_err(|_| "The quick model's answer could not be read.".to_owned())?;
        match said.get("error") {
            Some(error) => Err(format!("The quick model could not answer: {}", error.as_str().map_or_else(|| error.to_string(), str::to_owned))),
            None => Ok(said),
        }
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// The model's program, started at the first pick and kept: loading it takes seconds. It ends by itself when Mobius
/// does, as its input closes.
struct Engine;
static ENGINE: Mutex<Option<Running>> = Mutex::new(None);

impl Picker for Engine {
    fn pick(&self, request: &Value) -> Result<Value, String> {
        let mut engine = ENGINE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut running = match engine.take() {
            Some(running) => running,
            None => Running::start(&files().ok_or("The quick model is not on this computer. Use computer.steps.")?)?,
        };
        writeln!(running.input, "{request}").and_then(|()| running.input.flush()).map_err(|e| format!("The quick model stopped: {e}"))?;
        // Kept only after an answer: one that came late would be taken for the next question's.
        let said = running.answer(PICK)?;
        *engine = Some(running);
        Ok(said)
    }
}

#[must_use]
pub fn tool_description() -> Value {
    json!({ "name": PLAY, "capability": "computer.act", "resource_arg": "app",
        "description": "Play a game, or do any job of many quick alike moves, in one window of another program with one call: you say the goal and the kind of move, and a small fast model picks and makes each move until it is over. Far faster than a call for each move, so use it first for such a job, once the game is started. Give one kind of move: \"find\" clicks what you describe, seen in the picture (drawn games); \"keys\" presses one of the keys you list; with neither, it clicks the window's own controls (buttons, tabs, boxes, items in a list). It cannot type text or work sums out (use computer.steps), and it plans no further than the next move, so work out a route yourself. It stops at anything that sends, pays, deletes or confirms, and when it is unsure: then go on yourself.",
        "input_schema": { "type": "object", "properties": {
            "app": { "type": "string", "description": "The app, as computer.windows names it (\"excel\", \"chrome\")." },
            "window": { "type": "integer", "description": "The window's id, as computer.windows gives it." },
            "goal": { "type": "string", "description": "What every move is for, in one sentence, as the game says it: \"Click the lit square\", \"Do what the task line asks\"." },
            "follow": { "type": "string", "description": "When a line in the window says what to do and changes each round: a few words that stay the same in it, such as \"round\" in \"Turn on Subtitles (round 2 of 5)\". That line, read afresh for each move, is then the goal." },
            "until": { "type": "string", "description": "Words the window shows once it is over, such as \"Done\" or \"Game over\"." },
            "find": { "type": "string", "description": "What to click in the picture each time: \"the yellow square\"." },
            "control": { "type": "string", "description": "The name of the picture, list or part of the window the game is in, as computer.read shows it: nothing outside it is clicked. Needed with find (or area)." },
            "area": { "type": "array", "items": { "type": "integer" }, "description": "With find, when the area has no name: left, top, right, bottom on the window's last picture from computer.look." },
            "keys": { "type": "array", "items": { "type": "string" }, "description": "The keys to pick from: [\"up\", \"down\", \"left\", \"right\"]." },
            "moves": { "type": "integer", "description": "The most moves to make." } },
            "required": ["app", "window", "goal"] } })
}

/// Run computer.play with the model of the trial.
///
/// # Errors
/// When nothing was done: the arguments are wrong, the window is gone or the model can't start.
pub fn run(computer: &dyn Computer, args: &Value, keep_going: &dyn Fn() -> bool) -> Result<String, String> {
    play(computer, &Engine, args, keep_going)
}

/// The kind of move the chat's model chose.
enum Kind {
    Controls,
    Keys(Vec<String>),
    Spot { what: String, within: Within },
}

/// Where spots may be clicked: a drawn button has no name to check, so only inside what the chat's model gave.
enum Within {
    Control(String),
    /// Left, top, width, height on the screen, from the last picture the model saw.
    Screen((i32, i32, i32, i32)),
}

fn words<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

fn kind_of(computer: &dyn Computer, window: &Window, args: &Value) -> Result<Kind, String> {
    let keys: Vec<&str> = args.get("keys").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).collect();
    let Some(what) = words(args, "find") else {
        if keys.is_empty() {
            return Ok(Kind::Controls);
        }
        if keys.len() > MAX_KEYS {
            return Err(format!("That is more than {MAX_KEYS} keys to pick from."));
        }
        let mut listed = Vec::new();
        for key in keys {
            let parsed = computer::parse_keys(key)?;
            if computer::risky_keys(&parsed) {
                return Err(format!("{key} can send or delete in many programs, so it can't be one of the keys here. Use computer.commit for it."));
            }
            listed.push(parsed.join("+"));
        }
        return Ok(Kind::Keys(listed));
    };
    if !keys.is_empty() {
        return Err("Give find or keys, not both.".into());
    }
    let within = if let Some(name) = words(args, "control") {
        Within::Control(name.to_owned())
    } else {
        let edges: Vec<i32> = args.get("area").and_then(Value::as_array).into_iter().flatten().filter_map(|v| i32::try_from(v.as_i64()?).ok()).collect();
        let [left, top, right, bottom] = edges[..] else {
            return Err("Say where to click: \"control\" with the name of the picture or area, or \"area\" with left, top, right, bottom on the window's picture from computer.look.".into());
        };
        let seen = computer.seen(window.id).ok_or("Look at the window first with computer.look: area is measured on its picture.")?;
        let ((x0, y0), (x1, y1)) = (seen.on_screen(left, top), seen.on_screen(right, bottom));
        if x1 <= x0 || y1 <= y0 {
            return Err("area is left, top, right, bottom, in that order.".into());
        }
        Within::Screen((x0, y0, x1 - x0, y1 - y0))
    };
    Ok(Kind::Spot { what: what.to_owned(), within })
}

/// Where a control's own part of the outline ends.
fn end(controls: &[Control], at: usize) -> usize {
    controls[at + 1..].iter().position(|c| c.depth <= controls[at].depth).map_or(controls.len(), |n| at + 1 + n)
}

/// The controls inside the one named, the biggest when several share the name.
fn within<'a>(controls: &'a [Control], name: &str) -> Result<Vec<&'a Control>, String> {
    let named = (0..controls.len()).filter(|i| controls[*i].name.trim().eq_ignore_ascii_case(name) && end(controls, *i) > i + 1);
    let at = named.max_by_key(|i| end(controls, *i) - i).ok_or_else(|| format!("No part of the window called \"{name}\" has controls in it."))?;
    Ok(controls[at..end(controls, at)].iter().collect())
}

/// The smallest part of the window around the followed line that has at least two controls to click in it: a round's
/// moves are beside the line that says what to do, and a game's menu, whose buttons start it again, is not. `None`
/// when only the whole of `inside` has.
fn around<'a>(controls: &'a [Control], inside: &[&'a Control], line: &Control) -> Option<Vec<&'a Control>> {
    let mut at = controls.iter().position(|c| std::ptr::eq(c, line))?;
    loop {
        at = controls[..at].iter().rposition(|c| c.depth < controls[at].depth)?;
        if !inside.iter().skip(1).any(|c| std::ptr::eq(*c, &controls[at])) {
            return None;
        }
        let part: Vec<&Control> = controls[at..end(controls, at)].iter().collect();
        if clicks(controls, &part).len() >= 2 {
            return Some(part);
        }
    }
}

/// The part of a window the moves are in: the web page in a browser's window (never its own buttons and tabs), else
/// everything under the title bar.
fn part(controls: &[Control]) -> Vec<&Control> {
    let area = |c: &Control| i64::from(c.bounds.2.max(0)) * i64::from(c.bounds.3.max(0));
    let page = (0..controls.len()).filter(|i| controls[*i].role == "document" && end(controls, *i) > i + 1).max_by_key(|i| area(&controls[*i]));
    if let Some(at) = page {
        return controls[at..end(controls, at)].iter().collect();
    }
    let bar = controls.iter().position(|c| c.role == "title bar").map_or(0..0, |at| at..end(controls, at));
    controls.iter().enumerate().filter(|(i, c)| c.depth > 0 && !bar.contains(i)).map(|(_, c)| c).collect()
}

/// One move that could be made: how it is said to the model, and the step that makes it.
struct Move {
    said: String,
    tool: &'static str,
    args: Value,
    /// Its button sends, pays, deletes or confirms: picking it ends the run.
    risky: bool,
}

fn clicks(controls: &[Control], inside: &[&Control]) -> Vec<Move> {
    let mut counted: HashMap<(String, &str), usize> = HashMap::new();
    let mut moves = Vec::new();
    for c in controls {
        // Counted over the whole window, as computer.click counts those that share a name.
        let nth = counted.entry((c.name.to_lowercase(), &c.role)).or_default();
        *nth += 1;
        let clickable = computer::is_pressable(&c.role) && !matches!(c.role.as_str(), "edit" | "slider" | "spinner" | "header item");
        if !clickable || !c.enabled || c.name.trim().is_empty() || computer::secret(c) || !inside.iter().any(|i| std::ptr::eq(*i, c)) {
            continue;
        }
        moves.push(Move { said: format!("Click {}", computer::control_line(c, false).trim()), tool: CLICK, args: json!({ "control": c.name.trim(), "role": c.role, "index": *nth }), risky: computer::is_risky(&c.name) });
    }
    moves
}

fn mark_of(value: impl Hash) -> u64 {
    let mut h = std::collections::hash_map::DefaultHasher::new();
    value.hash(&mut h);
    h.finish()
}

/// Which windows of the program are open: the run is over when another opens or one closes.
fn open_windows(computer: &dyn Computer, app: &str) -> Vec<u64> {
    let mut ids: Vec<u64> = computer.windows().unwrap_or_default().into_iter().filter(|w| w.app == app).map(|w| w.id).collect();
    ids.sort_unstable();
    ids
}

/// The moves, one after another, until something ends them. `picker` chooses; everything else is decided here.
fn play(computer: &dyn Computer, picker: &dyn Picker, args: &Value, keep_going: &dyn Fn() -> bool) -> Result<String, String> {
    let window = computer::find_window(computer, args)?;
    let goal = words(args, "goal").ok_or("goal is needed: what every move is for.")?;
    let until = words(args, "until").map(str::to_lowercase);
    let follow = words(args, "follow").map(str::to_lowercase);
    let kind = kind_of(computer, &window, args)?;
    let most = args.get("moves").and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok()).map_or(MAX_MOVES, |n| n.clamp(1, MAX_MOVES));
    let windows = open_windows(computer, &window.app);
    let started = Instant::now();
    let mut told: Vec<String> = Vec::new();
    let mut last = String::new();
    // The line being followed, and how many moves were made when it last changed: earlier ones were for another round.
    let (mut asked, mut since) = (String::new(), 0);
    // How often each move was made with the window just like this. One that changed nothing, or was made twice (a game
    // started again asks for its first move again), is not offered there any more, so a run can't go round.
    let mut tried: HashMap<u64, HashMap<String, usize>> = HashMap::new();
    let (mut idle, mut picking) = (0, Duration::ZERO);
    // What ended the run, and whether that is the end the chat's model asked for.
    let (over, why) = loop {
        if !told.is_empty() && !keep_going() {
            break (false, "the person took over or stopped Mobius".to_owned());
        }
        if open_windows(computer, &window.app) != windows {
            break (false, "a window of the program opened or closed".to_owned());
        }
        let controls = match computer.read(window.id, MAX_CONTROLS) {
            Ok(controls) => controls,
            Err(e) if told.is_empty() => return Err(e),
            Err(e) => break (false, format!("the window could not be read: {e}")),
        };
        let inside = part(&controls);
        let lines: Vec<String> = inside.iter().take(MAX_LINES).map(|c| computer::control_line(c, false).trim().to_owned()).collect();
        if let Some(line) = until.as_ref().and_then(|u| lines.iter().find(|l| l.to_lowercase().contains(u))) {
            if told.is_empty() {
                return Err(format!("The window already shows those words: {line}. Start the game first, or give other words for until."));
            }
            break (true, format!("the window shows {line}"));
        }
        if told.len() >= most {
            break (false, format!("{most} moves were made"));
        }
        if started.elapsed() >= MAX_TIME {
            break (false, format!("{} seconds had passed", MAX_TIME.as_secs()));
        }
        if idle >= MAX_IDLE {
            break (false, format!("the last {MAX_IDLE} moves changed nothing"));
        }
        let mut beside = None;
        if let Some(words) = &follow {
            // Only what is written there, not a button that happens to hold the words.
            let line = inside.iter().find(|c| !computer::is_pressable(&c.role) && !computer::secret(c) && c.name.to_lowercase().contains(words));
            beside = line.and_then(|line| around(&controls, &inside, line));
            match line.map(|c| c.name.trim().to_owned()) {
                Some(line) if line != asked => (asked, since) = (line, told.len()),
                Some(_) => {}
                None if told.is_empty() => return Err(format!("No line in the window has \"{words}\" in it. Start the game first, or give other words for follow.")),
                None => break (false, format!("the line with \"{words}\" in it is gone")),
            }
        }
        let goal = if asked.is_empty() { goal } else { &asked };
        let made = &told[since..];
        let here = tried.entry(mark_of(&lines)).or_default();
        let next = match &kind {
            Kind::Controls => match words(args, "control").map_or_else(|| Ok(beside.unwrap_or_else(|| inside.clone())), |name| within(&controls, name)) {
                // A line being followed says all there is to do: the rest of the window only leads the model astray
                // (in the bench it took the button that starts the game for the item with a name like it).
                Ok(part) => choose(picker, goal, if asked.is_empty() { &lines } else { &[] }, made, clicks(&controls, &part), here, None, &mut picking),
                Err(e) => Err(e),
            },
            Kind::Keys(keys) => {
                // Enter in a chat's box sends what is in it, and letters would be written there.
                if let Some(on) = computer.keyboard(window.id).filter(|c| matches!(c.role.as_str(), "edit" | "combo box" | "document") || c.password) {
                    break (false, format!("{} has the keyboard, so keys would go into it", computer::described(&on)));
                }
                let moves = keys.iter().map(|k| Move { said: format!("Press {k}"), tool: KEYS, args: json!({ "keys": k }), risky: false }).collect();
                picture_of(computer, &window, &controls, None).and_then(|(picture, _)| choose(picker, goal, &lines, made, moves, here, Some(picture), &mut picking))
            }
            Kind::Spot { what, within } => spot(computer, picker, &window, &controls, (what, within), &mut picking),
        };
        let next = match next {
            Ok(Next::Move(next)) => next,
            Ok(Next::Stop(why)) => break (false, why),
            Err(e) if told.is_empty() => return Err(e),
            Err(e) => break (false, e),
        };
        if next.risky {
            break (false, format!("the next move sends, pays, deletes or confirms something, which the person is asked about: use computer.commit for it. It was: {}", next.said));
        }
        let mut step = next.args;
        step["app"] = json!(window.app);
        step["window"] = json!(window.id);
        match computer::act(computer, next.tool, &step) {
            Ok(said) => {
                let unchanged = said.contains(UNCHANGED);
                idle = if unchanged { idle + 1 } else { 0 };
                *here.entry(next.said.clone()).or_default() += if unchanged { MOST_ALIKE } else { 1 };
                told.push(next.said);
                last = said;
            }
            Err(e) if told.is_empty() => return Err(e),
            Err(e) => break (false, format!("{}: {e}", next.said)),
        }
    };
    let made = told.len();
    let mut said = format!(
        "Played {made} moves in {} in {:.1} seconds ({:.1} of them picking).",
        window.app,
        started.elapsed().as_secs_f32(),
        picking.as_secs_f32()
    );
    if made > 0 {
        said.push_str(&format!(" The last ones: {}.\nThe last move: {last}", told[made.saturating_sub(MAX_TOLD)..].join("; ")));
    }
    said.push_str(&if over { format!("\nIt is over: {why}.") } else { format!("\n{NOT_DONE}stopped because {why}.") });
    Ok(said)
}

enum Next {
    Move(Move),
    Stop(String),
}

fn ask(picker: &dyn Picker, request: &Value, picking: &mut Duration) -> Result<Value, String> {
    let started = Instant::now();
    let said = picker.pick(request);
    *picking += started.elapsed();
    Ok(said?["answers"]["move"].take())
}

/// One of the listed moves, or stopping. What the window says is only what the model reads: it can pick nothing that
/// is not on the list.
#[allow(clippy::too_many_arguments)]
fn choose(picker: &dyn Picker, goal: &str, lines: &[String], told: &[String], moves: Vec<Move>, tried: &HashMap<String, usize>, picture: Option<String>, picking: &mut Duration) -> Result<Next, String> {
    let moves: Vec<Move> = moves.into_iter().filter(|m| tried.get(&m.said).is_none_or(|n| *n < MOST_ALIKE)).take(MAX_OFFERED).collect();
    if moves.is_empty() {
        return Ok(Next::Stop("no move is left that was not tried with the window just like this".into()));
    }
    // A control that can be clicked is on the list of moves, and so are the words beside it: reading them twice takes
    // the model twice as long.
    let listed: HashSet<&str> = moves.iter().filter_map(|m| m.args["control"].as_str()).collect();
    let lines: Vec<&String> = lines.iter().filter(|l| l.split('"').nth(1).is_none_or(|name| !listed.contains(name))).collect();
    let mut criteria: Map<String, Value> = moves.iter().enumerate().map(|(i, m)| (format!("m{i}"), json!(m.said))).collect();
    criteria.insert(STOP.into(), json!("Stop: the goal is fully reached, or no move here helps"));
    let mut request = json!({
        "state": { "goal": goal, "done so far": &told[told.len().saturating_sub(MAX_TOLD)..] },
        "questions": { "move": { "type": "choice", "instructions": format!("Which move should be made next to reach the goal: {goal}"), "criteria": criteria } },
    });
    if !lines.is_empty() {
        request["state"]["window"] = json!(lines);
    }
    if let Some(picture) = picture {
        request["images"] = json!([picture]);
    }
    let answer = ask(picker, &request, picking)?;
    let picked = answer["choice"].as_str().unwrap_or_default();
    if picked == STOP {
        return Ok(Next::Stop("the quick model saw nothing more to do: check whether the goal is reached".into()));
    }
    let next = picked.strip_prefix('m').and_then(|n| n.parse::<usize>().ok()).and_then(|n| moves.into_iter().nth(n)).ok_or("The quick model picked no move from the list.")?;
    let sure = answer["probabilities"][picked].as_f64().unwrap_or(1.0);
    if sure < UNSURE {
        return Ok(Next::Stop(format!("the quick model was not sure what to do next (its best guess: {})", next.said)));
    }
    Ok(Next::Move(next))
}

/// Where the thing described is in the picture, as a click on its middle.
fn spot(computer: &dyn Computer, picker: &dyn Picker, window: &Window, controls: &[Control], (what, within): (&str, &Within), picking: &mut Duration) -> Result<Next, String> {
    let area = match within {
        Within::Screen(area) => *area,
        Within::Control(name) => {
            controls.iter().filter(|c| c.name.trim().eq_ignore_ascii_case(name)).max_by_key(|c| i64::from(c.bounds.2) * i64::from(c.bounds.3)).ok_or_else(|| format!("No control called \"{name}\" in that window."))?.bounds
        }
    };
    let (picture, (left, top, width, height)) = picture_of(computer, window, controls, Some(area))?;
    let request = json!({ "state": format!("Find {what}."), "images": [picture], "questions": { "move": { "type": "bbox", "instructions": what, "image": 0 } } });
    let answer = ask(picker, &request, picking)?;
    let edge = |k: &str| answer["bbox"][k].as_f64().filter(|v| (0.0..=1.0).contains(v));
    let (Some(x1), Some(y1), Some(x2), Some(y2)) = (edge("x1"), edge("y1"), edge("x2"), edge("y2")) else {
        return Ok(Next::Stop(format!("the quick model did not find {what} in the picture")));
    };
    let at = |a: f64, b: f64, origin: i32, long: i32| origin + ((a + b) / 2.0 * f64::from(long)) as i32;
    let (x, y) = (at(x1, x2, left, width), at(y1, y2, top, height));
    Ok(Next::Move(Move { said: format!("Click {what} at {x},{y}"), tool: CLICK_AT, args: json!({ "x": x, "y": y, "on": "screen" }), risky: false }))
}

/// A picture for the model, of the whole window or one area of it, with passwords covered, and where on the screen it
/// is.
fn picture_of(computer: &dyn Computer, window: &Window, controls: &[Control], area: Option<(i32, i32, i32, i32)>) -> Result<(String, (i32, i32, i32, i32)), String> {
    let (mut shot, _) = computer::covered_shot(computer, window, controls)?;
    if let Some(area) = area {
        computer::picture::crop(&mut shot, area)?;
    }
    let (w, h, pixels) = computer::picture::scaled(&shot, computer::LOOK_EDGE);
    use base64::Engine as _;
    let url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(computer::picture::png(&pixels, w, h)?));
    Ok((url, (shot.left, shot.top, i32::try_from(shot.width).unwrap_or(i32::MAX), i32::try_from(shot.height).unwrap_or(i32::MAX))))
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::computer::{Action, Seen, Shot, Target};
    use std::cell::RefCell;

    const PAGE: (i32, i32, i32, i32) = (100, 200, 400, 300);

    /// A browser with a small game in its page: each click of the lit button lights the next.
    #[derive(Default)]
    struct Game {
        rounds: usize,
        did: Mutex<Vec<String>>,
        /// Buttons in the page beside the game's own.
        more: Vec<Control>,
        /// The control with the keyboard.
        typing: Option<Control>,
        /// Clicks change nothing.
        stuck: bool,
        /// Another window opens after this many acts.
        opens: Option<usize>,
    }

    fn control(depth: u16, role: &str, name: &str) -> Control {
        Control { depth, role: role.into(), name: name.into(), bounds: PAGE, enabled: true, ..Control::default() }
    }

    impl Game {
        fn round(&self) -> usize {
            if self.stuck { 0 } else { self.did.lock().unwrap().len() }
        }
    }

    impl Computer for Game {
        fn windows(&self) -> Result<Vec<Window>, String> {
            let window = |id| Window { id, app: "msedge".into(), title: "Game".into(), focused: id == 7, minimized: false };
            let opened = self.opens.is_some_and(|n| self.did.lock().unwrap().len() >= n);
            Ok(if opened { vec![window(8), window(7)] } else { vec![window(7)] })
        }
        fn read(&self, _window: u64, limit: usize) -> Result<Vec<Control>, String> {
            let round = self.round();
            let mut all = vec![control(0, "window", "Game"), control(1, "title bar", ""), control(2, "button", "Close"), control(1, "button", "Reload"), control(1, "document", "Game")];
            if round < self.rounds {
                all.push(control(2, "text", &format!("Click the lit square ({} of {})", round + 1, self.rounds)));
                all.extend((0..3).map(|i| control(2, "button", &if i == round % 3 { format!("Square {i}, lit") } else { format!("Square {i}") })));
            } else {
                all.push(control(2, "text", "Done. Score 90"));
            }
            all.push(Control { bounds: (300, 300, 100, 100), ..control(2, "image", "Game picture") });
            all.extend(self.more.iter().cloned());
            all.truncate(limit);
            Ok(all)
        }
        fn find(&self, window: u64, target: &Target) -> Result<Control, String> {
            let all = self.read(window, 400)?;
            match target {
                Target::Control { name, .. } => all.into_iter().find(|c| &c.name == name).ok_or_else(|| "not there".into()),
                Target::Point { x, y } => Ok(Control { bounds: (*x, *y, 1, 1), ..control(3, "image", "Game picture") }),
            }
        }
        fn act(&self, _window: u64, action: &Action) -> Result<(), String> {
            self.did.lock().unwrap().push(match action {
                Action::Click { target: Target::Control { name, .. }, .. } => name.clone(),
                Action::Click { target: Target::Point { x, y }, .. } => format!("{x},{y}"),
                Action::Keys { keys, .. } => keys.join("+"),
                other => format!("{other:?}"),
            });
            Ok(())
        }
        fn capture(&self, _window: u64) -> Result<Shot, String> {
            Ok(Shot { left: 100, top: 200, width: 400, height: 300, rgba: vec![200; 400 * 300 * 4], own_scale: 1.0 })
        }
        fn seen(&self, _window: u64) -> Option<Seen> {
            Some(Seen { left: 100, top: 200, width: 400, height: 300, scale: 0.5 })
        }
        fn keyboard(&self, _window: u64) -> Option<Control> {
            self.typing.clone()
        }
        fn settle_times(&self) -> (Duration, Duration) {
            (Duration::from_millis(1), Duration::from_millis(5))
        }
        fn open(&self, _app: &str) -> Result<(), String> {
            Ok(())
        }
        fn focus(&self, _window: u64) -> Result<(), String> {
            Ok(())
        }
    }

    /// Picks the first move whose words hold this, else stops; keeps what it was asked.
    struct Pick(&'static str, RefCell<Vec<Value>>);
    impl Picker for Pick {
        fn pick(&self, request: &Value) -> Result<Value, String> {
            self.1.borrow_mut().push(request.clone());
            let question = &request["questions"]["move"];
            if question["type"] == "bbox" {
                return Ok(json!({ "answers": { "move": { "bbox": { "x1": 0.2, "y1": 0.4, "x2": 0.4, "y2": 0.6 } } } }));
            }
            let choice = question["criteria"].as_object().unwrap().iter().find(|(k, v)| *k != STOP && v.as_str().unwrap().contains(self.0)).map_or(STOP, |(k, _)| k);
            Ok(json!({ "answers": { "move": { "choice": choice, "probabilities": { choice: 0.9 } } } }))
        }
    }
    fn picks(words: &'static str) -> Pick {
        Pick(words, RefCell::new(Vec::new()))
    }
    fn with(more: Value) -> Value {
        let mut args = json!({ "app": "msedge", "window": 7, "goal": "Click the lit square", "until": "Done" });
        args.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        args
    }

    #[test]
    fn it_picks_move_after_move_until_the_window_says_it_is_over() {
        let game = Game { rounds: 5, ..Game::default() };
        let pick = picks("lit");
        let said = play(&game, &pick, &with(json!({})), &|| true).unwrap();
        assert!(said.starts_with("Played 5 moves in msedge") && said.contains("It is over: the window shows text \"Done. Score 90\""), "{said}");
        assert_eq!(*game.did.lock().unwrap(), ["Square 0, lit", "Square 1, lit", "Square 2, lit", "Square 0, lit", "Square 1, lit"]);
        // Only what is in the page is offered: not the browser's own buttons.
        let offered = pick.1.borrow()[0]["questions"]["move"]["criteria"].to_string();
        assert!(offered.contains("Square 1") && !offered.contains("Reload") && !offered.contains("Close"), "{offered}");
        // A line that changes each round is the goal, with only that round's moves.
        let game = Game { rounds: 3, ..Game::default() };
        let pick = picks("lit");
        play(&game, &pick, &with(json!({ "follow": "square (" })), &|| true).unwrap();
        let state = pick.1.borrow()[2]["state"].clone();
        assert_eq!(state["goal"], "Click the lit square (3 of 3)");
        assert_eq!(state["done so far"], json!([]));
        assert_eq!(state["window"], Value::Null);
        assert!(play(&game, &pick, &with(json!({ "until": "over", "follow": "nowhere" })), &|| true).unwrap_err().contains("No line"));
        // Only inside the part named.
        let game = Game { rounds: 1, more: vec![control(2, "group", "Board"), control(3, "button", "Square 9, lit")], ..Game::default() };
        play(&game, &picks("lit"), &with(json!({ "control": "board" })), &|| true).unwrap();
        assert_eq!(*game.did.lock().unwrap(), ["Square 9, lit"]);
        assert!(play(&Game { rounds: 1, ..Game::default() }, &picks("lit"), &with(json!({ "control": "Board" })), &|| true).unwrap_err().contains("No part"));
        // Beside the line followed, when the window has it in a part of its own.
        let more = vec![control(2, "group", "Game"), control(3, "text", "Your turn (1)"), control(3, "list", ""), control(4, "button", "Card, lit"), control(4, "button", "Deck")];
        let game = Game { rounds: 1, more, ..Game::default() };
        play(&game, &picks("lit"), &with(json!({ "follow": "your turn" })), &|| true).unwrap();
        assert_eq!(*game.did.lock().unwrap(), ["Card, lit"]);
        // Already over: said, not played.
        let over = Game::default();
        assert!(play(&over, &picks("lit"), &with(json!({})), &|| true).unwrap_err().contains("already shows"));
    }

    #[test]
    fn what_sends_or_pays_ends_the_run_unpressed() {
        let game = Game { rounds: 5, more: vec![control(2, "button", "Buy now")], ..Game::default() };
        let said = play(&game, &picks("Buy"), &with(json!({})), &|| true).unwrap();
        assert!(said.contains("Not done: stopped because the next move sends, pays") && said.contains("computer.commit") && said.contains("Buy now"), "{said}");
        assert!(game.did.lock().unwrap().is_empty());
        assert!(play(&game, &picks("up"), &with(json!({ "keys": ["up", "ctrl+enter"] })), &|| true).unwrap_err().contains("computer.commit"));
    }

    #[test]
    fn a_move_that_changes_nothing_is_not_made_again_and_a_stuck_run_ends() {
        let game = Game { rounds: 5, stuck: true, ..Game::default() };
        let said = play(&game, &picks("Square"), &with(json!({})), &|| true).unwrap();
        assert_eq!(*game.did.lock().unwrap(), ["Square 0, lit", "Square 1", "Square 2"]);
        assert!(said.contains("the last 3 moves changed nothing"), "{said}");
        // The engine reads the last move's own words to tell that this may not have worked.
        assert!(said.contains(UNCHANGED) && said.contains(NOT_DONE));
    }

    #[test]
    fn spots_are_clicked_only_inside_the_area_given() {
        let game = Game { rounds: 1, ..Game::default() };
        play(&game, &picks(""), &with(json!({ "find": "the yellow square", "control": "Game picture" })), &|| true).unwrap();
        assert_eq!(*game.did.lock().unwrap(), ["330,350"]);
        // Measured on the picture, which was sent at half size.
        let game = Game { rounds: 1, ..Game::default() };
        play(&game, &picks(""), &with(json!({ "find": "the yellow square", "area": [0, 0, 100, 50] })), &|| true).unwrap();
        assert_eq!(*game.did.lock().unwrap(), ["160,250"]);
        let game = Game { rounds: 1, ..Game::default() };
        assert!(play(&game, &picks(""), &with(json!({ "find": "the yellow square" })), &|| true).unwrap_err().contains("Say where to click"));
        assert!(play(&game, &picks(""), &with(json!({ "find": "the yellow square", "control": "Nothing" })), &|| true).unwrap_err().contains("No control called"));
        assert!(game.did.lock().unwrap().is_empty());
    }

    #[test]
    fn keys_are_the_ones_listed_and_never_go_into_a_field() {
        let game = Game { rounds: 2, ..Game::default() };
        let pick = picks("right");
        play(&game, &pick, &with(json!({ "keys": ["left", "right"] })), &|| true).unwrap();
        assert_eq!(*game.did.lock().unwrap(), ["right", "right"]);
        assert!(pick.1.borrow()[0]["images"][0].as_str().unwrap().starts_with("data:image/png"));
        let game = Game { rounds: 2, typing: Some(control(3, "edit", "Message")), ..Game::default() };
        let said = play(&game, &picks("enter"), &with(json!({ "keys": ["enter"] })), &|| true).unwrap();
        assert!(said.contains("edit \"Message\" has the keyboard") && game.did.lock().unwrap().is_empty(), "{said}");
    }

    #[test]
    fn it_ends_when_the_person_takes_over_another_window_opens_or_the_moves_run_out() {
        let game = Game { rounds: 9, ..Game::default() };
        assert!(play(&game, &picks("lit"), &with(json!({})), &|| false).unwrap().contains("the person took over"));
        let game = Game { rounds: 9, opens: Some(2), ..Game::default() };
        assert!(play(&game, &picks("lit"), &with(json!({})), &|| true).unwrap().contains("window of the program opened"));
        assert_eq!(game.did.lock().unwrap().len(), 2);
        let game = Game { rounds: 9, ..Game::default() };
        assert!(play(&game, &picks("lit"), &with(json!({ "moves": 4 })), &|| true).unwrap().contains("4 moves were made"));
        let game = Game { rounds: 9, ..Game::default() };
        assert!(play(&game, &picks("nothing like it"), &with(json!({})), &|| true).unwrap().contains("saw nothing more to do"));
    }

    #[test]
    fn it_is_on_only_with_a_folder_that_holds_the_program_and_both_files() {
        let folder = std::env::temp_dir().join(format!("mobius-decision-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("mmproj-a.gguf"), "").unwrap();
        std::fs::write(folder.join("a.gguf"), "").unwrap();
        assert_eq!(files_in(&folder), None);
        std::fs::write(folder.join(PROGRAM), "").unwrap();
        let files = files_in(&folder).unwrap();
        assert!(files.model.ends_with("a.gguf") && files.pictures.ends_with("mmproj-a.gguf"));
        std::fs::remove_dir_all(&folder).unwrap();
        // Nobody has it unless they set it up.
        assert!(std::env::var_os(FOLDER).is_some() || !computer::tool_descriptions().iter().any(|t| t["name"] == PLAY));
        assert!(!tool_description()["input_schema"].to_string().contains("\"\""), "no empty values: some models refuse the whole list");
    }
}
