//! An amount as a page writes it ("$1,399.00", "3 h 10 min", "12.2 in tall"), as a number that can be set beside another
//! page's: 90 seconds and 3 minutes are the same kind of thing and not the same amount.

/// What an amount is of. Two amounts can be compared when these are the same.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind { Money, Time, Length, Weight, Volume, Data, Power, Energy, Percent, Count }

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Money => "price", Kind::Time => "time", Kind::Length => "length", Kind::Weight => "weight", Kind::Volume => "volume",
            Kind::Data => "data", Kind::Power => "power", Kind::Energy => "energy", Kind::Percent => "percent", Kind::Count => "count",
        }
    }
}

/// An amount in a text: how much in its kind's base unit (cents, seconds, millimeters, grams, …), and where it stands.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Amount {
    pub kind: Kind,
    pub base: f64,
    /// How much one of the unit written is in the base unit.
    pub per: f64,
    pub from: usize,
    pub to: usize,
}

const UNITS: &[(&str, Kind, f64)] = &[
    ("s", Kind::Time, 1.0), ("sec", Kind::Time, 1.0), ("secs", Kind::Time, 1.0), ("second", Kind::Time, 1.0), ("seconds", Kind::Time, 1.0),
    ("min", Kind::Time, 60.0), ("mins", Kind::Time, 60.0), ("minute", Kind::Time, 60.0), ("minutes", Kind::Time, 60.0),
    ("h", Kind::Time, 3600.0), ("hr", Kind::Time, 3600.0), ("hrs", Kind::Time, 3600.0), ("hour", Kind::Time, 3600.0), ("hours", Kind::Time, 3600.0),
    ("day", Kind::Time, 86400.0), ("days", Kind::Time, 86400.0), ("week", Kind::Time, 604_800.0), ("weeks", Kind::Time, 604_800.0),
    ("month", Kind::Time, 2_629_800.0), ("months", Kind::Time, 2_629_800.0), ("year", Kind::Time, 31_557_600.0), ("years", Kind::Time, 31_557_600.0), ("yr", Kind::Time, 31_557_600.0),
    ("mm", Kind::Length, 1.0), ("cm", Kind::Length, 10.0), ("m", Kind::Length, 1000.0), ("km", Kind::Length, 1_000_000.0), ("meters", Kind::Length, 1000.0), ("metres", Kind::Length, 1000.0),
    ("in", Kind::Length, 25.4), ("inch", Kind::Length, 25.4), ("inches", Kind::Length, 25.4), ("\"", Kind::Length, 25.4), ("”", Kind::Length, 25.4), ("″", Kind::Length, 25.4),
    ("ft", Kind::Length, 304.8), ("foot", Kind::Length, 304.8), ("feet", Kind::Length, 304.8), ("mi", Kind::Length, 1_609_344.0), ("mile", Kind::Length, 1_609_344.0), ("miles", Kind::Length, 1_609_344.0),
    ("g", Kind::Weight, 1.0), ("kg", Kind::Weight, 1000.0), ("lb", Kind::Weight, 453.592), ("lbs", Kind::Weight, 453.592), ("pound", Kind::Weight, 453.592), ("pounds", Kind::Weight, 453.592),
    ("oz", Kind::Weight, 28.3495), ("ounce", Kind::Weight, 28.3495), ("ounces", Kind::Weight, 28.3495),
    ("ml", Kind::Volume, 1.0), ("l", Kind::Volume, 1000.0), ("liter", Kind::Volume, 1000.0), ("liters", Kind::Volume, 1000.0), ("litre", Kind::Volume, 1000.0), ("litres", Kind::Volume, 1000.0), ("gal", Kind::Volume, 3785.41), ("gallon", Kind::Volume, 3785.41), ("gallons", Kind::Volume, 3785.41),
    ("mb", Kind::Data, 1.0), ("gb", Kind::Data, 1000.0), ("tb", Kind::Data, 1_000_000.0),
    ("w", Kind::Power, 1.0), ("watt", Kind::Power, 1.0), ("watts", Kind::Power, 1.0), ("kw", Kind::Power, 1000.0), ("wh", Kind::Energy, 1.0), ("kwh", Kind::Energy, 1000.0),
    ("%", Kind::Percent, 1.0), ("percent", Kind::Percent, 1.0),
];
pub const SIGNS: [char; 6] = ['$', '£', '€', '¥', '￥', '₹'];
const MONEY_WORDS: [&str; 11] = ["usd", "eur", "gbp", "kr", "zł", "chf", "円", "euro", "euros", "dollar", "dollars"];

/// The sign of a money given by its code, its name or the sign itself.
pub fn sign_of(money: &str) -> Option<char> {
    match money.trim().to_lowercase().as_str() {
        "usd" | "cad" | "aud" | "nzd" | "dollar" | "dollars" => Some('$'), "gbp" => Some('£'), "eur" | "euro" | "euros" => Some('€'), "jpy" | "円" => Some('¥'), "inr" => Some('₹'),
        other => other.chars().next().filter(|c| SIGNS.contains(c)),
    }
}
const WORDS: [&str; 13] = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/// The number written at the start of `text`, and how long it is: `1,399.00`, `1.399,00`, `13 1/2`, `13½`.
fn number(text: &str) -> Option<(f64, usize)> {
    let mut len = text.bytes().take_while(|b| b.is_ascii_digit() || matches!(b, b'.' | b',')).count();
    while len > 0 && matches!(text.as_bytes()[len - 1], b'.' | b',') { len -= 1; }
    let word = &text[..len];
    if !word.starts_with(|c: char| c.is_ascii_digit()) { return None; }
    let last = word.rfind(['.', ',']);
    // Groups of three are thousands; anything else after the last mark is a fraction.
    let fraction = last.filter(|at| word.len() - at - 1 != 3 || (word.as_bytes()[*at] == b'.' && word.matches(['.', ',']).count() == 1 && word.starts_with("0.")));
    let digits = |s: &str| s.chars().filter(char::is_ascii_digit).collect::<String>();
    let mut n: f64 = match fraction {
        Some(at) => format!("{}.{}", digits(&word[..at]), &word[at + 1..]).parse().ok()?,
        None => digits(word).parse().ok()?,
    };
    let rest = &text[len..];
    for (sign, part) in [("½", 0.5), ("¼", 0.25), ("¾", 0.75), (" 1/2", 0.5), (" 1/4", 0.25), (" 3/4", 0.75), ("-1/2", 0.5)] {
        if rest.starts_with(sign) { n += part; len += sign.len(); break; }
    }
    Some((n, len))
}

fn unit_at(text: &str) -> Option<(Kind, f64, usize)> {
    let blank = text.len() - text.trim_start_matches([' ', '\u{a0}', '-']).len();
    let rest = &text[blank..];
    let word: String = match rest.chars().next()? {
        c if c.is_alphabetic() => rest.chars().take_while(|c| c.is_alphabetic()).collect(),
        c => c.to_string(),
    };
    let low = word.to_lowercase();
    UNITS.iter().find(|(u, ..)| *u == low).map(|(_, kind, per)| (*kind, *per, blank + word.len()))
}

/// The first amount in a text, or none when it gives a range or no number.
pub fn amount(text: &str) -> Option<Amount> {
    // A number written as a word stands for a small count: "Two bags included".
    let digit = text.find(|c: char| c.is_ascii_digit());
    let Some(at) = digit else {
        let first: String = text.trim_start().chars().take_while(|c| c.is_alphabetic()).collect();
        let n = WORDS.iter().position(|w| first.eq_ignore_ascii_case(w))?;
        #[allow(clippy::cast_precision_loss)] // at most twelve
        return Some(Amount { kind: Kind::Count, base: n as f64, per: 1.0, from: 0, to: text.len() });
    };
    let (n, len) = number(&text[at..])?;
    let end = at + len;
    let (before, after) = (text[..at].trim_end(), &text[end..]);
    let range = after.trim_start().strip_prefix(['-', '–', '—']).is_some_and(|r| r.trim_start().trim_start_matches(SIGNS).starts_with(|c: char| c.is_ascii_digit()));
    if range { return None; }
    if let Some(sign) = before.chars().next_back().filter(|c| SIGNS.contains(c)) {
        return Some(Amount { kind: Kind::Money, base: n * 100.0, per: 100.0, from: before.len() - sign.len_utf8(), to: end });
    }
    let follows = after.trim_start_matches([' ', '\u{a0}']);
    let gap = after.len() - follows.len();
    if let Some(sign) = follows.chars().next().filter(|c| SIGNS.contains(c)) {
        return Some(Amount { kind: Kind::Money, base: n * 100.0, per: 100.0, from: at, to: end + gap + sign.len_utf8() });
    }
    let word: String = follows.chars().take_while(|c| c.is_alphabetic()).collect();
    if MONEY_WORDS.contains(&word.to_lowercase().as_str()) {
        return Some(Amount { kind: Kind::Money, base: n * 100.0, per: 100.0, from: at, to: end + gap + word.len() });
    }
    let last = before.rsplit(char::is_whitespace).next().unwrap_or("");
    if MONEY_WORDS.contains(&last.to_lowercase().as_str()) {
        return Some(Amount { kind: Kind::Money, base: n * 100.0, per: 100.0, from: before.len() - last.len(), to: end });
    }
    let Some((kind, per, used)) = unit_at(after) else { return Some(Amount { kind: Kind::Count, base: n, per: 1.0, from: at, to: end }) };
    let mut one = Amount { kind, base: n * per, per, from: at, to: end + used };
    // "3 h 10 min" is one amount, each part smaller than the one before.
    let mut smallest = per;
    while matches!(kind, Kind::Time | Kind::Length | Kind::Weight) {
        let rest = &text[one.to..];
        let skip = rest.len() - rest.trim_start_matches([' ', ',', '\u{a0}']).len();
        let rest = rest[skip..].strip_prefix("and ").map_or((skip, &rest[skip..]), |r| (skip + 4, r));
        let Some((n, len)) = number(rest.1) else { break };
        let Some((next, per, used)) = unit_at(&rest.1[len..]).filter(|(k, p, _)| *k == kind && *p < smallest) else { break };
        debug_assert_eq!(next, kind);
        smallest = per;
        one.base += n * per;
        one.to += rest.0 + len + used;
    }
    Some(one)
}

/// Whether two amounts are the same thing said twice, give or take what rounding from one unit to another leaves.
pub fn same(a: &Amount, b: &Amount) -> bool {
    a.kind == b.kind && (a.base - b.base).abs() <= if (a.per - b.per).abs() < f64::EPSILON || a.kind == Kind::Money { 0.5 * a.per.min(1.0) } else { 0.015 * a.base.abs().max(b.base.abs()) }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn an_amount_is_read_however_it_is_written() {
        for (said, kind, base, words) in [
            ("$1,399.00", Kind::Money, 139_900.0, "$1,399.00"), ("1.399,00 €", Kind::Money, 139_900.0, "1.399,00 €"), ("From $38 one way", Kind::Money, 3800.0, "$38"), ("USD 429", Kind::Money, 42_900.0, "USD 429"), ("20 euros", Kind::Money, 2_000.0, "20 euros"),
            ("3 h 10 min, no changes", Kind::Time, 11_400.0, "3 h 10 min"), ("90 seconds", Kind::Time, 90.0, "90 seconds"), ("1 hour and 5 minutes", Kind::Time, 3900.0, "1 hour and 5 minutes"),
            ("12.2 in tall", Kind::Length, 309.88, "12.2 in"), ("13½ in", Kind::Length, 342.9, "13½ in"), ("5 ft 2 in", Kind::Length, 1574.8, "5 ft 2 in"), ("31cm", Kind::Length, 310.0, "31cm"),
            ("0.125 in", Kind::Length, 3.175, "0.125 in"), ("14 lb", Kind::Weight, 6350.288, "14 lb"), ("12,000 reviews", Kind::Count, 12_000.0, "12,000"), ("Two bags included", Kind::Count, 2.0, "Two bags included"), ("85%", Kind::Percent, 85.0, "85%"),
        ] {
            let got = amount(said).unwrap_or_else(|| panic!("{said}"));
            assert_eq!((got.kind, &said[got.from..got.to]), (kind, words), "{said}");
            assert!((got.base - base).abs() < 0.001, "{said}: {}", got.base);
        }
        for none in ["Stainless steel", "10-12 in", "$20 – $30", ""] {
            assert_eq!(amount(none), None, "{none}");
        }
    }

    #[test]
    fn amounts_agree_across_units_and_not_across_kinds() {
        let same = |a: &str, b: &str| super::same(&amount(a).unwrap(), &amount(b).unwrap());
        assert!(same("$429", "$429.00") && same("12.2 in", "31 cm") && same("two bags", "2 bags") && same("1.5 h", "90 min"));
        assert!(!same("90 seconds", "3 minutes") && !same("$429", "$430") && !same("3 h 10 min", "3 h 40 min") && !same("2 lb", "2 in") && !same("2", "3"));
    }
}
