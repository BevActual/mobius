//! A model reads pieces of words by number, from a list of its own. Lab shows whole words, so each piece knows which word
//! it is part of.
use crate::Said;
use std::path::Path;
use tokenizers::Tokenizer;

pub struct Words(Tokenizer);

#[derive(Debug, Clone, PartialEq)]
pub struct Piece {
    pub id: u32,
    pub text: String,
    /// Which word of the sentence it belongs to, from 0.
    pub word: usize,
    /// Where it ends in the sentence, in bytes.
    from: usize,
    to: usize,
}

/// The most pieces of a sentence that are looked at: a longer one takes long, and doesn't fit on the page.
pub const LONGEST: usize = 32;

impl Words {
    pub fn read(folder: &Path) -> Said<Words> {
        Tokenizer::from_file(folder.join("tokenizer.json")).map(Words).map_err(|_| "This model’s list of words could not be read.".into())
    }

    pub fn text(&self, id: u32) -> String {
        self.0.decode(&[id], false).unwrap_or_default().replace('\u{fffd}', "·")
    }

    pub fn pieces(&self, sentence: &str) -> Said<Vec<Piece>> {
        if sentence.trim().is_empty() {
            return Err("Write a sentence for it to finish.".into());
        }
        let read = self.0.encode_fast(sentence, false).map_err(|_| "This sentence could not be read.")?;
        // The fast way leaves out where each piece is, so ask again the whole way.
        let read = if read.get_offsets().iter().all(|o| *o == (0, 0)) { self.0.encode(sentence, false).map_err(|_| "This sentence could not be read.")? } else { read };
        if read.get_ids().is_empty() {
            return Err("Write a sentence for it to finish.".into());
        }
        if read.get_ids().len() > LONGEST {
            return Err("That is too long to look into. Keep it to about twenty words.".into());
        }
        let (mut out, mut word): (Vec<Piece>, usize) = (Vec::new(), 0);
        for (id, (from, to)) in read.get_ids().iter().zip(read.get_offsets()) {
            let text = self.text(*id);
            if out.last().is_some_and(|before| starts_word(&before.text, &text)) {
                word += 1;
            }
            out.push(Piece { id: *id, text, word, from: *from, to: *to });
        }
        Ok(out)
    }

    /// The sentence with one of its words changed for another, and which piece ends that word in it.
    pub fn instead(&self, sentence: &str, pieces: &[Piece], word: usize, other: &str) -> Said<(String, usize)> {
        let gone = "The word that was nudged is no longer in the sentence.";
        let first = pieces.iter().find(|p| p.word == word).ok_or(gone)?;
        let last = pieces.iter().rfind(|p| p.word == word).ok_or(gone)?;
        let (Some(before), Some(was), Some(after)) = (sentence.get(..first.from), sentence.get(first.from..last.to), sentence.get(last.to..)) else { return Err(gone.into()) };
        let space = &was[..was.len() - was.trim_start().len()];
        let put = format!("{before}{space}{}", other.trim());
        let end = put.len();
        let said = put + after;
        let there = self.pieces(&said)?.iter().rposition(|p| p.to <= end).ok_or("That word could not be read.")?;
        Ok((said, there))
    }
}

fn starts_word(before: &str, now: &str) -> bool {
    let joins = |c: char| c.is_alphanumeric() || c == '\'' || c == '’' || c == '·';
    let apart = |c: char| ('\u{2e80}'..='\u{d7ff}').contains(&c);
    match (before.chars().last(), now.chars().next()) {
        (Some(a), Some(b)) => !joins(a) || !joins(b) || apart(a) || apart(b),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pieces_join_into_words() {
        for (before, now, starts) in [("Port", "ugal", false), ("don", "'t", false), ("of", " France", true), ("France", ".", true), ("(", "see", true), ("東", "京", true)] {
            assert_eq!(starts_word(before, now), starts, "{before}{now}");
        }
    }
}
