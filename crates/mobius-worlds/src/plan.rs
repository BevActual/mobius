//! The whole place worked out once, coarsely: its land, its water and where its paths go. Everything finer comes from
//! this alone, a square at a time and in any order.
use crate::chance::{far, layers, noise, soft};
use crate::recipe::{Form, Goes, Recipe, Way};
use crate::village::House;
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};

/// Cells of the coarse plan from side to side, and most of the fine ground.
const COARSE: f64 = 128.0;
const FINE: f64 = 200.0;
/// How far from a path the ground still knows about it, in metres past its edge.
const REACH: f64 = 24.0;

/// A path as it was found: its middle, every metre or two, with its height there.
pub struct Track {
    pub wide: f64,
    pub points: Vec<[f64; 3]>,
}
/// What the ground is made of at a place.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cover {
    pub rock: f64,
    pub sand: f64,
    pub path: f64,
    pub dry: f64,
}
pub struct Plan {
    pub(crate) recipe: Recipe,
    /// Metres between two corners of the ground, and from the middle of the place to its side.
    pub(crate) step: f64,
    pub(crate) half: f64,
    cell: f64,
    n: usize,
    rough: Vec<f64>,
    tracks: Vec<Track>,
    /// Pieces of the paths by the squares of 16 m they are in reach of.
    pieces: HashMap<(i64, i64), Vec<(u32, u32)>>,
    /// The height the ground is made level at for each thing of the person's own.
    stands: Vec<f64>,
    /// The houses of its village, and which of them each square of 16 m is in reach of.
    pub(crate) houses: Vec<House>,
    pads: HashMap<(i64, i64), Vec<u32>>,
}

fn index(x: f64, half: f64, cell: f64, n: usize) -> usize {
    (((x + half) / cell).round().max(0.0) as usize).min(n - 1)
}

impl Plan {
    #[must_use]
    pub fn new(recipe: &Recipe) -> Self {
        let recipe = recipe.clone().tidy();
        // A step that goes into the square a whole number of times, twice as fine each time.
        let mut step = recipe.square / 8.0;
        while recipe.wide / step < FINE / 2.0 && step > 0.05 {
            step /= 2.0;
        }
        let cells = (recipe.wide / step / 2.0).round().max(4.0);
        let half = cells * step;
        let per = (half * 2.0 / COARSE / step).ceil().max(1.0);
        let n = (half * 2.0 / (per * step)).ceil() as usize + 1;
        let mut plan = Self { cell: half * 2.0 / (n - 1) as f64, recipe, step, half, n, rough: vec![], tracks: vec![], pieces: HashMap::new(), stands: vec![], houses: vec![], pads: HashMap::new() };
        plan.rough = plan.lie();
        plan.wear();
        plan.stands = plan.recipe.hand.stands.iter().map(|s| plan.raw(s[0], s[1])).collect();
        plan.find_paths();
        plan.settle();
        plan
    }
    pub fn recipe(&self) -> &Recipe {
        &self.recipe
    }
    /// The paths, found.
    pub fn tracks(&self) -> &[Track] {
        &self.tracks
    }
    /// The houses of its village, the middle ones first.
    pub fn houses(&self) -> &[House] {
        &self.houses
    }
    /// How high the water stands, where there is any.
    pub fn water(&self) -> Option<f64> {
        self.recipe.water.as_ref().map(|w| w.level)
    }

    /// The land as its form has it, before rain and hands.
    fn lie(&self) -> Vec<f64> {
        let (r, c, high) = (&self.recipe.land, self.recipe.chance, self.recipe.land.high);
        let one = |i: usize, j: usize| {
            let (u, v) = (i as f64 * self.cell / self.half - 1.0, j as f64 * self.cell / self.half - 1.0);
            // Bent a little, so that nothing is quite round or straight.
            let (bu, bv) = (u + 0.22 * layers(u * 1.6, v * 1.6, c ^ 0x11, 3, false), v + 0.22 * layers(u * 1.6 + 40.0, v * 1.6, c ^ 0x12, 3, false));
            let hills = layers(u * 1.5 + 9.0, v * 1.5, c ^ 0x21, 4, false);
            let crests = layers(u * 1.3, v * 1.3 + 5.0, c ^ 0x31, 4, true);
            let fine = layers(u * 7.0, v * 7.0, c ^ 0x41, 3, false);
            let bump = |x: f64, y: f64, wide: f64| libm::exp(-((bu - x) * (bu - x) + (bv - y) * (bv - y)) / (wide * wide));
            let broken = high * r.rough * (0.22 * crests + 0.13 * fine);
            match r.form {
                Form::Hill => high * (bump(0.08, 0.32, 0.46) + 0.32 * bump(-0.62, 0.5, 0.34) + 0.2 * bump(0.72, -0.05, 0.3) + 0.16 * hills) + broken * (0.35 + bump(0.08, 0.32, 0.7)),
                Form::Hills => high * (0.5 + 0.75 * hills) + broken,
                Form::Valley => {
                    let side = bu - 0.28 * libm::sin(bv * 2.4 + 0.6);
                    high * (soft(0.12, 0.95, side.abs()) * (0.85 + 0.4 * hills) + 0.05 * hills) + broken * soft(0.1, 0.6, side.abs())
                }
                Form::Bay => {
                    let shore = -0.42 + 0.3 * libm::exp(-(u * u) / 0.13) + 0.1 * layers(u * 2.5, 3.0, c ^ 0x51, 3, false);
                    let d = v - shore;
                    if d < 0.0 { -0.35 * high * soft(0.0, 0.5, -d) - 0.02 * high } else { 0.05 * high * soft(0.0, 0.08, d) + high * (soft(0.06, 1.0, d) * 0.8 + 0.5 * soft(0.1, 0.5, d) * (hills.max(-0.4) + 0.35)) + broken * soft(0.08, 0.4, d) }
                }
                Form::Island => {
                    let land = 0.72 - far(bu, bv);
                    if land < 0.0 { -0.4 * high * soft(0.0, 0.4, -land) - 0.02 * high } else { 0.05 * high * soft(0.0, 0.07, land) + high * soft(0.03, 0.6, land) * (0.8 + 0.5 * hills) + broken * soft(0.1, 0.4, land) }
                }
                Form::Flat => high * (0.1 * hills + 0.05 * fine * r.rough),
            }
        };
        (0..self.n * self.n).map(|k| one(k % self.n, k / self.n)).collect()
    }
    /// Rain wears valleys: where much water runs over a slope the ground goes down.
    fn wear(&mut self) {
        let (n, cell) = (self.n, self.cell);
        let sea = match self.recipe.land.form { Form::Bay | Form::Island => 0.0, _ => f64::MIN };
        for _ in 0..(self.recipe.land.worn * 24.0).round() as usize {
            let h = &self.rough;
            let mut order: Vec<usize> = (0..n * n).collect();
            order.sort_by(|a, b| h[*b].total_cmp(&h[*a]).then(a.cmp(b)));
            let (mut runs, mut to, mut steep) = (vec![1.0_f64; n * n], vec![usize::MAX; n * n], vec![0.0_f64; n * n]);
            for &k in &order {
                let (i, j) = ((k % n) as i64, (k / n) as i64);
                for (di, dj) in AROUND {
                    let (a, b) = (i + di, j + dj);
                    if a < 0 || b < 0 || a >= n as i64 || b >= n as i64 {
                        continue;
                    }
                    let q = b as usize * n + a as usize;
                    let fall = (h[k] - h[q]) / (cell * far(di as f64, dj as f64));
                    if fall > steep[k] {
                        steep[k] = fall;
                        to[k] = q;
                    }
                }
                if to[k] != usize::MAX {
                    runs[to[k]] += runs[k];
                }
            }
            let mut out: Vec<f64> = (0..n * n).map(|k| if h[k] > sea { h[k] - (0.08 * runs[k].sqrt() * cell * steep[k]).min(steep[k] * cell * 0.45) } else { h[k] }).collect();
            // What is cut loose settles.
            let was = out.clone();
            for j in 1..n - 1 {
                for i in 1..n - 1 {
                    let k = j * n + i;
                    let round = (was[k - 1] + was[k + 1] + was[k - n] + was[k + n]) / 4.0;
                    out[k] = was[k] * 0.85 + round * 0.15;
                }
            }
            self.rough = out;
        }
    }
    /// The land between the corners of the coarse plan, as a smooth surface through them.
    fn lay(&self, x: f64, y: f64) -> f64 {
        let (u, v) = (((x + self.half) / self.cell).clamp(0.0, (self.n - 1) as f64), ((y + self.half) / self.cell).clamp(0.0, (self.n - 1) as f64));
        let (i, j) = (u.floor(), v.floor());
        let at = |a: f64, b: f64| {
            let (a, b) = ((a.max(0.0) as usize).min(self.n - 1), (b.max(0.0) as usize).min(self.n - 1));
            self.rough[b * self.n + a]
        };
        let curve = |p: [f64; 4], t: f64| p[1] + 0.5 * t * (p[2] - p[0] + t * (2.0 * p[0] - 5.0 * p[1] + 4.0 * p[2] - p[3] + t * (3.0 * (p[1] - p[2]) + p[3] - p[0])));
        curve([-1.0, 0.0, 1.0, 2.0].map(|b| curve([-1.0, 0.0, 1.0, 2.0].map(|a| at(i + a, j + b)), u - i)), v - j)
    }
    /// The ground with what was raised by hand and small unevenness, but no paths and nothing standing on it.
    pub(crate) fn raw(&self, x: f64, y: f64) -> f64 {
        let mut h = self.lay(x, y) + 0.05 * (0.4 + self.recipe.land.rough) * layers(x / 4.0, y / 4.0, self.recipe.chance ^ 0x61, 3, false) * (self.half / 40.0).min(1.0) * 2.0;
        for &[a, b, r, by] in &self.recipe.hand.raised {
            h += by * (1.0 - soft(0.0, 1.0, far(x - a, y - b) / r));
        }
        h
    }
    /// The ground as it is made, at one place.
    fn ground(&self, x: f64, y: f64) -> f64 {
        let mut h = self.raw(x, y);
        if let Some((off, z, wide)) = self.nearest(x, y) {
            // Trodden a little lower than the ground beside it, and level across.
            let on = 1.0 - soft(0.0, wide * 0.9 + 0.8, off.max(0.0));
            h = h * (1.0 - on) + (z - 0.06 * (1.0 - soft(-0.3, 0.1, off))) * on;
        }
        for t in self.houses_near(x, y) {
            let r = t.reach();
            let on = 1.0 - soft(r, r + 3.5, far(x - t.at[0], y - t.at[1]));
            h = h * (1.0 - on) + t.at[2] * on;
        }
        for (&[a, b, r], z) in self.recipe.hand.stands.iter().zip(&self.stands) {
            let on = 1.0 - soft(r, r * 1.6 + 1.0, far(x - a, y - b));
            h = h * (1.0 - on) + z * on;
        }
        h
    }
    pub(crate) fn houses_near(&self, x: f64, y: f64) -> impl Iterator<Item = &House> {
        self.pads.get(&((x / 16.0).floor() as i64, (y / 16.0).floor() as i64)).into_iter().flatten().map(|&n| &self.houses[n as usize])
    }
    /// The houses there are now, and where each is in reach.
    pub(crate) fn build(&mut self, houses: Vec<House>) {
        for (n, t) in houses.iter().enumerate() {
            let r = t.reach() + 6.0;
            let [lo, hi] = [-r, r].map(|r| [0, 1].map(|c| ((t.at[c] + r) / 16.0).floor() as i64));
            for i in lo[0]..=hi[0] {
                for j in lo[1]..=hi[1] {
                    self.pads.entry((i, j)).or_default().push(n as u32);
                }
            }
        }
        self.houses = houses;
    }
    /// The nearest path in reach: metres from its edge (less than 0 on it), its height there, and how wide it is.
    pub fn nearest(&self, x: f64, y: f64) -> Option<(f64, f64, f64)> {
        let mut best: Option<(f64, f64, f64)> = None;
        for &(t, k) in self.pieces.get(&((x / 16.0).floor() as i64, (y / 16.0).floor() as i64))? {
            let track = &self.tracks[t as usize];
            let (a, b) = (track.points[k as usize], track.points[k as usize + 1]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let l = dx * dx + dy * dy;
            let s = if l > 0.0 { (((x - a[0]) * dx + (y - a[1]) * dy) / l).clamp(0.0, 1.0) } else { 0.0 };
            // Its edge is not ruled with a ruler.
            let wide = track.wide * (0.5 + 0.09 * noise(x * 0.7, y * 0.7, self.recipe.chance ^ 0x71));
            let off = far(x - a[0] - dx * s, y - a[1] - dy * s) - wide;
            if best.is_none_or(|b| off < b.0) {
                best = Some((off, a[2] + (b[2] - a[2]) * s, track.wide));
            }
        }
        best.filter(|b| b.0 < REACH)
    }

    /// The corner of the fine ground with these whole numbers; the place's middle is 0, 0.
    pub(crate) fn corner(&self, i: i64, j: i64) -> f64 {
        self.ground(i as f64 * self.step, j as f64 * self.step)
    }
    /// How high the ground is, on the same surface as is drawn: each cell in two, split from its low corner to its high one.
    #[must_use]
    pub fn height(&self, x: f64, y: f64) -> f64 {
        let (u, v) = (x / self.step, y / self.step);
        let (i, j) = (u.floor(), v.floor());
        let (a, b, p, q) = (u - i, v - j, i as i64, j as i64);
        let (low, high) = (self.corner(p, q), self.corner(p + 1, q + 1));
        if a >= b { let c = self.corner(p + 1, q); low + (c - low) * a + (high - c) * b } else { let c = self.corner(p, q + 1); low + (c - low) * b + (high - c) * a }
    }
    /// How steep it is there, as its rise over a metre.
    #[must_use]
    pub fn slope(&self, x: f64, y: f64) -> f64 {
        let e = self.step.max(0.5);
        far(self.ground(x + e, y) - self.ground(x - e, y), self.ground(x, y + e) - self.ground(x, y - e)) / (2.0 * e)
    }
    /// What the ground is at one place, each 0 to 1: bare rock, sand by the water, trodden path, and how dry its grass is.
    #[must_use]
    pub fn cover(&self, x: f64, y: f64) -> Cover {
        self.cover_where(x, y, self.height(x, y), self.slope(x, y))
    }
    /// The same where the height and the slope are known already, which is most of the work.
    #[must_use]
    pub fn cover_where(&self, x: f64, y: f64, z: f64, slope: f64) -> Cover {
        let c = self.recipe.chance;
        let uneven = layers(x / 3.0, y / 3.0, c ^ 0xa1, 3, false);
        let rock = soft(0.62, 0.95, slope + 0.22 * uneven);
        let sand = self.water().map_or(0.0, |w| 1.0 - soft(0.35, 0.8, z - w + 0.25 * uneven));
        let path = self.nearest(x, y).map_or(0.0, |(off, _, wide)| 1.0 - soft(-0.22 * wide, 0.12 * wide, off + 0.16 * wide * uneven));
        Cover { rock, sand, path, dry: (0.5 + 0.7 * layers(x / 17.0, y / 17.0, c ^ 0xa2, 3, false) + 0.25 * uneven).clamp(0.0, 1.0) }
    }
    #[must_use]
    pub fn inside(&self, x: f64, y: f64) -> bool {
        x.abs() <= self.half && y.abs() <= self.half
    }

    // ---- Paths. ----
    fn find_paths(&mut self) {
        let n = self.n;
        let water = self.water().unwrap_or(f64::MIN) + 0.25;
        let raw: Vec<f64> = (0..n * n).map(|k| self.raw((k % n) as f64 * self.cell - self.half, (k / n) as f64 * self.cell - self.half)).collect();
        let dry = |k: usize| raw[k] > water;
        let place = |x: f64, y: f64| index(y, self.half, self.cell, n) * n + index(x, self.half, self.cell, n);
        // The best place to come in at one side: dry, low and near its middle.
        let side = |at: &dyn Fn(usize) -> usize| {
            (0..n).map(at).filter(|k| dry(*k)).min_by(|a, b| {
                let cost = |k: usize| raw[k] + self.half * 0.06 * far((k % n) as f64 / (n - 1) as f64 - 0.5, (k / n) as f64 / (n - 1) as f64 - 0.5);
                cost(*a).total_cmp(&cost(*b)).then(a.cmp(b))
            })
        };
        // Not quite the edge row, where nothing lies on one side of it.
        let top = (0..n * n).filter(|k| (3..n - 3).contains(&(k % n)) && (3..n - 3).contains(&(k / n))).max_by(|a, b| raw[*a].total_cmp(&raw[*b]).then(b.cmp(a)));
        let near = side(&|i| i).or_else(|| (0..n * n).filter(|k| dry(*k)).min_by_key(|k| (k / n, (k % n).abs_diff(n / 2))));
        let mut worn = vec![false; n * n];
        let mut tracks: Vec<Track> = vec![];
        for p in &self.recipe.paths {
            let points: Option<Vec<[f64; 2]>> = match &p.goes {
                Way::Through(points) => Some(points.clone()),
                Way::Named(goes) => {
                    let ends = match goes {
                        Goes::Top => (near, top),
                        Goes::Across => (near, side(&|i| (n - 1) * n + i)),
                        Goes::Along => (side(&|j| j * n), side(&|j| j * n + n - 1)),
                    };
                    ends.0.zip(ends.1).and_then(|(a, b)| self.way(&raw, &dry, &worn, a, b))
                }
            };
            let Some(points) = points.filter(|p| p.len() > 1) else { continue };
            for q in &points {
                worn[place(q[0], q[1])] = true;
            }
            tracks.push(self.track(points, p.wide));
        }
        self.lay_tracks(tracks);
    }
    /// A way as a path on the ground.
    fn track(&self, points: Vec<[f64; 2]>, wide: f64) -> Track {
        let line = smooth(points);
        let mut z: Vec<f64> = line.iter().map(|q| self.raw(q[0], q[1])).collect();
        // It cuts through small bumps rather than going over each.
        for _ in 0..6 {
            let was = z.clone();
            for i in 1..z.len() - 1 {
                z[i] = (was[i - 1] + 2.0 * was[i] + was[i + 1]) / 4.0;
            }
        }
        Track { wide, points: line.iter().zip(z).map(|(q, z)| [q[0], q[1], z]).collect() }
    }
    /// More paths, beside those there are.
    fn lay_tracks(&mut self, tracks: Vec<Track>) {
        let first = self.tracks.len();
        for (t, track) in tracks.iter().enumerate() {
            for (k, two) in track.points.windows(2).enumerate() {
                let reach = REACH + track.wide;
                let lo = |c: usize| ((two[0][c].min(two[1][c]) - reach) / 16.0).floor() as i64;
                let hi = |c: usize| ((two[0][c].max(two[1][c]) + reach) / 16.0).floor() as i64;
                for i in lo(0)..=hi(0) {
                    for j in lo(1)..=hi(1) {
                        self.pieces.entry((i, j)).or_default().push(((first + t) as u32, k as u32));
                    }
                }
            }
        }
        self.tracks.extend(tracks);
    }
    /// Streets from one place to each of the others, over dry ground: they go along what is a path already where they can.
    pub(crate) fn streets(&mut self, from: [f64; 2], to: &[[f64; 2]], wide: f64) {
        let n = self.n;
        let water = self.water().unwrap_or(f64::MIN) + 0.35;
        let raw: Vec<f64> = (0..n * n).map(|k| self.raw((k % n) as f64 * self.cell - self.half, (k / n) as f64 * self.cell - self.half)).collect();
        let dry = |k: usize| raw[k] > water;
        let place = |p: [f64; 2]| index(p[1], self.half, self.cell, n) * n + index(p[0], self.half, self.cell, n);
        let mut worn = vec![false; n * n];
        for p in self.tracks.iter().flat_map(|t| &t.points) {
            worn[place([p[0], p[1]])] = true;
        }
        let mut made = vec![];
        for q in to {
            let (a, b) = (place(from), place(*q));
            if a == b || !dry(a) || !dry(b) {
                continue;
            }
            // Only the part that is not a path yet, from where it leaves one.
            let Some(points) = self.way(&raw, &dry, &worn, a, b) else { continue };
            let leaves = points.iter().rposition(|p| worn[place(*p)]).unwrap_or(0);
            for p in &points {
                worn[place(*p)] = true;
            }
            if points.len() - leaves > 2 {
                made.push(self.track(points[leaves..].to_vec(), wide));
            }
        }
        self.lay_tracks(made);
    }
    /// The easiest way over the ground: round what is steep rather than up it, and along paths that are there.
    fn way(&self, h: &[f64], dry: &dyn Fn(usize) -> bool, worn: &[bool], from: usize, to: usize) -> Option<Vec<[f64; 2]>> {
        let n = self.n as i64;
        let mut best = vec![f64::MAX; h.len()];
        let mut came = vec![usize::MAX; h.len()];
        // Costs as whole millimetres, so that ties fall the same way everywhere.
        let mut next = BinaryHeap::from([Reverse((0_u64, from))]);
        best[from] = 0.0;
        while let Some(Reverse((cost, k))) = next.pop() {
            if k == to {
                break;
            }
            if cost > (best[k] * 1000.0) as u64 {
                continue;
            }
            let (i, j) = (k as i64 % n, k as i64 / n);
            for (di, dj) in AROUND.into_iter().chain(LEAPS) {
                let (a, b) = (i + di, j + dj);
                if a < 0 || b < 0 || a >= n || b >= n {
                    continue;
                }
                let q = (b * n + a) as usize;
                if !dry(q) {
                    continue;
                }
                let long = far(di as f64, dj as f64) * self.cell;
                let climb = (h[q] - h[k]).abs() / long * 5.0;
                let bend = 1.0 + 0.35 * noise(a as f64 * self.cell / 14.0, b as f64 * self.cell / 14.0, self.recipe.chance ^ 0x81);
                let c = best[k] + long * (bend + climb * climb) * if worn[q] { 0.4 } else { 1.0 };
                if c < best[q] {
                    best[q] = c;
                    came[q] = k;
                    next.push(Reverse(((c * 1000.0) as u64, q)));
                }
            }
        }
        if came[to] == usize::MAX {
            return None;
        }
        let mut out = vec![];
        let mut k = to;
        loop {
            out.push([(k as i64 % n) as f64 * self.cell - self.half, (k as i64 / n) as f64 * self.cell - self.half]);
            if k == from {
                break;
            }
            k = came[k];
        }
        out.reverse();
        Some(out)
    }
}
const AROUND: [(i64, i64); 8] = [(-1, -1), (0, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (0, 1), (1, 1)];
const LEAPS: [(i64, i64); 8] = [(-2, -1), (-1, -2), (1, -2), (2, -1), (-2, 1), (-1, 2), (1, 2), (2, 1)];

/// A line with its corners rounded, a point every metre or so.
fn smooth(points: Vec<[f64; 2]>) -> Vec<[f64; 2]> {
    let mut p = points;
    for _ in 0..3 {
        let was = p.clone();
        for i in 1..p.len() - 1 {
            p[i] = [0, 1].map(|c| (was[i - 1][c] + 2.0 * was[i][c] + was[i + 1][c]) / 4.0);
        }
    }
    for _ in 0..3 {
        let mut out = vec![p[0]];
        for w in p.windows(2) {
            out.push([0, 1].map(|c| w[0][c] * 0.75 + w[1][c] * 0.25));
            out.push([0, 1].map(|c| w[0][c] * 0.25 + w[1][c] * 0.75));
        }
        out.push(p[p.len() - 1]);
        p = vec![out[0]];
        for q in &out[1..out.len() - 1] {
            if p.last().is_none_or(|l| far(q[0] - l[0], q[1] - l[1]) > 0.8) {
                p.push(*q);
            }
        }
        p.push(out[out.len() - 1]);
    }
    p
}
