//! What a board maker takes: copper, mask, print, paste and outline as Gerber (RS-274X with X2's names), the holes as
//! Excellon, a list of the parts and where each goes. Y runs up in all of them, as it does at the makers.
use super::packages::{P, To};
use super::shape::Shape;
use super::{Board, Done, POUR, SCREW, VIA, VIA_HOLE};
use std::collections::BTreeMap;
use std::fmt::Write as _;

pub struct File { pub name: String, pub text: String }

/// One layer: shapes, each drawn with a tool of its size.
#[derive(Default)]
struct Layer { tools: Vec<String>, body: String, now: Option<usize> }
impl Layer {
    fn tool(&mut self, what: String) {
        let i = self.tools.iter().position(|t| *t == what).unwrap_or_else(|| { self.tools.push(what); self.tools.len() - 1 });
        if self.now != Some(i) { let _ = writeln!(self.body, "D{}*", i + 10); self.now = Some(i); }
    }
    fn go(&mut self, [x, y]: P, h: f64, how: &str) { let _ = writeln!(self.body, "X{:.0}Y{:.0}{how}*", x * 1e6, (h - y) * 1e6); }
    fn line(&mut self, points: &[P], width: f64, h: f64) {
        self.tool(format!("C,{width:.4}"));
        for (i, p) in points.iter().enumerate() { self.go(*p, h, if i == 0 { "D02" } else { "D01" }); }
    }
    /// The shape, `more` larger all round.
    fn dot(&mut self, s: &Shape, more: f64, h: f64) {
        match *s {
            Shape::Rect(a, b) => { self.tool(format!("R,{:.4}X{:.4}", b[0] - a[0] + 2.0 * more, b[1] - a[1] + 2.0 * more)); self.go([f64::midpoint(a[0], b[0]), f64::midpoint(a[1], b[1])], h, "D03"); }
            Shape::Line(a, b, r) if a == b => { self.tool(format!("C,{:.4}", 2.0 * (r + more))); self.go(a, h, "D03"); }
            Shape::Line(a, b, r) => self.line(&[a, b], 2.0 * (r + more), h),
        }
    }
    fn write(&self, what: &str, dark: bool) -> String {
        let tools: String = self.tools.iter().enumerate().map(|(i, t)| format!("%ADD{}{t}*%\n", i + 10)).collect();
        format!("%TF.GenerationSoftware,Mobius,Circuits,1*%\n%TF.SameCoordinates,Original*%\n%TF.FileFunction,{what}*%\n%TF.FilePolarity,{}*%\n%FSLAX46Y46*%\n%MOMM*%\n%LPD*%\nG01*\n{tools}{}M02*\n", if dark { "Positive" } else { "Negative" }, self.body)
    }
}

/// The outline: its sides, and its corners as arcs.
fn outline(b: &Board) -> Layer {
    let ([w, h], mut l) = (b.size, Layer::default());
    let r = b.corner.min(w / 2.0).min(h / 2.0);
    l.tool("C,0.1000".to_owned());
    // Anticlockwise as the maker sees it: x right, y up.
    let (mut at, up) = ([r, 0.0], |[x, y]: P| [x, h - y]);
    l.go(up(at), h, "D02");
    for (to, corner, middle) in [([w - r, 0.0], [w, r], [w - r, r]), ([w, h - r], [w - r, h], [w - r, h - r]), ([r, h], [0.0, h - r], [r, h - r]), ([0.0, r], [r, 0.0], [r, r])] {
        l.go(up(to), h, "D01");
        at = to;
        if r > 0.0 { let _ = writeln!(l.body, "G75*\nG03*\nX{:.0}Y{:.0}I{:.0}J{:.0}D01*\nG01*", corner[0] * 1e6, corner[1] * 1e6, (middle[0] - at[0]) * 1e6, (middle[1] - at[1]) * 1e6); }
    }
    l
}

fn holes(list: &[(f64, P)], h: f64, plated: bool) -> String {
    let mut by: BTreeMap<i64, Vec<P>> = BTreeMap::new();
    for (d, p) in list { by.entry((d * 1000.0).round() as i64).or_default().push(*p); }
    let mut s = format!("M48\n; #@! TF.FileFunction,{},1,2,{}\nFMAT,2\nMETRIC,TZ\n", if plated { "Plated" } else { "NonPlated" }, if plated { "PTH" } else { "NPTH" });
    for (i, d) in by.keys().enumerate() { let _ = writeln!(s, "T{}C{:.3}", i + 1, *d as f64 / 1000.0); }
    s.push_str("%\nG90\nG05\n");
    for (i, places) in by.values().enumerate() { let _ = writeln!(s, "T{}", i + 1); for [x, y] in places { let _ = writeln!(s, "X{x:.3}Y{:.3}", h - y); } }
    s.push_str("T0\nM30\n");
    s
}
fn cell(s: &str) -> String { if s.contains([',', '"', '\n']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s.to_owned() } }

/// Every file for the maker. `values` are what is written beside each part ("10 kΩ").
pub fn files(d: &Done, name: &str, value: impl Fn(&str) -> String) -> Vec<File> {
    let (b, h) = (&d.board, d.board.size[1]);
    // Room round a pad that the green lacquer leaves free.
    const FREE: f64 = 0.05;
    let [mut front, mut back, mut front_free, mut back_free, mut paste, mut print] = <[Layer; 6]>::default();
    let mut drilled: Vec<(f64, P)> = vec![];
    for (i, k) in b.places.iter().flat_map(|p| (0..p.package.pads.len()).map(move |k| (p, k))) {
        let (s, pad) = (i.pad(k), &i.package.pads[k]);
        front.dot(&s, 0.0, h);
        front_free.dot(&s, FREE, h);
        if pad.drill > 0.0 { back.dot(&s, 0.0, h); back_free.dot(&s, FREE, h); drilled.push((pad.drill, i.on(pad.at))); } else { paste.dot(&s, 0.0, h); }
    }
    for t in &b.tracks { (if t.back { &mut back } else { &mut front }).line(&t.points, t.width, h); }
    for v in &b.vias { for l in [&mut front, &mut back] { l.dot(&Shape::disc(v.at, VIA / 2.0), 0.0, h); } drilled.push((VIA_HOLE, v.at)); }
    for [a, z] in d.pour.runs() { if a == z { back.dot(&Shape::disc(a, POUR / 2.0), 0.0, h); } else { back.line(&[a, z], POUR, h); } }
    for (a, z) in &d.pour.spokes { back.line(&[*a, *z], POUR, h); }
    let screws: Vec<(f64, P)> = b.corners().into_iter().map(|p| (SCREW, p)).collect();
    for (_, p) in &screws { for l in [&mut front_free, &mut back_free] { l.dot(&Shape::disc(*p, SCREW / 2.0), FREE, h); } }
    for s in &d.silk { for l in &s.lines { print.line(l, s.wide, h); } }
    let id = |p: &super::Place| d.c.parts[p.part].id.clone();
    // The parts to buy: the same together.
    let mut rows: Vec<(String, String, Vec<String>)> = vec![];
    for p in &b.places { let (v, words) = (value(&id(p)), p.package.words.clone()); if let Some(r) = rows.iter_mut().find(|r| r.0 == v && r.1 == words) { r.2.push(id(p)); } else { rows.push((v, words, vec![id(p)])); } }
    let buy = rows.iter().fold("Comment,Designator,Footprint,Quantity\n".to_owned(), |s, (v, w, l)| s + &format!("{},{},{},{}\n", cell(v), cell(&l.join(",")), cell(w), l.len()));
    let places = b.places.iter().filter(|p| p.package.flat).fold("Designator,Mid X,Mid Y,Layer,Rotation\n".to_owned(), |s, p| s + &format!("{},{:.3}mm,{:.3}mm,Top,{}\n", cell(&id(p)), p.at[0], h - p.at[1], (360 - p.turn) % 360));
    let file = |end: &str, text: String| File { name: format!("{name}{end}"), text };
    let mut all = vec![
        file("-F_Cu.gtl", front.write("Copper,L1,Top", true)), file("-B_Cu.gbl", back.write("Copper,L2,Bot", true)),
        file("-F_Mask.gts", front_free.write("Soldermask,Top", false)), file("-B_Mask.gbs", back_free.write("Soldermask,Bot", false)),
        file("-F_Silkscreen.gto", print.write("Legend,Top", true)), file("-F_Paste.gtp", paste.write("Paste,Top", true)),
        file("-Edge_Cuts.gm1", outline(b).write("Profile,NP", true)), file("-PTH.drl", holes(&drilled, h, true)),
    ];
    if !screws.is_empty() { all.push(file("-NPTH.drl", holes(&screws, h, false))); }
    all.push(file("-parts.csv", buy));
    all.push(file("-places.csv", places));
    // What a gate's supply is, which its drawing leaves out, is in the copper: nothing more to say here.
    debug_assert!(b.places.iter().all(|p| p.package.pads.iter().all(|q| q.to != To::Nothing || !q.name.is_empty())));
    all
}
