//! Change it once: where the old date, price or name still is after the person changed it on a page, and each of those
//! places written when they keep it (crates/mobius-workspace/src/follow.rs does the finding). Only the window asks:
//! Mobius has no tool for it, and a note to someone is left as a draft.
use super::*;
use mobius_workspace::follow::linked;
use mobius_workspace::follow::second::{self, Going, Heard, Known};
use mobius_workspace::follow::{self, Everything, Letter, Writers};

/// How many sent messages are read for who was told the old one, and how far back.
const SENT_READ: usize = 80;
/// How many received messages Second look reads.
const HEARD_READ: usize = 80;
const SENT_DAYS: i64 = 60;
/// The kernel a document's notebooks are tried in, away from their own.
const REPEAT: &str = "repeat/try";

impl Bridge {
    pub(super) fn follow_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let result = match method {
            "find" => match (text(0), text(1), text(2)) {
                (Some(path), Some(before), Some(after)) => Ok(json!({ "ok": true, "changes": self.follow_find(path, before, after) })),
                _ => Err("a page, and what it said before and after, are needed".to_owned()),
            },
            // One place written. With the person's own words (Edit), those go in place of the ones offered. The answer
            // has what puts it back.
            "keep" => args.first().ok_or_else(|| "a place is needed".to_owned()).and_then(|target| {
                let target = match (text(1), text(2)) { (Some(old), Some(words)) => follow::with_words(target, old, words)?, _ => target.clone() };
                self.follow_write(&target)?;
                Ok(json!({ "ok": true, "undo": follow::reversed(&target) }))
            }),
            "undo" => args.first().ok_or_else(|| "a place is needed".to_owned()).and_then(|target| self.follow_write(target)).map(|()| json!({ "ok": true })),
            // The note to the people who still have the old one: a draft, never sent from here.
            "note" => args.first().ok_or_else(|| "a message is needed".to_owned()).and_then(|draft| self.mail.save_draft(draft, "you")).inspect(|_| (self.emit)("mobius:mail-changed", json!({ "by": "person" }))),
            // Second look: what does not add up in a message or document about to go out. Only reads.
            "look" => args.first().filter(|v| v.is_object()).ok_or_else(|| "a message or a document is needed".to_owned()).map(|going| json!({ "ok": true, "found": self.second_look(going) })),
            // Numbers in a document held against where they came from, and where one is as it is copied.
            "sources" => Ok(json!({ "ok": true, "held": args.first().and_then(Value::as_array).into_iter().flatten().take(500).map(|l| linked::held(&self.data_dir.join("workspace"), &self.sheets, &l["from"], l["text"].as_str().unwrap_or(""))).collect::<Vec<_>>() })),
            "source" => args.first().ok_or_else(|| "a number is needed".to_owned()).and_then(|a| linked::source(&self.sheets, a)).map(|from| json!({ "ok": true, "from": from })),
            // The document a message says is attached, put on the draft as a Word file. The person pressed Attach it.
            "attach" => match (text(0), text(1)) {
                (Some(draft), Some(path)) => self.docs.word_copy(path, None).and_then(|(name, bytes)| self.mail.attach(draft, &name, &bytes)),
                _ => Err("a draft and a document are needed".to_owned()),
            },
            // A document's folder that others can repeat: what goes in it, trying it in an empty folder, and saving it.
            "repeatPlan" | "repeatTry" | "repeatSave" => text(0).ok_or_else(|| "a document is needed".to_owned()).and_then(|path| self.repeat_call(method, path, args)),
            "repeatStop" => Ok(self.notebooks.stop(REPEAT)),
            _ => Err("unknown".to_owned()),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "message": message }))
    }

    fn repeat_call(&self, method: &str, path: &str, args: &[Value]) -> Result<Value, String> {
        let page = self.docs.read(path)?;
        let markdown = page["content"].as_str().unwrap_or_default();
        let made = crate::apps::docs::repeat::Repeat { workspace: self.data_dir.join("workspace"), sheets: &self.sheets, papers: &self.papers, kernels: &self.notebooks };
        match method {
            "repeatPlan" => made.plan(markdown).map(|mut plan| { plan["pdf"] = json!(self.dialogs.get().is_some()); plan }),
            "repeatTry" => made.check(markdown, REPEAT),
            _ => {
                let (word, bytes) = self.docs.word_copy(path, args.get(1).filter(|v| v.is_object()))?;
                let title = word.trim_end_matches(".docx").to_owned();
                let mut paper = vec![(word, bytes)];
                if let Some(pdf) = self.dialogs.get().and_then(|d| d.window_pdf()).filter(|b| b.starts_with(b"%PDF")) {
                    paper.push((format!("{title}.pdf"), pdf));
                }
                made.save(markdown, &title, paper, args.get(2).and_then(Value::as_str))
            }
        }
    }

    fn follow_find(&self, path: &str, before: &str, after: &str) -> Value {
        let today = chrono::Local::now().date_naive();
        // Nothing changed that can be followed: the mail and the files are not read at all.
        if follow::changes(path, before, after, today).is_empty() {
            return json!([]);
        }
        let letter = |v: &Value, to: Vec<String>, body: &str, day| Letter { id: v["id"].as_str().unwrap_or("").to_owned(), subject: v["subject"].as_str().unwrap_or("").to_owned(), to, body: body.to_owned(), day };
        let drafts: Vec<Letter> = self.mail.drafts().as_array().into_iter().flatten().map(|d| letter(d, Vec::new(), d["body"].as_str().unwrap_or(""), None)).collect();
        let oldest = chrono::Utc::now().timestamp_millis() - SENT_DAYS * 86_400_000;
        let sent: Vec<Letter> = self
            .mail
            .list("sent", "all", "", SENT_READ)
            .as_array()
            .into_iter()
            .flatten()
            .filter(|m| m["dateMs"].as_i64().is_some_and(|d| d >= oldest))
            .filter_map(|m| {
                let read = self.mail.read(m["id"].as_str()?, false).ok()?;
                let to = m["to"].as_array()?.iter().filter_map(|p| p["email"].as_str().map(str::to_owned)).collect();
                Some(letter(m, to, read["text"].as_str()?, m["dateMs"].as_i64().and_then(follow::day_of)))
            })
            .collect();
        let workspace = self.data_dir.join("workspace");
        follow::find(&Everything { workspace: &workspace, calendar: &self.calendar, tasks: &self.tasks, sheets: &self.sheets, drafts: &drafts, sent: &sent, today }, path, before, after)
    }

    fn second_look(&self, going: &Value) -> Value {
        let text = |key: &str| going[key].as_str().unwrap_or("");
        let ask = Going { text: text("text"), subject: text("subject"), to: going["to"].as_array().into_iter().flatten().filter_map(|t| t.as_str().map(str::to_owned)).collect(), path: going["path"].as_str(), bare: going["bare"] == true };
        let mut kept = self.letters.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut had = std::mem::take(&mut *kept);
        let heard: Vec<Heard> = [("sent", SENT_READ), ("inbox", HEARD_READ)]
            .into_iter()
            .flat_map(|(mailbox, most)| self.mail.list(mailbox, "all", "", most).as_array().cloned().unwrap_or_default().into_iter().map(move |m| (mailbox == "sent", m)))
            .filter_map(|(sent, m)| {
                let id = m["id"].as_str()?;
                let body = had.remove(id).or_else(|| Some(self.mail.read(id, false).ok()?["text"].as_str()?.to_owned()))?;
                kept.insert(id.to_owned(), body.clone());
                let people: Vec<String> = [&m["to"], &m["cc"]].into_iter().filter_map(Value::as_array).flatten().filter_map(|p| p["email"].as_str().map(str::to_owned)).collect();
                // Sent: the one it goes to now, when they were on it.
                let who = if sent { m["to"].as_array()?.iter().find(|p| ask.to.iter().any(|t| p["email"].as_str().is_some_and(|e| e.eq_ignore_ascii_case(t)))).or(m["to"].get(0))? } else { &m["from"] };
                let words = |v: &Value| v.as_str().unwrap_or("").to_owned();
                Some(Heard { sent, name: words(&who["name"]), email: words(&who["email"]), people, subject: words(&m["subject"]), body, day: m["dateMs"].as_i64().and_then(follow::day_of) })
            })
            .collect();
        drop(kept);
        let mut found = second::look(&Known { workspace: &self.data_dir.join("workspace"), calendar: &self.calendar, heard: &heard, today: chrono::Local::now().date_naive() }, &ask);
        // Its numbers that are not what their sheet or notebook says now.
        if let Some(list) = found.as_array_mut() {
            list.extend(linked::moved(&self.data_dir.join("workspace"), &self.sheets, ask.text).into_iter().take(12));
        }
        // The papers a document cites: which are missing, and which were not looked up yet. Nothing is asked online here.
        if ask.path.is_some_and(|p| p.starts_with("docs/"))
            && let Some(list) = found.as_array_mut()
            && let Ok((missing, unseen)) = self.papers.to_look_up(ask.text, chrono::Local::now().date_naive())
        {
            let place = |key: &str| ask.text.lines().enumerate().find(|(_, l)| l.contains(&format!("@{key}"))).map_or((0, ""), |(n, l)| (n, l));
            for key in missing.iter().take(3) {
                let (line, text) = place(key);
                list.push(json!({ "kind": "missing", "words": key, "line": line, "text": text }));
            }
            if let Some(first) = unseen.first() {
                let (line, text) = place(first);
                list.push(json!({ "kind": "papers", "words": first, "ids": unseen, "line": line, "text": text }));
            }
        }
        found
    }

    fn follow_write(&self, target: &Value) -> Result<(), String> {
        // The app the place is in reads it again as it does for a change made in another program, so a page that is
        // open shows it.
        let by = "another app";
        if target["in"] == "draft" {
            let id = target["id"].as_str().ok_or("That draft is gone.")?;
            let drafts = self.mail.drafts();
            let mut draft = drafts.as_array().into_iter().flatten().find(|d| d["id"] == id).cloned().ok_or("That draft is gone.")?;
            let line = target["line"].as_u64().and_then(|n| usize::try_from(n).ok()).unwrap_or(0);
            draft["body"] = json!(follow::swap_line(draft["body"].as_str().unwrap_or(""), line, target["expect"].as_str().unwrap_or(""), target["changed"].as_str().unwrap_or(""))?);
            let whose = draft["by"].as_str().unwrap_or("you").to_owned();
            self.mail.save_draft(&draft, &whose)?;
            (self.emit)("mobius:mail-changed", json!({ "by": by }));
            return Ok(());
        }
        follow::apply(&Writers { docs: &self.docs, notes: &self.notes, slides: &self.slides, calendar: &self.calendar, tasks: &self.tasks, sheets: &self.sheets }, target)?;
        match target["in"].as_str() {
            Some("page") => (self.emit)(&format!("mobius:{}-changed", target["folder"].as_str().unwrap_or("docs")), json!({ "path": target["path"], "by": by })),
            Some("cell") => (self.emit)("mobius:sheets-changed", json!({ "workbook": target["workbook"], "by": by })),
            Some("task") => (self.emit)("mobius:tasks-changed", json!({ "list": target["list"], "by": by })),
            _ => (self.emit)("mobius:calendar-changed", json!({ "calendar": target["calendar"], "by": by })),
        }
        Ok(())
    }
}
