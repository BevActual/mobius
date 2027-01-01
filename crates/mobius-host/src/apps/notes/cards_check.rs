//! Looks over a deck of flashcards (docs/agent/cards.md): cards the app would leave out, blanks that don't read as
//! one, and the same question asked twice. How the file is read is in apps/desktop/src/apps/notes/cards/cards-format.ts.

use crate::apps::{Changed, looked::{self, Found, list, quoted, words}};
use serde_json::Value;
use std::collections::HashMap;

pub fn after_change(c: &Changed) -> Option<String> {
    // The reviews are the person's own learning; Mobius is told never to change them.
    if !c.path.ends_with(".json") {
        return None;
    }
    let files = c.root.join(format!("{} files", c.path.trim_end_matches(".json")));
    looked::json(c, "a deck", |deck| look(deck, &|name| files.join(name).is_file()))
}

/// The numbers of the blanks in a front, and how many start like one and are none.
fn blanks(front: &str) -> (Vec<u32>, usize) {
    let (mut good, mut bad, mut rest) = (Vec::new(), 0, front);
    while let Some(i) = rest.find("{{c") {
        rest = &rest[i + 3..];
        let number: String = rest.chars().take_while(char::is_ascii_digit).collect();
        let inside = rest[number.len()..].strip_prefix("::").and_then(|r| r.split_once("}}")).filter(|(words, _)| !words.is_empty() && !words.contains("{{c"));
        match (number.parse::<u32>(), inside) {
            (Ok(k), Some((_, after))) if k > 0 => {
                good.push(k);
                rest = after;
            }
            _ => bad += 1,
        }
    }
    (good, bad)
}

fn look(deck: &Value, exists: &dyn Fn(&str) -> bool) -> Found {
    let mut f = Found::default();
    if !deck["cards"].is_array() {
        f.wrong("There is no cards list, so the deck is empty.");
        return f;
    }
    looked::ids(deck, &[("cards", "card")], &mut f);
    let mut fronts: HashMap<String, &str> = HashMap::new();
    for card in list(deck, "cards") {
        let (id, front, back) = (words(card, "id"), words(card, "front"), words(card, "back"));
        if id.contains(['.', ',']) {
            f.wrong(format!("The id {id} has a dot or a comma, so the card is left out. Use one like c{}.", list(deck, "cards").len() + 1));
        }
        if front.is_empty() {
            f.wrong(format!("Card {id} has no front, so it is never asked."));
            continue;
        }
        let (good, bad) = blanks(front);
        if bad > 0 {
            f.wrong(format!("Card {id}: a blank in {} is not closed or has no number. Write it as {{{{c1::words}}}}.", quoted(front)));
        } else if good.is_empty() && back.is_empty() {
            f.wrong(format!("Card {id} ({}) has no back and no blank, so it has no answer.", quoted(front)));
        }
        let key = front.to_lowercase();
        if let Some(other) = fronts.get(key.as_str()) {
            f.wrong(format!("Cards {other} and {id} have the same front, {}.", quoted(front)));
        } else {
            fronts.insert(key, id);
        }
        if let Some(p) = card["picture"].as_str().filter(|p| !p.is_empty() && !exists(p)) {
            f.wrong(format!("Card {id} shows {p}, which is not in the deck's files."));
        }
    }
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::example;
    use serde_json::json;

    #[test]
    fn what_the_guide_shows_passes() {
        assert_eq!(look(&example(include_str!("../../../../../docs/agent/cards.md")), &|_| true), Found::default());
    }

    #[test]
    fn cards_that_can_not_be_learned_are_told() {
        let deck = json!({ "cards": [
            { "id": "c1", "front": "Capital of Peru?", "back": "Lima" },
            { "id": "c2", "front": "capital of peru?", "back": "Lima" },
            { "id": "c3", "front": "The {{c1:heart}} pumps" },
            { "id": "c4", "front": "What is a cell?" },
            { "id": "c5", "front": "", "back": "x" },
            { "id": "c.6", "front": "{{c1::A}} and {{c2::B::hint}}" },
            { "id": "c7", "front": "Which bird?", "back": "A robin", "picture": "robin.jpg" },
        ] });
        let all = look(&deck, &|_| false).wrong.join("\n");
        for part in ["c1 and c2 have the same front", "c3: a blank", "c4 (\"What is a cell?\") has no back", "c5 has no front", "c.6 has a dot", "robin.jpg, which is not"] {
            assert!(all.contains(part), "{part}\n{all}");
        }
        assert_eq!(all.lines().count(), 6, "{all}");
    }
}
