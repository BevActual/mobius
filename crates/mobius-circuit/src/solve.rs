//! The voltages and currents of a circuit over time, from the moment it is switched on.
//!
//! Nodal analysis: at every step each part says how much current it lets through for the voltages on its legs, and the
//! voltages are found at which what comes into each wire goes out again (Newton's method where a part bends the rule, as
//! a diode does). Coils and capacitors are carried from step to step by Gear's second order formula, which stays quiet
//! where a trapezoid would ring; the step grows and shrinks with how sharply they turn, and starts small again wherever
//! something switches.
//!
//! It is a sum over simple models of usual parts: no tolerances, no warming up, no stray capacitance, nothing breaks.
use crate::{Circuit, Nets, Problem};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

/// kT/q at 27 °C.
const VT: f64 = 0.025_85;
/// What leaks from every wire to ground, so that one left floating has a voltage.
const LEAK: f64 = 1e-10;
/// A supply's own resistance, a closed switch's, and an open one's.
const SUPPLY_OHMS: f64 = 0.01;
const CLOSED: f64 = 100.0;
const OPEN: f64 = 1e-9;
/// The part of a capacitor's voltage or a coil's current a step may be wrong by.
const EXACT: f64 = 1e-4;
const FIRST_STEP: f64 = 1e-9;

/// What a circuit carries from one stretch of time to the next: enough to go on just where it was, also after a value
/// was changed or a part added, since it is kept by the parts' names.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct State { pub at: f64, /** A capacitor's volts, a coil's amps, an op amp's and a gate's inner voltage. */ held: HashMap<String, f64>, /** Timers that are on. */ on: HashMap<String, bool>, volts: HashMap<String, f64> }

impl State {
    pub fn json(&self) -> Value { json!({ "at": self.at, "held": self.held, "on": self.on, "volts": self.volts }) }
    pub fn from_json(v: &Value) -> State {
        let floats = |v: &Value| v.as_object().into_iter().flatten().filter_map(|(k, x)| x.as_f64().filter(|x| x.is_finite()).map(|x| (k.clone(), x))).collect();
        State { at: v["at"].as_f64().filter(|t| t.is_finite() && *t >= 0.0).unwrap_or(0.0), held: floats(&v["held"]), volts: floats(&v["volts"]), on: v["on"].as_object().into_iter().flatten().filter_map(|(k, x)| x.as_bool().map(|x| (k.clone(), x))).collect() }
    }
}

/// What came out: each wire's voltage and each part's current at every sample, evenly spaced; and over the whole
/// stretch, what each wire's voltage did and what each part had to take.
#[derive(Clone, Debug, Default)]
pub struct Run {
    pub times: Vec<f64>, /** By net, then sample. */ pub volts: Vec<Vec<f64>>, /** By part: into its first leg (a supply's: what it gives; a transistor's and a MOSFET's: through it). */ pub amps: Vec<Vec<f64>>,
    pub swing: Vec<Swing>, pub load: Vec<Load>, pub warnings: Vec<Problem>, pub state: State, pub steps: usize,
}
/// A net over the run. Period and time on are of the last whole turns, when it goes round at all.
#[derive(Clone, Debug, Default)]
pub struct Swing { pub least: f64, pub most: f64, pub mean: f64, pub period: Option<f64>, pub on: Option<f64> }
#[derive(Clone, Copy, Debug, Default)]
pub struct Load { pub watts: f64, pub most_amps: f64, pub mean_amps: f64, pub least_volts: f64 }

#[derive(Clone, Copy, Debug)]
enum Wave { Steady, Sine, Square, Triangle }
#[derive(Clone, Debug)]
struct Source { volts: f64, wave: Wave, hz: f64, middle: f64 }
impl Source {
    fn at(&self, t: f64) -> f64 {
        let turn = (t * self.hz).rem_euclid(1.0);
        match self.wave {
            Wave::Steady => self.volts,
            Wave::Sine => self.middle + self.volts * (turn * std::f64::consts::TAU).sin(),
            Wave::Square => self.middle + if turn < 0.5 { self.volts } else { -self.volts },
            Wave::Triangle => self.middle + self.volts * if turn < 0.25 { 4.0 * turn } else if turn < 0.75 { 2.0 - 4.0 * turn } else { 4.0 * turn - 4.0 },
        }
    }
    /// How far it is to the next corner of the wave.
    fn corner(&self, t: f64) -> f64 {
        let (first, every) = match self.wave { Wave::Square => (0.0, 0.5), Wave::Triangle => (0.25, 0.5), _ => return f64::INFINITY };
        let x = (t * self.hz - first) / every;
        let next = x.floor() + 1.0;
        // Already on it, but for rounding: the one after.
        let next = if next - x < 1e-9 { next + 1.0 } else { next };
        (next * every + first) / self.hz - t
    }
}

/// The straight-line junctions of diodes and transistors: `amps · (e^(v / knee) − 1)`.
#[derive(Clone, Copy, Debug)]
struct Junction { amps: f64, knee: f64 }
impl Junction {
    fn at(self, v: f64) -> (f64, f64) { let e = (v / self.knee).min(200.0).exp(); (self.amps * (e - 1.0), self.amps * e / self.knee) }
    /// Newton's next guess kept from running off up the exponential, as SPICE does; says if it was held back.
    fn hold(self, next: f64, last: f64) -> (f64, bool) {
        let bend = self.knee * (self.knee / (std::f64::consts::SQRT_2 * self.amps)).ln();
        if next <= bend || (next - last).abs() <= 2.0 * self.knee { return (next, false); }
        let v = if last > 0.0 { let r = 1.0 + (next - last) / self.knee; if r > 0.0 { last + self.knee * r.ln() } else { bend } } else { self.knee * (next / self.knee).max(1e-30).ln() };
        (v, true)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Gate { Not, And, Or, Nand, Nor, Xor }
#[derive(Clone, Copy, Debug)]
enum Smooth { /** in, ground, out */ Regulator(f64), /** +, −, V+, V−, inner */ OpAmp, /** A, B, inner */ Gate(Gate, f64) }

#[derive(Clone, Debug)]
enum What {
    Resist(f64),
    Store { farads: f64 }, Coil { henries: f64 },
    Source(Source),
    Diode { forward: Junction, back: Option<(f64, Junction)>, last: f64 },
    Bipolar { way: f64, j: Junction, gain: f64, last: [f64; 2] },
    Mos { way: f64, opens: f64, k: f64, last: [f64; 2] },
    /// The timer's output and discharge: closed onto one leg or the other.
    TimerOut { timer: usize, high: bool }, Discharge { timer: usize },
    Smooth(Smooth),
}
/// A piece of a part: the nodes it is between (0 is ground), and which of the part's pins those are.
#[derive(Clone, Debug)]
struct Piece { part: usize, nodes: Vec<usize>, pins: Vec<usize>, what: What }
/// What a capacitor holds in volts or a coil in amps, now and at the steps before.
#[derive(Clone, Debug)]
struct Held { piece: usize, key: String, now: f64, past: [f64; 3], scale: f64, coil: bool }
#[derive(Clone, Debug)]
struct Timer { part: usize, on: bool, /** GND, TRG, RST, CTL, THR, VCC */ nodes: [usize; 6] }

const NONE: usize = usize::MAX;

struct Solver<'a> {
    c: &'a Circuit, nets: &'a Nets,
    /// Each net's node, the inner ones after them.
    node: Vec<usize>, size: usize,
    pieces: Vec<Piece>, held: Vec<Held>, held_of: Vec<usize>, timers: Vec<Timer>,
    x: Vec<f64>, matrix: Vec<f64>, right: Vec<f64>,
    at: f64, /** The last steps' lengths, newest first. */ past_steps: [f64; 2], known: usize,
    steps: usize, leak: f64,
}

fn series(open_ohms: f64) -> f64 { 1.0 / open_ohms }
fn smooth_step(v: f64) -> f64 { 0.5 * (1.0 + v.tanh()) }
/// The nearer to zero of `v` and nothing below it, with the corner rounded.
fn above(v: f64, round: f64) -> f64 { 0.5 * (v + (v * v + round * round).sqrt()) }

impl<'a> Solver<'a> {
    fn new(c: &'a Circuit, nets: &'a Nets, state: &State) -> Solver<'a> {
        // Voltages are counted from ground, or from the first supply's − when there is none.
        let zero = nets.list.iter().position(|n| n.ground).or_else(|| c.parts.iter().position(|p| matches!(p.kind.kind.as_str(), "supply" | "signal")).map(|p| nets.of[p][1])).unwrap_or(0);
        let mut size = 1;
        let node: Vec<usize> = (0..nets.list.len()).map(|i| if i == zero { 0 } else { size += 1; size - 1 }).collect();
        let mut s = Solver { c, nets, node, size, pieces: vec![], held: vec![], held_of: vec![], timers: vec![], x: vec![], matrix: vec![], right: vec![], at: state.at, past_steps: [0.0; 2], known: 0, steps: 0, leak: LEAK };
        for i in 0..c.parts.len() { s.add(i, state); }
        s.held_of = vec![NONE; s.pieces.len()];
        for (h, held) in s.held.iter().enumerate() { s.held_of[held.piece] = h; }
        s.x = vec![0.0; s.size];
        for (i, net) in nets.list.iter().enumerate() { if s.node[i] > 0 { s.x[s.node[i]] = state.volts.get(&net.name).copied().unwrap_or(0.0); } }
        for h in &s.held { if let [a, 0] = s.pieces[h.piece].nodes[..] && a >= nets.list.len() { s.x[a] = h.now; } }
        s.matrix = vec![0.0; s.size * s.size];
        s.right = vec![0.0; s.size];
        s
    }

    fn add(&mut self, i: usize, state: &State) {
        let p = &self.c.parts[i];
        let n: Vec<usize> = self.nets.of[i].iter().map(|k| self.node[*k]).collect();
        let value = p.number("value");
        let mut put = |a: usize, b: usize, what: What| { self.pieces.push(Piece { part: i, nodes: vec![n[a], n[b]], pins: vec![a, b], what }); };
        let lit = |c: &str| match c { "red" => 1.85, "orange" | "yellow" => 2.05, _ => 3.2 };
        let small = Junction { amps: 2.52e-9, knee: 1.752 * VT };
        match p.kind.kind.as_str() {
            "supply" => put(0, 1, What::Source(Source { volts: value, wave: Wave::Steady, hz: 0.0, middle: 0.0 })),
            "signal" => put(0, 1, What::Source(Source { volts: value, hz: p.number("hz"), middle: p.number("offset"), wave: match p.word("shape") { "square" => Wave::Square, "triangle" => Wave::Triangle, _ => Wave::Sine } })),
            "resistor" => put(0, 1, What::Resist(series(value))),
            "fuse" => put(0, 1, What::Resist(series(0.02 / value.max(0.02)))),
            "lamp" => put(0, 1, What::Resist(p.number("watts") / (value * value))),
            "buzzer" => put(0, 1, What::Resist(0.02 / value)),
            "light-sensor" => put(0, 1, What::Resist(series(value * 10f64.powf(2.0 * (0.5 - p.number("light")))))),
            "temperature-sensor" => put(0, 1, What::Resist(series(value * (3950.0 * (1.0 / (p.number("temperature") + 273.15) - 1.0 / 298.15)).exp()))),
            "switch" | "button" => put(0, 1, What::Resist(if p.on() { CLOSED } else { OPEN })),
            "pot" => { let (a, b) = (value * p.number("position"), value * (1.0 - p.number("position"))); put(0, 1, What::Resist(series(a.max(value * 1e-4)))); put(1, 2, What::Resist(series(b.max(value * 1e-4)))); }
            "capacitor" | "electrolytic" => put(0, 1, What::Store { farads: value }),
            "inductor" => put(0, 1, What::Coil { henries: value }),
            "diode" => put(0, 1, What::Diode { forward: small, back: None, last: 0.0 }),
            // 5 mA back at the voltage it is made for.
            "zener" => put(0, 1, What::Diode { forward: small, back: Some((value, Junction { amps: 5e-3, knee: 0.03 })), last: 0.0 }),
            // The color's voltage at 20 mA.
            "led" => { let knee = 2.0 * VT; put(0, 1, What::Diode { forward: Junction { amps: 0.02 * (-lit(p.word("color")) / knee).exp(), knee }, back: None, last: 0.0 }); }
            "npn" | "pnp" => { let npn = p.kind.kind == "npn"; let (b, col, e) = if npn { (0, 1, 2) } else { (0, 2, 1) }; self.pieces.push(Piece { part: i, nodes: vec![n[b], n[col], n[e]], pins: vec![b, col, e], what: What::Bipolar { way: if npn { 1.0 } else { -1.0 }, j: Junction { amps: 1e-14, knee: VT }, gain: p.number("gain"), last: [0.0; 2] } });
                // What its junctions hold, small as it is: without it a circuit that flips would have to do so in no time.
                self.stray(i, n[b], n[e], b, e, 2e-11); self.stray(i, n[b], n[col], b, col, 4e-12);
            }
            "nmos" | "pmos" => {
                let nmos = p.kind.kind == "nmos"; let (g, d, s) = if nmos { (0, 1, 2) } else { (0, 2, 1) };
                // The diode every power MOSFET has inside.
                if nmos { put(s, d, What::Diode { forward: small, back: None, last: 0.0 }); } else { put(d, s, What::Diode { forward: small, back: None, last: 0.0 }); }
                self.pieces.push(Piece { part: i, nodes: vec![n[g], n[d], n[s]], pins: vec![g, d, s], what: What::Mos { way: if nmos { 1.0 } else { -1.0 }, opens: p.number("threshold"), k: 0.5, last: [0.0; 2] } });
                self.stray(i, n[g], n[s], g, s, 1e-10); self.stray(i, n[g], n[d], g, d, 1e-11);
            }
            "timer" => {
                // GND 0, TRG 1, OUT 2, RST 3, CTL 4, THR 5, DIS 6, VCC 7. Three equal resistors hold CTL at two thirds.
                put(7, 4, What::Resist(1e-5)); put(4, 0, What::Resist(0.5e-5));
                let timer = self.timers.len();
                for (a, b, what) in [(7, 2, What::TimerOut { timer, high: true }), (2, 0, What::TimerOut { timer, high: false }), (6, 0, What::Discharge { timer })] { self.pieces.push(Piece { part: i, nodes: vec![n[a], n[b]], pins: vec![a, b], what }); }
                self.timers.push(Timer { part: i, on: state.on.get(&p.id).copied().unwrap_or(false), nodes: [n[0], n[1], n[3], n[4], n[5], n[7]] });
            }
            // What it takes for itself, and the resistors it measures its output with.
            "regulator" => { put(0, 1, What::Resist(1e-5)); put(2, 1, What::Resist(1e-5)); self.pieces.push(Piece { part: i, nodes: vec![n[0], n[1], n[2]], pins: vec![0, 1, 2], what: What::Smooth(Smooth::Regulator(value)) }); }
            "opamp" => {
                put(2, 3, What::Resist(1e-4));
                let inner = self.inner(i, p.id.as_str(), state, 1e-3 / (std::f64::consts::TAU * 1e6));
                // A gain of 100,000 at rest.
                self.pieces.push(Piece { part: i, nodes: vec![inner, 0], pins: vec![NONE, NONE], what: What::Resist(1e-8) });
                self.pieces.push(Piece { part: i, nodes: vec![n[0], n[1], n[2], n[3], n[4], inner], pins: vec![0, 1, 2, 3, 4, NONE], what: What::Smooth(Smooth::OpAmp) });
            }
            "not" | "and" | "or" | "nand" | "nor" | "xor" => {
                let gate = match p.kind.kind.as_str() { "not" => Gate::Not, "and" => Gate::And, "or" => Gate::Or, "nand" => Gate::Nand, "nor" => Gate::Nor, _ => Gate::Xor };
                // Its delay: a tenth of a microsecond.
                let inner = self.inner(i, p.id.as_str(), state, 1e-10);
                let (a, b, y) = if gate == Gate::Not { (0, 0, 1) } else { (0, 1, 2) };
                self.pieces.push(Piece { part: i, nodes: vec![n[a], n[b], inner], pins: vec![a, b, NONE], what: What::Smooth(Smooth::Gate(gate, value)) });
                self.pieces.push(Piece { part: i, nodes: vec![inner, n[y]], pins: vec![NONE, y], what: What::Smooth(Smooth::Gate(Gate::Not, 0.0)) });
            }
            _ => {}
        }
        // What the pieces just added hold.
        for k in 0..self.pieces.len() {
            let piece = &self.pieces[k];
            if piece.part != i || self.held.iter().any(|h| h.piece == k) { continue; }
            let coil = match piece.what { What::Store { .. } => false, What::Coil { .. } => true, _ => continue };
            // A part's stray ones by their pins: "Q1:0-2".
            let key = if matches!(p.kind.kind.as_str(), "capacitor" | "electrolytic" | "inductor") { p.id.clone() } else { format!("{}:{}-{}", p.id, piece.pins[0], piece.pins[1]) };
            let now = state.held.get(&key).copied().unwrap_or(0.0);
            self.held.push(Held { piece: k, key, now, past: [now, 0.0, 0.0], scale: now.abs(), coil });
        }
    }

    fn stray(&mut self, part: usize, a: usize, b: usize, pin_a: usize, pin_b: usize, farads: f64) { self.pieces.push(Piece { part, nodes: vec![a, b], pins: vec![pin_a, pin_b], what: What::Store { farads } }); }

    /// A node inside a part with a small capacitor on it, which is what makes the part take time.
    fn inner(&mut self, part: usize, id: &str, state: &State, farads: f64) -> usize {
        let node = self.size;
        self.size += 1;
        let now = state.held.get(id).copied().unwrap_or(0.0);
        self.held.push(Held { piece: self.pieces.len(), key: id.to_owned(), now, past: [now, 0.0, 0.0], scale: now.abs(), coil: false });
        self.pieces.push(Piece { part, nodes: vec![node, 0], pins: vec![NONE, NONE], what: What::Store { farads } });
        node
    }

    /// Gear's formula for a step of `h`: how fast something changes is `a · now + b · before + c · before that`.
    fn gear(&self, h: f64) -> [f64; 3] {
        if self.known < 2 { return [1.0 / h, -1.0 / h, 0.0]; }
        let r = h / self.past_steps[0];
        [(1.0 + 2.0 * r) / ((1.0 + r) * h), -(1.0 + r) / h, r * r / ((1.0 + r) * h)]
    }

    fn volt(&self, x: &[f64], p: &Piece, i: usize) -> f64 { x[p.nodes[i]] }

    /// What the parts with rounded corners let through, out of each of their nodes, at voltages `v`.
    fn smooth(s: Smooth, v: &[f64]) -> [f64; 6] {
        let mut out = [0.0; 6];
        match s {
            Smooth::Regulator(gives) => {
                let (input, given) = (v[0] - v[1], v[2] - v[1]);
                // What it can reach: a volt under what comes in.
                let reach = gives - above(gives - (input - 1.0), 0.02);
                let amps = 20.0 * above(reach - given, 1e-4);
                out[0] = amps; out[2] = -amps;
            }
            Smooth::OpAmp => {
                let (inner, given) = (v[5], v[4]);
                out[5] = -1.6e-4 * ((v[0] - v[1]) / 0.16).tanh();
                // Held a little inside its supplies.
                out[5] += 0.02 * above(inner - (v[2] - 0.02), 1e-3) - 0.02 * above((v[3] + 0.02) - inner, 1e-3);
                // 50 ohms, and no more than about 30 mA; from V+ or into V−.
                let amps = 0.03 * ((inner - given) / 50.0 / 0.03).tanh();
                out[4] = -amps;
                let push = above(amps, 1e-6);
                out[2] = push; out[3] = amps - push;
            }
            Smooth::Gate(Gate::Not, 0.0) => { let amps = 0.025 * ((v[0] - v[1]) / 40.0 / 0.025).tanh(); out[1] = -amps; }
            Smooth::Gate(gate, volts) => {
                let on = |v: f64| smooth_step((v - 0.5 * volts) * 12.0 / volts);
                let (a, b) = (on(v[0]), on(v[1]));
                let y = match gate { Gate::Not => 1.0 - a, Gate::And => a * b, Gate::Nand => 1.0 - a * b, Gate::Or => a + b - a * b, Gate::Nor => (1.0 - a) * (1.0 - b), Gate::Xor => a + b - 2.0 * a * b };
                out[2] = (v[2] - y * volts) * 1e-3;
            }
        }
        out
    }

    fn collector(way: f64, vgs: f64, vds: f64, opens: f64, k: f64) -> [f64; 3] {
        let _ = way;
        // Amps, and what they gain by a volt on the gate and by one across: square law, turned round when it runs backwards.
        let forward = |vgs: f64, vds: f64| { let over = vgs - opens; if over <= 0.0 { [0.0; 3] } else if vds < over { [k * (over - vds / 2.0) * vds, k * vds, k * (over - vds)] } else { [k / 2.0 * over * over, k * over, 0.0] } };
        if vds >= 0.0 { forward(vgs, vds) } else { let [i, gm, gds] = forward(vgs - vds, -vds); [-i, -gm, gm + gds] }
    }

    /// Fill in the sums for one round of Newton's method at `t`; says whether every part was taken at its true voltages.
    fn fill(&mut self, x: &[f64], t: f64, gear: [f64; 3], strength: f64) -> bool {
        let n = self.size;
        self.matrix.fill(0.0);
        self.right.fill(0.0);
        let mut settled = true;
        let (m, right) = (&mut self.matrix, &mut self.right);
        for i in 1..n { m[i * n + i] += self.leak; }
        // `g` between a and b, and a current driven from a to b.
        fn join(m: &mut [f64], n: usize, a: usize, b: usize, g: f64) { m[a * n + a] += g; m[b * n + b] += g; m[a * n + b] -= g; m[b * n + a] -= g; }
        fn steer(m: &mut [f64], n: usize, a: usize, b: usize, c: usize, d: usize, g: f64) { m[a * n + c] += g; m[a * n + d] -= g; m[b * n + c] -= g; m[b * n + d] += g; }
        fn drive(r: &mut [f64], a: usize, b: usize, i: f64) { r[a] -= i; r[b] += i; }
        for (k, p) in self.pieces.iter_mut().enumerate() {
            let (a, b) = (p.nodes[0], p.nodes[1]);
            match &mut p.what {
                What::Resist(g) => join(m, n, a, b, *g),
                What::Store { farads } => { let h = &self.held[self.held_of[k]]; join(m, n, a, b, *farads * gear[0]); drive(right, a, b, *farads * (gear[1] * h.past[0] + gear[2] * h.past[1])); }
                What::Coil { henries } => { let h = &self.held[self.held_of[k]]; join(m, n, a, b, 1.0 / (*henries * gear[0])); drive(right, a, b, -(gear[1] * h.past[0] + gear[2] * h.past[1]) / gear[0]); }
                What::Source(s) => { let g = 1.0 / SUPPLY_OHMS; join(m, n, a, b, g); drive(right, a, b, -g * s.at(t) * strength); }
                What::Diode { forward, back, last } => {
                    let v = x[a] - x[b];
                    let (mut at, mut held) = forward.hold(v, *last);
                    if let Some((volts, j)) = back { let (r, h) = j.hold(-(v + *volts), -(*last + *volts)); if h { at = -r - *volts; held = true; } }
                    settled &= !held || (at - v).abs() < 1e-6;
                    *last = at;
                    let (mut i, mut g) = forward.at(at);
                    if let Some((volts, j)) = back { let (r, rg) = j.at(-(at + *volts)); i -= r + j.amps; g += rg; }
                    join(m, n, a, b, g); drive(right, a, b, i - g * at);
                }
                What::Bipolar { way, j, gain, last } => {
                    let (base, col, e) = (a, b, p.nodes[2]);
                    let mut at = [0.0; 2];
                    for (q, to) in [e, col].into_iter().enumerate() {
                        let v = *way * (x[base] - x[to]);
                        let (h, held) = j.hold(v, last[q]);
                        settled &= !held || (h - v).abs() < 1e-6;
                        at[q] = h; last[q] = h;
                    }
                    let ((ie, ge), (ic, gc)) = (j.at(at[0]), j.at(at[1]));
                    // Base to emitter and base to collector, and the current steered from collector to emitter.
                    let back = 2.0;
                    join(m, n, base, e, ge / *gain); drive(right, base, e, *way * (ie / *gain - ge / *gain * at[0]));
                    join(m, n, base, col, gc / back); drive(right, base, col, *way * (ic / back - gc / back * at[1]));
                    steer(m, n, col, e, base, e, ge); steer(m, n, col, e, base, col, -gc);
                    drive(right, col, e, *way * (ie - ic - ge * at[0] + gc * at[1]));
                }
                What::Mos { way, opens, k, last } => {
                    let (g, d, s) = (a, b, p.nodes[2]);
                    let mut at = [*way * (x[g] - x[s]), *way * (x[d] - x[s])];
                    for (v, was) in at.iter_mut().zip(last.iter_mut()) { let to = v.clamp(*was - 2.0, *was + 2.0); settled &= (to - *v).abs() < 1e-6; *v = to; *was = to; }
                    let [i, gm, gds] = Self::collector(*way, at[0], at[1], *opens, *k);
                    steer(m, n, d, s, g, s, gm); steer(m, n, d, s, d, s, gds);
                    drive(right, d, s, *way * (i - gm * at[0] - gds * at[1]));
                }
                What::TimerOut { timer, high } => {
                    let q = &self.timers[*timer];
                    let supply = (x[q.nodes[5]] - x[q.nodes[0]]).max(1.0);
                    // As a TLC555: 200 ohms up and 26 down at 5 V, stronger on a higher supply.
                    let ohms = if *high { 40.0 + 800.0 / supply } else { 6.0 + 100.0 / supply };
                    join(m, n, a, b, if q.on == *high { 1.0 / ohms } else { OPEN });
                }
                What::Discharge { timer } => join(m, n, a, b, if self.timers[*timer].on { OPEN } else { 1.0 / 6.0 }),
                What::Smooth(kind) => {
                    let mut v = [0.0; 6];
                    for (q, node) in p.nodes.iter().enumerate() { v[q] = x[*node]; }
                    let used = p.nodes.len();
                    let here = Self::smooth(*kind, &v[..used]);
                    let mut rest = here;
                    for (q, node) in p.nodes.iter().enumerate() {
                        let by = 1e-6;
                        let was = v[q];
                        v[q] = was + by; let up = Self::smooth(*kind, &v[..used]);
                        v[q] = was - by; let down = Self::smooth(*kind, &v[..used]);
                        v[q] = was;
                        for (r, row) in p.nodes.iter().enumerate() { let g = (up[r] - down[r]) / (2.0 * by); m[row * n + node] += g; rest[r] -= g * was; }
                    }
                    for (r, row) in p.nodes.iter().enumerate() { right[*row] -= rest[r]; }
                }
            }
        }
        settled
    }

    /// Solve the sums, ground left out. False when they have no answer.
    fn eliminate(&mut self) -> bool {
        let n = self.size;
        let m = &mut self.matrix;
        for i in 1..n {
            let best = (i..n).max_by(|a, b| m[a * n + i].abs().total_cmp(&m[b * n + i].abs())).unwrap_or(i);
            let top = m[best * n + i];
            if top.abs() < 1e-30 || !top.is_finite() { return false; }
            if best != i { for k in i..n { m.swap(best * n + k, i * n + k); } self.right.swap(best, i); }
            let (above, below) = m.split_at_mut((i + 1) * n);
            let row = &above[i * n..];
            for (r, line) in below.chunks_exact_mut(n).enumerate() {
                if line[i] == 0.0 { continue; }
                let f = line[i] / top;
                for k in i + 1..n { line[k] -= f * row[k]; }
                self.right[i + 1 + r] -= f * self.right[i];
            }
        }
        for i in (1..n).rev() {
            let sum: f64 = (i + 1..n).map(|k| m[i * n + k] * self.right[k]).sum();
            self.right[i] = (self.right[i] - sum) / m[i * n + i];
        }
        self.right[0] = 0.0;
        self.right.iter().all(|v| v.is_finite())
    }

    /// The voltages at `t`, a step of Gear's formula on. None when they were not found.
    fn settle(&mut self, t: f64, gear: [f64; 3], strength: f64) -> Option<Vec<f64>> {
        let mut x = self.x.clone();
        for round in 0..80 {
            let settled = self.fill(&x, t, gear, strength);
            if !self.eliminate() { return None; }
            let mut far = 0f64;
            for (now, next) in x.iter_mut().zip(&self.right) { far = far.max((next - *now).abs() / (1.0 + next.abs())); *now = if round > 40 { 0.5 * (*now + next) } else { *next }; }
            if settled && far < 1e-7 { return Some(x); }
        }
        None
    }

    /// Where the voltages are hard to find: from an easier circuit to this one, bit by bit. First with every wire leaking
    /// to ground less and less, then with the supplies turned up.
    fn coax(&mut self, t: f64, gear: [f64; 3]) -> Option<Vec<f64>> {
        let was = self.x.clone();
        let mut found = None;
        for part in 0..=20 {
            self.leak = if part == 20 { LEAK } else { 0.1 * 10f64.powf(-0.45 * f64::from(part)) };
            found = self.settle(t, gear, 1.0);
            match &found { Some(x) => self.x.clone_from(x), None => break }
        }
        self.leak = LEAK;
        if found.is_none() {
            self.x.fill(0.0);
            for part in 1..=40 { found = self.settle(t, gear, f64::from(part) / 40.0); match &found { Some(x) => self.x.clone_from(x), None => break } }
        }
        self.x = was;
        found
    }

    /// What each capacitor and coil holds at voltages `x`.
    fn holds(&self, x: &[f64], gear: [f64; 3]) -> Vec<f64> {
        self.held.iter().map(|h| {
            let p = &self.pieces[h.piece];
            let v = self.volt(x, p, 0) - self.volt(x, p, 1);
            if let What::Coil { henries } = p.what { (v / henries - gear[1] * h.past[0] - gear[2] * h.past[1]) / gear[0] } else { v }
        }).collect()
    }

    /// How far off this step is, as a part of what is allowed: from how what is held turned over the last steps.
    fn off(&self, now: &[f64], h: f64) -> f64 {
        let [h1, h2] = self.past_steps;
        self.held.iter().zip(now).map(|(held, x)| {
            let [p1, p2, p3] = held.past;
            let first = (x - p1) / h;
            let second = (p1 - p2) / h1;
            let twice = (first - second) / (h + h1);
            let error = if self.known >= 3 {
                let thrice = (twice - ((second - (p2 - p3) / h2) / (h1 + h2))) / (h + h1 + h2);
                thrice * h * h * (h + h1) * (h + h1) / (2.0 * h + h1)
            } else { twice * h * h };
            error.abs() / (EXACT * held.scale.max(x.abs()) + if held.coil { 1e-9 } else { 1e-6 })
        }).fold(0.0, f64::max)
    }

    /// Which way a timer would go at voltages `x`, and how far past the turn it is, in volts.
    fn turn(q: &Timer, x: &[f64]) -> Option<(bool, f64)> {
        let [gnd, trg, rst, ctl, thr, _] = q.nodes.map(|n| x[n]);
        let half = gnd + (ctl - gnd) / 2.0;
        let (reset, low, high) = (gnd + 1.1 - rst, half - trg, thr - ctl);
        if reset > 0.0 { return q.on.then_some((false, reset)); }
        if low > 0.0 { return (!q.on).then_some((true, low)); }
        (high > 0.0 && q.on).then_some((false, high))
    }

    /// Go on to `end`, telling `see` of every step.
    fn go(&mut self, end: f64, longest: f64, most_steps: usize, mut see: impl FnMut(&Solver, f64, &[f64], &[f64])) -> Result<(), String> {
        let start = self.at;
        let mut h = FIRST_STEP.min((end - start) / 10.0);
        while self.at < end - (end - start) * 1e-12 {
            if self.steps >= most_steps { return Err("fast".to_owned()); }
            let corner = self.pieces.iter().map(|p| if let What::Source(s) = &p.what { s.corner(self.at) } else { f64::INFINITY }).fold(f64::INFINITY, f64::min);
            let wanted = h;
            // Stop just short of a corner, then start afresh just past it.
            let at_corner = corner <= h * 1.0001;
            h = h.min(longest).min(corner).min(end - self.at);
            let gear = self.gear(h);
            let t = self.at + h;
            // At a corner the wave is taken just before it, so the step ends on the near side.
            let look = if at_corner { t - corner.min(h) * 1e-6 } else { t };
            let mut found = self.settle(look, gear, 1.0);
            self.steps += 1;
            if found.is_none() && (self.known < 1 || h < 1e-12) { found = self.coax(look, gear); }
            let Some(x) = found else {
                h /= 8.0;
                if h < 1e-16 { return Err("lost".to_owned()); }
                continue;
            };
            let now = self.holds(&x, gear);
            let off = if self.known >= 2 { self.off(&now, h) } else { 0.0 };
            if off > 2.0 && h > 1e-13 { h *= (0.8 / off.cbrt()).clamp(0.1, 0.7); continue; }
            // A timer that turns does so where it reaches its level, not a step later.
            let turns: Vec<(usize, bool, f64)> = self.timers.iter().enumerate().filter_map(|(i, q)| Self::turn(q, &x).map(|(on, past)| (i, on, past))).collect();
            if h > 2e-9 && turns.iter().any(|(_, _, past)| *past > 1e-3) && self.known > 0 {
                let before = turns.iter().map(|(i, _, past)| { let q = &self.timers[*i]; let [gnd, trg, rst, ctl, thr, _] = q.nodes.map(|n| self.x[n]); let half = gnd + (ctl - gnd) / 2.0; let was = if q.on { (gnd + 1.1 - rst).max(thr - ctl) } else { half - trg }; (-was).max(0.0) / ((-was).max(0.0) + past) }).fold(1.0, f64::min);
                h = (h * (before * 1.0 + 2e-4)).clamp(1e-9, h * 0.9);
                continue;
            }
            see(self, t, &x, &now);
            for (held, x) in self.held.iter_mut().zip(&now) { held.past = [*x, held.past[0], held.past[1]]; held.now = *x; held.scale = held.scale.max(x.abs()); }
            self.x = x;
            self.at = t;
            self.past_steps = [h, self.past_steps[0]];
            self.known += 1;
            if !turns.is_empty() || at_corner {
                for (i, on, _) in turns { self.timers[i].on = on; }
                self.known = 0;
                h = FIRST_STEP.min(h);
            } else {
                h = if off > 0.0 { h * (0.8 / off.cbrt()).clamp(0.3, 2.0) } else { h * 2.0 };
                // A step cut short to land on something says nothing of how long the next may be.
                if wanted > h && off < 0.1 { h = wanted; }
            }
        }
        Ok(())
    }

    /// The current into each pin of each part, at voltages `x`.
    fn into_pins(&self, x: &[f64], now: &[f64], t: f64, gear_now: &dyn Fn(usize) -> f64) -> Vec<[f64; 8]> {
        let mut out = vec![[0.0; 8]; self.c.parts.len()];
        for (k, p) in self.pieces.iter().enumerate() {
            let mut put = |pin: usize, i: f64| if pin < 8 { out[p.part][pin] += i; };
            let v = |i: usize| x[p.nodes[i]];
            let two = match &p.what {
                What::Resist(g) => g * (v(0) - v(1)),
                What::Store { farads } => farads * gear_now(self.held_of[k]),
                What::Coil { .. } => now[self.held_of[k]],
                What::Source(s) => (v(0) - v(1) - s.at(t)) / SUPPLY_OHMS,
                What::Diode { forward, back, .. } => { let u = v(0) - v(1); forward.at(u).0 - back.map_or(0.0, |(volts, j)| j.at(-(u + volts)).0 + j.amps) }
                What::Bipolar { way, j, gain, .. } => {
                    let (ie, ic) = (j.at(way * (v(0) - v(2))).0, j.at(way * (v(0) - v(1))).0);
                    let (base, col) = (ie / gain + ic / 2.0, ie - ic - ic / 2.0);
                    put(p.pins[0], way * base); put(p.pins[1], way * col); put(p.pins[2], -way * (base + col));
                    continue;
                }
                What::Mos { way, opens, k, .. } => { let i = way * Self::collector(*way, way * (v(0) - v(2)), way * (v(1) - v(2)), *opens, *k)[0]; put(p.pins[1], i); put(p.pins[2], -i); continue; }
                What::TimerOut { timer, high } => { let q = &self.timers[*timer]; let supply = (x[q.nodes[5]] - x[q.nodes[0]]).max(1.0); (v(0) - v(1)) * if q.on == *high { 1.0 / if *high { 40.0 + 800.0 / supply } else { 6.0 + 100.0 / supply } } else { OPEN } }
                What::Discharge { timer } => (v(0) - v(1)) * if self.timers[*timer].on { OPEN } else { 1.0 / 6.0 },
                What::Smooth(s) => { let all: Vec<f64> = (0..p.nodes.len()).map(v).collect(); let i = Self::smooth(*s, &all); for (q, pin) in p.pins.iter().enumerate() { put(*pin, i[q]); } continue; }
            };
            put(p.pins[0], two); put(p.pins[1], -two);
        }
        out
    }

    fn state(&self) -> State {
        State {
            at: self.at,
            held: self.held.iter().map(|h| (h.key.clone(), h.now)).collect(),
            on: self.timers.iter().map(|q| (self.c.parts[q.part].id.clone(), q.on)).collect(),
            volts: self.nets.list.iter().enumerate().map(|(i, n)| (n.name.clone(), self.x[self.node[i]])).collect(),
        }
    }
}

/// The current that says most of a part: through a transistor, out of a supply or an output, else into its first leg.
fn telling(kind: &str, into: &[f64; 8]) -> f64 {
    match kind { "supply" | "signal" => -into[0], "npn" | "nmos" => into[1], "pnp" => -into[2], "pmos" => into[1], "timer" => -into[2], "opamp" => -into[4], "regulator" => -into[2], "not" => -into[1], "and" | "or" | "nand" | "nor" | "xor" => -into[2], _ => into[0] }
}

/// How a net goes up and down: where it crosses the middle, with a little room so that noise does not count.
#[derive(Clone, Copy, Default)]
struct Ups { high: bool, last: Option<f64>, period: Option<f64>, on: Option<f64>, was: f64, at: f64 }
impl Ups {
    fn see(&mut self, t: f64, v: f64, least: f64, most: f64) {
        let room = 0.1 * (most - least);
        let middle = 0.5 * (least + most);
        if room > 1e-3 {
            let cross = || if (v - self.was).abs() > 1e-15 { self.at + (t - self.at) * ((middle - self.was) / (v - self.was)).clamp(0.0, 1.0) } else { t };
            if !self.high && v > middle + room { let c = cross(); if let Some(l) = self.last { self.period = Some(c - l); } self.last = Some(c); self.high = true; }
            else if self.high && v < middle - room { if let Some(l) = self.last { self.on = Some(cross() - l); } self.high = false; }
        }
        self.was = v; self.at = t;
    }
}

/// The steps a run may take when nobody is waiting: a few seconds of ours for a circuit of usual size.
pub const PATIENT: usize = 100_000;

/// Go on from `state` for `seconds`, with `samples` evenly spaced ones to show, in at most `most_steps`. What cannot be worked out is said in
/// words a person can act on.
pub fn run(c: &Circuit, nets: &Nets, state: &State, seconds: f64, samples: usize, most_steps: usize) -> Result<Run, String> {
    if !(seconds > 0.0 && seconds.is_finite()) { return Err("Say how long to run it, in seconds.".to_owned()); }
    let samples = samples.clamp(1, 20_000);
    let mut s = Solver::new(c, nets, state);
    if s.size > 400 { return Err("This circuit is too large to try: more than 400 wires.".to_owned()); }
    let (start, every) = (s.at, seconds / samples as f64);
    let mut run = Run { volts: vec![Vec::with_capacity(samples); nets.list.len()], amps: vec![Vec::with_capacity(samples); c.parts.len()], ..Run::default() };
    let mut swing = vec![(f64::INFINITY, f64::NEG_INFINITY, 0.0); nets.list.len()];
    let mut load = vec![Load { least_volts: f64::INFINITY, ..Load::default() }; c.parts.len()];
    let mut ups = vec![Ups::default(); nets.list.len()];
    let mut before: Option<(Vec<f64>, Vec<[f64; 8]>)> = None;
    let kinds: Vec<&str> = c.parts.iter().map(|p| p.kind.kind.as_str()).collect();
    let went = s.go(start + seconds, seconds.min(every * 2.0), most_steps, |s, t, x, now| {
        let h = t - s.at;
        let gear = s.gear(h);
        let into = s.into_pins(x, now, t, &|i| gear[0] * now[i] + gear[1] * s.held[i].past[0] + gear[2] * s.held[i].past[1]);
        let v: Vec<f64> = (0..nets.list.len()).map(|i| x[s.node[i]]).collect();
        let (v0, i0) = before.take().unwrap_or_else(|| (v.clone(), into.clone()));
        while run.times.len() < samples && start + every * (run.times.len() + 1) as f64 <= t + every * 1e-9 {
            let at = start + every * (run.times.len() + 1) as f64;
            let part = ((at - s.at) / h).clamp(0.0, 1.0);
            for (i, line) in run.volts.iter_mut().enumerate() { line.push(v0[i] + (v[i] - v0[i]) * part); }
            for (i, line) in run.amps.iter_mut().enumerate() { let (a, b) = (telling(kinds[i], &i0[i]), telling(kinds[i], &into[i])); line.push(a + (b - a) * part); }
            run.times.push(at);
        }
        for (i, (least, most, sum)) in swing.iter_mut().enumerate() { *least = least.min(v[i]); *most = most.max(v[i]); *sum += 0.5 * (v[i] + v0[i]) * h; ups[i].see(t, v[i], *least, *most); }
        for (i, l) in load.iter_mut().enumerate() {
            let watts = |v: &[f64], into: &[f64; 8]| -> f64 { nets.of[i].iter().enumerate().take(8).map(|(q, net)| v[*net] * into[q]).sum() };
            l.watts += 0.5 * (watts(&v, &into[i]) + watts(&v0, &i0[i])) * h;
            let a = telling(kinds[i], &into[i]);
            l.mean_amps += 0.5 * (a + telling(kinds[i], &i0[i])) * h;
            if a.abs() > l.most_amps.abs() { l.most_amps = a; }
            if nets.of[i].len() == 2 { l.least_volts = l.least_volts.min(v[nets.of[i][0]] - v[nets.of[i][1]]); }
        }
        before = Some((v, into));
    });
    if let Err(why) = went {
        return Err(if why == "fast" { "This circuit changes too fast to show at this speed: slow it down.".to_owned() } else { "The voltages of this circuit could not be worked out. Look for a part joined the wrong way round, or two supplies joined together.".to_owned() });
    }
    while run.times.len() < samples { // Rounding at the very end.
        let (v, i) = before.as_ref().expect("a run has a step");
        for (line, v) in run.volts.iter_mut().zip(v) { line.push(*v); }
        for (k, line) in run.amps.iter_mut().enumerate() { line.push(telling(kinds[k], &i[k])); }
        run.times.push(start + every * (run.times.len() + 1) as f64);
    }
    for l in &mut load { l.watts /= seconds; l.mean_amps /= seconds; }
    run.swing = swing.into_iter().zip(&ups).map(|((least, most, sum), u)| Swing { least, most, mean: sum / seconds, period: u.period, on: u.on }).collect();
    run.warnings = c.parts.iter().zip(&load).filter_map(|(p, l)| strain(p, l)).collect();
    run.load = load;
    run.state = s.state();
    run.steps = s.steps;
    Ok(run)
}

pub fn amps_words(a: f64) -> String { let b = a.abs(); if b >= 1.0 { format!("{} A", round(b)) } else if b >= 1e-3 { format!("{} mA", round(b * 1e3)) } else { format!("{} µA", round(b * 1e6)) } }
pub fn watts_words(w: f64) -> String { let b = w.abs(); if b >= 1.0 { format!("{} W", round(b)) } else { format!("{} mW", round(b * 1e3)) } }
fn round(v: f64) -> f64 { if v == 0.0 { return 0.0; } let k = 10f64.powi(1 - v.abs().log10().floor() as i32); if k >= 1.0 { (v * k).round() / k } else { v.round() } }

/// What would not last: more than the part, or the usual one of its kind, can take.
fn strain(p: &crate::Part, l: &Load) -> Option<Problem> {
    let called = p.called();
    // Over the whole stretch: what rushes into an empty capacitor for a moment harms nothing.
    let amps = l.mean_amps.abs();
    let hot = |most: f64| (l.watts > most).then(|| format!("{called} gets too hot: {}, and it can take {}.", watts_words(l.watts), watts_words(most)));
    let says = match p.kind.kind.as_str() {
        "supply" if amps > 5.0 => Some(format!("{called} is as good as shorted: {} runs out of it.", amps_words(amps))),
        "resistor" => hot(p.number("watts")),
        "pot" => hot(0.25),
        "led" if l.mean_amps > 0.03 => Some(format!("{called} would burn out: {} runs through it, and it can take about 30 mA. Put a larger resistor in line.", amps_words(l.mean_amps))),
        "led" if l.least_volts < -5.0 => Some(format!("{called} has {} V across it the wrong way, and it can take about 5.", round(-l.least_volts))),
        "fuse" if amps > p.number("value") => Some(format!("{called} would blow: {} runs through it.", amps_words(amps))),
        "electrolytic" if l.least_volts < -0.5 => Some(format!("{called} is the wrong way round: its + leg is {} V below its −.", round(-l.least_volts))),
        "lamp" => hot(p.number("watts") * 1.5),
        "buzzer" if l.watts > 0.02 * p.number("value") * 1.7 => Some(format!("{called} gets more than it is made for.")),
        "diode" | "zener" => hot(0.5),
        "npn" | "pnp" => hot(0.6),
        "nmos" | "pmos" => hot(2.0),
        "timer" | "opamp" => hot(0.6),
        "regulator" if amps > 1.5 => Some(format!("{called} has to give {}, and it can give 1.5 A.", amps_words(amps))),
        "regulator" => hot(1.5),
        _ => None,
    }?;
    Some(Problem::note(Some(&p.id), says))
}

/// How long one turn of the slowest thing that goes round takes, looking no longer than ten seconds of it or a moment of
/// ours: what the window sets its speed by. None when nothing goes round.
pub fn pace(c: &Circuit, nets: &Nets) -> Option<f64> {
    let slowest = c.parts.iter().filter(|p| p.kind.kind == "signal").map(|p| 1.0 / p.number("hz")).fold(None, |a: Option<f64>, b| Some(a.map_or(b, |a| a.max(b))));
    if slowest.is_some() { return slowest; }
    let mut s = Solver::new(c, nets, &State::default());
    if s.size > 400 { return None; }
    let mut seen = vec![(f64::INFINITY, f64::NEG_INFINITY, Ups::default(), 0u32); nets.list.len()];
    // By stretches ten times as long each: a fast circuit is known by the first of them, and the slow end costs little.
    for end in [1e-4, 1e-3, 1e-2, 0.1, 1.0, 10.0] {
        let went = s.go(end, end / 50.0, 40_000, |s, t, x, _| for (i, (least, most, ups, turns)) in seen.iter_mut().enumerate() {
            let v = x[s.node[i]];
            *least = least.min(v); *most = most.max(v);
            let was = ups.last;
            ups.see(t, v, *least, *most);
            if ups.last != was { *turns += 1; }
        });
        let period = seen.iter().filter(|(_, _, _, turns)| *turns >= 4).filter_map(|(_, _, u, _)| u.period).fold(None, |a: Option<f64>, b| Some(a.map_or(b, |a| a.max(b))));
        if period.is_some() || went.is_err() { return period; }
    }
    None
}

/// The run's voltages and currents as the window takes them.
impl Run {
    pub fn json(&self, c: &Circuit, nets: &Nets) -> Value {
        // Five figures are more than a screen shows.
        let short = |v: &f64| if v.abs() < 1e-12 { json!(0) } else { let k = 10f64.powi(4 - v.abs().log10().floor() as i32); json!((v * k).round() / k) };
        let line = |l: &Vec<f64>| Value::Array(l.iter().map(short).collect());
        let amps: Map<String, Value> = c.parts.iter().zip(&self.amps).filter(|(p, _)| !matches!(p.kind.kind.as_str(), "ground" | "label" | "chip" | "connector")).map(|(p, l)| (p.id.clone(), line(l))).collect();
        json!({
            "from": self.times.first(), "to": self.times.last(), "samples": self.times.len(),
            "volts": nets.list.iter().zip(&self.volts).map(|(_, l)| line(l)).collect::<Vec<_>>(), "amps": amps,
            "warnings": self.warnings.iter().map(Problem::json).collect::<Vec<_>>(), "state": self.state.json(),
        })
    }
}
impl Problem { pub fn json(&self) -> Value { json!({ "part": self.part, "wire": self.wire, "joint": self.joint, "says": self.says, "stops": self.stops }) } }
