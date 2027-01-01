//! What Lab asks of a model: what it would say next after each layer, where each head looks, which layers matter, and all of
//! that again with changes. Layers and heads are counted from 1 in questions and answers, as on the page.
use crate::{Said, model::{Model, Number, Recipe, Run}, words::{Piece, Words}};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{path::{Path, PathBuf}, rc::Rc};

/// A change to the model, as Lab's files keep it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Change {
    /// What a layer holds for a word, moved toward what it holds for another: 0 not at all, 1 all the way.
    Nudge { layer: usize, word: usize, toward: String, by: f64 },
    /// A head that brings nothing.
    HeadOff { layer: usize, head: usize },
    /// One number of the table that decides where a head looks.
    Number { layer: usize, head: usize, row: usize, column: usize, to: f32 },
}

#[derive(Debug, Deserialize)]
#[serde(tag = "ask", rename_all = "camelCase")]
enum Ask {
    Open { folder: PathBuf },
    /// What it would say next. `whole` for every word of the sentence, and not the last alone.
    See { text: String, #[serde(default)] changes: Vec<Change>, #[serde(default)] whole: bool },
    /// How likely its answer is without each layer.
    Matter { text: String, #[serde(default)] changes: Vec<Change> },
    Heads { text: String, #[serde(default)] changes: Vec<Change>, layer: usize },
    Numbers { layer: usize, head: usize, row: usize, rows: usize, column: usize, columns: usize },
}

struct Open { folder: PathBuf, model: Model, words: Words, /** The last few sentences, run as the model is. */ runs: Vec<(String, Rc<Plain>)> }
struct Plain { pieces: Vec<Piece>, run: Run, /** What it says after each layer, and the words likeliest at the end. */ layers: Vec<(u32, f32)>, next: Vec<(u32, f32)> }
/// A nudge needs two sentences, and a few are kept so that going back to one is at once.
const KEPT: usize = 6;
/// The words listed as likely to come next.
const LIKELY: usize = 6;

#[derive(Default)]
pub struct Look { open: Option<Open> }

impl Look {
    /// Answers one question: `{"ok": true, …}`, or `{"ok": false, "message": …}`.
    pub fn answer(&mut self, line: &str) -> Value {
        let answered = serde_json::from_str::<Ask>(line).map_err(|e| format!("Lab’s engine was asked something it doesn’t know: {e}")).and_then(|ask| self.ask(ask));
        match answered {
            Ok(mut value) => { value["ok"] = json!(true); value }
            Err(message) => json!({ "ok": false, "message": message }),
        }
    }

    fn ask(&mut self, ask: Ask) -> Said<Value> {
        if let Ask::Open { folder } = &ask {
            return self.open(folder);
        }
        let o = self.open.as_mut().ok_or("No model is open.")?;
        match ask {
            Ask::Open { .. } => Ok(json!({})),
            Ask::See { text, changes, whole } => o.see(&text, &changes, whole),
            Ask::Matter { text, changes } => o.matter(&text, &changes),
            Ask::Heads { text, changes, layer } => o.heads(&text, &changes, layer),
            Ask::Numbers { layer, head, row, rows, column, columns } => o.numbers(layer, head, (row, rows), (column, columns)),
        }
    }

    fn open(&mut self, folder: &Path) -> Said<Value> {
        if self.open.as_ref().is_none_or(|o| o.folder != folder) {
            // The one before goes first, so that two are never held.
            self.open = None;
            self.open = Some(Open { folder: folder.to_owned(), words: Words::read(folder)?, model: Model::read(folder)?, runs: Vec::new() });
        }
        let m = &self.open.as_ref().ok_or("No model is open.")?.model;
        Ok(json!({ "layers": m.sizes.num_hidden_layers, "heads": m.sizes.num_attention_heads, "words": m.sizes.vocab_size, "numbers": m.count, "rows": m.sizes.head(), "columns": m.sizes.hidden_size }))
    }
}

impl Open {
    fn plain(&mut self, text: &str) -> Said<Rc<Plain>> {
        if let Some(at) = self.runs.iter().position(|(t, _)| t == text) {
            let one = self.runs.remove(at);
            self.runs.push(one);
        } else {
            let pieces = self.words.pieces(text)?;
            let run = self.model.run(&pieces.iter().map(|p| p.id).collect::<Vec<_>>(), &Recipe::default())?;
            let (layers, last) = self.model.says(&self.model.at_the_end(&run)?)?;
            if self.runs.len() >= KEPT { self.runs.remove(0); }
            self.runs.push((text.to_owned(), Rc::new(Plain { pieces, run, layers, next: likely(&last) })));
        }
        self.runs.last().map(|(_, p)| p.clone()).ok_or_else(|| "Nothing was run.".into())
    }

    fn layer(&self, layer: usize) -> Said<usize> {
        layer.checked_sub(1).filter(|l| *l < self.model.sizes.num_hidden_layers).ok_or_else(|| format!("This model has no layer {layer}."))
    }
    fn head(&self, head: usize) -> Said<usize> {
        head.checked_sub(1).filter(|h| *h < self.model.sizes.num_attention_heads).ok_or_else(|| format!("This model has no head {head} in a layer."))
    }

    fn recipe(&mut self, text: &str, changes: &[Change]) -> Said<Recipe> {
        let mut recipe = Recipe::default();
        for change in changes {
            match change {
                Change::Nudge { layer, word, toward, by } => {
                    let (layer, here) = (self.layer(*layer)?, self.plain(text)?);
                    let (said, there) = self.words.instead(text, &here.pieces, *word, toward)?;
                    let other = self.plain(&said)?;
                    let piece = here.pieces.iter().rposition(|p| p.word == *word).ok_or("The word that was nudged is no longer in the sentence.")?;
                    let what = self.model.apart(layer, (&here.run, piece), (&other.run, there), by.clamp(-4.0, 4.0))?;
                    recipe.add.entry(layer).or_default().push((piece, what));
                }
                Change::HeadOff { layer, head } => { let (layer, head) = (self.layer(*layer)?, self.head(*head)?); recipe.heads_off.entry(layer).or_default().insert(head); }
                Change::Number { layer, head, row, column, to } => {
                    let (layer, head) = (self.layer(*layer)?, self.head(*head)?);
                    if !(1..=self.model.sizes.head()).contains(row) || !(1..=self.model.sizes.hidden_size).contains(column) || !to.is_finite() {
                        return Err("That number is outside the table.".into());
                    }
                    recipe.numbers.entry(layer).or_default().push(Number { head, row: row - 1, column: column - 1, to: *to });
                }
            }
        }
        Ok(recipe)
    }

    fn say(&self, (id, chance): (u32, f32)) -> Value {
        json!([self.words.text(id), chance])
    }
    fn see(&mut self, text: &str, changes: &[Change], whole: bool) -> Said<Value> {
        let plain = self.plain(text)?;
        let (layers, next) = if changes.is_empty() && !whole {
            (plain.layers.clone(), plain.next.clone())
        } else {
            let recipe = self.recipe(text, changes)?;
            let run = self.model.again(&plain.run, &recipe)?;
            let (layers, last) = self.model.says(&if whole { run.held[1..].to_vec() } else { self.model.at_the_end(&run)? })?;
            (layers, likely(&last))
        };
        let across = if whole { plain.pieces.len() } else { 1 };
        let said = |all: &[(u32, f32)]| all.iter().map(|x| self.say(*x)).collect::<Vec<_>>();
        Ok(json!({
            "pieces": plain.pieces.iter().map(|p| json!({ "text": p.text, "word": p.word })).collect::<Vec<_>>(),
            "next": said(&next),
            "before": said(if changes.is_empty() { &[] } else { &plain.next }),
            "layers": layers.chunks(across).map(said).collect::<Vec<_>>(),
        }))
    }

    fn matter(&mut self, text: &str, changes: &[Change]) -> Said<Value> {
        let plain = self.plain(text)?;
        let recipe = self.recipe(text, changes)?;
        let run = self.model.again(&plain.run, &recipe)?;
        let ends = (0..self.model.sizes.num_hidden_layers).map(|layer| {
            let off = self.model.again(&run, &Recipe { layer_off: Some(layer), ..recipe.clone() }.after(layer))?;
            self.model.at_the_end(&off)?.pop().ok_or_else(|| "Nothing was run.".to_owned())
        }).collect::<Said<Vec<_>>>()?;
        let (_, last) = self.model.says(&self.model.at_the_end(&run)?)?;
        let (word, chance) = *likely(&last).first().ok_or("It has nothing to say.")?;
        let without = self.model.chance_of(word, &ends)?;
        Ok(json!({ "word": self.words.text(word), "chance": chance, "without": without }))
    }

    fn heads(&mut self, text: &str, changes: &[Change], layer: usize) -> Said<Value> {
        let (plain, layer) = (self.plain(text)?, self.layer(layer)?);
        let recipe = self.recipe(text, changes)?;
        let run = self.model.again(&plain.run, &recipe)?;
        Ok(json!({ "heads": self.model.looks(&run, layer, &recipe)? }))
    }

    fn numbers(&self, layer: usize, head: usize, rows: (usize, usize), columns: (usize, usize)) -> Said<Value> {
        let (layer, head) = (self.layer(layer)?, self.head(head)?);
        let fits = |(from, many): (usize, usize), all: usize| from >= 1 && (1..=200).contains(&many) && from - 1 + many <= all;
        if !fits(rows, self.model.sizes.head()) || !fits(columns, self.model.sizes.hidden_size) {
            return Err("That is outside the table.".into());
        }
        Ok(json!({ "values": self.model.numbers(layer, head, (rows.0 - 1, rows.1), (columns.0 - 1, columns.1))? }))
    }
}

/// The likeliest words, most likely first.
fn likely(chances: &[f32]) -> Vec<(u32, f32)> {
    let mut all: Vec<(u32, f32)> = chances.iter().enumerate().map(|(i, p)| (i as u32, *p)).collect();
    let many = LIKELY.min(all.len());
    if many > 0 && many < all.len() { all.select_nth_unstable_by(many - 1, |a, b| b.1.total_cmp(&a.1)); }
    all.truncate(many);
    all.sort_by(|a, b| b.1.total_cmp(&a.1));
    all
}
