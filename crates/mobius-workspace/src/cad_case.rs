//! A case for a circuit board, made as an ordinary CAD part (docs/design/circuits.md, "A case"): a base that holds the
//! board, a lid that clips onto it, a cap for each button a finger could not reach, and the board itself, there to see
//! that it fits. Circuits says what the board is; what comes back is a part's file like any other, with the sizes one
//! would want to change as named ones (`wall`, `room`, `inside`…) that every shape is made from.
//!
//! In the part the board's middle is x 0, y 0, the base stands on z 0 and the board's top edge is at the back.

use serde::Deserialize;
use serde_json::{Map, Value, json};

/// A board as its case needs to know it: millimeters, x to the right, y down, its top left corner at 0, 0.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct CaseBoard {
    pub name: String,
    pub size: [f64; 2],
    /// How round its corners are.
    pub corner: f64,
    pub thick: f64,
    pub holes: Vec<Hole>,
    pub parts: Vec<Stands>,
    pub openings: Vec<Opening>,
}
/// A hole for a screw that holds the board down.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Hole { pub at: [f64; 2], pub d: f64 }
/// A part standing on the board.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Stands {
    pub name: String,
    #[serde(rename = "box")]
    pub area: [[f64; 2]; 2],
    /// How far it stands above the board, and how far its legs come out below.
    pub high: f64,
    pub under: f64,
    pub round: bool,
}
/// A way through the case to something on the board, at the size of the thing itself.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Opening {
    pub name: String,
    /// `plug`, `light`, `press`, `slide`, `turn`, `sense` or `sound`; any other is a plain hole.
    pub kind: String,
    /// Through the lid [x, y]; through a side [the place along that edge, the height above the board].
    pub at: [f64; 2],
    /// Width and depth; through a side, width and height.
    pub size: [f64; 2],
    /// `lid`, or the board's edge it looks out over: `left`, `right`, `top` or `bottom`.
    pub side: String,
    pub round: bool,
}

/// How thick the lip under the lid is, and how far it stays from the walls.
const LIP: f64 = 1.6;
const FIT: f64 = 0.2;
/// The least room between the tallest part and the lid.
const OVER: f64 = 1.0;
/// How tall the skirt of a button's cap is: a little more than it is wide, so that it prints without supports.
const SKIRT: f64 = 1.8;
const SKIRT_WIDE: f64 = 1.2;
/// The skirt's edge, so that it does not end as thin as paper.
const RIM: f64 = 1.0;

/// A size made from the named ones: so many of each, and a number.
#[derive(Clone, Debug)]
struct Sum { of: Vec<(f64, &'static str)>, plus: f64 }
fn n(plus: f64) -> Sum { Sum { of: vec![], plus } }
fn p(name: &'static str) -> Sum { Sum { of: vec![(1.0, name)], plus: 0.0 } }
impl std::ops::Add for Sum {
    type Output = Sum;
    fn add(mut self, other: Sum) -> Sum {
        for (k, name) in other.of {
            match self.of.iter_mut().find(|(_, x)| *x == name) { Some(t) => t.0 += k, None => self.of.push((k, name)) }
        }
        self.of.retain(|(k, _)| k.abs() > 1e-9);
        self.plus += other.plus;
        self
    }
}
impl std::ops::Mul<f64> for Sum { type Output = Sum; fn mul(mut self, k: f64) -> Sum { for t in &mut self.of { t.0 *= k } self.plus *= k; self } }
impl std::ops::Neg for Sum { type Output = Sum; fn neg(self) -> Sum { self * -1.0 } }
impl std::ops::Sub for Sum { type Output = Sum; fn sub(self, other: Sum) -> Sum { self + -other } }

fn tidy(v: f64) -> f64 { (v * 1000.0).round() / 1000.0 + 0.0 }

/// The named sizes, each worked out from the ones before it.
#[derive(Default)]
struct Named(Vec<(&'static str, String, f64)>);
impl Named {
    fn put(&mut self, name: &'static str, s: Sum) { let (words, v) = (self.words(&s), self.value(&s)); self.0.push((name, words, v)); }
    fn value(&self, s: &Sum) -> f64 { tidy(s.plus + s.of.iter().map(|(k, name)| k * self.0.iter().find(|x| x.0 == *name).map_or(0.0, |x| x.2)).sum::<f64>()) }
    /// As a person would type it: `across / 2 - wall + 0.5`.
    fn words(&self, s: &Sum) -> String {
        let plus = tidy(s.plus);
        // A board's own size reads best before what goes round it: `60 + 2 * room`.
        let first = plus >= 5.0 && !s.of.is_empty();
        let mut out = if first { plus.to_string() } else { String::new() };
        // One that is added comes first, so that a sum does not start with a minus where it need not.
        let mut of = s.of.clone();
        of.sort_by_key(|(k, _)| *k < 0.0);
        for (k, name) in of {
            out.push_str(match (out.is_empty(), k < 0.0) { (true, true) => "-", (true, false) => "", (false, true) => " - ", (false, false) => " + " });
            let k = k.abs();
            if (k - 1.0).abs() < 1e-9 { out.push_str(name) } else if (k - 0.5).abs() < 1e-9 { out.push_str(&format!("{name} / 2")) } else { out.push_str(&format!("{} * {name}", tidy(k))) }
        }
        if out.is_empty() { return plus.to_string() }
        if plus != 0.0 && !first { out.push_str(&format!(" {} {}", if plus < 0.0 { "-" } else { "+" }, plus.abs())) }
        out
    }
}

/// The part as it is put together.
#[derive(Default)]
struct Make { named: Named, components: Vec<Value>, shapes: Vec<Value> }
/// One shape on its way into the part: its sizes keep the sums they are made from.
struct Shape<'a> { make: &'a mut Make, of: Map<String, Value>, exprs: Map<String, Value> }
impl Make {
    fn shape(&mut self, home: &str, name: impl Into<String>, kind: &str) -> Shape<'_> {
        let id = format!("s{}", self.shapes.len() + 1);
        let name: String = name.into().chars().take(80).collect();
        let of = json!({ "id": id, "name": name, "kind": kind, "in": home });
        Shape { make: self, of: of.as_object().cloned().unwrap_or_default(), exprs: Map::new() }
    }
    fn put(&mut self, name: &'static str, s: Sum) { self.named.put(name, s) }
    fn at(&self, name: &str) -> f64 { self.named.0.iter().find(|x| x.0 == name).map_or(0.0, |x| x.2) }
}
impl Shape<'_> {
    fn sum(&mut self, key: String, s: &Sum) -> f64 {
        if !s.of.is_empty() { self.exprs.insert(key, json!(self.make.named.words(s))); }
        self.make.named.value(s)
    }
    fn one(mut self, key: &str, s: Sum) -> Self { let v = self.sum(key.to_owned(), &s); self.of.insert(key.to_owned(), json!(v)); self }
    fn three(mut self, key: &str, s: [Sum; 3]) -> Self {
        let v: Vec<f64> = s.iter().enumerate().map(|(i, s)| self.sum(format!("{key}.{i}"), s)).collect();
        self.of.insert(key.to_owned(), json!(v));
        self
    }
    fn size(self, x: Sum, y: Sum, z: Sum) -> Self { self.three("size", [x, y, z]) }
    fn at(self, x: Sum, y: Sum, z: Sum) -> Self { self.three("at", [x, y, z]) }
    fn set(mut self, key: &str, v: Value) -> Self { self.of.insert(key.to_owned(), v); self }
    /// Round corners seen from above, the top and the bottom left flat.
    fn corners(self, r: Sum) -> Self { if self.make.named.value(&r) < 0.05 { return self } self.one("round", r).set("edges", json!("upright")) }
    fn cut(self) -> Self { self.set("op", json!("cut")) }
    fn done(mut self) {
        if !self.exprs.is_empty() { self.of.insert("exprs".into(), Value::Object(self.exprs)); }
        self.make.shapes.push(Value::Object(self.of));
    }
}

/// A case for a board given as JSON.
pub fn case_from_json(board: &str) -> Result<String, String> {
    case_for(&serde_json::from_str(board).map_err(|e| format!("The board could not be read: {e}."))?)
}

/// A case for a board: the text of a CAD part.
pub fn case_for(board: &CaseBoard) -> Result<String, String> {
    let [w, d] = board.size;
    let numbers = board.size.iter().chain([&board.corner, &board.thick])
        .chain(board.holes.iter().flat_map(|h| h.at.iter().chain([&h.d])))
        .chain(board.parts.iter().flat_map(|p| p.area.iter().flatten().chain([&p.high, &p.under])))
        .chain(board.openings.iter().flat_map(|o| o.at.iter().chain(&o.size)));
    if numbers.into_iter().any(|v| !v.is_finite() || v.abs() > 1000.0) { return Err("The board has a size that is not a number a case can be made from.".into()) }
    if !(5.0..=500.0).contains(&w) || !(5.0..=500.0).contains(&d) { return Err("A case can be made for a board of 5 to 500 mm.".into()) }
    let thick = if board.thick > 0.0 { board.thick } else { 1.6 };
    // From the board's own directions into the part's.
    let here = |[x, y]: [f64; 2]| [x - w / 2.0, d / 2.0 - y];
    let name = if board.name.trim().is_empty() { "Board" } else { board.name.trim() };

    let lid: Vec<&Opening> = board.openings.iter().filter(|o| side_of(o).is_none()).collect();
    let presses = lid.iter().filter(|o| o.kind == "press").count();
    // How far a button's cap reaches out under the lid.
    let cap = |o: &Opening| {
        let [x, y] = o.at;
        // Its skirt stays clear of the wall.
        let wall = x.min(y).min(w - x).min(d - y) - SKIRT_WIDE - 0.4;
        tidy((o.size[0].max(o.size[1]) / 2.0).clamp(3.0, 6.0).min(wall).max(1.5))
    };
    // A part near the edge stands under the lip, the rest under the lid.
    let near = LIP + FIT + 0.5;
    let tall = board.parts.iter().map(|p| {
        let [[x0, y0], [x1, y1]] = p.area;
        let edge = x0.min(y0).min(w - x1).min(d - y1) < near;
        p.high + if edge { 3.0 + 0.5 } else if presses > 0 { SKIRT + RIM + 0.4 } else { OVER }
    });
    let sides = board.openings.iter().filter(|o| side_of(o).is_some()).map(|o| o.at[1] + o.size[1] / 2.0 + 2.0);
    let inside = (tall.chain(sides).fold(6.0, f64::max) * 2.0).ceil() / 2.0;
    let under = board.parts.iter().map(|p| p.under).fold(0.0, f64::max);

    let mut m = Make::default();
    m.put("wall", n(2.0));
    m.put("room", n(0.5));
    m.put("clear", n(0.4));
    m.put("bottom", n(2.0));
    m.put("post", n((under + 1.0).max(3.0)));
    m.put("inside", n(inside));
    m.put("lid", n(2.0));
    m.put("lip", n(3.0));
    m.put("corner", n(tidy((board.corner.clamp(0.0, w.min(d) / 2.0) + 2.5).max(3.0))));
    m.put("across", n(w) + p("room") * 2.0 + p("wall") * 2.0);
    m.put("deep", n(d) + p("room") * 2.0 + p("wall") * 2.0);
    m.put("top", p("bottom") + p("post") + n(thick));
    m.put("tall", p("top") + p("inside"));

    // Taken apart, the board comes out over the base, the caps over it and the lid over them all.
    let up = m.at("tall");
    let of = |id: &str, name: &str, colour: &str, apart: f64| json!({ "id": id, "name": name, "colour": colour, "apart": [0, 0, tidy(apart)] });
    m.components = vec![of("base", "Base", "#c9ccd1", 0.0), of("lid", "Lid", "#dfe1e5", up + m.at("lip") + if presses > 0 { 20.0 } else { 6.0 })];

    base(&mut m, board, here);
    let caps = lid_of(&mut m, board, &lid, here, cap);
    for (i, o) in caps.iter().enumerate() {
        let id = format!("cap{}", i + 1);
        let called = if o.name.trim().is_empty() { "Button cap".to_owned() } else { format!("Cap for {}", o.name.trim()) };
        m.components.push(of(&id, &called.chars().take(80).collect::<String>(), "#5b8def", up + 8.0));
        button_cap(&mut m, &id, here(o.at), pressed(board, o), cap(o));
    }
    // The board, to see that it fits: neither printed nor counted.
    let mut there = of("board", name, "#1f7a4d", up);
    there["fit"] = json!(true);
    there["whole"] = json!(true);
    there["name"] = json!(format!("{name} (board)").chars().take(80).collect::<String>());
    m.components.push(there);
    m.shape("board", "Board", "box").size(n(w), n(d), n(thick)).at(n(0.0), n(0.0), p("bottom") + p("post")).corners(n(board.corner.clamp(0.0, w.min(d) / 2.0))).done();
    for (r, at, mirror) in screws(board, here) {
        placed(m.shape("board", "Screw hole", "cylinder"), mirror).one("r", n(r)).one("h", n(thick + 1.0)).at(n(at[0]), n(at[1]), p("bottom") + p("post") - n(0.5)).cut().done();
    }
    let mut parts: Vec<&Stands> = board.parts.iter().filter(|p| p.high > 0.05 && p.area[1][0] - p.area[0][0] > 0.05 && p.area[1][1] - p.area[0][1] > 0.05).collect();
    let left = crate::cad::MAX_SHAPES.checked_sub(m.shapes.len()).filter(|n| *n > 0).ok_or("The board has too many openings for one case.")?;
    if parts.len() > left { parts.sort_by(|a, b| b.high.total_cmp(&a.high)); parts.truncate(left); }
    if !parts.is_empty() {
        let mut on = of("parts", "Parts on the board", "#3a3d43", up);
        on["fit"] = json!(true);
        on["whole"] = json!(true);
        m.components.push(on);
    }
    for s in parts {
        let [[x0, y0], [x1, y1]] = s.area;
        let [x, y] = here([(x0 + x1) / 2.0, (y0 + y1) / 2.0]);
        let called = if s.name.trim().is_empty() { "Part" } else { s.name.trim() };
        let shape = if s.round { m.shape("parts", called, "cylinder").one("r", n((x1 - x0).min(y1 - y0) / 2.0)).one("h", n(s.high)) } else { m.shape("parts", called, "box").size(n(x1 - x0), n(y1 - y0), n(s.high)) };
        shape.at(n(x), n(y), p("top")).done();
    }

    Ok(write(&m))
}

/// The board's edge an opening looks out over; none through the lid.
fn side_of(o: &Opening) -> Option<&str> { match o.side.as_str() { s @ ("left" | "right" | "top" | "bottom") => Some(s), _ => None } }

/// The screw holes: how wide, where, and whether one stands for all four corners.
fn screws(board: &CaseBoard, here: impl Fn([f64; 2]) -> [f64; 2]) -> Vec<(f64, [f64; 2], bool)> {
    let all: Vec<(f64, [f64; 2])> = board.holes.iter().filter(|h| h.d > 0.5).take(20).map(|h| (h.d / 2.0, here(h.at))).collect();
    if let [(r, [x, y]), rest @ ..] = all.as_slice() && all.len() == 4 && x.abs() > r * 2.0 && y.abs() > r * 2.0 {
        let near = |a: f64, b: f64| (a - b).abs() < 0.001;
        let mut corners: Vec<(bool, bool)> = all.iter().map(|(_, [x, y])| (*x > 0.0, *y > 0.0)).collect();
        corners.sort_unstable();
        corners.dedup();
        if corners.len() == 4 && rest.iter().all(|(q, [a, b])| near(*q, *r) && near(a.abs(), x.abs()) && near(b.abs(), y.abs())) { return vec![(*r, [-x.abs(), -y.abs()], true)] }
    }
    all.into_iter().map(|(r, at)| (r, at, false)).collect()
}
fn placed(s: Shape<'_>, mirror: bool) -> Shape<'_> { if mirror { s.set("mirror", json!(["x", "y"])) } else { s } }

// Every cut goes a little past what it cuts: ending level with it can leave a film as thin as a rounding error.

/// The base: a floor and walls, what the board stands on, and the ways out through the sides.
fn base(m: &mut Make, board: &CaseBoard, here: impl Fn([f64; 2]) -> [f64; 2] + Copy) {
    let [w, d] = board.size;
    m.shape("base", "Outside", "box").size(p("across"), p("deep"), p("tall")).at(n(0.0), n(0.0), n(0.0)).corners(p("corner")).done();
    m.shape("base", "Inside", "box").size(p("across") - p("wall") * 2.0, p("deep") - p("wall") * 2.0, p("tall")).at(n(0.0), n(0.0), p("bottom")).corners(p("corner") - p("wall")).cut().done();
    let holes = screws(board, here);
    for (r, at, mirror) in &holes {
        // The screw cuts its own thread in the post: M3 in a hole of 2.5 mm.
        placed(m.shape("base", "Post", "cylinder"), *mirror).one("r", n(tidy(r + 1.4))).one("h", p("post")).at(n(at[0]), n(at[1]), p("bottom")).done();
        placed(m.shape("base", "Screw hole", "cylinder"), *mirror).one("r", n(tidy(r * 0.78))).one("h", p("post") + p("bottom") * 0.5 + n(1.0)).at(n(at[0]), n(at[1]), p("bottom") * 0.5).cut().done();
    }
    if holes.is_empty() {
        // Nothing to screw it to: a ledge under each corner, narrow enough to stay clear of the legs there.
        for (x, y) in CORNERS {
            let on = rest_at(board, x, y, |p| p.under > 0.0);
            m.shape("base", "Ledge", "box").size(p("room") + n(on), p("room") + n(on), p("post")).at((p("room") * 0.5 + n(w / 2.0 - on / 2.0)) * x, (p("room") * 0.5 + n(d / 2.0 - on / 2.0)) * y, p("bottom")).done();
        }
    }
    // The lid's ridges click into these.
    m.shape("base", "Groove", "prism").set("points", wedge(0.7, 0.6, 0.5)).one("h", n(tidy(w * 0.4 + 1.0))).set("turn", json!([0, 90, 0])).at(n(-tidy(w * 0.2 + 0.5)), p("deep") * -0.5 + p("wall"), p("tall") - p("lip") * 0.5).set("mirror", json!(["y"])).cut().done();
    // Somewhere for a fingernail, on a side with nothing else in it.
    let side = if board.openings.iter().any(|o| o.side == "right") && !board.openings.iter().any(|o| o.side == "left") { -1.0 } else { 1.0 };
    m.shape("base", "To open it", "box").size(n(2.0), n(tidy((d * 0.4).min(12.0))), n(2.0)).at(p("across") * (0.5 * side), n(0.0), p("tall") - n(1.2)).cut().done();
    for o in &board.openings {
        let Some(side) = side_of(o) else { continue };
        let [x, y] = here([o.at[0], o.at[0]]);
        let (wide, high) = (n(o.size[0]) + p("clear") * 2.0, n(o.size[1]) + p("clear") * 2.0);
        let up = p("top") + n(o.at[1]);
        let through = p("wall") + n(1.0);
        let shape = m.shape("base", way(o), if o.round { "cylinder" } else { "box" }).cut();
        let (half_x, half_y) = (p("across") * 0.5, p("deep") * 0.5);
        if o.round {
            // A cylinder on its side: turned over y it runs to the right, over x to the front.
            let shape = shape.one("r", n(o.size[0] / 2.0) + p("clear")).one("h", through);
            match side {
                "left" => shape.set("turn", json!([0, 90, 0])).at(-half_x - n(0.5), n(y), up),
                "right" => shape.set("turn", json!([0, 90, 0])).at(half_x - p("wall") - n(0.5), n(y), up),
                "top" => shape.set("turn", json!([90, 0, 0])).at(n(x), half_y + n(0.5), up),
                _ => shape.set("turn", json!([90, 0, 0])).at(n(x), -half_y + p("wall") + n(0.5), up),
            }.done();
        } else {
            let up = up - high.clone() * 0.5;
            match side {
                "left" => shape.size(through, wide, high).at(-half_x + p("wall") * 0.5, n(y), up),
                "right" => shape.size(through, wide, high).at(half_x - p("wall") * 0.5, n(y), up),
                "top" => shape.size(wide, through, high).at(n(x), half_y - p("wall") * 0.5, up),
                _ => shape.size(wide, through, high).at(n(x), -half_y + p("wall") * 0.5, up),
            }.done();
        }
    }
}
/// The section of the lid's ridges and their grooves, turned to lie along a wall: a point steep enough that neither its
/// upper nor its lower side needs supports. `half` as high as it is, `deep` past the face it stands on, `back` behind it.
fn wedge(half: f64, deep: f64, back: f64) -> Value { json!([[-half, back], [-half, 0], [0, -deep], [half, 0], [half, back]]) }
const CORNERS: [(f64, f64); 4] = [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)];
/// How far in from its corner (to the right for 1, to the back for 1) the board can be held without touching a part.
fn rest_at(board: &CaseBoard, x: f64, y: f64, counts: impl Fn(&Stands) -> bool) -> f64 {
    let [w, d] = board.size;
    board.parts.iter().filter(|p| counts(p)).map(|p| {
        let [[x0, y0], [x1, y1]] = p.area;
        let in_x = if x > 0.0 { w - x1 } else { x0 };
        let in_y = if y > 0.0 { y0 } else { d - y1 };
        in_x.max(in_y) - 0.3
    }).fold(3.0, f64::min).max(0.0)
}

fn way(o: &Opening) -> String {
    let what = match o.kind.as_str() { "plug" => "Opening", "light" => "Light", "press" => "Button", "slide" => "Switch", "turn" => "Knob", "sense" => "Sensor", "sound" => "Sound", _ => "Opening" };
    if o.name.trim().is_empty() { what.to_owned() } else { format!("{what}, {}", o.name.trim()) }
}
/// How high the thing one presses stands: the tallest part under the opening.
fn pressed(board: &CaseBoard, o: &Opening) -> f64 {
    let [x, y] = o.at;
    board.parts.iter().filter(|p| (p.area[0][0]..=p.area[1][0]).contains(&x) && (p.area[0][1]..=p.area[1][1]).contains(&y)).map(|p| p.high).fold(0.0, f64::max)
}

/// The lid, and the buttons that need a cap to be reached through it.
fn lid_of<'b>(m: &mut Make, board: &CaseBoard, openings: &[&'b Opening], here: impl Fn([f64; 2]) -> [f64; 2], cap: impl Fn(&Opening) -> f64) -> Vec<&'b Opening> {
    let [w, d] = board.size;
    let mut caps = Vec::new();
    m.shape("lid", "Plate", "box").size(p("across"), p("deep"), p("lid")).at(n(0.0), n(0.0), p("tall")).corners(p("corner")).done();
    let lip = |x: &'static str, less: f64| p(x) - p("wall") * 2.0 - n(less);
    m.shape("lid", "Lip", "box").size(lip("across", FIT * 2.0), lip("deep", FIT * 2.0), p("lip")).at(n(0.0), n(0.0), p("tall") - p("lip")).corners(p("corner") - p("wall") - n(FIT)).done();
    m.shape("lid", "Inside the lip", "box").size(lip("across", (FIT + LIP) * 2.0), lip("deep", (FIT + LIP) * 2.0), p("lip") + n(1.0)).at(n(0.0), n(0.0), p("tall") - p("lip") - n(1.0)).cut().done();
    m.shape("lid", "Ridge", "prism").set("points", wedge(0.6, 0.5, 0.5)).one("h", n(tidy(w * 0.4))).set("turn", json!([0, 90, 0])).at(n(-tidy(w * 0.2)), p("deep") * -0.5 + p("wall") + n(FIT), p("tall") - p("lip") * 0.5).set("mirror", json!(["y"])).done();
    if screws(board, &here).is_empty() {
        // With no screws the lid keeps the board down, where no part stands in the way.
        for (x, y) in CORNERS {
            let on = rest_at(board, x, y, |_| true);
            if on < 1.0 { continue }
            let (a, b) = (n(w / 2.0 - on / 2.0) * x, n(d / 2.0 - on / 2.0) * y);
            m.shape("lid", "Holds the board", "box").size(n(on), n(on), p("inside") - n(0.2)).at(a, b, p("top") + n(0.2)).corners(n(board.corner.clamp(0.0, on / 2.0 - 0.05))).done();
        }
    }
    let through = p("lid") + p("lip") + n(2.0);
    let from = p("tall") - p("lip") - n(1.0);
    for o in openings {
        let [x, y] = here(o.at);
        let deep = m.at("inside") - pressed(board, o);
        if o.kind == "press" && deep >= SKIRT + RIM + 1.0 {
            m.shape("lid", way(o), "cylinder").one("r", n(cap(o)) + p("clear")).one("h", through.clone()).at(n(x), n(y), from.clone()).cut().done();
            // Near the edge the lip makes way for the cap's skirt.
            let reach = cap(o) + SKIRT_WIDE + 0.8;
            if x.abs() + reach > w / 2.0 - LIP || y.abs() + reach > d / 2.0 - LIP {
                // Square, and out past the lip on that side: a round one could leave a sliver of it standing.
                let past = |v: f64, half: f64| if v.abs() + reach > half - LIP { 4.0 * v.signum() } else { 0.0 };
                let (a, b) = (past(x, w / 2.0), past(y, d / 2.0));
                m.shape("lid", format!("Room for {}", if o.name.trim().is_empty() { "the cap" } else { o.name.trim() }), "box").size(n(tidy(reach * 2.0 + a.abs())), n(tidy(reach * 2.0 + b.abs())), p("lip") + n(1.0)).at(n(tidy(x + a / 2.0)), n(tidy(y + b / 2.0)), from.clone()).cut().done();
            }
            caps.push(*o);
            continue;
        }
        if o.kind == "sound" {
            // Slots rather than one hole, so that nothing falls in.
            let long = (o.size[0].min(o.size[1]) * 0.7).clamp(4.0, 30.0);
            let count = ((long / 3.0).floor() as u32).clamp(2, 9);
            m.shape("lid", way(o), "box").size(n(tidy(long)), n(1.4), through.clone()).at(n(x), n(tidy(y - f64::from(count - 1) * 1.5)), from.clone()).set("repeat", json!({ "count": count, "step": [0, 3, 0] })).cut().done();
            continue;
        }
        // A switch that lies deep is given room for a finger round it.
        let more = if matches!(o.kind.as_str(), "slide" | "press") { ((deep + m.at("lid") - 2.0) / 2.0).clamp(0.0, 4.0) } else { 0.0 };
        if o.round {
            m.shape("lid", way(o), "cylinder").one("r", n(tidy(o.size[0] / 2.0 + more)) + p("clear")).one("h", through.clone()).at(n(x), n(y), from.clone()).cut().done();
        } else {
            m.shape("lid", way(o), "box").size(n(tidy(o.size[0] + more * 2.0)) + p("clear") * 2.0, n(tidy(o.size[1] + more * 2.0)) + p("clear") * 2.0, through.clone()).at(n(x), n(y), from.clone()).cut().done();
        }
    }
    caps
}

/// A cap that stands on a button and comes out through the lid; its skirt keeps it in. Printed upside down it needs no supports.
fn button_cap(m: &mut Make, id: &str, [x, y]: [f64; 2], high: f64, r: f64) {
    m.shape(id, "Stem", "cylinder").one("r", n(r.min(2.5))).one("h", p("inside") - n(tidy(high + SKIRT + RIM))).at(n(x), n(y), p("top") + n(high)).done();
    m.shape(id, "Rim", "cylinder").one("r", n(tidy(r + SKIRT_WIDE)) + p("clear")).one("h", n(RIM)).at(n(x), n(y), p("tall") - n(SKIRT + RIM)).done();
    m.shape(id, "Skirt", "cylinder").one("r", n(tidy(r + SKIRT_WIDE)) + p("clear")).one("r2", n(r)).one("h", n(SKIRT)).at(n(x), n(y), p("tall") - n(SKIRT)).done();
    m.shape(id, "Top", "cylinder").one("r", n(r)).one("h", p("lid") + n(1.0)).at(n(x), n(y), p("tall")).done();
}

/// The part's file, a shape on a line, as CAD writes it.
fn write(m: &Make) -> String {
    let lines = |list: Vec<Value>| list.iter().map(|v| format!("    {v}")).collect::<Vec<_>>().join(",\n");
    let params = m.named.0.iter().map(|(name, expr, _)| json!({ "name": name, "expr": expr })).collect();
    format!("{{\n  \"version\": 1,\n  \"params\": [\n{}\n  ],\n  \"components\": [\n{}\n  ],\n  \"shapes\": [\n{}\n  ]\n}}\n", lines(params), lines(m.components.clone()), lines(m.shapes.clone()))
}

#[cfg(test)]
#[path = "cad_case_tests.rs"]
mod tests;
