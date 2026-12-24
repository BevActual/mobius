//! CAD's stress check: how a part bends and where it is loaded hardest when it is held at some faces and pushed at
//! others. Linear elastic finite elements on a grid of bricks laid over the part: every brick is the same, so there is
//! one stiffness matrix, and a brick the part only half fills counts for half (the finite cell method), which spares
//! making a mesh of tetrahedra out of any shape at all. Bricks with Wilson's extra bending modes, so thin plates bend
//! as they should. Solved by conjugate gradients, helped by a small stand-in for the part made
//! of blocks that move and turn whole, solved outright: that carries a long thin part's bending in one go.
//!
//! It is an estimate, and the window says so: small forces, no yielding, no buckling, no fatigue, no screws or contact.
//! Lengths are millimetres, forces newtons, stresses MPa (N/mm²).

/// A part to check: its surface's corners (x y z) and triangles, all closed, with its volume and box.
pub struct Body<'a> { pub positions: &'a [f32], pub triangles: &'a [u32], pub volume: f64, pub min: [f64; 3], pub max: [f64; 3] }

/// About how many bricks fill the part: enough for a plate a few bricks thick, few enough to answer in seconds.
pub const BRICKS: f64 = 60_000.0;
/// The most places the grid over the whole box may have (a thin frame fills little of its box).
const MOST_CELLS: f64 = 4_000_000.0;
/// Triangles that meet at less than this belong to one face, as the facets of a round hole do.
const SMOOTH: f64 = 30.0;
/// A brick with less of the part in it than this is left out.
const LEAST: f32 = 0.08;

type V3 = [f64; 3];
fn sub(a: V3, b: V3) -> V3 { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn dot(a: V3, b: V3) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn cross(a: V3, b: V3) -> V3 { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
fn length(a: V3) -> f64 { dot(a, a).sqrt() }
fn unit(a: V3) -> V3 { let l = length(a).max(1e-30); [a[0] / l, a[1] / l, a[2] / l] }

/// What the part is made of: how stiff (MPa), how much it narrows as it stretches, and the stress it yields at (MPa).
#[derive(Clone, Copy, Debug)]
pub struct Material { pub e: f64, pub nu: f64, pub yields: f64 }

/// Where the part is held, or pushed with `force` (newtons over the whole face): the face a point of it is on.
#[derive(Clone, Debug)]
pub struct Place { pub at: V3, pub way: V3, pub force: V3 }

pub struct Answer {
    /// The part's surface cut fine enough to color: corners, each one's von Mises stress and how far it moves.
    pub positions: Vec<f32>, pub triangles: Vec<u32>, pub stress: Vec<f32>, pub moved: Vec<f32>,
    /// The highest stress and where, more than two bricks from where it is held (right at the edge of a held face the
    /// sum grows without end the finer the bricks, which no real clamp does); the furthest any point moves.
    pub most: f64, pub most_at: V3, pub furthest: f64,
    /// A brick's sides, and how many were used.
    pub brick: V3, pub bricks: usize,
}

/// The part's triangles with who is beside whom.
struct Skin { p: Vec<V3>, t: Vec<[u32; 3]>, n: Vec<V3>, area: Vec<f64> }
impl Skin {
    fn of(b: &Body<'_>) -> Skin {
        let mut seen = std::collections::HashMap::new();
        let mut p: Vec<V3> = Vec::new();
        let ids: Vec<u32> = b.positions.chunks_exact(3).map(|c| {
            let q = [f64::from(c[0]), f64::from(c[1]), f64::from(c[2])];
            *seen.entry(q.map(|x| (x * 1e4).round() as i64)).or_insert_with(|| { p.push(q); (p.len() - 1) as u32 })
        }).collect();
        let (mut t, mut n, mut area) = (Vec::new(), Vec::new(), Vec::new());
        for c in b.triangles.chunks_exact(3) {
            let k = [ids[c[0] as usize], ids[c[1] as usize], ids[c[2] as usize]];
            let [a, q, r] = k.map(|i| p[i as usize]);
            let w = cross(sub(q, a), sub(r, a));
            let l = length(w);
            if l < 1e-12 { continue }
            t.push(k); n.push(unit(w)); area.push(l / 2.0);
        }
        Skin { p, t, n, area }
    }
    fn corners(&self, i: usize) -> [V3; 3] { self.t[i].map(|k| self.p[k as usize]) }
    /// The triangles of the face `place` is on: the nearest one facing that way, and those that carry smoothly on from it.
    fn face(&self, place: &Place) -> Vec<usize> {
        let way = unit(place.way);
        let near = |i: usize| {
            let c = self.corners(i);
            distance(place.at, c) + if dot(self.n[i], way) > 0.8 { 0.0 } else { 1e6 }
        };
        let Some(first) = (0..self.t.len()).min_by(|&a, &b| near(a).total_cmp(&near(b))) else { return Vec::new() };
        let mut beside: std::collections::HashMap<(u32, u32), Vec<usize>> = std::collections::HashMap::new();
        for (i, t) in self.t.iter().enumerate() { for k in 0..3 { let (a, b) = (t[k], t[(k + 1) % 3]); beside.entry((a.min(b), a.max(b))).or_default().push(i); } }
        let least = SMOOTH.to_radians().cos();
        let mut inside = vec![false; self.t.len()];
        inside[first] = true;
        let mut out = vec![first];
        let mut next = 0;
        while next < out.len() {
            let i = out[next];
            next += 1;
            for k in 0..3 {
                let (a, b) = (self.t[i][k], self.t[i][(k + 1) % 3]);
                for &j in beside.get(&(a.min(b), a.max(b))).map_or(&[][..], Vec::as_slice) {
                    if !inside[j] && dot(self.n[i], self.n[j]) > least { inside[j] = true; out.push(j); }
                }
            }
        }
        out
    }
}
/// How far a point is from a triangle.
fn distance(p: V3, [a, b, c]: [V3; 3]) -> f64 {
    let (ab, ac, ap) = (sub(b, a), sub(c, a), sub(p, a));
    let n = unit(cross(ab, ac));
    let h = dot(ap, n);
    let (d00, d01, d11, d20, d21) = (dot(ab, ab), dot(ab, ac), dot(ac, ac), dot(ap, ab), dot(ap, ac));
    let den = d00 * d11 - d01 * d01;
    let (v, w) = ((d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den);
    if v >= 0.0 && w >= 0.0 && v + w <= 1.0 { return h.abs() }
    let edge = |a: V3, b: V3| { let e = sub(b, a); let t = (dot(sub(p, a), e) / dot(e, e).max(1e-30)).clamp(0.0, 1.0); length(sub(p, [a[0] + e[0] * t, a[1] + e[1] * t, a[2] + e[2] * t])) };
    edge(a, b).min(edge(b, c)).min(edge(c, a))
}

type K24 = Box<[[f64; 24]; 24]>;
const CORNERS: [[usize; 3]; 8] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];

/// How stress follows strain (xx, yy, zz, xy, yz, zx), for a material that is the same every way.
fn elastic(m: Material) -> [[f64; 6]; 6] {
    let c = m.e / ((1.0 + m.nu) * (1.0 - 2.0 * m.nu));
    let mut d = [[0.0; 6]; 6];
    for i in 0..3 { for j in 0..3 { d[i][j] = c * if i == j { 1.0 - m.nu } else { m.nu }; } d[i + 3][i + 3] = m.e / (2.0 * (1.0 + m.nu)); }
    d
}
/// A place's strain from how fast a function changes along x, y and z, for a move along each: 6 rows, 3 columns.
fn strain_of(g: V3) -> [[f64; 3]; 6] {
    [[g[0], 0.0, 0.0], [0.0, g[1], 0.0], [0.0, 0.0, g[2]], [g[1], g[0], 0.0], [0.0, g[2], g[1]], [g[2], 0.0, g[0]]]
}
/// A brick: its stiffness, and at each corner its stress from the moves of its corners (6 rows of 24).
struct Brick { k: K24, stress: Box<[[[f64; 24]; 6]; 8]> }
impl Brick {
    fn new(h: V3, m: Material) -> Brick {
        let d = elastic(m);
        // Strain at (x, y, z) in -1..1: 24 columns for the corners' moves, 9 for the bending modes.
        let strain = |x: V3| {
            let mut b = [[0.0; 33]; 6];
            for (c, at) in CORNERS.iter().enumerate() {
                let s = at.map(|v| v as f64 * 2.0 - 1.0);
                let n = [0, 1, 2].map(|i| 1.0 + s[i] * x[i]);
                let g = [s[0] * n[1] * n[2] / (4.0 * h[0]), s[1] * n[0] * n[2] / (4.0 * h[1]), s[2] * n[0] * n[1] / (4.0 * h[2])];
                for (r, row) in strain_of(g).iter().enumerate() { for i in 0..3 { b[r][c * 3 + i] = row[i]; } }
            }
            for j in 0..3 {
                let mut g = [0.0; 3];
                g[j] = -4.0 * x[j] / h[j];
                for (r, row) in strain_of(g).iter().enumerate() { for i in 0..3 { b[r][24 + j * 3 + i] = row[i]; } }
            }
            b
        };
        let times = |b: &[[f64; 33]; 6]| { let mut o = [[0.0; 33]; 6]; for r in 0..6 { for k in 0..6 { if d[r][k] != 0.0 { for c in 0..33 { o[r][c] += d[r][k] * b[k][c]; } } } } o };
        let mut all = vec![[0.0f64; 33]; 33];
        let part = h[0] * h[1] * h[2] / 8.0;
        for at in CORNERS {
            let b = strain(at.map(|v| (v as f64 * 2.0 - 1.0) / 3f64.sqrt()));
            let db = times(&b);
            for i in 0..33 { for j in 0..33 { for r in 0..6 { all[i][j] += b[r][i] * db[r][j] * part; } } }
        }
        // The modes are the brick's own: worked out from its corners' moves (a = modes · u) and taken out of the matrix.
        let mut solve = vec![[0.0f64; 33]; 9];
        for i in 0..9 { for j in 0..9 { solve[i][j] = all[24 + i][24 + j]; } for j in 0..24 { solve[i][9 + j] = -all[24 + i][j]; } }
        for i in 0..9 {
            let p = solve[i][i];
            for v in &mut solve[i] { *v /= p }
            let row = solve[i];
            for (r, other) in solve.iter_mut().enumerate() { if r != i { let f = other[i]; for c in 0..33 { other[c] -= f * row[c]; } } }
        }
        let mut k: K24 = Box::new([[0.0; 24]; 24]);
        for i in 0..24 { for j in 0..24 { k[i][j] = all[i][j] + (0..9).map(|a| all[i][24 + a] * solve[a][9 + j]).sum::<f64>(); } }
        let mut stress = Box::new([[[0.0; 24]; 6]; 8]);
        for (c, at) in CORNERS.iter().enumerate() {
            let db = times(&strain(at.map(|v| v as f64 * 2.0 - 1.0)));
            for r in 0..6 { for j in 0..24 { stress[c][r][j] = db[r][j] + (0..9).map(|a| db[r][24 + a] * solve[a][9 + j]).sum::<f64>(); } }
        }
        Brick { k, stress }
    }
}

/// One grid: how full each brick is, which corners are in use, and which are held.
struct Grid { n: [usize; 3], fill: Vec<f32>, used: Vec<bool>, held: Vec<bool>, k: K24, under: Vec<[f64; 3]> }
impl Grid {
    fn new(n: [usize; 3], fill: Vec<f32>, held: Vec<bool>, k: K24) -> Grid {
        let mut g = Grid { n, fill, used: vec![false; (n[0] + 1) * (n[1] + 1) * (n[2] + 1)], held, k, under: Vec::new() };
        let mut under = vec![[0.0; 3]; g.used.len()];
        for z in 0..n[2] { for y in 0..n[1] { for x in 0..n[0] {
            let f = f64::from(g.fill[g.cell(x, y, z)]);
            if f == 0.0 { continue }
            for (c, d) in CORNERS.iter().enumerate() {
                let i = g.node(x + d[0], y + d[1], z + d[2]);
                g.used[i] = true;
                for a in 0..3 { under[i][a] += f * g.k[c * 3 + a][c * 3 + a]; }
            }
        } } }
        g.under = under;
        g
    }
    fn cell(&self, x: usize, y: usize, z: usize) -> usize { (z * self.n[1] + y) * self.n[0] + x }
    fn node(&self, x: usize, y: usize, z: usize) -> usize { (z * (self.n[1] + 1) + y) * (self.n[0] + 1) + x }
    fn free(&self, i: usize) -> bool { self.used[i] && !self.held[i] }
    /// The forces it takes to hold the corners at `u`: a corner at a time, over the layers on every core.
    fn times(&self, u: &[V3], out: &mut [V3]) {
        let layer = (self.n[0] + 1) * (self.n[1] + 1);
        in_parts(out, layer, |z, out| {
            for y in 0..=self.n[1] { for x in 0..=self.n[0] {
                let i = y * (self.n[0] + 1) + x;
                let mut f = [0.0; 3];
                if self.free(z * layer + i) {
                    // The brick the corner is the c-th corner of, for each c.
                    for (c, d) in CORNERS.iter().enumerate() {
                        let (Some(cx), Some(cy), Some(cz)) = (x.checked_sub(d[0]), y.checked_sub(d[1]), z.checked_sub(d[2])) else { continue };
                        if cx >= self.n[0] || cy >= self.n[1] || cz >= self.n[2] { continue }
                        let fill = f64::from(self.fill[self.cell(cx, cy, cz)]);
                        if fill == 0.0 { continue }
                        let first = self.node(cx, cy, cz);
                        let rows = [&self.k[c * 3], &self.k[c * 3 + 1], &self.k[c * 3 + 2]];
                        let mut sum = [0.0; 3];
                        for (e, d) in CORNERS.iter().enumerate() {
                            let w = &u[first + d[0] + d[1] * (self.n[0] + 1) + d[2] * layer];
                            for a in 0..3 { sum[a] += rows[a][e * 3] * w[0] + rows[a][e * 3 + 1] * w[1] + rows[a][e * 3 + 2] * w[2]; }
                        }
                        for a in 0..3 { f[a] += fill * sum[a]; }
                    }
                }
                out[i] = f;
            } }
        });
    }
    /// A step of smoothing: each corner moved by what is left over there (`r - K u`), more than half way.
    fn smooth(&self, u: &mut [V3], r: &[V3], rounds: usize) {
        let mut left = vec![[0.0; 3]; u.len()];
        for _ in 0..rounds {
            self.times(u, &mut left);
            for i in 0..u.len() { if self.free(i) { for a in 0..3 { u[i][a] += 0.55 * (r[i][a] - left[i][a]) / self.under[i][a]; } } }
        }
    }
}
/// Fills `out` a layer at a time, the layers shared out over the cores.
fn in_parts(out: &mut [V3], layer: usize, fill: impl Fn(usize, &mut [V3]) + Sync) {
    let layers = out.len() / layer;
    let cores = if out.len() < 4000 { 1 } else { std::thread::available_parallelism().map_or(1, usize::from).min(8).min(layers) };
    if cores == 1 { for (z, l) in out.chunks_mut(layer).enumerate() { fill(z, l) } return }
    let each = layers.div_ceil(cores);
    std::thread::scope(|s| {
        for (part, l) in out.chunks_mut(layer * each).enumerate() {
            let fill = &fill;
            s.spawn(move || for (z, l) in l.chunks_mut(layer).enumerate() { fill(part * each + z, l) });
        }
    });
}

/// The part as blocks of a few bricks each, every one moving and turning whole (six numbers a block), and that small
/// problem worked out once: what the smoothing is slow to find, the whole part bending, is found here at once.
struct Blocks { of: Vec<u32>, arm: Vec<V3>, first: Vec<usize>, rows: Vec<Vec<f64>> }
/// How a corner moves as its block does: along x, y, z, and turning about them, `r` from the block's middle.
fn carried(r: V3) -> [[f64; 6]; 3] {
    [[1.0, 0.0, 0.0, 0.0, r[2], -r[1]], [0.0, 1.0, 0.0, -r[2], 0.0, r[0]], [0.0, 0.0, 1.0, r[1], -r[0], 0.0]]
}
/// Two rows multiplied and summed, eight sums at once so the processor can do them side by side.
fn along(a: &[f64], b: &[f64]) -> f64 {
    let (x, y) = (a.chunks_exact(8), b.chunks_exact(8));
    let rest: f64 = x.remainder().iter().zip(y.remainder()).map(|(a, b)| a * b).sum();
    let mut sums = [0.0; 8];
    for (x, y) in x.zip(y) { for k in 0..8 { sums[k] += x[k] * y[k]; } }
    rest + sums.iter().sum::<f64>()
}
impl Blocks {
    fn new(g: &Grid, h: V3) -> Blocks {
        // Blocks as near to cubes as the bricks allow, about 600 of them.
        let bricks = g.fill.iter().filter(|f| **f > 0.0).count() as f64;
        let side = (bricks * h[0] * h[1] * h[2] / 600.0).cbrt().max(3.0 * h[0].max(h[1]).max(h[2]));
        let per = h.map(|v| ((side / v).round() as usize).max(2));
        let mut order = [0, 1, 2];
        let many = |k: usize| g.n[k] / per[k];
        // Numbered along the longest side last, so blocks that touch have numbers close together.
        order.sort_by_key(|&k| many(k));
        let wide = [0, 1, 2].map(|k| g.n[k] / per[k] + 1);
        let mut of = vec![u32::MAX; g.used.len()];
        let mut arm = vec![[0.0; 3]; g.used.len()];
        let mut number = std::collections::BTreeMap::new();
        let place = |x: usize, y: usize, z: usize| { let b = [x / per[0], y / per[1], z / per[2]]; ((b[order[2]] * wide[order[1]] + b[order[1]]) * wide[order[0]] + b[order[0]], b) };
        for z in 0..=g.n[2] { for y in 0..=g.n[1] { for x in 0..=g.n[0] { if g.free(g.node(x, y, z)) { number.insert(place(x, y, z).0, 0u32); } } } }
        for (i, n) in number.values_mut().enumerate() { *n = i as u32; }
        for z in 0..=g.n[2] { for y in 0..=g.n[1] { for x in 0..=g.n[0] {
            let i = g.node(x, y, z);
            if !g.free(i) { continue }
            let (key, b) = place(x, y, z);
            of[i] = number[&key];
            // Turns measured by the block's size, so they weigh about what the moves do.
            arm[i] = [0, 1, 2].map(|k| ([x, y, z][k] as f64 - (b[k] as f64 + 0.5) * per[k] as f64 + 0.5) * h[k] / side);
        } } }
        let count = number.len() * 6;
        let mut first: Vec<usize> = (0..count).collect();
        let bricks: Vec<[usize; 3]> = (0..g.n[2]).flat_map(|z| (0..g.n[1]).flat_map(move |y| (0..g.n[0]).map(move |x| [x, y, z]))).filter(|b| g.fill[g.cell(b[0], b[1], b[2])] > 0.0).collect();
        let corners = |b: &[usize; 3]| CORNERS.map(|d| g.node(b[0] + d[0], b[1] + d[1], b[2] + d[2]));
        for b in &bricks {
            let c = corners(b);
            let low = c.iter().map(|&i| of[i]).min().unwrap_or(u32::MAX) as usize * 6;
            for i in c { if of[i] != u32::MAX { for k in 0..6 { let row = of[i] as usize * 6 + k; first[row] = first[row].min(low); } } }
        }
        let mut rows: Vec<Vec<f64>> = (0..count).map(|i| vec![0.0; i + 1 - first[i]]).collect();
        for b in &bricks {
            let fill = f64::from(g.fill[g.cell(b[0], b[1], b[2])]);
            let c = corners(b);
            let moves = c.map(|i| carried(arm[i]));
            for (i, &ni) in c.iter().enumerate() {
                if of[ni] == u32::MAX { continue }
                for (j, &nj) in c.iter().enumerate() {
                    if of[nj] == u32::MAX || of[nj] > of[ni] { continue }
                    let mut half = [[0.0; 6]; 3];
                    for a in 0..3 { for d in 0..3 { let k = fill * g.k[i * 3 + a][j * 3 + d]; for m in 0..6 { half[a][m] += k * moves[j][d][m]; } } }
                    for l in 0..6 { let row = of[ni] as usize * 6 + l; for m in 0..6 {
                        let col = of[nj] as usize * 6 + m;
                        if col <= row { rows[row][col - first[row]] += (0..3).map(|a| moves[i][a][l] * half[a][m]).sum::<f64>(); }
                    } }
                }
            }
        }
        // Cholesky inside the envelope. A turn a block has too few corners to make is left out.
        for i in 0..count {
            let whole = rows[i][i - first[i]];
            let (done, rest) = rows.split_at_mut(i);
            let row = &mut rest[0];
            for j in first[i]..i {
                let from = first[i].max(first[j]);
                let s = along(&row[from - first[i]..j - first[i]], &done[j][from - first[j]..j - first[j]]);
                row[j - first[i]] = (row[j - first[i]] - s) * done[j][j - first[j]];
            }
            let last = i - first[i];
            let left = row[last] - row[..last].iter().map(|v| v * v).sum::<f64>();
            // Kept turned over, to multiply by; nothing for one left out.
            row[last] = if left > whole * 1e-9 && left > 0.0 { 1.0 / left.sqrt() } else { 0.0 };
        }
        Blocks { of, arm, first, rows }
    }
    /// The moves that answer the forces `r`, as far as whole blocks can.
    fn mend(&self, r: &[V3], u: &mut [V3]) {
        let mut b = vec![0.0; self.rows.len()];
        for (i, &n) in self.of.iter().enumerate() { if n != u32::MAX { let c = carried(self.arm[i]); for m in 0..6 { b[n as usize * 6 + m] += (0..3).map(|a| c[a][m] * r[i][a]).sum::<f64>(); } } }
        for i in 0..b.len() {
            let (f, row) = (self.first[i], &self.rows[i]);
            let s = along(&row[..i - f], &b[f..i]);
            b[i] = (b[i] - s) * row[i - f];
        }
        for i in (0..b.len()).rev() {
            let (f, row) = (self.first[i], &self.rows[i]);
            b[i] *= row[i - f];
            let v = b[i];
            for (to, a) in b[f..i].iter_mut().zip(row) { *to -= a * v; }
        }
        for (i, &n) in self.of.iter().enumerate() { if n != u32::MAX { let c = carried(self.arm[i]); for a in 0..3 { u[i][a] += (0..6).map(|m| c[a][m] * b[n as usize * 6 + m]).sum::<f64>(); } } }
    }
}
/// Close to the answer for `r`: smooth, move the blocks, smooth again. The same both ways round, so the conjugate
/// gradients may lean on it.
fn round(g: &Grid, blocks: &Blocks, r: &[V3]) -> Vec<V3> {
    let mut u = vec![[0.0; 3]; r.len()];
    g.smooth(&mut u, r, 2);
    let mut left = vec![[0.0; 3]; r.len()];
    g.times(&u, &mut left);
    for i in 0..r.len() { for a in 0..3 { left[i][a] = r[i][a] - left[i][a]; } }
    blocks.mend(&left, &mut u);
    g.smooth(&mut u, r, 2);
    u
}
fn sum(a: &[V3], b: &[V3]) -> f64 { a.iter().zip(b).map(|(a, b)| dot(*a, *b)).sum() }

/// How the corners move under `f`.
fn solve(g: &Grid, h: V3, f: &[V3]) -> Result<Vec<V3>, String> {
    let blocks = Blocks::new(g, h);
    let mut u = vec![[0.0; 3]; f.len()];
    let mut r: Vec<V3> = f.iter().enumerate().map(|(i, v)| if g.free(i) { *v } else { [0.0; 3] }).collect();
    let start = sum(&r, &r).sqrt();
    if start == 0.0 { return Ok(u) }
    let mut z = round(g, &blocks, &r);
    let mut p = z.clone();
    let mut rz = sum(&r, &z);
    let mut kp = vec![[0.0; 3]; f.len()];
    for _ in 0..600 {
        g.times(&p, &mut kp);
        let bend = sum(&p, &kp);
        if !(bend > 0.0) { break }
        let step = rz / bend;
        for i in 0..u.len() { for a in 0..3 { u[i][a] += step * p[i][a]; r[i][a] -= step * kp[i][a]; } }
        if sum(&r, &r).sqrt() < start * 1e-6 { return Ok(u) }
        z = round(g, &blocks, &r);
        let next = sum(&r, &z);
        let keep = next / rz;
        rz = next;
        for i in 0..p.len() { for a in 0..3 { p[i][a] = z[i][a] + keep * p[i][a]; } }
    }
    Err("the check did not settle: hold the part at a larger face, or more of them".into())
}

/// How much of each brick the part fills, from lines up through it (nine a column).
fn filled(skin: &Skin, lo: V3, h: V3, n: [usize; 3]) -> Vec<f32> {
    const S: usize = 3;
    let (w, d) = (n[0] * S, n[1] * S);
    let mut cuts: Vec<Vec<f64>> = vec![Vec::new(); w * d];
    // A hair off the middle, so no line runs along an edge.
    let at = |i: usize, h: f64| (i as f64 + 0.500_173) * h / S as f64;
    for i in 0..skin.t.len() {
        let [a, b, c] = skin.corners(i).map(|p| sub(p, lo));
        let area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
        if area.abs() < 1e-14 { continue }
        let span = |k: usize, most: usize| {
            let (l, m) = (a[k].min(b[k]).min(c[k]), a[k].max(b[k]).max(c[k]));
            (((l / h[k] * S as f64 - 1.0).floor().max(0.0)) as usize, ((m / h[k] * S as f64 + 1.0).ceil().max(0.0) as usize).min(most))
        };
        let ((x0, x1), (y0, y1)) = (span(0, w), span(1, d));
        for y in y0..y1 { let py = at(y, h[1]); for x in x0..x1 {
            let px = at(x, h[0]);
            let v = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area;
            let t = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area;
            if v >= 0.0 && t >= 0.0 && v + t <= 1.0 { cuts[y * w + x].push(a[2] + v * (b[2] - a[2]) + t * (c[2] - a[2])); }
        } }
    }
    let mut fill = vec![0.0f32; n[0] * n[1] * n[2]];
    for (i, line) in cuts.iter_mut().enumerate() {
        line.sort_by(f64::total_cmp);
        let (x, y) = (i % w / S, i / w / S);
        for pair in line.chunks_exact(2) {
            let (a, b) = (pair[0] / h[2], pair[1] / h[2]);
            for z in (a.floor().max(0.0) as usize)..(b.ceil().max(0.0) as usize).min(n[2]) {
                fill[(z * n[1] + y) * n[0] + x] += ((b.min(z as f64 + 1.0) - a.max(z as f64)).max(0.0) / (S * S) as f64) as f32;
            }
        }
    }
    for f in &mut fill { *f = if *f < LEAST { 0.0 } else { f.min(1.0) } }
    fill
}

/// Only the bricks joined to a held corner: a loose piece would fly off.
fn joined(g: &Grid) -> Vec<bool> {
    let mut seen = vec![false; g.fill.len()];
    let mut todo = Vec::new();
    for z in 0..g.n[2] { for y in 0..g.n[1] { for x in 0..g.n[0] {
        let c = g.cell(x, y, z);
        if g.fill[c] > 0.0 && CORNERS.iter().any(|d| g.held[g.node(x + d[0], y + d[1], z + d[2])]) { seen[c] = true; todo.push([x, y, z]); }
    } } }
    while let Some(at) = todo.pop() {
        for k in 0..3 { for up in [false, true] {
            let mut to = at;
            if up { to[k] += 1; if to[k] >= g.n[k] { continue } } else { if to[k] == 0 { continue } to[k] -= 1; }
            let c = g.cell(to[0], to[1], to[2]);
            if g.fill[c] > 0.0 && !seen[c] { seen[c] = true; todo.push(to); }
        } }
    }
    seen
}

/// Points spread over a face, each with its share of the area.
fn spread(skin: &Skin, face: &[usize], apart: f64) -> Vec<(V3, f64)> {
    let mut out = Vec::new();
    for &i in face {
        let [a, b, c] = skin.corners(i);
        let long = length(sub(b, a)).max(length(sub(c, a))).max(length(sub(c, b)));
        let n = ((long / apart).ceil() as usize).clamp(1, 400);
        let share = skin.area[i] / (n * n) as f64;
        for u in 0..n { for v in 0..n - u { for flip in 0..2 {
            if flip == 1 && u + v + 1 >= n { continue }
            let third = if flip == 0 { 1.0 / 3.0 } else { 2.0 / 3.0 };
            let (s, t) = ((u as f64 + third) / n as f64, (v as f64 + third) / n as f64);
            out.push(([0, 1, 2].map(|k| a[k] + s * (b[k] - a[k]) + t * (c[k] - a[k])), share));
        } } }
    }
    out
}

/// The part held and pushed as said. `bricks` is how many to use, about.
pub fn check(b: &Body<'_>, m: Material, held: &[Place], loads: &[Place], bricks: f64) -> Result<Answer, String> {
    if held.is_empty() { return Err("choose at least one face the part is held at".into()) }
    if loads.iter().all(|l| length(l.force) == 0.0) { return Err("choose at least one face that is pushed or pulled, and how hard".into()) }
    let skin = Skin::of(b);
    if skin.t.is_empty() || b.volume <= 0.0 { return Err("the part has nothing in it yet".into()) }
    let (lo, hi) = (b.min, b.max);
    let size = sub(hi, lo);
    let side = (b.volume / bricks).cbrt().max((size[0] * size[1] * size[2] / MOST_CELLS).cbrt());
    // Whole bricks along each side, so a flat outside is the bricks' own.
    let n = size.map(|s| ((s / side).round() as usize).max(1));
    let h = [0, 1, 2].map(|k| size[k] / n[k] as f64);
    let brick = Brick::new(h, m);
    let corners = (n[0] + 1) * (n[1] + 1) * (n[2] + 1);
    let mut g = Grid::new(n, filled(&skin, lo, h, n), vec![false; corners], brick.k.clone());
    // The nearest corner in use to a point of the surface.
    let nearest = |g: &Grid, p: V3| -> Option<usize> {
        let q = [0, 1, 2].map(|k| (p[k] - lo[k]) / h[k]);
        let c = q.map(|v| v.round() as i64);
        let mut best: Option<(f64, usize)> = None;
        for dz in -1..=1 { for dy in -1..=1 { for dx in -1..=1 {
            let t = [c[0] + dx, c[1] + dy, c[2] + dz];
            if (0..3).any(|k| t[k] < 0 || t[k] > n[k] as i64) { continue }
            let i = g.node(t[0] as usize, t[1] as usize, t[2] as usize);
            if !g.used[i] { continue }
            let far = (0..3).map(|k| (t[k] as f64 - q[k]).powi(2)).sum::<f64>();
            if best.is_none_or(|(b, _)| far < b) { best = Some((far, i)); }
        } } }
        best.map(|(_, i)| i)
    };
    let apart = h[0].min(h[1]).min(h[2]) * 0.7;
    for place in held { for (p, _) in spread(&skin, &skin.face(place), apart) { if let Some(i) = nearest(&g, p) { g.held[i] = true; } } }
    if !g.held.contains(&true) { return Err("the faces it is held at were not found on the part".into()) }
    let kept = joined(&g);
    let fill = g.fill.iter().zip(&kept).map(|(f, k)| if *k { *f } else { 0.0 }).collect();
    let g = Grid::new(n, fill, g.held, brick.k.clone());
    let mut f = vec![[0.0; 3]; corners];
    for load in loads {
        let points = spread(&skin, &skin.face(load), apart);
        let area: f64 = points.iter().map(|p| p.1).sum();
        let mut landed = 0.0;
        for (p, a) in &points { if let Some(i) = nearest(&g, *p) { landed += a; for k in 0..3 { f[i][k] += load.force[k] * a / area; } } }
        if landed < area * 0.5 { return Err("a face that is pushed is on a piece that nothing holds".into()) }
    }
    if (0..corners).all(|i| !g.free(i) || length(f[i]) == 0.0) { return Err("every face that is pushed is also held, so nothing moves".into()) }
    let u = solve(&g, h, &f)?;

    // Stress at each corner: what the bricks round it say, the fuller ones counting for more.
    let mut stress = vec![[0.0f64; 6]; corners];
    let mut weight = vec![0.0f64; corners];
    for z in 0..n[2] { for y in 0..n[1] { for x in 0..n[0] {
        let full = f64::from(g.fill[g.cell(x, y, z)]);
        if full == 0.0 { continue }
        let w = full.powi(4);
        let mut moves = [0.0; 24];
        for (c, d) in CORNERS.iter().enumerate() { moves[c * 3..c * 3 + 3].copy_from_slice(&u[g.node(x + d[0], y + d[1], z + d[2])]); }
        for (c, d) in CORNERS.iter().enumerate() {
            let i = g.node(x + d[0], y + d[1], z + d[2]);
            weight[i] += w;
            for r in 0..6 { stress[i][r] += w * brick.stress[c][r].iter().zip(&moves).map(|(a, b)| a * b).sum::<f64>(); }
        }
    } } }
    let mises: Vec<f64> = stress.iter().zip(&weight).map(|(s, w)| {
        if *w == 0.0 { return 0.0 }
        let [x, y, z, a, b, c] = s.map(|v| v / w);
        (0.5 * ((x - y).powi(2) + (y - z).powi(2) + (z - x).powi(2)) + 3.0 * (a * a + b * b + c * c)).sqrt()
    }).collect();

    // Corners within two bricks of a held one.
    let mut by_held = g.held.clone();
    for _ in 0..2 {
        let before = by_held.clone();
        for z in 0..=n[2] { for y in 0..=n[1] { for x in 0..=n[0] {
            let i = g.node(x, y, z);
            let layer = (n[0] + 1) * (n[1] + 1);
            by_held[i] = before[i] || (x > 0 && before[i - 1]) || (x < n[0] && before[i + 1]) || (y > 0 && before[i - n[0] - 1]) || (y < n[1] && before[i + n[0] + 1]) || (z > 0 && before[i - layer]) || (z < n[2] && before[i + layer]);
        } } }
    }
    let (positions, triangles) = fine(&skin, h[0].max(h[1]).max(h[2]) * 1.6);
    let mut answer = Answer { positions: Vec::with_capacity(positions.len() * 3), triangles, stress: Vec::new(), moved: Vec::new(), most: 0.0, most_at: lo, furthest: 0.0, brick: h, bricks: g.fill.iter().filter(|f| **f > 0.0).count() };
    for p in &positions {
        let q = [0, 1, 2].map(|k| ((p[k] - lo[k]) / h[k]).clamp(0.0, n[k] as f64));
        let c = [0, 1, 2].map(|k| (q[k] as usize).min(n[k] - 1));
        let (mut s, mut d, mut all, mut clear) = (0.0, [0.0; 3], 0.0, true);
        for t in CORNERS {
            let w: f64 = (0..3).map(|k| { let e = q[k] - c[k] as f64; if t[k] == 1 { e } else { 1.0 - e } }).product();
            let i = g.node(c[0] + t[0], c[1] + t[1], c[2] + t[2]);
            if !g.used[i] || w == 0.0 { continue }
            all += w; s += w * mises[i];
            clear &= !by_held[i];
            for k in 0..3 { d[k] += w * u[i][k]; }
        }
        if all > 0.0 { s /= all; d = d.map(|v| v / all); }
        if clear && s > answer.most { answer.most = s; answer.most_at = *p; }
        answer.furthest = answer.furthest.max(length(d));
        answer.positions.extend(p.map(|v| v as f32));
        answer.stress.push(s as f32);
        answer.moved.extend(d.map(|v| v as f32));
    }
    // A part so small that all of it is by where it is held.
    if answer.most == 0.0 { answer.most = answer.stress.iter().fold(0.0, |a: f64, s| a.max(f64::from(*s))); }
    Ok(answer)
}

/// The surface with no edge longer than `most`: the longest edge of a triangle halved until none is, so neighbours
/// halve the edge they share in the same places.
fn fine(skin: &Skin, most: f64) -> (Vec<V3>, Vec<u32>) {
    let mut p = skin.p.clone();
    let mut middle = std::collections::HashMap::new();
    let mut todo: Vec<[u32; 3]> = skin.t.clone();
    let mut out = Vec::new();
    while let Some(t) = todo.pop() {
        let long = |k: usize| { let (a, b) = (t[k], t[(k + 1) % 3]); length(sub(p[a as usize], p[b as usize])) };
        let k = (0..3).max_by(|&a, &b| long(a).total_cmp(&long(b))).unwrap_or(0);
        if long(k) <= most || out.len() + todo.len() * 3 > 1_500_000 { out.extend(t); continue }
        let (a, b, c) = (t[k], t[(k + 1) % 3], t[(k + 2) % 3]);
        let m = *middle.entry((a.min(b), a.max(b))).or_insert_with(|| { let (q, r) = (p[a as usize], p[b as usize]); p.push([0, 1, 2].map(|k| (q[k] + r[k]) / 2.0)); (p.len() - 1) as u32 });
        todo.push([a, m, c]);
        todo.push([m, b, c]);
    }
    (p, out)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;
    const STEEL: Material = Material { e: 210_000.0, nu: 0.3, yields: 235.0 };
    fn at(at: V3, way: V3, force: V3) -> Place { Place { at, way, force } }
    /// An outline pulled up `h`: flat ends fanned from its first corner, so it must be convex.
    fn pulled(outline: &[[f64; 2]], h: f64) -> (Vec<f32>, Vec<u32>) {
        let n = outline.len() as u32;
        let p = [0.0, h].iter().flat_map(|z| outline.iter().flat_map(move |[x, y]| [*x as f32, *y as f32, *z as f32])).collect();
        let mut t = Vec::new();
        for i in 1..n - 1 { t.extend([0, i + 1, i, n, n + i, n + i + 1]); }
        for i in 0..n { let j = (i + 1) % n; t.extend([i, j, n + j, i, n + j, n + i]); }
        (p, t)
    }
    /// A block from `lo` to `hi`.
    fn block(lo: V3, hi: V3) -> (Vec<f32>, Vec<u32>) {
        let (mut p, t) = pulled(&[[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]], hi[2] - lo[2]);
        for z in p.iter_mut().skip(2).step_by(3) { *z += lo[2] as f32; }
        (p, t)
    }
    fn body((p, t): &(Vec<f32>, Vec<u32>), volume: f64) -> Body<'_> {
        let of = |k: usize| p.iter().skip(k).step_by(3).map(|v| f64::from(*v));
        Body { positions: p, triangles: t, volume, min: [0, 1, 2].map(|k| of(k).fold(f64::MAX, f64::min)), max: [0, 1, 2].map(|k| of(k).fold(f64::MIN, f64::max)) }
    }

    /// A bar held at one end and pushed down at the other, against the beam formulas: moves F L³ / 3 E I, and stress
    /// F L c / I where it is held.
    #[test]
    fn a_bar_bends_as_the_beam_formula_says() {
        let made = block([0.0, -5.0, 0.0], [100.0, 5.0, 10.0]);
        let held = [at([0.0, 0.0, 5.0], [-1.0, 0.0, 0.0], [0.0; 3])];
        let push = [at([100.0, 0.0, 5.0], [1.0, 0.0, 0.0], [0.0, 0.0, -100.0])];
        let a = check(&body(&made, 10_000.0), STEEL, &held, &push, 10_000.0).unwrap();
        let i = 10f64.powi(4) / 12.0;
        let (moves, stress) = (100.0 * 1e6 / (3.0 * 210_000.0 * i), 100.0 * 100.0 * 5.0 / i);
        assert!((a.furthest / moves - 1.0).abs() < 0.02, "{} for {moves}", a.furthest);
        assert!(a.most > stress * 0.93 && a.most < stress * 1.05, "{} for {stress}", a.most);
        assert!(a.most_at[0] < 6.0, "{:?}", a.most_at);
        // Half way along, on top, half as much.
        let mid = a.positions.chunks(3).zip(&a.stress).filter(|(p, _)| (p[0] - 50.0).abs() < 3.0 && p[2] > 9.99).map(|(p, s)| f64::from(*s) / (f64::from(100.0 - p[0]) * 100.0 * 5.0 / i)).collect::<Vec<_>>();
        assert!(!mid.is_empty() && mid.iter().all(|r| (r - 1.0).abs() < 0.05), "{mid:?}");
    }

    /// A thin plate a brick or two thick still bends as it should (plain bricks would be many times too stiff).
    #[test]
    fn a_thin_plate_is_not_too_stiff() {
        let made = block([0.0, -10.0, 0.0], [100.0, 10.0, 2.0]);
        let a = check(&body(&made, 4000.0), Material { nu: 0.0, ..STEEL }, &[at([0.0, 0.0, 1.0], [-1.0, 0.0, 0.0], [0.0; 3])], &[at([100.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.0, 0.0, -5.0])], 500.0).unwrap();
        let moves = 5.0 * 1e6 / (3.0 * 210_000.0 * 20.0 * 8.0 / 12.0);
        assert!((a.furthest / moves - 1.0).abs() < 0.04, "{} for {moves}", a.furthest);
    }

    /// A round post pulled along: force over area, though no brick follows its round side.
    #[test]
    fn a_round_post_pulled_is_loaded_evenly() {
        let round: Vec<[f64; 2]> = (0..64).map(|i| { let a = std::f64::consts::TAU * f64::from(i) / 64.0; [5.0 * a.cos(), 5.0 * a.sin()] }).collect();
        let made = pulled(&round, 40.0);
        let area = 32.0 * 25.0 * (std::f64::consts::TAU / 64.0).sin();
        let a = check(&body(&made, area * 40.0), STEEL, &[at([0.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0; 3])], &[at([0.0, 0.0, 40.0], [0.0, 0.0, 1.0], [0.0, 0.0, area * 10.0])], 20_000.0).unwrap();
        let mid: Vec<f32> = a.positions.chunks(3).zip(&a.stress).filter(|(p, _)| (p[2] - 20.0).abs() < 6.0).map(|(_, s)| *s).collect();
        assert!(mid.len() > 50 && mid.iter().all(|s| (s - 10.0).abs() < 1.2), "{:?}", mid.iter().fold((f32::MAX, 0f32), |(a, b), s| (a.min(*s), b.max(*s))));
        assert!((a.furthest / (10.0 * 40.0 / 210_000.0) - 1.0).abs() < 0.05, "{}", a.furthest);
    }

    #[test]
    fn a_face_runs_round_a_round_side_and_stops_at_an_edge() {
        let made = pulled(&(0..32).map(|i| { let a = std::f64::consts::TAU * f64::from(i) / 32.0; [a.cos(), a.sin()] }).collect::<Vec<_>>(), 2.0);
        let skin = Skin::of(&body(&made, 6.0));
        let count = |p: Place| skin.face(&p).len();
        assert_eq!(count(at([1.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.0; 3])), 64);
        assert_eq!(count(at([0.0, 0.0, 2.0], [0.0, 0.0, 1.0], [0.0; 3])), 30);
    }

    #[test]
    fn what_cannot_be_checked_says_why() {
        let (mut p, mut t) = block([-5.0, -5.0, 0.0], [5.0, 5.0, 10.0]);
        let (q, u) = block([18.0, -2.0, 0.0], [22.0, 2.0, 4.0]);
        t.extend(u.iter().map(|i| i + 8));
        p.extend(q);
        let made = (p, t);
        let (floor, up) = (at([0.0; 3], [0.0, 0.0, -1.0], [0.0; 3]), at([0.0, 0.0, 10.0], [0.0, 0.0, 1.0], [0.0, 0.0, -9.0]));
        let why = |h: &[Place], l: &[Place]| check(&body(&made, 1064.0), STEEL, h, l, 500.0).err().unwrap_or_default();
        assert!(why(&[], &[up.clone()]).contains("held at"));
        assert!(why(&[floor.clone()], &[floor.clone()]).contains("how hard"));
        assert!(why(&[floor.clone()], &[at([0.0; 3], [0.0, 0.0, -1.0], [0.0, 0.0, 5.0])]).contains("also held"));
        assert!(why(&[floor.clone()], &[at([20.0, 0.0, 4.0], [0.0, 0.0, 1.0], [0.0, 0.0, -9.0])]).contains("nothing holds"));
        assert_eq!(why(&[floor], &[up]), "");
    }

    /// Timed by hand: cargo test -p mobius-stress speed -- --ignored --nocapture
    #[test]
    #[ignore = "a timing, not a check"]
    fn speed() {
        for hi in [[100.0, 100.0, 2.0], [40.0, 40.0, 40.0]] {
            let made = block([0.0; 3], hi);
            let t = std::time::Instant::now();
            let a = check(&body(&made, hi[0] * hi[1] * hi[2]), STEEL, &[at([0.0, 5.0, 1.0], [-1.0, 0.0, 0.0], [0.0; 3])], &[at([hi[0], 5.0, 1.0], [1.0, 0.0, 0.0], [0.0, 0.0, -50.0])], BRICKS).unwrap();
            println!("{hi:?}: {} bricks in {:?}: {:.2} MPa, {:.4} mm", a.bricks, t.elapsed(), a.most, a.furthest);
        }
    }
}
