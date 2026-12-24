//! Words as solid shapes for 3D: the outlines of a font this computer has, given depth and rounded edges. They stand
//! upright, read from the front (from -y, as Blender's front view), centred on x, their lowest point at z = 0.
use std::sync::OnceLock;

use ab_glyph::{Font, FontVec, OutlineCurve, Point};
use manifold3d::{CrossSection, FillRule, Manifold, triangulate_polygons};
use serde_json::{Value, json};

type P2 = [f64; 2];
type Rings = Vec<Vec<P2>>;

/// Most letters at once.
pub const MAX_LETTERS: usize = 200;
/// How many faces a rounded edge has.
const ROUND: usize = 4;

/// Each style with the fonts it is looked for in, best first: Windows, macOS, then Linux.
const STYLES: [(&str, &[&str]); 5] = [
    ("sans", &["segoeuib.ttf", "arialbd.ttf", "Arial Bold.ttf", "Inter-Bold.otf", "LiberationSans-Bold.ttf", "DejaVuSans-Bold.ttf"]),
    ("serif", &["georgiab.ttf", "timesbd.ttf", "Georgia Bold.ttf", "Times New Roman Bold.ttf", "LiberationSerif-Bold.ttf", "DejaVuSerif-Bold.ttf"]),
    ("heavy", &["ariblk.ttf", "impact.ttf", "Arial Black.ttf", "Impact.ttf", "Inter-Black.otf", "segoeuib.ttf", "LiberationSans-Bold.ttf", "DejaVuSans-Bold.ttf"]),
    ("script", &["segoescb.ttf", "segoesc.ttf", "Inkfree.ttf", "Brush Script.ttf", "Bradley Hand Bold.ttf", "LiberationSerif-BoldItalic.ttf", "DejaVuSerif-BoldItalic.ttf"]),
    ("mono", &["consolab.ttf", "courbd.ttf", "Courier New Bold.ttf", "LiberationMono-Bold.ttf", "DejaVuSansMono-Bold.ttf"]),
];
const FOLDERS: [&str; 10] = [
    "C:\\Windows\\Fonts", "/System/Library/Fonts/Supplemental", "/System/Library/Fonts", "/Library/Fonts", "/usr/share/fonts/opentype/inter",
    "/usr/share/fonts/truetype/liberation", "/usr/share/fonts/truetype/liberation2", "/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/TTF", "/usr/share/fonts/liberation",
];

/// The font of a style, read once. Letters it does not have are looked for in the plain one.
fn font(style: &str) -> Option<&'static FontVec> {
    static READ: [OnceLock<Option<FontVec>>; 5] = [const { OnceLock::new() }; 5];
    let i = STYLES.iter().position(|(name, _)| *name == style).unwrap_or(0);
    let read = |file: &&str| FOLDERS.iter().find_map(|dir| std::fs::read(std::path::Path::new(dir).join(file)).ok().and_then(|b| FontVec::try_from_vec(b).ok()));
    READ[i].get_or_init(|| STYLES[i].1.iter().find_map(read)).as_ref()
}

/// The outline of one letter in the font's units, each ring closed.
fn rings_of(font: &FontVec, id: ab_glyph::GlyphId) -> Rings {
    let mut rings: Rings = Vec::new();
    let Some(outline) = font.outline(id) else { return rings };
    let p = |a: Point| [f64::from(a.x), f64::from(a.y)];
    let mut end: Option<P2> = None;
    for c in outline.curves {
        let (from, points) = match c {
            OutlineCurve::Line(a, b) => (p(a), vec![p(b)]),
            OutlineCurve::Quad(a, b, c) => {
                let (a, b, c) = (p(a), p(b), p(c));
                (a, (1..=8).map(|k| { let t = f64::from(k) / 8.0; let u = 1.0 - t; [0, 1].map(|i| u * u * a[i] + 2.0 * u * t * b[i] + t * t * c[i]) }).collect())
            }
            OutlineCurve::Cubic(a, b, c, d) => {
                let (a, b, c, d) = (p(a), p(b), p(c), p(d));
                (a, (1..=12).map(|k| { let t = f64::from(k) / 12.0; let u = 1.0 - t; [0, 1].map(|i| u * u * u * a[i] + 3.0 * u * u * t * b[i] + 3.0 * u * t * t * c[i] + t * t * t * d[i]) }).collect())
            }
        };
        if end != Some(from) {
            rings.push(vec![from]);
        }
        end = points.last().copied();
        if let Some(ring) = rings.last_mut() {
            ring.extend(points);
        }
    }
    for ring in &mut rings {
        if ring.len() > 1 && ring.first() == ring.last() {
            ring.pop();
        }
    }
    rings.retain(|r| r.len() > 2);
    rings
}

/// The words laid out flat: capitals `height` tall, lines under each other and centred.
fn flat(text: &str, style: &str, height: f64) -> Result<CrossSection, String> {
    let main = font(style).or_else(|| font("sans")).ok_or("This computer has none of the fonts letters are made from.")?;
    let plain = font("sans").unwrap_or(main);
    let tall = |f: &FontVec| f.outline(f.glyph_id('H')).map_or(f64::from(f.height_unscaled()) * 0.7, |o| f64::from((o.bounds.max.y - o.bounds.min.y).abs()));
    let (mut all, mut missing): (Rings, Vec<char>) = (Vec::new(), Vec::new());
    for (n, line) in text.lines().enumerate() {
        let (mut x, mut last, mut row) = (0.0, None, Rings::new());
        for c in line.chars() {
            let own = main.glyph_id(c).0 != 0;
            let f = if own { main } else { plain };
            let id = f.glyph_id(c);
            if id.0 == 0 && !c.is_whitespace() {
                missing.push(c);
                continue;
            }
            let k = height / tall(f).max(1.0);
            if let Some(before) = last.filter(|_| own) {
                x += f64::from(f.kern_unscaled(before, id)) * k;
            }
            row.extend(rings_of(f, id).into_iter().map(|r| r.into_iter().map(|p| [x + p[0] * k, p[1] * k]).collect::<Vec<_>>()));
            x += f64::from(f.h_advance_unscaled(id)) * k;
            last = own.then_some(id);
        }
        let down = n as f64 * height * 1.6;
        all.extend(row.into_iter().map(|r| r.into_iter().map(|p| [p[0] - x / 2.0, p[1] - down]).collect()));
    }
    if all.is_empty() {
        return Err(match missing.first() {
            Some(c) => format!("No font here has the letter {c}."),
            None => "Type a word to make.".into(),
        });
    }
    // Some fonts draw one letter from pieces that overlap: they become one outline.
    let made = CrossSection::from_polygons_with_fill_rule(&all, FillRule::NonZero).simplify(height * 0.001);
    let b = made.bounds_rect2();
    Ok(made.translate(-(b.min_x + b.max_x) / 2.0, -b.min_y))
}

fn area(rings: &Rings) -> f64 {
    rings.iter().map(|r| (0..r.len()).map(|i| { let (a, b) = (r[i], r[(i + 1) % r.len()]); a[0] * b[1] - b[0] * a[1] }).sum::<f64>() / 2.0).sum()
}

/// Which way each corner goes, and how far, for each metre its edges move into the letter.
fn inward(ring: &[P2]) -> Vec<P2> {
    let n = ring.len();
    let normal = |a: P2, b: P2| { let d = [b[0] - a[0], b[1] - a[1]]; let l = d[0].hypot(d[1]).max(1e-12); [-d[1] / l, d[0] / l] };
    (0..n).map(|i| {
        let (p, q) = (normal(ring[(i + n - 1) % n], ring[i]), normal(ring[i], ring[(i + 1) % n]));
        let k = (1.0 + p[0] * q[0] + p[1] * q[1]).max(0.12);
        [(p[0] + q[0]) / k, (p[1] + q[1]) / k]
    }).collect()
}

fn moved(rings: &Rings, ways: &[Vec<P2>], by: f64) -> Rings {
    rings.iter().zip(ways).map(|(r, w)| r.iter().zip(w).map(|(p, d)| [p[0] + d[0] * by, p[1] + d[1] * by]).collect()).collect()
}

/// Whether the outline can move in that far with every edge still there, and none of it crossing itself.
fn fits(flat: &CrossSection, rings: &Rings, ways: &[Vec<P2>], by: f64) -> bool {
    let to = moved(rings, ways, by);
    let kept = rings.iter().zip(&to).all(|(a, b)| (0..a.len()).all(|i| {
        let j = (i + 1) % a.len();
        (a[j][0] - a[i][0]) * (b[j][0] - b[i][0]) + (a[j][1] - a[i][1]) * (b[j][1] - b[i][1]) > 0.0
    }));
    kept && (CrossSection::from_polygons_with_fill_rule(&to, FillRule::Positive).area() - area(&to)).abs() < flat.area() * 1e-4
}

/// The solid: straight sides, and at the front and back a rounded edge as wide as asked, or as the thinnest stroke allows.
fn solid(flat: &CrossSection, depth: f64, round: f64) -> (Vec<f64>, Vec<u64>) {
    let rings = flat.to_polygons();
    let ways: Vec<Vec<P2>> = rings.iter().map(|r| inward(r)).collect();
    let mut by = round.min(depth * 0.49);
    let mut tries = 0;
    while by > 0.0 && !fits(flat, &rings, &ways, by) {
        by *= 0.8;
        tries += 1;
        if tries > 24 {
            by = 0.0;
        }
    }
    let plain = || { let (p, n, t) = Manifold::extrude(flat, depth).translate(0.0, 0.0, -depth / 2.0).to_mesh_f64(); (p.chunks(n.max(3)).flat_map(|c| [c[0], c[1], c[2]]).collect::<Vec<f64>>(), t) };
    if by <= 0.0 {
        return plain();
    }
    // From the back's face round to the side, along it, and round to the front's: how far in, and at what depth.
    let edge: Vec<(f64, f64)> = (0..=ROUND).map(|k| { let a = (k as f64 / ROUND as f64) * std::f64::consts::FRAC_PI_2; (by * (1.0 - a.sin()), -depth / 2.0 + by * (1.0 - a.cos())) }).collect();
    let levels: Vec<(f64, f64)> = edge.iter().copied().chain(edge.iter().rev().map(|(i, z)| (*i, -z))).collect();
    let corners: usize = rings.iter().map(Vec::len).sum();
    let mut positions = Vec::with_capacity(levels.len() * corners * 3);
    for (inset, z) in &levels {
        for p in moved(&rings, &ways, *inset).concat() {
            positions.extend([p[0], p[1], *z]);
        }
    }
    let Some(cap) = triangulate_polygons(&moved(&rings, &ways, by), 1e-9) else { return plain() };
    let top = ((levels.len() - 1) * corners) as u64;
    let mut indices: Vec<u64> = Vec::new();
    for t in &cap {
        let [a, b, c] = t.map(u64::from);
        indices.extend([a, c, b, top + a, top + b, top + c]);
    }
    let mut start = 0;
    for r in &rings {
        for i in 0..r.len() {
            let (a, b) = ((start + i) as u64, (start + (i + 1) % r.len()) as u64);
            for l in 0..levels.len() - 1 {
                let (lo, hi) = ((l * corners) as u64, ((l + 1) * corners) as u64);
                indices.extend([lo + a, lo + b, hi + b, lo + a, hi + b, hi + a]);
            }
        }
        start += r.len();
    }
    let closed = Manifold::from_mesh_f64(&positions, 3, &indices).is_ok_and(|m| m.status().is_ok() && !m.is_empty());
    if closed { (positions, indices) } else { plain() }
}

/// `ask` is `{ text, style?, height?, depth?, round? }`, in metres. Answers `{ positions, indices }`.
pub fn make(ask: &Value) -> Result<Value, String> {
    let text = ask.get("text").and_then(Value::as_str).unwrap_or_default().trim_end();
    if text.trim().is_empty() {
        return Err("Type a word to make.".into());
    }
    if text.chars().count() > MAX_LETTERS {
        return Err(format!("Up to {MAX_LETTERS} letters can stand in one object."));
    }
    let size = |key: &str, usual: f64, lo: f64, hi: f64| ask.get(key).and_then(Value::as_f64).filter(|x| x.is_finite()).unwrap_or(usual).clamp(lo, hi);
    let (height, depth, round) = (size("height", 1.0, 0.001, 100.0), size("depth", 0.25, 0.0005, 100.0), size("round", 0.0, 0.0, 10.0));
    let (p, indices) = solid(&flat(text, ask.get("style").and_then(Value::as_str).unwrap_or("sans"), height)?, depth, round);
    // Stood up: what was up the page is up, and the front faces -y.
    let tidy = |x: f64| (x * 1e6).round() / 1e6;
    let positions: Vec<f64> = p.chunks(3).flat_map(|c| [tidy(c[0]), tidy(-c[2]), tidy(c[1])]).collect();
    Ok(json!({ "positions": positions, "indices": indices }))
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    fn size(v: &Value) -> ([f64; 3], [f64; 3]) {
        let p: Vec<f64> = v["positions"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect();
        p.chunks(3).fold(([f64::MAX; 3], [f64::MIN; 3]), |(lo, hi), c| ([0, 1, 2].map(|i| lo[i].min(c[i])), [0, 1, 2].map(|i| hi[i].max(c[i]))))
    }
    fn volume(v: &Value) -> f64 {
        let p: Vec<f64> = v["positions"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect();
        let i: Vec<usize> = v["indices"].as_array().unwrap().iter().map(|x| x.as_u64().unwrap() as usize * 3).collect();
        i.chunks(3).map(|t| {
            let [a, b, c] = [0, 1, 2].map(|k| [p[t[k]], p[t[k] + 1], p[t[k] + 2]]);
            (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6.0
        }).sum()
    }
    /// The computers this is tested on have a plain font; one with none says so instead.
    fn has_font() -> bool { super::font("sans").is_some() }

    #[test]
    fn words_stand_on_the_floor_as_tall_and_deep_as_asked() {
        if !has_font() { return }
        let got = super::make(&json!({ "text": "HELLO", "height": 2.0, "depth": 0.5 })).unwrap();
        let (lo, hi) = size(&got);
        assert!(lo[2].abs() < 1e-6 && (hi[2] - 2.0).abs() < 0.12, "{lo:?} {hi:?}");
        assert!((lo[1] + 0.25).abs() < 1e-6 && (hi[1] - 0.25).abs() < 1e-6);
        assert!((lo[0] + hi[0]).abs() < 1e-6 && hi[0] > 2.0);
        assert!(volume(&got) > 0.5);
        let two = size(&super::make(&json!({ "text": "HI\nHELLO", "height": 1.0 })).unwrap());
        assert!((two.1[2] - 2.6).abs() < 0.12, "{two:?}");
    }

    #[test]
    fn rounded_edges_take_a_little_off_and_stay_closed_in_every_style() {
        if !has_font() { return }
        for (style, _) in super::STYLES {
            let ask = |round: f64| super::make(&json!({ "text": "Abg&8 Sé", "style": style, "round": round })).unwrap();
            let (sharp, round) = (ask(0.0), ask(0.015));
            let (a, b) = (volume(&sharp), volume(&round));
            assert!(b > a * 0.9 && b < a * 0.9999, "{style}: {a} {b}");
            assert_eq!(size(&sharp), size(&round), "{style}");
            // A wider edge than the strokes allow is as wide as it can be, never a broken shape.
            assert!(volume(&ask(5.0)) > a * 0.4, "{style}");
        }
    }

    #[test]
    fn what_cannot_be_made_says_why() {
        assert!(super::make(&json!({ "text": "  " })).unwrap_err().contains("Type a word"));
        assert!(super::make(&json!({ "text": "a".repeat(201) })).unwrap_err().contains("200"));
        if has_font() { assert!(super::make(&json!({ "text": "\u{10FFFF}" })).unwrap_err().contains("No font here")) }
    }
}
