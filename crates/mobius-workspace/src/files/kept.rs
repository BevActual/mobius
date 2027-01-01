//! What a write leaves of the file that was there, and what is said or refused when a lot of it goes.

use serde_json::{Value, json};

/// Whether `new` is `old` with a few lines changed, not a new text: at least two in three of its lines are still there
/// word for word. Someone who asked for a rewrite need not hear which lines went.
pub(super) fn mostly_kept(old: &str, new: &str) -> bool {
    let there: std::collections::HashSet<&str> = new.lines().map(str::trim).collect();
    let lines: Vec<&str> = old.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    !lines.is_empty() && lines.iter().filter(|l| there.contains(*l)).count() * 3 >= lines.len() * 2
}

/// Why a write over a file that is there is not done at once: what comes in its place is less than half as long and most
/// of its lines would go. A small model wrote three tasks over the note that held a flat's measurements. A rewrite the
/// person asked for is taken with `replace`; as it is short, sending it again costs little.
pub(super) fn would_gut(path: &str, old: &str, new: &str) -> Option<String> {
    let lines: Vec<&str> = old.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let there: std::collections::HashSet<&str> = new.lines().map(str::trim).collect();
    let gone: Vec<&str> = lines.iter().copied().filter(|l| !there.contains(l)).collect();
    if lines.len() < 4 || new.len() * 2 >= old.len() || gone.len() * 2 <= lines.len() {
        return None;
    }
    let first = gone.iter().take(3).map(|l| format!("\"{}\"", l.chars().take(60).collect::<String>())).collect::<Vec<_>>().join(", ");
    Some(format!("Nothing was written: {path} is there already, and {} of its {} lines would go ({first}). If what you write is something new, give it another name; to change a part, use files.edit. Only if the person asked for this file to be replaced or cut down, send the same call with \"replace\": true.", gone.len(), lines.len()))
}

/// Adds to a tool's answer the lines this change took out, if any, and what to do about them.
pub(super) fn say_gone(answer: &mut Value, old: &str, new: &str) {
    let gone = lines_gone(old, new);
    if !gone.is_empty() {
        answer["gone"] = json!(gone);
        answer["why_gone"] = json!("these lines were taken out and nothing like them put in; if the person did not ask for that, put them back now");
    }
}

/// The lines of `old` that `new` holds nothing of, not one word: "- Bread" when it becomes "- Oat milk", which a model
/// does when it means to add a line. Not when `new` is empty: that takes them out on purpose. At most five.
fn lines_gone(old: &str, new: &str) -> Vec<String> {
    let words = |t: &str| t.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| w.chars().count() > 2).map(str::to_owned).collect::<Vec<_>>();
    let there = words(new);
    if there.is_empty() {
        return Vec::new();
    }
    old.lines()
        .filter(|line| {
            let line = words(line);
            !line.is_empty() && !line.iter().any(|w| there.contains(w))
        })
        .take(5)
        .map(|line| line.trim().chars().take(140).collect())
        .collect()
}
