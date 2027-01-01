//! How often a check speaks about one file. Each time something else may be wrong, and a small model goes on writing the
//! whole file again: one floor plan was written eleven times in ten minutes, and the rest of what was asked never came.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

/// The times a check says what is wrong in one file before it leaves it at that.
const TIMES: u8 = 2;

/// The files a check found something in since the person's message, by chat.
#[derive(Debug, Default)]
pub struct Again(Mutex<HashMap<String, HashMap<String, u8>>>);

impl Again {
    /// The person wrote again: everything may be looked at afresh.
    pub fn start(&self, conversation: &str) {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).remove(conversation);
    }

    /// What to say after a change of `path`, when the checks say `wrong` of it ("" when the change brought nothing wrong).
    /// `clean` looks at the whole file, for what was wrong in it before and still is.
    pub fn say(&self, conversation: &str, path: &str, wrong: String, clean: impl Fn() -> bool) -> String {
        let mut all = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let files = all.entry(conversation.to_owned()).or_default();
        if wrong.is_empty() {
            return if files.contains_key(path) && clean() {
                files.remove(path);
                "\n\nCheck (Mobius looked at the result): it is right now. Don't write it again; go on with what else was asked.".to_owned()
            } else {
                wrong
            };
        }
        let times = files.entry(path.to_owned()).or_default();
        *times = times.saturating_add(1);
        if *times <= TIMES {
            return wrong;
        }
        let first = wrong.lines().find_map(|l| l.strip_prefix("- ")).unwrap_or("it can't be opened as it is.");
        format!("\n\nCheck (Mobius looked at the result): not all of it is right yet: {first} You have tried {times} times, so leave this file as it is now. Do what else was asked, then tell the person in one sentence what is still not right in it.")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_check_speaks_twice_of_a_file_and_then_sends_the_model_on() {
        let again = Again::default();
        let wrong = || "\n\nCheck: 1 thing wrong:\n- The bed stands in a wall.".to_owned();
        assert_eq!(again.say("c", "rooms/A/B.json", String::new(), || true), "");
        assert_eq!(again.say("c", "rooms/A/B.json", wrong(), || true), wrong());
        assert_eq!(again.say("c", "rooms/A/B.json", wrong(), || true), wrong());
        let third = again.say("c", "rooms/A/B.json", wrong(), || true);
        assert!(third.contains("The bed stands in a wall. You have tried 3 times, so leave this file"), "{third}");
        // What an earlier change left wrong is not called right by one that says nothing new.
        assert_eq!(again.say("c", "rooms/A/B.json", String::new(), || false), "");
        // Another file, another chat, and the person's next message each begin afresh.
        assert_eq!(again.say("c", "rooms/A/C.json", wrong(), || true), wrong());
        assert_eq!(again.say("d", "rooms/A/B.json", wrong(), || true), wrong());
        assert!(again.say("c", "rooms/A/B.json", String::new(), || true).contains("it is right now"));
        assert_eq!(again.say("c", "rooms/A/B.json", String::new(), || true), "");
        again.say("c", "rooms/A/B.json", wrong(), || true);
        again.start("c");
        assert_eq!(again.say("c", "rooms/A/B.json", String::new(), || true), "");
    }
}
