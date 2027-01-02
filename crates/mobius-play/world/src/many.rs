//! A field with as many things in it as asked for, made from a game's own kinds: for measuring, never for playing.
use crate::files::{Body, Does, Kind, Look, Material, Object, Pack, Shape, Stands};

/// The game with `count` more things standing on a wide field under it, `falling` in every hundred of them loose.
pub fn many(pack: &Pack, count: usize, falling: usize) -> Pack {
    let mut pack = pack.clone();
    let wide = (count as f64).sqrt().ceil() as usize;
    let (apart, low, half) = (2.6, -14.0, pack.game.square / 2.0);
    let ground = Object { name: "Field".into(), kind: Shape::Cube, at: [0.0, 0.0, -0.5], turn: [0.0; 3], scale: [half, half, 0.5], material: Material { colour: "#7a9a5a".into(), rough: 0.95, ..Material::default() }, smooth: false, mesh: None, modifiers: Vec::new(), lit: None };
    pack.add_kind("field", Kind { version: 1, name: "Field".into(), look: Look { objects: vec![ground], ..Look::default() }, body: Body { does: Does::Stays, ..Body::default() }, mind: None, drive: None, hearts: None, can: Vec::new(), feels: Default::default() });
    let (loose, still): (Vec<String>, Vec<String>) = ["tree", "rock", "bush", "crate"].iter().filter(|k| pack.kind(k).is_some()).map(|k| (*k).to_owned()).partition(|k| pack.kind(k).is_some_and(|k| pack.kinds[k].body.does == Does::Falls));
    let put = |pack: &mut Pack, id: String, kind: &str, at: [f64; 3], turn: f64, size: f64| {
        let square = pack.square_of(at.into());
        pack.squares.entry(square).or_default().push(Stands { id, kind: kind.into(), at, turn: [0.0, 0.0, turn], size, travels: None, round: Vec::new(), ground: Vec::new(), held: None });
    };
    let side = wide as f64 * apart / 2.0;
    let edge = (side / pack.game.square).ceil() as i32;
    for x in -edge..edge { for y in -edge..edge { put(&mut pack, format!("field {x} {y}"), "field", [(f64::from(x) + 0.5) * half * 2.0, (f64::from(y) + 0.5) * half * 2.0, low], 0.0, 1.0) } }
    for i in 0..count {
        // Spread by a plain sum, so the same count is always the same field.
        let mix = (i as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 24;
        let part = |n: u32| ((mix >> (n * 8)) & 255) as f64 / 255.0;
        let falls = i % 100 < falling && !loose.is_empty();
        let from = if falls || still.is_empty() { &loose } else { &still };
        let Some(kind) = from.get(mix as usize % from.len().max(1)).cloned() else { break };
        let at = [(i % wide) as f64 * apart - side + part(1) * 1.4, (i / wide) as f64 * apart - side + part(2) * 1.4, low + if falls { 1.0 + part(3) * 3.0 } else { 0.0 }];
        put(&mut pack, format!("many {i}"), &kind, at, part(4) * 360.0, 0.7 + part(3) * 0.6);
    }
    pack
}
