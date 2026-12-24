//! The days that words name ("Friday", "the day after tomorrow", "24 December"), and whether a day a model gives a new
//! task comes from what the person said or from what was read for them. A small model puts a day on tasks that nobody
//! gave one, and names the day of another task but forgets to set it; both are settled here from the words themselves.
//!
//! It is careful with a day that may be real: words it can't work out ("in two weeks", "the 28th"), and words that are
//! not English, leave the day as the model gave it. A time is left out only when nobody spoke of any time at all.

use chrono::{Datelike, Duration, NaiveDate};
use serde_json::{Value, json};

/// What the model had to go on when it gave a task a day.
#[derive(Default, Clone, Debug)]
pub struct Heard {
    /// The person's own words in this turn.
    pub said: String,
    /// What was read for them in this turn, and what was said before it.
    pub read: String,
}

impl Heard {
    /// From the `heard` that comes with a tool call. None when it does not: another agent's call, or an older one.
    pub fn from_params(params: &Value) -> Option<Heard> {
        let heard = params.get("heard")?;
        let text = |k: &str| heard.get(k).and_then(Value::as_str).unwrap_or_default().to_owned();
        Some(Heard { said: text("said"), read: text("read") })
    }
}

const WEEKDAYS: [&[&str]; 7] = [&["monday", "mon"], &["tuesday", "tue", "tues"], &["wednesday", "wed", "weds"], &["thursday", "thu", "thur", "thurs"], &["friday", "fri"], &["saturday", "sat"], &["sunday", "sun"]];
const MONTHS: [&str; 12] = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const TOMORROW: [&str; 7] = ["tomorrow", "tomorow", "tommorow", "tommorrow", "tomorro", "tmr", "tmrw"];
/// Words for a day that can't be worked out here. They make a day beside them something else ("the week after Friday").
const SPANS: [&str; 26] = [
    "day", "days", "week", "weeks", "weekend", "weekends", "fortnight", "month", "months", "quarter", "year", "years", "daily", "weekly", "monthly", "eod", "eow", "eom", "christmas", "xmas", "easter", "thanksgiving", "halloween", "birthday", "before", "after",
];
/// Parts of a day: they say that there is one, and leave a day beside them as it is.
const PARTS: [&str; 9] = ["morning", "afternoon", "evening", "night", "noon", "midnight", "hour", "hours", "later"];
const SOMEDAY: [&str; 4] = ["someday", "sometime", "eventually", "later"];
/// Words for a time that has no number to check, so any time a model gives may be meant.
const TIMES: [&str; 34] = [
    "morning", "mornings", "afternoon", "afternoons", "evening", "evenings", "night", "nights", "tonight", "noon", "midday", "midnight", "lunch", "lunchtime", "breakfast", "dinner", "bedtime", "hour", "hours", "hourly", "minute", "minutes", "min", "mins", "half", "quarter", "clock", "early", "late",
    "later", "eod", "cob", "end", "start",
];
/// What comes before the hour of a day.
const AT: [&str; 10] = ["at", "by", "before", "after", "around", "about", "until", "till", "from", "for"];
const HOURS: [&str; 12] = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/// Words that show a sentence is English, which is all that is understood here.
const ENGLISH: [&str; 24] = ["the", "add", "my", "and", "to", "with", "for", "task", "tasks", "list", "note", "make", "put", "please", "create", "remind", "me", "need", "have", "of", "into", "this", "it", "yes"];

fn words_of(text: &str) -> Vec<String> {
    text.to_lowercase().replace(['\'', '’'], " ").split(|c: char| !c.is_alphanumeric() && c != '/').filter(|w| !w.is_empty()).map(str::to_owned).collect()
}

fn weekday_of(word: &str) -> Option<u32> {
    WEEKDAYS.iter().position(|names| names.contains(&word) || word.strip_suffix('s').is_some_and(|w| w == names[0])).map(|i| i as u32)
}

fn month_of(word: &str) -> Option<u32> {
    MONTHS.iter().position(|m| *m == word || (word == "sept" && *m == "september") || (word.len() == 3 && m.starts_with(word))).map(|i| i as u32 + 1)
}

fn ordinal(word: &str) -> Option<u32> {
    ["st", "nd", "rd", "th"].iter().find_map(|end| word.strip_suffix(end)).and_then(|n| n.parse().ok())
}

fn month_day(word: &str) -> Option<u32> {
    ordinal(word).or_else(|| word.parse().ok()).filter(|d| (1..=31).contains(d))
}

#[derive(Clone, Copy, PartialEq, Debug)]
struct Named {
    date: NaiveDate,
    /// Named by its weekday only, so the one a week later may be meant too.
    weekday: bool,
}

impl Named {
    fn is(&self, day: NaiveDate, today: NaiveDate) -> bool {
        day == self.date || (self.weekday && day.weekday() == self.date.weekday() && day >= today && day <= today + Duration::days(21))
    }
}

/// Every day these words name.
fn named(words: &[String], today: NaiveDate) -> Vec<Named> {
    let at = |i: usize| words.get(i).map_or("", String::as_str);
    let before = |i: usize, n: usize| i.checked_sub(n).map_or("", at);
    let mut out = Vec::new();
    let mut add = |date: NaiveDate, weekday: bool| {
        let one = Named { date, weekday };
        if !out.contains(&one) {
            out.push(one);
        }
    };
    for (i, word) in words.iter().enumerate() {
        let word = word.as_str();
        if matches!(word, "today" | "tonight") {
            add(today, false);
        } else if TOMORROW.contains(&word) {
            let after = before(i, 1) == "after" && before(i, 2) == "day";
            add(today + Duration::days(if after { 2 } else { 1 }), false);
        } else if let Some(weekday) = weekday_of(word) {
            let now = today.weekday().num_days_from_monday();
            let mut ahead = i64::from((weekday + 7 - now) % 7);
            // "Next Friday" on a Monday is the one after this week's.
            if ahead == 0 || (before(i, 1) == "next" && weekday > now) {
                ahead += 7;
            }
            add(today + Duration::days(ahead), true);
        } else if let Some(month) = month_of(word) {
            // "24 December", "the 3rd of June", "Dec 24", each with a year or without.
            let ahead = if before(i, 1) == "of" { before(i, 2) } else { before(i, 1) };
            let (day, year) = match month_day(ahead) {
                Some(day) => (day, at(i + 1)),
                None => match month_day(at(i + 1)) {
                    Some(day) => (day, at(i + 2)),
                    None => continue,
                },
            };
            let date = match year.parse::<i32>().ok().filter(|y| (2000..2200).contains(y)) {
                Some(year) => NaiveDate::from_ymd_opt(year, month, day),
                None => [today.year(), today.year() + 1].into_iter().filter_map(|y| NaiveDate::from_ymd_opt(y, month, day)).find(|d| *d >= today),
            };
            if let Some(date) = date {
                add(date, false);
            }
        } else if word.len() == 4
            && let (Ok(year), Ok(month), Ok(day)) = (word.parse(), at(i + 1).parse(), at(i + 2).parse())
            && let Some(date) = NaiveDate::from_ymd_opt(year, month, day)
        {
            add(date, false);
        }
    }
    out
}

/// "The day after tomorrow" is worked out, so its "day after" is not a span of its own.
fn without_the_day_after(words: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for word in words {
        if TOMORROW.contains(&word.as_str()) && out.ends_with(&["day".to_owned(), "after".to_owned()]) {
            out.truncate(out.len() - 2);
        }
        out.push(word.clone());
    }
    out
}

fn is_span(word: &str) -> bool {
    SPANS.contains(&word) || ordinal(word).is_some() || word.split_once('/').is_some_and(|(a, b)| month_day(a).is_some() && b.starts_with(|c: char| c.is_ascii_digit()))
}

/// Words that say there is a day without naming one that can be worked out. An ordinal beside its month is worked out.
fn unclear(words: &[String]) -> Vec<&str> {
    let near_month = |i: usize| [i.wrapping_sub(1), i + 1, i + 2].iter().any(|n| words.get(*n).is_some_and(|w| month_of(w).is_some()));
    words.iter().enumerate().filter(|(i, w)| is_span(w) && !(ordinal(w).is_some() && near_month(*i))).map(|(_, w)| w.as_str()).collect()
}

/// The one day that "Friday" or "24 December" is, for a `due` or `when` written the way a person says it.
pub fn day_named(said: &str, today: NaiveDate) -> Option<NaiveDate> {
    let words = without_the_day_after(&words_of(said));
    match named(&words_of(said), today)[..] {
        [one] if unclear(&words).is_empty() => Some(one.date),
        _ => None,
    }
}

fn text<'a>(task: &'a Value, key: &str) -> Option<&'a str> {
    task.get(key).and_then(Value::as_str).map(str::trim).filter(|v| !v.is_empty())
}

fn date(task: &Value, key: &str) -> Option<NaiveDate> {
    text(task, key).and_then(|d| d.parse().ok())
}

fn is_english(words: &[String]) -> bool {
    words.iter().any(|w| ENGLISH.contains(&w.as_str()))
}

/// The hours and minutes that words name ("3 pm", "15:00", "at 9"), and whether they speak of a time in a way that
/// can't be worked out here ("in the evening", "at nine"). An hour that may be either half of the day is both.
fn times_in(text: &str) -> (Vec<(u32, u32)>, bool) {
    let lower = text.to_lowercase().replace("a.m", "am").replace("p.m", "pm");
    // "2026-12-24T09:00", as what was read writes it, is a day and a time.
    let words: Vec<&str> = lower.split(|c: char| !(c.is_alphanumeric() || c == ':' || c == '.')).flat_map(|w| if w.contains(':') { w.trim_start_matches(|c: char| c.is_ascii_digit()).strip_prefix('t').unwrap_or(w) } else { w }.split(' ')).map(|w| w.trim_matches([':', '.'])).filter(|w| !w.is_empty()).collect();
    let mut out = Vec::new();
    let mut vague = false;
    for (i, word) in words.iter().enumerate() {
        let next = words.get(i + 1).copied().unwrap_or("");
        let before = i.checked_sub(1).map_or("", |b| words[b]);
        if TIMES.contains(word) || (*word == "first" && next == "thing") || (AT.contains(&before) && HOURS.contains(word)) {
            vague = true;
            continue;
        }
        let (number, half) = ["am", "pm"].iter().find_map(|h| word.strip_suffix(h).filter(|n| !n.is_empty()).map(|n| (n, *h))).unwrap_or((*word, if matches!(next, "am" | "pm") { next } else { "" }));
        let mut parts = number.split([':', '.']);
        let (Some(hour), minute) = (parts.next().and_then(|h| h.parse::<u32>().ok()).filter(|h| *h < 24), parts.next()) else { continue };
        let minute = match minute {
            // "12.50" is a price unless something says that it is a time.
            Some(m) if m.len() == 2 && (number.contains(':') || !half.is_empty() || AT.contains(&before)) => match m.parse::<u32>() {
                Ok(m) if m < 60 => m,
                _ => continue,
            },
            Some(_) => continue,
            // The "3" of "3-4 pm" and of "from 3 to 4 pm".
            None if !half.is_empty() || AT.contains(&before) || next.ends_with("pm") || next.ends_with("am") || (next == "to" && words.get(i + 2).is_some_and(|w| w.starts_with(|c: char| c.is_ascii_digit()))) => 0,
            None => continue,
        };
        match half {
            "am" => out.push((hour % 12, minute)),
            "pm" => out.push((hour % 12 + 12, minute)),
            _ => {
                out.push((hour, minute));
                if (1..12).contains(&hour) {
                    out.push((hour + 12, minute));
                }
            }
        }
    }
    (out, vague)
}

/// Whether nobody gave this time: the person spoke of none, and it is not in what was read. In doubt, no.
pub fn made_up_time(time: &str, heard: &Heard) -> bool {
    let Some((hour, minute)) = time.trim().split_once(':').and_then(|(h, m)| Some((h.parse::<u32>().ok()?, m.parse::<u32>().ok()?))) else { return false };
    if !is_english(&words_of(&heard.said)) {
        return false;
    }
    let (said, vague) = times_in(&heard.said);
    let (read, read_vague) = times_in(&heard.read);
    said.is_empty() && !vague && !read_vague && !read.contains(&(hour, minute))
}

/// The one task of several that the person gave a day to ("the first one due tomorrow", "Friday for the last one"):
/// whether it is the last rather than the first, and its day. None unless that is the only day they named.
fn one_only(said: &[String], today: NaiveDate) -> Option<(bool, Named)> {
    const ONE: [&str; 11] = ["one", "step", "task", "item", "due", "is", "deadline", "being", "by", "should", "must"];
    const JOINS: [&str; 11] = ["on", "for", "be", "to", "do", "done", "date", "of", "them", "these", "start"];
    const OTHERS: [&str; 11] = ["rest", "other", "others", "second", "third", "all", "each", "every", "both", "too", "everything"];
    let [day] = named(said, today)[..] else { return None };
    if said.iter().any(|w| OTHERS.contains(&w.as_str())) {
        return None;
    }
    let at = |i: usize| said.get(i).map_or("", String::as_str);
    let names_day = |i: usize| matches!(at(i), "today" | "tonight" | "next" | "this" | "the") || TOMORROW.contains(&at(i)) || weekday_of(at(i)).is_some() || month_of(at(i)).is_some() || month_day(at(i)).is_some();
    (0..said.len()).filter(|i| matches!(at(*i), "first" | "last")).find_map(|i| {
        let mut after = i + 1;
        while ONE.contains(&at(after)) || JOINS.contains(&at(after)) {
            after += 1;
        }
        // "The first Friday" is a day of its own, and "first thing tomorrow" is no task.
        let then = said[i + 1..after].iter().any(|w| ONE.contains(&w.as_str())) && names_day(after) && named(&said[after..said.len().min(after + 5)], today).len() == 1;
        let ahead = i >= 3 && at(i - 1) == "the" && at(i - 2) == "for" && names_day(i - 3) && (after == said.len() || ONE.contains(&at(i + 1)));
        (then || ahead).then_some((at(i) == "last", day))
    })
}

const NO_DAY: &str = "added without a day, because nobody gave this task one. That is right as it is: don't add one, and don't tell the person it has one";
/// What the model is told of a time that was left out.
pub const NO_TIME: &str = "left without a time, because nobody gave one. That is right as it is: don't add one, and don't tell the person it has one";

/// Settles the days of the tasks of one call, whose `due` and `when` are dates already. Each answer is what the model
/// should know about its task's day, if anything.
pub fn settle(tasks: &mut [Value], heard: &Heard, today: NaiveDate) -> Vec<Option<String>> {
    let said = words_of(&heard.said);
    let mut notes = vec![None; tasks.len()];
    if !is_english(&said) {
        return notes;
    }
    if tasks.len() > 1
        && let Some((last, one)) = one_only(&said, today)
    {
        let its = if last { tasks.len() - 1 } else { 0 };
        for (i, task) in tasks.iter_mut().enumerate() {
            // A repeating task needs the day it starts from.
            if text(task, "repeat").is_some() {
                continue;
            }
            let has = ["due", "when"].map(|k| date(task, k).is_some_and(|d| one.is(d, today)));
            let words = text(task, "day_from").map(words_of).unwrap_or_default();
            let Some(fields) = task.as_object_mut() else { continue };
            if i == its {
                if has == [false, false] {
                    fields.insert("due".into(), json!(one.date.to_string()));
                }
                continue;
            }
            for (key, has) in ["due", "when"].into_iter().zip(has) {
                if has {
                    fields.remove(key);
                    notes[i] = Some(NO_DAY.into());
                }
            }
            if !named(&words, today).is_empty() {
                fields.remove("day_from");
            }
            if !fields.contains_key("due") {
                fields.remove("time");
            }
        }
    }
    let all: Vec<String> = said.iter().cloned().chain(words_of(&heard.read)).collect();
    let known = named(&all, today);
    let from_person = named(&said, today);
    let plain = without_the_day_after(&said);
    let unclear_said = !unclear(&plain).is_empty() || said.iter().any(|w| PARTS.contains(&w.as_str()) || (w != "may" && w != "mar" && month_of(w).is_some() && from_person.is_empty()));
    let is_known = |d: NaiveDate| known.iter().any(|n| n.is(d, today));

    // What each task's own words give it: only words that were really said or read count.
    struct Own {
        days: Vec<Named>,
        /// It names a day in a way that is not worked out here.
        unclear: bool,
    }
    let own: Vec<Own> = tasks
        .iter()
        .map(|t| {
            let raw = words_of(text(t, "day_from").unwrap_or_default());
            let words = without_the_day_after(&raw);
            let days = named(&raw, today).into_iter().filter(|n| known.iter().any(|k| k.date == n.date || (k.weekday && k.is(n.date, today)))).collect();
            Own { days, unclear: unclear(&words).into_iter().chain(words.iter().map(String::as_str).filter(|w| PARTS.contains(w))).any(|w| all.iter().any(|a| a == w)) }
        })
        .collect();
    let given: Vec<Option<NaiveDate>> = tasks.iter().map(|t| date(t, "due").or_else(|| date(t, "when"))).collect();
    let alone = tasks.len() == 1;

    for (i, task) in tasks.iter_mut().enumerate() {
        // A repeating task needs the day it starts from, whoever chose it.
        if text(task, "repeat").is_some() {
            continue;
        }
        let Some(fields) = task.as_object_mut() else { continue };
        if fields.get("when").and_then(Value::as_str).is_some_and(|w| w.trim().eq_ignore_ascii_case("someday")) && !all.iter().any(|w| SOMEDAY.contains(&w.as_str())) && !all.windows(2).any(|w| w[0] == "some" && w[1] == "day") {
            fields.remove("when");
        }
        let day = |fields: &serde_json::Map<String, Value>, k: &str| fields.get(k).and_then(Value::as_str).and_then(|d| d.trim().parse::<NaiveDate>().ok());
        let (due, when) = (day(fields, "due"), day(fields, "when"));
        let mine = &own[i];
        let spanned = mine.unclear && !unclear(&without_the_day_after(&words_of(fields.get("day_from").and_then(Value::as_str).unwrap_or_default()))).is_empty();
        if let ([one], false) = (&mine.days[..], spanned) {
            // Its own words name one day, so that is its day.
            if when.is_some_and(|d| !one.is(d, today) && !is_known(d)) {
                fields.remove("when");
            }
            // The same words on a task that did get the day: they are that task's, copied along.
            let copied = (0..own.len()).any(|j| j != i && own[j].days == mine.days && (given[j].is_some_and(|d| one.is(d, today)) || j < i));
            if due.is_some_and(|d| !one.is(d, today)) || (due.is_none() && !fields.contains_key("when") && (alone || !copied)) {
                fields.insert("due".into(), json!(one.date.to_string()));
            }
            continue;
        }
        if mine.unclear || (due.is_none() && when.is_none()) {
            if alone && due.is_none() && when.is_none() && !fields.contains_key("when") && from_person.len() == 1 {
                notes[i] = Some(format!("this task has no day, and the person's message names {}: if that is the day of this task, set it now with tasks.update; if not, leave it", in_words(from_person[0].date)));
            }
            continue;
        }
        let others = (0..own.len()).filter(|j| *j != i).flat_map(|j| own[j].days.iter()).collect::<Vec<_>>();
        let backed = |d: NaiveDate| (is_known(d) && !others.iter().any(|n| n.is(d, today))) || (unclear_said && others.is_empty());
        if due.is_none_or(backed) && when.is_none_or(backed) {
            continue;
        }
        for (key, value) in [("due", due), ("when", when)] {
            if value.is_some_and(|d| !backed(d)) {
                fields.remove(key);
            }
        }
        // A time stands on the due day: without that it would be refused, and the task with it.
        if due.is_some() && !fields.contains_key("due") {
            fields.remove("time");
        }
        if fields.contains_key("due") || fields.contains_key("when") {
            continue;
        }
        if let (true, [one]) = (alone, &from_person[..]) {
            fields.insert("due".into(), json!(one.date.to_string()));
            notes[i] = Some(format!("the day is {}, the one the person named", in_words(one.date)));
            continue;
        }
        fields.remove("time");
        notes[i] = Some(NO_DAY.into());
    }
    notes
}

/// "Friday 2026-12-25": the weekday beside the date, so that it can be told to the person without counting.
fn in_words(day: NaiveDate) -> String {
    day.format("%A %Y-%m-%d").to_string()
}

/// Whether the person gave a day to only one of several ("the first one due tomorrow").
pub fn for_one_only(heard: &Heard) -> bool {
    words_of(&heard.said).iter().any(|w| matches!(w.as_str(), "first" | "last" | "only"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A Wednesday.
    fn today() -> NaiveDate {
        "2026-12-23".parse().unwrap()
    }

    fn settled(said: &str, read: &str, tasks: Value) -> (Vec<(Value, Value)>, Vec<Option<String>>) {
        let mut tasks = tasks.as_array().unwrap().clone();
        let notes = settle(&mut tasks, &Heard { said: said.into(), read: read.into() }, today());
        (tasks.iter().map(|t| (t["due"].clone(), t["when"].clone())).collect(), notes)
    }

    #[test]
    fn words_name_days() {
        let day = |s: &str| day_named(s, today()).map(|d| d.to_string());
        for (said, is) in [
            ("Friday", "2026-12-25"), ("on fri", "2026-12-25"), ("next Friday", "2027-01-01"), ("next Monday", "2026-12-28"), ("Wednesday", "2026-12-30"), ("by Friday's end", "2026-12-25"),
            ("tomorrow morning", "2026-12-24"), ("the day after tomorrow", "2026-12-25"), ("tonight", "2026-12-23"), ("24 December", "2026-12-24"), ("the 3rd of June", "2027-06-03"),
            ("Jan 5, 2028", "2028-01-05"), ("2027-01-08", "2027-01-08"),
        ] {
            assert_eq!(day(said).as_deref(), Some(is), "{said}");
        }
        for said in ["", "now", "in two weeks", "the week after Friday", "Friday or Monday", "the 28th", "12/24", "March", "31 February", "2 days before Friday", "Paint the fence"] {
            assert_eq!(day(said), None, "{said}");
        }
    }

    #[test]
    fn a_day_the_person_gave_is_kept_set_or_put_right() {
        let friday = json!("2026-12-25");
        let say = "Add a task to call the bank on Friday.";
        for task in [
            json!({ "day_from": "Friday", "due": "2026-12-25" }),
            json!({ "day_from": "", "due": "2026-12-25" }),
            json!({ "due": "2026-12-25" }),
            json!({ "day_from": "Friday" }),
            json!({ "day_from": "on Friday", "due": "2026-12-26" }),
            json!({ "day_from": "now", "due": "2026-12-23" }),
            json!({ "day_from": "today", "due": "2026-12-23", "when": "2026-12-23" }),
            json!({ "day_from": "Friday", "when": "someday" }),
        ] {
            assert_eq!(settled(say, "", json!([task])).0, vec![(friday.clone(), Value::Null)], "{task}");
        }
        // Planned for then rather than due then.
        assert_eq!(settled(say, "", json!([{ "day_from": "Friday", "when": "2026-12-25" }])).0, vec![(Value::Null, friday.clone())]);
        assert_eq!(settled("Add the report, due Friday, I'll do it tomorrow", "", json!([{ "day_from": "due Friday", "due": "2026-12-25", "when": "2026-12-24" }])).0, vec![(friday.clone(), json!("2026-12-24"))]);
        // No words and no day: the model is asked to look, and nothing is guessed.
        let (days, notes) = settled(say, "", json!([{ "day_from": "" }]));
        assert_eq!(days, vec![(Value::Null, Value::Null)]);
        assert!(notes[0].as_ref().unwrap().contains("Friday 2026-12-25"));
        // Every one of several for one day, with no words copied.
        assert_eq!(settled("Add milk and eggs for Friday", "", json!([{ "day_from": "", "due": "2026-12-25" }, { "due": "2026-12-25" }])).0, vec![(friday.clone(), Value::Null); 2]);
        assert_eq!(settled("Add milk and eggs for Friday", "", json!([{ "day_from": "Friday", "due": "2026-12-25" }, { "day_from": "Friday", "due": "2026-12-25" }])).0, vec![(friday, Value::Null); 2]);
    }

    #[test]
    fn a_day_nobody_gave_is_left_out() {
        let note = "Attending: Priya, Tom.\n## Action items\n- Order new chairs\n- Book the venue for March\n\nNext sync in two weeks.";
        let (days, notes) = settled("Turn the action items in my Team sync note into tasks.", note, json!([{ "day_from": "", "due": "2026-12-23", "time": "09:00" }, { "day_from": "today", "due": "2026-12-23" }, { "day_from": "March", "due": "2027-03-01" }, { "day_from": "Team sync", "when": "2026-12-24" }, { "day_from": "" }]));
        assert_eq!(days, vec![(Value::Null, Value::Null); 5]);
        assert!(notes[..4].iter().all(Option::is_some) && notes[4].is_none(), "{notes:?}");
        // The day of the first is not the others', and the first has it although its words were left out of its day.
        let say = "Make a task list called Paint the fence with 4 steps, the first one due tomorrow.";
        let first = vec![(json!("2026-12-24"), Value::Null), (Value::Null, Value::Null), (Value::Null, Value::Null)];
        assert_eq!(settled(say, "", json!([{ "day_from": "the first one due tomorrow" }, { "day_from": "", "due": "2026-12-24" }, { "day_from": "", "due": "2026-12-25" }])).0, first);
        assert_eq!(settled(say, "", json!([{ "day_from": "", "due": "2026-12-24" }, { "day_from": "", "due": "2026-12-25" }, { "day_from": "", "due": "2026-12-26" }])).0, first);
        assert_eq!(settled(say, "", json!([{ "day_from": "tomorrow", "due": "2026-12-24" }, { "day_from": "tomorrow" }, { "day_from": "" }])).0, first);
        assert_eq!(settled(say, "", json!([{ "day_from": "tomorrow" }, { "day_from": "tomorrow" }, { "day_from": "tomorrow" }])).0, first);
    }

    #[test]
    fn a_day_in_what_was_read_counts() {
        let read = "- Send the budget by Friday\n- Order chairs, 8 January";
        let (days, _) = settled("Turn my note into tasks", read, json!([{ "day_from": "by Friday", "due": "2026-12-25" }, { "day_from": "8 January" }, { "day_from": "", "due": "2026-12-24" }]));
        assert_eq!(days, vec![(json!("2026-12-25"), Value::Null), (json!("2027-01-08"), Value::Null), (Value::Null, Value::Null)]);
    }

    #[test]
    fn a_day_that_cannot_be_checked_stays() {
        for (said, from) in [("Add a task to renew the lease in two weeks", "in two weeks"), ("Add the rent for the 28th", ""), ("Add steps for my trip, one a day", ""), ("Remind me to call mum this evening", ""), ("Ajoute une tâche pour vendredi", ""), ("Finish the tax return in April, add it", "April"), ("Add a task for 1/8", "1/8")] {
            assert_eq!(settled(said, "", json!([{ "day_from": from, "due": "2027-01-06" }])).0, vec![(json!("2027-01-06"), Value::Null)], "{said}");
        }
        // It repeats, so it needs a day to start from.
        assert_eq!(settled("Add watering the plants every week", "", json!([{ "day_from": "", "due": "2026-12-23", "repeat": "week" }])).0, vec![(json!("2026-12-23"), Value::Null)]);
    }

    #[test]
    fn only_the_one_the_person_gave_a_day_has_it() {
        let tomorrow = json!("2026-12-24");
        let every = json!([{ "day_from": "the first one due tomorrow", "due": "2026-12-24" }, { "day_from": "the first one due tomorrow", "due": "2026-12-24", "time": "09:00" }, { "day_from": "tomorrow", "when": "2026-12-24" }, { "due": "2026-12-24" }]);
        let first = [(tomorrow.clone(), Value::Null), (Value::Null, Value::Null), (Value::Null, Value::Null), (Value::Null, Value::Null)];
        for say in ["Make a task list called Paint the fence with 4 steps, the first one due tomorrow.", "Add three steps for the fence, first step on tomorrow", "Add these 4 tasks with tomorrow for the first one", "Add four steps, and the first should be done by tomorrow"] {
            let (days, notes) = settled(say, "", every.clone());
            assert_eq!(days, first, "{say}");
            assert!(notes[0].is_none() && notes[1..].iter().all(|n| n.as_deref() == Some(NO_DAY)), "{say}: {notes:?}");
        }
        // The one it was given to has it, whatever the model wrote.
        assert_eq!(settled("Add 3 steps, the last one due Friday", "", json!([{ "due": "2026-12-25" }, { "due": "2026-12-24" }, { "day_from": "" }])).0, [(Value::Null, Value::Null), (Value::Null, Value::Null), (json!("2026-12-25"), Value::Null)]);
        // These give the day to more than one, or name a day by "first".
        for say in ["Add these steps for tomorrow, first thing", "Add the first four steps for tomorrow", "Add steps, the first due tomorrow and the rest too", "Add steps for tomorrow, the first one is sanding", "Add my first tasks for tomorrow"] {
            assert_eq!(settled(say, "", json!(vec![json!({ "due": "2026-12-24" }); 4])).0, vec![(tomorrow.clone(), Value::Null); 4], "{say}");
        }
        assert_eq!(one_only(&words_of("Add the rent for the first Friday"), today()), None);
    }

    #[test]
    fn a_time_nobody_gave_is_told_apart() {
        let made_up = |time: &str, said: &str, read: &str| made_up_time(time, &Heard { said: said.into(), read: read.into() });
        for said in ["Make a task list called Paint the fence with 4 steps, the first one due tomorrow.", "Add a task to call the bank on Friday.", "Add the 9 things in my list", "Add a task to pay the 12.50 invoice"] {
            assert!(made_up("09:00", said, "{\"path\":\"notes/Fence.md\",\"content\":\"Stand-up 2026-12-24T10:30:00, 25 people\"}"), "{said}");
        }
        for (time, said) in [
            ("15:00", "Add a task to call Sam at 3 pm"), ("15:00", "Remind me to call Sam at 3"), ("15:30", "Add calling Sam, 3:30pm tomorrow"), ("09:00", "Add a task for 9am"), ("09:00", "Remind me first thing tomorrow"),
            ("18:00", "Remind me to call mum this evening"), ("09:00", "Remind me to call at nine"), ("14:00", "Add leaving an hour before my 3 pm train"), ("12:00", "Add a task for noon"), ("09:00", "Ajoute une tâche pour vendredi"), ("15:00", "Add shopping from 3-4pm"),
        ] {
            assert!(!made_up(time, said, ""), "{said}");
        }
        for read in ["2026-12-24T09:00", "Call at 9", "\"time\":\"09:00\"", "9 a.m. call Ruth", "call her in the morning"] {
            assert!(!made_up("09:00", "Turn my note into tasks", read), "{read}");
        }
    }
}
