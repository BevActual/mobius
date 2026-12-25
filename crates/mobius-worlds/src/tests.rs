#![allow(clippy::unwrap_used)]
use super::*;
use std::collections::BTreeMap;

fn forest() -> Recipe {
    serde_json::from_value(serde_json::json!({
        "chance": 7, "wide": 200, "land": { "form": "hill", "high": 24 }, "water": { "level": 0.5 },
        "paths": [{ "goes": "top" }, { "goes": "along", "wide": 1.2 }],
        "grows": [{ "what": "pines", "apart": 3.5, "thick": 0.8, "kinds": 4 }, { "what": "rocks", "apart": 9, "near": "path", "within": 12 }],
    }))
    .unwrap()
}
fn all(p: &Plan) -> Vec<Thing> {
    p.things([-1e4, -1e4], [1e4, 1e4])
}
fn by_squares(p: &Plan) -> Vec<Thing> {
    let [a, b] = p.squares();
    let mut out: Vec<Thing> = (a..=b).flat_map(|j| (a..=b).map(move |i| (i, j))).flat_map(|(i, j)| p.square(i, j).things).collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

#[test]
fn a_place_is_the_same_whole_or_in_squares() {
    let plan = Plan::new(&forest());
    let (whole, squares) = (all(&plan), by_squares(&plan));
    assert!(whole.len() > 500, "{}", whole.len());
    assert_eq!(whole, squares);
    assert_eq!(whole, all(&Plan::new(&forest())));
    // Each is inside the square it came with.
    for t in plan.square(0, -1).things {
        assert!(t.at[0] >= 0.0 && t.at[0] < 64.0 && t.at[1] >= -64.0 && t.at[1] < 0.0);
    }
}

#[test]
fn neighbouring_squares_share_their_edge() {
    let plan = Plan::new(&forest());
    let (a, b) = (plan.square(0, 0).ground, plan.square(1, 0).ground);
    for row in 0..a.along {
        assert_eq!(a.heights[row * a.across + a.across - 1], b.heights[row * b.across]);
    }
    // What is stood on is what is drawn.
    let (x, y) = (a.from[0] + a.step * 3.25, a.from[1] + a.step * 5.75);
    let at = |i: usize, j: usize| a.heights[j * a.across + i];
    let drawn = at(3, 5) + (at(3, 6) - at(3, 5)) * 0.75 + (at(4, 6) - at(3, 6)) * 0.25;
    assert!((plan.height(x, y) - drawn).abs() < 1e-9);
}

#[test]
fn things_keep_apart_off_paths_and_out_of_the_water() {
    let plan = Plan::new(&forest());
    let pines: Vec<Thing> = all(&plan).into_iter().filter(|t| t.what == "pines").collect();
    for (k, a) in pines.iter().enumerate() {
        assert!(a.at[2] > 0.5 + 0.3);
        assert!(plan.nearest(a.at[0], a.at[1]).is_none_or(|p| p.0 >= 1.0));
        for b in &pines[k + 1..] {
            assert!((a.at[0] - b.at[0]).powi(2) + (a.at[1] - b.at[1]).powi(2) >= 3.5 * 3.5 - 1e-9);
        }
    }
}

#[test]
fn what_was_changed_by_hand_stays_when_a_rule_changes() {
    let first = all(&Plan::new(&forest()));
    let (moved, gone) = (&first[10], &first[20]);
    let mut r = forest();
    let clear = first.iter().find(|t| t.what == "pines" && t.at[0].abs() < 60.0 && t.at[1].abs() < 60.0 && t.id != moved.id).unwrap().at;
    r.hand.moved = BTreeMap::from([(moved.id.clone(), [70.0, 71.0])]);
    r.hand.gone = vec![gone.id.clone()];
    r.hand.dabs = vec![Dab { at: [clear[0], clear[1]], r: 8.0, more: false, what: None }];
    for (high, thick) in [(24.0, 0.8), (48.0, 0.8), (24.0, 1.0)] {
        r.land.high = high;
        r.grows[0].thick = thick;
        let plan = Plan::new(&r);
        let now = all(&plan);
        assert_eq!(now, by_squares(&plan));
        let there = now.iter().find(|t| t.id == moved.id).unwrap();
        assert!(there.by_hand && there.at[0] == 70.0 && there.at[1] == 71.0);
        assert!(!now.iter().any(|t| t.id == gone.id));
        assert!(!now.iter().any(|t| !t.by_hand && (t.at[0] - clear[0]).hypot(t.at[1] - clear[1]) < 8.0));
    }
    // More pines are the same ones and others between them.
    let mut more = forest();
    more.grows[0].thick = 1.0;
    let more: Vec<String> = all(&Plan::new(&more)).into_iter().map(|t| t.id).collect();
    assert!(first.iter().all(|t| more.contains(&t.id)));
}

#[test]
fn a_hand_change_that_lost_its_ground_is_said() {
    let first = all(&Plan::new(&forest()));
    let mut r = forest();
    r.hand.moved = BTreeMap::from([(first[0].id.clone(), [500.0, 0.0]), (first[1].id.clone(), [0.0, 0.0])]);
    r.hand.stands = vec![[10.0, 10.0, 3.0]];
    let lost = Plan::new(&r).lost();
    assert_eq!(lost.len(), 1);
    assert_eq!(lost[0].why, "outside");
    r.water = Some(Water { level: 300.0 });
    assert_eq!(Plan::new(&r).lost().iter().filter(|l| l.why == "water").count(), 2);
}

#[test]
fn a_path_goes_to_the_top_and_over_the_edges_of_squares() {
    let plan = Plan::new(&forest());
    let end = *plan.tracks()[0].points.last().unwrap();
    let highest = (-90..=90).flat_map(|x| (-90..=90).map(move |y| (x, y))).map(|(x, y)| plan.height(f64::from(x), f64::from(y))).fold(f64::MIN, f64::max);
    assert!(highest - end[2] < 2.0, "{end:?} {highest}");
    let [a, b] = plan.squares();
    let mut crossings = 0;
    for j in a..=b {
        for i in a..b {
            let (here, there) = (plan.square(i, j).crossings, plan.square(i + 1, j).crossings);
            let places = |c: &[Crossing], e: Edge| { let mut v: Vec<i64> = c.iter().filter(|c| c.edge == e).map(|c| (c.at * 1000.0).round() as i64).collect(); v.sort_unstable(); v };
            assert_eq!(places(&here, Edge::East), places(&there, Edge::West));
            crossings += here.iter().filter(|c| c.edge == Edge::East).count();
        }
    }
    assert!(crossings >= 3, "{crossings}");
}

#[test]
fn every_form_of_land_has_dry_ground_and_the_height_asked_for() {
    for form in ["hill", "hills", "valley", "bay", "island", "flat"] {
        let r: Recipe = serde_json::from_value(serde_json::json!({ "land": { "form": form, "high": 20 }, "water": { "level": 0 }, "paths": [{}], "chance": 3 })).unwrap();
        let plan = Plan::new(&r);
        let h: Vec<f64> = (-19..=19).flat_map(|x| (-19..=19).map(move |y| (x, y))).map(|(x, y)| plan.height(f64::from(x) * 4.0, f64::from(y) * 4.0)).collect();
        let (low, high) = h.iter().fold((f64::MAX, f64::MIN), |a, v| (a.0.min(*v), a.1.max(*v)));
        println!("{form}: {low:.1} to {high:.1}");
        assert!(high > if form == "flat" { 0.2 } else { 9.0 } && high < 34.0, "{form}: {low} to {high}");
    }
}

#[test]
fn a_village_stands_beside_its_streets_on_level_ground() {
    for form in ["hill", "valley", "bay", "flat"] {
        let mut r: Recipe = serde_json::from_value(serde_json::json!({ "land": { "form": form, "high": 20 }, "wide": 240, "water": { "level": if form == "flat" { -5 } else { 0 } }, "paths": [{ "goes": "along" }], "chance": 3, "village": { "houses": 30 }, "grows": [{ "what": "pines", "apart": 3 }] })).unwrap();
        let plan = Plan::new(&r);
        let houses = plan.houses().to_vec();
        println!("{form}: {} houses", houses.len());
        assert!(houses.len() >= 15, "{form}: {}", houses.len());
        for (k, h) in houses.iter().enumerate() {
            assert!(form == "flat" || h.at[2] > 0.5);
            // Beside a street, facing it; its own ground level.
            let front = [h.at[0] + (h.deep / 2.0 + 2.0) * h.turn.sin(), h.at[1] - (h.deep / 2.0 + 2.0) * h.turn.cos()];
            assert!(plan.nearest(front[0], front[1]).unwrap().0 < 3.0, "{h:?}");
            assert!((plan.height(h.at[0] + 1.0, h.at[1] - 1.0) - h.at[2]).abs() < 0.3);
            for o in &houses[k + 1..] {
                assert!((h.at[0] - o.at[0]).hypot(h.at[1] - o.at[1]) > 6.0);
            }
        }
        // The same from its squares, and nothing grows through a house.
        let [a, b] = plan.squares();
        let mut parts: Vec<House> = (a..=b).flat_map(|j| (a..=b).map(move |i| (i, j))).flat_map(|(i, j)| plan.square(i, j).houses).collect();
        let mut whole = houses.clone();
        parts.sort_by(|a, b| a.id.cmp(&b.id));
        whole.sort_by(|a, b| a.id.cmp(&b.id));
        assert_eq!(parts, whole);
        assert!(all(&plan).iter().all(|t| houses.iter().all(|h| h.off(t.at[0], t.at[1]) > 0.5)));
        // One moved and one taken away: the others stay, and so do both when the land changes.
        r.hand.moved = BTreeMap::from([(houses[2].id.clone(), [houses[2].at[0] + 1.0, houses[2].at[1]])]);
        r.hand.gone = vec![houses[5].id.clone()];
        let now = Plan::new(&r).houses().to_vec();
        assert_eq!(now.len(), houses.len() - 1);
        assert!(now.iter().any(|h| h.by_hand && h.id == houses[2].id && h.chance == houses[2].chance && h.wide == houses[2].wide));
        assert!(houses.iter().enumerate().all(|(k, h)| k == 2 || k == 5 || now.contains(h)));
        r.land.high = 24.0;
        let high = Plan::new(&r).houses().to_vec();
        assert!(high.iter().any(|h| h.by_hand) && !high.iter().any(|h| h.id == houses[5].id));
    }
}

/// One square added up. The same on every computer: a different number on one of them is a sum that is not worked out
/// the same way there. It changes when the rules do, and then [`VERSION`] has to as well, once places are in people's files.
#[test]
fn a_square_comes_to_the_same_number_everywhere() {
    let s = Plan::new(&forest()).square(-1, 0);
    let bits = |a: u64, v: f64| (a ^ v.to_bits()).wrapping_mul(0x0100_0000_01b3);
    let sum = s.ground.heights.iter().copied().chain(s.things.iter().flat_map(|t| [t.at[0], t.at[1], t.at[2], t.turn, t.size, t.lean])).fold(0xcbf2_9ce4_8422_2325, bits);
    assert_eq!(sum, 0xb090_c849_1764_c4af, "{sum:#x}");
}
