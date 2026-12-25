//! A place made by rule (mobius-worlds), as 3D shows it: the ground as one sheet with a picture of what it is made of
//! painted over it, the water's height, and where everything stands.
use base64::Engine as _;
use mobius_worlds::{Paints, Plan, Recipe, Sheet};
use serde_json::{Value, json};

/// The ground's picture, from side to side; twice that where the place is wider than `WIDE` metres, so that its paths stay clear.
const PICTURE: u32 = 1024;
const WIDE: f64 = 300.0;
/// Most things one place shows.
const MOST: usize = 120_000;

/**
 * The place's rules in (a recipe, with the ground's colours in `look`: `grass`, `dry`, `rock`, `sand`, `path`), and out:
 * `{ step, across, heights, picture, water?, grown, houses, lost }`. `heights` are rows from the low corner of a square round
 * 0, 0; `grown` has for each thing that grows its `ids` and `spots`, nine numbers each: x, y, z, turn, size, lean, the
 * way it leans, kind, and 1 when it was put there by hand. `houses` has them the same way: x, y, z, turn, how wide and how
 * deep it is, its floors, its own chance (a whole number, for how it looks), and 1 when put there by hand.
 */
pub fn place(ask: &Value) -> Result<Value, String> {
    let recipe: Recipe = serde_json::from_value(ask.clone()).map_err(|e| format!("These rules do not make a place: {e}."))?;
    let plan = Plan::new(&recipe);
    let [first, last] = plan.squares();
    // The ground whole, from its squares.
    let squares: Vec<_> = (first..=last).flat_map(|j| (first..=last).map(move |i| (i, j))).map(|(i, j)| plan.square(i, j)).collect();
    let step = squares[0].ground.step;
    let [x0, y0] = squares[0].ground.from;
    let across = (-2.0 * x0 / step).round() as usize + 1;
    let mut heights = vec![0.0; across * across];
    for s in &squares {
        let g = &s.ground;
        let (i, j) = (((g.from[0] - x0) / step).round() as usize, ((g.from[1] - y0) / step).round() as usize);
        for b in 0..g.along {
            for a in 0..g.across {
                heights[(j + b) * across + i + a] = (g.heights[b * g.across + a] * 1e4).round() / 1e4;
            }
        }
    }
    let recipe = plan.recipe();
    let mut left = MOST;
    let grown: Vec<Value> = recipe.grows.iter().enumerate().map(|(n, g)| {
        let same = recipe.grows[..n].iter().filter(|o| o.what == g.what).count();
        let mine = |id: &str| id.split('_').nth(3).and_then(|s| s.parse().ok()).unwrap_or(0) == same;
        let (mut ids, mut spots) = (vec![], Vec::<f64>::new());
        for t in squares.iter().flat_map(|s| &s.things).filter(|t| t.what == g.what && mine(&t.id)).take(left) {
            ids.push(t.id.clone());
            spots.extend([t.at[0], t.at[1], t.at[2], t.turn, t.size, t.lean, t.way, f64::from(t.kind), f64::from(u8::from(t.by_hand))].map(|v| (v * 1e4).round() / 1e4));
        }
        left -= ids.len();
        json!({ "what": g.what, "ids": ids, "spots": spots })
    }).collect();
    let houses: Vec<f64> = plan.houses().iter().flat_map(|h| [h.at[0], h.at[1], h.at[2], h.turn, h.wide, h.deep, f64::from(h.floors), f64::from(h.chance), f64::from(u8::from(h.by_hand))]).map(|v| (v * 1e4).round() / 1e4).collect();
    let houses = json!({ "ids": plan.houses().iter().map(|h| h.id.as_str()).collect::<Vec<_>>(), "spots": houses });
    Ok(json!({ "step": step, "across": across, "heights": heights, "picture": picture(&plan, &Sheet { heights: &heights, across, step }, ask.get("look"))?, "water": plan.water(), "grown": grown, "houses": houses, "lost": plan.lost() }))
}

/// What the ground looks like from above, as a PNG in an address; its first row is the far side (y at its most).
fn picture(plan: &Plan, sheet: &Sheet, look: Option<&Value>) -> Result<String, String> {
    let of = |name: &str, or: [u8; 3]| look.and_then(|l| l.get(name)).and_then(Value::as_str).and_then(|s| s.strip_prefix('#')).filter(|h| h.len() == 6).and_then(|h| u32::from_str_radix(h, 16).ok()).map_or(or, |n| [(n >> 16) as u8, (n >> 8) as u8, n as u8]);
    let paints = Paints { grass: of("grass", [79, 125, 48]), dry: of("dry", [131, 150, 63]), rock: of("rock", [125, 122, 116]), sand: of("sand", [210, 178, 122]), path: of("path", [165, 127, 88]) };
    let side = if sheet.step * (sheet.across - 1) as f64 > WIDE { PICTURE * 2 } else { PICTURE };
    let n = side as usize;
    // Rows shared between the cores there are: the picture is most of the work.
    let rows = n.div_ceil(std::thread::available_parallelism().map_or(4, usize::from).min(16));
    let mut pixels = vec![0_u8; n * n * 4];
    std::thread::scope(|s| {
        for (k, part) in pixels.chunks_mut(n * 4 * rows).enumerate() {
            let paints = &paints;
            s.spawn(move || plan.paint(sheet, paints, n, k * rows, part));
        }
    });
    let map = tiny_skia::Pixmap::from_vec(pixels, tiny_skia::IntSize::from_wh(side, side).ok_or("no size")?).ok_or("no picture")?;
    let png = map.encode_png().map_err(|e| e.to_string())?;
    Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_place_comes_with_its_ground_its_picture_and_everything_on_it() {
        let ask = json!({ "chance": 7, "wide": 160, "land": { "form": "hill", "high": 22 }, "water": { "level": 1 }, "paths": [{ "goes": "top" }], "grows": [{ "what": "pines", "apart": 4, "kinds": 4 }, { "what": "pines", "apart": 2, "near": "path" }], "village": { "houses": 9 }, "look": { "grass": "#ffffff" } });
        let made = place(&ask).expect("a place");
        let across = made["across"].as_u64().unwrap() as usize;
        assert_eq!(made["heights"].as_array().unwrap().len(), across * across);
        assert!((made["step"].as_f64().unwrap() * (across - 1) as f64 - 160.0).abs() < 1e-9);
        for k in 0..2 {
            let g = &made["grown"][k];
            let many = g["ids"].as_array().unwrap().len();
            assert!(many > 20, "{k}: {many}");
            assert_eq!(g["spots"].as_array().unwrap().len(), many * 9);
        }
        assert!(made["houses"]["ids"].as_array().unwrap().len() > 5);
        assert_eq!(made["houses"]["spots"].as_array().unwrap().len(), made["houses"]["ids"].as_array().unwrap().len() * 9);
        assert!(made["picture"].as_str().unwrap().starts_with("data:image/png;base64,iVBOR"));
        assert!(place(&json!({ "land": { "form": "moon" } })).is_err());
    }
}
