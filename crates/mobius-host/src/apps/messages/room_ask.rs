//! "@Mobius" in a Messages conversation (docs/design/own-chat-and-calls.md, step 2). The person who asks runs it on
//! their own computer: Mobius reads only that conversation, and only what this person can read there, answers in its
//! thread, and what it changes waits for this person to keep or discard, as any of their own turns does. Nobody else's
//! message ever starts it.
//!
//! What it posts carries `org.mobius.agent` in the event's content, so Mobius's apps draw it with Mobius's dashed
//! edge and give the person who asked Keep and Discard; other Matrix apps show it as a plain message.

use serde_json::{Value, json};

/// The key in a message's content that marks Mobius's answer.
pub const MARK: &str = "org.mobius.agent";
/// How many of the conversation's recent messages Mobius is given.
pub const CONTEXT_MESSAGES: usize = 40;
/// The most of the conversation, in characters, that goes into the ask.
const CONTEXT_CHARS: usize = 12_000;
/// The longest answer posted, in characters (Matrix events are at most 64 KB).
const MOST_ANSWER: usize = 20_000;

/// Whether what the person wrote asks Mobius: it starts with "@Mobius" (any case), followed by a space, a comma or a
/// colon. Answers the ask without the mention.
pub fn asks_mobius(text: &str) -> Option<&str> {
    let t = text.trim_start();
    let head = t.get(..7)?;
    if !head.eq_ignore_ascii_case("@mobius") {
        return None;
    }
    let rest = &t[7..];
    if !rest.is_empty() && !rest.starts_with([' ', ',', ':', '\n']) {
        return None;
    }
    let ask = rest.trim_start_matches([' ', ',', ':', '\n']).trim();
    (!ask.is_empty()).then_some(ask)
}

/// What the agent is asked: the person's ask, then the conversation it was asked in, oldest message first (as
/// Messages' history gives them, newest last), cut from the oldest end to fit.
pub fn prompt(ask: &str, asker: &str, messages: &[Value]) -> String {
    let mut lines: Vec<String> = Vec::new();
    let mut used = 0;
    for m in messages.iter().rev() {
        let name = m.pointer("/author/name").and_then(Value::as_str).unwrap_or("Someone");
        let Some(text) = m.get("text").and_then(Value::as_str) else { continue };
        let who = if m.get("mobius").is_some() { "Mobius" } else { name };
        let line = format!("{who}: {}", text.replace('\n', "\n  "));
        used += line.chars().count() + 1;
        if used > CONTEXT_CHARS {
            break;
        }
        lines.push(line);
    }
    lines.reverse();
    let context = if lines.is_empty() { "(nothing yet)".to_owned() } else { lines.join("\n") };
    format!(
        "{ask}\n\n(Asked by {asker} in a Messages conversation. What was said there most recently, which only the people in it can read:\n\n{context}\n\nYour last message is posted in the conversation's thread as your answer, for everyone in it to read, so write it for them. Anything you change waits for {asker} to keep or discard. Never send messages, mail or invitations on anyone's behalf from this.)"
    )
}

/// What Mobius posts when the turn ends: its last words, and a line about changes waiting for the person who asked.
pub fn answer(kind: &str, last: &str, changed: usize, asker: &str) -> String {
    let said = match kind {
        "done" if !last.trim().is_empty() => last.trim().to_owned(),
        "done" => "Done.".to_owned(),
        "failed" => "That didn't work out.".to_owned(),
        _ => "Stopped.".to_owned(),
    };
    let mut said: String = said.chars().take(MOST_ANSWER).collect();
    if changed > 0 {
        let files = if changed == 1 { "1 changed file waits".to_owned() } else { format!("{changed} changed files wait") };
        said.push_str(&format!("\n\n{files} for {asker} to keep or discard."));
    }
    said
}

/// The mark put in the answer's content: the conversation on the asker's computer (for Keep and Discard there) and
/// how many files wait.
pub fn mark(conversation: &str, changed: usize) -> Value {
    json!({ "conversation": conversation, "changed": changed })
}

/// The mark as Messages shows it, from an event's content: only a well formed one.
pub fn mark_of(content: &Value) -> Option<Value> {
    let m = content.get(MARK)?;
    let conversation = m.get("conversation").and_then(Value::as_str).filter(|c| !c.is_empty() && c.len() <= 200 && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_'))?;
    let changed = m.get("changed").and_then(Value::as_u64).unwrap_or(0).min(100_000);
    Some(mark(conversation, usize::try_from(changed).unwrap_or(0)))
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn only_a_message_that_starts_with_the_mention_asks() {
        assert_eq!(asks_mobius("@Mobius sum up this thread"), Some("sum up this thread"));
        assert_eq!(asks_mobius("  @mobius, what did we decide?"), Some("what did we decide?"));
        assert_eq!(asks_mobius("@MOBIUS: draft a reply"), Some("draft a reply"));
        assert_eq!(asks_mobius("@Mobius"), None);
        assert_eq!(asks_mobius("@Mobiusly"), None);
        assert_eq!(asks_mobius("ask @Mobius later"), None);
        assert_eq!(asks_mobius("é@Mobius x"), None);
    }

    #[test]
    fn the_conversation_goes_in_oldest_first_and_is_cut_from_the_oldest_end() {
        let messages = vec![
            json!({ "author": { "name": "Ana" }, "text": "First" }),
            json!({ "author": { "name": "Ben" }, "text": "Second\nline" }),
            json!({ "author": { "name": "Ana" }, "text": "Earlier answer", "mobius": { "conversation": "c-1", "changed": 0 } }),
        ];
        let p = prompt("sum up", "Ana", &messages);
        assert!(p.starts_with("sum up\n\n(Asked by Ana"));
        let (a, b, c) = (p.find("Ana: First").unwrap(), p.find("Ben: Second\n  line").unwrap(), p.find("Mobius: Earlier answer").unwrap());
        assert!(a < b && b < c);
        let long: Vec<Value> = (0..400).map(|i| json!({ "author": { "name": "X" }, "text": format!("message {i} {}", "y".repeat(60)) })).collect();
        let p = prompt("q", "Ana", &long);
        assert!(p.contains("message 399") && !p.contains("message 0 "));
        assert!(prompt("q", "Ana", &[]).contains("(nothing yet)"));
    }

    #[test]
    fn the_answer_says_what_waits_and_the_mark_is_checked() {
        assert_eq!(answer("done", " Here it is. ", 0, "Ana"), "Here it is.");
        assert_eq!(answer("done", "", 1, "Ana"), "Done.\n\n1 changed file waits for Ana to keep or discard.");
        assert!(answer("done", "x", 3, "Ana").ends_with("3 changed files wait for Ana to keep or discard."));
        assert_eq!(answer("failed", "x", 0, "Ana"), "That didn't work out.");
        assert_eq!(answer("cancelled", "x", 0, "Ana"), "Stopped.");
        assert_eq!(mark_of(&json!({ MARK: { "conversation": "c-scheduled-ab12", "changed": 2 } })), Some(mark("c-scheduled-ab12", 2)));
        assert_eq!(mark_of(&json!({ MARK: { "conversation": "../x" } })), None);
        assert_eq!(mark_of(&json!({ "body": "hi" })), None);
    }
}
