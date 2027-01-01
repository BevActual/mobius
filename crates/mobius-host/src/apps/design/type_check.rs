//! Looks over a typeface (docs/agent/type.md): letters the app would leave out, outlines that are no curves, and parts
//! and pairs of letters that are not there. How the file is read is in apps/desktop/src/apps/design/type/type-format.ts.

use crate::apps::{Changed, looked::{self, Found, list, n, quoted, words}};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub fn after_change(c: &Changed) -> Option<String> {
    if c.path.contains(" files/") { return None; }
    looked::json(c, "a typeface", look)
}

fn look(face: &Value) -> Found {
    let mut f = Found::default();
    if !face["glyphs"].is_array() {
        f.wrong("There is no glyphs list, so the typeface is empty.");
        return f;
    }
    let glyphs = list(face, "glyphs");
    let (mut names, mut drawn): (HashSet<&str>, HashMap<char, &str>) = (HashSet::new(), HashMap::new());
    for g in glyphs {
        let name = words(g, "name");
        if name.is_empty() || name.len() > 63 || !name.bytes().all(|b| (0x21..=0x7e).contains(&b)) {
            f.wrong(format!("{} is no name for a glyph, so it is left out: use the letter itself, or a name such as space, Oacute or uni00D3.", quoted(name)));
        } else if !names.insert(name) {
            f.wrong(format!("There are two glyphs called {name}, and the second is left out."));
        }
        for ch in words(g, "chars").chars() {
            if let Some(other) = drawn.insert(ch, name).filter(|o| *o != name) {
                f.wrong(format!("Both {other} and {name} draw the character {ch}."));
            }
        }
    }
    for g in glyphs {
        let name = words(g, "name");
        let Some(advance) = g["advance"].as_f64() else {
            f.wrong(format!("{name} has no advance, its width."));
            continue;
        };
        let (mut left, mut right) = (f64::INFINITY, f64::NEG_INFINITY);
        for (i, c) in list(g, "contours").iter().enumerate() {
            let points = c.as_array().map_or(&[][..], Vec::as_slice);
            let who = format!("{name}'s {} contour", looked::nth(i));
            if points.iter().any(|p| p[0].as_f64().is_none() || p[1].as_f64().is_none()) {
                f.wrong(format!("{who} has a point without an x and a y."));
                continue;
            }
            for p in points.iter().filter(|p| p[2] != "o") {
                left = left.min(p[0].as_f64().unwrap_or(0.0));
                right = right.max(p[0].as_f64().unwrap_or(0.0));
            }
            let on: Vec<usize> = (0..points.len()).filter(|k| points[*k][2] != "o").collect();
            if points.len() < 3 || on.is_empty() {
                f.wrong(format!("{who} has too few points to be a shape."));
                continue;
            }
            // Between two points on the outline: a straight line, or a curve with two points that pull it.
            if let Some((a, _)) = on.iter().enumerate().map(|(k, a)| (*a, (on[(k + 1) % on.len()] + points.len() - a - 1) % points.len())).find(|(_, between)| *between != 0 && *between != 2) {
                f.wrong(format!("{who}: after the point [{}, {}] there have to be two \"o\" points or none before the next one on the outline.", points[a][0], points[a][1]));
            }
        }
        if right > advance + 1.0 && right - advance > advance * 0.25 {
            f.open(format!("{name} is drawn to {} and is {} wide, so it runs into the next letter.", n(right), n(advance)));
        }
        for part in list(g, "components") {
            let of = words(part, "glyph");
            if of == name || !names.contains(of) {
                f.wrong(format!("{name} draws in {}, which is {}.", quoted(of), if of == name { "itself" } else { "not in the typeface" }));
            }
        }
        if left.is_infinite() && list(g, "components").is_empty() && !matches!(words(g, "chars"), "" | "\u{a0}") {
            f.wrong(format!("{name} has nothing drawn."));
        }
    }
    for k in list(face, "kerning") {
        for side in ["left", "right"] {
            if !names.contains(words(k, side)) {
                f.wrong(format!("The pair {} {} has {}, which is not in the typeface, so it is left out.", words(k, "left"), words(k, "right"), quoted(words(k, side))));
            }
        }
    }
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::example;
    use serde_json::json;

    #[test]
    fn what_the_guide_shows_passes() {
        assert_eq!(look(&example(include_str!("../../../../../docs/agent/type.md"))), Found::default());
    }

    #[test]
    fn letters_that_would_not_draw_are_told() {
        let face = json!({ "glyphs": [
            { "name": "A", "chars": "A", "advance": 600, "contours": [[[0, 0], [300, 700, "o"], [600, 0]]] },
            { "name": "A", "chars": "B", "advance": 600, "contours": [[[0, 0], [300, 700], [900, 0]]] },
            { "name": "Aacute", "chars": "Á", "advance": 600, "contours": [], "components": [{ "glyph": "A" }, { "glyph": "acute" }] },
            { "name": "C", "chars": "C", "advance": 500, "contours": [] },
            { "name": "two words", "advance": 500 },
        ], "kerning": [{ "left": "A", "right": "V", "value": -40 }] });
        let found = look(&face);
        let all = found.wrong.join("\n");
        for part in ["two glyphs called A", "A's first contour: after the point [0, 0]", "draws in \"acute\", which is not", "C has nothing drawn", "\"two words\" is no name", "pair A V has \"V\""] {
            assert!(all.contains(part), "{part}\n{all}");
        }
        assert!(found.open[0].contains("drawn to 900 and is 600 wide"), "{found:?}");
    }
}
