//! A card Mobius makes for the person (docs/design/made-for-you.md): a title, rows that open the real thing, one live
//! part from an app, and buttons for the next step. Mobius fills in a form; the window draws it, always the same way
//! (common/made/). It goes under Mobius's answer, or in the one spot the Desk keeps for it until the person keeps it.
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::PathBuf, sync::Mutex};

pub const CARD: &str = "show.card";

const MOST_ROWS: usize = 6;
const MOST_BUTTONS: usize = 3;
/// How many refused cards in a row end the trying.
const TRIES: u32 = 3;
const CHOICES: std::ops::RangeInclusive<usize> = 2..=4;
/// What a card in the Desk's spot takes at most, all spaces together.
const MOST_KEPT: usize = 200;

pub fn is_made_tool(name: &str) -> bool {
    name == CARD
}

pub fn tool_descriptions() -> Vec<Value> {
    let parts: Vec<String> = parts().map(|(id, takes)| format!("{id} ({})", match takes { mobius_apps::Takes::List => "of: the list's name", mobius_apps::Takes::Day => "of: \"today\" or a day", mobius_apps::Takes::Place => "of: its path" })).collect();
    let ids: Vec<String> = self::parts().map(|(id, _)| id).collect();
    let open = "Where you found it, which it opens: a file's path in the workspace, mail/<message id>, calendar/<event id>, or tasks/<list>/<the task's words>.";
    vec![json!({ "name": CARD, "capability": "show.card",
        "description": format!("Give the person a small card they can use, made of their own things: rows that open the real thing, a live part from an app, choices to pick one of, a what-if on their workbook, and buttons for the next step. Use it when an answer is several of their things (what is left before a day, who owes a reply, what to do next), when they have to choose between a few (choices: which van, which date, which name), when they ask what happens if a number in a workbook changes (what_if), or when they ask for something to keep an eye on. Not for one fact, or for plain talk. Look the things up with their apps' tools first: every row opens the thing it came from, and a card with a made-up row is refused. It changes nothing. It goes under your reply. Whatever they want on their Desk, or want you to keep an eye on, is a card from here with on: \"desk\", where it stays current and they can keep it; no other tool puts a thing there. After it, say in one or two sentences what matters, and do not repeat the rows. Live parts: {}.", parts.join(", ")),
        "input_schema": { "type": "object", "properties": {
            "title": { "type": "string", "description": "What it is, in a few words: Before Thursday's crash test." },
            "rows": { "type": "array", "description": format!("Up to {MOST_ROWS} things, the most pressing first."), "items": { "type": "object", "properties": {
                "text": { "type": "string", "description": "The thing's name, short." },
                "note": { "type": "string", "description": "What matters about it, in a few words: Booked. Needs a yes." },
                "open": { "type": "string", "description": open },
                "done": { "type": "boolean", "description": "Only for a new thing to tick off that is in no app, in place of open: whether it is done." } }, "required": ["text"] } },
            "shows": { "type": "object", "description": "A live part from an app, in place of rows about the same things.", "properties": {
                "from": { "type": "string", "enum": ids }, "of": { "type": "string" } }, "required": ["from", "of"] },
            "choices": { "type": "array", "description": "The two to four to pick from, side by side. They press one, and you are told which.", "items": { "type": "object", "properties": {
                "name": { "type": "string" },
                "price": { "type": "number", "description": "Its price as written where you found it, for one (one day, one seat). The card works out what it comes to and which is cheapest, so don't." },
                "once": { "type": "number", "description": "What is paid once on top, as written there." },
                "note": { "type": "string", "description": "What tells it apart, in a few words: Free that week. Brings it to you." },
                "open": { "type": "string", "description": format!("{open} Needed for one with a price.") } }, "required": ["name"] } },
            "count": { "type": "object", "description": "With prices for one of something: how many they need, which they can slide.", "properties": {
                "unit": { "type": "string", "description": "In the plural: days, people." }, "start": { "type": "integer" }, "to": { "type": "integer", "description": "The most that makes sense." } }, "required": ["unit", "start"] },
            "money": { "type": "string", "description": "The currency's sign, when it is not $." },
            "what_if": { "type": "object", "description": "One column of their workbook as bars they can drag, worked out again by its own formulas. Nothing in it changes until they press for it.", "properties": {
                "sheet": { "type": "string", "description": "Its path: sheets/<workbook>/<sheet>" },
                "values": { "type": "string", "description": "The heading of the column that shows as bars: Cost." },
                "change": { "type": "string", "description": "The heading of the typed column that dragging changes, when values are formulas: Unit price." },
                "limit": { "type": "string", "description": "What the total should stay under: the number they said, or the cell or the words beside it in the sheet: Budget." } }, "required": ["sheet", "values"] },
            "until": { "type": "string", "description": "The day, when they ask for a countdown or how long is left, as YYYY-MM-DD. The card counts the days, so it needs no row for that day." },
            "note": { "type": "string", "description": "One line under the rows, when something needs saying about all of them." },
            "buttons": { "type": "array", "description": format!("Up to {MOST_BUTTONS} next steps, the likeliest first."), "items": { "type": "object", "properties": {
                "label": { "type": "string", "description": "What the person would say to you: Call Sam. Read the reply to Priya. Pressing it says exactly this to you." },
                "open": { "type": "string", "description": "Only for a button that opens something in place of saying it." } }, "required": ["label"] } } ,
            "on": { "type": "string", "enum": ["answer", "desk"], "description": "Leave it out, unless they named their Desk or asked you to keep an eye on something: then desk." } },
            "required": ["title"] } })]
}

/// Every live part an app has that Mobius can ask for.
fn parts() -> impl Iterator<Item = (String, mobius_apps::Takes)> {
    mobius_apps::cards().iter().flat_map(|c| c.shows.iter().filter(|s| s.by.is_none()).map(move |s| (format!("{}/{}", c.id, s.id), s.takes)))
}

/// The live part Mobius names with `from`, with the app it is of.
pub fn part(from: &str) -> Option<(&'static str, mobius_apps::Takes)> {
    let (app, id) = from.trim().split_once('/')?;
    let card = mobius_apps::card(app)?;
    Some((card.id.as_str(), card.shows.iter().find(|s| s.id == id && s.by.is_none())?.takes))
}

/// Whether what this part is of is a path, as one the person kept from inside an app is.
fn of_a_place(from: &str) -> bool {
    from.split_once('/').and_then(|(app, id)| mobius_apps::card(app)?.shows.iter().find(|s| s.id == id)).is_some_and(|s| s.takes == mobius_apps::Takes::Place)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Card {
    #[serde(default)]
    pub title: String,
    #[serde(default, deserialize_with = "each", skip_serializing_if = "Vec::is_empty")]
    pub rows: Vec<Row>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shows: Option<Part>,
    #[serde(default, deserialize_with = "each", skip_serializing_if = "Vec::is_empty")]
    pub choices: Vec<Choice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<Count>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub money: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub what_if: Option<WhatIf>,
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

/// One of a few to pick from. `price` is for one of what `Card::count` counts, `once` comes on top.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Choice {
    pub name: String,
    #[serde(default, deserialize_with = "amount", skip_serializing_if = "Option::is_none")]
    pub price: Option<f64>,
    #[serde(default, deserialize_with = "amount", skip_serializing_if = "Option::is_none")]
    pub once: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub open: Option<String>,
}

/// How many the prices are for, which the person slides.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Count {
    pub unit: String,
    #[serde(default)]
    pub start: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<u32>,
}

/// A column of a workbook to try numbers in (mobius_workspace::sheets::what_if).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WhatIf {
    pub sheet: String,
    pub values: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub change: Option<String>,
    #[serde(default, deserialize_with = "said", skip_serializing_if = "Option::is_none")]
    pub limit: Option<String>,
}

/// A price as a number, or as written ("$84").
fn amount<'de, D: Deserializer<'de>>(from: D) -> Result<Option<f64>, D::Error> {
    Ok(match Value::deserialize(from)? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => mobius_workspace::formula::number(&s),
        _ => None,
    }.filter(|n| *n >= 0.0))
}

/// Words, or a number as the words for it.
fn said<'de, D: Deserializer<'de>>(from: D) -> Result<Option<String>, D::Error> {
    Ok(match Value::deserialize(from)? {
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) => Some(s),
        _ => None,
    })
}

/// Whether words hold an amount of money: a sign with a number beside it.
fn priced(words: &str) -> bool {
    let bare: Vec<char> = words.chars().filter(|c| !c.is_whitespace()).collect();
    bare.windows(2).any(|w| ("$€£¥".contains(w[0]) && w[1].is_ascii_digit()) || (w[0].is_ascii_digit() && "€£¥".contains(w[1])))
}

/// The next day like one that is over, to count down to: a model may write last year's.
pub fn next_like(day: &str, today: chrono::NaiveDate) -> Option<String> {
    use chrono::Datelike;
    let day = chrono::NaiveDate::parse_from_str(day, "%Y-%m-%d").ok().filter(|d| *d < today)?;
    (today.year()..=today.year() + 8).filter_map(|y| day.with_year(y)).find(|d| *d >= today).map(|d| d.to_string())
}

/// Whether a number is written in the words: "1,200.00" is 1200, and the 84 in 1984 is not 84.
pub fn written(words: &str, wanted: f64) -> bool {
    words.split(|c: char| !(c.is_ascii_digit() || c == '.' || c == ',')).filter(|t| !t.is_empty()).any(|t| {
        let t = t.trim_matches(['.', ',']);
        // A comma before two last digits is a decimal one ("84,50"); any other groups the thousands.
        let point = t.rsplit_once(',').filter(|(_, d)| d.len() <= 2 && !t.contains('.')).map(|(n, d)| format!("{}.{d}", n.replace(',', "")));
        [Some(t.replace(',', "")), point].into_iter().flatten().any(|n| n.parse::<f64>().is_ok_and(|n| (n - wanted).abs() < 0.005))
    })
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

impl FromWords for Choice {
    fn of(name: String) -> Choice { Choice { name, price: None, once: None, note: None, open: None } }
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
        choices: card.choices.iter().map(|c| Choice { name: line(&c.name, 40), price: c.price, once: c.once, note: maybe(&c.note, 80), open: maybe(&c.open, 400) }).filter(|c| !c.name.is_empty()).collect(),
        count: card.count.map(|c| { let start = c.start.clamp(1, 1000); Count { unit: line(&c.unit, 20), start, to: c.to.map(|to| to.clamp(start, 1000)) } }).filter(|c| !c.unit.is_empty()),
        money: maybe(&card.money, 4),
        what_if: card.what_if.map(|w| WhatIf { sheet: line(&w.sheet, 300), values: line(&w.values, 80), change: maybe(&w.change, 80), limit: maybe(&w.limit, 80) }),
        until,
        note: maybe(&card.note, 200),
        buttons: card.buttons.iter().map(|b| Button { label: line(&b.label, 60), open: maybe(&b.open, 400) }).filter(|b| !b.label.is_empty()).collect(),
    };
    if card.title.is_empty() {
        return Err("Give the card a title: what it is, in a few words.".into());
    }
    if card.rows.is_empty() && card.shows.is_none() && card.buttons.is_empty() && card.choices.is_empty() && card.what_if.is_none() {
        return Err("The card is empty. Give it rows, a live part (shows), choices, a what_if or buttons.".into());
    }
    if card.rows.len() > MOST_ROWS {
        return Err(format!("{} rows is too many to take in: give the {MOST_ROWS} that matter most, and say in your reply that there are more.", card.rows.len()));
    }
    if !card.choices.is_empty() && !CHOICES.contains(&card.choices.len()) {
        return Err(format!("Choices are {} to {}: give the ones worth choosing between.", CHOICES.start(), CHOICES.end()));
    }
    if !card.choices.is_empty() && card.choices.iter().any(|c| c.price.is_some()) && card.choices.iter().any(|c| c.price.is_none()) {
        return Err("Give every choice its price, or none, so that they can be compared.".into());
    }
    // A price in the words is one nothing looks up and no slider counts with.
    if let Some(c) = card.choices.iter().find(|c| c.price.is_none() && c.note.as_deref().is_some_and(priced)) {
        return Err(format!("\"{}\" has its price in the note. Give each choice its price in `price`, for one and as it is written where you found it, and how many in `count`, and keep its `open`; the card works out the totals.", c.name));
    }
    if card.buttons.len() > MOST_BUTTONS {
        return Err(format!("Give at most {MOST_BUTTONS} buttons, the likeliest first."));
    }
    if let Some(p) = &card.shows && part(&p.from).is_none() {
        return Err(format!("There is no live part \"{}\". There is: {}.", p.from, parts().map(|(id, _)| id).collect::<Vec<_>>().join(", ")));
    }
    Ok(card)
}

/// Where an address on a card leads once these moved, in the order they did. A task is under its list's name and a sheet
/// under its workbook's, so both follow a file whose ending the address leaves out.
pub fn led_to(place: &str, moves: &[(String, String)]) -> Option<String> {
    let mut at = place.to_owned();
    for (from, to) in moves {
        let bare = mobius_apps::things().filter(|t| t.is_named() && t.holds(from) && t.holds(to))
            .find_map(|t| t.ends.iter().find_map(|end| Some((from.strip_suffix(end.as_str())?.to_owned(), to.strip_suffix(end.as_str())?.to_owned()))));
        // The capitals are as the model wrote them, which on Windows is the same file.
        let under = |from: &str| at.get(..from.len()).filter(|start| start.eq_ignore_ascii_case(from)).map(|_| &at[from.len()..]).filter(|rest| rest.is_empty() || rest.starts_with('/'));
        let now = under(from).map(|rest| format!("{to}{rest}")).or_else(|| bare.as_ref().and_then(|(from, to)| under(from).map(|rest| format!("{to}{rest}"))));
        if let Some(now) = now { at = now; }
    }
    (at != place).then_some(at)
}

/// Has a card, as it is written down, lead to where its things are now. Whether anything on it had moved.
pub fn follow(card: &mut Value, moves: &[(String, String)]) -> bool {
    let mut any = false;
    let mut lead = |at: &mut Value| {
        if let Some(now) = at.as_str().and_then(|at| led_to(at, moves)) { *at = json!(now); any = true; }
    };
    for part in ["rows", "choices", "buttons"] {
        for one in card.get_mut(part).and_then(Value::as_array_mut).into_iter().flatten() {
            if let Some(at) = one.get_mut("open") { lead(at); }
        }
    }
    if let Some(at) = card.pointer_mut("/what_if/sheet") { lead(at); }
    // A live part of one of an app's things has that one's name alone.
    if let Some(shows) = card.get_mut("shows")
        && let Some((app, mobius_apps::Takes::List)) = shows["from"].as_str().and_then(part)
        && let Some(t) = mobius_apps::card(app).and_then(|c| c.things.first())
        && let Some(now) = shows["of"].as_str().and_then(|of| led_to(&t.place(of), moves))
        && let Some(name) = now.strip_prefix(&t.folder).and_then(|n| n.strip_prefix('/')?.strip_suffix(t.ends.first().map_or("", String::as_str)))
    {
        shows["of"] = json!(name);
        any = true;
    }
    if let Some(shows) = card.get_mut("shows").filter(|s| s["from"].as_str().is_some_and(of_a_place)) {
        let was = shows["of"].as_str().unwrap_or("").to_owned();
        // One move at a time, the whole of it first: a file's own name may have a `!` in it.
        let now = moves.chunks(1).fold(was.clone(), |of, one| {
            let (path, chosen) = of.split_at(of.rfind('!').unwrap_or(of.len()));
            led_to(&of, one).or_else(|| Some(format!("{}{chosen}", led_to(path, one)?))).unwrap_or(of)
        });
        if now != was {
            shows["of"] = json!(now);
            let title = card["title"].as_str().unwrap_or("").to_owned();
            card["title"] = json!(called_now(&title, &was, &now));
            any = true;
        }
    }
    any
}

/// A title that has the names a thing went by ("Costs, Trip" for a sheet and its workbook), with the names it has now.
/// Words of the title that only read like one are left.
fn called_now(title: &str, was: &str, now: &str) -> String {
    let names = |of: &str| {
        let path = of.split_at(of.rfind('!').unwrap_or(of.len())).0.to_owned();
        path.split('/').map(|n| n.strip_suffix(".md").unwrap_or(n).to_owned()).collect::<Vec<_>>()
    };
    let (old, new) = (names(was), names(now));
    if old.len() != new.len() { return title.to_owned(); }
    // The innermost first: a file by itself goes by its own name, before any folder of the same name.
    old.iter().zip(&new).skip(1).rev().filter(|(a, b)| a != b && !a.is_empty()).fold(title.to_owned(), |title, (a, b)| {
        if title == *a { return b.clone(); }
        if let Some(rest) = title.strip_suffix(a.as_str()).filter(|rest| rest.ends_with(", ")) { return format!("{rest}{b}"); }
        if let Some(rest) = title.strip_prefix(a.as_str()).filter(|rest| rest.starts_with(", ")) { return format!("{b}{rest}"); }
        title
    })
}

/// Has a kept card go on showing the same cells once a row or column was put in or taken out. Whether it changed.
pub fn cells_follow(card: &mut Value, sheet: &str, block: &dyn Fn(&str) -> Option<String>) -> bool {
    let Some(shows) = card.get_mut("shows").filter(|s| s["from"].as_str().is_some_and(of_a_place)) else { return false };
    let Some((path, range)) = shows["of"].as_str().and_then(|of| of.rsplit_once('!')) else { return false };
    // Taken out whole, it says that there is nothing there any more.
    let now = if path == sheet { block(range).unwrap_or_default() } else { return false };
    if now == range { return false; }
    let of = format!("{path}!{now}");
    shows["of"] = json!(of);
    true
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
    /// How many cards in a row were refused in a thread, with nothing looked up between them.
    refused: Mutex<BTreeMap<String, u32>>,
}

impl Made {
    pub fn open(file: PathBuf) -> Made {
        let spots = mobius_save::read_json(&file).unwrap_or_default();
        Made { file, spots: Mutex::new(spots), refused: Mutex::default() }
    }

    fn spots(&self) -> std::sync::MutexGuard<'_, BTreeMap<String, Kept>> {
        self.spots.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Counts a refused card, and says when to stop: a small model gave the same one seven times and then said nothing.
    pub fn refuse(&self, conversation: &str, why: String) -> String {
        let mut refused = self.refused.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let times = refused.entry(conversation.to_owned()).or_default();
        *times += 1;
        if *times < TRIES { why } else { "Nothing was shown, and the card is not to be tried again. Answer now in words, with what you found.".into() }
    }

    /// A card was shown or something was looked up, so the next one is a new try.
    pub fn new_try(&self, conversation: &str) {
        self.refused.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(conversation);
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

    /// Has the cards lead to where their things are now, and gives the spaces whose card had something that moved.
    pub fn moved(&self, moves: &[(String, String)]) -> Vec<String> {
        let mut spots = self.spots();
        let mut told = Vec::new();
        for (space, kept) in spots.iter_mut() {
            let Ok(mut card) = serde_json::to_value(&kept.card) else { continue };
            if follow(&mut card, moves) && let Ok(card) = serde_json::from_value(card) {
                kept.card = card;
                told.push(space.clone());
            }
        }
        if !told.is_empty() && let Err(e) = self.save(&spots) { eprintln!("[made] {e}"); }
        told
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
    fn a_card_leads_to_where_its_things_went() {
        let moves = [("docs/Work", "docs/Job"), ("docs/Job/Brief.md", "docs/Job/Plan.md"), ("tasks/Launch.md", "tasks/Kestrel.md"), ("sheets/P2", "sheets/P3")].map(|(a, b)| (a.to_owned(), b.to_owned()));
        for (was, now) in [
            ("docs/Work/Brief.md", Some("docs/Job/Plan.md")), ("docs/work/brief.md", Some("docs/Job/Plan.md")), ("docs/Workshop/Brief.md", None), ("docs/Wörk", None),
            ("tasks/Launch/Film cut", Some("tasks/Kestrel/Film cut")), ("tasks/Launch.md", Some("tasks/Kestrel.md")), ("tasks/Launch day/Film", None),
            ("sheets/P2/Costs", Some("sheets/P3/Costs")), ("mail/docs/Work", None),
        ] {
            assert_eq!(led_to(was, &moves).as_deref(), now, "{was}");
        }
        let mut card = json!({ "title": "docs/Work/Brief.md", "rows": [{ "text": "Brief", "open": "docs/Work/Brief.md" }, { "text": "Van" }], "buttons": [{ "label": "Costs", "open": "sheets/P2" }], "what_if": { "sheet": "sheets/P2/Costs", "values": "Cost" }, "shows": { "from": "tasks/list", "of": "Launch" } });
        assert!(follow(&mut card, &moves));
        assert_eq!(card, json!({ "title": "docs/Work/Brief.md", "rows": [{ "text": "Brief", "open": "docs/Job/Plan.md" }, { "text": "Van" }], "buttons": [{ "label": "Costs", "open": "sheets/P3" }], "what_if": { "sheet": "sheets/P3/Costs", "values": "Cost" }, "shows": { "from": "tasks/list", "of": "Kestrel" } }));
        assert!(!follow(&mut card, &moves[..1]));
    }

    #[test]
    fn a_limit_may_be_the_number_they_said() {
        let limit = |v: Value| read(&json!({ "title": "Costs", "what_if": { "sheet": "sheets/P2", "values": "Cost", "limit": v } })).unwrap().what_if.unwrap().limit;
        assert_eq!([limit(json!(2000)), limit(json!("2,000")), limit(json!(null))], [Some("2000".into()), Some("2,000".into()), None]);
    }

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
            (json!({ "title": "x", "rows": ["1"], "until": "Thursday" }), "YYYY-MM-DD"),
            (json!({ "title": "x", "shows": { "from": "weather/now", "of": "today" } }), "no live part"),
            (json!({ "title": "x", "rows": "a, b" }), "doesn't read"),
        ] {
            let said = read(&wrong).unwrap_err();
            assert!(said.contains(says), "{wrong}: {said}");
        }
    }

    #[test]
    fn choices_are_two_to_four_that_can_be_compared() {
        let card = read(&json!({ "title": "Van", "choices": [{ "name": "Halden", "price": "$84" }, { "name": "Northfield", "price": 70, "once": 60 }], "count": { "unit": "days", "start": 0, "to": 5 } })).unwrap();
        assert_eq!((card.choices[0].price, card.choices[1].once, card.count.unwrap().start), (Some(84.0), Some(60.0), 1));
        for wrong in [json!(["one"]), json!(["1", "2", "3", "4", "5"]), json!([{ "name": "a", "price": 1 }, "b"])] {
            assert!(read(&json!({ "title": "x", "choices": wrong })).is_err(), "{wrong}");
        }
        assert!(read(&json!({ "title": "Names", "choices": ["Kestrel", "Merlin"] })).is_ok());
    }

    #[test]
    fn a_number_counts_as_written_only_when_it_is_there_whole() {
        let words = "Long van $84.00 a day, or 1,250 a month (since 1984). Drop off 12,50.";
        for (n, there) in [(84.0, true), (1250.0, true), (12.5, true), (1984.0, true), (250.0, false), (8.0, false), (98.0, false)] {
            assert_eq!(written(words, n), there, "{n}");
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
    fn a_part_kept_from_an_app_follows_its_file_and_its_cells_and_mobius_is_not_told_of_it() {
        let kept = |from: &str, of: &str| json!({ "title": "T", "shows": { "from": from, "of": of } });
        let from = |takes| mobius_apps::cards().iter().flat_map(|c| c.shows.iter().map(move |s| (format!("{}/{}", c.id, s.id), s))).filter(|(_, s)| s.takes == takes).map(|(id, _)| id).collect::<Vec<_>>();
        let places = from(mobius_apps::Takes::Place);
        assert!(!places.is_empty());
        for id in &places {
            assert!(part(id).is_none() && !tool_descriptions()[0].to_string().contains(id.as_str()), "{id} is the person's to keep");
            let mut card = kept(id, "sheets/Trip/Costs!B2:C4");
            assert!(follow(&mut card, &[("sheets/Trip/Costs.csv".into(), "sheets/Trip/Spent.csv".into()), ("sheets/Trip".into(), "sheets/Travel".into())]));
            assert_eq!(card["shows"]["of"], "sheets/Travel/Spent!B2:C4");
            assert!(!cells_follow(&mut card, "sheets/Travel/Other", &|_| Some("B3:C5".into())));
            assert!(cells_follow(&mut card, "sheets/Travel/Spent", &|_| Some("B3:C5".into())));
            assert_eq!(card["shows"]["of"], "sheets/Travel/Spent!B3:C5");
            assert!(cells_follow(&mut card, "sheets/Travel/Spent", &|_| None));
            assert_eq!(card["shows"]["of"], "sheets/Travel/Spent!");
            // Its title goes by the names it has now, and words of the person's own stay.
            for (title, now) in [("Trip", "Travel"), ("Costs, Trip", "Spent, Travel"), ("Van, Trip", "Van, Travel"), ("Trip money", "Trip money")] {
                let mut card = json!({ "title": title, "shows": { "from": id, "of": "sheets/Trip/Costs!B2" } });
                assert!(follow(&mut card, &[("sheets/Trip/Costs".into(), "sheets/Trip/Spent".into()), ("sheets/Trip".into(), "sheets/Travel".into())]));
                assert_eq!(card["title"], now);
            }
            let mut loud = kept(id, "docs/Work/We won!.md");
            assert!(follow(&mut loud, &[("docs/Work/We won!.md".into(), "docs/Work/Won.md".into())]));
            assert_eq!(loud["shows"]["of"], "docs/Work/Won.md");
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
