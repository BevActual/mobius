//! A card Mobius makes for the person (docs/design/made-for-you.md): a title, rows that open the real thing, one live
//! part from an app, and buttons for the next step. Mobius fills in a form; the window draws it, always the same way
//! (common/made/). It goes under Mobius's answer, or in the one spot the Desk keeps for it until the person keeps it.
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::PathBuf, sync::Mutex};

pub const CARD: &str = "show.card";

const MOST_ROWS: usize = 6;
const MOST_BUTTONS: usize = 3;
/// What a card in the Desk's spot takes at most, all spaces together.
const MOST_KEPT: usize = 200;

pub fn is_made_tool(name: &str) -> bool {
    name == CARD
}

pub fn tool_descriptions() -> Vec<Value> {
    let parts: Vec<String> = parts().map(|(id, takes)| format!("{id} ({})", match takes { mobius_apps::Takes::List => "of: the list's name", mobius_apps::Takes::Day => "of: \"today\" or a day" })).collect();
    let ids: Vec<String> = self::parts().map(|(id, _)| id).collect();
    let open = "Where you found it, which it opens: a file's path in the workspace, mail/<message id>, calendar/<event id>, or tasks/<list>/<the task's words>.";
    vec![json!({ "name": CARD, "capability": "show.card",
        "description": format!("Give the person a small card they can use, made of their own things: rows that open the real thing, a live part from an app, and buttons for the next step. Use it when an answer is several of their things (what is left before a day, who owes a reply, what to do next), or when they ask for something to keep an eye on. Not for one fact, or for plain talk. Look the things up with their apps' tools first: every row opens the thing it came from, and a card with a made-up row is refused. It changes nothing. on \"answer\" puts it under this reply; on \"desk\" puts it on their Desk, where it stays current and they can keep it. After it, say in one or two sentences what matters, and do not repeat the rows. Live parts: {}.", parts.join(", ")),
        "input_schema": { "type": "object", "properties": {
            "title": { "type": "string", "description": "What it is, in a few words: Before Thursday's crash test." },
            "on": { "type": "string", "enum": ["answer", "desk"], "description": "desk only when they ask for it on their Desk, or to keep an eye on something." },
            "rows": { "type": "array", "description": format!("Up to {MOST_ROWS} things, the most pressing first."), "items": { "type": "object", "properties": {
                "text": { "type": "string", "description": "The thing's name, short." },
                "note": { "type": "string", "description": "What matters about it, in a few words: Booked. Needs a yes." },
                "open": { "type": "string", "description": open },
                "done": { "type": "boolean", "description": "Only for a new thing to tick off that is in no app, in place of open: whether it is done." } }, "required": ["text"] } },
            "shows": { "type": "object", "description": "A live part from an app, in place of rows about the same things.", "properties": {
                "from": { "type": "string", "enum": ids }, "of": { "type": "string" } }, "required": ["from", "of"] },
            "until": { "type": "string", "description": "A day being counted down to, as YYYY-MM-DD." },
            "note": { "type": "string", "description": "One line under the rows, when something needs saying about all of them." },
            "buttons": { "type": "array", "description": format!("Up to {MOST_BUTTONS} next steps, the likeliest first."), "items": { "type": "object", "properties": {
                "label": { "type": "string", "description": "What the person would say to you: Call Sam. Read the reply to Priya. Pressing it says exactly this to you." },
                "open": { "type": "string", "description": "Only for a button that opens something in place of saying it." } }, "required": ["label"] } } },
            "required": ["title"] } })]
}

/// Every live part an app has, as Mobius asks for it.
fn parts() -> impl Iterator<Item = (String, mobius_apps::Takes)> {
    mobius_apps::cards().iter().flat_map(|c| c.shows.iter().map(move |s| (format!("{}/{}", c.id, s.id), s.takes)))
}

/// The live part `from` names, with the app it is of.
pub fn part(from: &str) -> Option<(&'static str, mobius_apps::Takes)> {
    let (app, id) = from.trim().split_once('/')?;
    let card = mobius_apps::card(app)?;
    Some((card.id.as_str(), card.shows.iter().find(|s| s.id == id)?.takes))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Card {
    #[serde(default)]
    pub title: String,
    #[serde(default, deserialize_with = "each", skip_serializing_if = "Vec::is_empty")]
    pub rows: Vec<Row>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shows: Option<Part>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, deserialize_with = "each", skip_serializing_if = "Vec::is_empty")]
    pub buttons: Vec<Button>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Row {
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub open: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub done: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Part {
    pub from: String,
    pub of: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Button {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub open: Option<String>,
}

/// A small model may give the words alone where an object goes.
trait FromWords: Sized {
    fn of(words: String) -> Self;
}
impl FromWords for Row {
    fn of(text: String) -> Row { Row { text, note: None, open: None, done: None } }
}
impl FromWords for Button {
    fn of(label: String) -> Button { Button { label, open: None } }
}

fn each<'de, D: Deserializer<'de>, T: FromWords + Deserialize<'de>>(from: D) -> Result<Vec<T>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum One<T> { Words(String), Whole(T) }
    Ok(Option::<Vec<One<T>>>::deserialize(from)?.unwrap_or_default().into_iter().map(|one| match one { One::Words(words) => T::of(words), One::Whole(whole) => whole }).collect())
}

/// One line of plain words, cut at `most` characters.
fn line(words: &str, most: usize) -> String {
    words.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(most).collect()
}

fn maybe(words: &Option<String>, most: usize) -> Option<String> {
    words.as_deref().map(|w| line(w, most)).filter(|w| !w.is_empty())
}

/// What to do about a row that names nothing real.
pub const LOOK: &str = "Look it up first (tasks.list, calendar.list, mail.search, files.search), then say in `open` where it is.";

/// The card a call asks for, tidied, or what is wrong with it. What it opens is looked at by the caller.
pub fn read(args: &Value) -> Result<Card, String> {
    let card: Card = serde_json::from_value(args.clone()).map_err(|e| format!("The card doesn't read: {e}. rows are {{\"text\", \"note\", \"open\"}}, buttons are {{\"label\"}}."))?;
    let until = match maybe(&card.until, 40) {
        None => None,
        Some(day) => Some(crate::assistant::show::day(&day).filter(|d| d != "today").ok_or("until must be a day written YYYY-MM-DD")?),
    };
    let card = Card {
        title: line(&card.title, 60),
        rows: card.rows.iter().map(|r| Row { text: line(&r.text, 80), note: maybe(&r.note, 60), open: maybe(&r.open, 400), done: r.done }).filter(|r| !r.text.is_empty()).collect(),
        shows: card.shows.map(|p| Part { from: line(&p.from, 60), of: line(&p.of, 120) }),
        until,
        note: maybe(&card.note, 200),
        buttons: card.buttons.iter().map(|b| Button { label: line(&b.label, 60), open: maybe(&b.open, 400) }).filter(|b| !b.label.is_empty()).collect(),
    };
    if card.title.is_empty() {
        return Err("Give the card a title: what it is, in a few words.".into());
    }
    if card.rows.is_empty() && card.shows.is_none() && card.buttons.is_empty() {
        return Err("The card is empty. Give it rows, a live part (shows) or buttons.".into());
    }
    if card.rows.len() > MOST_ROWS {
        return Err(format!("{} rows is too many to take in: give the {MOST_ROWS} that matter most, and say in your reply that there are more.", card.rows.len()));
    }
    if card.buttons.len() > MOST_BUTTONS {
        return Err(format!("Give at most {MOST_BUTTONS} buttons, the likeliest first."));
    }
    // What Mobius says about the person's things comes from the things: a row with nowhere to look is a guess.
    let guessed: Vec<String> = card.rows.iter().filter(|r| r.open.is_none() && r.done.is_none()).map(|r| format!("\"{}\"", r.text)).collect();
    if !guessed.is_empty() {
        return Err(format!("Nothing was shown: {} doesn't say where you found it. {LOOK} Leave out what you can't find.", guessed.join(", ")));
    }
    if let Some(p) = &card.shows && part(&p.from).is_none() {
        return Err(format!("There is no live part \"{}\". There is: {}.", p.from, parts().map(|(id, _)| id).collect::<Vec<_>>().join(", ")));
    }
    Ok(card)
}

/// A card in the Desk's spot, for a space or (no space) the Desk itself.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Kept {
    pub conversation: String,
    /// When it was made, which also says which one a press was for.
    pub at: i64,
    pub card: Card,
}

/// The card waiting in each space's spot: one a space, until the person keeps it, puts it away, or Mobius makes another.
pub struct Made {
    file: PathBuf,
    spots: Mutex<BTreeMap<String, Kept>>,
}

impl Made {
    pub fn open(file: PathBuf) -> Made {
        let spots = mobius_save::read_json(&file).unwrap_or_default();
        Made { file, spots: Mutex::new(spots) }
    }

    fn spots(&self) -> std::sync::MutexGuard<'_, BTreeMap<String, Kept>> {
        self.spots.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub fn list(&self) -> Value {
        Value::Array(self.spots().iter().map(|(space, k)| json!({ "space": space, "conversation": k.conversation, "at": k.at, "card": k.card })).collect())
    }

    pub fn put(&self, space: &str, kept: Kept) -> Result<(), String> {
        let mut spots = self.spots();
        if spots.len() >= MOST_KEPT && !spots.contains_key(space)
            && let Some(oldest) = spots.iter().min_by_key(|(_, k)| k.at).map(|(s, _)| s.clone())
        {
            spots.remove(&oldest);
        }
        spots.insert(space.to_owned(), kept);
        self.save(&spots)
    }

    /// Takes the card made `at` out of its spot; one made since stays.
    pub fn drop(&self, space: &str, at: i64) -> Result<bool, String> {
        let mut spots = self.spots();
        if spots.get(space).is_none_or(|k| k.at != at) {
            return Ok(false);
        }
        spots.remove(space);
        self.save(&spots).map(|()| true)
    }

    /// Puts back a card just taken out, when no other has come since.
    pub fn restore(&self, space: &str, kept: Kept) -> Result<bool, String> {
        if self.spots().contains_key(space) {
            return Ok(false);
        }
        self.put(space, kept).map(|()| true)
    }

    /// Ticks a row that is no task of its own, or takes the tick back.
    pub fn tick(&self, space: &str, at: i64, row: usize, done: bool) -> Result<bool, String> {
        let mut spots = self.spots();
        let Some(row) = spots.get_mut(space).filter(|k| k.at == at).and_then(|k| k.card.rows.get_mut(row)) else { return Ok(false) };
        row.done = Some(done);
        self.save(&spots).map(|()| true)
    }

    fn save(&self, spots: &BTreeMap<String, Kept>) -> Result<(), String> {
        mobius_save::json(&self.file, spots).map_err(|e| format!("The card could not be saved: {e}"))
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn a_card_is_tidied_and_says_what_is_wrong_with_it() {
        let card = read(&json!({ "title": "  Before   Thursday ", "on": "desk", "rows": [{ "text": "Sled hire", "open": "tasks/Launch/sled" }, { "text": "Build week", "note": "Priya needs a yes", "open": "", "done": false }, { "text": " " }], "buttons": ["Call Sam"] })).unwrap();
        assert_eq!(card.title, "Before Thursday");
        assert_eq!(card.rows.iter().map(|r| r.text.as_str()).collect::<Vec<_>>(), ["Sled hire", "Build week"]);
        assert_eq!((card.rows[1].open.as_deref(), card.buttons[0].label.as_str()), (None, "Call Sam"));
        for (wrong, says) in [
            (json!({ "rows": ["a"] }), "title"),
            (json!({ "title": "x" }), "empty"),
            (json!({ "title": "x", "rows": ["1", "2", "3", "4", "5", "6", "7"] }), "too many"),
            (json!({ "title": "x", "rows": ["Checklist", { "text": "Van", "note": "In progress" }] }), "\"Checklist\", \"Van\" doesn't say where"),
            (json!({ "title": "x", "rows": ["1"], "until": "Thursday" }), "YYYY-MM-DD"),
            (json!({ "title": "x", "shows": { "from": "weather/now", "of": "today" } }), "no live part"),
            (json!({ "title": "x", "rows": "a, b" }), "doesn't read"),
        ] {
            let said = read(&wrong).unwrap_err();
            assert!(said.contains(says), "{wrong}: {said}");
        }
    }

    #[test]
    fn every_part_on_a_card_is_read_with_what_its_app_reads_with() {
        assert!(parts().count() > 0);
        for (id, takes) in parts() {
            let (app, found) = part(&id).unwrap();
            assert_eq!(found, takes);
            let card = mobius_apps::card(app).unwrap();
            for s in &card.shows {
                assert!(card.mobius.as_ref().is_some_and(|m| m.read.iter().any(|g| g.can == s.can)), "{id}: {} is not what {app} reads with, so its level would not cover it", s.can);
            }
        }
    }

    #[test]
    fn the_spot_holds_one_card_a_space_through_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("made.json");
        let one = |at| Kept { conversation: "main-1".into(), at, card: read(&json!({ "title": "A", "rows": [{ "text": "b", "done": false }] })).unwrap() };
        let made = Made::open(file.clone());
        made.put("", one(1)).unwrap();
        made.put("p1", one(2)).unwrap();
        made.put("", one(3)).unwrap();
        assert!(!made.drop("", 1).unwrap(), "a press on the one before does nothing to this one");
        assert!(made.tick("p1", 2, 0, true).unwrap() && !made.tick("p1", 2, 5, true).unwrap());
        let made = Made::open(file);
        let list = made.list();
        assert_eq!((list.as_array().unwrap().len(), &list[0]["at"], &list[1]["card"]["rows"][0]["done"]), (2, &json!(3), &json!(true)));
        assert!(!made.restore("", one(1)).unwrap() && made.drop("", 3).unwrap());
        assert!(made.restore("", one(3)).unwrap() && made.drop("", 3).unwrap());
        assert_eq!(made.list().as_array().unwrap().len(), 1);
    }
}
