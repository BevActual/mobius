//! A home's walls as lines on a plan, and the rooms they close round: the same working out as
//! apps/desktop/src/apps/rooms/rooms-walls.ts (`graphOf`, `roomsOf`), for the check of what Mobius wrote.

pub type P = [f64; 2];

/// Walls closer than this (a millimetre) meet.
pub const EPS: f64 = 1e-3;

pub struct Wall {
    pub id: String,
    pub a: P,
    pub b: P,
    pub thickness: f64,
}

/// A floor closed in by walls: round the walls' middle lines and round their inner faces, anticlockwise.
pub struct Room {
    pub outline: Vec<P>,
    pub floor: Vec<P>,
    /// Which wall each side of the outline is part of, by its place in the list.
    pub sides: Vec<usize>,
}

pub fn sub(a: P, b: P) -> P { [a[0] - b[0], a[1] - b[1]] }
pub fn add(a: P, b: P) -> P { [a[0] + b[0], a[1] + b[1]] }
pub fn mul(a: P, k: f64) -> P { [a[0] * k, a[1] * k] }
pub fn cross(a: P, b: P) -> f64 { a[0] * b[1] - a[1] * b[0] }
pub fn dot(a: P, b: P) -> f64 { a[0] * b[0] + a[1] * b[1] }
pub fn dist(a: P, b: P) -> f64 { (a[0] - b[0]).hypot(a[1] - b[1]) }

/// How far a point is from a line between two, where along it (0 to 1) the nearest point is, and that point.
pub fn near(p: P, a: P, b: P) -> (f64, f64, P) {
    let ab = sub(b, a);
    let long = dot(ab, ab);
    let t = if long > 0.0 { (dot(sub(p, a), ab) / long).clamp(0.0, 1.0) } else { 0.0 };
    let at = add(a, mul(ab, t));
    (dist(p, at), t, at)
}

pub fn area(poly: &[P]) -> f64 {
    (0..poly.len()).map(|i| cross(poly[i], poly[(i + 1) % poly.len()])).sum::<f64>() / 2.0
}

pub fn inside(p: P, poly: &[P]) -> bool {
    let mut yes = false;
    for i in 0..poly.len() {
        let (a, b) = (poly[i], poly[(i + poly.len() - 1) % poly.len()]);
        if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] {
            yes = !yes;
        }
    }
    yes
}

/// The middle of an outline's corners' box: enough to say where a room is.
pub fn middle(poly: &[P]) -> P {
    let most = |i: usize| (poly.iter().map(|p| p[i]).fold(f64::INFINITY, f64::min) + poly.iter().map(|p| p[i]).fold(f64::NEG_INFINITY, f64::max)) / 2.0;
    [most(0), most(1)]
}

/// The rooms the walls of one level close round.
pub fn rooms(walls: &[Wall]) -> Vec<Room> {
    // Every wall cut wherever another meets or crosses it.
    let mut cuts: Vec<Vec<f64>> = walls.iter().map(|_| vec![0.0, 1.0]).collect();
    for i in 0..walls.len() {
        for j in i + 1..walls.len() {
            let (wi, wj) = (&walls[i], &walls[j]);
            let (di, dj) = (sub(wi.b, wi.a), sub(wj.b, wj.a));
            let (li, lj) = (dist(wi.a, wi.b), dist(wj.a, wj.b));
            let den = cross(di, dj);
            if den.abs() < 1e-9 * li * lj {
                for (p, onto, k) in [(wj.a, wi, i), (wj.b, wi, i), (wi.a, wj, j), (wi.b, wj, j)] {
                    let (d, t, _) = near(p, onto.a, onto.b);
                    if d < EPS { cuts[k].push(t); }
                }
                continue;
            }
            let w = sub(wj.a, wi.a);
            let (t, u) = (cross(w, dj) / den, cross(w, di) / den);
            let (ei, ej) = (EPS / li, EPS / lj);
            if t >= -ei && t <= 1.0 + ei && u >= -ej && u <= 1.0 + ej {
                cuts[i].push(t.clamp(0.0, 1.0));
                cuts[j].push(u.clamp(0.0, 1.0));
            }
        }
    }
    let mut nodes: Vec<P> = Vec::new();
    let mut segs: Vec<(usize, usize, usize)> = Vec::new();
    for (i, w) in walls.iter().enumerate() {
        cuts[i].sort_by(f64::total_cmp);
        let at: Vec<usize> = cuts[i].iter().map(|t| {
            let p = add(w.a, mul(sub(w.b, w.a), *t));
            nodes.iter().position(|q| dist(*q, p) < EPS).unwrap_or_else(|| { nodes.push(p); nodes.len() - 1 })
        }).collect();
        for s in at.windows(2) {
            if s[0] != s[1] && !segs.iter().any(|(a, b, _)| (*a, *b) == (s[0], s[1]) || (*b, *a) == (s[0], s[1])) {
                segs.push((s[0], s[1], i));
            }
        }
    }
    // Walls that end in the open close nothing: take them away, again and again.
    loop {
        let mut degree = vec![0; nodes.len()];
        for (a, b, _) in &segs { degree[*a] += 1; degree[*b] += 1; }
        let was = segs.len();
        segs.retain(|(a, b, _)| degree[*a] > 1 && degree[*b] > 1);
        if segs.len() == was { break; }
    }
    // Half-edges 2s (a to b) and 2s+1 (b to a). The next one round a face is the one just clockwise of the way back.
    let from = |h: usize| if h.is_multiple_of(2) { segs[h / 2].0 } else { segs[h / 2].1 };
    let to = |h: usize| from(h ^ 1);
    let angle = |h: usize| { let d = sub(nodes[to(h)], nodes[from(h)]); d[1].atan2(d[0]) };
    let mut out: Vec<Vec<usize>> = vec![Vec::new(); nodes.len()];
    for h in 0..segs.len() * 2 { out[from(h)].push(h); }
    for l in &mut out { l.sort_by(|x, y| angle(*x).total_cmp(&angle(*y))); }
    let next = |h: usize| {
        let l = &out[to(h)];
        let back = l.iter().position(|x| *x == h ^ 1).unwrap_or(0);
        l[(back + l.len() - 1) % l.len()]
    };
    let mut used = vec![false; segs.len() * 2];
    let mut found = Vec::new();
    for start in 0..segs.len() * 2 {
        let mut turn = Vec::new();
        let mut h = start;
        while !used[h] {
            used[h] = true;
            turn.push(h);
            h = next(h);
        }
        let outline: Vec<P> = turn.iter().map(|h| nodes[from(*h)]).collect();
        if outline.len() < 3 || area(&outline) <= 1e-6 { continue; }
        let sides: Vec<usize> = turn.iter().map(|h| segs[h / 2].2).collect();
        let floor = moved_in(&outline, &sides.iter().map(|w| walls[*w].thickness / 2.0).collect::<Vec<_>>());
        if area(&floor) < 0.1 { continue; }
        found.push(Room { outline, floor, sides });
    }
    found
}

/// Each side of an anticlockwise outline moved in by its own distance.
fn moved_in(poly: &[P], by: &[f64]) -> Vec<P> {
    let count = poly.len();
    let lines: Vec<(P, P)> = (0..count).map(|i| {
        let (p, q) = (poly[i], poly[(i + 1) % count]);
        let d = mul(sub(q, p), 1.0 / dist(p, q).max(1e-9));
        (add(p, mul([-d[1], d[0]], by[i])), d)
    }).collect();
    (0..count).map(|i| {
        let ((p0, d0), (p1, d1)) = (lines[(i + count - 1) % count], lines[i]);
        let den = cross(d0, d1);
        if den.abs() < 1e-9 { p1 } else { add(p0, mul(d0, cross(sub(p1, p0), d1) / den)) }
    }).collect()
}
