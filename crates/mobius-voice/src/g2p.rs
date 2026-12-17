//! Words to the sounds Kokoro speaks, without espeak-ng (GPL-3.0, which sherpa-onnx 2.0 dropped).
//!
//! Kokoro reads phonemes in misaki's alphabet (Apache-2.0): `ˈ` and `ˌ` mark stress, and `A I O W Y` stand for the
//! diphthongs in "day", "my", "go", "now" and "boy". sherpa-onnx's own lexicon path skips any word its word list
//! (`lexicon-us-en.txt`, about 178,000 words) lacks, so a read-aloud note would drop names, plurals and numbers. Here
//! each word is found in that list, or built from a word in it ("wanted" from "want"), or spelled out, or, last of all,
//! sounded out from its letters, so no word is ever left silent.

use std::collections::HashMap;

/// The word list: a word to its phonemes, run together ("tulip" to "tˈuləp").
#[derive(Default)]
pub struct Lexicon {
    words: HashMap<String, String>,
}

impl Lexicon {
    /// Read the list: one word a line, then its phonemes, each a token on its own ("tulip t ˈ u l ə p").
    #[must_use]
    pub fn parse(text: &str) -> Lexicon {
        let mut words = HashMap::new();
        for line in text.lines() {
            let mut parts = line.split_whitespace();
            let (Some(word), Some(first)) = (parts.next(), parts.next()) else { continue };
            let sounds: String = std::iter::once(first).chain(parts).collect();
            words.entry(word.to_lowercase()).or_insert(sounds);
        }
        Lexicon { words }
    }

    fn get(&self, word: &str) -> Option<&str> {
        self.words.get(word).map(String::as_str)
    }

    /// One word's phonemes: from the list, built from a word in it, spelled out (short capitals, "PDF"), or sounded out.
    #[must_use]
    pub fn word(&self, word: &str) -> String {
        let lower = word.to_lowercase();
        if let Some(found) = self.get(&lower) {
            return found.to_owned();
        }
        if (2..=5).contains(&word.chars().count()) && word.chars().all(|c| c.is_ascii_uppercase()) {
            return self.spell(&lower);
        }
        if let Some(built) = self.inflected(&lower) {
            return built;
        }
        if let Some(both) = self.compound(&lower) {
            return both;
        }
        sound_out(&lower)
    }

    fn spell(&self, word: &str) -> String {
        word.chars().map(|c| if c == 'a' { "ˈA".to_owned() } else { self.get(&c.to_string()).map_or_else(|| sound_out(&c.to_string()), str::to_owned) }).collect::<Vec<_>>().join(" ")
    }

    /// A word made from one in the list with an ending English adds: -'s, -s, -es, -ies, -ed, -ing, -ly, -er, -est.
    fn inflected(&self, word: &str) -> Option<String> {
        let stem = |s: &str| -> Option<String> { self.get(s).map(str::to_owned).or_else(|| self.compound(s)) };
        let try_stems = |cut: &str, extra: &[&str]| -> Option<String> {
            let base = word.strip_suffix(cut)?;
            if base.chars().count() < 2 {
                return None;
            }
            let mut tries = vec![base.to_owned()];
            for e in extra {
                tries.push(format!("{base}{e}"));
            }
            // A doubled last letter ("stopped", "running").
            let chars: Vec<char> = base.chars().collect();
            if chars.len() >= 3 && chars[chars.len() - 1] == chars[chars.len() - 2] {
                tries.push(chars[..chars.len() - 1].iter().collect());
            }
            tries.iter().find_map(|t| stem(t))
        };
        if let Some(base) = word.strip_suffix("'s").or_else(|| word.strip_suffix('\'')) {
            return self.get(base).map(plural).or_else(|| (!base.is_empty()).then(|| plural(&self.word(base))));
        }
        if let Some(s) = word.strip_suffix("ies").filter(|b| b.chars().count() >= 2).and_then(|b| stem(&format!("{b}y"))) {
            return Some(plural(&s));
        }
        if let Some(s) = try_stems("es", &[]) {
            return Some(plural(&s));
        }
        if !word.ends_with("ss") {
            if let Some(s) = try_stems("s", &[]) {
                return Some(plural(&s));
            }
        }
        if let Some(s) = word.strip_suffix("ied").filter(|b| b.chars().count() >= 2).and_then(|b| stem(&format!("{b}y"))) {
            return Some(format!("{s}d"));
        }
        if let Some(s) = try_stems("ed", &["e"]) {
            return Some(past(&s));
        }
        if let Some(s) = try_stems("ing", &["e"]) {
            return Some(format!("{s}ɪŋ"));
        }
        if let Some(s) = word.strip_suffix("ily").filter(|b| b.chars().count() >= 2).and_then(|b| stem(&format!("{b}y"))) {
            return Some(format!("{}əli", s.strip_suffix('i').unwrap_or(&s)));
        }
        if let Some(s) = try_stems("ly", &["le"]) {
            return Some(format!("{s}li"));
        }
        if let Some(s) = try_stems("est", &["e"]) {
            return Some(format!("{s}ᵻst"));
        }
        if let Some(s) = try_stems("er", &["e"]) {
            return Some(format!("{s}əɹ"));
        }
        None
    }

    /// Two words from the list run together ("notebook", "worktime"), each at least three letters, the longest first
    /// part tried first. The second keeps only lighter stress.
    fn compound(&self, word: &str) -> Option<String> {
        let chars: Vec<char> = word.chars().collect();
        if chars.len() < 6 || !chars.iter().all(char::is_ascii_alphabetic) {
            return None;
        }
        (3..=chars.len() - 3).rev().find_map(|at| {
            let (a, b): (String, String) = (chars[..at].iter().collect(), chars[at..].iter().collect());
            Some(format!("{}{}", self.get(&a)?, self.get(&b)?.replace('ˈ', "ˌ")))
        })
    }
}

const VOICELESS: &[char] = &['p', 't', 'k', 'f', 'θ'];
const HISSING: &[char] = &['s', 'z', 'ʃ', 'ʒ', 'ʧ', 'ʤ'];

fn last_sound(s: &str) -> char {
    s.chars().rev().find(|c| !matches!(c, 'ˈ' | 'ˌ' | 'ː')).unwrap_or(' ')
}

/// The -s ending: "s" after a voiceless sound, "ᵻz" after a hissing one, "z" otherwise.
fn plural(s: &str) -> String {
    let last = last_sound(s);
    if HISSING.contains(&last) {
        format!("{s}ᵻz")
    } else if VOICELESS.contains(&last) {
        format!("{s}s")
    } else {
        format!("{s}z")
    }
}

/// The -ed ending: "ᵻd" after t or d, "t" after a voiceless sound, "d" otherwise.
fn past(s: &str) -> String {
    let last = last_sound(s);
    if matches!(last, 't' | 'd' | 'ɾ') {
        format!("{}ᵻd", s.strip_suffix('ɾ').map_or_else(|| s.to_owned(), |b| format!("{b}t")))
    } else if VOICELESS.contains(&last) || matches!(last, 's' | 'ʃ' | 'ʧ') {
        format!("{s}t")
    } else {
        format!("{s}d")
    }
}

/// Sounding out a word no list has, from its letters: the common English spellings, longest first, with the stress on
/// the first vowel. Rough, but it says a name rather than skipping it.
#[must_use]
pub fn sound_out(word: &str) -> String {
    const RULES: &[(&str, &str)] = &[
        ("tion", "ʃən"), ("sion", "ʒən"), ("ough", "O"), ("augh", "ɔ"), ("eigh", "A"), ("igh", "I"), ("tch", "ʧ"),
        ("sch", "sk"), ("que", "k"), ("ph", "f"), ("sh", "ʃ"), ("ch", "ʧ"), ("th", "θ"), ("wh", "w"), ("ck", "k"),
        ("ng", "ŋ"), ("qu", "kw"), ("kn", "n"), ("wr", "ɹ"), ("gh", "ɡ"), ("ee", "i"), ("ea", "i"), ("ie", "i"),
        ("oo", "u"), ("ou", "W"), ("ow", "O"), ("oi", "Y"), ("oy", "Y"), ("ai", "A"), ("ay", "A"), ("au", "ɔ"),
        ("aw", "ɔ"), ("ei", "A"), ("ey", "A"), ("eu", "ju"), ("ew", "ju"), ("ue", "u"), ("oa", "O"), ("ar", "ɑɹ"),
        ("or", "ɔɹ"), ("er", "əɹ"), ("ir", "ɜɹ"), ("ur", "ɜɹ"), ("a", "æ"), ("e", "ɛ"), ("i", "ɪ"), ("o", "ɑ"),
        ("u", "ʌ"), ("y", "i"), ("b", "b"), ("c", "k"), ("d", "d"), ("f", "f"), ("g", "ɡ"), ("h", "h"), ("j", "ʤ"),
        ("k", "k"), ("l", "l"), ("m", "m"), ("n", "n"), ("p", "p"), ("q", "k"), ("r", "ɹ"), ("s", "s"), ("t", "t"),
        ("v", "v"), ("w", "w"), ("x", "ks"), ("z", "z"),
    ];
    const VOWELS: &[char] = &['æ', 'ɛ', 'ɪ', 'ɑ', 'ʌ', 'i', 'u', 'ə', 'ɜ', 'ɔ', 'A', 'I', 'O', 'W', 'Y'];
    let letters: Vec<char> = word.chars().filter(char::is_ascii_alphabetic).map(|c| c.to_ascii_lowercase()).collect();
    let mut out = String::new();
    let mut i = 0;
    while i < letters.len() {
        let rest: String = letters[i..].iter().collect();
        // A silent e at the end ("cake"), and a long vowel before consonant + e ("Mobius" stays short; "time" is long).
        if rest == "e" && i > 1 {
            break;
        }
        let long = letters.len() >= 3 && i + 2 == letters.len() - 1 && letters[letters.len() - 1] == 'e' && !"aeiou".contains(letters[i + 1]);
        let Some((spelling, sound)) = RULES.iter().find(|(s, _)| rest.starts_with(s)) else {
            i += 1;
            continue;
        };
        let sound = match (long, *spelling) {
            (true, "a") => "A",
            (true, "e") => "i",
            (true, "i" | "y") => "I",
            (true, "o") => "O",
            (true, "u") => "u",
            _ => sound,
        };
        // A vowel letter at the end of a syllable before another vowel sounds long ("Mobius": mO-bi-əs).
        let next_vowel = letters.get(i + spelling.len()).is_some_and(|c| "aeiou".contains(*c));
        let sound = match (*spelling, next_vowel) {
            ("o", false) if letters.get(i + 2).is_some_and(|c| "aeiouy".contains(*c)) && letters.get(i + 1).is_some_and(|c| !"aeiouy".contains(*c)) => "O",
            ("i", true) => "i",
            ("u", true) | ("u", false) if i > 0 && i + 1 < letters.len() && letters.get(i + 1) == Some(&'s') && i + 2 == letters.len() => "ə",
            _ => sound,
        };
        out.push_str(sound);
        i += spelling.len();
    }
    match out.char_indices().find(|(_, c)| VOWELS.contains(c)) {
        Some((at, _)) => format!("{}ˈ{}", &out[..at], &out[at..]),
        None => out,
    }
}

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

const ONES: [&str; 20] = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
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
        if c.get(at) == Some(&'s') && ends(c, at + 1) && value % 10 == 0 && ((n == 4 && (1100..=2090).contains(&value)) || (n == 2 && value >= 20 && after_the)) {
            let said = if value % 1000 == 0 { count_words(value) } else { number_words(&whole) };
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
    if lead.is_empty() && points <= 1 && matches!(c.get(at), Some('-' | '–')) && (i == 0 || !matches!(all[i - 1], '-' | '–' | '/')) {
        if let Some((_, n, _)) = digits(rest(at + 1)) {
            if !matches!(c.get(at + 1 + n), Some('-' | '–' | '/')) {
                return Some((format!("{said} to"), at + 1));
            }
        }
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

/// Punctuation Kokoro knows (its tokens.txt), which shapes the pauses and the tune.
const MARKS: &[char] = &[';', ':', ',', '.', '!', '?', '—', '…', '"', '(', ')', '“', '”'];

/// Short words with a full stop that are read in full, and don't end a sentence.
const TITLES: [(&str, &str); 9] =
    [("dr", "doctor"), ("mr", "mister"), ("mrs", "missus"), ("ms", "miz"), ("prof", "professor"), ("st", "saint"), ("mt", "mount"), ("jr", "junior"), ("vs", "versus")];

/// A text as sentences of phonemes, each at most `max_chars` long, for one generation at a time.
#[must_use]
pub fn sentences(lexicon: &Lexicon, text: &str) -> Vec<String> {
    let text = in_words(&text.replace(['’', '‘'], "'")).replace(" - ", " — ").replace("--", "—");
    let mut out = Vec::new();
    let mut now = String::new();
    let push_word = |now: &mut String, sounds: &str| {
        if !now.is_empty() && !now.ends_with(['(', '“']) {
            now.push(' ');
        }
        now.push_str(sounds);
    };
    let say_words = |now: &mut String, words: &str| {
        for w in words.split_whitespace() {
            push_word(now, &lexicon.word(w));
        }
    };
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c.is_alphabetic() {
            let start = i;
            while i < chars.len() && (chars[i].is_alphabetic() || (chars[i] == '\'' && chars.get(i + 1).is_some_and(|n| n.is_alphabetic()))) {
                i += 1;
            }
            let word: String = chars[start..i].iter().collect();
            // "Dr. Chen" is read "Doctor Chen", without the stop of a sentence's end.
            if chars.get(i) == Some(&'.') {
                if let Some((_, full)) = TITLES.iter().find(|(short, _)| short.eq_ignore_ascii_case(&word)) {
                    i += 1;
                    say_words(&mut now, full);
                    continue;
                }
            }
            push_word(&mut now, &lexicon.word(&word));
            continue;
        }
        if c.is_ascii_digit() {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_digit() || (chars[i] == ',' && chars.get(i + 1).is_some_and(char::is_ascii_digit) && chars.get(i + 3).is_some_and(char::is_ascii_digit))) {
                i += 1;
            }
            let whole: String = chars[start..i].iter().filter(|c| c.is_ascii_digit()).collect();
            // "1,905" is a count, "1905" a year.
            let words = if chars[start..i].contains(&',') { whole.parse().map_or_else(|_| number_words(&whole), count_words) } else { number_words(&whole) };
            say_words(&mut now, &words);
            if chars.get(i) == Some(&'.') && chars.get(i + 1).is_some_and(char::is_ascii_digit) {
                i += 1;
                let start = i;
                while i < chars.len() && chars[i].is_ascii_digit() {
                    i += 1;
                }
                push_word(&mut now, &lexicon.word("point"));
                for d in &chars[start..i] {
                    push_word(&mut now, &lexicon.word(ONES[d.to_digit(10).unwrap_or(0) as usize]));
                }
            }
            if chars.get(i) == Some(&'%') {
                push_word(&mut now, &lexicon.word("percent"));
                i += 1;
            }
            continue;
        }
        if MARKS.contains(&c) {
            if c == '(' || c == '“' {
                push_word(&mut now, &c.to_string());
            } else {
                now.push(c);
            }
            if matches!(c, '.' | '!' | '?' | '…') && !now.trim().is_empty() {
                out.push(std::mem::take(&mut now));
            }
        } else if c == '&' {
            push_word(&mut now, &lexicon.word("and"));
        } else if c == '\n' && chars.get(i + 1) == Some(&'\n') && !now.trim().is_empty() {
            if !now.ends_with(MARKS) {
                now.push('.');
            }
            out.push(std::mem::take(&mut now));
        }
        i += 1;
    }
    if !now.trim().is_empty() {
        out.push(now);
    }
    out.into_iter().map(|s| s.trim().to_owned()).filter(|s| s.chars().any(char::is_alphabetic)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list() -> Lexicon {
        Lexicon::parse("tulip t ˈ u l ə p\nwant w ˈ ɑ n t\nwalk w ˈ ɔ k\nbox b ˈ ɑ k s\nnote n ˈ O t\nbook b ˈ ʊ k\nthe ð i\nplant p l ˈ æ n t\nstop s t ˈ ɑ p\ncity s ˈ ɪ ɾ i\nmake m ˈ A k\np p ˈ i\nd d ˈ i\nf ˈ ɛ f\npoint p ˈ Y n t\nfive f ˈ I v\nand ˈ æ n d\npercent p ə ɹ s ˈ ɛ n t\n")
    }

    #[test]
    fn a_word_in_the_list_is_read_from_it() {
        assert_eq!(list().word("Tulip"), "tˈuləp");
    }

    #[test]
    fn endings_are_added_to_a_word_in_the_list() {
        let l = list();
        assert_eq!(l.word("tulips"), "tˈuləps");
        assert_eq!(l.word("boxes"), "bˈɑksᵻz");
        assert_eq!(l.word("notes"), "nˈOts");
        assert_eq!(l.word("wanted"), "wˈɑntᵻd");
        assert_eq!(l.word("walked"), "wˈɔkt");
        assert_eq!(l.word("stopped"), "stˈɑpt");
        assert_eq!(l.word("making"), "mˈAkɪŋ");
        assert_eq!(l.word("cities"), "sˈɪɾiz");
        assert_eq!(l.word("tulip's"), "tˈuləps");
    }

    #[test]
    fn two_words_run_together_are_both_said() {
        assert_eq!(list().word("notebook"), "nˈOtbˌʊk");
    }

    #[test]
    fn short_capitals_are_spelled_out() {
        assert_eq!(list().word("PDF"), "pˈi dˈi ˈɛf");
    }

    #[test]
    fn a_word_no_list_has_is_sounded_out_not_skipped() {
        let mobius = list().word("Mobius");
        assert!(mobius.starts_with("mˈO"), "{mobius}");
        assert!(mobius.ends_with("s"), "{mobius}");
        assert_eq!(sound_out("time"), "tˈIm");
        assert_eq!(sound_out("shop"), "ʃˈɑp");
        assert!(!sound_out("Zyx").is_empty());
    }

    #[test]
    fn numbers_and_years_are_said_as_people_say_them() {
        assert_eq!(number_words("0"), "zero");
        assert_eq!(number_words("42"), "forty two");
        assert_eq!(number_words("1200"), "one thousand two hundred");
        assert_eq!(count_words(1905), "one thousand nine hundred five");
        assert_eq!(number_words("12000"), "twelve thousand");
        assert_eq!(number_words("2027"), "twenty twenty seven");
        assert_eq!(number_words("1905"), "nineteen oh five");
        assert_eq!(number_words("2005"), "two thousand five");
        assert_eq!(number_words("1000000"), "one million");
        assert_eq!(number_words("1234567890123456"), "one two three four five six seven eight nine zero one two three four five six");
    }

    #[test]
    fn a_text_becomes_sentences_with_their_punctuation() {
        let l = list();
        let got = sentences(&l, "Plant the tulips. The 5% point, and more!\n\nThe box");
        assert_eq!(got.len(), 3, "{got:?}");
        assert_eq!(got[0], "plˈænt ði tˈuləps.");
        assert!(got[1].starts_with("ði fˈIv pəɹsˈɛnt pˈYnt,"), "{}", got[1]);
        assert!(got[1].ends_with('!'));
        assert_eq!(got[2], "ði bˈɑks");
    }

    #[test]
    fn a_decimal_is_read_digit_by_digit_after_point() {
        let got = sentences(&list(), "5.5");
        assert_eq!(got, vec!["fˈIv pˈYnt fˈIv".to_owned()]);
    }

    #[test]
    fn numbers_are_said_with_what_belongs_to_them() {
        for (written, said) in [
            ("It costs $1,284.", "It costs one thousand two hundred eighty four dollars."),
            ("$1, $0.99 and $12.50", "one dollar, ninety nine cents and twelve dollars and fifty cents"),
            ("$2.5M, £3 million, €40k", "two point five million dollars, three million pounds, forty thousand euros"),
            ("Meet at 6:45.", "Meet at six forty five."),
            ("6:05 pm, 6:00, 6:00 PM, 3pm, 14:30", "six oh five p m, six o'clock, six p m, three p m, fourteen thirty"),
            ("By 9 a.m. tomorrow. Or 9 p.m. Then rest.", "By nine a m tomorrow. Or nine p m. Then rest."),
            ("Call 555-0142 or (415) 555-0142.", "Call five five five, zero one four two or four one five, five five five, zero one four two."),
            ("+1 415-555-0142", "plus one, four one five, five five five, zero one four two"),
            ("Due 2026-12-16.", "Due December sixteenth, twenty twenty six."),
            ("12/16/2026 and 16/12/2026", "December sixteenth, twenty twenty six and December sixteenth, twenty twenty six"),
            ("On December 16, 2026 at noon", "On December sixteenth, twenty twenty six at noon"),
            ("May 2026", "May twenty twenty six"),
            ("The 21st, 3rd, 12th and 100th", "The twenty first, third, twelfth and one hundredth"),
            ("the 1990s and the 80s, for 30s", "the nineteen nineties and the eighties, for thirty seconds"),
            ("16GB, 1 km, 5 kg, 250ms, 20%", "sixteen gigabytes, one kilometer, five kilograms, two hundred fifty milliseconds, twenty percent"),
            ("It is -5°C, 10-20 people", "It is minus five degrees Celsius, ten to twenty people"),
            ("Mobius 0.1.30 is 1.5x as fast", "Mobius zero point one point thirty is one point five times as fast"),
            ("1/2 a cup, issue #12", "one half a cup, issue number twelve"),
            ("in 1905 or 2027, 1,905 of them", "in nineteen oh five or twenty twenty seven, one thousand nine hundred five of them"),
        ] {
            assert_eq!(in_words(written), said, "{written}");
        }
    }

    #[test]
    fn short_forms_and_names_do_not_end_a_sentence() {
        for (written, said) in [
            ("Fruit, e.g. apples, i.e. food.", "Fruit, for example apples, that is food."),
            ("Pens, paper, etc. are here. Pens, etc.", "Pens, paper, et cetera are here. Pens, et cetera."),
            ("The U.S. team left the U.S. Then home.", "The U S team left the U S. Then home."),
            ("Open mobius.app and notes.md.", "Open mobius dot app and notes dot md."),
            ("Write to sam@example.com today", "Write to sam at example dot com today"),
            ("Cats vs. dogs", "Cats versus dogs"),
            ("It ended.Then it began.", "It ended.Then it began."),
        ] {
            assert_eq!(in_words(written), said, "{written}");
        }
        assert_eq!(sentences(&list(), "Plant e.g. tulips in the U.S. city.").len(), 1);
    }

    #[test]
    fn what_could_mean_two_things_is_left_to_its_numbers() {
        for (written, said) in [("3/4/2026", "three/four/twenty twenty six"), ("12-34-56", "twelve-thirty four-fifty six"), ("24/7", "twenty four/seven"), ("Room 5 m", "Room five m"), ("B2B and H2O", "B2B and H2O"), ("99:99", "ninety nine:ninety nine")] {
            assert_eq!(in_words(written), said, "{written}");
        }
        for odd in ["$", "#", "-", "1:", "+1 ", "(415", "2026-", "1/", "5 ", "a.", "e.g", "99999999999999999999999", "$99999999999999999999999", "é1ñ", "1,2,3", "0/0/0"] {
            let _ = sentences(&list(), odd);
        }
    }

    #[test]
    fn a_title_is_read_in_full_and_does_not_end_the_sentence() {
        let l = list();
        let got = sentences(&l, "Dr. Box and the box.");
        assert_eq!(got.len(), 1, "{got:?}");
        assert_eq!(got[0].matches('.').count(), 1, "{}", got[0]);
        assert!(got[0].starts_with(&sound_out("doctor")) || got[0].starts_with(&l.word("doctor")), "{}", got[0]);
    }

    #[test]
    fn text_with_no_words_is_nothing_to_say() {
        assert!(sentences(&list(), " ... !! ").is_empty());
    }
}
