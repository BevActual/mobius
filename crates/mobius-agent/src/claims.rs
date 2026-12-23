//! Whether an answer says something was made or changed in the person's things. A small model sometimes ends a turn
//! with "I've created the note" and never called the tool that creates it; the engine then asks it once more.
//!
//! It is careful to stay quiet: the answer must say that Mobius itself did it ("I've added …", or "Done. Added …" at
//! the start), in a sentence about a thing the apps keep (a note, a task, the calendar). Text Mobius writes in the
//! conversation itself ("I've written a poem for you") is not a claim. English only.

const DID: [&str; 22] = [
    "added", "created", "saved", "made", "moved", "renamed", "deleted", "removed", "updated", "changed", "scheduled", "booked", "sent", "put", "marked", "wrote", "written", "copied", "filed", "set", "archived", "replaced",
];

/// Words that may stand between "I've" and what was done.
const BETWEEN: [&str; 6] = ["now", "just", "also", "successfully", "then", "have"];

const THINGS: [&str; 44] = [
    "note", "notes", "notebook", "task", "tasks", "to-do", "todo", "reminder", "reminders", "event", "events", "meeting", "appointment", "calendar", "file", "files", "folder", "folders", "document", "documents", "doc", "docs", "sheet", "sheets", "spreadsheet", "cell",
    "cells", "slide", "slides", "presentation", "deck", "email", "emails", "message", "photo", "photos", "album", "contact", "contacts", "playlist", "inbox", "bookmark", "page", "board",
];

/// Openers before a bare "Added …".
const OPENERS: [&str; 6] = ["done", "all done", "all set", "ok", "okay", "sure"];

/// Words that place it before this turn, or say it was not done: the sentence may well be true.
const NOT_NOW: [&str; 10] = ["already", "earlier", "previously", "before", "yesterday", "last", "no", "not", "nothing", "none"];

/// The person's own message asks about something, or only thanks: an answer to it may tell of work done earlier.
pub fn asks_for_nothing_new(said: &str) -> bool {
    let words = words_of(said);
    let Some(first) = words.first().map(String::as_str) else { return true };
    if matches!(first, "thanks" | "thank" | "thx" | "cheers") {
        return true;
    }
    // "Can you add a task?" asks for something to be done; "Did you add it?" does not.
    said.trim_end().ends_with('?') && !matches!(first, "can" | "could" | "would" | "will" | "please") && !words.iter().any(|w| w == "please")
}

/// Whether `answer` says that Mobius just made or changed something the apps keep.
pub fn says_it_changed_something(answer: &str) -> bool {
    let plain = without_quotes(answer);
    let mut opening = true;
    for sentence in plain.split(['.', '!', '?', '\n', ':', ';']) {
        let words = words_of(sentence);
        if words.is_empty() {
            continue;
        }
        let bare = opening && DID.contains(&words[0].as_str());
        opening = opening && OPENERS.contains(&words.join(" ").as_str());
        if (bare || i_did(&words)) && words.iter().any(|w| THINGS.contains(&w.as_str())) && !words.iter().any(|w| NOT_NOW.contains(&w.as_str())) {
            return true;
        }
    }
    false
}

/// "I've added", "I have also created", "I just moved", and "I've read it and added".
fn i_did(words: &[String]) -> bool {
    words.iter().enumerate().any(|(i, w)| {
        if w != "i've" && w != "i" {
            return false;
        }
        // "if I moved", "when I added": not said as done.
        if i > 0 && matches!(words[i - 1].as_str(), "if" | "when" | "once" | "after" | "unless" | "until" | "should" | "could" | "can" | "have" | "had") {
            return false;
        }
        let mut rest = words[i + 1..].iter().skip_while(|w| BETWEEN.contains(&w.as_str()));
        rest.next().is_some_and(|w| DID.contains(&w.as_str())) || (w == "i've" && words[i + 1..].windows(2).any(|p| p[0] == "and" && DID.contains(&p[1].as_str())))
    })
}

fn words_of(text: &str) -> Vec<String> {
    text.replace('’', "'").to_lowercase().split(|c: char| !(c.is_alphanumeric() || c == '\'' || c == '-')).map(|w| w.trim_matches(['\'', '-']).to_owned()).filter(|w| !w.is_empty()).collect()
}

/// The text without what stands in double quotes, in code, or on a line quoted with `>`: someone else's words.
fn without_quotes(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for line in text.lines().filter(|l| !l.trim_start().starts_with('>')) {
        let mut inside = false;
        for c in line.chars() {
            match c {
                '"' | '`' => inside = !inside,
                '“' => inside = true,
                '”' => inside = false,
                c if !inside => out.push(c),
                _ => {}
            }
        }
        out.push('\n');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_that_says_mobius_changed_something_is_told_apart() {
        for yes in [
            "I've created a note called \"Q3 summary\" with 3 bullet points.",
            "I've created the summary note. Here it is:\n\n- Revenue grew 18%",
            "I’ve added the task to your Inbox.",
            "I have now also moved the files into Trips.",
            "I've read the review and created a new note with the main points.",
            "Done! Added the offsite to your calendar.",
            "Created a note called Q3 summary:\n- Revenue grew 18%",
            "The review is short. I just saved it as a document.",
        ] {
            assert!(says_it_changed_something(yes), "{yes}");
        }
        for no in [
            "I've written a poem for you:\n\nRoses are red",
            "I've made a packing list for you below.",
            "The meeting was moved to Tuesday.",
            "Priya wrote: \"I've added the file to the folder.\"",
            "> I've added the file to the folder.",
            "I haven't created the note yet. Shall I?",
            "I can add a task for that. Once I've added it to your calendar, you will see it.",
            "What changed in 0.1.44:\n- Added a new page to Settings",
            "I already added that task earlier.",
            "I've looked through the notes and changed nothing.",
            "You have 3 tasks due today.",
            "",
        ] {
            assert!(!says_it_changed_something(no), "{no}");
        }
    }

    #[test]
    fn a_question_about_earlier_work_or_a_thank_you_asks_for_nothing_new() {
        for yes in ["Did you add the task?", "what did you change?", "Thanks!", "thank you so much"] {
            assert!(asks_for_nothing_new(yes), "{yes}");
        }
        for no in ["Can you add a task?", "Summarise the review into a new note", "yes", "Add milk to my list, ok?  please?"] {
            assert!(!asks_for_nothing_new(no), "{no}");
        }
    }
}
