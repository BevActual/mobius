//! Model (docs/design/model.md): a part made of shapes that add to it, cut into it or keep only what overlaps, in
//! order, built with Manifold (the mesh kernel OpenSCAD uses, Apache-2.0). Sizes are millimetres.
//!
//! The part is one JSON file in `cad/<folder>/<name>.json`; `apps/desktop/src/cad-format.ts` reads and writes it. Here
//! it is only built: its triangles for the window to draw, its volume and size, and STL, OBJ and 3MF to export.

use manifold3d::{CrossSection, Manifold};
use serde_json::{Value, json};
use std::f64::consts::PI;
use std::io::Write;

/// The most shapes a part may have.
pub const MAX_SHAPES: usize = 300;
/// The most points an outline may have.
pub const MAX_POINTS: usize = 500;
/// The biggest any length may be: a metre.
const MAX_LEN: f64 = 1000.0;

/// A built part: its triangles, and what could not be made.
pub struct Built {
    /// x, y, z of each corner.
    pub positions: Vec<f32>,
    /// Three corners a triangle, counter-clockwise seen from outside.
    pub triangles: Vec<u32>,
    pub volume: f64,
    pub min: [f64; 3],
    pub max: [f64; 3],
    /// Shapes left out, by id, and why.
    pub problems: Vec<(String, String)>,
    /// How many separate pieces the part is in.
    pub pieces: usize,
}

/// What a printer would make of a part: faces that hang down steeper than 45° above the floor (they need supports),
/// and how much of it sits flat on the floor, both in mm².
pub fn print_areas(b: &Built) -> (f64, f64) {
    let floor = b.min[2];
    let (mut overhang, mut base) = (0.0, 0.0);
    for t in b.triangles.chunks(3) {
        let (p, q, r) = (corner(b, t[0]), corner(b, t[1]), corner(b, t[2]));
        let u = [(q[0] - p[0]) as f64, (q[1] - p[1]) as f64, (q[2] - p[2]) as f64];
        let v = [(r[0] - p[0]) as f64, (r[1] - p[1]) as f64, (r[2] - p[2]) as f64];
        let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        let twice = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
        if twice == 0.0 { continue }
        let (area, nz) = (twice / 2.0, n[2] / twice);
        let on_floor = [p, q, r].iter().all(|c| (c[2] as f64 - floor).abs() < 0.01);
        if on_floor && nz < -0.999 { base += area } else if nz < -std::f64::consts::FRAC_1_SQRT_2 { overhang += area }
    }
    (overhang, base)
}

fn num(v: &Value, key: &str) -> Option<f64> {
    v.get(key).and_then(Value::as_f64).filter(|x| x.is_finite())
}
fn len(v: &Value, key: &str, fallback: f64) -> f64 {
    num(v, key).unwrap_or(fallback).clamp(0.01, MAX_LEN)
}
fn triple(v: &Value, key: &str, fallback: [f64; 3], lo: f64, hi: f64) -> [f64; 3] {
    let arr = v.get(key).and_then(Value::as_array);
    let at = |i: usize| arr.and_then(|a| a.get(i)).and_then(Value::as_f64).filter(|x| x.is_finite()).map_or(fallback[i], |x| x.clamp(lo, hi));
    [at(0), at(1), at(2)]
}
fn points(v: &Value) -> Result<Vec<[f64; 2]>, String> {
    let arr = v.get("points").and_then(Value::as_array).ok_or("it has no outline")?;
    let pts: Vec<[f64; 2]> = arr
        .iter()
        .take(MAX_POINTS)
        .filter_map(|p| {
            let p = p.as_array()?;
            let x = p.first()?.as_f64()?;
            let y = p.get(1)?.as_f64()?;
            (x.is_finite() && y.is_finite()).then_some([x.clamp(-MAX_LEN, MAX_LEN), y.clamp(-MAX_LEN, MAX_LEN)])
        })
        .collect();
    if pts.len() < 3 { return Err("its outline needs three points or more".into()) }
    // Drawn either way round, it is taken anticlockwise, as the kernel wants.
    let area: f64 = pts.iter().zip(pts.iter().cycle().skip(1)).map(|(a, b)| a[0] * b[1] - b[0] * a[1]).sum();
    Ok(if area < 0.0 { pts.into_iter().rev().collect() } else { pts })
}

/// How many flat sides a curve of radius `r` gets: about one every 0.6 mm, from 24 to 256, or the shape's own `sides`.
fn sides(v: &Value, r: f64) -> i32 {
    if let Some(n) = num(v, "sides") { return n.clamp(3.0, 512.0) as i32 }
    ((2.0 * PI * r / 0.6).ceil() as i32).clamp(24, 256)
}

/// One shape, its base centre at the origin, before it is turned and placed.
fn solid(v: &Value) -> Result<Manifold, String> {
    let kind = v.get("kind").and_then(Value::as_str).unwrap_or("");
    let m = match kind {
        "box" => {
            let [w, d, h] = triple(v, "size", [20.0, 20.0, 20.0], 0.01, MAX_LEN);
            let round = num(v, "round").unwrap_or(0.0).clamp(0.0, (w.min(d).min(h) / 2.0 - 0.001).max(0.0));
            if round > 0.005 {
                // Rounded: the hull of a ball in each corner.
                let ball = Manifold::sphere(round, sides(v, round).min(48));
                let (x, y) = (w / 2.0 - round, d / 2.0 - round);
                let corners: Vec<Manifold> = [(x, y), (-x, y), (x, -y), (-x, -y)]
                    .iter()
                    .flat_map(|&(cx, cy)| [ball.translate(cx, cy, round), ball.translate(cx, cy, h - round)])
                    .collect();
                Manifold::batch_hull(&corners)
            } else {
                Manifold::cube(w, d, h, false).translate(-w / 2.0, -d / 2.0, 0.0)
            }
        }
        "cylinder" => {
            let r = len(v, "r", 10.0);
            let r2 = num(v, "r2").map_or(r, |x| x.clamp(0.0, MAX_LEN));
            let h = len(v, "h", 20.0);
            let round = num(v, "round").unwrap_or(0.0).clamp(0.0, (r.min(r2).min(h / 2.0) - 0.001).max(0.0));
            if round > 0.005 {
                // Rounded: the hull of a ring at the bottom and one at the top, each as thick as the rounding.
                let ring = |radius: f64, z: f64| {
                    let tube = CrossSection::circle(round, sides(v, round).min(32)).translate(radius - round, 0.0);
                    Manifold::revolve(&tube, sides(v, radius), 360.0).translate(0.0, 0.0, z)
                };
                Manifold::batch_hull(&[ring(r, round), ring(r2, h - round)])
            } else {
                Manifold::cylinder(h, r, r2, sides(v, r.max(r2)), false)
            }
        }
        "sphere" => {
            let r = len(v, "r", 10.0);
            Manifold::sphere(r, sides(v, r)).translate(0.0, 0.0, r)
        }
        "torus" => {
            let r = len(v, "r", 15.0);
            let tube = len(v, "tube", 4.0).min(r);
            let ring = CrossSection::circle(tube, sides(v, tube).min(96)).translate(r, 0.0);
            Manifold::revolve(&ring, sides(v, r + tube), 360.0).translate(0.0, 0.0, tube)
        }
        "prism" => Manifold::extrude(&CrossSection::from_simple_polygon(&points(v)?), len(v, "h", 10.0)),
        "turned" => {
            let outline: Vec<[f64; 2]> = points(v)?.into_iter().map(|[r, z]| [r.max(0.0), z]).collect();
            let r = outline.iter().map(|p| p[0]).fold(1.0, f64::max);
            Manifold::revolve(&CrossSection::from_simple_polygon(&outline), sides(v, r), 360.0)
        }
        "" => return Err("it has no kind".into()),
        other => return Err(format!("“{other}” is not a shape Model knows")),
    };
    if m.is_empty() { return Err("its sizes make nothing".into()) }
    let [rx, ry, rz] = triple(v, "turn", [0.0; 3], -3600.0, 3600.0);
    let [x, y, z] = triple(v, "at", [0.0; 3], -MAX_LEN, MAX_LEN);
    let turned = if rx != 0.0 || ry != 0.0 || rz != 0.0 { m.rotate(rx, ry, rz) } else { m };
    Ok(turned.translate(x, y, z))
}

/// The most copies one shape may make by repeating and mirroring.
pub const MAX_COPIES: usize = 400;

/// A shape's copies, made after it is placed: repeated in a row (`repeat` {count, step [x, y, z]}), round the z axis
/// (`around` {count, angle}: the whole circle when the angle is 360, otherwise spread from 0 to it), then mirrored
/// across the planes through the middle (`mirror` ["x"] across x = 0, ["y"] across y = 0, or both).
fn copies(v: &Value, one: Manifold) -> Manifold {
    let mut row = vec![one];
    if let Some(rep) = v.get("repeat") {
        let count = rep.get("count").and_then(Value::as_u64).unwrap_or(1).clamp(1, 100) as usize;
        let [dx, dy, dz] = triple(rep, "step", [10.0, 0.0, 0.0], -MAX_LEN, MAX_LEN);
        let first = row[0].clone();
        row = (0..count).map(|i| first.translate(dx * i as f64, dy * i as f64, dz * i as f64)).collect();
    }
    let mut ring = row.clone();
    if let Some(around) = v.get("around") {
        let count = around.get("count").and_then(Value::as_u64).unwrap_or(1).clamp(1, 100) as usize;
        let angle = num(around, "angle").unwrap_or(360.0).clamp(-360.0, 360.0);
        let step = if (angle.abs() - 360.0).abs() < 1e-9 { angle / count as f64 } else { angle / (count.max(2) - 1) as f64 };
        ring = (0..count).flat_map(|k| row.iter().map(move |m| m.rotate(0.0, 0.0, step * k as f64))).take(MAX_COPIES).collect();
    }
    let mut all = ring;
    let planes = v.get("mirror").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>()).unwrap_or_default();
    for (axis, normal) in [("x", [1.0, 0.0, 0.0]), ("y", [0.0, 1.0, 0.0])] {
        if planes.contains(&axis) && all.len() * 2 <= MAX_COPIES {
            let mirrored: Vec<Manifold> = all.iter().map(|m| m.mirror(normal)).collect();
            all.extend(mirrored);
        }
    }
    if all.len() == 1 { all.pop().unwrap_or_else(Manifold::empty) } else { Manifold::batch_union(&all) }
}

/// The part built from its file's text: its shapes in order, each joined, cut away or kept.
pub fn build(text: &str) -> Result<Built, String> {
    let part: Value = serde_json::from_str(text).map_err(|e| format!("the part could not be read: {e}"))?;
    let shapes = part.get("shapes").and_then(Value::as_array).ok_or("the part has no shapes list")?;
    let mut body = Manifold::empty();
    let mut problems = Vec::new();
    for shape in shapes.iter().take(MAX_SHAPES) {
        let id = shape.get("id").and_then(Value::as_str).unwrap_or("").chars().take(40).collect::<String>();
        if shape.get("hidden").and_then(Value::as_bool) == Some(true) { continue }
        match solid(shape).map(|m| copies(shape, m)) {
            Ok(m) => {
                body = match shape.get("op").and_then(Value::as_str).unwrap_or("add") {
                    "cut" => body.difference(&m),
                    "keep" => body.intersection(&m),
                    _ => body.union(&m),
                };
            }
            Err(why) => problems.push((id, why)),
        }
    }
    body.status().map_err(|e| format!("the part could not be built: {e:?}"))?;
    let (props, n, tris) = body.to_mesh_f64();
    let n = n.max(3);
    let mut positions = Vec::with_capacity(props.len() / n * 3);
    for v in props.chunks(n) { positions.extend(v.iter().take(3).map(|&x| x as f32)) }
    let triangles = tris.iter().map(|&i| i as u32).collect();
    let (min, max) = body.bounding_box().map_or(([0.0; 3], [0.0; 3]), |b| (b.min(), b.max()));
    let pieces = if body.is_empty() { 0 } else { body.decompose().len() };
    Ok(Built { positions, triangles, volume: body.volume(), min, max, problems, pieces })
}

fn le_bytes(values: &[f32]) -> Vec<u8> { values.iter().flat_map(|v| v.to_le_bytes()).collect() }

/// The built part as the window wants it: corners and triangles as little-endian bytes in base64.
pub fn mesh_json(built: &Built) -> Value {
    let tris: Vec<u8> = built.triangles.iter().flat_map(|v| v.to_le_bytes()).collect();
    json!({
        "positions": crate::photos::base64_encode(&le_bytes(&built.positions)),
        "triangles": crate::photos::base64_encode(&tris),
        "volume": (built.volume * 100.0).round() / 100.0,
        "min": built.min, "max": built.max,
        "pieces": built.pieces,
        "overhang": (print_areas(built).0 * 10.0).round() / 10.0,
        "base": (print_areas(built).1 * 10.0).round() / 10.0,
        "problems": built.problems.iter().map(|(id, why)| json!({ "id": id, "problem": why })).collect::<Vec<_>>(),
    })
}

fn corner(b: &Built, i: u32) -> [f32; 3] {
    let i = i as usize * 3;
    [b.positions[i], b.positions[i + 1], b.positions[i + 2]]
}
fn normal(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> [f32; 3] {
    let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    if l > 0.0 { [n[0] / l, n[1] / l, n[2] / l] } else { [0.0, 0.0, 1.0] }
}

/// Binary STL, millimetres.
pub fn stl(b: &Built, name: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(84 + b.triangles.len() / 3 * 50);
    let mut head = format!("Mobius Model: {name}").into_bytes();
    head.resize(80, b' ');
    out.extend(head);
    out.extend(((b.triangles.len() / 3) as u32).to_le_bytes());
    for t in b.triangles.chunks(3) {
        let (p, q, r) = (corner(b, t[0]), corner(b, t[1]), corner(b, t[2]));
        for v in [normal(p, q, r), p, q, r] { for x in v { out.extend(x.to_le_bytes()) } }
        out.extend([0, 0]);
    }
    out
}

/// Wavefront OBJ, millimetres.
pub fn obj(b: &Built, name: &str) -> Vec<u8> {
    let mut out = format!("# Mobius Model: {name}\no {}\n", name.replace(['\n', '\r'], " "));
    for v in b.positions.chunks(3) { out.push_str(&format!("v {} {} {}\n", v[0], v[1], v[2])) }
    for t in b.triangles.chunks(3) { out.push_str(&format!("f {} {} {}\n", t[0] + 1, t[1] + 1, t[2] + 1)) }
    out.into_bytes()
}

/// 3MF, which slicers open with its units: a zip of the model's XML and the two files that say what it is.
pub fn three_mf(b: &Built, name: &str) -> Result<Vec<u8>, String> {
    let mut model = String::with_capacity(b.positions.len() * 12 + b.triangles.len() * 12 + 600);
    let title = name.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    model.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<model unit=\"millimeter\" xml:lang=\"en-US\" xmlns=\"http://schemas.microsoft.com/3dmanufacturing/core/2015/02\">\n");
    model.push_str(&format!(" <metadata name=\"Title\">{title}</metadata>\n <metadata name=\"Application\">Mobius Model</metadata>\n"));
    model.push_str(" <resources>\n  <object id=\"1\" type=\"model\">\n   <mesh>\n    <vertices>\n");
    for v in b.positions.chunks(3) { model.push_str(&format!("     <vertex x=\"{}\" y=\"{}\" z=\"{}\"/>\n", v[0], v[1], v[2])) }
    model.push_str("    </vertices>\n    <triangles>\n");
    for t in b.triangles.chunks(3) { model.push_str(&format!("     <triangle v1=\"{}\" v2=\"{}\" v3=\"{}\"/>\n", t[0], t[1], t[2])) }
    model.push_str("    </triangles>\n   </mesh>\n  </object>\n </resources>\n <build>\n  <item objectid=\"1\"/>\n </build>\n</model>\n");
    let types = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"model\" ContentType=\"application/vnd.ms-package.3dmanufacturing-3dmodel+xml\"/></Types>\n";
    let rels = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Target=\"/3D/3dmodel.model\" Id=\"rel0\" Type=\"http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel\"/></Relationships>\n";
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (path, body) in [("[Content_Types].xml", types.as_bytes()), ("_rels/.rels", rels.as_bytes()), ("3D/3dmodel.model", model.as_bytes())] {
        zip.start_file(path, opts).map_err(|e| e.to_string())?;
        zip.write_all(body).map_err(|e| e.to_string())?;
    }
    Ok(zip.finish().map_err(|e| e.to_string())?.into_inner())
}

/// What a new part holds: nothing yet.
pub fn part_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"shapes\": []\n}\n".to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn volume(text: &str) -> f64 { build(text).map(|b| b.volume).unwrap_or(-1.0) }

    #[test]
    fn shapes_join_cut_and_keep_in_order() {
        let plate = r#"{"version":1,"shapes":[{"id":"s1","kind":"box","size":[60,40,5],"at":[0,0,0]}]}"#;
        assert!((volume(plate) - 12000.0).abs() < 0.5);
        // A hole right through, flush with both faces: the cut people make most, and the one B-rep kernels fail.
        let holed = r#"{"version":1,"shapes":[{"id":"s1","kind":"box","size":[60,40,5]},{"id":"s2","kind":"cylinder","r":3,"h":5,"at":[-22,-12,0],"op":"cut","sides":64}]}"#;
        let hole = PI * 9.0 * 5.0;
        assert!((volume(holed) - (12000.0 - hole)).abs() < 2.0, "{}", volume(holed));
        let kept = r#"{"version":1,"shapes":[{"id":"s1","kind":"box","size":[20,20,20]},{"id":"s2","kind":"box","size":[20,20,20],"at":[10,0,0],"op":"keep"}]}"#;
        assert!((volume(kept) - 4000.0).abs() < 0.5);
        let joined = r#"{"version":1,"shapes":[{"id":"s1","kind":"box","size":[20,20,20]},{"id":"s2","kind":"sphere","r":8,"at":[0,0,14]}]}"#;
        let v = volume(joined);
        assert!(v > 8000.0 && v < 8000.0 + 4.0 / 3.0 * PI * 512.0, "{v}");
    }

    #[test]
    fn a_part_says_its_pieces_overhangs_and_base() {
        let b = build(r#"{"shapes":[{"kind":"box","size":[10,10,10]},{"kind":"box","size":[4,4,4],"at":[20,0,0]}]}"#).unwrap();
        assert_eq!(b.pieces, 2);
        let (overhang, base) = print_areas(&b);
        assert!(overhang < 0.01 && (base - 116.0).abs() < 0.01, "{overhang} {base}");
        // A T: the bar's underside hangs out over nothing.
        let t = build(r#"{"shapes":[{"kind":"box","size":[4,4,10]},{"kind":"box","size":[20,4,2],"at":[0,0,10]}]}"#).unwrap();
        let (overhang, base) = print_areas(&t);
        assert_eq!(t.pieces, 1);
        assert!((overhang - 64.0).abs() < 0.01 && (base - 16.0).abs() < 0.01, "{overhang} {base}");
    }

    #[test]
    fn rounded_shapes_lose_their_corners() {
        let sharp = volume(r#"{"shapes":[{"kind":"box","size":[20,20,20]}]}"#);
        let round = volume(r#"{"shapes":[{"kind":"box","size":[20,20,20],"round":3}]}"#);
        assert!(round < sharp && round > sharp * 0.9, "{round}");
        let b = build(r#"{"shapes":[{"kind":"box","size":[20,20,20],"round":3}]}"#).unwrap();
        assert!((b.max[2] - 20.0).abs() < 0.01 && b.min[2].abs() < 0.01);
        let can = volume(r#"{"shapes":[{"kind":"cylinder","r":10,"h":20,"round":2}]}"#);
        assert!(can < PI * 100.0 * 20.0 && can > PI * 100.0 * 20.0 * 0.9, "{can}");
    }

    #[test]
    fn shapes_repeat_in_a_row_round_a_circle_and_mirror() {
        let one = volume(r#"{"shapes":[{"kind":"box","size":[2,2,2]}]}"#);
        let row = volume(r#"{"shapes":[{"kind":"box","size":[2,2,2],"repeat":{"count":5,"step":[4,0,0]}}]}"#);
        assert!((row - 5.0 * one).abs() < 0.01, "{row}");
        let ring = build(r#"{"shapes":[{"kind":"cylinder","r":1,"h":2,"at":[10,0,0],"around":{"count":6,"angle":360}}]}"#).unwrap();
        assert!((ring.min[0] + 11.0).abs() < 0.2 && (ring.max[0] - 11.0).abs() < 0.01, "{:?}", ring.min);
        let both = build(r#"{"shapes":[{"kind":"box","size":[2,2,2],"at":[5,5,0],"mirror":["x","y"]}]}"#).unwrap();
        assert!((both.volume - 4.0 * one).abs() < 0.01);
        assert!((both.min[0] + 6.0).abs() < 0.01 && (both.min[1] + 6.0).abs() < 0.01);
        // Holes in a plate: one cylinder that cuts, repeated.
        let plate = volume(r#"{"shapes":[{"kind":"box","size":[40,10,2]},{"kind":"cylinder","r":1,"h":2,"at":[-15,0,0],"op":"cut","sides":64,"repeat":{"count":4,"step":[10,0,0]}}]}"#);
        assert!((plate - (800.0 - 4.0 * PI * 2.0)).abs() < 0.3, "{plate}");
    }

    #[test]
    fn every_kind_builds_and_sits_on_its_base() {
        for shape in [
            r#"{"kind":"box","size":[10,20,30]}"#,
            r#"{"kind":"cylinder","r":5,"h":10}"#,
            r#"{"kind":"cylinder","r":5,"r2":0,"h":10}"#,
            r#"{"kind":"sphere","r":5}"#,
            r#"{"kind":"torus","r":10,"tube":2}"#,
            r#"{"kind":"prism","points":[[0,0],[10,0],[0,10]],"h":4}"#,
            r#"{"kind":"turned","points":[[0,0],[6,0],[4,10],[0,10]]}"#,
            r#"{"kind":"turned","points":[[0,10],[4,10],[6,0],[0,0]]}"#,
            r#"{"kind":"prism","points":[[0,10],[10,0],[0,0]],"h":4}"#,
        ] {
            let b = build(&format!(r#"{{"version":1,"shapes":[{shape}]}}"#)).expect(shape);
            assert!(b.volume > 0.0, "{shape}");
            assert!(b.min[2].abs() < 1e-6, "{shape} starts at {}", b.min[2]);
        }
    }

    #[test]
    fn turned_and_placed_shapes_go_where_they_are_put() {
        let b = build(r#"{"version":1,"shapes":[{"kind":"box","size":[10,20,30],"at":[100,0,5],"turn":[0,0,90]}]}"#).expect("built");
        assert!((b.min[0] - 90.0).abs() < 1e-6 && (b.max[0] - 110.0).abs() < 1e-6, "{:?} {:?}", b.min, b.max);
        assert!((b.min[1] + 5.0).abs() < 1e-6 && (b.min[2] - 5.0).abs() < 1e-6);
    }

    #[test]
    fn a_shape_that_cannot_be_made_is_named_and_the_rest_built() {
        let b = build(r#"{"version":1,"shapes":[{"id":"s1","kind":"box"},{"id":"s2","kind":"teapot"},{"id":"s3","kind":"prism","points":[[0,0]]}]}"#).expect("built");
        assert_eq!(b.problems.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["s2", "s3"]);
        assert!(b.volume > 7999.0);
        assert!(build("not json").is_err());
        assert!(build(r#"{"version":1}"#).is_err());
        let empty = build(r#"{"version":1,"shapes":[]}"#).expect("empty");
        assert!(empty.triangles.is_empty());
    }

    #[test]
    fn exports_say_what_they_are() {
        let b = build(r#"{"version":1,"shapes":[{"kind":"box","size":[10,10,10]}]}"#).expect("built");
        let s = stl(&b, "Cube");
        assert_eq!(s.len(), 84 + 12 * 50);
        assert_eq!(u32::from_le_bytes([s[80], s[81], s[82], s[83]]), 12);
        let o = String::from_utf8(obj(&b, "Cube")).expect("text");
        assert_eq!(o.lines().filter(|l| l.starts_with("v ")).count(), 8);
        assert_eq!(o.lines().filter(|l| l.starts_with("f ")).count(), 12);
        let z = three_mf(&b, "Cube & co").expect("3mf");
        let mut read = zip::ZipArchive::new(std::io::Cursor::new(z)).expect("zip");
        let mut model = String::new();
        std::io::Read::read_to_string(&mut read.by_name("3D/3dmodel.model").expect("model"), &mut model).expect("read");
        assert!(model.contains("unit=\"millimeter\"") && model.contains("Cube &amp; co") && model.matches("<triangle ").count() == 12);
        assert!(read.by_name("[Content_Types].xml").is_ok() && read.by_name("_rels/.rels").is_ok());
    }
}
