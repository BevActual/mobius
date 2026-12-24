//! CAD's toolpaths: how to cut a part out of a block on a three-axis milling machine, from above, and the G-code for it.
//! `mill` in the part's file says what it is cut from and with what; everything else is worked out here.
//!
//! The part is cut a level at a time. What must stand at a level is the shadow of all of the part above it, so a cutter
//! whose middle keeps its own radius away from that shadow can never cut into the part, whatever its shape. The areas,
//! and the paths inside them, are Manifold's flat shapes (Clipper2). Paths run with the cutter's turn (climb milling),
//! from the inside out, and go down on a slope instead of straight.

use manifold3d::{CrossSection, FillRule, JoinType, Manifold};
use serde_json::{Value, json};

type P2 = [f64; 2];

/// What the block is made of, and how it likes to be cut. Careful starting values for carbide cutters.
struct Stuff {
    name: &'static str,
    /// How fast a cutter's edge goes, m/min; and a drill's.
    edge: f64,
    drill: f64,
    /// Parts of the cutter's diameter: how much each tooth takes, how deep and how wide a pass is, how far a drill goes before it clears its chips.
    tooth: f64,
    deep: f64,
    wide: f64,
    peck: f64,
    /// How steeply the cutter goes down, degrees.
    slope: f64,
}
const STUFF: [Stuff; 9] = [
    Stuff { name: "Aluminum", edge: 200.0, drill: 60.0, tooth: 0.008, deep: 0.25, wide: 0.4, peck: 1.0, slope: 3.0 },
    Stuff { name: "Brass", edge: 150.0, drill: 50.0, tooth: 0.007, deep: 0.25, wide: 0.4, peck: 1.0, slope: 3.0 },
    Stuff { name: "Steel", edge: 90.0, drill: 20.0, tooth: 0.005, deep: 0.15, wide: 0.35, peck: 0.75, slope: 2.0 },
    Stuff { name: "Stainless steel", edge: 50.0, drill: 10.0, tooth: 0.004, deep: 0.1, wide: 0.3, peck: 0.5, slope: 2.0 },
    Stuff { name: "Wood", edge: 400.0, drill: 40.0, tooth: 0.014, deep: 0.5, wide: 0.4, peck: 2.0, slope: 5.0 },
    Stuff { name: "Plywood or MDF", edge: 400.0, drill: 40.0, tooth: 0.012, deep: 0.5, wide: 0.4, peck: 2.0, slope: 5.0 },
    Stuff { name: "Acrylic", edge: 180.0, drill: 25.0, tooth: 0.012, deep: 0.35, wide: 0.4, peck: 1.0, slope: 4.0 },
    Stuff { name: "Plastic", edge: 200.0, drill: 30.0, tooth: 0.012, deep: 0.5, wide: 0.4, peck: 1.0, slope: 5.0 },
    Stuff { name: "Foam", edge: 600.0, drill: 60.0, tooth: 0.02, deep: 1.5, wide: 0.45, peck: 3.0, slope: 10.0 },
];

#[derive(Clone, Copy, PartialEq)]
enum Machine { Grbl, Linuxcnc, Fanuc }

/// A cutter or a drill, and how it is run.
struct Tool { drill: bool, d: f64, rpm: f64, feed: f64, plunge: f64, deep: f64 }
impl Tool {
    fn name(&self) -> String { format!("{} mm {}", said(self.d), if self.drill { "drill" } else { "flat cutter" }) }
}
/// One stretch of the job: what it does, with which tool, and which moves are its own.
struct Op { says: String, tool: usize, first: usize, count: usize, minutes: f64 }

#[derive(Clone, Copy, PartialEq)]
enum Way { /** Through the air, as fast as it goes. */ Fast, Cut, Down }
#[derive(Clone, Copy)]
struct Move { to: [f64; 3], way: Way }

/// How the block sits round the part, and what the job keeps to.
struct Setup { stuff: &'static Stuff, machine: Machine, side: f64, top: f64, middle: bool, tabs: bool, slopes: f64, cutters: Vec<Tool>, spindle: f64, drills: f64 }

pub struct Job { tools: Vec<Tool>, ops: Vec<Op>, moves: Vec<Move>, lo: [f64; 3], hi: [f64; 3], zero: P2, notes: Vec<String>, machine: Machine, stuff: &'static str, tabs: usize }

/// How fast a machine is taken to go through the air, mm/min.
const AIR: f64 = 4000.0;
/// The fastest a cut is let go, mm/min.
const FASTEST: f64 = 3000.0;
/// How far over the block the cutter goes from one place to another.
const OVER: f64 = 5.0;
/// How much is left for a last light pass round a wall.
const LIGHT: f64 = 0.2;
/// How far through the bottom the last pass goes.
const THROUGH: f64 = 0.3;
const MOST_MOVES: usize = 1_500_000;
const EPS: f64 = 1e-3;

fn said(v: f64) -> String { let s = format!("{:.2}", v); s.trim_end_matches('0').trim_end_matches('.').to_owned() }
fn near(a: P2, b: P2) -> f64 { (a[0] - b[0]).hypot(a[1] - b[1]) }

/// Segments round a circle of that radius, so none is further than a hundredth of a millimeter off it.
fn round_of(r: f64) -> i32 { (std::f64::consts::PI / (1.0 - (0.01 / r.abs().max(0.02)).min(0.9)).acos()).ceil().clamp(12.0, 360.0) as i32 }
fn grow(a: &CrossSection, by: f64) -> CrossSection { if a.is_empty() || by == 0.0 { a.clone() } else { a.offset(by, JoinType::Round, 2.0, round_of(by)).simplify(0.002) } }
fn flat(polygons: &[Vec<P2>]) -> CrossSection { if polygons.is_empty() { CrossSection::empty() } else { CrossSection::from_polygons_with_fill_rule(polygons, FillRule::NonZero) } }
fn area(p: &[P2]) -> f64 { (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - b[0] * a[1] }).sum::<f64>() / 2.0 }
/// Its separate pieces.
fn pieces(a: &CrossSection) -> Vec<CrossSection> { a.decompose().into_iter().filter(|p| !p.is_empty()).collect() }
/// Only what is at least about that wide.
fn without_slivers(a: &CrossSection, wide: f64) -> CrossSection { grow(&grow(a, -wide / 2.0), wide / 2.0) }

/// A round upright hole: its middle, radius, the height it opens at and its floor.
#[derive(Clone, Copy)]
struct Hole { c: P2, r: f64, top: f64, floor: f64 }

fn circle_of(p: &[P2]) -> Option<(P2, f64)> {
    if p.len() < 8 { return None }
    let a = area(p);
    let mut c = [0.0; 2];
    for i in 0..p.len() { let (s, e) = (p[i], p[(i + 1) % p.len()]); let w = s[0] * e[1] - e[0] * s[1]; c[0] += (s[0] + e[0]) * w; c[1] += (s[1] + e[1]) * w; }
    let c = c.map(|v| v / (6.0 * a));
    let r = p.iter().map(|q| near(*q, c)).fold(0.0, f64::max);
    (p.iter().all(|q| near(*q, c) > r * 0.985 - 0.01) && a.abs() > 0.94 * std::f64::consts::PI * r * r).then_some((c, r))
}

/// The part as a mill sees it from above.
struct Seen { body: Manifold, lo: [f64; 3], hi: [f64; 3], flats: Vec<f64>, sloping: bool, hidden: bool, outside: CrossSection }
impl Seen {
    fn of(body: Manifold) -> Result<Seen, String> {
        let b = body.bounding_box().filter(|_| !body.is_empty()).ok_or("there is nothing to cut out yet")?;
        let (lo, hi) = (b.min(), b.max());
        let (props, n, tris) = body.to_mesh_f64();
        let n = n.max(3);
        let at = |i: u64| { let i = i as usize * n; [props[i], props[i + 1], props[i + 2]] };
        let mut by_height: std::collections::BTreeMap<i64, f64> = Default::default();
        let (mut sloping, mut hidden, mut all) = (0.0, 0.0, 0.0);
        for t in tris.chunks(3) {
            let (a, b, c) = (at(t[0]), at(t[1]), at(t[2]));
            let (u, v) = ([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
            let w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            let twice = (w[0] * w[0] + w[1] * w[1] + w[2] * w[2]).sqrt();
            if twice < 1e-12 { continue }
            let (size, nz) = (twice / 2.0, w[2] / twice);
            all += size;
            if nz > 0.9999 { *by_height.entry((a[2] * 1000.0).round() as i64).or_default() += size }
            else if nz > 0.02 { sloping += size }
            else if nz < -0.02 && a[2].max(b[2]).max(c[2]) > lo[2] + 0.05 { hidden += size }
        }
        let mut flats: Vec<f64> = by_height.into_iter().filter(|(_, a)| *a > 0.2).map(|(z, _)| z as f64 / 1000.0).filter(|z| *z > lo[2] + 0.01).collect();
        flats.reverse();
        let whole = flat(&body.project());
        let outside = flat(&whole.to_polygons().into_iter().filter(|p| area(p) > 0.0).collect::<Vec<_>>());
        Ok(Seen { body, lo, hi, flats, sloping: sloping > all * 0.002 + 0.5, hidden: hidden > all * 0.002 + 0.5, outside })
    }
    /// What must stand when everything above `z` is cut: the shadow of all of the part over it.
    fn above(&self, z: f64) -> CrossSection {
        if z >= self.hi[2] - EPS { return CrossSection::empty() }
        flat(&self.body.trim_by_plane([0.0, 0.0, 1.0], z.max(self.lo[2]) + EPS).project()).simplify(0.002)
    }
}

/// The heights cut to, from the top down: each flat face's own, and between them no more than `deep` apart.
fn levels(from: f64, stops: &[f64], deep: f64) -> Vec<f64> {
    let (mut out, mut last) = (Vec::new(), from);
    for &z in stops {
        if last - z < 0.005 { continue }
        let n = ((last - z) / deep - 1e-6).ceil().max(1.0);
        for i in 1..=n as usize { out.push(last - (last - z) * i as f64 / n) }
        last = z;
    }
    out
}

/// The path being made.
struct Path { moves: Vec<Move>, safe: f64, /** Where the stretch before this one ended. */ last: Option<[f64; 3]> }
impl Path {
    fn at(&self) -> [f64; 3] { self.moves.last().map(|m| m.to).or(self.last).unwrap_or([0.0, 0.0, self.safe]) }
    fn go(&mut self, to: [f64; 3], way: Way) { let a = self.at(); if self.moves.is_empty() || (0..3).any(|k| (a[k] - to[k]).abs() > 1e-6) { self.moves.push(Move { to, way }) } }
    fn up(&mut self) { if self.moves.is_empty() { return } let a = self.at(); self.go([a[0], a[1], self.safe], Way::Fast) }
    /// Over to a place, through the air, and down to just over what is still there.
    fn over(&mut self, p: P2, down_to: f64) { self.up(); self.go([p[0], p[1], self.safe], Way::Fast); self.go([p[0], p[1], down_to.min(self.safe)], Way::Fast) }
}
/// A closed path started from the point on it nearest a place.
fn from_nearest(loop_: &[P2], to: P2) -> Vec<P2> {
    let mut best = (f64::MAX, 0, loop_[0]);
    for i in 0..loop_.len() {
        let (a, b) = (loop_[i], loop_[(i + 1) % loop_.len()]);
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let t = (((to[0] - a[0]) * dx + (to[1] - a[1]) * dy) / (dx * dx + dy * dy).max(1e-18)).clamp(0.0, 1.0);
        let q = [a[0] + dx * t, a[1] + dy * t];
        if near(q, to) < best.0 { best = (near(q, to), i, q) }
    }
    let mut out = vec![best.2];
    out.extend((1..=loop_.len()).map(|k| loop_[(best.1 + k) % loop_.len()]));
    out.push(best.2);
    out.dedup_by(|a, b| near(*a, *b) < 1e-6);
    out
}
/// Whether a straight way between two places stays inside an area.
fn stays(edges: &[(P2, P2)], a: P2, b: P2) -> bool {
    let side = |p: P2, q: P2, r: P2| (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if near(a, b) < 1e-6 { return true }
    let mid = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
    let mut inside = false;
    for &(p, q) in edges {
        if side(a, b, p) * side(a, b, q) < 0.0 && side(p, q, a) * side(p, q, b) < 0.0 { return false }
        if (p[1] > mid[1]) != (q[1] > mid[1]) && mid[0] < (q[0] - p[0]) * (mid[1] - p[1]) / (q[1] - p[1]) + p[0] { inside = !inside }
    }
    inside
}

/// Clearing an area at one level with one cutter.
struct Clear<'a> { path: &'a mut Path, r: f64, wide: f64, slope: f64, z: f64, before: f64, edges: Vec<(P2, P2)>, down: bool }
impl Clear<'_> {
    /// All the places the cutter's middle may go in `area`, from the inside out.
    fn run(&mut self, area: &CrossSection) -> Result<(), String> {
        let mut left = pieces(area);
        while !left.is_empty() {
            let at = self.path.at();
            let k = (0..left.len()).min_by(|&a, &b| gap(&left[a], at).total_cmp(&gap(&left[b], at))).unwrap_or(0);
            let one = left.swap_remove(k);
            // A hair more, so a path along the edge counts as inside it.
            self.edges = grow(&one, 0.01).to_polygons().iter().flat_map(|p| (0..p.len()).map(|i| (p[i], p[(i + 1) % p.len()])).collect::<Vec<_>>()).collect();
            self.down = false;
            self.inside(&one, LIGHT.min(self.wide))?;
        }
        Ok(())
    }
    fn inside(&mut self, one: &CrossSection, step: f64) -> Result<(), String> {
        if self.path.moves.len() > MOST_MOVES { return Err("that is more than a million and a half moves: choose a larger cutter or larger steps".into()) }
        let within = grow(one, -step);
        // What the passes either side would leave standing between them, in a sharp corner.
        let missed = if within.is_empty() { CrossSection::empty() } else { grow(one, -self.r * 0.98).difference(&grow(&within, self.r * 0.98)) };
        let mut left = pieces(&within);
        while !left.is_empty() {
            let at = self.path.at();
            let k = (0..left.len()).min_by(|&a, &b| gap(&left[a], at).total_cmp(&gap(&left[b], at))).unwrap_or(0);
            let next = left.swap_remove(k);
            self.inside(&next, self.wide)?;
        }
        for p in missed.to_polygons().iter().chain(&one.to_polygons()) { if p.len() > 2 { self.round(p) } }
        Ok(())
    }
    /// Once round a closed path, going down to this level first where the cutter is not there yet.
    fn round(&mut self, p: &[P2]) {
        let at = self.path.at();
        let p = from_nearest(p, [at[0], at[1]]);
        if self.down && at[2] == self.z && stays(&self.edges, [at[0], at[1]], p[0]) {
            for q in p { self.path.go([q[0], q[1], self.z], Way::Cut) }
            return;
        }
        self.path.over(p[0], self.before + 1.0);
        self.path.go([p[0][0], p[0][1], self.before + 0.2], Way::Down);
        down_along(self.path, &p, self.before + 0.2, self.z, self.slope, &|_, z| z);
        self.down = true;
    }
}
fn gap(a: &CrossSection, at: [f64; 3]) -> f64 { let b = a.bounds_rect2(); (b.min_x - at[0]).max(at[0] - b.max_x).max(0.0).hypot((b.min_y - at[1]).max(at[1] - b.max_y).max(0.0)) }

/// Down a closed path (its first point again at its end) on a slope to `z`, as many times round as that takes, and once
/// more round at the bottom. `lift` may hold the cutter up at some places along it (for tabs).
fn down_along(path: &mut Path, p: &[P2], from: f64, z: f64, slope: f64, lift: &dyn Fn(f64, f64) -> f64) {
    let long: f64 = p.windows(2).map(|w| near(w[0], w[1])).sum();
    let start = p[0];
    if long < 0.5 {
        path.go([start[0], start[1], z], Way::Down);
        for q in p { path.go([q[0], q[1], z], Way::Cut) }
        return;
    }
    let fall = slope.to_radians().tan();
    // The slope ends at the path's start again, so the last time round is the same everywhere.
    let rounds = ((from - z) / fall / long).ceil().max(1.0);
    let fall = (from - z) / (rounds * long);
    let mut gone = 0.0;
    for _ in 0..rounds as usize {
        let mut along = 0.0;
        for w in p.windows(2) { let l = near(w[0], w[1]); gone += l; along += l; path.go([w[1][0], w[1][1], lift(along, (from - gone * fall).max(z))], Way::Cut) }
    }
    let mut along = 0.0;
    for w in p.windows(2) { along += near(w[0], w[1]); path.go([w[1][0], w[1][1], lift(along, z)], Way::Cut) }
}

fn number(v: &Value, key: &str, or: f64, lo: f64, hi: f64) -> f64 { v.get(key).and_then(Value::as_f64).filter(|n| n.is_finite()).unwrap_or(or).clamp(lo, hi) }

impl Setup {
    fn read(v: &Value) -> Result<Setup, String> {
        let name = v.get("material").and_then(Value::as_str).unwrap_or("Aluminum");
        let stuff = STUFF.iter().find(|s| s.name.eq_ignore_ascii_case(name)).ok_or_else(|| format!("`material` may be {}", STUFF.map(|s| s.name).join(", ")))?;
        let machine = match v.get("machine").and_then(Value::as_str).unwrap_or("grbl") { "grbl" => Machine::Grbl, "linuxcnc" => Machine::Linuxcnc, "fanuc" => Machine::Fanuc, _ => return Err("`machine` may be grbl, linuxcnc or fanuc".into()) };
        let spindle = number(v, "spindle", if machine == Machine::Grbl { 18000.0 } else { 10000.0 }, 100.0, 100_000.0);
        let none = Vec::new();
        let mut cutters: Vec<Tool> = v.get("cutters").and_then(Value::as_array).unwrap_or(&none).iter().take(4).map(|c| {
            let d = number(c, "d", 6.0, 0.2, 50.0);
            let rpm = number(c, "rpm", (stuff.edge * 1000.0 / (std::f64::consts::PI * d)).min(spindle).round(), 1.0, 100_000.0);
            let feed = number(c, "feed", (rpm * number(c, "flutes", 2.0, 1.0, 12.0) * stuff.tooth * d).min(FASTEST).round(), 1.0, 20_000.0);
            // A hobby machine is not as stiff as a workshop's: half as deep.
            let deep = number(c, "deep", (stuff.deep * d * if machine == Machine::Grbl { 0.5 } else { 1.0 }).max(0.05), 0.01, 100.0);
            Tool { drill: false, d, rpm, feed, plunge: (feed * 0.3).max(1.0), deep }
        }).collect();
        if cutters.is_empty() { return Err("the toolpaths need a cutter: `cutters` [{\"d\": 6, \"flutes\": 2}]".into()) }
        cutters.sort_by(|a, b| b.d.total_cmp(&a.d));
        cutters.dedup_by(|a, b| (a.d - b.d).abs() < 1e-6);
        let stock = v.get("stock").cloned().unwrap_or(json!({}));
        Ok(Setup { stuff, machine, side: number(&stock, "side", 10.0, 0.0, 500.0), top: number(&stock, "top", 0.0, 0.0, 200.0), middle: v.get("zero").and_then(Value::as_str) == Some("middle"),
            tabs: v.get("tabs").and_then(Value::as_bool) != Some(false), slopes: number(v, "slopes", 0.5, 0.05, 20.0), cutters, spindle, drills: number(v, "drills", 13.0, 0.0, 30.0) })
    }
}

/// Works out the whole job.
pub fn plan(body: Manifold, setup: &Value) -> Result<Job, String> {
    let s = Setup::read(setup)?;
    let seen = Seen::of(body)?;
    let (lo, hi) = ([seen.lo[0] - s.side, seen.lo[1] - s.side, seen.lo[2]], [seen.hi[0] + s.side, seen.hi[1] + s.side, seen.hi[2] + s.top]);
    let mut job = Job { tools: Vec::new(), ops: Vec::new(), moves: Vec::new(), lo, hi, zero: if s.middle { [(lo[0] + hi[0]) / 2.0, (lo[1] + hi[1]) / 2.0] } else { [lo[0], lo[1]] }, notes: Vec::new(), machine: s.machine, stuff: s.stuff.name, tabs: 0 };
    let mut stops = seen.flats.clone();
    stops.push(seen.lo[2]);
    let safe = hi[2] + OVER;
    let mut path = Path { moves: Vec::new(), safe, last: None };

    // The holes a drill makes: right through, or too narrow for the cutters.
    let least = s.cutters.last().map_or(0.0, |c| c.d);
    let holes: Vec<Hole> = holes_of(&seen, &levels(hi[2], &stops, f64::MAX)).into_iter().filter(|h| 2.0 * h.r <= s.drills + 0.01 && (h.floor <= seen.lo[2] + 0.01 || 2.0 * h.r < least * 1.05)).collect();
    let discs = |z: f64| -> CrossSection {
        let round: Vec<CrossSection> = holes.iter().filter(|h| z < h.top - EPS && z >= h.floor - EPS).map(|h| CrossSection::circle(h.r + 0.05, round_of(h.r)).translate(h.c[0], h.c[1])).collect();
        if round.is_empty() { CrossSection::empty() } else { CrossSection::batch_union(&round) }
    };
    let stands = |z: f64| { let (a, d) = (seen.above(z), discs(z)); if d.is_empty() { a } else { a.union(&d) } };
    // The cutter's middle may go a little past the part's outside, so nothing is left along it.
    let field = grow(&seen.outside, if s.side > 0.0 { 0.5 } else { 0.5_f64.min(least / 4.0) });
    let mut close = |path: &mut Path, says: String, tool: Tool| {
        if path.moves.is_empty() { return }
        path.up();
        let k = job.tools.iter().position(|t| t.drill == tool.drill && (t.d - tool.d).abs() < 1e-6).unwrap_or_else(|| { job.tools.push(tool); job.tools.len() - 1 });
        let t = &job.tools[k];
        let (mut at, mut minutes) = (path.moves[0].to, 0.0);
        for m in &path.moves {
            let l = (0..3).map(|k| (m.to[k] - at[k]).powi(2)).sum::<f64>().sqrt();
            minutes += l / match m.way { Way::Fast => AIR, Way::Cut => t.feed, Way::Down => t.plunge };
            at = m.to;
        }
        job.ops.push(Op { says, tool: k, first: job.moves.len(), count: path.moves.len(), minutes });
        path.last = path.moves.last().map(|m| m.to);
        job.moves.append(&mut path.moves);
    };

    // The largest cutter clears all it can get to; each smaller one, only what is left.
    let mut done: Vec<(f64, CrossSection)> = Vec::new();
    let (mut narrow, mut corners) = (0, false);
    for (i, c) in s.cutters.iter().enumerate() {
        let (r, last) = (c.d / 2.0, i + 1 == s.cutters.len());
        let (mut before, mut reached) = (hi[2], Vec::new());
        for z in levels(hi[2], &stops, c.deep) {
            let stand = stands(z);
            let want = seen.outside.difference(&stand);
            // The larger cutter's own level that took this height with it.
            let left = match done.iter().find(|(low, _)| *low <= z + EPS && i > 0) { Some((_, had)) => without_slivers(&want.difference(had), 0.06), None => want.clone() };
            let may = field.difference(&grow(&stand, r - 0.005));
            let area = if i == 0 { may } else { grow(&left, r).intersection(&may) };
            let to = if z <= seen.lo[2] + EPS { z - THROUGH } else { z };
            if !area.is_empty() { Clear { path: &mut path, r, wide: s.stuff.wide * c.d, slope: s.stuff.slope, z: to, before, edges: Vec::new(), down: false }.run(&area)? }
            let mut had = grow(&area, r + 0.02);
            if last {
                let still = without_slivers(&left.difference(&had), 0.1);
                for one in pieces(&still) { if one.intersection(&grow(&area, r + 0.2)).is_empty() { narrow += 1 } else if one.area() > 0.01 * r * r { corners = true } }
            }
            if let Some((_, was)) = done.iter().find(|(low, _)| *low <= z + EPS && i > 0) { had = had.union(was) }
            reached.push((z, had));
            before = z;
        }
        close(&mut path, if i == 0 { "Clear around and inside".into() } else { "Clear what is left".into() }, copy(c));
        done = reached;
    }

    // Sloped and rounded faces: finer steps down the band each deep pass left on them.
    let c = s.cutters.last().ok_or("the toolpaths need a cutter")?;
    if seen.sloping && s.slopes < c.deep {
        let r = c.d / 2.0;
        let mut high = hi[2];
        for low in levels(hi[2], &stops, c.deep) {
            let base = stands(low);
            let mut before = high;
            for z in levels(high, &[low], s.slopes) {
                if z > low + EPS {
                    let stand = stands(z);
                    let band = without_slivers(&seen.outside.intersection(&base).difference(&stand), 0.02);
                    let area = grow(&band, r * 0.9).intersection(&field.difference(&grow(&stand, r - 0.005)));
                    if !band.is_empty() && !area.is_empty() { Clear { path: &mut path, r, wide: s.stuff.wide * c.d, slope: s.stuff.slope, z, before, edges: Vec::new(), down: false }.run(&area)? }
                }
                before = z;
            }
            high = low;
        }
        close(&mut path, "Fine steps on slopes".into(), copy(c));
    }

    // Holes, a size at a time, the next nearest one each time.
    let mut sizes: Vec<f64> = holes.iter().map(|h| (h.r * 200.0).round() / 100.0).collect();
    sizes.sort_by(f64::total_cmp);
    sizes.dedup();
    let mut deepest = seen.lo[2];
    for d in sizes {
        let rpm = (s.stuff.drill * 1000.0 / (std::f64::consts::PI * d)).min(s.spindle).round();
        let feed = (rpm * 0.02 * d * (s.stuff.tooth / 0.008).clamp(0.5, 1.5)).clamp(1.0, FASTEST).round();
        let mut left: Vec<&Hole> = holes.iter().filter(|h| ((h.r * 200.0).round() / 100.0 - d).abs() < 1e-9).collect();
        let many = left.len();
        while !left.is_empty() {
            let at = path.at();
            let k = (0..left.len()).min_by(|&a, &b| near(left[a].c, [at[0], at[1]]).total_cmp(&near(left[b].c, [at[0], at[1]]))).unwrap_or(0);
            let h = left.swap_remove(k);
            // Through: the point goes all the way out. In a blind hole it stops at the floor.
            let floor = if h.floor <= seen.lo[2] + 0.01 { h.floor - 0.3 * d - THROUGH } else { h.floor };
            deepest = deepest.min(floor);
            path.over(h.c, h.top + 1.0);
            let mut z = h.top;
            while z > floor + EPS {
                let next = (z - s.stuff.peck * d).max(floor);
                path.go([h.c[0], h.c[1], next], Way::Down);
                path.go([h.c[0], h.c[1], if next > floor + EPS { h.top + 1.0 } else { safe }], Way::Fast);
                if next > floor + EPS { path.go([h.c[0], h.c[1], next + 0.5], Way::Fast) }
                z = next;
            }
        }
        close(&mut path, if many == 1 { "Drill a hole".into() } else { format!("Drill {many} holes") }, Tool { drill: true, d, rpm, feed, plunge: feed, deep: 0.0 });
    }

    // Last, round the outside and down through the block, held by tabs.
    let mut tabs = 0;
    if s.side > 0.0 {
        let left_by = |d: f64| without_slivers(&grow(&grow(&seen.outside, d / 2.0), -d / 2.0).difference(&seen.outside), 0.3).area();
        let c = s.cutters.iter().find(|c| left_by(c.d) < 0.02 * c.d * c.d).or(s.cutters.last()).ok_or("the toolpaths need a cutter")?;
        if left_by(c.d) >= 0.02 * c.d * c.d { corners = true }
        let r = c.d / 2.0;
        let tall = ((hi[2] - lo[2]) * 0.3).min(2.0);
        let paths = |by: f64| -> Vec<Vec<P2>> { grow(&seen.outside, by).to_polygons().into_iter().filter(|p| area(p) > 0.0).map(|mut p| { p.reverse(); p }).collect() };
        let light = paths(r);
        // One piece at a time, so each stays held until it is done.
        for rough in paths(r + LIGHT) {
            let b = |p: &[P2]| p.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, q| [b[0].min(q[0]), b[1].min(q[1]), b[2].max(q[0]), b[3].max(q[1])]);
            let bb = b(&rough);
            let mine: Vec<&Vec<P2>> = light.iter().filter(|p| { let q = b(p); q[0] >= bb[0] - 0.5 && q[1] >= bb[1] - 0.5 && q[2] <= bb[2] + 0.5 && q[3] <= bb[3] + 0.5 }).collect();
            let long: f64 = (0..rough.len()).map(|i| near(rough[i], rough[(i + 1) % rough.len()])).sum();
            let span = c.d + 4.0 + 2.0 * tall;
            let many = if s.tabs { ((long / 120.0).round().clamp(3.0, 12.0)).min((long / (span * 1.5)).floor()).max(1.0) as usize } else { 0 };
            tabs += many;
            let places: Vec<P2> = (0..many).map(|k| along(&rough, long * (k as f64 + 0.5) / many as f64)).collect();
            let (mut before, mut light_at) = (hi[2], hi[2]);
            for z in levels(hi[2], &[seen.lo[2]], c.deep) {
                let to = if z <= seen.lo[2] + EPS { z - THROUGH } else { z };
                // The light pass takes so little that it goes a cutter's width deep at a time.
                let lightly = z <= seen.lo[2] + EPS || light_at - z >= c.d - EPS;
                for (p, before) in std::iter::once((&rough, before)).chain(mine.iter().copied().map(|p| (p, light_at)).filter(|_| lightly)) {
                    let at = path.at();
                    let q = from_nearest(p, [at[0], at[1]]);
                    let total: f64 = q.windows(2).map(|w| near(w[0], w[1])).sum();
                    let held: Vec<f64> = places.iter().map(|t| nearest_along(&q, *t)).collect();
                    let top = seen.lo[2] + tall;
                    let lift = |s: f64, z: f64| -> f64 {
                        if z >= top { return z }
                        let away = held.iter().map(|h| { let d = (s - h).abs() % total; d.min(total - d) }).fold(f64::MAX, f64::min);
                        z.max(top - (away - (span / 2.0 - tall)).max(0.0))
                    };
                    // Points close enough together near the tabs to follow their slopes.
                    let q = if to < top && many > 0 { finer(&q, 0.5) } else { q };
                    path.over(q[0], lift(0.0, before) + 1.0);
                    path.go([q[0][0], q[0][1], lift(0.0, before + 0.2)], Way::Down);
                    down_along(&mut path, &q, before + 0.2, to, s.stuff.slope, &lift);
                }
                before = z;
                if lightly { light_at = z }
            }
        }
        close(&mut path, "Cut it out".into(), copy(c));
    }
    job.tabs = tabs;
    if job.moves.is_empty() { return Err("the block is already the part: give it some room at the sides or on top".into()) }

    let slot = s.cutters.last().map_or(0.0, |c| c.d);
    let mut note = |says: String| job.notes.push(says);
    if narrow > 0 { note(format!("Some places are too narrow for the {} mm cutter and stay filled. Add a smaller cutter to reach them.", said(slot))) }
    if corners { note(format!("Inside corners stay rounded by {} mm, half the {} cutter’s width.", said(slot / 2.0), if s.cutters.len() > 1 { "smallest" } else { "flat" })) }
    if seen.hidden { note("Some faces look down or lie under others, and can’t be cut from above. Turn the part over for those.".into()) }
    if seen.sloping { note(format!("Sloped and rounded faces come out in steps of {} mm. Smaller steps are smoother and take longer.", said(s.slopes.min(c.deep)))) }
    let blind = holes.iter().filter(|h| h.floor > seen.lo[2] + 0.01).count();
    if blind > 0 { note("A blind hole’s floor stays pointed, as the drill leaves it.".into()) }
    let deepest = deepest.min(seen.lo[2] - THROUGH);
    note(format!("The deepest cut goes {} mm below the part. Put a board you don’t mind cutting under the block.", said(seen.lo[2] - deepest)));
    let tall = hi[2] - lo[2];
    if tall > 3.0 * slot { note(format!("The block is {} mm thick: every cutter must reach that far.", said(tall))) }
    if tabs > 0 { note(format!("{tabs} small {} the part in the block. Cut {} by hand at the end.", if tabs == 1 { "tab holds" } else { "tabs hold" }, if tabs == 1 { "it" } else { "them" })) }
    Ok(job)
}
fn copy(t: &Tool) -> Tool { Tool { drill: t.drill, d: t.d, rpm: t.rpm, feed: t.feed, plunge: t.plunge, deep: t.deep } }
/// The point that far along a closed path.
fn along(p: &[P2], mut l: f64) -> P2 {
    for i in 0..p.len() { let (a, b) = (p[i], p[(i + 1) % p.len()]); let d = near(a, b); if l <= d && d > 0.0 { return [a[0] + (b[0] - a[0]) * l / d, a[1] + (b[1] - a[1]) * l / d] } l -= d }
    p[0]
}
/// How far along a path its nearest point to a place is.
fn nearest_along(p: &[P2], to: P2) -> f64 {
    let (mut best, mut gone) = ((f64::MAX, 0.0), 0.0);
    for w in p.windows(2) {
        let (dx, dy, l) = (w[1][0] - w[0][0], w[1][1] - w[0][1], near(w[0], w[1]));
        let t = (((to[0] - w[0][0]) * dx + (to[1] - w[0][1]) * dy) / (l * l).max(1e-18)).clamp(0.0, 1.0);
        let d = near([w[0][0] + dx * t, w[0][1] + dy * t], to);
        if d < best.0 { best = (d, gone + l * t) }
        gone += l;
    }
    best.1
}
fn finer(p: &[P2], step: f64) -> Vec<P2> {
    let mut out = vec![p[0]];
    for w in p.windows(2) { let n = (near(w[0], w[1]) / step).ceil().max(1.0); for i in 1..=n as usize { let t = i as f64 / n; out.push([w[0][0] + (w[1][0] - w[0][0]) * t, w[0][1] + (w[1][1] - w[0][1]) * t]) } }
    out
}
/// The part's round upright holes, narrowest at each place.
fn holes_of(seen: &Seen, levels: &[f64]) -> Vec<Hole> {
    let mut out: Vec<Hole> = Vec::new();
    let mut before = seen.hi[2];
    for &z in levels {
        for p in seen.above(z).to_polygons() {
            if area(&p) >= 0.0 { continue }
            let Some((c, r)) = circle_of(&p) else { continue };
            match out.iter_mut().find(|h| near(h.c, c) < 0.05 && (h.r - r).abs() < 0.05) { Some(h) => h.floor = z, None => out.push(Hole { c, r, top: before, floor: z }) }
        }
        before = z;
    }
    let all = out.clone();
    out.retain(|h| !all.iter().any(|o| near(o.c, h.c) < h.r && o.r < h.r - 0.04));
    out
}

impl Job {
    /// The G-code: one file, or one for each tool where the machine cannot change them itself.
    pub fn files(&self, name: &str) -> Vec<(String, String)> {
        let plain: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || " -_.".contains(c) { c } else { '_' }).collect();
        // Tools in the order they are first needed; on a hobby machine each has a file of its own.
        let mut runs: Vec<(usize, Vec<&Op>)> = Vec::new();
        for op in &self.ops { match runs.last_mut() { Some((t, ops)) if *t == op.tool => ops.push(op), _ => runs.push((op.tool, vec![op])) } }
        let safe = self.hi[2] + OVER;
        let num = |v: f64| { let s = format!("{v:.3}"); let s = s.trim_end_matches('0').trim_end_matches('.'); if s == "-0" { "0".to_owned() } else { s.to_owned() } };
        let head = |out: &mut String, what: &str| {
            out.push_str(&format!("({plain}{what})\n(Block {} x {} x {} mm, {})\n(Zero is the top of the block at its {})\n", num(self.hi[0] - self.lo[0]), num(self.hi[1] - self.lo[1]), num(self.hi[2] - self.lo[2]), self.stuff, if (self.zero[0] - self.lo[0]).abs() < 1e-9 { "front left corner" } else { "middle" }));
            out.push_str("(Try it in the air first: check the zero, the clamps and the speeds)\n");
        };
        let body = |out: &mut String, tool: &Tool, ops: &[&Op]| {
            let mut last: [Option<String>; 3] = [None, None, None];
            let (mut mode, mut speed) = (9, 0.0);
            for op in ops {
                out.push_str(&format!("({})\n", op.says));
                for m in &self.moves[op.first..op.first + op.count] {
                    let at = [m.to[0] - self.zero[0], m.to[1] - self.zero[1], m.to[2] - self.hi[2]].map(num);
                    let mut line = String::new();
                    let g = i32::from(m.way != Way::Fast);
                    if g != mode { line.push_str(if g == 0 { "G0" } else { "G1" }) }
                    let mut moved = false;
                    for k in 0..3 { if last[k].as_ref() != Some(&at[k]) { line.push_str(&format!("{}{}{}", if line.is_empty() { "" } else { " " }, ["X", "Y", "Z"][k], at[k])); last[k] = Some(at[k].clone()); moved = true } }
                    if !moved { continue }
                    mode = g;
                    let f = match m.way { Way::Fast => speed, Way::Cut => tool.feed, Way::Down => tool.plunge };
                    if f != speed { line.push_str(&format!(" F{}", num(f))); speed = f }
                    out.push_str(&line);
                    out.push('\n');
                }
            }
        };
        let up = num(safe - self.hi[2]);
        if self.machine == Machine::Grbl {
            let many = runs.len();
            return runs.iter().enumerate().map(|(i, (t, ops))| {
                let tool = &self.tools[*t];
                let mut out = String::new();
                head(&mut out, &if many > 1 { format!(", file {} of {many}", i + 1) } else { String::new() });
                out.push_str(&format!("(Tool: {})\nG21 G90 G17 G94\nG0 Z{up}\nM3 S{}\nG4 P4\n", tool.name(), num(tool.rpm)));
                body(&mut out, tool, ops);
                out.push_str("M5\nM2\n");
                (if many > 1 { format!("{name} {} {}.nc", i + 1, tool.name()) } else { format!("{name}.nc") }, out)
            }).collect();
        }
        let fanuc = self.machine == Machine::Fanuc;
        let mut out = String::new();
        if fanuc { out.push_str("%\nO0001\n") }
        head(&mut out, "");
        out.push_str("G21 G90 G17 G94 G40 G49 G80\nG54\n");
        for (t, ops) in &runs {
            let tool = &self.tools[*t];
            out.push_str(&format!("({})\nT{} M6\nS{} M3\nG4 P{}\nG43 H{} Z{up}\n", tool.name(), t + 1, num(tool.rpm), if fanuc { "4000" } else { "4" }, t + 1).replace("G43 H", "G0 G43 H"));
            body(&mut out, tool, ops);
            out.push_str("M5\n");
        }
        out.push_str("M30\n");
        if fanuc { out.push_str("%\n") }
        vec![(format!("{name}.nc"), out)]
    }
    /// For the window: the moves to draw, what each stretch does, the tools and the files.
    pub fn json(&self, name: &str) -> Value {
        let moves: Vec<u8> = self.moves.iter().flat_map(|m| [m.to[0] as f32, m.to[1] as f32, m.to[2] as f32, if m.way == Way::Fast { 0.0 } else { 1.0 }]).flat_map(f32::to_le_bytes).collect();
        json!({ "ok": true, "moves": crate::photos::base64_encode(&moves), "min": self.lo, "max": self.hi, "zero": [self.zero[0], self.zero[1], self.hi[2]], "notes": self.notes,
            "tools": self.tools.iter().map(|t| json!({ "name": t.name(), "drill": t.drill, "d": t.d, "rpm": t.rpm, "feed": t.feed, "deep": t.deep })).collect::<Vec<_>>(),
            "ops": self.ops.iter().map(|o| json!({ "says": o.says, "tool": o.tool, "first": o.first, "count": o.count, "minutes": o.minutes })).collect::<Vec<_>>(),
            "files": self.files(name).into_iter().map(|(name, text)| json!({ "name": name, "text": text })).collect::<Vec<_>>() })
    }
    /// For Mobius: what the job comes to, in a few words and numbers.
    pub fn words(&self) -> Value {
        let block = [0, 1, 2].map(|k| ((self.hi[k] - self.lo[k]) * 100.0).round() / 100.0);
        json!({ "block_mm": block, "minutes": self.ops.iter().map(|o| o.minutes).sum::<f64>().round(), "notes": self.notes,
            "steps": self.ops.iter().map(|o| { let t = &self.tools[o.tool]; json!({ "does": o.says, "tool": t.name(), "rpm": t.rpm, "feed_mm_min": t.feed, "minutes": (o.minutes * 10.0).round() / 10.0 }) }).collect::<Vec<_>>() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cad;

    /// Cuts a block as the machine would, on a grid, and says what is left at each place. A fast move through anything
    /// still standing fails.
    struct Block { lo: [f64; 3], cell: f64, w: usize, h: usize, tall: Vec<f64> }
    fn cut(job: &Job, cell: f64) -> Block {
        let (w, h) = (((job.hi[0] - job.lo[0]) / cell).ceil() as usize, ((job.hi[1] - job.lo[1]) / cell).ceil() as usize);
        let mut b = Block { lo: job.lo, cell, w, h, tall: vec![job.hi[2]; w * h] };
        for op in &job.ops {
            let r = job.tools[op.tool].d / 2.0;
            let mut at = job.moves[op.first].to;
            for m in &job.moves[op.first..op.first + op.count] {
                let n = ((0..3).map(|k| (m.to[k] - at[k]).powi(2)).sum::<f64>().sqrt() / (cell / 2.0)).ceil().max(1.0) as usize;
                for i in 1..=n {
                    let t = i as f64 / n as f64;
                    let p = [0, 1, 2].map(|k| at[k] + (m.to[k] - at[k]) * t);
                    let range = |k: usize, most: usize| { let a = (p[k] - r - job.lo[k]) / cell; let z = (p[k] + r - job.lo[k]) / cell; (a.max(0.0) as usize).min(most)..(z.max(0.0).ceil() as usize).min(most) };
                    for y in range(1, h) { for x in range(0, w) {
                        let c = [job.lo[0] + (x as f64 + 0.5) * cell, job.lo[1] + (y as f64 + 0.5) * cell];
                        if near(c, [p[0], p[1]]) > r { continue }
                        let tall = &mut b.tall[y * w + x];
                        if *tall > p[2] + 0.001 { assert!(m.way != Way::Fast, "{}: a fast move at {p:?} goes through {} mm still standing", op.says, *tall - p[2]); *tall = p[2]; }
                    } }
                }
                at = m.to;
            }
        }
        b
    }
    fn body(shapes: &str) -> Manifold { cad::whole(&format!("{{\"version\":1,\"shapes\":{shapes}}}"), &|_| None).unwrap() }
    /// How tall the part should be at a place, seen from above; nothing where it isn't.
    fn check(b: &Block, want: impl Fn(f64, f64) -> Option<f64>, skip: impl Fn(f64, f64) -> bool) {
        let (mut deep, mut left) = ((0.0, [0.0; 2]), (0.0, [0.0; 2]));
        for y in 0..b.h { for x in 0..b.w {
            let c = [b.lo[0] + (x as f64 + 0.5) * b.cell, b.lo[1] + (y as f64 + 0.5) * b.cell];
            let at = |dx: f64, dy: f64| want(c[0] + dx, c[1] + dy);
            let Some(z) = at(0.0, 0.0) else { continue };
            // Beside an edge the grid can't tell which side it is on.
            let e = b.cell;
            if [[e, 0.0], [-e, 0.0], [0.0, e], [0.0, -e], [e, e], [-e, -e], [e, -e], [-e, e]].iter().any(|d| at(d[0], d[1]) != Some(z)) { continue }
            let off = b.tall[y * b.w + x] - z;
            if -off > deep.0 { deep = (-off, c) }
            if !skip(c[0], c[1]) && off > left.0 { left = (off, c) }
        } }
        assert!(deep.0 < 0.011, "cut {} mm into the part at {:?}", deep.0, deep.1);
        assert!(left.0 < 0.011, "left {} mm standing at {:?}", left.0, left.1);
    }

    const PLATE: &str = r#"[{"id":"a","kind":"box","size":[80,50,12]},{"id":"b","kind":"box","size":[30,24,8],"at":[-15,0,6],"op":"cut"},
        {"id":"c","kind":"cylinder","r":2.5,"h":20,"at":[25,15,-2],"op":"cut"},{"id":"d","kind":"cylinder","r":2.5,"h":20,"at":[25,-15,-2],"op":"cut"},{"id":"e","kind":"box","size":[10,60,5],"at":[37,0,9],"op":"cut"}]"#;
    fn plate(x: f64, y: f64) -> Option<f64> {
        if x.abs() > 40.0 || y.abs() > 25.0 || near([x, y], [25.0, 15.0]) < 2.6 || near([x, y], [25.0, -15.0]) < 2.6 { return None }
        Some(if (-30.0..=0.0).contains(&x) && y.abs() <= 12.0 { 6.0 } else if x >= 32.0 { 9.0 } else { 12.0 })
    }

    #[test]
    fn a_plate_is_cut_as_drawn_and_nothing_is_cut_into() {
        let job = plan(body(PLATE), &json!({ "material": "Aluminum", "cutters": [{ "d": 6 }], "stock": { "side": 8, "top": 1 }, "tabs": true })).unwrap();
        assert_eq!(job.ops.iter().map(|o| o.says.as_str()).collect::<Vec<_>>(), ["Clear around and inside", "Drill 2 holes", "Cut it out"]);
        assert!(job.tabs >= 3 && job.notes.iter().any(|n| n.contains("corners stay rounded by 3 mm")), "{:?}", job.notes);
        let b = cut(&job, 0.4);
        // The pocket's corners stay as round as the cutter.
        check(&b, plate, |x, y| (-30.0..=0.0).contains(&x) && y.abs() <= 12.0 && !(-27.0..=-3.0).contains(&x) && y.abs() > 9.0);
        // The drilled holes go through, and the slot round it does but for its tabs.
        let at = |x: f64, y: f64| b.tall[((y - b.lo[1]) / b.cell) as usize * b.w + ((x - b.lo[0]) / b.cell) as usize];
        assert!(at(25.0, 15.0) < 0.0 && at(25.0, -15.0) < 0.0);
        let round: Vec<f64> = (0..700).map(|i| -40.0 + i as f64 * 0.114).map(|x| at(x, 28.0)).collect();
        assert!(round.iter().all(|z| *z <= 2.01) && round.iter().any(|z| *z < 0.0) && round.iter().any(|z| *z > 1.9));
    }

    #[test]
    fn a_smaller_cutter_takes_only_what_the_larger_left() {
        let one = plan(body(PLATE), &json!({ "material": "Wood", "cutters": [{ "d": 8 }], "stock": { "side": 0 } })).unwrap();
        let two = plan(body(PLATE), &json!({ "material": "Wood", "cutters": [{ "d": 2 }, { "d": 8 }], "stock": { "side": 0 } })).unwrap();
        assert_eq!(two.ops.iter().map(|o| two.tools[o.tool].name()).collect::<Vec<_>>(), ["8 mm flat cutter", "2 mm flat cutter", "5 mm drill"]);
        let long = |j: &Job, k: usize| -> f64 { j.moves[j.ops[k].first..j.ops[k].first + j.ops[k].count].windows(2).filter(|w| w[1].way == Way::Cut).map(|w| near([w[0].to[0], w[0].to[1]], [w[1].to[0], w[1].to[1]])).sum() };
        assert!((long(&one, 0) - long(&two, 0)).abs() < 1.0 && long(&two, 1) < long(&two, 0) * 0.7, "{} {}", long(&two, 0), long(&two, 1));
        check(&cut(&two, 0.4), plate, |x, y| (-30.0..=0.0).contains(&x) && y.abs() <= 12.0 && !(-29.0..=-1.0).contains(&x) && y.abs() > 11.0);
    }

    #[test]
    fn domes_come_out_in_steps_and_are_never_cut_into() {
        let job = plan(body(r#"[{"id":"a","kind":"box","size":[40,40,5]},{"id":"b","kind":"sphere","r":12,"at":[0,0,-5]}]"#), &json!({ "material": "Plastic", "cutters": [{ "d": 4 }], "slopes": 0.4, "stock": { "side": 6, "top": 0.5 } })).unwrap();
        assert!(job.ops.iter().any(|o| o.says == "Fine steps on slopes"));
        let b = cut(&job, 0.4);
        let (mut deep, mut left) = (0.0f64, 0.0f64);
        let top = job.hi[2] - 0.5;
        for y in 0..b.h { for x in 0..b.w {
            let c = [b.lo[0] + (x as f64 + 0.5) * b.cell, b.lo[1] + (y as f64 + 0.5) * b.cell];
            if c[0].abs() > 19.0 || c[1].abs() > 19.0 { continue }
            let d = near(c, [0.0, 0.0]);
            let want = if d < 12.0 { (top - 12.0 + (144.0 - d * d).sqrt()).max(5.0) } else { 5.0 };
            let off = b.tall[y * b.w + x] - want;
            // How far the ball falls across one of the grid's squares.
            let steep = if want > 5.0 { d / (144.0 - d * d).max(4.0).sqrt() * b.cell } else { 0.0 };
            deep = deep.max(-off - steep);
            left = left.max(off - steep);
        } }
        assert!(deep < 0.05 && left < 0.45, "into it {deep}, left on it {left}");
    }

    #[test]
    fn gcode_for_each_kind_of_machine() {
        let of = |machine: &str, zero: &str| plan(body(PLATE), &json!({ "material": "Aluminum", "machine": machine, "zero": zero, "cutters": [{ "d": 6 }], "stock": { "side": 10 } })).unwrap().files("Plate");
        let hobby = of("grbl", "corner");
        assert_eq!(hobby.iter().map(|f| f.0.as_str()).collect::<Vec<_>>(), ["Plate 1 6 mm flat cutter.nc", "Plate 2 5 mm drill.nc", "Plate 3 6 mm flat cutter.nc"]);
        assert!(hobby.iter().all(|f| !f.1.contains("M6") && f.1.contains("G21 G90") && f.1.ends_with("M5\nM2\n")));
        // From the block's corner, the hole at (25, 15) is at (75, 50); nothing goes outside the block by more than the cutter.
        assert!(hobby[1].1.contains("X75 Y50") && hobby[1].1.contains("\nY20\n"), "{}", hobby[1].1);
        let shop = of("fanuc", "middle");
        assert_eq!(shop.len(), 1);
        assert!(shop[0].1.starts_with("%\nO0001\n") && shop[0].1.contains("T2 M6") && shop[0].1.contains("G0 G43 H2 Z5") && shop[0].1.contains("X25 Y15") && shop[0].1.ends_with("M30\n%\n"));
        assert!(shop[0].1.is_ascii());
    }

    #[test]
    fn it_says_what_it_cannot_cut() {
        let notes = |shapes: &str| plan(body(shapes), &json!({ "cutters": [{ "d": 6 }] })).unwrap().notes.join(" ");
        assert!(notes(r#"[{"id":"a","kind":"box","size":[40,40,10]},{"id":"b","kind":"box","size":[20,3,20],"at":[0,0,5],"op":"cut"}]"#).contains("too narrow for the 6 mm cutter"));
        assert!(notes(r#"[{"id":"a","kind":"box","size":[40,40,10]},{"id":"b","kind":"cylinder","r":2,"h":60,"at":[0,30,5],"turn":[90,0,0],"op":"cut"}]"#).contains("can’t be cut from above"));
        assert!(plan(body("[]"), &json!({ "cutters": [{ "d": 6 }] })).is_err());
        assert!(plan(body(PLATE), &json!({ "cutters": [] })).is_err());
        assert!(plan(body(PLATE), &json!({ "material": "Cheese", "cutters": [{ "d": 6 }] })).is_err());
    }
}
