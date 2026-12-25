//! Whether the last thing Mobius did in another program is known to have worked. A step's own result says what
//! changed in the window (mobius-host's computer.rs). When the last step changed nothing, or was not done, and the
//! model never looked again before ending its turn, its "Done" is a guess: the engine asks it once to look first.
//!
//! Nothing is asked when the window answered the step, or when the answer itself says it did not work. So most jobs
//! cost nothing more, and only a doubtful one costs a look.

use crate::message::Message;

/// Steps that change something in another program. A scroll changes nothing the person asked for.
const ACTS: [&str; 7] = ["computer.click", "computer.click_at", "computer.type", "computer.keys", "computer.steps", "computer.play", "computer.commit"];
const LOOKS: [&str; 4] = ["computer.read", "computer.look", "computer.front", "computer.windows"];

/// What a step's result says when the window did not change, and when a step of several was not done: mobius-host's
/// computer.rs writes them.
pub const UNCHANGED: &str = "Nothing in the window changed";
pub const NOT_DONE: &str = "Not done: ";
/// The result of a step the person said no to: not doing it is what they wanted.
pub(crate) const DECLINED: &str = "the user declined this action";

/// Words in an answer that already say it did not work, or may not have.
const OWNS_UP: [&str; 22] = [
    "couldn't", "could not", "can't", "cannot", "wasn't able", "was not able", "unable", "didn't", "did not", "doesn't", "does not", "not sure", "not certain", "isn't", "is not", "wasn't", "won't", "failed", "nothing changed", "nothing happened", "not done", "stopped",
];

/// The last step in another program is in doubt, nothing was looked at since, and the last answer does not say so.
pub fn ends_in_doubt(since: &[Message]) -> bool {
    let Some(Message::Assistant { text, .. }) = since.last() else { return false };
    let said = text.replace('’', "'").to_lowercase();
    // A question to the person waits for them: they are about to say more.
    if said.trim_end().ends_with('?') || OWNS_UP.iter().any(|w| said.contains(w)) {
        return false;
    }
    let mut doubt = false;
    for message in since {
        let Message::Tool { name, content, is_error, .. } = message else { continue };
        if ACTS.contains(&name.as_str()) {
            doubt = !content.contains(DECLINED) && (*is_error || content.lines().any(in_doubt));
        } else if LOOKS.contains(&name.as_str()) && !is_error {
            doubt = false;
        }
    }
    doubt
}

/// A line of a step's result, numbered when it was one of several.
fn in_doubt(line: &str) -> bool {
    let line = line.trim_start().trim_start_matches(|c: char| c.is_ascii_digit()).trim_start_matches(". ");
    line.starts_with(NOT_DONE) || (line.contains(UNCHANGED) && !line.starts_with("Scrolled"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tool(name: &str, content: &str, is_error: bool) -> Message {
        Message::Tool { call_id: "c".into(), name: name.into(), content: content.into(), is_error }
    }
    fn said(text: &str) -> Message {
        Message::Assistant { text: text.into(), tool_calls: vec![] }
    }

    const STILL: &str = "Clicked button \"Save\" in excel. Nothing in the window changed within 0.7 seconds (if the program is slow, read it again).";
    const MOVED: &str = "Clicked button \"Save\" in excel.\nNow shown: text \"Saved\"";

    #[test]
    fn a_done_after_a_step_that_changed_nothing_is_in_doubt() {
        assert!(ends_in_doubt(&[tool("computer.click", STILL, false), said("Done, it's saved.")]));
        assert!(ends_in_doubt(&[tool("computer.click", "There is no control called Save.", true), said("Saved.")]));
        assert!(ends_in_doubt(&[tool("computer.commit", STILL, false), said("Sent.")]));
        let steps = "1. Typed 4 characters in edit \"Amount\" in excel.\nNow shown: 42.50\n2. Not done: button \"Next\" is disabled.\nSteps 3 to 4 were not done.";
        assert!(ends_in_doubt(&[tool("computer.steps", steps, false), said("All filled in.")]));
        // A look before the step does not count for it.
        assert!(ends_in_doubt(&[tool("computer.read", "…", false), tool("computer.click", STILL, false), said("Done.")]));
    }

    #[test]
    fn a_step_the_window_answered_a_look_since_or_an_honest_answer_is_not() {
        assert!(!ends_in_doubt(&[tool("computer.click", MOVED, false), said("Done, it's saved.")]));
        assert!(!ends_in_doubt(&[tool("computer.click", STILL, false), tool("computer.look", "…", false), said("Done.")]));
        assert!(!ends_in_doubt(&[tool("computer.click", STILL, false), tool("computer.click", MOVED, false), said("Done.")]));
        assert!(!ends_in_doubt(&[tool("computer.click", STILL, false), said("I pressed Save, but I’m not sure it worked.")]));
        assert!(!ends_in_doubt(&[tool("computer.click", STILL, false), said("Which of the two do you mean?")]));
        assert!(!ends_in_doubt(&[tool("computer.scroll", STILL, false), said("That's the end of the page.")]));
        assert!(!ends_in_doubt(&[tool("computer.steps", "1. Scrolled 6 lines over list in excel. Nothing in the window changed within 0.7 seconds.", false), said("That's all of them.")]));
        assert!(!ends_in_doubt(&[tool("notes.search", STILL, false), said("Done.")]));
        assert!(!ends_in_doubt(&[said("Hello.")]));
        assert!(!ends_in_doubt(&[tool("computer.commit", DECLINED, true), said("OK, I left it unsent.")]));
        // A look that failed showed nothing.
        assert!(ends_in_doubt(&[tool("computer.click", STILL, false), tool("computer.read", "gone", true), said("Done.")]));
    }
}
