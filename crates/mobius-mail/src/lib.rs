//! The Mail app: accounts signed in with an app password, their mail mirrored on this computer, sorted into
//! categories here, and drafts the person sends. Mobius never sends mail itself.
pub mod code_fill;
pub mod imap;
pub mod invite;
pub mod older;
pub mod rich;
pub mod rules;
pub mod search;
pub mod sieve;
pub mod sort_test;
pub mod sorting;
pub mod store;
pub mod watch;

use mobius_apps::{Emit, ask::{Answers, Ask, Job}};
use mobius_workspace::calendar::Calendar;
use serde_json::{Value, json};

/// Mail sort on the quick model, asking the chat model again about what it may have got wrong
/// (`store::sort_needs_chat`). Off until the comparison in tests/mail_sort_eval.rs shows it matching the chat model alone.
const SORT_ON_QUICK: bool = false;

/// What Mail is given of Mobius: the mail, the calendar a reply is written round, a way to ask the model about each of
/// many at once, and a way to tell the window.
pub struct Mail<'a> {
    pub mail: &'a store::Mail,
    pub calendar: &'a Calendar,
    pub ask_each: &'a dyn Fn(&Job) -> Result<Answers, String>,
    pub emit: &'a Emit,
}

pub fn is_tool(name: &str) -> bool {
    store::is_mail_tool(name)
}

impl Mail<'_> {
    /// A tool Mobius uses, once the core has allowed it.
    pub fn tool(&self, tool: &str, args: &Value, conversation: &str) -> Result<Value, String> {
        match tool {
            "mail.sort" => return self.sort(conversation),
            "mail.draft_replies" => return self.draft_replies(args, conversation),
            _ => {}
        }
        let mut result = self.mail.run(tool, args).map(Value::String);
        if result.is_ok() && tool == "mail.draft" {
            (self.emit)("mobius:mail-changed", json!({ "by": "assistant" }));
            // The dates and sums in a mail are the ones people notice: Mobius checks them before it says it is ready.
            if let (Ok(Value::String(said)), Some(wrong)) = (result.as_mut(), args.get("body").and_then(Value::as_str).and_then(mobius_workspace::facts::in_draft))
                && let Ok(mut out) = serde_json::from_str::<Value>(said)
            {
                out["factCheck"] = json!(wrong);
                *said = out.to_string();
            }
        }
        result
    }

    fn sort(&self, conversation: &str) -> Result<Value, String> {
        // Triage: each unread message asked about on its own, all at once, on the chat model; the groups and
        // counts are then made in code.
        let (system, asks) = self.mail.sort_asks();
        let job = Job {
            conversation: conversation.to_owned(),
            system,
            asks: asks.into_iter().map(|(id, prompt)| Ask { id, prompt }).collect(),
            max_tokens: Some(120),
            // Two rounds for forty messages (each call can be its own process, so many at once pays).
            at_once: Some(20),
            // On the chat model: Haiku as the quick model sorted more loosely (30L), and the counts rest on it.
            // With SORT_ON_QUICK, the quick model sorts and the chat model is asked again about what it may have
            // got wrong; turned on once tests/mail_sort_eval.rs shows that matching the chat model.
            chat: !SORT_ON_QUICK,
            format: Some(store::sort_format()),
            ..Default::default()
        };
        let mut answers = if job.asks.is_empty() { Vec::new() } else { (self.ask_each)(&job)? };
        if SORT_ON_QUICK {
            let again = self.mail.sort_escalations(&answers);
            let unsure: Vec<Ask> = job.asks.iter().filter(|a| again.contains(&a.id)).cloned().collect();
            if !unsure.is_empty() {
                let again = Job { asks: unsure, chat: true, ..job.clone() };
                // A chat answer takes the quick one's place; where the chat model failed, the quick one stays.
                for (id, answer) in (self.ask_each)(&again).unwrap_or_default() {
                    if answer.is_ok() {
                        answers.retain(|(a, _)| *a != id);
                        answers.push((id, answer));
                    }
                }
            }
        }
        Ok(Value::String(self.mail.sort_result(&answers).to_string()))
    }

    fn draft_replies(&self, args: &Value, conversation: &str) -> Result<Value, String> {
        // Triage's replies, each written by its own call at once.
        let replies: Vec<(String, String)> = args.get("replies").and_then(Value::as_array).into_iter().flatten()
            .filter_map(|r| Some((r.get("id")?.as_str()?.to_owned(), r.get("why").and_then(Value::as_str).unwrap_or("").to_owned())))
            .collect();
        // The week ahead: events as a line each, and the free hours, earliest first, dealt out among the replies.
        let listed: Value = self.calendar.run("calendar.list", &json!({})).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
        let events: Vec<(String, String)> = listed.as_array().into_iter().flatten().take(40)
            .map(|e| (e["start"].as_str().unwrap_or("").to_owned(), e["title"].as_str().unwrap_or("").to_owned()))
            .collect();
        let open: Value = self.calendar.run("calendar.free", &json!({})).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
        let free: Vec<String> = open["free"].as_array().into_iter().flatten()
            .filter_map(|f| Some(format!("{} to {}", f["start"].as_str()?, f["end"].as_str()?.split('T').nth(1)?)))
            .collect();
        let asked = self.mail.draft_asks(&replies, &events, &free);
        let conversation = conversation.to_owned();
        let job = Job {
            conversation: conversation.clone(),
            system: asked.system.clone(),
            asks: asked.asks.iter().map(|(id, prompt)| Ask { id: id.clone(), prompt: prompt.clone() }).collect(),
            max_tokens: Some(500),
            at_once: Some(store::MAX_TRIAGE_DRAFTS),
            // On the chat model: Haiku as the quick model wrote drafts that promised and offered busy hours (30L).
            chat: true,
            ..Default::default()
        };
        let mut answers = if job.asks.is_empty() { Vec::new() } else { (self.ask_each)(&job)? };
        // A reply that leaves out the meeting already booked on its subject is asked once more, saying so.
        let missed: Vec<Ask> = asked.booked.iter()
            .filter(|(id, _, start)| answers.iter().any(|(a, body)| a == id && body.as_ref().is_ok_and(|b| !store::names_booked(b, start))))
            .filter_map(|(id, line, _)| asked.asks.iter().find(|(a, _)| a == id).map(|(_, prompt)| Ask { id: id.clone(), prompt: format!("{prompt}\n\nYour last reply left this out. Say it, with its day and date: {line}.") }))
            .collect();
        if !missed.is_empty() {
            let again = Job { asks: missed, ..job.clone() };
            for (id, body) in (self.ask_each)(&again).unwrap_or_default() {
                if body.is_ok() {
                    if let Some(slot) = answers.iter_mut().find(|(a, _)| *a == id) {
                        slot.1 = body;
                    }
                }
            }
        }
        let why_of = |id: &str| replies.iter().find(|(r, _)| r == id).map(|(_, w)| w.clone()).unwrap_or_default();
        let (mut made, mut not_made) = (Vec::new(), Vec::new());
        for (id, answer) in answers {
            match answer.map(|body| body.trim().to_owned()).ok().filter(|b| !b.is_empty()).map(|body| self.mail.save_draft(&json!({ "replyTo": id, "body": body, "why": why_of(&id) }), "mobius")) {
                Some(Ok(d)) => made.push(json!({ "id": id, "draft": d["id"] })),
                _ => not_made.push(id),
            }
        }
        if !made.is_empty() {
            (self.emit)("mobius:mail-changed", json!({ "by": "assistant" }));
        }
        Ok(Value::String(json!({ "made": made, "notMade": not_made, "note": "Kept as suggested drafts. The person reads them and decides; nothing is sent." }).to_string()))
    }
}
