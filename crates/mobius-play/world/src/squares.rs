//! The world is cut into squares, even when it has only one. Those near the player are in the world; the rest are only
//! in the game's files, and what changed in them is remembered (`Known`).
use crate::files::Stands;
use crate::player::Player;
use crate::things::{self, Place, Playing};
use bevy_ecs::prelude::*;
use std::collections::{BTreeMap, VecDeque};

/// Things put in or taken out in one step: a full square comes in over a few steps, so none of them is long.
const AT_ONCE: usize = 256;

#[derive(Resource, Default)]
pub struct Squares {
    /// Where the player was when what is near was last worked out.
    at: Option<(i32, i32)>,
    here: BTreeMap<(i32, i32), Vec<Entity>>,
    coming: VecDeque<((i32, i32), usize)>,
    going: Vec<Entity>,
}
impl Squares {
    pub fn count(&self) -> usize { self.here.len() }
    pub fn settled(&self) -> bool { self.coming.is_empty() && self.going.is_empty() }
}

pub fn near(world: &mut World) { work(world, AT_ONCE) }
/// Everything near, at once: when a game starts.
pub fn all_near(world: &mut World) { work(world, usize::MAX) }

/// Metres from a point to the nearest part of a square.
fn away(at: (f64, f64), square: (i32, i32), wide: f64) -> f64 {
    let gap = |p: f64, n: i32| { let low = f64::from(n) * wide; (low - p).max(p - low - wide).max(0.0) };
    gap(at.0, square.0).hypot(gap(at.1, square.1))
}

fn work(world: &mut World, most: usize) {
    let Some(at) = world.query_filtered::<&Place, With<Player>>().iter(world).next().map(|p| p.at) else { return };
    let Playing(pack) = world.resource::<Playing>().clone();
    let (now, wide, reach) = (pack.square_of(at), pack.game.square, pack.game.reach);
    let mut squares = std::mem::take(&mut *world.resource_mut::<Squares>());
    if squares.at != Some(now) {
        squares.at = Some(now);
        // A square goes only once it is well out of reach, so walking along an edge does not bring it in and out.
        let far: Vec<_> = squares.here.keys().copied().filter(|&s| away((at.x, at.y), s, wide) > reach + wide).collect();
        for s in far { squares.going.extend(squares.here.remove(&s).unwrap_or_default()); squares.coming.retain(|c| c.0 != s) }
        let mut new: Vec<_> = nearby(&pack.squares, now, wide, reach).filter(|s| !squares.here.contains_key(s)).map(|s| (away((at.x, at.y), s, wide), s)).collect();
        new.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        for (_, s) in new { squares.here.insert(s, Vec::new()); squares.coming.push_back((s, 0)) }
    }
    let mut left = most;
    while left > 0 && let Some(e) = squares.going.pop() { things::take(world, e); left -= 1 }
    while left > 0 && let Some((s, from)) = squares.coming.pop_front() {
        let all: &[Stands] = pack.squares.get(&s).map_or(&[], Vec::as_slice);
        let to = from.saturating_add(left).min(all.len());
        let made: Vec<Entity> = all[from..to].iter().filter_map(|t| things::stand(world, t)).collect();
        squares.here.entry(s).or_default().extend(made);
        left -= to - from;
        if to < all.len() { squares.coming.push_front((s, to)); break }
    }
    *world.resource_mut::<Squares>() = squares;
}

/// The squares with something in them that may be in reach: looked up place by place, not by going through a whole large world.
fn nearby<'a>(all: &'a BTreeMap<(i32, i32), Vec<Stands>>, now: (i32, i32), wide: f64, reach: f64) -> impl Iterator<Item = (i32, i32)> + 'a {
    let n = (reach / wide).ceil() as i32;
    (now.0.saturating_sub(n)..=now.0.saturating_add(n)).flat_map(move |x| all.range((x, now.1.saturating_sub(n))..=(x, now.1.saturating_add(n))).map(|(s, _)| *s))
}
