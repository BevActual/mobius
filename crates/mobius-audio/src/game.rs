//! A song as a sound for a game (Play): a loop that goes round with no gap or click, or one short sound with no silence
//! round it. Both keep their highest peak under [`PEAK`], so a lossy file made of them does not clip.

use crate::render::Renderer;
use crate::song::Song;

/// The highest a sample goes, about -1 dBFS; only what goes over is turned down, all of it alike.
const PEAK: f32 = 0.891;
/// Under this (-80 dBFS) nothing is heard.
const QUIET: f32 = 1e-4;
/// How long it has to stay that quiet for the last notes to have rung out.
const SETTLED: f64 = 0.25;
/// The longest the last notes may ring; whatever still sounds then is faded out over [`FADE`].
const MOST_TAIL: f64 = 12.0;
const FADE: f64 = 1.0;
const BLOCK: usize = 512;

type Stereo = (Vec<f32>, Vec<f32>);

/// The song from its start to its end, and on until its last notes have rung out; with how many frames its bars are.
fn rung_out(song: &Song, rate: u32) -> (Stereo, usize) {
    let body = crate::render::bars_frames(song, rate);
    let per = |seconds: f64| (seconds * f64::from(rate)).round() as usize;
    let most = body + per(MOST_TAIL);
    let (mut left, mut right) = (Vec::new(), Vec::new());
    let mut renderer = Renderer::new(song, rate, 0.0);
    let mut heard = 0;
    while left.len() < most && (left.len() < body || left.len() - heard.max(body) < per(SETTLED)) {
        let at = left.len();
        let n = BLOCK.min(most - at);
        left.resize(at + n, 0.0);
        right.resize(at + n, 0.0);
        renderer.render(&mut left[at..], &mut right[at..]);
        if let Some(last) = (at..at + n).rev().find(|&i| loud(left[i], right[i])) {
            heard = last + 1;
        }
    }
    if left.len() >= most {
        let fade = per(FADE);
        for i in 0..fade {
            let by = i as f32 / fade as f32;
            left[most - 1 - i] *= by;
            right[most - 1 - i] *= by;
        }
    } else {
        left.truncate(heard.max(body));
        right.truncate(heard.max(body));
    }
    ((left, right), body)
}

fn loud(l: f32, r: f32) -> bool {
    l.abs().max(r.abs()) > QUIET
}

/// Turned down, when it goes over [`PEAK`], to just reach it.
fn under_peak((mut left, mut right): Stereo) -> Stereo {
    let peak = left.iter().chain(&right).fold(0f32, |m, v| m.max(v.abs()));
    if peak > PEAK {
        for v in left.iter_mut().chain(&mut right) {
            *v *= PEAK / peak;
        }
    }
    (left, right)
}

/// The song as a loop: exactly its bars long, what rings after its end laid over its start. Played round and round it goes
/// on as if the song did. Empty when the song has no length.
#[must_use]
pub fn render_loop(song: &Song, rate: u32) -> Stereo {
    let ((mut left, mut right), body) = rung_out(song, rate);
    if body == 0 {
        return (Vec::new(), Vec::new());
    }
    for side in [&mut left, &mut right] {
        for i in body..side.len() {
            side[i % body] += side[i];
        }
        side.truncate(body);
    }
    under_peak((left, right))
}

/// The song as one short sound: from the first thing heard until the last has rung out, however long its bars are. Empty
/// when nothing is heard.
#[must_use]
pub fn render_once(song: &Song, rate: u32) -> Stereo {
    let ((left, right), _) = rung_out(song, rate);
    let heard = |i: &usize| loud(left[*i], right[*i]);
    let (Some(from), Some(to)) = ((0..left.len()).find(heard), (0..left.len()).rev().find(heard)) else { return (Vec::new(), Vec::new()) };
    under_peak((left[from..=to].to_vec(), right[from..=to].to_vec()))
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    /// Two bars at 120: a note at the start, and one that rings past the end through a long echo.
    fn song(fx: &str) -> Song {
        Song::parse(&format!(
            r#"{{"version":2,"tempo":120,"bars":2,"main":{{"volume":1}},"tracks":[{{"id":"a","instrument":"pad","volume":0.5,"clips":[{{"id":"c","start":0,"length":8,"notes":[{{"pitch":48,"start":0,"length":1,"velocity":0.8}},{{"pitch":60,"start":6.5,"length":1.5,"velocity":0.9}}]}}],"fx":[{fx}]}}]}}"#
        ))
        .unwrap()
    }

    /// The biggest step from one sample to the next, going round from the last to the first at 0.
    fn step(v: &[f32], i: usize) -> f32 {
        (v[i] - v[(i + v.len() - 1) % v.len()]).abs()
    }

    #[test]
    fn a_loop_is_exactly_its_bars_and_goes_round_without_a_step() {
        let (left, right) = render_loop(&song(""), 48_000);
        assert_eq!((left.len(), right.len()), (4 * 48_000, 4 * 48_000));
        // The pad's last note still sounds at the end, so a cut there would click.
        assert!(left[left.len() - 200..].iter().any(|v| v.abs() > 0.01));
        let usual = (1..left.len()).map(|i| step(&left, i)).fold(0f32, f32::max);
        assert!(step(&left, 0) <= usual, "{} against {usual}", step(&left, 0));
        let whole = crate::render::render_song(&song(""), 48_000).0;
        let cut = &whole[..left.len()];
        assert!(step(&left, 0) < step(cut, 0) / 4.0, "{} against {} when it is cut", step(&left, 0), step(cut, 0));
    }

    #[test]
    fn a_ring_longer_than_the_loop_is_laid_over_it_as_often_as_it_goes_round() {
        let half = Song::parse(r#"{"version":2,"tempo":240,"bars":1,"main":{"volume":1},"tracks":[{"id":"a","instrument":"pad","volume":0.5,"clips":[{"id":"c","start":0,"length":4,"notes":[{"pitch":60,"start":0,"length":4,"velocity":0.8}]}],"fx":[{"id":"e","kind":"delay","on":true,"time":0.75,"feedback":0.8,"mix":0.6}]}]}"#).unwrap();
        let ((l, _), body) = rung_out(&half, 48_000);
        assert!(l.len() > body * 3, "{} of {body}", l.len());
        let (left, _) = render_loop(&half, 48_000);
        assert_eq!(left.len(), 48_000);
        assert!(left.iter().all(|v| v.abs() <= PEAK + 1e-6));
    }

    #[test]
    fn one_sound_has_no_silence_round_it() {
        let late = Song::parse(r#"{"version":2,"tempo":120,"bars":4,"tracks":[{"id":"a","instrument":"drums","volume":1,"clips":[{"id":"c","start":4,"length":4,"notes":[{"pitch":38,"start":0,"length":0.25,"velocity":1}]}]}]}"#).unwrap();
        let (left, right) = render_once(&late, 48_000);
        assert!(loud(left[0], right[0]) && loud(*left.last().unwrap(), *right.last().unwrap()));
        assert!(left.len() < 48_000, "{} frames", left.len());
        let none = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[]}"#).unwrap();
        assert!(render_once(&none, 48_000).0.is_empty());
    }
}
