//! Looks over a board (boards/<folder>/<board>.json): things the app would leave out or draw as something else, arrows
//! that join nothing, and things drawn on top of each other. How the file is read is in
//! apps/desktop/src/apps/whiteboard/board-format.ts.

use crate::apps::{Changed, looked::{self, Found, list, quoted, words}};
use serde_json::Value;
use std::collections::HashMap;

pub const COLOURS: [&str; 9] = ["yellow", "orange", "pink", "green", "blue", "purple", "grey", "white", "ink"];
pub const SHAPES: [&str; 7] = ["rect", "ellipse", "diamond", "pill", "data", "database", "document"];
const TYPES: [&str; 7] = ["sticky", "shape", "text", "arrow", "section", "image", "ink"];

pub fn after_change(c: &Changed) -> Option<String> {
    let beside = c.path.rsplit_once('/').map_or("", |(dir, _)| dir);
    looked::json(c, "a board", |board| look(board, &|src| c.root.join(src).is_file() || c.root.join(beside).join(src).is_file()))
}

struct Placed {
    who: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

fn look(board: &Value, exists: &dyn Fn(&str) -> bool) -> Found {
    let mut f = Found::default();
    if !board["items"].is_array() {
        f.wrong("There is no items list, so the board is empty.");
        return f;
    }
    looked::ids(board, &[("items", "item")], &mut f);
    let items = list(board, "items");
    let kind = |x: &Value| x["type"].as_str().unwrap_or("sticky").to_owned();
    let boxed: HashMap<&str, String> = items.iter().filter(|x| !matches!(kind(x).as_str(), "arrow" | "ink")).map(|x| (words(x, "id"), kind(x))).collect();
    let mut boxes: Vec<Placed> = Vec::new();
    for x in items {
        let (id, kind) = (words(x, "id"), kind(x));
        let text = words(x, "text");
        let who = if text.is_empty() { format!("{kind} {id}") } else { format!("{kind} {id} ({})", quoted(text)) };
        if !TYPES.contains(&kind.as_str()) {
            f.wrong(format!("{who} is left out: the types are {}.", looked::or(&TYPES)));
            continue;
        }
        looked::one_of(x, "color", &COLOURS, &who, &mut f);
        match kind.as_str() {
            "arrow" => {
                for end in ["from", "to"] {
                    let at = words(x, end);
                    if !boxed.contains_key(at) {
                        f.wrong(format!("Arrow {id} goes {end} {}, which is not on the board, so it is left out.", quoted(at)));
                    }
                }
                if !words(x, "from").is_empty() && words(x, "from") == words(x, "to") {
                    f.wrong(format!("Arrow {id} goes from {} to itself, so it is left out.", words(x, "from")));
                }
                continue;
            }
            "ink" => continue,
            "shape" => looked::one_of(x, "shape", &SHAPES, &who, &mut f),
            "image" => match words(x, "src") {
                "" => f.wrong(format!("{who} has no src, so it is left out.")),
                src if !exists(src) => f.wrong(format!("{who} shows {src}, which is not there.")),
                _ => {}
            },
            _ => {}
        }
        if x["x"].as_f64().is_none() || x["y"].as_f64().is_none() {
            f.wrong(format!("{who} has no x and y, so it is drawn at 0, 0."));
            continue;
        }
        if matches!(kind.as_str(), "sticky" | "shape" | "image") {
            let (w, h) = match kind.as_str() { "sticky" => (180.0, 180.0), "shape" => (200.0, 120.0), _ => (320.0, 240.0) };
            let num = |k: &str, d: f64| x[k].as_f64().unwrap_or(d);
            boxes.push(Placed { who, x: num("x", 0.0), y: num("y", 0.0), w: num("w", w), h: num("h", h) });
        }
    }
    for (i, b) in boxes.iter().enumerate() {
        for a in &boxes[..i] {
            let (ox, oy) = ((a.x + a.w).min(b.x + b.w) - a.x.max(b.x), (a.y + a.h).min(b.y + b.h) - a.y.max(b.y));
            // A corner over a corner is how people pin notes; a third of one hidden is not.
            if ox > 0.0 && oy > 0.0 && ox * oy > (a.w * a.h).min(b.w * b.h) * 0.3 {
                let (right, down) = (a.x + a.w + 20.0, a.y + a.h + 20.0);
                f.wrong(format!("{} lies on top of {}. Move it clear: x {} or y {} is free of it.", b.who, a.who, looked::n(right), looked::n(down)));
            } else if ox > 8.0 && oy > 8.0 {
                let (right, down) = (a.x + a.w + 20.0, a.y + a.h + 20.0);
                f.open(format!("{} lies over the edge of {}: x {} or y {} is free of it.", b.who, a.who, looked::n(right), looked::n(down)));
            }
        }
    }
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_plain_board_passes() {
        let board = json!({ "version": 1, "items": [
            { "id": "k", "type": "section", "x": -40, "y": -60, "w": 800, "h": 400, "color": "grey", "text": "Plan" },
            { "id": "s1", "type": "sticky", "x": 0, "y": 0, "w": 180, "h": 180, "color": "yellow", "text": "Walkable" },
            { "id": "b1", "type": "shape", "shape": "diamond", "x": 300, "y": 0, "w": 200, "h": 120, "color": "blue", "text": "Under $6k?" },
            { "id": "a1", "type": "arrow", "from": "s1", "to": "b1", "route": "elbow" },
            { "id": "i1", "type": "ink", "color": "ink", "points": [[0, 0], [10, 4]] },
        ] });
        assert_eq!(look(&board, &|_| true), Found::default());
    }

    #[test]
    fn what_would_not_show_is_told() {
        let board = json!({ "items": [
            { "id": "s1", "type": "sticky", "x": 0, "y": 0, "color": "red", "text": "One" },
            { "id": "s2", "type": "sticky", "x": 20, "y": 10, "text": "Two" },
            { "id": "s3", "type": "note", "text": "Three" },
            { "id": "s4", "type": "shape", "shape": "circle", "x": 900, "y": 0 },
            { "id": "s5", "type": "image", "x": 2000, "y": 0, "src": "Plan files/a.png" },
            { "id": "a1", "type": "arrow", "from": "s1", "to": "s9" },
        ] });
        let all = look(&board, &|_| false).wrong.join("\n");
        for part in ["color can't be \"red\"", "sticky s2 (\"Two\") lies on top of sticky s1 (\"One\"). Move it clear: x 200 or y 200", "note s3 (\"Three\") is left out", "shape can't be \"circle\"", "Plan files/a.png, which is not there", "goes to \"s9\", which is not on the board"] {
            assert!(all.contains(part), "{part}\n{all}");
        }
        // Over an edge alone it may be meant, and touching is clear.
        let two = |x: u32| look(&json!({ "items": [{ "id": "s1", "type": "sticky", "x": 0, "y": 0, "text": "One" }, { "id": "s2", "type": "sticky", "x": x, "y": 0, "text": "Two" }] }), &|_| true);
        assert!(two(160).wrong.is_empty() && two(160).open[0].contains("over the edge of sticky s1 (\"One\"): x 200 or y 200"));
        assert_eq!(two(180), Found::default());
    }
}
