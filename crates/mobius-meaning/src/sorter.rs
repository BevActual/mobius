//! Sorts an email by what it is about, without a language model (docs/design/small-helpers.md). What the sums are
//! multiplied by was fitted in the cloud on 240 made-up emails; none of them was anyone's.
use crate::{Row, alike};
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

#[derive(Deserialize)]
struct Fitted { groups: [String; 3], weights: [Row; 3], start: [f32; 3], sure: f32 }

fn fitted() -> Option<&'static Fitted> {
    static MADE: OnceLock<Option<Fitted>> = OnceLock::new();
    MADE.get_or_init(|| serde_json::from_str(include_str!("mail_sorter.json")).ok()).as_ref()
}

/// The group an email seems to belong to (`reply`, `later` or `archive`), and whether that is clear enough to go by.
#[must_use]
pub fn sort(row: &[f32]) -> Option<(&'static str, bool)> {
    let f = fitted()?;
    if row.len() != f.weights[0].len() { return None }
    let said: Vec<f32> = f.weights.iter().zip(f.start).map(|(w, b)| (alike(w, row) + b).exp()).collect();
    let best = (0..said.len()).max_by(|a, b| said[*a].total_cmp(&said[*b]))?;
    Some((f.groups[best].as_str(), said[best] / said.iter().sum::<f32>() >= f.sure))
}

/// An email the person put in another group: who sent it, what it is about, and where it went.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Moved { from: String, row: Row, group: String }

/// What was learned from the person's own moves, kept only where they said yes to it. An email goes the way of an
/// earlier one from the same sender that is nearly the same, and of nothing else: fitting everything again around a few
/// moves made other emails worse in every try.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Learned { moves: Vec<Moved> }

const NEARLY_THE_SAME: f32 = 0.9;
const MOST: usize = 500;

impl Learned {
    pub fn add(&mut self, from: &str, row: Row, group: &str) {
        self.moves.push(Moved { from: from.to_lowercase(), row, group: group.to_owned() });
        let over = self.moves.len().saturating_sub(MOST);
        self.moves.drain(..over);
    }
    /// Where the person put the one most like this; the newest of equals.
    #[must_use]
    pub fn group(&self, from: &str, row: &[f32]) -> Option<&str> {
        let from = from.to_lowercase();
        self.moves.iter().filter(|m| m.from == from).map(|m| (alike(&m.row, row), m)).filter(|(near, _)| *near >= NEARLY_THE_SAME).max_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, m)| m.group.as_str())
    }
    #[must_use]
    pub fn len(&self) -> usize { self.moves.len() }
    #[must_use]
    pub fn is_empty(&self) -> bool { self.moves.is_empty() }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn what_was_fitted_is_whole_and_a_row_of_another_model_is_not_sorted() {
        let f = fitted().unwrap();
        assert!(f.weights.iter().all(|w| w.len() == 384));
        // An email lying the way one group's numbers point is clearly that one's; one that leans no way is not clear.
        for (i, w) in f.weights.iter().enumerate() {
            assert_eq!(sort(&crate::one_long(w.clone())), Some((f.groups[i].as_str(), true)));
        }
        assert!(!sort(&[0.0; 384]).unwrap().1);
        assert_eq!(sort(&[1.0, 0.0]), None);
    }

    #[test]
    fn a_move_is_followed_only_by_nearly_the_same_from_the_same_sender_and_the_newest_counts() {
        let mut l = Learned::default();
        l.add("News@Bench.example", vec![1.0, 0.0], "archive");
        assert_eq!(l.group("news@bench.example", &[0.95, 0.31]), Some("archive"));
        assert_eq!(l.group("news@bench.example", &[0.6, 0.8]), None);
        assert_eq!(l.group("tom@example.com", &[1.0, 0.0]), None);
        l.add("news@bench.example", vec![1.0, 0.0], "later");
        assert_eq!(l.group("news@bench.example", &[1.0, 0.0]), Some("later"));
        for _ in 0..600 { l.add("a@b.c", vec![1.0], "later"); }
        assert_eq!(l.len(), 500);
    }
}
