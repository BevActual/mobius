//! What the apps' own checks share: how a look at a changed file is told to Mobius. Only what the change brought is
//! said, the worst first and no more than a few at once (docs/design/app-cards.md, "How a check that runs by itself
//! behaves").

use super::Changed;
use serde_json::Value;

/// The most said at once.
const MOST: usize = 5;

/// What a look found, each a sentence that names the thing and, where it is known, the right value.
#[derive(Debug, Default, PartialEq)]
pub struct Found {
    /// Certainly wrong: the app leaves it out, shows it otherwise, or it can't be as it is.
    pub wrong: Vec<String>,
    /// May be meant, or not finished yet.
    pub open: Vec<String>,
}

impl Found {
    pub fn wrong(&mut self, says: impl Into<String>) {
        self.wrong.push(says.into());
    }
    pub fn open(&mut self, says: impl Into<String>) {
        self.open.push(says.into());
    }
}

/// What to say of a change to a JSON file: `one` is what the file is ("a home").
pub fn json(c: &Changed, one: &str, look: impl Fn(&Value) -> Found) -> Option<String> {
    let now = match serde_json::from_str::<Value>(c.now) {
        Ok(v) if v.is_object() => look(&v),
        Ok(_) => return Some(broken(one, "It is not a JSON object.")),
        Err(e) => return Some(broken(one, &format!("It is not JSON: {e}."))),
    };
    let old = c.before.and_then(|t| serde_json::from_str::<Value>(t).ok()).filter(Value::is_object).map(|v| look(&v)).unwrap_or_default();
    tell(now, &old)
}

/// What an app's own report says of a changed file, for the check that runs by itself. `sort` says of each note whether
/// it is certainly wrong (true), may be meant (false), or only tells something (None).
pub fn notes(c: &Changed, one: &str, report: impl Fn(&str) -> Result<Value, String>, sort: impl Fn(&str) -> Option<bool>) -> Option<String> {
    let found = |said: &Value| {
        let mut f = Found::default();
        for note in list(said, "notes").iter().filter_map(Value::as_str) {
            match sort(note) {
                Some(true) => f.wrong(note),
                Some(false) => f.open(note),
                None => {}
            }
        }
        f
    };
    match report(c.now) {
        Ok(said) => tell(found(&said), &c.before.and_then(|t| report(t).ok()).map(|said| found(&said)).unwrap_or_default()),
        Err(why) => Some(broken(one, &format!("It says: {why}."))),
    }
}

/// The files kept beside a changed page, as its app finds them.
pub fn files_of(c: &Changed) -> impl Fn(&str) -> Option<std::path::PathBuf> {
    let (folder, page) = c.path.split_once('/').unwrap_or((c.path, ""));
    let kept = mobius_workspace::notes::Notes::in_folder(c.root.to_path_buf(), c.root.join("../checkpoints"), folder).of_files("json", |_| String::new()).with_files();
    let page = page.to_owned();
    move |src| kept.asset_file(&page, src)
}

/// Said of a file the app can't open at all.
pub fn broken(one: &str, why: &str) -> String {
    format!("\n\nCheck (Mobius looked at the result): this can't be opened as {one}. {why} Write it again.")
}

/// What is there now and was not before.
pub fn tell(mut now: Found, old: &Found) -> Option<String> {
    now.wrong.retain(|s| !old.wrong.contains(s));
    now.open.retain(|s| !old.open.contains(s));
    if now.wrong.is_empty() && now.open.is_empty() {
        return None;
    }
    let lines = |of: &[String], most: usize| {
        let mut said: String = of.iter().take(most).map(|s| format!("\n- {s}")).collect();
        if of.len() > most {
            said.push_str(&format!("\n- and {} more like these", of.len() - most));
        }
        said
    };
    let mut out = "\n\nCheck (Mobius looked at the result):".to_owned();
    let n = now.wrong.len();
    if n > 0 {
        let (things, them) = if n == 1 { ("1 thing".to_owned(), "it") } else { (format!("{n} things"), "them") };
        out.push_str(&format!(" this change left {things} wrong. Put {them} right now:{}", lines(&now.wrong, MOST)));
    }
    if !now.open.is_empty() {
        let lead = if n > 0 { "\n\nAlso look at this, and leave it if it is meant:" } else { " look at this, and leave it if it is meant:" };
        out.push_str(&format!("{lead}{}", lines(&now.open, MOST.saturating_sub(n).max(1))));
    }
    Some(out)
}

/// The entries of a list in the file; none when there is no such list.
pub fn list<'a>(v: &'a Value, name: &str) -> &'a [Value] {
    v[name].as_array().map_or(&[], Vec::as_slice)
}

/// Words in a field, without the spaces round them; "" when there are none.
pub fn words<'a>(v: &'a Value, name: &str) -> &'a str {
    v[name].as_str().unwrap_or("").trim()
}

/// A number as it is read: no more than three places, and none it does not need.
pub fn n(v: f64) -> String {
    let r = (v * 1000.0).round() / 1000.0;
    format!("{}", if r == 0.0 { 0.0 } else { r })
}

/// Says when what should be a list is something else: a small model now and then writes `"tracks": {"drums": …}`, and
/// the app then shows nothing of it.
pub fn is_list(v: &Value, name: &str, whose: &str, found: &mut Found) {
    let is = match &v[name] {
        Value::Null | Value::Array(_) => return,
        Value::Object(_) => "an object",
        _ => "one value",
    };
    found.wrong(format!("{whose} {name} must be a list, [ … ], and it is {is}, so none of it is there."));
}

/// Says which ids are missing or used twice, in the lists named (each with what one of them is).
pub fn ids(v: &Value, lists: &[(&str, &str)], found: &mut Found) {
    let mut seen = std::collections::HashSet::new();
    for (name, one) in lists {
        is_list(v, name, "The file's", found);
        for (i, x) in list(v, name).iter().enumerate() {
            let id = words(x, "id");
            if id.is_empty() {
                found.wrong(format!("The {} {one} has no id: give it one of its own.", nth(i)));
            } else if !seen.insert(id.to_owned()) {
                found.wrong(format!("The id {id} is used twice: give each its own."));
            }
        }
    }
}

pub fn nth(i: usize) -> String {
    match i + 1 {
        1 => "first".into(),
        2 => "second".into(),
        3 => "third".into(),
        n => format!("{n}th"),
    }
}

/// Words in quotes, cut when long.
pub fn quoted(text: &str) -> String {
    let short: String = text.chars().take(40).collect();
    if short.len() < text.len() { format!("\"{short}…\"") } else { format!("\"{text}\"") }
}

/// "A, B or C".
pub fn or(of: &[&str]) -> String {
    match of {
        [] => String::new(),
        [one] => (*one).to_owned(),
        [most @ .., last] => format!("{} or {last}", most.join(", ")),
    }
}

/// A field that has to be one of a few words, when it is there.
pub fn one_of(v: &Value, field: &str, of: &[&str], who: &str, found: &mut Found) {
    if let Some(s) = v.get(field).filter(|x| !x.is_null())
        && s.as_str().is_none_or(|s| !of.contains(&s))
    {
        found.wrong(format!("{who}: {field} can't be {s}; use {}.", or(of)));
    }
}

/// A field that has to be a number between two, when it is there.
pub fn within(v: &Value, field: &str, lo: f64, hi: f64, who: &str, found: &mut Found) {
    if let Some(x) = v.get(field).filter(|x| !x.is_null())
        && x.as_f64().is_none_or(|x| x < lo || x > hi)
    {
        found.wrong(format!("{who}: {field} is {x}, and can be {} to {}.", n(lo), n(hi)));
    }
}

/// A day that exists, written YYYY-MM-DD.
pub fn is_day(text: &str) -> bool {
    text.len() == 10 && chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d").is_ok()
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// A file changed for a test, with nothing round it.
    pub fn changed<'a>(path: &'a str, before: Option<&'a str>, now: &'a str) -> Changed<'a> {
        Changed { root: std::path::Path::new("/nowhere"), path, before, now }
    }

    #[test]
    fn only_what_is_new_is_said_and_only_a_few() {
        let some = |w: &[&str], o: &[&str]| Found { wrong: w.iter().map(|s| (*s).to_owned()).collect(), open: o.iter().map(|s| (*s).to_owned()).collect() };
        assert_eq!(tell(some(&["a"], &["b"]), &some(&["a"], &["b"])), None);
        let said = tell(some(&["a", "b"], &["c"]), &some(&["a"], &[])).unwrap();
        assert!(said.contains("1 thing wrong. Put it right now:\n- b") && said.contains("leave it if it is meant:\n- c"), "{said}");
        let said = tell(some(&["1", "2", "3", "4", "5", "6", "7"], &["x", "y"]), &Found::default()).unwrap();
        assert!(said.contains("7 things wrong") && said.contains("and 2 more like these") && said.contains("\n- x\n- and 1 more"), "{said}");
    }

    #[test]
    fn a_file_that_does_not_open_is_said_to_be_so() {
        let look = |_: &Value| Found::default();
        assert!(json(&changed("a", None, "{ nope"), "a home", look).unwrap().contains("can't be opened as a home. It is not JSON"));
        assert!(json(&changed("a", None, "[]"), "a home", look).unwrap().contains("not a JSON object"));
        assert_eq!(json(&changed("a", Some("{ nope"), "{}"), "a home", look), None);
    }

    /// The first JSON example in an app's guide: what Mobius is told to write has to pass its own check.
    pub fn example(guide: &str) -> Value {
        let (_, rest) = guide.split_once("```json").unwrap();
        serde_json::from_str(rest.split_once("```").unwrap().0).unwrap()
    }
}
