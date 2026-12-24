//! Listening back to a line before it is played. Nano sometimes slips ("that link didn't open" heard as "that
//! linked in no pin"), more in some voices than others, and a slip is a different draw from the same model: another
//! seed reads it right. So each take is written down by the listening model and compared with what was meant; a
//! take with a slip is read again, and the take with the fewest slips is kept. Of a line of several sentences only
//! those with a slip are read again, and put in their place in the line.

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
    slips_in(&[meant], heard).iter().sum()
}

/// The slips in each of these sentences, read one after another as one line: the fewest there can be in all, each
/// given to the sentence it fell in. A word too many counts for the sentence it follows.
#[must_use]
pub fn slips_in(sentences: &[&str], heard: &str) -> Vec<usize> {
    let mut found = vec![0; sentences.len()];
    let meant: Vec<(usize, String)> = sentences.iter().enumerate().flat_map(|(n, s)| words(s).into_iter().map(move |w| (n, w))).collect();
    let heard = words(heard);
    // The usual table: `far[i][j]` slips between the first i words meant and the first j heard.
    let mut far = vec![vec![0usize; heard.len() + 1]; meant.len() + 1];
    for (i, row) in far.iter_mut().enumerate() {
        row[0] = i;
    }
    if let Some(first) = far.first_mut() {
        *first = (0..=heard.len()).collect();
    }
    for i in 1..=meant.len() {
        for j in 1..=heard.len() {
            far[i][j] = (far[i - 1][j] + 1).min(far[i][j - 1] + 1).min(far[i - 1][j - 1] + usize::from(meant[i - 1].1 != heard[j - 1]));
        }
    }
    let (mut i, mut j) = (meant.len(), heard.len());
    while i > 0 || j > 0 {
        let here = far[i][j];
        let sentence = if i > 0 { meant[i - 1].0 } else { 0 };
        if i > 0 && j > 0 && here == far[i - 1][j - 1] + usize::from(meant[i - 1].1 != heard[j - 1]) {
            if meant[i - 1].1 != heard[j - 1] {
                found[sentence] += 1;
            }
            (i, j) = (i - 1, j - 1);
            continue;
        }
        if let Some(n) = found.get_mut(sentence) {
            *n += 1;
        }
        if i > 0 && here == far[i - 1][j] + 1 { i -= 1 } else { j -= 1 }
    }
    found
}

/// The sentences of a line that can each be read again alone: one of fewer than three words stays with the one before
/// it. A line with tags is one piece, as a tag can hold for all that follows it.
#[must_use]
pub fn sentences(line: &str) -> Vec<&str> {
    let line = line.trim();
    if line.contains('[') {
        return vec![line];
    }
    let mut found: Vec<&str> = Vec::new();
    let (mut from, mut last) = (0, 0);
    let mut before = ' ';
    let mut ends: Vec<usize> = Vec::new();
    for (at, c) in line.char_indices() {
        if c.is_whitespace() && matches!(before, '.' | '!' | '?' | '…') {
            ends.push(at);
        }
        before = c;
    }
    ends.push(line.len());
    for end in ends {
        let piece = line[from..end].trim();
        if words(piece).len() < 3 && !found.is_empty() {
            found.pop();
            found.push(line[last..end].trim());
        } else {
            last = from;
            found.push(piece);
        }
        from = end;
    }
    // A short opening ("Done!") goes with what follows it.
    if found.len() > 1 && words(found[0]).len() < 3 {
        let end = line.find(found[1]).map_or(line.len(), |at| at + found[1].len());
        found.splice(0..2, [&line[..end]]);
    }
    found
}

/// The shortest silence taken for the end of a sentence.
const REST_SECONDS: f32 = 0.12;

/// Where each of these sentences ends in the sound of all of them, in samples, the last one left out: in the middle of
/// a silence, near where its share of the letters says. None when a silence is missing where one should be.
#[must_use]
#[allow(clippy::cast_precision_loss, clippy::cast_possible_truncation, clippy::cast_sign_loss)]
pub fn ends(samples: &[f32], sentences: &[&str], sample_rate: i32) -> Option<Vec<usize>> {
    let frame = usize::try_from(sample_rate).ok()? / 100;
    let loud: Vec<f32> = samples.chunks(frame).map(|c| (c.iter().map(|s| s * s).sum::<f32>() / c.len() as f32).sqrt()).collect();
    let mut sorted = loud.clone();
    sorted.sort_by(f32::total_cmp);
    let quiet = sorted.get(sorted.len() * 9 / 10)? * 0.06;
    // Each silence inside the sound, as frames.
    let mut rests: Vec<(usize, usize)> = Vec::new();
    let mut since = None;
    for (n, level) in loud.iter().enumerate() {
        match (*level < quiet, since) {
            (true, None) => since = Some(n),
            (false, Some(from)) => {
                if from > 0 && (n - from) as f32 / 100.0 >= REST_SECONDS {
                    rests.push((from, n));
                }
                since = None;
            }
            _ => {}
        }
    }
    let letters: Vec<usize> = sentences.iter().map(|s| s.chars().count()).collect();
    let all = letters.iter().sum::<usize>().max(1) as f32;
    // Off by at most a third of the shorter neighbour, and a longer silence is worth a little distance.
    let mut done = 0usize;
    let mut from = 0usize;
    let mut found = Vec::new();
    for pair in letters.windows(2) {
        done += pair[0];
        let due = done as f32 / all * loud.len() as f32;
        let reach = (pair[0].min(pair[1]) as f32 / all * loud.len() as f32 / 3.0).max(40.0);
        let cost = |(a, b): &(usize, usize)| ((a + b) as f32 / 2.0 - due).abs() - 2.0 * (b - a).min(60) as f32;
        let best = rests.iter().filter(|(a, b)| *a >= from && ((a + b) as f32 / 2.0 - due).abs() <= reach).min_by(|x, y| cost(x).total_cmp(&cost(y)))?;
        from = best.1;
        found.push((best.0 + best.1) / 2 * frame);
    }
    Some(found)
}

/// Where the sound in `samples` starts and ends, without the silence around it.
fn heard_part(samples: &[f32]) -> std::ops::Range<usize> {
    let quiet = samples.iter().fold(0f32, |most, s| most.max(s.abs())) * 0.02;
    let from = samples.iter().position(|s| s.abs() > quiet).unwrap_or(0);
    from..samples.iter().rposition(|s| s.abs() > quiet).map_or(from, |n| n + 1)
}

/// `new` in the place of `old`, a stretch of a line, with the silences `old` had around it.
#[must_use]
pub fn in_place(old: &[f32], new: &[f32]) -> Vec<f32> {
    let kept = heard_part(old);
    [&old[..kept.start], &new[heard_part(new)], &old[kept.end..]].concat()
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

    #[test]
    fn each_slip_counts_for_the_sentence_it_fell_in() {
        let line = ["The train is on time.", "Your meeting moved to Thursday.", "Take a coat."];
        assert_eq!(slips_in(&line, "The train is on time. Your meeting moved to Thursday. Take a coat."), [0, 0, 0]);
        assert_eq!(slips_in(&line, "The train is on time. You're eating moved to Thursday. Take a goat."), [0, 2, 1]);
        assert_eq!(slips_in(&line, "The train is on time. Your meeting moved to."), [0, 1, 3]);
        assert_eq!(slips_in(&line, ""), [5, 5, 3]);
        assert_eq!(slips_in(&["Hm."], "one two"), [2]);
    }

    #[test]
    fn a_line_is_cut_into_sentences_long_enough_to_read_alone() {
        assert_eq!(sentences("It might rain. Take a coat with you! Is that all right?"), ["It might rain.", "Take a coat with you!", "Is that all right?"]);
        assert_eq!(sentences("Done! I moved it to Tuesday. All right? The rest stays."), ["Done! I moved it to Tuesday. All right?", "The rest stays."]);
        assert_eq!(sentences("I moved it. [slow] The rest stays as it is."), ["I moved it. [slow] The rest stays as it is."]);
        assert_eq!(sentences("Ready."), ["Ready."]);
        assert_eq!(sentences(""), [""]);
    }

    #[test]
    fn a_sentence_ends_in_the_silence_near_its_share_and_is_replaced_between_its_own_silences() {
        let tone = |seconds: usize| (0..24_000 * seconds).map(|n| if n % 40 < 20 { 0.3 } else { -0.3 }).collect::<Vec<f32>>();
        let still = |hundredths: usize| vec![0.0; 240 * hundredths];
        // Two seconds with a breath in the middle, then a sentence's end, then two more.
        let sound = [tone(1), still(13), tone(1), still(40), tone(2)].concat();
        let two = ["This is ten words.", "And so is this one"];
        let at = ends(&sound, &two, 24_000).unwrap_or_default();
        assert_eq!(at.len(), 1);
        assert!((at[0] as i64 - (24_000 * 2 + 240 * 33)).abs() <= 240 * 2, "{at:?}");
        assert!(ends(&tone(4), &two, 24_000).is_none(), "no silence, no cut");
        let old = [still(5), tone(1), still(20)].concat();
        assert_eq!(in_place(&old, &[still(30), tone(2), still(2)].concat()).len(), 240 * 25 + 48_000);
        assert_eq!(in_place(&still(5), &[]).len(), 240 * 5);
    }
}
