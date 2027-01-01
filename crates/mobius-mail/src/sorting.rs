//! Email sorted as it arrives, when the person turned that on (docs/design/mail.md, Sorted as it arrives). A clear email
//! is put in its place at once by a small sorter on this computer; one it is unsure of, or that is about money, waits
//! for the model that sorts mail. Where an email stands is only shown: nothing is archived, answered or deleted.
use super::store::{self, Mail, Message, group_of, in_inbox, parse_sorted};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const GROUPS: [&str; 3] = ["reply", "later", "archive"];
/// Read already and older than this, an email nobody is sure of is not worth a model's time.
const OLD_MS: i64 = 3 * 24 * 3_600_000;
/// The most emails one round asks a model about.
const MOST_ASKED: usize = 40;

/// Where an email stands: `reply` needs an answer, `later` is good to know, `archive` holds nothing to do.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Place {
    pub group: String,
    /// `here` (the small sorter), `model` or `you`.
    pub by: String,
    /// What a model said has to be done, in a few words.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub why: String,
}

/// What the small sorter says about one email: a group, and whether it is sure.
pub type Look<'a> = dyn Fn(&str, &str) -> Result<Option<(String, bool)>, String> + 'a;

/// Words of an email that wants money, or says something about it. A wrong guess here costs the most.
fn about_money(m: &Message) -> bool {
    const WORDS: [&str; 22] = ["pay", "paid", "payment", "payments", "card", "cards", "invoice", "invoices", "overdue", "bank", "transfer", "refund", "owe", "owed", "bill", "billing", "price", "cost", "fee", "iban", "voucher", "crypto"];
    let text = format!("{} {}", m.subject, m.preview).to_lowercase();
    text.contains(['$', '€', '£']) || text.split(|c: char| !c.is_alphanumeric()).any(|w| WORDS.contains(&w))
}

fn now() -> i64 { chrono::Utc::now().timestamp_millis() }

impl Mail {
    /// Puts each new email in the inbox in its place where the small sorter is sure, and gives back the ones a model has
    /// to read, newest first: their id and what it is asked. `tried` names those no model could read.
    pub fn sort_new(&self, look: &Look<'_>, tried: &dyn Fn(&str) -> bool) -> Result<(usize, Vec<(String, String)>), String> {
        let now = now();
        let (new, sent): (Vec<Message>, Vec<(String, i64)>) = {
            let saved = self.lock();
            let sent = saved.messages.iter().filter(|m| m.mailbox == "sent").flat_map(|m| m.references.iter().map(|r| (store::bare_id(r).to_owned(), m.date_ms))).collect();
            // Also those already waiting for an answer, which may have had one from another program since.
            let waits = |m: &Message| m.needs_reply && m.sorted.as_ref().is_some_and(|s| s.by != "you");
            (saved.messages.iter().filter(|m| in_inbox(m, now) && ((m.sorted.is_none() && !m.needs_reply && !tried(&m.id)) || waits(m))).cloned().collect(), sent)
        };
        let (mut clear, mut unsure) = (Vec::new(), Vec::new());
        for m in new {
            let prompt = store::sort_prompt(&m);
            // What was answered, here or from another program, needs no answer any more.
            if sent.iter().any(|(id, at)| *at >= m.date_ms && !id.is_empty() && *id == store::bare_id(&m.message_id)) {
                clear.push((m.id, "later"));
                continue;
            }
            if m.sorted.is_some() { continue }
            let Some((group, sure)) = look(&m.from.email, &prompt)? else { continue };
            let by_rules = group_of(&m, &store::Sorted { asks: group == "reply", group, urgent: false, why: String::new(), sure });
            if sure && !about_money(&m) {
                clear.push((m.id, by_rules));
            } else if m.seen && now - m.date_ms > OLD_MS {
                // Read days ago: it stays among the other mail rather than asking for an answer now.
                clear.push((m.id, if by_rules == "reply" { "later" } else { by_rules }));
            } else {
                unsure.push((m.date_ms, m.id, prompt));
            }
        }
        let placed = clear.len();
        self.put(clear.into_iter().map(|(id, group)| (id, Place { group: group.to_owned(), by: "here".into(), why: String::new() })).collect());
        unsure.sort_by_key(|u| std::cmp::Reverse(u.0));
        unsure.truncate(MOST_ASKED);
        Ok((placed, unsure.into_iter().map(|(_, id, prompt)| (id, prompt)).collect()))
    }

    /// The emails a model is reading now, which the lists say; none when it is done.
    pub fn set_reading(&self, ids: &[String]) {
        *self.reading.lock().unwrap_or_else(|p| p.into_inner()) = ids.iter().cloned().collect();
    }

    /// Where a model's answers put the emails it read. The ids it gave no usable answer for are given back.
    pub fn sort_read(&self, answers: &[(String, Result<String, String>)]) -> Vec<String> {
        let messages: Vec<Message> = { let saved = self.lock(); saved.messages.iter().filter(|m| answers.iter().any(|(id, _)| *id == m.id)).cloned().collect() };
        let (mut placed, mut without) = (Vec::new(), Vec::new());
        for (id, answer) in answers {
            let Some(m) = messages.iter().find(|m| m.id == *id) else { continue };
            match answer.as_ref().ok().and_then(|a| parse_sorted(a)) {
                Some(s) => {
                    let group = group_of(m, &s);
                    let why = if group == "reply" { s.why.trim_end_matches('.').chars().take(80).collect() } else { String::new() };
                    placed.push((id.clone(), Place { group: group.to_owned(), by: "model".into(), why }));
                }
                None => without.push(id.clone()),
            }
        }
        self.put(placed);
        without
    }

    /// The person put an email somewhere else. Gives back who it is from and what the sorter reads of it, to learn from
    /// where they said yes to that.
    pub fn place(&self, id: &str, group: &str) -> Result<(String, String), String> {
        if !GROUPS.contains(&group) { return Err("That is not a place for an email.".into()) }
        let m = self.lock().messages.iter().find(|m| m.id == id && m.mailbox == "inbox").cloned().ok_or("That message is not known.")?;
        self.put(vec![(m.id.clone(), Place { group: group.to_owned(), by: "you".into(), why: String::new() })]);
        Ok((m.from.email.clone(), store::sort_prompt(&m)))
    }

    /// Turned off: the inbox is as it was. Where the person put something themselves is kept for when it is on again.
    pub fn forget_places(&self) {
        let mut saved = self.lock();
        for m in saved.messages.iter_mut().filter(|m| m.sorted.as_ref().is_some_and(|s| s.by != "you")) {
            m.sorted = None;
            m.needs_reply = false;
        }
        self.save(&saved);
    }

    fn put(&self, places: Vec<(String, Place)>) {
        if places.is_empty() { return }
        let mut saved = self.lock();
        for (id, place) in places {
            // One the person placed meanwhile stays where they put it.
            if let Some(m) = saved.messages.iter_mut().find(|m| m.id == id).filter(|m| place.by == "you" || m.sorted.as_ref().is_none_or(|s| s.by != "you")) {
                m.needs_reply = place.group == "reply";
                m.sorted = Some(place);
            }
        }
        self.save(&saved);
    }

    /// How many emails stand where, for what the person is shown.
    pub fn places(&self) -> Value {
        let (now, saved) = (now(), self.lock());
        let count = |by: &str| saved.messages.iter().filter(|m| in_inbox(m, now) && m.sorted.as_ref().is_some_and(|s| s.by == by)).count();
        json!({ "here": count("here"), "model": count("model"), "you": count("you") })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::sync::Arc;

    fn mail() -> (Mail, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let mail = Mail::with_connector(dir.path(), Arc::new(mobius_apps::secrets::MemorySecrets::new(true)), Box::new(|_, _| Err("no network".into())));
        (mail, dir)
    }
    fn arrives(mail: &Mail, mailbox: &str, uid: u32, from: &str, subject: &str, more: &str, text: &str) -> String {
        let date = chrono::Utc::now().to_rfc2822();
        let raw = format!("From: {from}\r\nTo: Ana <ana@example.com>\r\nSubject: {subject}\r\nDate: {date}\r\nMessage-ID: <m{uid}@x>\r\n{more}\r\n{text}\r\n");
        let m = Mail::index_entry("a", mailbox, uid, &[], raw.as_bytes());
        let id = m.id.clone();
        mail.lock().messages.push(m);
        id
    }
    fn at(mail: &Mail, id: &str) -> Value { mail.list("inbox", "all", "", 50).as_array().unwrap().iter().find(|m| m["id"] == id).cloned().unwrap() }
    /// A stand-in for the small sorter: a question is sure to need an answer, "maybe" is not sure, the rest is archive.
    fn look(_: &str, prompt: &str) -> Result<Option<(String, bool)>, String> {
        Ok(Some(if prompt.contains('?') { ("reply".into(), !prompt.contains("maybe")) } else { ("archive".into(), true) }))
    }

    #[test]
    fn clear_emails_are_placed_at_once_and_unsure_or_money_ones_wait_for_a_model() {
        let (mail, _dir) = mail();
        let asks = arrives(&mail, "inbox", 1, "Sam Okafor <sam@example.com>", "Tuesday", "", "Who drives?");
        let news = arrives(&mail, "inbox", 2, "Bench <news@bench.example>", "Issue 212", "List-Id: <b>\r\n", "This week.");
        let maybe = arrives(&mail, "inbox", 3, "Tom Okafor <tom@example.com>", "Photos", "", "maybe look?");
        let pay = arrives(&mail, "inbox", 4, "Northwind <hello@northwind.example>", "We couldn’t take your payment", "", "Update it?");
        let (placed, unsure) = mail.sort_new(&look, &|_| false).unwrap();
        assert_eq!(placed, 2);
        assert_eq!(at(&mail, &asks)["needsReply"], true);
        assert_eq!(at(&mail, &news)["sorted"], json!({ "group": "archive", "by": "here" }));
        let mut ids: Vec<&String> = unsure.iter().map(|(id, _)| id).collect();
        ids.sort();
        assert_eq!(ids, [&maybe, &pay]);
        mail.set_reading(std::slice::from_ref(&maybe));
        assert_eq!(at(&mail, &maybe)["reading"], true);
        mail.set_reading(&[]);
        assert_eq!(at(&mail, &maybe).get("reading"), None);
        let without = mail.sort_read(&[(maybe.clone(), Ok(r#"{"why":"Say which photos.","group":"reply","asks_me":true}"#.into())), (pay.clone(), Err("gone".into()))]);
        assert_eq!(without, std::slice::from_ref(&pay));
        assert_eq!(at(&mail, &maybe)["sorted"], json!({ "group": "reply", "by": "model", "why": "Say which photos" }));
        // One no model could read is not asked about again and again.
        assert!(mail.sort_new(&look, &|id| id == pay).unwrap().1.is_empty());
    }

    #[test]
    fn where_the_person_put_an_email_stays_and_turning_it_off_takes_the_rest_back() {
        let (mail, _dir) = mail();
        let one = arrives(&mail, "inbox", 1, "Sam Okafor <sam@example.com>", "Tuesday", "", "Who drives?");
        let two = arrives(&mail, "inbox", 2, "Sam Okafor <sam@example.com>", "Friday", "", "Who drives?");
        mail.sort_new(&look, &|_| false).unwrap();
        let (from, _) = mail.place(&one, "later").unwrap();
        assert_eq!((from.as_str(), at(&mail, &one)["needsReply"].clone()), ("sam@example.com", json!(false)));
        mail.sort_read(&[(one.clone(), Ok(r#"{"why":"","group":"reply","asks_me":true}"#.into()))]);
        assert_eq!(at(&mail, &one)["sorted"]["by"], "you");
        assert!(mail.place(&one, "bin").is_err());
        mail.forget_places();
        assert_eq!(at(&mail, &two).get("sorted"), None);
        assert_eq!(at(&mail, &two)["needsReply"], false);
        assert_eq!(at(&mail, &one)["sorted"]["group"], "later");
    }

    #[test]
    fn what_was_answered_from_another_program_needs_no_answer() {
        let (mail, _dir) = mail();
        let asks = arrives(&mail, "inbox", 1, "Sam Okafor <sam@example.com>", "Tuesday", "", "Who drives?");
        arrives(&mail, "sent", 9, "Ana <ana@example.com>", "Re: Tuesday", "In-Reply-To: <m1@x>\r\n", "Kay does.");
        mail.sort_new(&look, &|_| false).unwrap();
        assert_eq!(at(&mail, &asks)["sorted"]["group"], "later");
        // Nor does one that was waiting when the answer went out.
        let next = arrives(&mail, "inbox", 2, "Sam Okafor <sam@example.com>", "Friday", "", "Who drives?");
        mail.sort_new(&look, &|_| false).unwrap();
        assert_eq!(at(&mail, &next)["needsReply"], true);
        arrives(&mail, "sent", 10, "Ana <ana@example.com>", "Re: Friday", "In-Reply-To: <m2@x>\r\n", "Mei does.");
        mail.sort_new(&look, &|_| false).unwrap();
        assert_eq!(at(&mail, &next)["needsReply"], false);
    }
}
