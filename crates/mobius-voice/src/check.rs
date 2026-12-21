//! Listening back to a line before it is played. Nano sometimes slips ("that link didn't open" heard as "that
//! linked in no pin"), more in some voices than others, and a slip is a different draw from the same model: another
//! seed reads it right. So each take is written down by the listening model and compared with what was meant; a
//! take with a slip is read again, and the take with the fewest slips is kept.

/// How many takes a line gets at most: about half of Nano's lines with a hard word are right first time, so a second
/// and a third take bring that near nine in ten, for a second or two more on the lines that need them.
pub const TAKES: usize = 3;

/// Sounds the listening model writes for a laugh, a sigh or a pause, which are not slips.
const FILLERS: [&str; 9] = ["ha", "haha", "hmm", "mm", "mmm", "hm", "um", "uh", "ah"];

/// The words of `text` as a listening model would write them: numbers in words, tags and punctuation gone, fillers
/// left out, lower case.
#[must_use]
pub fn words(text: &str) -> Vec<String> {
    let mut plain = String::new();
    let mut depth = 0usize;
    for c in text.chars() {
        match c {
            '[' => depth += 1,
            ']' => depth = depth.saturating_sub(1),
            _ if depth == 0 => plain.push(c),
            _ => {}
        }
    }
    let said = crate::numbers::in_words(&plain).to_lowercase().replace(['’', '\''], "");
    said.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty() && !FILLERS.contains(w)).map(str::to_owned).collect()
}

/// How many words were heard wrong, added or left out: the word edit distance between what was meant and what was
/// heard.
#[must_use]
pub fn slips(meant: &str, heard: &str) -> usize {
    let (a, b) = (words(meant), words(heard));
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.iter().enumerate() {
        let mut last = row[0];
        row[0] = i + 1;
        for (j, y) in b.iter().enumerate() {
            let here = row[j + 1];
            row[j + 1] = (row[j + 1] + 1).min(row[j] + 1).min(last + usize::from(x != y));
            last = here;
        }
    }
    row[b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_tags_fillers_and_punctuation_are_not_slips() {
        assert_eq!(slips("Done! I renamed all twelve photos. [laugh] That took a while.", "Done. I renamed all 12 photos. Ha ha ha. That took a while."), 0);
        assert_eq!(slips("Hmm, that link didn't open.", "That link didnt open"), 0);
    }

    #[test]
    fn a_wrong_word_a_missing_one_and_an_extra_one_each_count() {
        assert_eq!(slips("that link didn't open", "that linked in no pin"), 4);
        assert_eq!(slips("put them in the trip folder", "put them in the trick folder"), 1);
        assert_eq!(slips("I renamed all of them", "renamed all of them"), 1);
        assert_eq!(slips("it took a while", "it took a long while"), 1);
    }
}
