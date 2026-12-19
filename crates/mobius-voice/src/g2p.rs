//! Words to the sounds Kokoro speaks, without espeak-ng (GPL-3.0, which sherpa-onnx 2.0 dropped).
//!
//! Kokoro reads phonemes in misaki's alphabet (Apache-2.0): `ˈ` and `ˌ` mark stress, and `A I O W Y` stand for the
//! diphthongs in "day", "my", "go", "now" and "boy". sherpa-onnx's own lexicon path skips any word its word list
//! (`lexicon-us-en.txt`, about 178,000 words) lacks, so a read-aloud note would drop names, plurals and numbers. Here
//! each word is found in that list, or built from a word in it ("wanted" from "want"), or spelled out, or, last of all,
//! sounded out from its letters, so no word is ever left silent.

use std::collections::HashMap;

pub use crate::numbers::{ONES, count_words, in_words, number_words};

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
