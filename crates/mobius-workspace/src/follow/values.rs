//! The dates and prices in a line of text, where each stands, and the same line with one of them swapped for another
//! in the form it was written in ("Thu, Jan 14" becomes "Fri, Jan 15", "$1.2k" becomes "$1.4k").
use std::ops::Range;

use chrono::{Datelike, Days, NaiveDate, Weekday};

const DAYS: [(&str, Weekday); 7] = [("monday", Weekday::Mon), ("tuesday", Weekday::Tue), ("wednesday", Weekday::Wed), ("thursday", Weekday::Thu), ("friday", Weekday::Fri), ("saturday", Weekday::Sat), ("sunday", Weekday::Sun)];
const MONTHS: [&str; 12] = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/// One piece of a written date, as it stands in the line.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Part {
    Weekday,
    Month,
    Day,
    Year,
    /// `2027-01-14`.
    Iso,
    /// `1/14/2027` (month first) or `14/1/2027`: only where one of the two cannot be a month.
    Slashed { month_first: bool },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DateAt {
    pub span: Range<usize>,
    parts: Vec<(Range<usize>, Part)>,
    pub weekday: Option<Weekday>,
    /// The day it names; none for a weekday by itself.
    pub date: Option<NaiveDate>,
    /// The weekday written does not fall on the date written: it is still being typed, or is a mistake.
    pub at_odds: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MoneyAt {
    pub span: Range<usize>,
    pub symbol: char,
    pub value: f64,
}

/// A run of letters or of digits.
#[derive(Debug)]
struct Run<'a> {
    at: Range<usize>,
    text: &'a str,
    digits: bool,
}

fn runs(line: &str) -> Vec<Run<'_>> {
    let mut out: Vec<Run<'_>> = Vec::new();
    for (i, c) in line.char_indices() {
        if !c.is_alphanumeric() {
            continue;
        }
        let digits = c.is_ascii_digit();
        let end = i + c.len_utf8();
        match out.last_mut() {
            Some(r) if r.at.end == i && r.digits == digits => {
                r.at.end = end;
                r.text = &line[r.at.clone()];
            }
            _ => out.push(Run { at: i..end, text: &line[i..end], digits }),
        }
    }
    out
}

fn weekday_of(word: &str) -> Option<Weekday> {
    let w = word.to_lowercase();
    if let Some((_, d)) = DAYS.iter().find(|(n, _)| *n == w) {
        return Some(*d);
    }
    // Short forms are taken only where they are written as a name, and never "Sat" or "Sun" (see `dates`).
    if !word.starts_with(char::is_uppercase) {
        return None;
    }
    match w.as_str() {
        "mon" => Some(Weekday::Mon),
        "tue" | "tues" => Some(Weekday::Tue),
        "wed" => Some(Weekday::Wed),
        "thu" | "thur" | "thurs" => Some(Weekday::Thu),
        "fri" => Some(Weekday::Fri),
        "sat" => Some(Weekday::Sat),
        "sun" => Some(Weekday::Sun),
        _ => None,
    }
}

fn month_of(word: &str) -> Option<u32> {
    let w = word.to_lowercase();
    (w == "sept").then_some(9).or_else(|| MONTHS.iter().position(|m| *m == w || (w.len() == 3 && m.starts_with(&w))).and_then(|i| u32::try_from(i + 1).ok()))
}

pub fn is_month(word: &str) -> bool {
    month_of(word).is_some()
}

fn number_in(text: &str, range: std::ops::RangeInclusive<u32>) -> Option<u32> {
    text.parse::<u32>().ok().filter(|n| range.contains(n))
}

/// The date nearest to `today` with this month and day, when no year is written.
fn nearest(month: u32, day: u32, today: NaiveDate) -> Option<NaiveDate> {
    (today.year() - 1..=today.year() + 1).filter_map(|y| NaiveDate::from_ymd_opt(y, month, day)).min_by_key(|d| (*d - today).num_days().abs())
}

/// Every date in the line. A range ("January 14 to 16", "Jan 14–16") is left out: moving one end of it is not ours to
/// guess, and so are "every Thursday" and "last Thursday", and a date inside a web address.
pub fn dates(line: &str, today: NaiveDate) -> Vec<DateAt> {
    let all = runs(line);
    let between = |a: usize, b: usize| line.get(all[a].at.end..all[b].at.start).unwrap_or("");
    let near = |a: usize, b: usize| b < all.len() && { let gap = between(a, b); gap.len() <= 3 && !gap.is_empty() && gap.chars().all(|c| matches!(c, ' ' | ',' | '.' | '\u{a0}')) };
    // The next run after `i` that may be part of the same date, going over "the" and "of".
    let next = |i: usize| -> Option<usize> {
        if !near(i, i + 1) {
            return None;
        }
        if matches!(all[i + 1].text.to_lowercase().as_str(), "the" | "of") { near(i + 1, i + 2).then_some(i + 2) } else { Some(i + 1) }
    };
    // A day number, with its "th" when it has one: the run after it.
    let day_at = |i: usize| -> Option<(u32, usize)> {
        let r = all.get(i).filter(|r| r.digits && r.text.len() <= 2)?;
        let d = number_in(r.text, 1..=31)?;
        let suffixed = all.get(i + 1).is_some_and(|s| s.at.start == r.at.end && matches!(s.text.to_lowercase().as_str(), "st" | "nd" | "rd" | "th"));
        // "14kg", "3D": not a day.
        if !suffixed && all.get(i + 1).is_some_and(|s| s.at.start == r.at.end) {
            return None;
        }
        Some((d, if suffixed { i + 1 } else { i }))
    };
    let mut out = Vec::new();
    let mut i = 0;
    while i < all.len() {
        let r = &all[i];
        if r.digits {
            if let Some((found, used)) = numeric(line, &all, i) {
                if !in_address(line, &found.span) {
                    out.push(found);
                }
                i += used;
                continue;
            }
        }
        let mut parts: Vec<(Range<usize>, Part)> = Vec::new();
        let mut last = i;
        let weekday = weekday_of(r.text).filter(|_| !r.digits);
        let from = if weekday.is_some() {
            parts.push((r.at.clone(), Part::Weekday));
            next(i)
        } else {
            Some(i)
        };
        let mut written: Option<(u32, u32, Option<i32>)> = None;
        if let Some(j) = from {
            let month_first = (!all[j].digits).then(|| month_of(all[j].text)).flatten().and_then(|m| next(j).and_then(day_at).map(|(d, end)| (m, d, end)));
            let day_first = day_at(j).and_then(|(d, end)| next(end).filter(|&k| !all[k].digits).and_then(|k| month_of(all[k].text).map(|m| (m, d, end, k))));
            if let Some((m, d, end)) = month_first {
                let day_run = if all[end].digits { end } else { end - 1 };
                parts.push((all[j].at.clone(), Part::Month));
                parts.push((all[day_run].at.start..all[end].at.end, Part::Day));
                last = end;
                written = Some((m, d, None));
            } else if let Some((m, d, end, k)) = day_first {
                parts.push((all[j].at.start..all[end].at.end, Part::Day));
                parts.push((all[k].at.clone(), Part::Month));
                last = k;
                written = Some((m, d, None));
            }
            if let (Some(w), Some(y)) = (written.as_mut(), next(last).filter(|&k| all[k].digits && all[k].text.len() == 4)) {
                if let Some(year) = number_in(all[y].text, 1900..=2200).and_then(|y| i32::try_from(y).ok()) {
                    w.2 = Some(year);
                    parts.push((all[y].at.clone(), Part::Year));
                    last = y;
                }
            }
        }
        let Some((span_start, span_end)) = parts.first().map(|(r, _)| r.start).zip(parts.iter().map(|(r, _)| r.end).max()) else {
            i += 1;
            continue;
        };
        let span = span_start..span_end;
        i = last + 1;
        let date = written.and_then(|(m, d, y)| y.map_or_else(|| nearest(m, d, today), |y| NaiveDate::from_ymd_opt(y, m, d)));
        if written.is_some() && date.is_none() {
            continue;
        }
        let lone = date.is_none();
        let word = &line[span.clone()];
        if lone && (matches!(word, "Sat" | "Sun") || repeats(line, span.start) || line[span.end..].starts_with("'s") && line[..span.start].to_lowercase().ends_with("last ")) {
            continue;
        }
        if in_address(line, &span) || part_of_a_range(line, &span) {
            continue;
        }
        let at_odds = matches!((weekday, date), (Some(w), Some(d)) if d.weekday() != w);
        out.push(DateAt { span, parts, weekday, date, at_odds });
    }
    out
}

/// `2027-01-14` or `1/14/2027`, starting at run `i`: the date, and how many runs it took.
fn numeric(line: &str, all: &[Run<'_>], i: usize) -> Option<(DateAt, usize)> {
    let (a, b, c) = (all.get(i)?, all.get(i + 1)?, all.get(i + 2)?);
    if !b.digits || !c.digits || b.at.start != a.at.end + 1 || c.at.start != b.at.end + 1 {
        return None;
    }
    let (one, two) = (line.as_bytes()[a.at.end], line.as_bytes()[b.at.end]);
    let span = a.at.start..c.at.end;
    let whole = |d: Option<NaiveDate>, part: Part| d.map(|d| (DateAt { span: span.clone(), parts: vec![(span.clone(), part)], weekday: None, date: Some(d), at_odds: false }, 3));
    let n = |r: &Run<'_>| r.text.parse::<u32>().ok();
    if one == b'-' && two == b'-' && a.text.len() == 4 && b.text.len() == 2 && c.text.len() == 2 {
        return whole(NaiveDate::from_ymd_opt(i32::try_from(n(a)?).ok()?, n(b)?, n(c)?), Part::Iso);
    }
    if one == b'/' && two == b'/' && c.text.len() == 4 {
        let (x, y, year) = (n(a)?, n(b)?, i32::try_from(n(c)?).ok()?);
        return match (x > 12, y > 12) {
            (false, true) => whole(NaiveDate::from_ymd_opt(year, x, y), Part::Slashed { month_first: true }),
            (true, false) => whole(NaiveDate::from_ymd_opt(year, y, x), Part::Slashed { month_first: false }),
            _ => None,
        };
    }
    None
}

/// "every Thursday", "last Thursday": not the day that moved.
fn repeats(line: &str, at: usize) -> bool {
    line[..at].split_whitespace().next_back().is_some_and(|w| matches!(w.to_lowercase().as_str(), "every" | "each" | "last" | "previous" | "most"))
}

fn part_of_a_range(line: &str, span: &Range<usize>) -> bool {
    let after = line[span.end..].trim_start();
    let before = line[..span.start].trim_end();
    let dash = |c: char| matches!(c, '-' | '–' | '—');
    let runs_on = after.strip_prefix(dash).map(str::trim_start).or_else(|| after.strip_prefix("to ")).is_some_and(|r| r.starts_with(|c: char| c.is_ascii_digit()) || starts_with_day(r));
    let runs_in = before.strip_suffix(dash).map(str::trim_end).or_else(|| before.strip_suffix(" to")).is_some_and(|r| r.ends_with(|c: char| c.is_ascii_digit()) || r.split(|c: char| !c.is_alphanumeric()).next_back().is_some_and(|w| weekday_of(w).is_some()));
    runs_on || runs_in
}

fn starts_with_day(text: &str) -> bool {
    text.split(|c: char| !c.is_alphanumeric()).next().is_some_and(|w| weekday_of(w).is_some() || month_of(w).is_some())
}

/// Whether the span sits inside a web address or a file's path, which is never written over.
fn in_address(line: &str, span: &Range<usize>) -> bool {
    let start = line[..span.start].rfind(char::is_whitespace).map_or(0, |i| i + 1);
    let end = line[span.end..].find(char::is_whitespace).map_or(line.len(), |i| span.end + i);
    let word = &line[start..end];
    word.contains("://") || word.contains("](") || word.starts_with("www.")
}

/// `new` written where `at` stands, in the same form: long or short names, the year only if it had one, "th" kept true.
/// A weekday by itself gains the date when the new day is not in the same week, since "Thursday" alone would then mean
/// the old one.
pub fn write_date(line: &str, at: &DateAt, old: NaiveDate, new: NaiveDate) -> String {
    let mut out = line[at.span.clone()].to_owned();
    let year_written = at.parts.iter().any(|(_, p)| *p == Part::Year);
    for (range, part) in at.parts.iter().rev() {
        let was = &line[range.clone()];
        let now = match part {
            Part::Weekday => like(was, &long_weekday(new.weekday()), if was.len() <= 5 && DAYS.iter().all(|(n, _)| !n.eq_ignore_ascii_case(was)) { 3 } else { usize::MAX }),
            Part::Month => like(was, &capital(MONTHS[new.month0() as usize]), if was.len() <= 4 && MONTHS.iter().all(|n| !n.eq_ignore_ascii_case(was)) || was.eq_ignore_ascii_case("may") && short_elsewhere(line, at) { 3 } else { usize::MAX }),
            Part::Day => {
                let digits = was.chars().take_while(char::is_ascii_digit).count();
                let number = if was.starts_with('0') { format!("{:02}", new.day()) } else { new.day().to_string() };
                if was.len() > digits { format!("{number}{}", ordinal(new.day())) } else { number }
            }
            Part::Year => new.year().to_string(),
            Part::Iso => new.format("%Y-%m-%d").to_string(),
            Part::Slashed { month_first } => {
                let two = was.split('/').any(|p| p.starts_with('0'));
                let n = |v: u32| if two { format!("{v:02}") } else { v.to_string() };
                if *month_first { format!("{}/{}/{}", n(new.month()), n(new.day()), new.year()) } else { format!("{}/{}/{}", n(new.day()), n(new.month()), new.year()) }
            }
        };
        out.replace_range(range.start - at.span.start..range.end - at.span.start, &now);
    }
    if at.date.is_none() && old.iso_week() != new.iso_week() {
        let short = out.len() <= 5;
        let month = capital(MONTHS[new.month0() as usize]);
        out = format!("{out}, {} {}", if short { &month[..3] } else { &month }, new.day());
    } else if !year_written && at.parts.iter().any(|(_, p)| *p == Part::Month) && old.year() != new.year() {
        out = format!("{out}, {}", new.year());
    }
    out
}

/// "Thu, May 6": May is short here because the weekday is.
fn short_elsewhere(line: &str, at: &DateAt) -> bool {
    at.parts.iter().any(|(r, p)| *p == Part::Weekday && r.len() <= 5 && DAYS.iter().all(|(n, _)| !n.eq_ignore_ascii_case(&line[r.clone()])))
}

fn like(was: &str, now: &str, at_most: usize) -> String {
    let now: String = now.chars().take(at_most).collect();
    if was.len() > 1 && was.chars().all(|c| !c.is_lowercase()) {
        now.to_uppercase()
    } else if was.starts_with(char::is_lowercase) {
        now.to_lowercase()
    } else {
        now
    }
}

fn capital(word: &str) -> String {
    let mut c = word.chars();
    c.next().map_or_else(String::new, |f| f.to_uppercase().collect::<String>() + c.as_str())
}

pub fn long_weekday(d: Weekday) -> String {
    DAYS.iter().find(|(_, w)| *w == d).map(|(n, _)| capital(n)).unwrap_or_default()
}

fn ordinal(day: u32) -> &'static str {
    match (day % 10, day % 100) {
        (_, 11..=13) => "th",
        (1, _) => "st",
        (2, _) => "nd",
        (3, _) => "rd",
        _ => "th",
    }
}

/// The first `day` on or after `from`.
pub fn coming(day: Weekday, from: NaiveDate) -> NaiveDate {
    let ahead = (7 + day.num_days_from_monday() - from.weekday().num_days_from_monday()) % 7;
    from.checked_add_days(Days::new(u64::from(ahead))).unwrap_or(from)
}

/// Every amount of money written with its sign: `$1,200`, `€12k`, `£9.50`.
pub fn money(line: &str) -> Vec<MoneyAt> {
    let mut out = Vec::new();
    for (i, symbol) in line.char_indices().filter(|(_, c)| matches!(c, '$' | '€' | '£' | '¥')) {
        let from = i + symbol.len_utf8();
        let digits = line[from..].find(|c: char| !(c.is_ascii_digit() || matches!(c, ',' | '.'))).unwrap_or(line.len() - from);
        // A full stop or comma ending the sentence is not part of the amount.
        let number = line[from..from + digits].trim_end_matches(['.', ',']);
        let mut end = from + number.len();
        let rest = &line[end..];
        if rest.starts_with(['k', 'K', 'm', 'M']) && !rest[1..].starts_with(char::is_alphanumeric) {
            end += 1;
        } else if rest.starts_with(char::is_alphanumeric) {
            continue;
        }
        if let Some(value) = crate::facts::number(&line[i..end]).filter(|v| *v > 0.0) {
            out.push(MoneyAt { span: i..end, symbol, value });
        }
    }
    out
}

/// `value` written the way `was` writes its amount: its sign, its commas, its pence, its k.
pub fn write_money(was: &str, value: f64) -> String {
    let symbol: String = was.chars().take_while(|c| !c.is_ascii_digit()).collect();
    let body = &was[symbol.len()..];
    let (unit, times) = match body.chars().last() {
        Some(c @ ('k' | 'K')) => (Some(c), 1_000.0),
        Some(c @ ('m' | 'M')) => (Some(c), 1_000_000.0),
        _ => (None, 1.0),
    };
    let scaled = value / times;
    // An amount its k or m cannot say exactly is written out in full.
    if unit.is_some() && ((scaled * 100.0).round() / 100.0 - scaled).abs() > 1e-9 {
        return format!("{symbol}{}", grouped(value, 0, true));
    }
    let places = body.trim_end_matches(char::is_alphabetic).rsplit_once('.').map_or(0, |(_, d)| d.len());
    let needed = if (scaled - scaled.round()).abs() < 1e-9 { 0 } else if unit.is_some() && ((scaled * 10.0).round() / 10.0 - scaled).abs() < 1e-9 { 1 } else { 2 };
    let commas = body.contains(',') || value >= 1000.0 && crate::facts::number(was).is_some_and(|v| v < 1000.0);
    format!("{symbol}{}{}", grouped(scaled, if unit.is_some() { needed } else { places.max(needed) }, commas), unit.map(String::from).unwrap_or_default())
}

fn grouped(value: f64, places: usize, commas: bool) -> String {
    let text = format!("{value:.places$}");
    if !commas {
        return text;
    }
    let (whole, part) = text.split_once('.').map_or((text.as_str(), None), |(w, p)| (w, Some(p)));
    let mut out = String::new();
    for (i, c) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    part.map_or(out.clone(), |p| format!("{out}.{p}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(y: i32, m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, d).unwrap()
    }
    fn today() -> NaiveDate {
        day(2026, 12, 23)
    }
    fn moved(line: &str) -> String {
        let (old, new) = (day(2027, 1, 14), day(2027, 1, 15));
        let mut out = line.to_owned();
        for at in dates(line, today()).iter().rev() {
            assert!(at.date.is_none_or(|d| d == old), "{line}: {at:?}");
            out.replace_range(at.span.clone(), &write_date(line, at, old, new));
        }
        out
    }

    #[test]
    fn a_date_is_swapped_in_the_form_it_was_written() {
        for (was, now) in [
            ("The crash test is on Thursday, January 14.", "The crash test is on Friday, January 15."),
            ("Thu, Jan 14", "Fri, Jan 15"),
            ("Thu 14 Jan 2027, all day", "Fri 15 Jan 2027, all day"),
            ("Thursday the 14th of January", "Friday the 15th of January"),
            ("by January 14th, 2027", "by January 15th, 2027"),
            ("due 2027-01-14", "due 2027-01-15"),
            ("1/14/2027", "1/15/2027"),
            ("14/01/2027", "15/01/2027"),
            ("Crash test on Thursday", "Crash test on Friday"),
            ("THURSDAY, JANUARY 14", "FRIDAY, JANUARY 15"),
            ("the thursday test", "the friday test"),
        ] {
            assert_eq!(moved(was), now, "{was}");
        }
    }

    #[test]
    fn what_only_looks_like_a_date_is_left() {
        for line in ["every Thursday", "last Thursday", "January 14 to 16", "Jan 14–16", "https://a.example/2027-01-14/x", "I sat in the sun", "May 2027", "it may 14kg", "1/2/2027", "Mon to Fri", "Monday-Friday", "version 2027-01"] {
            assert!(dates(line, today()).is_empty(), "{line}: {:?}", dates(line, today()));
        }
    }

    #[test]
    fn a_year_left_out_is_the_nearest_one_and_a_wrong_weekday_is_at_odds() {
        assert_eq!(dates("Nov 30", today())[0].date, Some(day(2026, 11, 30)));
        assert_eq!(dates("Jan 14", today())[0].date, Some(day(2027, 1, 14)));
        assert!(dates("Friday, January 14", today())[0].at_odds);
        assert!(!dates("Thursday, January 14", today())[0].at_odds);
    }

    #[test]
    fn a_lone_weekday_that_moves_to_another_week_gains_its_date_and_a_new_year_its_year() {
        let at = &dates("on Thursday", today())[0];
        assert_eq!(write_date("on Thursday", at, day(2027, 1, 14), day(2027, 1, 21)), "Thursday, January 21");
        let at = &dates("Dec 30", today())[0];
        assert_eq!(write_date("Dec 30", at, day(2026, 12, 30), day(2027, 1, 4)), "Jan 4, 2027");
    }

    #[test]
    fn money_keeps_its_sign_commas_pence_and_k() {
        let found = money("It is $1,200, or €12k. Not $5kg.");
        assert_eq!(found.iter().map(|m| (m.symbol, m.value)).collect::<Vec<_>>(), vec![('$', 1200.0), ('€', 12000.0)]);
        for (was, value, now) in [("$1,200", 1350.0, "$1,350"), ("$1200", 1350.0, "$1350"), ("$1,200.00", 1350.0, "$1,350.00"), ("$1.2k", 1400.0, "$1.4k"), ("$1.2k", 1355.0, "$1,355"), ("€900", 1100.0, "€1,100"), ("£9", 9.5, "£9.50"), ("1200", 1350.0, "1350")] {
            assert_eq!(write_money(was, value), now, "{was}");
        }
    }
}
