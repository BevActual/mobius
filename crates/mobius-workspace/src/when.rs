//! Days and times in Sheets. A cell keeps one as it was typed (`2026-12-06`, `31/12/2026`, `9:30`, `5:15 PM`), and
//! formulas count with it as every spreadsheet does: a day is its number of days since 30 December 1899, and a time is
//! a share of a day. What a formula makes of them is a day or a time again where that is what it means (a day and 30 is
//! a day; two times apart is a time), and a plain number elsewhere (two days apart).
use crate::formula::{civil_from_serial, date_serial};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Day,
    /// A day with its time.
    Moment,
    /// A time of day, or how long something takes, so it may be more than 24 hours.
    Time,
}

#[derive(Clone, PartialEq, Debug)]
pub struct When {
    pub at: f64,
    pub kind: Kind,
    /// As it was typed, or as a formula's answer reads.
    pub text: String,
    /// How it is written, by the name Excel's patterns for it go by (`xlsx.rs`, `OWN_FORMATS`).
    pub shown: &'static str,
}

/// The days there are in every spreadsheet: March 1900, when Excel's calendar begins to agree with ours, to the end of 9999.
const FIRST: f64 = 61.0;
const LAST: f64 = 2_958_465.0;
const SECONDS: f64 = 86_400.0;

/// What is typed in a cell, read as a day or a time. Nothing for anything else, which stays words.
pub fn read(typed: &str) -> Option<When> {
    if !typed.as_bytes().first()?.is_ascii_digit() || typed.len() > 22 {
        return None;
    }
    let (at, kind, shown) = read_day(typed).or_else(|| read_time(typed))?;
    Some(When { at, kind, text: typed.to_owned(), shown })
}

fn digits(s: &str, most: usize) -> Option<i64> {
    (!s.is_empty() && s.len() <= most && s.bytes().all(|c| c.is_ascii_digit())).then(|| s.parse().ok()).flatten()
}

/// `2026-12-06`, with a time after it or not, `12/6/2026` or `31/12/2026`.
fn read_day(typed: &str) -> Option<(f64, Kind, &'static str)> {
    let (day, time) = typed.split_once(' ').map_or((typed, None), |(d, t)| (d, Some(t)));
    let (y, m, d, shown) = if day.contains('-') {
        let mut p = day.split('-');
        let (y, m, d) = (p.next()?, p.next()?, p.next()?);
        if y.len() != 4 || p.next().is_some() { return None; }
        (digits(y, 4)?, digits(m, 2)?, digits(d, 2)?, if time.is_some() { "moment" } else { "day" })
    } else {
        let mut p = day.split('/');
        let (a, b, y) = (p.next()?, p.next()?, p.next()?);
        if y.len() != 4 || p.next().is_some() || time.is_some() { return None; }
        let (a, b, y) = (digits(a, 2)?, digits(b, 2)?, digits(y, 4)?);
        // Month first, unless it cannot be.
        if a > 12 { (y, b, a, "day first") } else { (y, a, b, "month first") }
    };
    let serial = date_serial(y, m, d);
    // Not a day there is (31 February), or one before the first.
    if !(1..=12).contains(&m) || civil_from_serial(serial as i64) != (y, m, d) || serial < FIRST {
        return None;
    }
    let Some(time) = time else { return Some((serial, Kind::Day, shown)) };
    let (h, min) = time.split_once(':')?;
    let (h, min) = (digits(h, 2)?, digits(min, 2)?);
    (h < 24 && min < 60).then(|| (serial + (h * 60 + min) as f64 / 1440.0, Kind::Moment, shown))
}

/// `9:30`, `09:30:15`, `5:15 PM`, or hours worked, `42:30`. Minutes always have two digits, so a score or a ratio (`4:3`)
/// is not one.
fn read_time(typed: &str) -> Option<(f64, Kind, &'static str)> {
    let lower = typed.to_ascii_lowercase();
    let (clock, half) = match (lower.strip_suffix("am"), lower.strip_suffix("pm")) {
        (Some(t), _) => (t.trim_end(), Some(0)),
        (_, Some(t)) => (t.trim_end(), Some(12)),
        _ => (lower.as_str(), None),
    };
    let mut p = clock.split(':');
    let (h, m, s) = (p.next()?, p.next()?, p.next());
    if p.next().is_some() || m.len() != 2 || s.is_some_and(|s| s.len() != 2) {
        return None;
    }
    let (h, m, sec) = (digits(h, 4)?, digits(m, 2)?, s.map_or(Some(0), |s| digits(s, 2))?);
    if m > 59 || sec > 59 || (half.is_some() && !(1..=12).contains(&h)) {
        return None;
    }
    let h = half.map_or(h, |add| h % 12 + add);
    let shown = if half.is_some() { "clock" } else if s.is_some() { "seconds" } else if h > 23 { "hours" } else { "time" };
    Some(((h * 3600 + m * 60 + sec) as f64 / SECONDS, Kind::Time, shown))
}

/// A formula's answer as a day or a time. Nothing when there is no such day.
pub fn said(at: f64, kind: Kind) -> Option<When> {
    let day = |at: f64| {
        let (y, m, d) = civil_from_serial(at.floor() as i64);
        format!("{y:04}-{m:02}-{d:02}")
    };
    if kind != Kind::Time && !(FIRST..LAST + 1.0).contains(&at) {
        return None;
    }
    Some(match kind {
        Kind::Day => When { at, kind, text: day(at), shown: "day" },
        Kind::Moment => {
            // To the nearest minute, which may be the next day's first.
            let minutes = (at * 1440.0).round();
            let of_day = minutes.rem_euclid(1440.0) as i64;
            When { at, kind, text: format!("{} {:02}:{:02}", day(minutes.div_euclid(1440.0)), of_day / 60, of_day % 60), shown: "moment" }
        }
        Kind::Time => {
            if at.abs() * SECONDS > 1e12 {
                return None;
            }
            let all = (at.abs() * SECONDS).round() as i64;
            let (h, m, s) = (all / 3600, all / 60 % 60, all % 60);
            let sign = if at < 0.0 && all > 0 { "-" } else { "" };
            let (text, shown) = if s == 0 { (format!("{sign}{h}:{m:02}"), if h > 23 { "hours" } else { "time" }) } else { (format!("{sign}{h}:{m:02}:{s:02}"), "seconds") };
            When { at, kind, text, shown }
        }
    })
}

/// A time as a file from Excel brings it in, as people type one: `9:30`, `42:30`, or `5:15 PM` where Excel showed it so.
pub fn typed_time(at: f64, half: bool) -> String {
    if half && at < 1.0 {
        if let Some(t) = by_pattern(at, if ((at * SECONDS).round() as i64) % 60 == 0 { "h:mm AM/PM" } else { "h:mm:ss AM/PM" }) {
            return t;
        }
    }
    said(at, Kind::Time).map_or_else(|| crate::formula::show_number(at), |w| w.text)
}

/// What `a + b` is, or `a - b`, of these kinds (nothing is a plain number); `None` is a plain number.
pub fn together(a: Option<Kind>, b: Option<Kind>, minus: bool, answer: f64) -> Option<Kind> {
    use Kind::{Day, Moment, Time};
    let whole = |k: Kind| if k == Day && answer.fract() == 0.0 { Day } else { Moment };
    match (a, b) {
        (Some(d @ (Day | Moment)), None) => Some(whole(d)),
        (None, Some(d @ (Day | Moment))) if !minus => Some(whole(d)),
        (Some(Day | Moment), Some(Time)) => Some(Moment),
        (Some(Time), Some(Day | Moment)) if !minus => Some(Moment),
        (Some(Time), Some(Time) | None) => Some(Time),
        (None, Some(Time)) if !minus => Some(Time),
        _ => None,
    }
}

const MONTHS: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/// A number written by one of Excel's patterns (the TEXT function): `0.00`, `#,##0`, `$#,##0.00`, `0%`, `d mmm yyyy`,
/// `h:mm AM/PM`. Nothing for a pattern it does not know.
pub fn by_pattern(n: f64, pattern: &str) -> Option<String> {
    let bare: String = pattern.split('"').step_by(2).collect::<String>().to_lowercase();
    if bare.contains(['0', '#']) { number_by(n, pattern) } else if bare.contains(['y', 'd', 'm', 'h', 's']) { moment_by(n, pattern) } else { None }
}

fn number_by(n: f64, pattern: &str) -> Option<String> {
    // Of a pattern in parts, the second is for what is below nothing.
    let parts: Vec<&str> = pattern.split(';').collect();
    let (pattern, n) = if n < 0.0 && parts.len() > 1 { (parts[1], -n) } else { (parts[0], n) };
    let from = pattern.find(['0', '#'])?;
    let to = pattern.rfind(['0', '#'])? + 1;
    let (before, core, after) = (&pattern[..from], &pattern[from..to], &pattern[to..]);
    if !core.chars().all(|c| matches!(c, '0' | '#' | ',' | '.')) || core.matches('.').count() > 1 {
        return None;
    }
    let plain = |s: &str| s.chars().filter(|c| !matches!(c, '"' | '\\')).collect::<String>();
    let n = if after.contains('%') { n * 100.0 } else { n };
    let (whole, part) = core.split_once('.').unwrap_or((core, ""));
    let scale = 10f64.powi(part.len() as i32);
    let text = format!("{:.*}", part.len(), (n.abs() * scale + 1e-9).round() / scale);
    let (int, dec) = text.split_once('.').unwrap_or((&text, ""));
    let least = whole.matches('0').count();
    let int = if int == "0" && least == 0 { "" } else { int };
    let int = format!("{}{int}", "0".repeat(least.saturating_sub(int.len())));
    let int: String = if whole.contains(',') { int.chars().enumerate().flat_map(|(i, c)| (i > 0 && (int.len() - i) % 3 == 0).then_some(',').into_iter().chain([c])).collect() } else { int };
    // Decimals the pattern leaves open (`#`) are dropped when they are nothing.
    let kept = part.rfind('0').map_or(0, |i| i + 1);
    let mut dec = dec.to_owned();
    while dec.len() > kept && dec.ends_with('0') {
        dec.pop();
    }
    let point = if dec.is_empty() { "" } else { "." };
    let sign = if n < 0.0 && text.bytes().any(|b| (b'1'..=b'9').contains(&b)) { "-" } else { "" };
    Some(format!("{sign}{}{int}{point}{dec}{}", plain(before), plain(after)))
}

fn moment_by(at: f64, pattern: &str) -> Option<String> {
    if !(0.0..LAST + 1.0).contains(&at) {
        return None;
    }
    let seconds = (at * SECONDS).round();
    let (day, of_day) = (seconds.div_euclid(SECONDS) as i64, seconds.rem_euclid(SECONDS) as i64);
    let (y, m, d) = civil_from_serial(day);
    let half = pattern.to_lowercase().contains("am/pm");
    let (hour, min, sec) = (of_day / 3600, of_day / 60 % 60, of_day % 60);
    let shown_hour = if half { (hour + 11) % 12 + 1 } else { hour };
    let chars: Vec<char> = pattern.chars().collect();
    let mut out = String::new();
    let (mut i, mut after_hour) = (0, false);
    while i < chars.len() {
        let c = chars[i].to_ascii_lowercase();
        if c == '"' {
            let end = chars[i + 1..].iter().position(|c| *c == '"').map_or(chars.len(), |p| i + 1 + p);
            out.extend(&chars[i + 1..end]);
            i = end + 1;
            continue;
        }
        if c == '\\' {
            out.extend(chars.get(i + 1));
            i += 2;
            continue;
        }
        if chars[i..].iter().take(5).collect::<String>().eq_ignore_ascii_case("am/pm") {
            out.push_str(if hour < 12 { "AM" } else { "PM" });
            i += 5;
            continue;
        }
        let run = chars[i..].iter().take_while(|x| x.to_ascii_lowercase() == c).count();
        // Hours since the start, in brackets: how long something took.
        if c == '[' && chars.get(i + 1).is_some_and(|c| c.eq_ignore_ascii_case(&'h')) {
            let end = chars[i..].iter().position(|c| *c == ']')? + i;
            out.push_str(&(day * 24 + hour).to_string());
            (i, after_hour) = (end + 1, true);
            continue;
        }
        // An `m` is minutes beside hours or seconds, and months elsewhere.
        let minutes = c == 'm' && run < 3 && (after_hour || chars[i + run..].iter().find(|c| c.is_ascii_alphabetic()).is_some_and(|c| c.eq_ignore_ascii_case(&'s')));
        let two = |n: i64| if run > 1 { format!("{n:02}") } else { n.to_string() };
        match c {
            'y' => out.push_str(&if run > 2 { format!("{y:04}") } else { format!("{:02}", y % 100) }),
            'm' if minutes => out.push_str(&two(min)),
            'm' => out.push_str(&match run { 1 | 2 => two(m), 3 => MONTHS[m as usize - 1][..3].to_owned(), 5 => MONTHS[m as usize - 1][..1].to_owned(), _ => MONTHS[m as usize - 1].to_owned() }),
            'd' => {
                let name = DAYS[(day - 1).rem_euclid(7) as usize];
                out.push_str(&match run { 1 | 2 => two(d), 3 => name[..3].to_owned(), _ => name.to_owned() });
            }
            'h' => out.push_str(&two(shown_hour)),
            's' => out.push_str(&two(sec)),
            c if c.is_ascii_alphabetic() => return None,
            _ => out.extend(&chars[i..i + run]),
        }
        if c.is_ascii_alphabetic() {
            after_hour = c == 'h';
        }
        i += run;
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_typed_is_read_as_a_day_a_time_or_neither() {
        for (typed, at, kind) in [("2026-12-06", 46362.0, Kind::Day), ("12/6/2026", 46362.0, Kind::Day), ("31/12/2026", 46387.0, Kind::Day), ("2026-12-06 12:00", 46362.5, Kind::Moment), ("6:00", 0.25, Kind::Time), ("12:00 am", 0.0, Kind::Time), ("6:00 PM", 0.75, Kind::Time), ("36:00", 1.5, Kind::Time), ("0:00:30", 30.0 / 86_400.0, Kind::Time)] {
            let w = read(typed).unwrap_or_else(|| panic!("{typed}"));
            assert_eq!((w.at, w.kind, w.text.as_str()), (at, kind, typed));
        }
        for other in ["", "word", "2026-02-31", "4:3", "9:75", "13:00 PM", "555-0100", "1.2.2026", "2026-12-06 25:00", "1:2:3:4", "12/6/26"] {
            assert_eq!(read(other), None, "{other}");
        }
    }

    #[test]
    fn answers_read_back_as_what_they_are() {
        for (at, kind, text) in [(46362.0, Kind::Day, "2026-12-06"), (46362.75, Kind::Moment, "2026-12-06 18:00"), (46362.99999, Kind::Moment, "2026-12-07 00:00"), (1.7708333333, Kind::Time, "42:30"), (-0.0625, Kind::Time, "-1:30"), (0.0003472222, Kind::Time, "0:00:30")] {
            assert_eq!(said(at, kind).map(|w| w.text).as_deref(), Some(text));
        }
        assert_eq!(said(12.0, Kind::Day), None);
    }

    #[test]
    fn numbers_and_days_are_written_by_excels_patterns() {
        for (n, pattern, want) in [(1234.5, "#,##0.00", "1,234.50"), (0.125, "0.0%", "12.5%"), (-1234.5, "$#,##0", "-$1,235"), (7.0, "000", "007"), (0.5, "#.##", ".5"), (3.0, "0.##", "3"), (-2.0, "0;(0)", "(2)"), (46362.0, "d mmm yyyy", "6 Dec 2026"), (46362.0, "dddd, mmmm d", "Sunday, December 6"), (46362.0, "yyyy-mm-dd", "2026-12-06"), (46362.0, "dd/mm/yy", "06/12/26"), (0.7291666667, "h:mm AM/PM", "5:30 PM"), (0.7291666667, "hh:mm:ss", "17:30:00"), (1.7708333333, "[h]:mm", "42:30"), (12.0, "0 \"kg\"", "12 kg")] {
            assert_eq!(by_pattern(n, pattern).as_deref(), Some(want), "{pattern}");
        }
        assert_eq!(by_pattern(1.0, "wat"), None);
    }
}
