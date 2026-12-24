//! Laying the copper: each net's pads are joined by the shortest way that keeps clear of everything else, on a grid a
//! quarter of a millimeter wide, over two sides. A net that finds no way pushes others aside, which are then laid again.
//! What is left of the back becomes ground.
use super::packages::P;
use super::shape::{Shape, far};
use super::{APART, Board, Copper, EDGE, Joined, Laid, POUR, POUR_APART, THIN, Track, VIA, VIA_HOLE, Via, WIDE, clear_of_edge};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet, VecDeque};

const STEP: f64 = POUR_APART;
/// How much further than it must the copper laid here keeps.
const SPARE: f64 = 0.02;

#[derive(Clone, Copy, Default)]
struct Grid { nx: usize, ny: usize }
impl Grid {
    fn of(b: &Board) -> Grid { Grid { nx: (b.size[0] / STEP) as usize + 1, ny: (b.size[1] / STEP) as usize + 1 } }
    fn side(self) -> usize { self.nx * self.ny }
    fn place(self, i: usize) -> P { let i = i % self.side(); [(i % self.nx) as f64 * STEP, (i / self.nx) as f64 * STEP] }
    fn near(self, p: P) -> usize { let at = |v: f64, n: usize| ((v / STEP).round().max(0.0) as usize).min(n - 1); at(p[1], self.ny) * self.nx + at(p[0], self.nx) }
    /// Every crossing closer to the shape than `d`.
    fn within(self, s: &Shape, d: f64, mut f: impl FnMut(usize)) {
        let [a, b] = s.bounds();
        let at = |v: f64, n: usize| ((v / STEP).max(0.0) as usize).min(n - 1);
        for y in at(a[1] - d, self.ny)..=at(b[1] + d + STEP, self.ny) { for x in at(a[0] - d, self.nx)..=at(b[0] + d + STEP, self.nx) {
            if s.from([x as f64 * STEP, y as f64 * STEP]) < d - 1e-9 { f(y * self.nx + x); }
        } }
    }
}

/// The ground over the back: which crossings it covers, piece by piece, and how its pads are joined to it.
#[derive(Default)]
pub struct Pour { grid: Grid, piece: Vec<u32>, ground: Option<usize>, joined: HashMap<(usize, usize), Vec<u32>>, live: HashSet<u32>, pub spokes: Vec<(P, P)> }
impl Pour {
    fn at(&self, p: P) -> Option<u32> { if self.piece.is_empty() { return None; } let i = self.grid.near(p); (self.piece[i] > 0 && far(self.grid.place(i), p) < STEP).then(|| self.piece[i]) }
    /// It as lines from left to right.
    pub fn runs(&self) -> Vec<[P; 2]> {
        let mut out = vec![];
        for y in 0..self.grid.ny {
            let mut from = None;
            for x in 0..=self.grid.nx {
                let on = x < self.grid.nx && self.live.contains(&self.piece[y * self.grid.nx + x]);
                match (on, from) { (true, None) => from = Some(x), (false, Some(f)) => { out.push([[f as f64 * STEP, y as f64 * STEP], [(x - 1) as f64 * STEP, y as f64 * STEP]]); from = None; } _ => {} }
            }
        }
        out
    }
}

pub fn pour(b: &Board, j: &Joined) -> Pour {
    let Some(ground) = j.ground else { return Pour::default() };
    let (grid, copper) = (Grid::of(b), b.copper(j));
    let mut open = vec![true; grid.side()];
    let keep = POUR_APART + POUR / 2.0;
    for (i, o) in open.iter_mut().enumerate() { if b.inside(grid.place(i)) < EDGE + POUR / 2.0 { *o = false; } }
    // Ground's own legs too are kept apart, and joined by four thin spokes: a solid sheet would draw off the iron's heat.
    for c in copper.iter().filter(|c| c.back && (c.net != Some(ground) || c.pad.is_some() && c.hole > 0.0)) { grid.within(&c.shape, keep, |i| open[i] = false); }
    let mut piece = vec![0u32; grid.side()];
    let mut next = 0;
    for i in 0..piece.len() {
        if !open[i] || piece[i] > 0 { continue; }
        next += 1;
        let mut todo = vec![i];
        piece[i] = next;
        while let Some(k) = todo.pop() {
            let (x, y) = (k % grid.nx, k / grid.nx);
            for (go, m) in [(x > 0, k.wrapping_sub(1)), (x + 1 < grid.nx, k + 1), (y > 0, k.wrapping_sub(grid.nx)), (y + 1 < grid.ny, k + grid.nx)] { if go && open[m] && piece[m] == 0 { piece[m] = next; todo.push(m); } }
        }
    }
    let mut out = Pour { grid, piece, ground: Some(ground), ..Pour::default() };
    for c in copper.iter().filter(|c| c.net == Some(ground)) {
        match (c.pad, c.shape) {
            (Some(pad), s) if c.hole > 0.0 => {
                let [a, z] = s.bounds();
                let (m, r) = ([f64::midpoint(a[0], z[0]), f64::midpoint(a[1], z[1])], (z[0] - a[0]) / 2.0 + keep + STEP);
                for d in [[1.0, 0.0], [-1.0, 0.0], [0.0, 1.0], [0.0, -1.0]] {
                    let end = [m[0] + d[0] * r, m[1] + d[1] * r];
                    let Some(p) = out.at(end) else { continue };
                    let to = grid.place(grid.near(end));
                    let spoke = Shape::Line(m, to, POUR / 2.0);
                    if copper.iter().any(|o| o.back && o.net != Some(ground) && o.shape.apart(&spoke) < APART) { continue; }
                    out.spokes.push((m, to));
                    out.live.insert(p);
                    out.joined.entry(pad).or_default().push(p);
                }
            }
            (None, Shape::Line(a, z, _)) if c.back => for p in [a, z] { if let Some(k) = out.at(p) { out.live.insert(k); } },
            _ => {}
        }
    }
    out
}

/// A net's copper, by what of it hangs together.
pub fn groups(copper: &[Copper], net: usize, pour: &Pour) -> Vec<Vec<usize>> {
    let mine: Vec<usize> = (0..copper.len()).filter(|i| copper[*i].net == Some(net)).collect();
    let grounded = pour.ground == Some(net);
    let pieces = |i: usize| -> Vec<u32> {
        let c = &copper[i];
        if !grounded || !c.back { return vec![]; }
        match (c.pad, c.shape) { (Some(p), _) => pour.joined.get(&p).cloned().unwrap_or_default(), (None, Shape::Line(a, b, _)) => [a, b].iter().filter_map(|p| pour.at(*p)).collect(), _ => vec![] }
    };
    let on: Vec<Vec<u32>> = mine.iter().map(|i| pieces(*i)).collect();
    let mut left: Vec<usize> = (0..mine.len()).collect();
    let mut out = vec![];
    while let Some(first) = left.pop() {
        let mut group = vec![first];
        let mut k = 0;
        while k < group.len() {
            let a = group[k];
            let c = &copper[mine[a]];
            left.retain(|o| {
                let d = &copper[mine[*o]];
                // Four legs of a button are two: the part joins them itself.
                let through = matches!((c.pad, d.pad), (Some((p, x)), Some((q, y))) if p == q && x != y);
                let joins = (c.front && d.front || c.back && d.back) && c.shape.apart(&d.shape) <= 1e-6 || on[a].iter().any(|p| on[*o].contains(p)) || through && c.net == d.net && same_leg(copper, mine[a], mine[*o]);
                if joins { group.push(*o); }
                !joins
            });
            k += 1;
        }
        out.push(group.into_iter().map(|i| mine[i]).collect());
    }
    out.sort_by_key(|g: &Vec<usize>| g.iter().min().copied());
    out
}
/// Whether two pads of one part are the same leg inside it: a button's pairs, a regulator's tab.
fn same_leg(copper: &[Copper], a: usize, b: usize) -> bool { copper[a].leg.is_some() && copper[a].leg == copper[b].leg }

#[derive(Clone, Copy, PartialEq)]
struct Cost(f32);
impl Eq for Cost {}
impl PartialOrd for Cost { fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> { Some(self.cmp(o)) } }
impl Ord for Cost { fn cmp(&self, o: &Self) -> std::cmp::Ordering { self.0.total_cmp(&o.0) } }

const OPEN: u8 = 0;
const SOFT: u8 = 1;
const SHUT: u8 = 2;

struct Router<'a> { b: &'a mut Board, j: &'a Joined, grid: Grid, /** Where nets fought over a place: dearer each time. */ worn: Vec<f32> }

impl Router<'_> {
    /// Join this net all the way; the nets that had to give way for it, or nothing when there is no way.
    fn join(&mut self, net: usize, push: bool) -> Option<Vec<usize>> {
        let mut moved = vec![];
        for _ in 0..400 {
            let copper = self.b.copper(self.j);
            let pour = if self.j.ground == Some(net) { pour(self.b, self.j) } else { Pour::default() };
            let mut groups = groups(&copper, net, &pour);
            groups.retain(|g| g.iter().any(|i| copper[*i].pad.is_some()));
            if groups.len() < 2 { return Some(moved); }
            // From the smallest: it has the fewest ways out.
            let from = groups.iter().enumerate().min_by_key(|(_, g)| g.len()).map_or(0, |(i, _)| i);
            let start = groups.swap_remove(from);
            let widths: &[f64] = if self.j.wide[net] && !push { &[WIDE, THIN] } else { &[THIN] };
            let (tracks, vias) = widths.iter().find_map(|w| self.way(&copper, &pour, net, *w, &start, &groups, push))?;
            // Whatever is now too close goes, and is laid again later.
            let new: Vec<(Shape, bool, bool)> = tracks.iter().flat_map(|t| t.points.windows(2).map(|w| (Shape::Line(w[0], w[1], t.width / 2.0), !t.back, t.back))).chain(vias.iter().map(|v| (Shape::disc(v.at, VIA / 2.0), true, true))).collect();
            let hit: HashSet<usize> = copper.iter().filter(|c| c.laid.is_some() && c.net != Some(net) && new.iter().any(|(s, f, k)| (*f && c.front || *k && c.back) && s.apart(&c.shape) < APART)).filter_map(|c| c.net).collect();
            self.b.tracks.retain(|t| !hit.contains(&t.net));
            self.b.vias.retain(|v| !hit.contains(&v.net));
            let mut hit: Vec<usize> = hit.into_iter().collect();
            hit.sort_unstable();
            moved.extend(hit);
            self.b.tracks.extend(tracks);
            self.b.vias.extend(vias);
        }
        None
    }

    fn way(&mut self, copper: &[Copper], pour: &Pour, net: usize, width: f64, start: &[usize], goals: &[Vec<usize>], push: bool) -> Option<(Vec<Track>, Vec<Via>)> {
        let (g, side) = (self.grid, self.grid.side());
        let mut shut = vec![OPEN; side * 2];
        let mut no_via = vec![OPEN; side];
        for i in 0..side { let e = self.b.inside(g.place(i)); if e < EDGE + width / 2.0 { shut[i] = SHUT; shut[i + side] = SHUT; } if e < EDGE + VIA / 2.0 { no_via[i] = SHUT; } }
        for c in copper {
            if c.net == Some(net) {
                // Not through its own flat pads (the solder would run down the hole), nor hole beside hole.
                if c.hole > 0.0 { let [a, b] = c.shape.bounds(); g.within(&Shape::disc([f64::midpoint(a[0], b[0]), f64::midpoint(a[1], b[1])], c.hole / 2.0), VIA_HOLE / 2.0 + 0.3, |i| no_via[i] = SHUT); }
                else if c.pad.is_some() { g.within(&c.shape, VIA / 2.0 + 0.1, |i| no_via[i] = SHUT); }
                continue;
            }
            let how = if c.laid.is_some() { SOFT } else { SHUT };
            for (on, from) in [(c.front, 0), (c.back, side)] { if on { g.within(&c.shape, width / 2.0 + APART + SPARE, |i| shut[from + i] = shut[from + i].max(how)); } }
            g.within(&c.shape, VIA / 2.0 + APART + SPARE, |i| no_via[i] = no_via[i].max(how));
        }
        let cells = |i: usize| -> Vec<usize> {
            let c = &copper[i];
            let mut at = vec![];
            match (c.pad, c.shape) {
                (None, Shape::Line(a, b, _)) => { g.within(&Shape::Line(a, b, 0.0), 0.02, |k| at.push(k)); at.push(g.near(a)); at.push(g.near(b)); }
                (_, s) => { let [a, b] = s.bounds(); at.push(g.near([f64::midpoint(a[0], b[0]), f64::midpoint(a[1], b[1])])); }
            }
            at.into_iter().flat_map(|k| [c.front.then_some(k), c.back.then_some(k + side)]).flatten().collect()
        };
        let poured = |group: &[usize]| -> Vec<usize> {
            if pour.ground != Some(net) { return vec![]; }
            let mut on: HashSet<u32> = HashSet::new();
            for i in group { match (copper[*i].pad, copper[*i].shape) { (Some(p), _) => on.extend(pour.joined.get(&p).into_iter().flatten()), (None, Shape::Line(a, b, _)) if copper[*i].back => on.extend([a, b].iter().filter_map(|p| pour.at(*p))), _ => {} } }
            pour.piece.iter().enumerate().filter(|(_, p)| on.contains(p)).map(|(i, _)| i + side).collect()
        };
        let mut goal = vec![false; side * 2];
        let (mut lo, mut hi) = ([usize::MAX; 2], [0; 2]);
        for group in goals { for k in group.iter().flat_map(|i| cells(*i)).chain(poured(group)) {
            goal[k] = true;
            let (x, y) = (k % side % g.nx, k % side / g.nx);
            lo = [lo[0].min(x), lo[1].min(y)]; hi = [hi[0].max(x), hi[1].max(y)];
        } }
        let rest = |i: usize| -> f32 { let (x, y) = (i % side % g.nx, i % side / g.nx); let (dx, dy) = (lo[0].saturating_sub(x).max(x.saturating_sub(hi[0])) as f32, lo[1].saturating_sub(y).max(y.saturating_sub(hi[1])) as f32); dx.max(dy) + 0.414 * dx.min(dy) };
        let mut cost = vec![f32::MAX; side * 2];
        let mut came = vec![u32::MAX; side * 2];
        let mut heap = BinaryHeap::new();
        for k in start.iter().flat_map(|i| cells(*i)).chain(poured(start)) { cost[k] = 0.0; heap.push(Reverse((Cost(rest(k)), k))); }
        let mut end = None;
        while let Some(Reverse((Cost(f), i))) = heap.pop() {
            if f > cost[i] + rest(i) + 1e-3 { continue; }
            if goal[i] { end = Some(i); break; }
            let (x, y, back) = ((i % side % g.nx) as i32, (i % side / g.nx) as i32, i >= side);
            let was = (came[i] != u32::MAX && (came[i] as usize >= side) == back).then(|| { let p = came[i] as usize % side; (x - (p % g.nx) as i32, y - (p / g.nx) as i32) });
            // The back is ground's: the others go there only for a reason.
            let dear = if back && pour.ground != Some(net) { 1.4 } else { 1.0 };
            for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                let (nx, ny) = (x + dx, y + dy);
                if nx < 0 || ny < 0 || nx as usize >= g.nx || ny as usize >= g.ny { continue; }
                let k = ny as usize * g.nx + nx as usize + if back { side } else { 0 };
                if !goal[k] && (shut[k] == SHUT || shut[k] == SOFT && !push) || goal[k] && shut[k] == SHUT && shut[i] == SHUT { continue; }
                let bend = was.map_or(0.0, |(a, b)| match a * dx + b * dy { d if (a, b) == (dx, dy) || d == 2 => 0.0, 1 => 0.4, _ => 2.5 });
                let c = cost[i] + (if dx != 0 && dy != 0 { 1.414 } else { 1.0 }) * dear + bend + if shut[k] == SOFT { 6.0 + self.worn[k] } else { 0.0 };
                if c < cost[k] - 1e-4 { cost[k] = c; came[k] = i as u32; heap.push(Reverse((Cost(c + rest(k)), k))); }
            }
            let v = i % side;
            if no_via[v] == OPEN || no_via[v] == SOFT && push {
                let k = if back { v } else { v + side };
                if shut[k] == OPEN || shut[k] == SOFT && push {
                    let c = cost[i] + 14.0 + if no_via[v] == SOFT { 8.0 + self.worn[k] } else { 0.0 };
                    if c < cost[k] - 1e-4 { cost[k] = c; came[k] = i as u32; heap.push(Reverse((Cost(c + rest(k)), k))); }
                }
            }
        }
        let mut path = vec![end?];
        while came[path[path.len() - 1]] != u32::MAX { path.push(came[path[path.len() - 1]] as usize); }
        for k in &path { if shut[*k] == SOFT { self.worn[*k] += 3.0; } }
        path.reverse();
        // In pieces by side, with the pad's own middle at each end.
        let exact = |k: usize, group: &[usize]| -> Option<P> { group.iter().find(|i| copper[**i].pad.is_some() && cells(**i).contains(&k)).map(|i| { let [a, b] = copper[*i].shape.bounds(); [f64::midpoint(a[0], b[0]), f64::midpoint(a[1], b[1])] }) };
        let first = exact(path[0], start);
        let last = exact(path[path.len() - 1], &goals.concat());
        let (mut tracks, mut vias) = (vec![], vec![]);
        for (n, run) in path.chunk_by(|a, b| (*a >= side) == (*b >= side)).enumerate() {
            if n > 0 { vias.push(Via { net, at: g.place(run[0]) }); }
            let mut points: Vec<P> = run.iter().map(|k| g.place(*k)).collect();
            if n == 0 && let Some(p) = first && far(p, points[0]) > 1e-6 { points.insert(0, p); }
            if run.last() == path.last() && let Some(p) = last && far(p, points[points.len() - 1]) > 1e-6 { points.push(p); }
            let points = straight(points);
            if points.len() > 1 { tracks.push(Track { net, back: run[0] >= side, width, points }); }
        }
        Some((tracks, vias))
    }
}

/// Without the places in the middle of a straight piece.
fn straight(points: Vec<P>) -> Vec<P> {
    let mut out: Vec<P> = vec![];
    for p in points {
        if let [.., a, b] = out[..] && ((b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0])).abs() < 1e-9 && (b[0] - a[0]) * (p[0] - b[0]) + (b[1] - a[1]) * (p[1] - b[1]) > 0.0 { out.pop(); }
        out.push(p);
    }
    out
}

/// Take away the copper that no longer fits: too close to something, or leading nowhere since a part moved.
pub fn clean(b: &mut Board, j: &Joined) {
    let copper = b.copper(j);
    let mut gone: Vec<Laid> = vec![];
    for (i, c) in copper.iter().enumerate() {
        let Some(laid) = c.laid else { continue };
        if gone.contains(&laid) { continue; }
        // Of two pieces of copper that meet, the later goes.
        let meets = copper.iter().enumerate().any(|(k, o)| o.net != c.net && (c.front && o.front || c.back && o.back) && (o.laid.is_none() || k < i && o.laid.is_some_and(|l| !gone.contains(&l))) && c.shape.apart(&o.shape) < APART - 1e-3);
        let drilled = matches!(laid, Laid::Via(_)) && copper.iter().any(|o| o.pad.is_some() && o.net == c.net && (o.hole == 0.0 && o.shape.apart(&c.shape) < 0.0 || o.hole > 0.0 && o.shape.apart(&c.shape) < -0.1));
        if meets || drilled || !clear_of_edge(b, &c.shape) { gone.push(laid); }
    }
    b.take(&gone);
    loop {
        let (copper, pour) = (b.copper(j), pour(b, j));
        let mut gone: Vec<Laid> = vec![];
        for (i, t) in b.tracks.iter().enumerate() {
            let ends = [t.points[0], t.points[t.points.len() - 1]];
            let held = |p: P| copper.iter().any(|c| c.net == Some(t.net) && c.laid != Some(Laid::Track(i)) && (if t.back { c.back } else { c.front }) && c.shape.from(p) <= 1e-6) || t.back && pour.ground == Some(t.net) && pour.at(p).is_some();
            if !ends.iter().all(|p| held(*p)) { gone.push(Laid::Track(i)); }
        }
        for (i, v) in b.vias.iter().enumerate() {
            let on = |back: bool| b.tracks.iter().any(|t| t.net == v.net && t.back == back && t.points.windows(2).any(|w| Shape::Line(w[0], w[1], t.width / 2.0).holds(v.at)));
            if !(on(false) && (on(true) || pour.ground == Some(v.net) && pour.at(v.at).is_some())) { gone.push(Laid::Via(i)); }
        }
        // Whole pieces that no pad is on.
        for net in 0..j.count { for g in groups(&copper, net, &pour) { if !g.iter().any(|i| copper[*i].pad.is_some()) { gone.extend(g.iter().filter_map(|i| copper[*i].laid)); } } }
        gone.sort_unstable();
        gone.dedup();
        if gone.is_empty() { return; }
        b.take(&gone);
    }
}

/// Lay what is missing.
pub fn lay(b: &mut Board, j: &Joined) {
    let grid = Grid::of(b);
    let copper = b.copper(j);
    let span = |net: usize| { let (mut a, mut z, mut n) = ([f64::MAX; 2], [f64::MIN; 2], 0); for c in copper.iter().filter(|c| c.net == Some(net) && c.pad.is_some()) { let [p, q] = c.shape.bounds(); a = [a[0].min(p[0]), a[1].min(p[1])]; z = [z[0].max(q[0]), z[1].max(q[1])]; n += 1; } (n, z[0] - a[0] + z[1] - a[1]) };
    let mut nets: Vec<(usize, f64)> = (0..j.count).filter(|n| Some(*n) != j.ground).map(|n| (n, span(n))).filter(|(_, (n, _))| *n > 1).map(|(n, (_, s))| (n, s)).collect();
    nets.sort_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)));
    let mut queue: VecDeque<usize> = nets.into_iter().map(|(n, _)| n).collect();
    let mut pushes = 30 + queue.len() * 6;
    let mut r = Router { b, j, grid, worn: vec![0.0; grid.side() * 2] };
    loop {
        while let Some(net) = queue.pop_front() {
            if r.join(net, false).is_some() || pushes == 0 { continue; }
            pushes -= 1;
            if let Some(moved) = r.join(net, true) { queue.extend(moved); }
        }
        // Ground last: most of it is the back, and only what that does not reach is laid.
        let Some(g) = j.ground else { return };
        if r.join(g, false).is_some() || pushes == 0 { return; }
        pushes -= 1;
        match r.join(g, true) { Some(moved) if !moved.is_empty() => queue.extend(moved), _ => return }
    }
}
