//! Looking back: the game stands still as it was a while ago, with the way one went from there, and plays on from it.
//! What is kept of it is `play_world::back`'s; whoever shows the game draws the times and the places on top (live.rs).
use crate::creature::{Dotted, on_screen};
use crate::live::say;
use crate::gl;
use crate::show::{Do, Origin};
use bevy::prelude::*;
use play_world::back::{self, Event, Past};
use play_world::{Playing, RATE, Vector};
use serde_json::{Value, json};

/// How far on the way one went is shown, in seconds, and how long before what went wrong one is put.
const AHEAD: f64 = 8.0;
const BEFORE: f64 = 2.5;

pub fn stands(world: &World) -> bool { world.get_resource::<Past>().is_some_and(Past::stands) }

pub fn plugin(app: &mut App) { app.add_systems(Update, (way, spots).in_set(Do::Show).run_if(|p: Option<Res<Past>>| p.is_some())); }

pub fn turn(world: &mut World, on: bool) {
    if on { world.init_resource::<Past>(); } else { play_on(world, true); world.remove_resource::<Past>(); }
}

fn seconds(steps: u64) -> f64 { (steps as f64 / RATE * 100.0).round() / 100.0 }

pub fn show(world: &mut World, to: Option<f64>) {
    let first = !stands(world);
    let Some(past) = world.get_resource::<Past>() else { return };
    let at = to.map_or_else(|| past.before_last((BEFORE * RATE) as u64), |s| (s.max(0.0) * RATE) as u64);
    if !back::show(world, at) { return }
    if first { tell(world) }
    let past = world.resource::<Past>();
    say(&json!({ "looks": { "at": past.shown().map(seconds), "level": world.resource::<Playing>().0.level } }));
}
/// The times there are to go back to, and what happened at some of them.
fn tell(world: &mut World) {
    let past = world.resource::<Past>();
    let marks: Vec<Value> = past.marks.iter().map(|m| {
        let (how, more) = match &m.what {
            Event::Counted { what, to } => ("counted", json!({ "what": what, "to": to })),
            Event::Lit(id) => ("lit", json!({ "id": &**id })),
            Event::Took(id) => ("took", json!({ "id": &**id })),
            Event::Caught(by) => ("caught", json!({ "id": &**by })),
            Event::Came(level) => ("came", json!({ "what": &**level })),
            Event::Won => ("won", json!({})),
            Event::Fell(f) => ("fell", json!({ "from": f.from.to_array(), "fell": f.at.to_array(), "toward": f.toward.as_deref() })),
        };
        let mut said = json!({ "at": seconds(m.at), "level": m.level, "how": how });
        if let (Some(said), Value::Object(more)) = (said.as_object_mut(), more) { said.extend(more) }
        said
    }).collect();
    let (from, now) = (seconds(past.first()), seconds(past.now));
    let mut toward: Vec<_> = past.marks.iter().filter_map(|m| if let Event::Fell(f) = &m.what { f.toward.clone() } else { None }).collect();
    toward.sort();
    toward.dedup();
    let on: serde_json::Map<String, Value> = toward.into_iter().map(|id| { let on = back::on_it(world, &id).iter().map(|i| json!(&**i)).collect(); (id.to_string(), Value::Array(on)) }).collect();
    say(&json!({ "past": { "from": from, "now": now, "marks": marks, "on": on } }));
}
pub fn play_on(world: &mut World, now: bool) {
    if !stands(world) { return }
    back::go_on(world, now);
    say(&json!({ "looks": null }));
}

/// The way one went from there, along the ground.
fn way(past: Res<Past>, origin: Res<Origin>, mut dots: Gizmos<Dotted>) {
    if !past.stands() { return }
    let small = |v: Vector| { let v = v + Vector::Z * 0.15 - origin.0; gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32)) };
    dots.linestrip(past.way((AHEAD * RATE) as u64).into_iter().map(small), Color::WHITE);
}

/// Where on the screen one fell or was caught, for whoever shows the game to mark: by the mark's number.
fn spots(past: Res<Past>, playing: Res<Playing>, origin: Res<Origin>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, mut last: Local<Vec<(usize, i32, i32)>>) {
    let Ok(camera) = cameras.single() else { return };
    let now: Vec<(usize, i32, i32)> = if past.stands() { past.marks.iter().enumerate().filter(|(_, m)| m.level == playing.0.level && m.what.wrong()).filter_map(|(n, m)| { let at = on_screen(m.place, *origin, camera)?; Some((n, at.x.round() as i32, at.y.round() as i32)) }).collect() } else { Vec::new() };
    if *last != now { say(&json!({ "spots": now })); *last = now }
}
