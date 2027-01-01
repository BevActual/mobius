//! Runs a model of the Qwen3 kind so that what every layer holds can be seen, and changed on the way. The model itself is
//! never changed: a change is a recipe that one run follows.
use crate::{Said, files::{Sizes, Weights}, tables::Table};
use std::{collections::{BTreeMap, BTreeSet}, path::Path};

struct Layer { q: Table, k: Table, v: Table, o: Table, q_even: Table, k_even: Table, even: Table, even_after: Table, gate: Table, up: Table, down: Table }

pub struct Model {
    pub sizes: Sizes,
    /// How many numbers it is made of.
    pub count: u64,
    words: Table,
    /// From what the last layer holds to a score for each word.
    say: Table,
    even: Table,
    layers: Vec<Layer>,
}

/// One number of where a head looks, and what it is instead.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Number { pub head: usize, pub row: usize, pub column: usize, pub to: f32 }

/// What one run does differently. Layers are counted from 0 here.
#[derive(Default, Clone)]
pub struct Recipe {
    /// Added to what a layer hands on, at one piece of the sentence.
    pub add: BTreeMap<usize, Vec<(usize, Table)>>,
    pub heads_off: BTreeMap<usize, BTreeSet<usize>>,
    pub numbers: BTreeMap<usize, Vec<Number>>,
    pub layer_off: Option<usize>,
}
impl Recipe {
    /// The first layer it changes.
    pub fn first(&self) -> Option<usize> {
        [self.add.keys().next().copied(), self.heads_off.keys().next().copied(), self.numbers.keys().next().copied(), self.layer_off].into_iter().flatten().min()
    }
    /// What is left of it from layer `i` on, for a run that has followed it up to there.
    pub fn after(mut self, i: usize) -> Recipe {
        self.add.retain(|at, _| *at >= i);
        self.heads_off.retain(|at, _| *at >= i);
        self.numbers.retain(|at, _| *at >= i);
        self
    }
}

/// The likeliest word of each row with its chance, and the chance of every word by the last row.
pub type Says = (Vec<(u32, f32)>, Vec<f32>);

/// What a run left behind: what goes into the first layer and what each hands on, each a row for each piece of the sentence.
#[derive(Clone)]
pub struct Run { pub held: Vec<Table> }

impl Model {
    pub fn read(folder: &Path) -> Said<Model> {
        let sizes = Sizes::read(folder)?;
        let mut from = Weights::open(&folder.join("model.safetensors"))?;
        let count = from.count();
        let (wide, mid, head) = (sizes.hidden_size, sizes.intermediate_size, sizes.head());
        let (heads, pairs) = (sizes.num_attention_heads * head, sizes.num_key_value_heads * head);
        // Tables that are multiplied from the right are seen turned.
        let mut turned = |name: &str, out: usize, into: usize| -> Said<Table> { Table::new(from.read(name, &[out, into])?, &[out, into])?.seen_turned() };
        let words = turned("model.embed_tokens.weight", sizes.vocab_size, wide)?;
        let say = if sizes.tie_word_embeddings { words.clone() } else { turned("lm_head.weight", sizes.vocab_size, wide)? };
        let mut tables = Vec::with_capacity(sizes.num_hidden_layers);
        for i in 0..sizes.num_hidden_layers {
            let p = |part: &str| format!("model.layers.{i}.{part}.weight");
            tables.push([
                turned(&p("self_attn.q_proj"), heads, wide)?, turned(&p("self_attn.k_proj"), pairs, wide)?, turned(&p("self_attn.v_proj"), pairs, wide)?, turned(&p("self_attn.o_proj"), wide, heads)?,
                turned(&p("mlp.gate_proj"), mid, wide)?, turned(&p("mlp.up_proj"), mid, wide)?, turned(&p("mlp.down_proj"), wide, mid)?,
            ]);
        }
        let mut line = |name: &str, n: usize| -> Said<Table> { Table::new(from.read(name, &[n])?, &[n]) };
        let mut layers = Vec::with_capacity(tables.len());
        for (i, [q, k, v, o, gate, up, down]) in tables.into_iter().enumerate() {
            let p = |part: &str| format!("model.layers.{i}.{part}.weight");
            layers.push(Layer { q, k, v, o, gate, up, down, q_even: line(&p("self_attn.q_norm"), head)?, k_even: line(&p("self_attn.k_norm"), head)?, even: line(&p("input_layernorm"), wide)?, even_after: line(&p("post_attention_layernorm"), wide)? });
        }
        let even = line("model.norm.weight", wide)?;
        // Words are looked up by row, so that one is kept as it was.
        Ok(Model { count, words: words.seen_turned()?, say, even, layers, sizes })
    }

    /// Runs the whole sentence.
    pub fn run(&self, ids: &[u32], recipe: &Recipe) -> Said<Run> {
        if ids.iter().any(|id| *id as usize >= self.sizes.vocab_size) {
            return Err("This model’s list of words doesn’t belong to it.".into());
        }
        self.from(Run { held: vec![self.words.rows(ids)?] }, recipe)
    }

    /// Runs on from the first layer the recipe changes, with what `base`, the same sentence unchanged, held before it.
    pub fn again(&self, base: &Run, recipe: &Recipe) -> Said<Run> {
        match recipe.first() {
            Some(first) => self.from(Run { held: base.held[..=first.min(base.held.len() - 1)].to_vec() }, recipe),
            None => Ok(base.clone()),
        }
    }

    fn from(&self, mut run: Run, recipe: &Recipe) -> Said<Run> {
        for i in run.held.len() - 1..self.layers.len() {
            let next = if recipe.layer_off == Some(i) { run.held[i].clone() } else { self.layer(i, &run.held[i], recipe)? };
            run.held.push(next);
        }
        Ok(run)
    }

    fn layer(&self, i: usize, into: &Table, recipe: &Recipe) -> Said<Table> {
        let (s, l) = (&self.sizes, &self.layers[i]);
        let (_, mixed) = self.attention(i, into, recipe)?;
        let x = into.plus(&mixed)?;
        let h = x.evened(&l.even_after, s.rms_norm_eps)?;
        let mut x = x.plus(&h.by(&l.gate)?.silu()?.times(&h.by(&l.up)?)?.by(&l.down)?)?;
        for (piece, what) in recipe.add.get(&i).into_iter().flatten() {
            let pieces = into.shape()[0];
            let mut here = vec![0f32; pieces];
            if let Some(n) = here.get_mut(*piece) { *n = 1.0 }
            x = x.plus(&Table::new(here, &[pieces, 1])?.times(what)?)?;
        }
        Ok(x)
    }

    /// Where each head of a layer looks (head, piece, piece looked at), and what it brings from there.
    fn attention(&self, i: usize, into: &Table, recipe: &Recipe) -> Said<(Table, Table)> {
        let (s, l) = (&self.sizes, &self.layers[i]);
        let (head, heads, pairs) = (s.head(), s.num_attention_heads, s.num_key_value_heads);
        let h = into.evened(&l.even, s.rms_norm_eps)?;
        let pieces = into.shape()[0];
        let split = |t: Table, n: usize| t.shaped(&[pieces, n, head]);
        let q = match recipe.numbers.get(&i) { Some(changed) => h.by(&self.changed(i, changed)?)?, None => h.by(&l.q)? };
        let turn = self.turns(pieces)?;
        let q = turned_by(&split(q, heads)?.evened(&l.q_even, s.rms_norm_eps)?.swapped(0, 1)?, &turn)?;
        let k = turned_by(&split(h.by(&l.k)?, pairs)?.evened(&l.k_even, s.rms_norm_eps)?.swapped(0, 1)?, &turn)?.repeated(heads / pairs)?;
        let v = split(h.by(&l.v)?, pairs)?.swapped(0, 1)?.repeated(heads / pairs)?;
        // No piece looks at one after it.
        let ahead = (0..pieces * pieces).map(|n| if n % pieces > n / pieces { f32::NEG_INFINITY } else { 0.0 }).collect();
        let looks = q.by(&k.turned()?)?.scaled(1.0 / (head as f64).sqrt())?.plus(&Table::new(ahead, &[1, pieces, pieces])?)?.chances()?;
        let mut brought = looks.by(&v)?;
        if let Some(off) = recipe.heads_off.get(&i) {
            brought = brought.times(&Table::new((0..heads).map(|n| if off.contains(&n) { 0.0 } else { 1.0 }).collect(), &[heads, 1, 1])?)?;
        }
        let mixed = brought.swapped(0, 1)?.shaped(&[pieces, heads * head])?.by(&l.o)?;
        Ok((looks, mixed))
    }

    /// Where the heads of layer `i` look, as [head][piece][piece looked at].
    pub fn looks(&self, run: &Run, i: usize, recipe: &Recipe) -> Said<Vec<Vec<Vec<f32>>>> {
        let n = self.attention(i, &run.held[i], recipe)?.0.numbers()?;
        let pieces = ((n.len() / self.sizes.num_attention_heads) as f64).sqrt().round() as usize;
        Ok(n.chunks(pieces * pieces).map(|one| one.chunks(pieces).map(<[f32]>::to_vec).collect()).collect())
    }

    /// Its turns for places in a sentence (rotary position embedding).
    fn turns(&self, pieces: usize) -> Said<(Table, Table)> {
        let half = self.sizes.head() / 2;
        let angles: Vec<f64> = (0..pieces).flat_map(|p| (0..half).map(move |n| (p, n))).map(|(p, n)| p as f64 / self.sizes.rope_theta.powf(n as f64 / half as f64)).collect();
        let table = |f: fn(f64) -> f64| Table::new(angles.iter().map(|a| f(*a) as f32).collect(), &[1, pieces, half]);
        Ok((table(f64::cos)?, table(f64::sin)?))
    }

    /// The table that decides where a layer's heads look, with some numbers changed: a copy, for one run.
    fn changed(&self, i: usize, numbers: &[Number]) -> Said<Table> {
        let (wide, head) = (self.sizes.hidden_size, self.sizes.head());
        let across = self.sizes.num_attention_heads * head;
        let mut all = self.layers[i].q.seen_turned()?.numbers()?;
        for n in numbers {
            if let Some(one) = all.get_mut((n.head * head + n.row) * wide + n.column) { *one = n.to }
        }
        Table::new(all, &[across, wide])?.seen_turned()
    }

    /// A corner of the table that decides where a head looks, row by row, as it is in the model.
    pub fn numbers(&self, i: usize, head: usize, (row, rows): (usize, usize), (column, columns): (usize, usize)) -> Said<Vec<Vec<f32>>> {
        let corner = self.layers[i].q.part(1, head * self.sizes.head() + row, rows)?.part(0, column, columns)?.turned()?.numbers()?;
        Ok(corner.chunks(columns).map(<[f32]>::to_vec).collect())
    }

    /// The chance of each word coming next, by what is held in these rows.
    fn chances(&self, held: &Table) -> Said<Table> {
        held.evened(&self.even, self.sizes.rms_norm_eps)?.by(&self.say)?.chances()
    }

    /// What it would say next by what is held in each row: the likeliest word of each, and the chance of every word by the last.
    pub fn says(&self, held: &[Table]) -> Said<Says> {
        let all = self.chances(&Table::stacked(held)?)?;
        Ok((all.largest()?, last_of(&all)?.numbers()?))
    }

    /// The chance of one word by each row.
    pub fn chance_of(&self, word: u32, held: &[Table]) -> Said<Vec<f32>> {
        self.chances(&Table::stacked(held)?)?.part(1, word as usize, 1)?.numbers()
    }

    /// What each layer held for the last piece, one table of one row each.
    pub fn at_the_end(&self, run: &Run) -> Said<Vec<Table>> {
        run.held[1..].iter().map(last_of).collect()
    }

    /// What has to be added at `piece` of one run to have what the other holds at `there`, after layer `i`.
    pub fn apart(&self, i: usize, (run, piece): (&Run, usize), (other, there): (&Run, usize), by: f64) -> Said<Table> {
        other.held[i + 1].part(0, there, 1)?.minus(&run.held[i + 1].part(0, piece, 1)?)?.scaled(by)
    }
}

fn last_of(t: &Table) -> Said<Table> {
    t.part(0, t.shape()[0] - 1, 1)
}

fn turned_by(t: &Table, (cos, sin): &(Table, Table)) -> Said<Table> {
    // The halves of each head's numbers are the two sides of the turn.
    let n = cos.shape()[2];
    let (a, b) = (t.part(2, 0, n)?, t.part(2, n, n)?);
    let first = a.times(cos)?.minus(&b.times(sin)?)?;
    let second = b.times(cos)?.plus(&a.times(sin)?)?;
    Table::beside(&first, &second)
}
