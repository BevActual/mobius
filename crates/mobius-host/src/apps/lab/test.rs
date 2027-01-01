//! Lab's Test: one of Mobius's own jobs, done by models on this computer, one after another. Each runs in a llama-server
//! of its own on a private port, started for the test and ended after it. The mails are made up (`mobius_mail::sort_test`);
//! nothing of the person's is read, and nothing leaves the computer.
use super::{failed, lock};
use crate::model::model_memory::{Held, Loads, ModelMemory};
use mobius_agent::{message::Message, openai::OpenAiProvider, provider::{ChatRequest, NO_REASONING, OutputFormat, Provider}, schema::check_answer};
use mobius_apps::Emit;
use mobius_mail::{sort_test::{Said, said, samples}, store::{SORT_SYSTEM, sort_format, sort_prompt}};
use mobius_runtime::{fit::{Fit, Hardware, assess}, hardware::detect, room::wanted_by_another, server::{LaunchSpec, Runtime, State, free_port}};
use serde_json::{Value, json};
use std::{path::PathBuf, sync::{Arc, Mutex, atomic::{AtomicBool, AtomicU64, Ordering}}, time::{Duration, Instant}};

/// Tokens a model is given to hold: the longest mail of the test with the job's own instructions takes under half of it.
const CONTEXT: u32 = 4096;
const MOST_MODELS: usize = 8;
/// How often a game is looked for while a model is at work, and while the test waits for one to end.
const LOOK_EVERY: Duration = Duration::from_secs(5);

/// A model to test, as the models on this computer are listed.
#[derive(Clone, Debug)]
pub struct Contender { pub id: String, pub path: PathBuf, pub size: u64 }

/// How a test is getting on.
#[derive(Clone, Default)]
struct Now { page: String, id: String, at: usize, of: usize, state: &'static str, marks: Vec<bool> }

/// What the test holds on the graphics card, for model_memory.rs. It is at work from its start to its end, so nothing that
/// gave way for it comes back in between two models.
#[derive(Default)]
struct Holds(AtomicU64);
impl Loads for Holds {
    fn name(&self) -> &'static str { "lab" }
    fn held(&self) -> Option<Held> { Some(self.0.load(Ordering::SeqCst)).filter(|b| *b > 0).map(|bytes| Held { bytes, idle: None }) }
    fn rest(&self) -> bool { false }
    fn by_turns(&self) -> bool { true }
}

/// Puts a model's result in its page, whether or not the page is open.
pub type Keep = Arc<dyn Fn(&str, &Value) + Send + Sync>;

pub struct Test { emit: Emit, keep: Keep, memory: Arc<ModelMemory>, holds: Arc<Holds>, now: Arc<Mutex<Option<Now>>>, stop: Arc<AtomicBool> }

impl Test {
    pub fn new(emit: Emit, keep: Keep, memory: Arc<ModelMemory>) -> Test {
        let holds = Arc::new(Holds::default());
        memory.look_after(holds.clone());
        Test { emit, keep, memory, holds, now: Arc::default(), stop: Arc::default() }
    }

    /// The mails of the test, for the table of where models disagree.
    pub fn mails() -> Value {
        json!(samples().iter().map(|s| json!({ "from": s.from.split('<').next().unwrap_or("").trim(), "subject": s.subject, "group": s.group })).collect::<Vec<_>>())
    }

    pub fn status(&self) -> Value {
        lock(&self.now).as_ref().map_or(Value::Null, |n| json!({ "page": n.page, "id": n.id, "at": n.at, "of": n.of, "state": n.state, "marks": n.marks }))
    }

    pub fn stop(&self) -> Value {
        self.stop.store(true, Ordering::SeqCst);
        json!({ "ok": true })
    }

    pub fn start(&self, page: &str, program: Option<PathBuf>, models: Vec<Contender>) -> Value {
        let Some(program) = program else { return failed("What runs models on this computer isn’t set up yet. It is in Settings, Models.") };
        if models.is_empty() || models.len() > MOST_MODELS { return failed(format!("Pick 1 to {MOST_MODELS} models.")) }
        {
            let mut now = lock(&self.now);
            if now.is_some() { return failed("Another test is running. Stop that first.") }
            *now = Some(Now { page: page.to_owned(), of: models.len(), state: "opening", id: models[0].id.clone(), ..Now::default() });
            self.stop.store(false, Ordering::SeqCst);
            self.holds.0.store(1, Ordering::SeqCst);
        }
        let run = Run { emit: self.emit.clone(), memory: self.memory.clone(), holds: self.holds.clone(), now: self.now.clone(), stop: self.stop.clone(), program };
        let (keep, page) = (self.keep.clone(), page.to_owned());
        std::thread::spawn(move || {
            for (at, model) in models.iter().enumerate() {
                run.tell(|n| { n.id.clone_from(&model.id); n.at = at; n.marks.clear(); n.state = "opening"; });
                let result = run.model(model);
                if run.stopped() { break }
                keep(&page, &result);
            }
            run.holds.0.store(0, Ordering::SeqCst);
            *lock(&run.now) = None;
            (run.emit)("mobius:lab-test", json!({}));
        });
        json!({ "ok": true })
    }
}

struct Run { emit: Emit, memory: Arc<ModelMemory>, holds: Arc<Holds>, now: Arc<Mutex<Option<Now>>>, stop: Arc<AtomicBool>, program: PathBuf }

/// Why a model's turn is over before its last mail.
enum Ended { Stopped, GaveWay, Failed(String) }

impl Run {
    fn stopped(&self) -> bool { self.stop.load(Ordering::SeqCst) }
    fn tell(&self, change: impl FnOnce(&mut Now)) {
        if let Some(now) = lock(&self.now).as_mut() { change(now) }
        (self.emit)("mobius:lab-test", json!({}));
    }

    /// One model's turn. A game that comes to need the card gets it: the model goes, and carries on where it was later.
    fn model(&self, model: &Contender) -> Value {
        let (mut answers, mut took, mut memory) = (Vec::new(), Duration::ZERO, 0);
        loop {
            match self.sitting(model, &mut answers, &mut took, &mut memory) {
                Ok(()) => return result(model, &answers, took, memory),
                Err(Ended::Stopped) => return Value::Null,
                Err(Ended::Failed(why)) => return json!({ "id": model.id, "size": model.size, "message": why }),
                Err(Ended::GaveWay) => {
                    self.holds.0.store(1, Ordering::SeqCst);
                    self.tell(|n| n.state = "waiting");
                    let needed = assess(model.size, &detect()).needed;
                    while detect().vram_free < needed { if self.pause(LOOK_EVERY) { return Value::Null } }
                    self.tell(|n| n.state = "opening");
                }
            }
        }
    }

    /// Waits. Whether the person stopped the test meanwhile.
    fn pause(&self, time: Duration) -> bool {
        let until = Instant::now() + time;
        while Instant::now() < until { if self.stopped() { return true } std::thread::sleep(Duration::from_millis(100)); }
        self.stopped()
    }

    fn sitting(&self, model: &Contender, answers: &mut Vec<Said>, took: &mut Duration, memory: &mut u64) -> Result<(), Ended> {
        let fail = |why: String| Ended::Failed(why);
        self.memory.make_room("lab", assess(model.size, &detect()).needed, false);
        let before = detect();
        if let Some(why) = too_big(model.size, &before) { return Err(fail(why)) }
        self.holds.0.store(model.size.max(1), Ordering::SeqCst);
        let port = free_port().map_err(|e| fail(format!("It could not be started: {e}")))?;
        let spec = LaunchSpec { binary: self.program.clone(), model: model.path.clone(), projector: None, port, context: CONTEXT, gpu_layers: -1, extra_env: Vec::new() };
        // Dropping it ends the program.
        let mut runtime = Runtime::start(spec).map_err(|e| fail(format!("It could not be started: {e}")))?;
        loop {
            match runtime.poll() {
                State::Ready => break,
                State::Starting => if self.pause(Duration::from_millis(200)) { return Err(Ended::Stopped) },
                State::Failed(why) => return Err(fail(format!("It could not be opened: {why}"))),
                State::Stopped => return Err(fail("It could not be opened.".into())),
            }
        }
        let after = detect();
        if before.vram_total > 0 { *memory = (*memory).max(before.vram_free.saturating_sub(after.vram_free)) }
        self.tell(|n| n.state = "testing");
        let asked = OpenAiProvider::new(&runtime.base_url(), None).map_err(fail)?;
        let (mut settled, mut looked) = (after.vram_free, Instant::now());
        for (k, sample) in samples().iter().enumerate().skip(answers.len()) {
            if self.stopped() { return Err(Ended::Stopped) }
            if before.vram_total > 0 && looked.elapsed() >= LOOK_EVERY {
                let free = detect().vram_free;
                if wanted_by_another(settled, free) { return Err(Ended::GaveWay) }
                (settled, looked) = (settled.max(free), Instant::now());
            }
            let (message, started) = (sample.message(k), Instant::now());
            let answer = self.ask(&asked, &model.id, sort_prompt(&message));
            let wrote = answer.unwrap_or_default();
            if wrote.is_empty() && !matches!(runtime.poll(), State::Ready) { return Err(fail("It stopped in the middle of the test.".into())) }
            if self.stopped() { return Err(Ended::Stopped) }
            *took += started.elapsed();
            let it = said(&message, &wrote);
            let right = it.group == Some(sample.group.as_str());
            answers.push(it);
            self.tell(|n| n.marks.push(right));
        }
        Ok(())
    }

    /// As the core asks for mail to be sorted: no thinking, and one more try when the answer is off its format.
    fn ask(&self, provider: &OpenAiProvider, model: &str, prompt: String) -> Option<String> {
        let (name, schema) = sort_format();
        let request = ChatRequest {
            model: model.into(), system: SORT_SYSTEM.into(), messages: vec![Message::user(prompt)], effort: Some(NO_REASONING.into()), max_tokens: Some(120),
            format: Some(OutputFormat { name, schema: schema.clone() }), ..ChatRequest::default()
        };
        (0..2).find_map(|_| provider.complete(&request, &mut |_| !self.stopped()).ok().map(|c| c.text).filter(|text| check_answer(&schema, text).is_ok()))
    }
}

/// Why a model can't run with what is free now.
pub(super) fn too_big(size: u64, hardware: &Hardware) -> Option<String> {
    let fit = assess(size, hardware);
    (fit.fit == Fit::TooBig).then(|| format!("It needs about {:.0} GB of memory, and less is free now.", fit.needed as f64 / 1e9))
}

/// What is kept of a model's turn: what it said of each mail, how fast, and the memory it took.
fn result(model: &Contender, answers: &[Said], took: Duration, memory: u64) -> Value {
    let right = answers.iter().zip(samples()).filter(|(a, s)| a.group == Some(s.group.as_str())).count();
    let asks = answers.iter().zip(samples()).filter(|(a, s)| a.asks == Some(s.asks)).count();
    let a_minute = answers.len() as f64 * 60.0 / took.as_secs_f64().max(0.001);
    json!({
        "id": model.id, "size": model.size, "right": right, "asksRight": asks, "aMinute": a_minute.round() as u64,
        // Measured where the graphics card says; else the model's own size.
        "memory": if memory > 0 { memory } else { model.size }, "said": answers.iter().map(|a| a.group.unwrap_or("")).collect::<Vec<_>>(),
    })
}

/// A page's text with a model's result in it, in the place of that model's last one. None for what is no page of Test's.
pub fn with_result(text: &str, result: &Value) -> Option<String> {
    let mut page: Value = serde_json::from_str(text).ok()?;
    if page["kind"] != "test" { return None }
    let mut results: Vec<Value> = page["results"].as_array().cloned().unwrap_or_default();
    results.retain(|r| r["id"] != result["id"]);
    results.push(result.clone());
    page["results"] = json!(results);
    // Its keys come out in the order of the alphabet, as the window writes them (test-format.ts).
    serde_json::to_string_pretty(&page).ok().map(|t| t + "\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn contender() -> Contender { Contender { id: "a.gguf".into(), path: "/a.gguf".into(), size: 3_000_000_000 } }

    #[test]
    fn a_result_counts_what_was_right() {
        let mut answers: Vec<Said> = samples().iter().map(|s| Said { group: ["reply", "later", "archive"].into_iter().find(|g| *g == s.group), asks: Some(s.asks) }).collect();
        answers[0].group = None;
        let r = result(&contender(), &answers, Duration::from_secs(152), 0);
        assert_eq!((r["right"].clone(), r["asksRight"].clone(), r["aMinute"].clone(), r["memory"].clone()), (json!(75), json!(76), json!(30), json!(3_000_000_000u64)));
        assert_eq!(r["said"][0], "");
    }

    #[test]
    fn a_second_result_takes_the_first_ones_place() {
        let page = r#"{"version":1,"kind":"test","job":"mail","models":["a.gguf"],"results":[{"id":"a.gguf","right":1},{"id":"b.gguf","right":2}],"mine":7}"#;
        let next: Value = serde_json::from_str(&with_result(page, &json!({ "id": "a.gguf", "right": 9 })).unwrap_or_default()).unwrap_or_default();
        assert_eq!(next["results"], json!([{ "id": "b.gguf", "right": 2 }, { "id": "a.gguf", "right": 9 }]));
        assert_eq!(next["mine"], 7);
        assert!(with_result(r#"{"text":"The sky is","changes":[]}"#, &json!({})).is_none());
    }

    #[test]
    fn says_when_a_model_is_too_big() {
        let small = Hardware { gpu_name: None, vram_total: 0, vram_free: 0, ram_total: 8 << 30, ram_free: 4 << 30 };
        assert!(too_big(9_000_000_000, &small).is_some_and(|w| w.contains("GB of memory")));
        assert!(too_big(400_000_000, &small).is_none());
    }

    #[test]
    fn nothing_starts_without_what_runs_models() {
        let memory = ModelMemory::new(Box::new(|| Hardware { gpu_name: None, vram_total: 0, vram_free: 0, ram_total: 0, ram_free: 0 }));
        let test = Test::new(Arc::new(|_, _| ()), Arc::new(|_, _| ()), memory);
        assert_eq!(test.start("lab/a.json", None, vec![contender()])["ok"], false);
        assert_eq!(test.start("lab/a.json", Some("/llama-server".into()), vec![])["ok"], false);
        assert!(test.status().is_null());
    }
}
