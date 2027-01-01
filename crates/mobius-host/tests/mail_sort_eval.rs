//! Mail sort: the quick model (Haiku) against the chat model (Sonnet), on 54 sample emails with the group a person
//! would give each one, through the same prompt and the same rules in code as the app. It also scores the quick
//! model asking the chat model again about what it may have got wrong (`SORT_ON_QUICK` in bridge.rs). The sort stays on
//! the chat model unless one of those matches it here.
//!
//! Uses the signed-in Claude subscription, so it only runs when asked:
//!
//! ```text
//! cargo build -p mobius-claude --bins
//! cargo test -p mobius-host --test mail_sort_eval -- --ignored --nocapture
//! ```
//!
//! `MOBIUS_SORT_EVAL_MODELS=haiku,opus` compares other models (the first is the one tried as the quick model).
//!
//! Local models (docs/design/model-tuning.md): each `llama-server` started by hand on this computer, scored on its own
//! with the same prompt and rules, so a standard quant can be set against Unsloth's at the same size:
//!
//! ```text
//! MOBIUS_SORT_EVAL_LOCAL="q4km=http://127.0.0.1:8081/v1,ud-q4=http://127.0.0.1:8082/v1" \
//!   cargo test -p mobius-host --test mail_sort_eval live_local_models -- --ignored --nocapture
//! ```

use std::path::PathBuf;
use std::time::Duration;

use mobius_agent::message::Message;
use mobius_agent::openai::OpenAiProvider;
use mobius_agent::provider::{ChatRequest, NO_REASONING, OutputFormat, Provider};
use mobius_agent::schema::check_answer;
use mobius_claude::provider::ClaudeCodeProvider;
use mobius_host::apps::mail::sort_test::{Sample, samples};
use mobius_host::apps::mail::store::{self, SORT_SYSTEM, sort_format, sort_group, sort_needs_chat, sort_prompt};

/// Where the fresh cases start: the samples before them were seen when the rules were written. (54 until the third
/// run; the ten after them were tuned on once it showed two of them wrong.)
const FRESH_FROM: usize = 64;

/// One model's answer for one sample, as JSON, or why there is none.
type Answer = Result<String, String>;

fn inert_mcp() -> PathBuf {
    // Test binaries are in target/<profile>/deps; the crate's binaries one folder up.
    let dir = std::env::current_exe().unwrap().parent().unwrap().parent().unwrap().to_path_buf();
    let path = dir.join(format!("mobius-inert-mcp{}", std::env::consts::EXE_SUFFIX));
    assert!(path.is_file(), "{} is missing: run `cargo build -p mobius-claude --bins` first", path.display());
    path
}

fn sort_one<P: Provider + Sync>(p: &P, model: &str, m: &store::Message) -> Answer {
    let (name, schema) = sort_format();
    let request = ChatRequest {
        model: model.into(),
        system: SORT_SYSTEM.into(),
        messages: vec![Message::user(sort_prompt(m))],
        effort: Some(NO_REASONING.into()),
        max_tokens: Some(120),
        format: Some(OutputFormat { name, schema: schema.clone() }),
        ..Default::default()
    };
    // As the core does: one more try when the answer is off its format.
    let mut why = String::new();
    for _ in 0..2 {
        let c = p.complete(&request, &mut |_| true).map_err(|e| e.to_string())?;
        match check_answer(&schema, &c.text) {
            Ok(_) => return Ok(c.text),
            Err(e) => why = format!("{e}: {:?}", c.text),
        }
    }
    Err(why)
}

fn sort_all<P: Provider + Sync>(p: &P, model: &str, messages: &[store::Message]) -> Vec<Answer> {
    let mut answers: Vec<Option<Answer>> = (0..messages.len()).map(|_| None).collect();
    std::thread::scope(|s| {
        for (chunk, slots) in messages.chunks(10).zip(answers.chunks_mut(10)) {
            s.spawn(move || {
                for (m, slot) in chunk.iter().zip(slots.iter_mut()) {
                    *slot = Some(sort_one(p, model, m));
                }
            });
        }
    });
    answers.into_iter().map(Option::unwrap).collect()
}

/// A way of sorting, scored: how many end in the right group, how many say rightly whether they ask, how many have
/// no answer.
#[derive(Default)]
struct Score {
    right: usize,
    asks_right: usize,
    failed: usize,
}

impl Score {
    fn add(&mut self, m: &store::Message, answer: &Answer, sample: &Sample) -> String {
        let Ok(text) = answer else {
            self.failed += 1;
            return "failed".into();
        };
        let Some(got) = sort_group(m, text) else {
            self.failed += 1;
            return "unread".into();
        };
        self.right += usize::from(got == sample.group);
        let said: serde_json::Value = serde_json::from_str(text).unwrap_or_default();
        self.asks_right += usize::from(said["asks_me"].as_bool() == Some(sample.asks));
        format!("{got}{}{}", if got == sample.group { " " } else { "x" }, if sort_needs_chat(m, text) { "^" } else { " " })
    }
}

/// Asked of the chat model again for each sample, if the quick model answered with the label itself.
fn escalated_on_labels(messages: &[store::Message]) -> Vec<bool> {
    samples().iter().zip(messages).map(|(Sample { group, asks, .. }, m)| sort_needs_chat(m, &format!(r#"{{"why":"x","group":"{group}","asks_me":{asks},"urgent":false,"sure":true}}"#))).collect()
}

/// Without a model: even where the quick model is right every time, most mail stays with it.
#[test]
fn most_mail_stays_with_the_quick_model() {
    let messages: Vec<store::Message> = samples().iter().enumerate().map(|(k, s)| s.message(k)).collect();
    let up = escalated_on_labels(&messages);
    let count = up.iter().filter(|u| **u).count();
    for (k, u) in up.iter().enumerate() {
        if *u {
            eprintln!("asked again: {}", samples()[k].subject);
        }
    }
    assert!(count * 3 < samples().len(), "{count} of {} would be asked of the chat model", samples().len());
}

#[test]
#[ignore = "uses the signed-in Claude subscription"]
fn live_quick_model_against_chat_model() {
    let models = std::env::var("MOBIUS_SORT_EVAL_MODELS").unwrap_or_else(|_| "haiku,sonnet".into());
    let models: Vec<&str> = models.split(',').map(str::trim).collect();
    assert_eq!(models.len(), 2, "two models, the quick one first");
    let dir = tempfile::tempdir().unwrap();
    let p = ClaudeCodeProvider::new(None, inert_mcp(), dir.path().to_path_buf()).unwrap().with_timeout(Duration::from_secs(120));
    let messages: Vec<store::Message> = samples().iter().enumerate().map(|(k, s)| s.message(k)).collect();
    let quick = sort_all(&p, models[0], &messages);
    let chat = sort_all(&p, models[1], &messages);
    // The quick model, with the chat model's answer wherever the quick one may be wrong (or had none), as the app
    // does with SORT_ON_QUICK.
    let up: Vec<bool> = quick.iter().zip(&messages).map(|(q, m)| !q.as_ref().is_ok_and(|t| !sort_needs_chat(m, t))).collect();
    let both: Vec<Answer> = quick.iter().zip(&chat).zip(&up).map(|((q, c), u)| if *u { c.clone() } else { q.clone() }).collect();
    let escalated = up.iter().filter(|u| **u).count();

    let n = samples().len();
    let mut scores: Vec<[Score; 3]> = vec![Default::default(), Default::default()];
    // Mail that should be archived (bulk, a scam, a notice) but ended in reply, by the quick model asking again.
    let mut junk_in_reply = Vec::new();
    eprintln!("x: wrong group  ^: asked of the chat model again");
    for (k, sample) in samples().iter().enumerate() {
        let m = &messages[k];
        let Sample { from, subject, bulk: list, group, .. } = sample;
        let [sq, sc, sb] = &mut scores[usize::from(k >= FRESH_FROM)];
        let q = sq.add(m, &quick[k], sample);
        let c = sc.add(m, &chat[k], sample);
        let b = sb.add(m, &both[k], sample);
        if (*group == "archive" || *list && *group != "reply") && b.starts_with("reply") {
            junk_in_reply.push(subject);
        }
        eprintln!("{subject:<40} {:<24} want {group:<7} | {} {q:<10} | {} {c:<10} | both {b}", from.split('<').next().unwrap_or(from).trim(), models[0], models[1]);
    }
    for (k, a) in quick.iter().chain(&chat).enumerate() {
        if let Err(e) = a {
            eprintln!("no answer from {} on {:?}: {e}", models[k / n], samples()[k % n].subject);
        }
    }
    let both_name = format!("{} asking {} again", models[0], models[1]);
    for (part, [sq, sc, sb], of) in [("seen", &scores[0], FRESH_FROM), ("fresh", &scores[1], n - FRESH_FROM)] {
        for (name, s) in [(models[0], sq), (models[1], sc), (both_name.as_str(), sb)] {
            eprintln!("{part} {name}: group right {}/{of}, asks right {}/{of}, no answer {}", s.right, s.asks_right, s.failed);
        }
    }
    let total = |i: usize| (scores[0][i].right + scores[1][i].right, scores[0][i].failed + scores[1][i].failed);
    let ((q_right, q_failed), (c_right, c_failed), (b_right, b_failed)) = (total(0), total(1), total(2));
    eprintln!("all: {} {q_right}/{n}, {} {c_right}/{n}, {both_name} {b_right}/{n}", models[0], models[1]);
    eprintln!("{} would ask {} again about {escalated}/{n}.", models[0], models[1]);
    if !junk_in_reply.is_empty() {
        eprintln!("mail to archive put in reply: {junk_in_reply:?}");
    }
    // The bar: as many right as the chat model, no mail to archive in reply, and most mail kept on the quick model.
    let verdict = if q_right >= c_right && q_failed <= c_failed {
        format!("{} matches {} on its own: the sort can move to the quick model", models[0], models[1])
    } else if b_right >= c_right && b_failed <= c_failed && junk_in_reply.is_empty() && escalated * 2 < n {
        format!("{} matches {} when it asks again about what it may have got wrong: turn on SORT_ON_QUICK", models[0], models[1])
    } else {
        format!("{} does not match {} yet: keep the sort on the chat model", models[0], models[1])
    };
    eprintln!("verdict: {verdict}");
    assert!(q_failed < n && c_failed < n, "a model answered nothing: is the Claude subscription signed in?");
}

/// The local models named in `MOBIUS_SORT_EVAL_LOCAL` (`name=http://127.0.0.1:port/v1`, comma separated), each scored
/// alone. Only this computer's own servers: no key is sent, and nothing leaves the machine.
#[test]
#[ignore = "needs llama-server running local models"]
fn live_local_models() {
    let list = std::env::var("MOBIUS_SORT_EVAL_LOCAL").expect("MOBIUS_SORT_EVAL_LOCAL=name=http://127.0.0.1:port/v1,...");
    let messages: Vec<store::Message> = samples().iter().enumerate().map(|(k, s)| s.message(k)).collect();
    let n = samples().len();
    for entry in list.split(',').map(str::trim).filter(|e| !e.is_empty()) {
        let (name, url) = entry.split_once('=').expect("name=url");
        assert!(url.starts_with("http://127.0.0.1") || url.starts_with("http://localhost"), "{name}: only this computer's own servers");
        let p = OpenAiProvider::new(url, None).unwrap();
        let started = std::time::Instant::now();
        let answers = sort_all(&p, "local", &messages);
        let seconds = started.elapsed().as_secs_f32();
        let mut scores: [Score; 2] = Default::default();
        let mut wrong = Vec::new();
        for (k, sample) in samples().iter().enumerate() {
            let got = scores[usize::from(k >= FRESH_FROM)].add(&messages[k], &answers[k], sample);
            if !got.starts_with(sample.group.as_str()) || got.contains('x') {
                wrong.push(format!("{} (want {}, got {got})", sample.subject, sample.group.as_str()));
            }
        }
        let right = scores[0].right + scores[1].right;
        let asks = scores[0].asks_right + scores[1].asks_right;
        let failed = scores[0].failed + scores[1].failed;
        eprintln!("{name}: group right {right}/{n} (seen {}/{FRESH_FROM}, fresh {}/{}), asks right {asks}/{n}, no answer {failed}, {seconds:.0} s", scores[0].right, scores[1].right, n - FRESH_FROM);
        for w in &wrong {
            eprintln!("  {name} wrong: {w}");
        }
    }
}
