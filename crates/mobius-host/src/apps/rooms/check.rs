//! Looks over a home (docs/agent/rooms.md): walls that stop short of each other, rooms nobody can get into, names that
//! fall outside every room, doors and windows that don't fit their wall, and furniture that stands in a wall, on other
//! furniture or in front of a door. How the file is read is in apps/desktop/src/apps/rooms/rooms-format.ts.

use super::plan::{self, P, Room, Wall, add, dist, dot, inside, mul, near, sub};
use crate::apps::{Changed, looked::{self, Found, list, n, quoted, words}};
use serde_json::Value;

/// Each kind of furniture with its usual width and depth (rooms-furniture.ts).
pub const FURNITURE: [(&str, f64, f64); 27] = [
    ("sofa", 2.0, 0.9), ("armchair", 0.85, 0.85), ("table", 1.6, 0.9), ("chair", 0.45, 0.5), ("tv-unit", 1.6, 0.4), ("shelves", 0.9, 0.35), ("round-table", 1.2, 1.2),
    ("coffee-table", 1.1, 0.6), ("rug", 2.0, 1.4), ("bed", 0.9, 2.0), ("double-bed", 1.6, 2.0), ("nightstand", 0.45, 0.4), ("wardrobe", 1.0, 0.6), ("desk", 1.4, 0.7),
    ("counter", 2.4, 0.6), ("fridge", 0.6, 0.65), ("cooker", 0.6, 0.6), ("island", 2.0, 0.95), ("stool", 0.38, 0.38), ("bath", 1.7, 0.75), ("shower", 0.9, 0.9),
    ("toilet", 0.38, 0.7), ("basin", 0.55, 0.45), ("plant", 0.9, 0.9), ("floor-lamp", 0.45, 0.45), ("pendant", 0.45, 0.45), ("picture", 0.7, 0.04),
];
/// What lies flat or hangs: it is in nobody's way.
const LIGHT: [&str; 3] = ["rug", "pendant", "picture"];
/// What takes up its floor by itself. Chairs go under tables and a cooker sits in a counter, so those are left out.
const LARGE: [&str; 15] = ["sofa", "armchair", "table", "round-table", "tv-unit", "shelves", "bed", "double-bed", "wardrobe", "desk", "fridge", "island", "bath", "shower", "toilet"];
const SHAPES: [&str; 4] = ["straight", "l", "u", "spiral"];
const ROOFS: [&str; 4] = ["gable", "hip", "shed", "flat"];
/// How far into a wall furniture may reach before it is said.
const SLACK: f64 = 0.06;
/// The floor that has to be free in front of a door.
const STEP: f64 = 0.5;

pub fn after_change(c: &Changed) -> Option<String> {
    looked::json(c, "a home", look)
}

fn point(v: &Value) -> Option<P> {
    let a = v.as_array().filter(|a| a.len() == 2)?;
    Some([a[0].as_f64()?, a[1].as_f64()?])
}

fn place(p: P) -> String {
    format!("[{}, {}]", n(p[0]), n(p[1]))
}

/// An upright box turned on the plan, by its corners in turn.
type Corners = [P; 4];

fn corners(at: P, w: f64, d: f64, turn: f64) -> Corners {
    let (s, c) = turn.to_radians().sin_cos();
    [[-w, -d], [w, -d], [w, d], [-w, d]].map(|[x, y]: P| add(at, [(x * c - y * s) / 2.0, (x * s + y * c) / 2.0]))
}

/// How deep two boxes are in each other; 0 or less when they are apart.
fn overlap(a: &Corners, b: &Corners) -> f64 {
    let mut least = f64::INFINITY;
    for of in [a, b] {
        for i in 0..2 {
            let side = sub(of[i + 1], of[i]);
            let way = mul(side, 1.0 / dot(side, side).sqrt().max(1e-9));
            let reach = |c: &Corners| c.iter().map(|p| dot(*p, way)).fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| (lo.min(v), hi.max(v)));
            let ((a0, a1), (b0, b1)) = (reach(a), reach(b));
            least = least.min(a1.min(b1) - a0.max(b0));
        }
    }
    least
}

/// How far a box reaches out of a floor, and the move that brings it in when a straight push does.
fn out_of(c: &Corners, floor: &[P]) -> (f64, Option<P>) {
    let depth = |c: &Corners| c.iter().filter(|p| !inside(**p, floor)).map(|p| (0..floor.len()).map(|i| near(*p, floor[i], floor[(i + 1) % floor.len()]).0).fold(f64::INFINITY, f64::min)).fold(0.0, f64::max);
    let deep = depth(c);
    let mut push = [0.0, 0.0];
    for i in 0..floor.len() {
        let (a, b) = (floor[i], floor[(i + 1) % floor.len()]);
        let d = mul(sub(b, a), 1.0 / dist(a, b).max(1e-9));
        let way = [-d[1], d[0]];
        let past = c.iter().map(|p| -dot(sub(*p, a), way)).fold(0.0, f64::max);
        // Only a wall it is beside: in a room with corners that go in, the far ones are not in the way.
        if past > 0.0 && past <= deep + 1e-6 {
            push = add(push, mul(way, past));
        }
    }
    let moved = c.map(|p| add(p, push));
    (deep, (depth(&moved) < SLACK).then_some(push))
}

struct Level<'a> {
    id: &'a str,
    name: &'a str,
    z: f64,
    height: f64,
}

struct Opening<'a> {
    id: &'a str,
    wall: usize,
    door: bool,
    from: f64,
    to: f64,
}

fn look(home: &Value) -> Found {
    let mut f = Found::default();
    if !home["walls"].is_array() {
        f.wrong("There is no walls list, so the home is empty.");
        return f;
    }
    looked::ids(home, &[("levels", "level"), ("walls", "wall"), ("openings", "opening"), ("rooms", "room"), ("furniture", "piece of furniture"), ("stairs", "stair")], &mut f);
    let levels: Vec<Level> = list(home, "levels").iter().map(|l| Level { id: words(l, "id"), name: words(l, "name"), z: l["z"].as_f64().unwrap_or(0.0), height: l["height"].as_f64().unwrap_or(2.7) }).collect();
    for (name, one) in [("walls", "Wall"), ("rooms", "Room"), ("furniture", "Furniture"), ("stairs", "Stairs")] {
        for x in list(home, name) {
            let on = words(x, "level");
            if !levels.iter().any(|l| l.id == on) {
                f.wrong(format!("{one} {} is on level {}, which the home does not have.", words(x, "id"), quoted(on)));
            }
        }
    }
    // The ids of the walls in the file's order, with those that can't be drawn left out.
    let mut drawn: Vec<(&Value, Wall)> = Vec::new();
    for w in list(home, "walls") {
        match (point(&w["a"]), point(&w["b"])) {
            (Some(a), Some(b)) if dist(a, b) >= 0.01 => drawn.push((w, Wall { id: words(w, "id").to_owned(), a, b, thickness: w["thickness"].as_f64().unwrap_or(0.15) })),
            _ => f.wrong(format!("Wall {} needs two different ends, a and b, each [x, y]; it is left out.", words(w, "id"))),
        }
    }
    for l in &levels {
        let walls: Vec<Wall> = drawn.iter().filter(|(w, _)| words(w, "level") == l.id).map(|(_, w)| Wall { id: w.id.clone(), ..*w }).collect();
        let openings = openings(home, &drawn, &walls, l, &mut f);
        let gaps = short_ends(&walls, &mut f);
        let rooms = plan::rooms(&walls);
        named(home, l, &walls, &rooms, &openings, gaps, &mut f);
        furnished(home, l, &walls, &rooms, &openings, &mut f);
    }
    for o in list(home, "openings") {
        let on = words(o, "wall");
        if !drawn.iter().any(|(_, w)| w.id == on) {
            f.wrong(format!("The {} {} is in wall {}, which the home does not have, so it is left out.", words(o, "kind"), words(o, "id"), quoted(on)));
        }
        looked::one_of(o, "kind", &["door", "window"], &format!("Opening {}", words(o, "id")), &mut f);
    }
    for s in list(home, "stairs") {
        let who = format!("Stairs {}", words(s, "id"));
        looked::one_of(s, "shape", &SHAPES, &who, &mut f);
        if let Some(on) = levels.iter().find(|l| l.id == words(s, "level"))
            && !levels.iter().any(|l| l.z > on.z)
        {
            f.wrong(format!("{who} start on {}, and there is no level above it to go to.", on.name));
        }
    }
    if home["roof"].is_object() {
        looked::one_of(&home["roof"], "kind", &ROOFS, "The roof", &mut f);
    }
    f
}

/// The doors and windows in a level's walls, with what is wrong with how they sit.
fn openings<'a>(home: &'a Value, drawn: &[(&Value, Wall)], walls: &[Wall], l: &Level, f: &mut Found) -> Vec<Opening<'a>> {
    let mut all: Vec<Opening> = Vec::new();
    for o in list(home, "openings") {
        let Some(k) = walls.iter().position(|w| w.id == words(o, "wall")) else { continue };
        let door = words(o, "kind") != "window";
        let (wide, high, low) = if door { (0.9, 2.1, 0.0) } else { (1.2, 1.2, 0.9) };
        let num = |k: &str, d: f64| o[k].as_f64().unwrap_or(d);
        let long = dist(walls[k].a, walls[k].b);
        let (width, at) = (num("width", wide), num("at", long / 2.0));
        let who = format!("The {} {}", if door { "door" } else { "window" }, words(o, "id"));
        if width > long {
            f.wrong(format!("{who} is {} m wide, and its wall {} is {} m long.", n(width), walls[k].id, n(long)));
        } else if at - width / 2.0 < -0.005 || at + width / 2.0 > long + 0.005 {
            f.wrong(format!("{who} runs off the end of wall {}, which is {} m long: at can be {} to {}.", walls[k].id, n(long), n(width / 2.0), n(long - width / 2.0)));
        }
        let top = num("sill", low) + num("height", high);
        let wall_high = drawn.iter().find(|(_, w)| w.id == walls[k].id).and_then(|(w, _)| w["height"].as_f64()).unwrap_or(l.height);
        if top > wall_high + 0.005 {
            f.wrong(format!("{who} reaches {} m up, above its wall of {} m.", n(top), n(wall_high)));
        }
        let one = Opening { id: words(o, "id"), wall: k, door, from: at - width / 2.0, to: at + width / 2.0 };
        if let Some(other) = all.iter().find(|x| x.wall == k && x.to.min(one.to) - x.from.max(one.from) > 0.005) {
            f.wrong(format!("{who} overlaps {} in wall {}: give each its own part of the wall.", other.id, walls[k].id));
        }
        all.push(one);
    }
    all
}

/// Wall ends that stop just short of another wall, so no room closes there.
fn short_ends(walls: &[Wall], f: &mut Found) -> usize {
    let mut short = 0;
    for (i, w) in walls.iter().enumerate() {
        let meets = |p: P| walls.iter().enumerate().any(|(j, o)| j != i && near(p, o.a, o.b).0 < plan::EPS);
        for (name, p) in [("a", w.a), ("b", w.b)] {
            if meets(p) { continue; }
            // A wall it already meets is not what it was going to: a short stub stands near the wall it starts from.
            let Some((d, _, at, o)) = walls.iter().enumerate().filter(|(j, o)| *j != i && near(w.a, o.a, o.b).0 >= plan::EPS && near(w.b, o.a, o.b).0 >= plan::EPS).map(|(_, o)| { let (d, t, at) = near(p, o.a, o.b); (d, t, at, o) }).min_by(|x, y| x.0.total_cmp(&y.0)) else { continue };
            if d < 0.35 {
                short += 1;
                let at = [o.a, o.b].into_iter().find(|e| dist(*e, p) < 0.35).unwrap_or(at);
                f.wrong(format!("Wall {}'s end {name} at {} stops {} m short of wall {}, so no room closes there. Put it on {}.", w.id, place(p), n(d), o.id, place(at)));
            }
        }
    }
    short
}

/// The rooms, their names and the ways into them.
fn named(home: &Value, l: &Level, walls: &[Wall], rooms: &[Room], openings: &[Opening], gaps: usize, f: &mut Found) {
    let labels: Vec<(&str, Option<P>)> = list(home, "rooms").iter().filter(|r| words(r, "level") == l.id).map(|r| (words(r, "name"), point(&r["at"]))).collect();
    // The smallest room a point is in, as the app names them.
    let of = |p: P| rooms.iter().enumerate().filter(|(_, r)| inside(p, &r.outline)).min_by(|(_, x), (_, y)| plan::area(&x.floor).total_cmp(&plan::area(&y.floor))).map(|(i, _)| i);
    let mut name_of: Vec<Option<&str>> = vec![None; rooms.len()];
    for (name, at) in labels {
        let Some(at) = at else {
            f.wrong(format!("Room {} has no point at, so it is left out.", quoted(name)));
            continue;
        };
        match of(at) {
            None => f.wrong(format!("{}'s point {} is in no closed room, so the name does not show.{}", quoted(name), place(at), if gaps > 0 { " The walls above are likely why." } else { " Close walls round it, or move the point into its room." })),
            Some(i) => match name_of[i] {
                Some(other) => f.wrong(format!("{} and {} are the same room: no wall is between them, so only {} shows.", quoted(other), quoted(name), quoted(other))),
                None => name_of[i] = Some(name),
            },
        }
    }
    for (r, name) in rooms.iter().zip(&name_of) {
        let who = name.map_or_else(|| format!("The room round {}", place(plan::middle(&r.floor).map(|v| (v * 10.0).round() / 10.0))), |s| quoted(s));
        if name.is_none() {
            f.open(format!("{who} ({} m²) has no name.", n((plan::area(&r.floor) * 10.0).round() / 10.0)));
        }
        let way_in = openings.iter().filter(|o| o.door && r.sides.contains(&o.wall)).any(|o| {
            let w = &walls[o.wall];
            let p = add(w.a, mul(sub(w.b, w.a), f64::midpoint(o.from, o.to) / dist(w.a, w.b)));
            (0..r.outline.len()).any(|i| near(p, r.outline[i], r.outline[(i + 1) % r.outline.len()]).0 < 0.01)
        });
        if !way_in {
            f.open(format!("{who} has no door."));
        }
    }
}

fn furnished(home: &Value, l: &Level, walls: &[Wall], rooms: &[Room], openings: &[Opening], f: &mut Found) {
    let mut large: Vec<(String, Corners)> = Vec::new();
    for p in list(home, "furniture").iter().filter(|p| words(p, "level") == l.id) {
        let (id, kind) = (words(p, "id"), words(p, "kind"));
        let who = format!("The {} {id}", kind.replace('-', " "));
        let Some((_, w, d)) = FURNITURE.iter().find(|(k, ..)| *k == kind) else {
            f.wrong(format!("Furniture {id} is a {}, which Rooms does not have, so it is left out. The kinds are {}.", quoted(kind), looked::or(&FURNITURE.map(|(k, ..)| k))));
            continue;
        };
        let Some(at) = point(&p["at"]) else {
            f.wrong(format!("{who} has no point at, so it is left out."));
            continue;
        };
        let (w, d) = (p["w"].as_f64().unwrap_or(*w), p["d"].as_f64().unwrap_or(*d));
        if LIGHT.contains(&kind) { continue; }
        let box_ = corners(at, w, d, p["turn"].as_f64().unwrap_or(0.0));
        match rooms.iter().filter(|r| inside(at, &r.outline)).min_by(|x, y| plan::area(&x.floor).total_cmp(&plan::area(&y.floor))) {
            None if rooms.is_empty() => {}
            None => f.open(format!("{who} at {} is in no room.", place(at))),
            Some(r) => {
                let (deep, push) = out_of(&box_, &r.floor);
                if deep > SLACK {
                    f.wrong(match push {
                        Some(push) => format!("{who} stands {} m into a wall: move it to {}.", n((deep * 100.0).round() / 100.0), place(add(at, push).map(|v| (v * 100.0).round() / 100.0))),
                        None => format!("{who} ({} × {} m, turn {}) does not fit where it is: it goes {} m into a wall. Move or turn it, or choose a smaller one.", n(w), n(d), n(p["turn"].as_f64().unwrap_or(0.0)), n((deep * 100.0).round() / 100.0)),
                    });
                }
            }
        }
        for o in openings.iter().filter(|o| o.door) {
            let wall = &walls[o.wall];
            let long = dist(wall.a, wall.b);
            let way = mul(sub(wall.b, wall.a), 1.0 / long);
            let mid = add(wall.a, mul(way, f64::midpoint(o.from, o.to)));
            // The wall itself and a step on both sides of it, as wide as the door less a little.
            let free = corners(mid, o.to - o.from - 0.1, wall.thickness + 2.0 * STEP, way[1].atan2(way[0]).to_degrees());
            if overlap(&box_, &free) > 0.05 {
                f.wrong(format!("{who} stands in front of the door {}: keep {} m free on both sides of it.", o.id, n(STEP)));
            }
        }
        if LARGE.contains(&kind) {
            if let Some((other, _)) = large.iter().find(|(_, o)| overlap(&box_, o) > 0.1) {
                f.wrong(format!("{who} and {} stand in the same place: move one.", other.replacen("The", "the", 1)));
            }
            large.push((who, box_));
        }
    }
}

/// The floor areas of the rooms its walls close round, level by level, to a tenth of a square metre.
pub fn areas(home: &Value) -> Vec<f64> {
    let mut levels: Vec<&str> = list(home, "levels").iter().map(|l| words(l, "id")).collect();
    levels.dedup();
    levels.iter().flat_map(|level| {
        let walls: Vec<Wall> = list(home, "walls").iter().filter(|w| words(w, "level") == *level).filter_map(|w| {
            let (a, b) = (point(&w["a"])?, point(&w["b"])?);
            (dist(a, b) >= 0.01).then(|| Wall { id: words(w, "id").to_owned(), a, b, thickness: w["thickness"].as_f64().unwrap_or(0.15) })
        }).collect();
        plan::rooms(&walls).iter().map(|r| (plan::area(&r.floor) * 10.0).round() / 10.0).collect::<Vec<_>>()
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::example;
    use serde_json::json;

    fn guide() -> Value {
        example(include_str!("../../../../../docs/agent/rooms.md"))
    }

    #[test]
    fn the_kinds_and_sizes_are_the_apps_own() {
        let ours = include_str!("../../../../../apps/desktop/src/apps/rooms/rooms-furniture.ts");
        for (kind, w, d) in FURNITURE {
            let line = ours.lines().find(|l| l.trim_start().trim_start_matches('\'').strip_prefix(kind).is_some_and(|r| r.trim_start_matches('\'').starts_with(": { name:"))).unwrap_or_else(|| panic!("{kind} is not in Rooms"));
            let size = |k: &str| line.split_once(&format!(" {k}: ")).unwrap().1.split(',').next().unwrap().parse::<f64>().unwrap();
            assert_eq!((size("w"), size("d")), (w, d), "{kind}");
        }
        assert_eq!(ours.lines().filter(|l| l.contains(": { name: '")).count(), FURNITURE.len());
    }

    #[test]
    fn the_rooms_are_found_as_the_app_finds_them() {
        let home = guide();
        let walls: Vec<Wall> = list(&home, "walls").iter().map(|w| Wall { id: words(w, "id").into(), a: point(&w["a"]).unwrap(), b: point(&w["b"]).unwrap(), thickness: w["thickness"].as_f64().unwrap() }).collect();
        let mut floors: Vec<String> = plan::rooms(&walls).iter().map(|r| format!("{:.3}", plan::area(&r.floor))).collect();
        floors.sort();
        // 3.875 and 1.875 m by 3.85: what is between the walls' faces.
        assert_eq!(floors, ["14.919", "7.219"]);
    }

    #[test]
    fn what_the_guide_shows_passes() {
        let mut home = guide();
        // The example's stairs are there to show how they are written: it has one level.
        assert_eq!(look(&home).wrong, ["Stairs s1 start on Ground floor, and there is no level above it to go to."]);
        home["stairs"] = json!([]);
        assert_eq!(look(&home), Found::default());
    }

    #[test]
    fn a_wall_that_stops_short_is_told_with_where_it_goes() {
        let mut home = guide();
        home["walls"][4]["b"] = json!([4, 3.8]);
        let found = look(&home).wrong;
        assert_eq!(found[0], "Wall w5's end b at [4, 3.8] stops 0.2 m short of wall w3, so no room closes there. Put it on [4, 4].");
        assert!(found.iter().any(|s| s.contains("\"Living room\" and \"Study\" are the same room")), "{found:?}");
        // A short stub on purpose, and a wall with a wide way through beside it, are nobody's mistake.
        let mut home = guide();
        home["stairs"] = json!([]);
        home["walls"].as_array_mut().unwrap().push(json!({ "id": "w6", "level": "l1", "a": [0, 1], "b": [0.3, 1], "thickness": 0.1 }));
        assert_eq!(look(&home), Found::default());
    }

    #[test]
    fn furniture_and_doors_in_the_way_are_told() {
        let mut home = guide();
        home["stairs"] = json!([]);
        home["openings"][0]["at"] = json!(5.8);
        home["openings"].as_array_mut().unwrap().push(json!({ "id": "o4", "wall": "w3", "kind": "window", "at": 3.5, "width": 1.2 }));
        home["openings"].as_array_mut().unwrap().push(json!({ "id": "o5", "wall": "w9", "kind": "door", "at": 1 }));
        home["furniture"] = json!([
            { "id": "f1", "level": "l1", "kind": "sofa", "at": [2, 3.8] },
            { "id": "f2", "level": "l1", "kind": "wardrobe", "at": [4.5, 2] },
            { "id": "f3", "level": "l1", "kind": "television", "at": [1, 1] },
            { "id": "f4", "level": "l1", "kind": "coffee-table", "at": [2, 2] },
            { "id": "f5", "level": "l1", "kind": "bed", "at": [2, 3] },
            { "id": "f6", "level": "l2", "kind": "bed", "at": [2, 3] },
        ]);
        let all = look(&home).wrong.join("\n");
        for part in ["door o1 runs off the end of wall w1, which is 6 m long: at can be 0.45 to 5.55", "window o4 overlaps o3", "o5 is in wall \"w9\"", "sofa f1 stands 0.33 m into a wall: move it to [2, 3.47]", "wardrobe f2 stands in front of the door o2", "a \"television\", which Rooms does not have", "bed f5 and the sofa f1 stand in the same place", "f6 is on level \"l2\""] {
            assert!(all.contains(part), "{part}\n{all}");
        }
    }

    #[test]
    fn a_room_with_no_way_in_is_asked_about() {
        let mut home = guide();
        home["stairs"] = json!([]);
        home["openings"] = json!([{ "id": "o1", "wall": "w1", "kind": "door", "at": 1.2 }]);
        home["rooms"] = json!([{ "id": "r1", "level": "l1", "name": "Living room", "at": [2, 2] }]);
        assert_eq!(look(&home), Found { wrong: vec![], open: vec!["The room round [5, 2] (7.2 m²) has no name.".into(), "The room round [5, 2] has no door.".into()] });
    }
}
