//! One square of a place, from the plan alone: its ground, what stands on it, and where its paths cross its edges.
use crate::chance::{far, noise, part, soft};
use crate::plan::Plan;
use crate::recipe::{Grows, Near};
use crate::village::House;
use serde::Serialize;

/// Heights in metres, a row at a time from the low corner, both edges of the square included. Each cell is two flat
/// halves, split from its low corner to its high one (x and y both growing).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Ground {
    pub from: [f64; 2],
    pub step: f64,
    pub across: usize,
    pub along: usize,
    pub heights: Vec<f64>,
    /// Cells (row times across less one, plus column) that are not there: ways into caves. None yet.
    pub holes: Vec<u32>,
}
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Thing {
    /// What it is and the cell of its own it grew in; the same whatever else changes.
    pub id: String,
    pub what: String,
    pub kind: u32,
    pub at: [f64; 3],
    /// How it is turned (radians), how large, how far it leans (radians) and which way.
    pub turn: f64,
    pub size: f64,
    pub lean: f64,
    pub way: f64,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub by_hand: bool,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Edge {
    /// The low side in y, the high one, and the low and high ones in x.
    South,
    North,
    West,
    East,
}
/// Where a path goes over the square's edge.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Crossing {
    pub edge: Edge,
    /// Metres along the edge, from its low end.
    pub at: f64,
    /// How wide the way is, and how steep at its steepest inside the square, as rise over a metre.
    pub wide: f64,
    pub steep: f64,
    /// Crossings with the same number can be reached from each other by path inside the square.
    pub joined: u32,
}
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Square {
    pub ground: Ground,
    pub things: Vec<Thing>,
    /// The houses whose middle is in it.
    pub houses: Vec<House>,
    pub water: Option<f64>,
    pub crossings: Vec<Crossing>,
}
/// A change made by hand that has lost its ground.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Lost {
    /// The thing's id, or the number of what stands there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stand: Option<usize>,
    /// "water", or "outside" the place.
    pub why: &'static str,
}

/// One of its cells: where a thing would stand, how strongly it asks to, and its number in the list of what grows.
struct Seat {
    x: f64,
    y: f64,
    wish: f64,
}

impl Plan {
    fn seat(&self, n: usize, g: &Grows, i: i64, j: i64) -> Seat {
        let (cell, c) = (g.apart * 0.7, self.seed(n, g));
        Seat { x: (i as f64 + part(&[i, j, c, 1])) * cell, y: (j as f64 + part(&[i, j, c, 2])) * cell, wish: part(&[i, j, c, 3]) }
    }
    /// Its own chance: by its name, so that adding another kind of thing moves none of the others.
    fn seed(&self, n: usize, g: &Grows) -> i64 {
        let same = self.recipe.grows[..n].iter().filter(|o| o.what == g.what).count() as i64;
        g.what.bytes().fold(self.recipe.chance.wrapping_mul(31) + same, |a, b| a.wrapping_mul(131).wrapping_add(i64::from(b)))
    }
    /// How likely it is to grow there, from what it likes: over 1 is certain, under 0 never.
    fn likes(&self, n: usize, g: &Grows, x: f64, y: f64) -> f64 {
        if !self.inside(x, y) {
            return -1.0;
        }
        let path = self.nearest(x, y).map_or(f64::MAX, |p| p.0);
        if path < g.off || self.recipe.hand.stands.iter().any(|s| far(x - s[0], y - s[1]) < s[2] + g.apart * 0.25) {
            return -1.0;
        }
        if self.houses_near(x, y).any(|h| h.off(x, y) < 0.6 + (g.apart * 0.7).min(4.0)) {
            return -1.0;
        }
        let z = self.height(x, y);
        let over = self.water().map_or(f64::MAX, |w| z - w);
        if over < 0.35 {
            return -1.0;
        }
        // Whatever was last painted there counts.
        if let Some(d) = self.recipe.hand.dabs.iter().rev().find(|d| d.what.as_ref().is_none_or(|w| *w == g.what) && far(x - d.at[0], y - d.at[1]) < d.r) {
            return if d.more { 2.0 } else { -1.0 };
        }
        let slope = self.slope(x, y);
        let steep = libm::tan(g.steep.to_radians());
        let mut much = g.thick * (1.0 - soft(steep * 0.75, steep * 1.1, slope));
        if g.clumps > 0.0 {
            let patch = noise(x / (g.apart * 5.0 + 6.0), y / (g.apart * 5.0 + 6.0), self.seed(n, g) ^ 0x91) + 0.4 * noise(x / (g.apart * 1.7 + 2.0), y / (g.apart * 1.7 + 2.0), self.seed(n, g) ^ 0x92);
            much *= 1.0 - g.clumps + g.clumps * 1.7 * soft(-0.35, 0.45, patch);
        }
        match g.near {
            Some(Near::Path) => much * (1.0 - soft(g.within * 0.4, g.within, path)),
            Some(Near::Water) => much * (1.0 - soft(g.within * 0.05, g.within * 0.15, over)),
            None => much,
        }
    }
    /// The thing of this cell, were it to stand at this place.
    fn thing(&self, n: usize, g: &Grows, (i, j): (i64, i64), at: [f64; 2], by_hand: bool) -> Thing {
        let c = self.seed(n, g);
        let p = |k: i64| part(&[i, j, c, k]);
        let turn = std::f64::consts::TAU;
        let same = self.recipe.grows[..n].iter().filter(|o| o.what == g.what).count();
        let id = if same == 0 { format!("{}_{i}_{j}", g.what) } else { format!("{}_{i}_{j}_{same}", g.what) };
        Thing { id, what: g.what.clone(), kind: (p(4) * f64::from(g.kinds)) as u32, at: [at[0], at[1], self.height(at[0], at[1])], turn: p(5) * turn, size: 1.0 + g.vary * (p(6) * 2.0 - 1.0), lean: (p(7) * g.lean).to_radians(), way: p(8) * turn, by_hand }
    }
    /// What an id is the name of: which of what grows, and its cell.
    fn known(&self, id: &str) -> Option<(usize, (i64, i64))> {
        let mut parts = id.split('_');
        let (what, i, j) = (parts.next()?, parts.next()?.parse().ok()?, parts.next()?.parse().ok()?);
        let same = parts.next().map_or(Some(0), |s| s.parse::<usize>().ok())?;
        let n = self.recipe.grows.iter().enumerate().filter(|(_, g)| g.what == what).nth(same)?.0;
        Some((n, (i, j)))
    }

    /// What stands between these places (the high edges left out), in the order of its ids.
    #[must_use]
    pub fn things(&self, low: [f64; 2], high: [f64; 2]) -> Vec<Thing> {
        let hand = &self.recipe.hand;
        let within = |x: f64, y: f64| x >= low[0] && x < high[0] && y >= low[1] && y < high[1];
        let mut out: Vec<Thing> = vec![];
        for (n, g) in self.recipe.grows.iter().enumerate() {
            let cell = g.apart * 0.7;
            let first = |c: usize| (low[c].max(-self.half) / cell).floor() as i64;
            let last = |c: usize| (high[c].min(self.half) / cell).floor() as i64;
            for j in first(1)..=last(1) {
                for i in first(0)..=last(0) {
                    let s = self.seat(n, g, i, j);
                    if !within(s.x, s.y) {
                        continue;
                    }
                    // The strongest within reach stands: every square comes to the same answer.
                    let beaten = (-2..=2).flat_map(|dj| (-2..=2).map(move |di| (di, dj))).any(|(di, dj)| {
                        if (di, dj) == (0, 0) {
                            return false;
                        }
                        let o = self.seat(n, g, i + di, j + dj);
                        far(o.x - s.x, o.y - s.y) < g.apart && (o.wish, i + di, j + dj) > (s.wish, i, j)
                    });
                    if !beaten && part(&[i, j, self.seed(n, g), 9]) < self.likes(n, g, s.x, s.y) {
                        out.push(self.thing(n, g, (i, j), [s.x, s.y], false));
                    }
                }
            }
        }
        out.retain(|t| !hand.moved.contains_key(&t.id));
        for (id, at) in &hand.moved {
            if within(at[0], at[1]) && self.inside(at[0], at[1]) && let Some((n, cell)) = self.known(id) {
                out.push(self.thing(n, &self.recipe.grows[n], cell, *at, true));
            }
        }
        if !hand.gone.is_empty() {
            out.retain(|t| !hand.gone.contains(&t.id));
        }
        out.sort_by(|a, b| a.id.cmp(&b.id));
        out
    }

    /// The square with these numbers: 0, 0 has its low corner in the middle of the place.
    #[must_use]
    pub fn square(&self, i: i64, j: i64) -> Square {
        let wide = self.recipe.square;
        let low = [i as f64 * wide, j as f64 * wide];
        let high = [low[0] + wide, low[1] + wide];
        // The place may end inside its last squares.
        let first = |c: usize| (low[c].clamp(-self.half, self.half) / self.step).round() as i64;
        let last = |c: usize| (high[c].clamp(-self.half, self.half) / self.step).round() as i64;
        let (x0, x1, y0, y1) = (first(0), last(0), first(1), last(1));
        let heights = (y0..=y1).flat_map(|b| (x0..=x1).map(move |a| (a, b))).map(|(a, b)| self.corner(a, b)).collect();
        let ground = Ground { from: [x0 as f64 * self.step, y0 as f64 * self.step], step: self.step, across: (x1 - x0 + 1) as usize, along: (y1 - y0 + 1) as usize, heights, holes: vec![] };
        // The very last edge of the place belongs to its last square.
        let past = |c: usize| if high[c] >= self.half { high[c] + self.step } else { high[c] };
        let end = [past(0), past(1)];
        let houses = self.houses.iter().filter(|h| (0..2).all(|c| h.at[c] >= low[c] && h.at[c] < end[c])).cloned().collect();
        Square { ground, things: self.things(low, end), houses, water: self.water(), crossings: self.crossings(low, high) }
    }
    /// The numbers of the first and last squares that have any of the place in them.
    #[must_use]
    pub fn squares(&self) -> [i64; 2] {
        [(-self.half / self.recipe.square).floor() as i64, (self.half / self.recipe.square).ceil() as i64 - 1]
    }

    fn crossings(&self, low: [f64; 2], high: [f64; 2]) -> Vec<Crossing> {
        struct Run {
            wide: f64,
            points: Vec<[f64; 3]>,
            ends: Vec<(Edge, f64)>,
        }
        let mut runs: Vec<Run> = vec![];
        for t in self.tracks() {
            let mut run = Run { wide: t.wide, points: vec![], ends: vec![] };
            for two in t.points.windows(2) {
                let (a, b) = (two[0], two[1]);
                // The part of this piece that is inside, between s0 and s1.
                let (mut s0, mut s1, mut in_by, mut out_by) = (0.0_f64, 1.0_f64, None, None);
                for (c, lo, hi) in [(0, Edge::West, Edge::East), (1, Edge::South, Edge::North)] {
                    let d = b[c] - a[c];
                    for (at, edge, into) in [(low[c], lo, d > 0.0), (high[c], hi, d < 0.0)] {
                        let s = (at - a[c]) / d;
                        if d == 0.0 {
                            if a[c] < low[c] || a[c] >= high[c] { s1 = -1.0; }
                        } else if into {
                            if s > s0 { (s0, in_by) = (s, Some(edge)); }
                        } else if s < s1 {
                            (s1, out_by) = (s, Some(edge));
                        }
                    }
                }
                if s0 >= s1 {
                    continue;
                }
                let at = |s: f64| [0, 1, 2].map(|c| a[c] + (b[c] - a[c]) * s);
                let along = |edge: Edge, p: [f64; 3]| (edge, match edge { Edge::South | Edge::North => p[0] - low[0], _ => p[1] - low[1] });
                if let Some(e) = in_by {
                    run.ends.push(along(e, at(s0)));
                }
                run.points.extend([at(s0), at(s1)]);
                if let Some(e) = out_by {
                    run.ends.push(along(e, at(s1)));
                    runs.push(std::mem::replace(&mut run, Run { wide: t.wide, points: vec![], ends: vec![] }));
                }
            }
            if !run.points.is_empty() {
                runs.push(run);
            }
        }
        // Paths that meet in here are one way round.
        let mut group: Vec<usize> = (0..runs.len()).collect();
        for a in 0..runs.len() {
            for b in 0..a {
                let reach = (runs[a].wide + runs[b].wide) / 2.0;
                if group[a] != group[b] && runs[a].points.iter().any(|p| runs[b].points.iter().any(|q| far(p[0] - q[0], p[1] - q[1]) < reach)) {
                    let (from, to) = (group[a].max(group[b]), group[a].min(group[b]));
                    group.iter_mut().filter(|g| **g == from).for_each(|g| *g = to);
                }
            }
        }
        runs.iter().zip(&group).flat_map(|(r, g)| {
            let steep = r.points.windows(2).map(|w| { let l = far(w[1][0] - w[0][0], w[1][1] - w[0][1]); if l > 0.05 { (w[1][2] - w[0][2]).abs() / l } else { 0.0 } }).fold(0.0, f64::max);
            r.ends.iter().map(move |(edge, at)| Crossing { edge: *edge, at: *at, wide: r.wide, steep, joined: *g as u32 })
        }).collect()
    }

    /// The changes made by hand that no longer have ground under them.
    #[must_use]
    pub fn lost(&self) -> Vec<Lost> {
        let why = |x: f64, y: f64| if !self.inside(x, y) { Some("outside") } else if self.water().is_some_and(|w| self.height(x, y) < w + 0.1) { Some("water") } else { None };
        let hand = &self.recipe.hand;
        hand.moved.iter().filter(|(id, _)| !hand.gone.contains(id)).filter_map(|(id, at)| Some(Lost { id: Some(id.clone()), stand: None, why: why(at[0], at[1])? }))
            .chain(hand.stands.iter().enumerate().filter_map(|(n, s)| Some(Lost { id: None, stand: Some(n), why: why(s[0], s[1])? }))).collect()
    }
}
