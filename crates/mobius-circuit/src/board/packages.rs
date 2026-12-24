//! What each part looks like on a board: the package it is bought in, with its pads where they really are, in
//! millimeters round the part's middle, x to the right and y down. The sizes are the usual ones of each package
//! (IPC-7351 for flat parts, the makers' drawings for the rest).
use crate::Part;

pub type P = [f64; 2];

/// What a pad is joined to.
#[derive(Clone, Debug, PartialEq)]
pub enum To { /** A pin of the circuit's part, by its place in the list. */ Pin(usize), /** A gate's supply, which the drawing leaves out. */ Power, Ground, Nothing }

#[derive(Clone, Debug)]
pub struct Pad { pub name: String, pub to: To, pub at: P, pub size: P, pub round: bool, /** The hole through it; 0 for a flat one. */ pub drill: f64 }

#[derive(Clone, Debug)]
pub struct Package {
    pub id: &'static str, /** What to ask for in a shop. */ pub words: String, pub flat: bool, pub pads: Vec<Pad>,
    /** The part itself: its corners. */ pub body: [P; 2],
    /** Where + is, or a light's or a diode's band (K), for the mark beside it. */ pub plus: Option<P>, pub band: Option<P>, /** The first pin of several has a dot. */ pub dot: bool, /** Round from above. */ pub round: bool,
}
impl Package {
    /// The room it takes, pads and all.
    pub fn room(&self) -> [P; 2] {
        self.pads.iter().fold(self.body, |[a, b], p| [[a[0].min(p.at[0] - p.size[0] / 2.0), a[1].min(p.at[1] - p.size[1] / 2.0)], [b[0].max(p.at[0] + p.size[0] / 2.0), b[1].max(p.at[1] + p.size[1] / 2.0)]])
    }
}

const TWO: [To; 2] = [To::Pin(0), To::Pin(1)];
fn half(w: f64, h: f64) -> [P; 2] { [[-w / 2.0, -h / 2.0], [w / 2.0, h / 2.0]] }
fn flat(name: impl ToString, to: To, x: f64, y: f64, w: f64, h: f64) -> Pad { Pad { name: name.to_string(), to, at: [x, y], size: [w, h], round: false, drill: 0.0 } }
fn leg(name: impl ToString, to: To, x: f64, y: f64, wide: f64, drill: f64) -> Pad { let name = name.to_string(); Pad { round: name != "1", name, to, at: [x, y], size: [wide, wide], drill } }
fn package(id: &'static str, words: impl Into<String>, body: [P; 2], pads: Vec<Pad>) -> Package {
    Package { id, words: words.into(), flat: pads.iter().all(|p| p.drill == 0.0), pads, body, plus: None, band: None, dot: false, round: false }
}
/// Two flat ends: a resistor, a capacitor, a light.
fn ends(id: &'static str, words: &str, body: P, x: f64, w: f64, h: f64) -> Package { package(id, words, half(body[0], body[1]), TWO.into_iter().enumerate().map(|(i, to)| flat(i + 1, to, if i == 0 { -x } else { x }, 0.0, w, h)).collect()) }
/// Two legs, `pitch` apart.
fn legs(id: &'static str, words: impl Into<String>, body: P, pitch: f64, wide: f64, drill: f64) -> Package { package(id, words, half(body[0], body[1]), TWO.into_iter().enumerate().map(|(i, to)| leg(i + 1, to, (i as f64 - 0.5) * pitch, 0.0, wide, drill)).collect()) }
/// One row of pins.
fn row(id: &'static str, words: impl Into<String>, to: Vec<To>, pitch: f64, wide: f64, drill: f64, deep: [f64; 2]) -> Package {
    let n = to.len() as f64;
    package(id, words, [[-n * pitch / 2.0, deep[0]], [n * pitch / 2.0, deep[1]]], to.into_iter().enumerate().map(|(i, to)| leg(i + 1, to, (i as f64 - (n - 1.0) / 2.0) * pitch, 0.0, wide, drill)).collect())
}
/// Pins down the left side and up the right, as on a chip.
fn sides(n: usize, x: f64, pitch: f64, to: &[To], mut pad: impl FnMut(usize, To, P) -> Pad) -> Vec<Pad> {
    let side = n.div_ceil(2);
    (0..side * 2).map(|i| {
        let y = (if i < side { i as f64 } else { (2 * side - 1 - i) as f64 } - (side as f64 - 1.0) / 2.0) * pitch;
        pad(i + 1, to.get(i).cloned().unwrap_or(To::Nothing), [if i < side { -x } else { x }, y])
    }).collect()
}
fn soic(to: &[To]) -> Package {
    let n = to.len().max(8).div_ceil(2) * 2;
    let (x, w, name) = if n > 16 { (4.65, 7.5, "wide ") } else { (2.475, 3.9, "") };
    let long = (n / 2) as f64 * 1.27 - 0.27 + 0.09;
    Package { dot: true, ..package("soic", format!("SOIC-{n} {name}").trim().to_owned(), half(w, long), sides(n, x, 1.27, to, |i, to, [x, y]| flat(i, to, x, y, 1.95, 0.6))) }
}
fn dip(to: &[To]) -> Package {
    let n = to.len().max(4).div_ceil(2) * 2;
    let x = if n > 28 { 7.62 } else { 3.81 };
    Package { dot: true, ..package("dip", format!("DIP-{n}"), half(x * 2.0 - 1.27, (n / 2) as f64 * 2.54 - 0.3), sides(n, x, 2.54, to, |i, to, [x, y]| leg(i, to, x, y, 1.6, 0.8))) }
}
fn sot23(to: [To; 3], words: &str) -> Package {
    let [a, b, c] = to;
    package("sot-23", words, half(1.3, 2.9), vec![flat(1, a, -0.9375, -0.95, 1.475, 0.6), flat(2, b, -0.9375, 0.95, 1.475, 0.6), flat(3, c, 0.9375, 0.0, 1.475, 0.6)])
}
fn terminal(to: Vec<To>) -> Package { let n = to.len(); row("terminal", format!("Screw terminal, {n} × 5.08 mm"), to, 5.08, 3.0, 1.5, [-4.0, 4.0]) }
fn header(to: Vec<To>) -> Package { let n = to.len(); row("header", format!("Pin header, 1 × {n}, 2.54 mm"), to, 2.54, 1.7, 1.0, [-1.27, 1.27]) }

/// Every package a kind of part can be had in, the flat ones first; empty for what is only on the drawing.
pub fn packages(p: &Part) -> Vec<Package> {
    let every = || (0..p.pins.len()).map(To::Pin).collect::<Vec<_>>();
    // By the names of the pins, in the order the package has them.
    let by = |names: &[&str]| names.iter().map(|n| p.pins.iter().position(|q| q.id == *n).map_or(To::Nothing, To::Pin)).collect::<Vec<_>>();
    let three = |names: [&str; 3]| -> [To; 3] { by(&names).try_into().expect("three names give three") };
    let small = |x: f64| [ends("0805", "0805 (2 × 1.25 mm)", [2.0, 1.25], x, 1.025, 1.4), ends("1206", "1206 (3.2 × 1.6 mm)", [3.2, 1.6], 1.4625, 1.125, 1.75)];
    match p.kind.kind.as_str() {
        "resistor" => {
            let big = p.number("watts") > 0.25;
            let mut list: Vec<Package> = small(0.9125).into_iter().filter(|_| !big).collect();
            list.push(if p.number("watts") > 0.5 { legs("axial", "With legs, 1 to 2 W, 15.24 mm apart", [12.0, 5.0], 15.24, 2.0, 1.0) } else { legs("axial", "With legs, 10.16 mm apart", [6.3, 2.5], 10.16, 1.6, 0.8) });
            list
        }
        "temperature-sensor" => { let mut l = small(0.9125).to_vec(); l.push(legs("radial", "With legs, 5 mm apart", [5.0, 2.5], 5.0, 1.6, 0.8)); l }
        "light-sensor" => vec![legs("ldr", "5 mm, legs 3.4 mm apart (GL5528)", [5.1, 4.3], 3.4, 1.6, 0.8)],
        "capacitor" => {
            let mut l = if p.number("value") <= 2.2e-5 { small(0.95).to_vec() } else { vec![] };
            l.push(legs("radial", "With legs, 5 mm apart", [5.0, 2.5], 5.0, 1.6, 0.8));
            l
        }
        "electrolytic" => {
            let uf = p.number("value") * 1e6;
            let mut l = vec![];
            if uf <= 100.0 { l.push(ends("can", "Flat can, 6.3 mm", [6.6, 6.6], 2.7, 3.5, 1.6)); }
            l.push(if uf <= 100.0 { legs("radial", "With legs, 6.3 mm across", [6.3, 6.3], 2.5, 1.6, 0.8) } else if uf <= 1000.0 { legs("radial", "With legs, 10 mm across", [10.0, 10.0], 5.0, 1.8, 0.9) } else { legs("radial", "With legs, 16 mm across", [16.0, 16.0], 7.5, 2.2, 1.1) });
            l.into_iter().map(|k| Package { plus: Some(k.pads[0].at), round: !k.flat, ..k }).collect()
        }
        "inductor" => vec![ends("1210", "1210 (3.2 × 2.5 mm)", [3.2, 2.5], 1.4625, 1.125, 2.65), legs("radial", "With legs, 5 mm apart", [8.0, 8.0], 5.0, 1.8, 0.9)],
        "fuse" => vec![ends("1206", "1206 (3.2 × 1.6 mm)", [3.2, 1.6], 1.4625, 1.125, 1.75), legs("fuse-holder", "Holder for a 5 × 20 mm fuse", [22.0, 9.0], 22.6, 2.5, 1.3)],
        "led" => [ends("0805", "0805 (2 × 1.25 mm)", [2.0, 1.25], 0.9375, 0.975, 1.4), legs("led-5", "5 mm, with legs", [5.8, 5.8], 2.54, 1.8, 0.9), legs("led-3", "3 mm, with legs", [3.8, 3.8], 2.54, 1.8, 0.9)].into_iter().map(|k| Package { band: Some(k.pads[1].at), round: !k.flat, ..k }).collect(),
        "diode" | "zener" => [ends("sod-123", "SOD-123", [2.7, 1.6], 1.65, 0.9, 1.2), legs("axial", "With legs, 10.16 mm apart (DO-41)", [5.2, 2.7], 10.16, 2.2, 1.1)].into_iter().map(|k| Package { band: Some(k.pads[1].at), ..k }).collect(),
        "npn" | "pnp" => {
            let (flat, legs) = if p.kind.kind == "npn" { ("SOT-23, legs as MMBT3904", "TO-92, legs as 2N3904") } else { ("SOT-23, legs as MMBT3906", "TO-92, legs as 2N3906") };
            vec![sot23(three(["B", "E", "C"]), flat), row("to-92", legs, by(&["E", "B", "C"]), 2.54, 1.5, 0.8, [-2.4, 2.0])]
        }
        "nmos" => vec![sot23(three(["G", "S", "D"]), "SOT-23, legs as 2N7002"), row("to-92", "TO-92, legs as 2N7000", by(&["S", "G", "D"]), 2.54, 1.5, 0.8, [-2.4, 2.0]), row("to-220", "TO-220, legs as IRLZ44N", by(&["G", "D", "S"]), 2.54, 1.9, 1.1, [-3.1, 1.4])],
        "pmos" => vec![sot23(three(["G", "S", "D"]), "SOT-23, legs as AO3401"), row("to-220", "TO-220, legs as IRF9540N", by(&["G", "D", "S"]), 2.54, 1.9, 1.1, [-3.1, 1.4])],
        "regulator" => {
            let [g, o, i] = three(["GND", "OUT", "IN"]);
            let tab = flat(4, o.clone(), 3.15, 0.0, 2.0, 3.8);
            vec![package("sot-223", "SOT-223, legs as AMS1117", half(3.5, 6.5), vec![flat(1, g, -3.15, -2.3, 2.0, 1.5), flat(2, o, -3.15, 0.0, 2.0, 1.5), flat(3, i, -3.15, 2.3, 2.0, 1.5), tab]),
                row("to-220", "TO-220, legs as 7805", by(&["IN", "GND", "OUT"]), 2.54, 1.9, 1.1, [-3.1, 1.4])]
        }
        "timer" => vec![soic(&every()), dip(&every())],
        "opamp" => { let to = by(&["", "-", "+", "V-", "", "OUT", "V+", ""]); vec![soic(&to), dip(&to)] }
        gate @ ("not" | "and" | "or" | "nand" | "nor" | "xor") => {
            let to = if gate == "not" { by(&["", "A"]) } else { by(&["A", "B"]) };
            let y = by(&["Y"]).remove(0);
            let words = match gate { "not" => "SOT-23-5 (74LVC1G04)", "and" => "SOT-23-5 (74LVC1G08)", "or" => "SOT-23-5 (74LVC1G32)", "nand" => "SOT-23-5 (74LVC1G00)", "nor" => "SOT-23-5 (74LVC1G02)", _ => "SOT-23-5 (74LVC1G86)" };
            let x = 1.1375;
            vec![Package { dot: true, ..package("sot-23-5", words, half(1.6, 2.9), vec![flat(1, to[0].clone(), -x, -0.95, 1.325, 0.6), flat(2, to[1].clone(), -x, 0.0, 1.325, 0.6), flat(3, To::Ground, -x, 0.95, 1.325, 0.6), flat(4, y, x, 0.95, 1.325, 0.6), flat(5, To::Power, x, -0.95, 1.325, 0.6)]) }]
        }
        "chip" => vec![soic(&every()), dip(&every())],
        "supply" | "signal" => [terminal(every()), header(every())].into_iter().map(|k| Package { plus: Some(k.pads[0].at), ..k }).collect(),
        "lamp" => vec![terminal(every()), header(every())],
        "connector" if !p.pins.is_empty() => vec![header(every()), terminal(every())],
        "switch" => vec![row("slide", "Slide switch, legs 2.54 mm apart", vec![To::Pin(0), To::Pin(1), To::Nothing], 2.54, 1.7, 1.0, [-2.0, 2.0])],
        "button" => {
            let at = |x: f64, y: f64| [(-x, -y, 0), (x, -y, 0), (-x, y, 1), (x, y, 1)];
            vec![package("button-flat", "6 × 6 mm, flat", half(6.0, 6.0), at(3.975, 2.25).into_iter().map(|(x, y, i)| flat(i + 1, To::Pin(i), x, y, 1.55, 1.3)).collect()),
                package("button", "6 × 6 mm, with legs", half(6.0, 6.0), at(3.25, 2.25).into_iter().map(|(x, y, i)| Pad { round: true, ..leg(i + 1, To::Pin(i), x, y, 2.0, 1.1) }).collect())]
        }
        "pot" => vec![row("trimmer", "Trimmer, legs 2.54 mm apart (3296W)", by(&["1", "W", "2"]), 2.54, 1.6, 0.8, [-2.4, 2.4])],
        "buzzer" => vec![Package { plus: Some([-3.8, 0.0]), round: true, ..legs("buzzer", "12 mm, legs 7.6 mm apart", [12.0, 12.0], 7.6, 2.0, 1.0) }],
        _ => vec![],
    }
}

/// The one asked for, else the usual one: flat, or with legs to solder by hand.
pub fn pick(p: &Part, asked: Option<&str>, by_hand: bool) -> Option<Package> {
    let list = packages(p);
    let at = asked.and_then(|a| list.iter().position(|k| k.id == a)).or_else(|| list.iter().position(|k| k.flat != by_hand)).unwrap_or(0);
    list.into_iter().nth(at)
}
