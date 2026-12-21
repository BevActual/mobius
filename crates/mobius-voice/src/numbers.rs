//! How numbers, times, dates, prices, phone numbers and short forms are said, in words, before a voice reads them.
//! Shared: the voice program reads it as part of its word-to-sound step, and Mobius's host includes this same file
//! for the Studio voice, which reads words itself but says raw digits badly.

/// What a whole number says: "twelve", "one thousand two hundred", and years as people read them ("twenty twenty-seven").
#[must_use]
pub fn number_words(digits: &str) -> String {
    let Ok(n) = digits.parse::<u64>() else { return digits.chars().map(|c| ONES[c.to_digit(10).unwrap_or(0) as usize]).collect::<Vec<_>>().join(" ") };
    if digits.len() == 4 && (1100..=2099).contains(&n) && !(2000..=2009).contains(&n) && n % 100 != 0 {
        let low = n % 100;
        return format!("{} {}", below_hundred(n / 100), if low < 10 { format!("oh {}", ONES[usize::try_from(low).unwrap_or(0)]) } else { below_hundred(low) });
    }
    count_words(n)
}

/// A count in words, never read as a year: "one thousand nine hundred five".
#[must_use]
pub fn count_words(n: u64) -> String {
    if n == 0 {
        return "zero".to_owned();
    }
    // Past the trillions it is a card or an account, not a count: its digits.
    if n >= 1_000_000_000_000_000 {
        return one_by_one(n.to_string().chars());
    }
    let mut parts = Vec::new();
    let mut rest = n;
    for (size, name) in [(1_000_000_000_000, "trillion"), (1_000_000_000, "billion"), (1_000_000, "million"), (1_000, "thousand")] {
        if rest >= size {
            parts.push(format!("{} {name}", below_thousand(rest / size)));
            rest %= size;
        }
    }
    if rest > 0 {
        parts.push(below_thousand(rest));
    }
    parts.join(" ")
}

pub const ONES: [&str; 20] = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS: [&str; 10] = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

fn below_hundred(n: u64) -> String {
    let n = usize::try_from(n % 100).unwrap_or(0);
    if n < 20 {
        ONES[n].to_owned()
    } else if n % 10 == 0 {
        TENS[n / 10].to_owned()
    } else {
        format!("{} {}", TENS[n / 10], ONES[n % 10])
    }
}

fn below_thousand(n: u64) -> String {
    match (n / 100, n % 100) {
        (0, r) => below_hundred(r),
        (h, 0) => format!("{} hundred", ONES[usize::try_from(h).unwrap_or(0)]),
        (h, r) => format!("{} hundred {}", ONES[usize::try_from(h).unwrap_or(0)], below_hundred(r)),
    }
}

/// How a number, a time, a price or a short form is said. Each is found where a word starts; the rest is left as it is.
#[must_use]
pub fn in_words(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len() + text.len() / 4);
    let mut i = 0;
    while i < chars.len() {
        let starts = i == 0 || !chars[i - 1].is_alphanumeric();
        if let Some((said, used)) = starts.then(|| price(&chars[i..]).or_else(|| phone(&chars[i..])).or_else(|| date(&chars[i..])).or_else(|| month_day(&chars[i..])).or_else(|| time(&chars[i..])).or_else(|| short_form(&chars[i..])).or_else(|| number(&chars, i))).flatten() {
            out.push_str(&said);
            i += used;
            // "5GB" and "10-20" run on into the next word.
            if chars.get(i).is_some_and(|c| c.is_alphanumeric()) {
                out.push(' ');
            }
            continue;
        }
        let between = i > 0 && chars[i - 1].is_alphanumeric();
        match chars[i] {
            // "mobius.app" and "notes.md": a name, not the end of a sentence.
            '.' if between && chars.get(i + 1).is_some_and(|c| c.is_lowercase()) => out.push_str(" dot "),
            '@' if between && chars.get(i + 1).is_some_and(|c| c.is_alphanumeric()) => out.push_str(" at "),
            c => out.push(c),
        }
        i += 1;
    }
    out
}

/// The digits from the start, with commas only between groups of three: their value, how many characters, any comma.
fn digits(c: &[char]) -> Option<(String, usize, bool)> {
    let mut n = c.iter().take_while(|c| c.is_ascii_digit()).count();
    if n == 0 {
        return None;
    }
    let mut commas = false;
    while n > 0 && c.get(n) == Some(&',') && (1..=3).all(|k| c.get(n + k).is_some_and(char::is_ascii_digit)) && !c.get(n + 4).is_some_and(char::is_ascii_digit) {
        commas = true;
        n += 4;
    }
    Some((c[..n].iter().filter(|c| c.is_ascii_digit()).collect(), n, commas))
}

/// Exactly this many digits, as a number, when no other digit follows.
fn exactly(c: &[char], count: usize) -> Option<u64> {
    let run = c.iter().take_while(|c| c.is_ascii_digit()).count();
    (run == count).then(|| c[..count].iter().collect::<String>().parse().ok()).flatten()
}

fn starts_with(c: &[char], word: &str) -> bool {
    word.chars().enumerate().all(|(k, w)| c.get(k) == Some(&w))
}

/// Whether a word ends here: the next character is no letter and no digit.
fn ends(c: &[char], at: usize) -> bool {
    !c.get(at).is_some_and(|c| c.is_alphanumeric())
}

fn one_by_one(digits: impl IntoIterator<Item = char>) -> String {
    digits.into_iter().filter_map(|c| c.to_digit(10)).map(|d| ONES[d as usize]).collect::<Vec<_>>().join(" ")
}

/// "$1,284.50", "£5", "€3 million", "$2.5M".
fn price(c: &[char]) -> Option<(String, usize)> {
    let (one, many, cent, cents) = match c.first()? {
        '$' => ("dollar", "dollars", "cent", "cents"),
        '£' => ("pound", "pounds", "penny", "pence"),
        '€' => ("euro", "euros", "cent", "cents"),
        _ => return None,
    };
    let (whole, n, _) = digits(&c[1..])?;
    let value: u64 = whole.parse().ok()?;
    let mut at = 1 + n;
    let mut part = String::new();
    if c.get(at) == Some(&'.') && c.get(at + 1).is_some_and(char::is_ascii_digit) {
        part = c[at + 1..].iter().take_while(|c| c.is_ascii_digit()).collect();
        at += 1 + part.len();
    }
    let sizes = [(" thousand", "thousand"), (" million", "million"), (" billion", "billion"), (" trillion", "trillion"), ("bn", "billion"), ("k", "thousand"), ("K", "thousand"), ("m", "million"), ("M", "million"), ("B", "billion"), ("T", "trillion")];
    if let Some((short, size)) = sizes.iter().find(|(short, _)| starts_with(&c[at..], short) && ends(c, at + short.chars().count())) {
        let point = if part.is_empty() { String::new() } else { format!(" point {}", one_by_one(part.chars())) };
        return Some((format!("{}{point} {size} {many}", count_words(value)), at + short.chars().count()));
    }
    let name = if value == 1 { one } else { many };
    let said = match (part.len(), part.parse::<u64>().unwrap_or(0)) {
        (0, _) | (2, 0) => format!("{} {name}", count_words(value)),
        (2, p) => {
            let small = format!("{} {}", count_words(p), if p == 1 { cent } else { cents });
            if value == 0 { small } else { format!("{} {name} and {small}", count_words(value)) }
        }
        _ => format!("{} point {} {many}", count_words(value), one_by_one(part.chars())),
    };
    Some((said, at))
}

/// "555-0142", "415-555-0142", "(415) 555-0142", "+1 415 555 0142": each digit, with a short rest between groups.
fn phone(c: &[char]) -> Option<(String, usize)> {
    let mut at = 0;
    let mut groups = Vec::new();
    if c.first() == Some(&'+') {
        let code = c[1..].iter().take_while(|c| c.is_ascii_digit()).count();
        if !(1..=3).contains(&code) || !c.get(1 + code).is_some_and(|c| matches!(c, ' ' | '-')) {
            return None;
        }
        groups.push(format!("plus {}", one_by_one(c[1..=code].iter().copied())));
        at = code + 2;
    }
    let area = c.get(at) == Some(&'(');
    let from = at + usize::from(area);
    let sizes: &[usize] = if exactly(c.get(from..)?, 3).is_some() && c.get(from + 3 + usize::from(area) + 1).is_some() && exactly(&c[(from + 4 + usize::from(area)).min(c.len())..], 3).is_some() { &[3, 3, 4] } else { &[3, 4] };
    if area && sizes.len() == 2 {
        return None;
    }
    at = from;
    for (k, size) in sizes.iter().enumerate() {
        exactly(c.get(at..)?, *size)?;
        groups.push(one_by_one(c[at..at + size].iter().copied()));
        at += size;
        if k == 0 && area {
            if c.get(at) != Some(&')') {
                return None;
            }
            at += 1;
        }
        if k + 1 < sizes.len() {
            // Only a written phone number: "415 555 0142" alone could be three numbers, so spaces need a "+" or brackets.
            let spaced = c.get(at) == Some(&' ') && (area || c.first() == Some(&'+'));
            if c.get(at) != Some(&'-') && !spaced {
                return None;
            }
            at += 1;
        }
    }
    (ends(c, at) && c.get(at) != Some(&'-')).then(|| (groups.join(", "), at))
}

const MONTHS: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

fn day_of(month: u64, day: u64, year: u64) -> Option<String> {
    let name = MONTHS.get(usize::try_from(month.checked_sub(1)?).ok()?)?;
    (1..=31).contains(&day).then(|| format!("{name} {}, {}", ordinal(day), number_words(&year.to_string())))
}

/// "2026-12-16", and "12/16/2026" when only one of the two can be the month: "3/4/2026" is a different day in
/// different countries, so its numbers are read as written.
fn date(c: &[char]) -> Option<(String, usize)> {
    if let Some(year) = exactly(c, 4) {
        if c.get(4) != Some(&'-') || c.get(7) != Some(&'-') {
            return None;
        }
        let said = day_of(exactly(&c[5..], 2)?, exactly(&c[8..], 2)?, year)?;
        return (ends(c, 10)).then_some((said, 10));
    }
    let run = |at: usize| c.get(at..).map_or(0, |c| c.iter().take_while(|c| c.is_ascii_digit()).count());
    let a = run(0);
    let b = run(a + 1);
    if !(1..=2).contains(&a) || c.get(a) != Some(&'/') || !(1..=2).contains(&b) || c.get(a + 1 + b) != Some(&'/') {
        return None;
    }
    let (first, second, year) = (exactly(c, a)?, exactly(&c[a + 1..], b)?, exactly(&c[a + b + 2..], 4)?);
    let said = match (first, second) {
        (1..=12, 13..=31) => day_of(first, second, year)?,
        (13..=31, 1..=12) => day_of(second, first, year)?,
        _ => return None,
    };
    Some((said, a + b + 6))
}

/// "December 16" is said "December sixteenth".
fn month_day(c: &[char]) -> Option<(String, usize)> {
    let month = MONTHS.iter().find(|m| starts_with(c, m) && c.get(m.len()) == Some(&' '))?;
    let at = month.len() + 1;
    let n = c[at..].iter().take_while(|c| c.is_ascii_digit()).count();
    let day = (1..=2).contains(&n).then(|| exactly(&c[at..], n)).flatten().filter(|d| (1..=31).contains(d))?;
    let next = c.get(at + n);
    let number_goes_on = matches!(next, Some(':' | '%' | '/' | '-' | '–')) || (matches!(next, Some('.' | ',')) && c.get(at + n + 1).is_some_and(char::is_ascii_digit));
    (ends(c, at + n) && !number_goes_on).then(|| (format!("{month} {}", ordinal(day)), at + n))
}

/// "am", "PM", "a.m." after a time, with how many characters it takes. Its last stop is left where it ends a sentence.
fn half_of_day(c: &[char]) -> Option<(&'static str, usize)> {
    let space = usize::from(c.first() == Some(&' '));
    let half = match c.get(space)?.to_ascii_lowercase() {
        'a' => "a m",
        'p' => "p m",
        _ => return None,
    };
    let dotted = c.get(space + 1) == Some(&'.');
    let m = space + 1 + usize::from(dotted);
    if !matches!(c.get(m), Some('m' | 'M')) || !ends(c, m + 1) {
        return None;
    }
    let last = dotted && c.get(m + 1) == Some(&'.') && !sentence_ends(&c[m + 2..]);
    Some((half, m + 1 + usize::from(last)))
}

/// Whether a short form's last stop also ends the sentence: nothing follows, or a capital letter does.
fn sentence_ends(rest: &[char]) -> bool {
    rest.iter().find(|c| !c.is_whitespace()).is_none_or(|c| c.is_uppercase()) && rest.first().is_none_or(|c| c.is_whitespace())
}

/// "6:45", "6:00 pm", "14:30", "3pm".
fn time(c: &[char]) -> Option<(String, usize)> {
    let n = c.iter().take_while(|c| c.is_ascii_digit()).count();
    let hour = (1..=2).contains(&n).then(|| exactly(c, n)).flatten().filter(|h| *h < 24)?;
    if c.get(n) != Some(&':') {
        let (half, used) = (1..=12).contains(&hour).then(|| half_of_day(&c[n..])).flatten()?;
        return Some((format!("{} {half}", count_words(hour)), n + used));
    }
    let minute = exactly(&c[n + 1..], 2).filter(|m| *m < 60)?;
    let at = n + 3;
    if !ends(c, at) && half_of_day(&c[at..]).is_none() || (c.get(at) == Some(&':') && c.get(at + 1).is_some_and(char::is_ascii_digit)) {
        return None;
    }
    let half = half_of_day(&c[at..]);
    let hour_said = count_words(hour);
    let said = match minute {
        0 if half.is_some() => hour_said,
        0 if (1..=12).contains(&hour) => format!("{hour_said} o'clock"),
        0 => format!("{hour_said} hundred"),
        1..=9 => format!("{hour_said} oh {}", count_words(minute)),
        _ => format!("{hour_said} {}", count_words(minute)),
    };
    Some(half.map_or((said.clone(), at), |(h, used)| (format!("{said} {h}"), at + used)))
}

/// "e.g.", "etc.", "U.S.": said in full or letter by letter, without ending the sentence at each stop.
fn short_form(c: &[char]) -> Option<(String, usize)> {
    for (short, full) in [("e.g.", "for example"), ("i.e.", "that is"), ("etc.", "et cetera"), ("approx.", "approximately"), ("vs", "versus")] {
        let n = short.chars().count();
        if short.chars().enumerate().all(|(k, w)| c.get(k).is_some_and(|c| c.to_ascii_lowercase() == w)) && ends(c, n) {
            if short == "vs" {
                return Some((full.to_owned(), n + usize::from(c.get(n) == Some(&'.'))));
            }
            let stop = short == "etc." && sentence_ends(&c[n..]);
            return Some((full.to_owned(), n - usize::from(stop)));
        }
    }
    let mut n = 0;
    while c.get(n).is_some_and(char::is_ascii_alphabetic) && c.get(n + 1) == Some(&'.') {
        n += 2;
    }
    if n < 4 || !ends(c, n) {
        return None;
    }
    let letters: Vec<String> = c[..n].iter().step_by(2).map(char::to_string).collect();
    Some((letters.join(" "), n - usize::from(sentence_ends(&c[n..]))))
}

/// Units after a number: as written, said of one, said of more. Case matters ("mb" is no unit, "MB" is).
const UNITS: [(&str, &str, &str); 37] = [
    ("km/h", "kilometer per hour", "kilometers per hour"), ("mph", "mile per hour", "miles per hour"), ("km", "kilometer", "kilometers"), ("cm", "centimeter", "centimeters"),
    ("mm", "millimeter", "millimeters"), ("kg", "kilogram", "kilograms"), ("mg", "milligram", "milligrams"), ("lbs", "pound", "pounds"), ("lb", "pound", "pounds"), ("oz", "ounce", "ounces"),
    ("ft", "foot", "feet"), ("KB", "kilobyte", "kilobytes"), ("MB", "megabyte", "megabytes"), ("GB", "gigabyte", "gigabytes"), ("TB", "terabyte", "terabytes"), ("ms", "millisecond", "milliseconds"),
    ("sec", "second", "seconds"), ("min", "minute", "minutes"), ("mins", "minute", "minutes"), ("hr", "hour", "hours"), ("hrs", "hour", "hours"), ("Hz", "hertz", "hertz"), ("kHz", "kilohertz", "kilohertz"),
    ("MHz", "megahertz", "megahertz"), ("GHz", "gigahertz", "gigahertz"), ("kW", "kilowatt", "kilowatts"), ("kWh", "kilowatt hour", "kilowatt hours"), ("°C", "degree Celsius", "degrees Celsius"),
    ("°F", "degree Fahrenheit", "degrees Fahrenheit"), ("°", "degree", "degrees"), ("%", "percent", "percent"), ("k", "thousand", "thousand"), ("K", "thousand", "thousand"), ("x", "times", "times"),
    ("s", "second", "seconds"), ("h", "hour", "hours"), ("m", "meter", "meters"),
];

fn unit(c: &[char], one: bool) -> Option<(&'static str, usize)> {
    UNITS.iter().find_map(|(short, single, many)| {
        let n = short.chars().count();
        // One letter counts only right against its number: "5 m" may be the start of something else.
        let space = usize::from(c.first() == Some(&' ') && n > 1);
        (starts_with(c.get(space..)?, short) && ends(c, space + n)).then_some((if one { *single } else { *many }, space + n))
    })
}

/// A number with what belongs to it: "21st", "1990s", "-5°C", "16GB", "10-20", "0.1.30", "1/2", "#12".
fn number(all: &[char], i: usize) -> Option<(String, usize)> {
    let c = &all[i..];
    let free = i == 0 || all[i - 1].is_whitespace() || all[i - 1] == '(';
    let lead = match c[0] {
        '#' => "number ",
        '-' | '−' if free => "minus ",
        _ => "",
    };
    let from = usize::from(!lead.is_empty());
    let (whole, n, commas) = digits(&c[from..])?;
    let mut at = from + n;
    let value: u64 = whole.parse().ok()?;
    let rest = |at: usize| &c[at.min(c.len())..];
    if lead.is_empty() && !commas {
        if ["st", "nd", "rd", "th"].iter().any(|e| starts_with(rest(at), e)) && ends(c, at + 2) {
            return Some((ordinal(value), at + 2));
        }
        // "the 1990s", "the 80s": a decade. "30s" on its own is seconds.
        let after_the = i >= 4 && all[i - 4..i].iter().collect::<String>().eq_ignore_ascii_case("the ");
        if c.get(at) == Some(&'s') && ends(c, at + 1) && value.is_multiple_of(10) && ((n == 4 && (1100..=2090).contains(&value)) || (n == 2 && value >= 20 && after_the)) {
            let said = if value.is_multiple_of(1000) { count_words(value) } else { number_words(&whole) };
            return Some((said.strip_suffix('y').map_or_else(|| format!("{said}s"), |s| format!("{s}ies")), at + 1));
        }
        if c.get(at) == Some(&'/') && n == 1 && ends(c, at + 2) && c.get(at + 2) != Some(&'/') {
            let said = match (value, c.get(at + 1)) {
                (1, Some('2')) => Some("one half"),
                (1, Some('3')) => Some("one third"),
                (2, Some('3')) => Some("two thirds"),
                (1, Some('4')) => Some("one quarter"),
                (3, Some('4')) => Some("three quarters"),
                _ => None,
            };
            if let Some(said) = said {
                return Some((said.to_owned(), at + 2));
            }
        }
    }
    let mut said = if commas { count_words(value) } else { number_words(&whole) };
    let mut points = 0;
    while c.get(at) == Some(&'.') && c.get(at + 1).is_some_and(char::is_ascii_digit) {
        let part: String = rest(at + 1).iter().take_while(|c| c.is_ascii_digit()).collect();
        at += 1 + part.len();
        points += 1;
        // A version's parts are numbers ("0.1.30", point thirty); a decimal's are digits ("5.25", point two five).
        let version = points > 1 || (c.get(at) == Some(&'.') && c.get(at + 1).is_some_and(char::is_ascii_digit));
        let part_said = if version { part.parse().map_or_else(|_| one_by_one(part.chars()), count_words) } else { one_by_one(part.chars()) };
        said.push_str(" point ");
        said.push_str(&part_said);
    }
    // "10-20" and "10–20": a range, but not a code of several parts ("12-34-56").
    if lead.is_empty()
        && points <= 1
        && matches!(c.get(at), Some('-' | '–'))
        && (i == 0 || !matches!(all[i - 1], '-' | '–' | '/'))
        && let Some((_, n, _)) = digits(rest(at + 1))
        && !matches!(c.get(at + 1 + n), Some('-' | '–' | '/'))
    {
        return Some((format!("{said} to"), at + 1));
    }
    if let Some((name, used)) = unit(rest(at), value == 1 && points == 0) {
        said.push(' ');
        said.push_str(name);
        at += used;
    }
    Some((format!("{lead}{said}"), at))
}

/// A place in a row: "first", "twenty first", "one hundredth".
fn ordinal(n: u64) -> String {
    let said = count_words(n);
    let (front, last) = said.rsplit_once(' ').map_or(("", said.as_str()), |(f, l)| (f, l));
    let last = match last {
        "one" => "first".to_owned(),
        "two" => "second".to_owned(),
        "three" => "third".to_owned(),
        "five" => "fifth".to_owned(),
        "eight" => "eighth".to_owned(),
        "nine" => "ninth".to_owned(),
        "twelve" => "twelfth".to_owned(),
        w => w.strip_suffix('y').map_or_else(|| format!("{w}th"), |s| format!("{s}ieth")),
    };
    if front.is_empty() { last } else { format!("{front} {last}") }
}
