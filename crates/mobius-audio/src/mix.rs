//! Two helpers for a mix, both by measuring rather than guessing: [`balance`] sets the tracks' faders so each is as loud
//! as its part asks for, and [`finish`] finds how hard to push Main's last limiter for the song to be as loud as it
//! should be, with no peak over the ceiling. Loudness is measured as streaming services do (ITU-R BS.1770-4, LUFS).
use crate::clock::Clock;
use crate::fx::Chain;
use crate::hear::loudness::{measure, stretches as loud_stretches};
use crate::render::{render_song, song_frames, Playing, Renderer, MAX_BLOCK};
use crate::song::{auto_value_at, Song};
use crate::wav::Sound;
use serde::Serialize;
use std::collections::BTreeMap;

/// What a song is rendered at here, as when it is exported (its plug-ins run at that).
const RATE: u32 = 44_100;
/// How many stretches of the song are listened to for the balance, each this many bars.
const STRETCHES: usize = 4;
const BARS: f64 = 2.0;
/// The most times it listens, and how near is near enough (LU).
const PASSES: usize = 4;
const NEAR: f64 = 0.4;
/// The most a fader is moved, in dB, either way.
const FURTHEST: f64 = 30.0;

/// What [`balance`] made of one track: what to turn its fader (and its volume automation) by, and its loudness before
/// and after.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Set {
    pub id: String,
    pub by: f64,
    pub before: f64,
    pub after: f64,
}

/// The loudness of each heard track over `stretches` (in beats) after its effects, fader and pan, in LUFS; those that
/// make no sound there are left out.
fn levels(song: &Song, stretches: &[f64], frames: usize) -> BTreeMap<String, f64> {
    type Kept = BTreeMap<String, (Vec<f32>, Vec<f32>)>;
    let hear = |from: f64| -> Kept {
        let mut heard = Kept::new();
        let (mut l, mut r) = (vec![0f32; MAX_BLOCK], vec![0f32; MAX_BLOCK]);
        let mut renderer = Renderer::playing(song, RATE, Playing { from, ..Playing::default() }).with_stems();
        let ids: Vec<String> = renderer.track_ids().map(str::to_owned).collect();
        let mut left = frames;
        while left > 0 {
            let n = left.min(MAX_BLOCK);
            renderer.render(&mut l[..n], &mut r[..n]);
            for (id, (a, b)) in ids.iter().zip(renderer.stems(n)).filter(|(id, _)| song.tracks.iter().any(|t| t.id == **id)) {
                let kept = heard.entry(id.clone()).or_default();
                kept.0.extend_from_slice(a);
                kept.1.extend_from_slice(b);
            }
            left -= n;
        }
        heard
    };
    // Each stretch on a thread of its own, one after another where the song has plug-ins: those are not asked to run
    // several times over at once.
    let plugins = has_plugins(song);
    let hear = &hear;
    let each: Vec<Kept> = if plugins { stretches.iter().map(|&from| hear(from)).collect() } else { std::thread::scope(|s| stretches.iter().map(|&from| s.spawn(move || hear(from))).collect::<Vec<_>>().into_iter().filter_map(|t| t.join().ok()).collect()) };
    let mut heard = Kept::new();
    for (id, (a, b)) in each.into_iter().flatten() {
        let kept = heard.entry(id).or_default();
        kept.0.extend(a);
        kept.1.extend(b);
    }
    heard.into_iter().filter_map(|(id, (left, right))| Some((id, measure(&Sound { rate: f64::from(RATE), left, right }, false).integrated_lufs?))).collect()
}

/// What the shape of a song is rendered at: how loud it is over time needs nothing above 11 kHz.
const SHAPE_RATE: u32 = 22_050;

/// Whether anything in the song is played by a plug-in.
fn has_plugins(song: &Song) -> bool {
    let of = |fx: &[serde_json::Value]| fx.iter().any(|e| e.to_string().contains("\"kind\":\"plugin\""));
    song.tracks.iter().any(|t| t.plugin.is_some() || of(&t.fx)) || song.returns.iter().any(|r| of(&r.fx)) || song.groups.iter().any(|g| of(&g.fx)) || of(&song.main.fx)
}

/// How loud the song is on each of its beats, in LUFS (none where it is silent), to draw it by. None when `stop` says so
/// on the way, or for a song with plug-ins: those are not run in the background.
#[must_use]
pub fn shape(song: &Song, stop: impl Fn() -> bool) -> Option<Vec<Option<f64>>> {
    if has_plugins(song) {
        return None;
    }
    let line: Vec<(f64, f64)> = song.main_auto_of("tempo").iter().map(|p| (p.beat, p.value)).collect();
    let clock = Clock::with_tempo_line(SHAPE_RATE, song.tempo, &line);
    let edges: Vec<usize> = (0..=song.beats().ceil() as usize).map(|b| (clock.seconds_of_beat(b as f64) * f64::from(SHAPE_RATE)) as usize).collect();
    let frames = *edges.last()?;
    let (mut left, mut right) = (vec![0f32; frames], vec![0f32; frames]);
    let mut renderer = Renderer::new(song, SHAPE_RATE, 0.0);
    for (l, r) in left.chunks_mut(MAX_BLOCK).zip(right.chunks_mut(MAX_BLOCK)) {
        if stop() {
            return None;
        }
        renderer.render(l, r);
    }
    Some(loud_stretches(&Sound { rate: f64::from(SHAPE_RATE), left, right }, &edges))
}

/// The beats `BARS`-long stretches start at that between them have every track in `ids` that plays, the busiest first.
fn stretches(song: &Song, ids: &[&str]) -> Vec<f64> {
    let long = BARS * song.bar_beats();
    let total = song.beats();
    // Where each track sounds: its notes, and its audio clips.
    let sounds: Vec<Vec<(f64, f64)>> = ids
        .iter()
        .map(|id| song.tracks.iter().find(|t| t.id == **id).map_or_else(Vec::new, |t| Song::notes_of(t).iter().map(|n| (n.start, n.length)).chain(t.clips.iter().filter(|c| c.audio.is_some() && !c.muted).map(|c| (c.start, c.length))).collect()))
        .collect();
    let mut plays: Vec<(f64, Vec<usize>)> = Vec::new();
    let mut at = 0.0;
    while at < total - 1e-9 {
        let on = sounds.iter().enumerate().filter(|(_, s)| s.iter().any(|(start, length)| *start < at + long && start + length > at)).map(|(k, _)| k).collect();
        plays.push((at, on));
        at += long;
    }
    let mut left: Vec<usize> = (0..ids.len()).collect();
    let mut out = Vec::new();
    while out.len() < STRETCHES && !left.is_empty() {
        // Of equals the later: a song's fullest bars come after its first.
        let Some((from, on)) = plays.iter().max_by_key(|(_, on)| (on.iter().filter(|k| left.contains(k)).count(), on.len())).filter(|(_, on)| on.iter().any(|k| left.contains(k))) else { break };
        left.retain(|k| !on.contains(k));
        out.push(*from);
    }
    out
}

/// Turns every track in `by` by its factor: its fader, and its volume automation with it.
fn turned(song: &Song, by: &BTreeMap<String, f64>) -> Song {
    let mut song = song.clone();
    for t in &mut song.tracks {
        if let Some(k) = by.get(&t.id) {
            t.volume *= k;
            for p in t.auto.get_mut("volume").into_iter().flatten() {
                p.value *= k;
            }
        }
    }
    song
}

/// Sets the faders of the tracks in `parts` so each is as loud as its part asks: LU against the others (0 the loudest).
/// The song as a whole stays about as loud as it was, unless a fader would go over its top; then all come down. A track
/// that makes no sound is left as it is. A fader comes before a track's effects, so how loud a driven track gets is not
/// how far its fader moves: it listens, turns, and listens again.
#[must_use]
pub fn balance(song: &Song, parts: &BTreeMap<String, f64>) -> Vec<Set> {
    let ids: Vec<&str> = song.audible().map(|t| t.id.as_str()).filter(|id| parts.contains_key(*id)).collect();
    let stretches = stretches(song, &ids);
    let frames = (BARS * song.bar_beats() * 60.0 / song.tempo * f64::from(RATE)) as usize;
    let before = levels(song, &stretches, frames);
    let wanted: f64 = ids.iter().filter(|id| before.contains_key(**id)).map(|id| 10f64.powf(parts[*id] / 10.0)).sum();
    if wanted <= 0.0 {
        return Vec::new();
    }
    // The song as a whole stays as loud as it was: one track left far too loud or too quiet doesn't set the rest.
    let whole: f64 = ids.iter().filter_map(|id| before.get(*id)).map(|level| 10f64.powf(level / 10.0)).sum();
    let mut zero = 10.0 * (whole / wanted).log10();
    let top = |id: &str| song.tracks.iter().find(|t| t.id == id).map_or(1.0, |t| t.auto.get("volume").into_iter().flatten().map(|p| p.value).fold(if t.auto.get("volume").is_some_and(|p| !p.is_empty()) { 0.0 } else { t.volume }, f64::max)).max(1e-6);
    let mut by: BTreeMap<String, f64> = before.keys().filter(|id| parts.contains_key(*id)).map(|id| (id.clone(), 1.0)).collect();
    let mut now = before.clone();
    for _ in 0..PASSES {
        let mut furthest: f64 = 0.0;
        for (id, k) in &mut by {
            let Some(level) = now.get(id) else { continue };
            let off = zero + parts[id] - level;
            furthest = furthest.max(off.abs());
            *k = (*k * 10f64.powf(off / 20.0)).clamp(10f64.powf(-FURTHEST / 20.0), 10f64.powf(FURTHEST / 20.0));
        }
        // No fader goes over its top.
        let over = by.iter().map(|(id, k)| k * top(id)).fold(1.0, f64::max);
        for k in by.values_mut() {
            *k /= over;
        }
        zero -= 20.0 * over.log10();
        if furthest < NEAR && over <= 1.0 {
            break;
        }
        now = levels(&turned(song, &by), &stretches, frames);
    }
    by.into_iter().map(|(id, by)| Set { before: before[&id], after: now.get(&id).copied().unwrap_or(before[&id]), id, by }).collect()
}

/// How a song is finished: how far the limiter is pushed (dB) and its ceiling, how far in each of its sections where they
/// are not all pushed alike, and how loud the song was and is.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Finish {
    pub gain: f64,
    pub ceiling: f64,
    /// Whether it clips peaks softly: only for a song made louder than [`CLEAN`].
    pub soft: bool,
    pub steps: Vec<Step>,
    pub before: f64,
    pub lufs: f64,
    pub true_peak: f64,
}
/// The limiter's gain (dB) from `beat` on.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Step {
    pub beat: f64,
    pub gain: f64,
}

/// The furthest a song is pushed into the limiter, in dB.
const PUSH: f64 = 24.0;
/// The most times the limiter is tried.
const TRIES: usize = 10;
/// The most it is pushed further from one try to the next, in dB, so it can tell when more stops helping.
const FURTHER: f64 = 3.0;
/// How much of a step up between two sections is kept, and at most how many dB: enough to hear the drop land. All of it
/// would leave the loudest section to make up for the rest, crushed.
const STEP_KEPT: f64 = 0.9;
const STEP_MOST: f64 = 3.0;
/// Once a dB more into the limiter makes a song less than this much louder (dB), it is as loud as it gets: more only
/// flattens it.
/// Up to this loud (LUFS) a song needs no peaks clipped.
pub const CLEAN: f64 = -12.0;
const WORTH: f64 = 0.3;
/// How long before a section its gain is reached, in beats: too short to hear as a fade.
pub const STEP_BEATS: f64 = 0.02;

/// Finds the limiter for the end of Main's effects, letting go in `release` seconds, that makes `song` (as it is without
/// it) `target` LUFS with no peak over `peak` dBTP. A limiter pushed hard brings the quiet parts of a song up to the loud
/// ones, so a drop stops being one: each of the `sections` (the beats they start at) is pushed only so far that it stays under
/// the loudest as it was, by most of what it was. The song may stay under `target`, where more would only flatten it. None for a song that makes no sound.
#[must_use]
pub fn finish(song: &Song, target: f64, peak: f64, release: f64, sections: &[f64]) -> Option<Finish> {
    // Main's level comes after its effects: found without it, and put on again after the limiter.
    let mut open = song.clone();
    let line = song.main_auto_of("volume");
    open.main.auto.remove("volume");
    open.main.volume = 1.0;
    let (left, right) = render_song(&open, RATE);
    let rate = f64::from(RATE);
    let tempo: Vec<(f64, f64)> = song.main_auto_of("tempo").iter().map(|p| (p.beat, p.value)).collect();
    let clock = Clock::with_tempo_line(RATE, song.tempo, &tempo);
    let level: Vec<f32> = if line.is_empty() { Vec::new() } else { (0..song_frames(song, RATE)).map(|i| auto_value_at(&line, clock.beat(i as u64), song.main.volume) as f32).collect() };
    let at_level = |mut l: Vec<f32>, mut r: Vec<f32>| {
        for (i, (l, r)) in l.iter_mut().zip(&mut r).enumerate() {
            let v = if level.is_empty() { song.main.volume as f32 } else { level.get(i).copied().unwrap_or(0.0) };
            *l *= v;
            *r *= v;
        }
        Sound { rate, left: l, right: r }
    };
    let was = at_level(left.clone(), right.clone());
    let before = measure(&was, false).integrated_lufs?;

    // The sections, in frames, and how loud each is.
    let mut starts: Vec<f64> = sections.iter().copied().filter(|b| *b > 1e-6 && *b < song.beats()).collect();
    starts.push(0.0);
    starts.sort_by(f64::total_cmp);
    starts.dedup_by(|a, b| (*a - *b).abs() < 0.25);
    let frames: Vec<usize> = {
        let mut out = Vec::with_capacity(starts.len() + 1);
        let mut i = 0usize;
        for &b in &starts {
            while i < left.len() && clock.beat(i as u64) < b {
                i += 1;
            }
            out.push(i);
        }
        out.push(song_frames(song, RATE).min(left.len()));
        out
    };
    let by_section = |s: &Sound| -> Vec<Option<f64>> {
        if starts.len() < 2 {
            return Vec::new();
        }
        frames.windows(2).map(|w| if w[1] <= w[0] { None } else { measure(&Sound { rate, left: s.left[w[0]..w[1]].to_vec(), right: s.right[w[0]..w[1]].to_vec() }, false).integrated_lufs }).collect()
    };
    let steps_before = by_section(&was);
    let loudest = steps_before.iter().enumerate().filter_map(|(i, v)| v.map(|v| (i, v))).max_by(|a, b| a.1.total_cmp(&b.1));
    drop(was);

    let limited = |gain: f64, ceiling: f64, under: &[f64]| {
        let fx = [serde_json::json!({ "id": "limit", "kind": "limiter", "gain": gain, "ceiling": ceiling, "release": release, "truePeak": true, "softClip": target > CLEAN })];
        let (mut l, mut r) = (left.clone(), right.clone());
        if under.iter().any(|u| *u < 0.0) {
            for (k, w) in frames.windows(2).enumerate() {
                let g = 10f64.powf(under[k] / 20.0) as f32;
                // What rings on after the last section is as far down as it.
                let end = if k + 1 == starts.len() { l.len() } else { w[1] };
                l[w[0]..end].iter_mut().chain(&mut r[w[0]..end]).for_each(|v| *v *= g);
            }
        }
        if let Some(mut chain) = Chain::new(&fx, RATE, 0.5, true) {
            chain.process(&mut l, &mut r, rate);
        }
        let sound = at_level(l, r);
        std::thread::scope(|s| {
            let sections = s.spawn(|| by_section(&sound));
            let whole = measure(&sound, false);
            (whole, sections.join().unwrap_or_default())
        })
    };
    // The limiter holds the sound to its ceiling, give or take what is read between samples, so the ceiling comes down by
    // what is found. The louder it is pushed the less each dB adds, so it steps towards the target and looks again.
    let (mut gain, mut ceiling) = ((target - before).clamp(-PUSH, FURTHER), peak.min(0.0));
    let mut under = vec![0.0; steps_before.len()];
    let (mut made, mut steps) = limited(gain, ceiling, &under);
    let (mut last, mut full): (Option<(f64, f64)>, bool) = (None, false);
    for _ in 0..TRIES {
        let lufs = made.integrated_lufs.unwrap_or(before);
        let (off, over) = (target - lufs, made.true_peak_dbtp - peak);
        // How far each section has come up on the loudest.
        let mut risen: f64 = 0.0;
        if let Some((top, was)) = loudest
            && let Some(now) = steps[top]
        {
            for (k, u) in under.iter_mut().enumerate() {
                if let (Some(a), Some(b)) = (steps_before[k], steps[k]) {
                    let up = (b - now) + ((was - a) * STEP_KEPT).min(STEP_MOST);
                    let next = (*u - up).clamp(-PUSH, 0.0);
                    risen = risen.max((next - *u).abs());
                    *u = next;
                }
            }
        }
        if off.abs() < 0.15 && over < 0.05 && risen < 0.4 {
            break;
        }
        // How much louder a dB of gain made its loudest section last time: a hard-pushed song is not left short, and one
        // that only gets flatter goes back a step and stays there.
        let top = loudest.and_then(|(k, _)| steps[k]).unwrap_or(lufs);
        let slope = last.filter(|(g, _)| (gain - g).abs() > 0.05).map_or(1.0, |(g, was)| (top - was) / (gain - g));
        if !full && off > 0.0 && slope < WORTH {
            full = true;
            gain = last.map_or(gain, |(g, _)| g);
        } else if full && over < 0.05 && risen < 0.4 {
            break;
        } else if !full {
            last = Some((gain, top));
            gain = (gain + (off / slope.clamp(WORTH, 1.0)).min(FURTHER)).clamp(-PUSH, PUSH);
        }
        if over > 0.0 {
            ceiling = (ceiling - over - 0.05).max(-12.0);
        }
        (made, steps) = limited(gain, ceiling, &under);
    }
    let tenth = |v: f64| (v * 10.0).round() / 10.0;
    let steps = if under.iter().any(|u| *u <= -0.3) { starts.iter().zip(&under).map(|(&beat, u)| Step { beat, gain: tenth(gain + u).clamp(-PUSH, PUSH) }).collect() } else { Vec::new() };
    Some(Finish { gain: tenth(gain), ceiling: (ceiling * 10.0).floor() / 10.0, soft: target > CLEAN, steps, before, lufs: made.integrated_lufs.unwrap_or(before), true_peak: made.true_peak_dbtp })
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn song(main: &str) -> Song {
        Song::parse(&format!(
            r#"{{"version":2,"tempo":120,"bars":4,"main":{main},"tracks":[
            {{"id":"d","instrument":"drums","volume":0.8,"clips":[{{"id":"c","start":0,"length":16,"loop":{{"start":0,"end":4}},"notes":[{{"pitch":36,"start":0,"length":0.25,"velocity":1}},{{"pitch":36,"start":1,"length":0.25,"velocity":1}},{{"pitch":36,"start":2,"length":0.25,"velocity":1}},{{"pitch":36,"start":3,"length":0.25,"velocity":1}}]}}]}},
            {{"id":"b","instrument":"bass","volume":0.05,"fx":[{{"id":"s","kind":"saturator","drive":18,"mix":1}}],"clips":[{{"id":"c","start":0,"length":16,"loop":{{"start":0,"end":4}},"notes":[{{"pitch":36,"start":0,"length":3.5,"velocity":0.8}}]}}]}},
            {{"id":"p","instrument":"pad","volume":1,"auto":{{"volume":[{{"beat":0,"value":0.2}},{{"beat":16,"value":0.9}}]}},"clips":[{{"id":"c","start":8,"length":8,"notes":[{{"pitch":60,"start":0,"length":8,"velocity":0.8}}]}}]}}]}}"#
        ))
        .unwrap()
    }

    #[test]
    fn a_balance_puts_each_part_where_it_belongs_whatever_its_effects_do() {
        let s = song(r#"{"volume":1}"#);
        let parts: BTreeMap<String, f64> = [("d".to_owned(), 0.0), ("b".to_owned(), -4.0), ("p".to_owned(), -10.0)].into();
        let sets = balance(&s, &parts);
        let of = |id: &str| sets.iter().find(|x| x.id == id).unwrap();
        assert!((of("b").after - of("d").after + 4.0).abs() < 1.0, "{sets:?}");
        assert!((of("p").after - of("d").after + 10.0).abs() < 1.0, "{sets:?}");
        for (id, was) in [("d", 0.8), ("b", 0.05), ("p", 0.9)] {
            assert!(of(id).by * was <= 1.0 + 1e-9, "{sets:?}");
        }
        assert!(balance(&s, &BTreeMap::new()).is_empty());
    }

    #[test]
    fn a_songs_shape_is_its_loudness_beat_by_beat() {
        let s = song(r#"{"volume":1}"#);
        let heard = shape(&s, || false).unwrap();
        assert_eq!(heard.len(), s.beats() as usize);
        assert!(heard.iter().all(|l| l.is_some_and(|l| (-60.0..0.0).contains(&l))), "{heard:?}");
        // Turned down by half, every beat is 6 dB quieter; and it stops when told to.
        let quiet = shape(&song(r#"{"volume":0.5}"#), || false).unwrap();
        for (a, b) in heard.iter().zip(&quiet) {
            assert!((a.unwrap() - b.unwrap() - 6.0).abs() < 0.3, "{a:?} {b:?}");
        }
        assert_eq!(shape(&s, || true), None);
    }

    #[test]
    fn a_finished_song_is_as_loud_as_asked_and_under_its_ceiling() {
        for (main, target) in [(r#"{"volume":0.5}"#, -14.0), (r#"{"volume":1}"#, -9.0)] {
            let s = song(main);
            let f = finish(&s, target, -1.0, 0.1, &[]).unwrap();
            // With that limiter on Main, it is what it says.
            let mut with = s.clone();
            with.main.fx.push(serde_json::json!({ "id": "l", "kind": "limiter", "gain": f.gain, "ceiling": f.ceiling, "release": 0.1, "truePeak": true, "softClip": f.soft }));
            let (left, right) = render_song(&with, 44_100);
            let made = measure(&Sound { rate: 44_100.0, left, right }, false);
            assert!((made.integrated_lufs.unwrap() - f.lufs).abs() < 0.2, "{f:?} {made:?}");
            assert!(made.true_peak_dbtp <= -0.8, "{f:?} {made:?}");
            assert!((f.lufs - target).abs() < 0.5, "{f:?}");
        }
        let silent = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[]}"#).unwrap();
        assert_eq!(finish(&silent, -14.0, -1.0, 0.1, &[]), None);
    }

    #[test]
    fn a_drop_stays_as_far_over_what_leads_into_it_when_the_song_is_pushed() {
        // The same bass, 2 dB louder from the third bar on.
        let mut s = song(r#"{"volume":1}"#);
        s.tracks.retain(|t| t.id == "b");
        s.tracks[0].auto.insert("volume".to_owned(), serde_json::from_str(r#"[{"beat":0,"value":0.4},{"beat":7.98,"value":0.4},{"beat":8,"value":0.5}]"#).unwrap());
        s.tracks[0].fx.clear();
        let halves = |s: &Song| {
            let (left, right) = render_song(s, 44_100);
            let of = |from: usize, to: usize| measure(&Sound { rate: 44_100.0, left: left[from..to].to_vec(), right: right[from..to].to_vec() }, false).integrated_lufs.unwrap();
            (of(0, 176_400), of(176_400, 352_800))
        };
        let step = |s: &Song| { let (a, b) = halves(s); b - a };
        let was = step(&s);
        assert!(was > 1.5, "{was}");
        let with = |f: &Finish| {
            let mut with = s.clone();
            with.main.fx.push(serde_json::json!({ "id": "l", "kind": "limiter", "gain": f.gain, "ceiling": f.ceiling, "release": 0.1, "truePeak": true, "softClip": f.soft }));
            let line: Vec<serde_json::Value> = f.steps.iter().enumerate().flat_map(|(i, x)| [Some(serde_json::json!({ "beat": x.beat, "value": x.gain })), f.steps.get(i + 1).map(|n| serde_json::json!({ "beat": n.beat - STEP_BEATS, "value": x.gain }))]).flatten().collect();
            if !line.is_empty() {
                with.main.auto.insert("fx:l:gain".to_owned(), serde_json::from_value(serde_json::Value::Array(line)).unwrap());
            }
            with
        };
        let flat = step(&with(&finish(&s, -5.0, -1.0, 0.1, &[]).unwrap()));
        let f = finish(&s, -5.0, -1.0, 0.1, &[0.0, 8.0]).unwrap();
        assert_eq!(f.steps.len(), 2, "{f:?}");
        let kept = step(&with(&f));
        assert!(kept > flat + 0.2 && kept > was * 0.6, "was {was}, flat {flat}, kept {kept}: {f:?}");
    }
}
