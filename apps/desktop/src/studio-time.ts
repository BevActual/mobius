/**
 * Arrange's time commands (Live 12 manual, 6.6 "Arrangement Editing", the Edit menu's Insert Silence, Delete Time and
 * Duplicate Time): whole stretches of the song, on every track at once, put in, taken out or played twice. Mobius's
 * stretch is the loop picked on the ruler. Clips across an edge are cut there (as recording over them cuts them);
 * automation, locators and the song's length move with the time after it.
 */
import { barBeats, type ArrangeClip, type Automation, type Song } from './song-format';
import { recordOver } from './studio-view';

/** The longest a song may be, in bars (the ruler's own limit). */
const MAX_BARS = 512;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** A fresh clip id on a track: `c<n>`, past the ones it has. */
function namer(clips: readonly ArrangeClip[]): () => string {
  const taken = new Set(clips.map((c) => c.id));
  let n = clips.length + 1;
  return () => { while (taken.has(`c${n}`)) n++; taken.add(`c${n}`); return `c${n}`; };
}

/** Each automation's points from `at` on, moved by `by` beats; moving earlier, the points it would land on (from `at + by` to `at`) go. */
function shiftAuto(auto: Automation | undefined, at: number, by: number): void {
  if (!auto) return;
  for (const [k, pts] of Object.entries(auto)) {
    auto[k] = pts
      .filter((p) => !(by < 0 && p.beat >= at + by - 1e-9 && p.beat < at - 1e-9))
      .map((p) => (p.beat >= at - 1e-9 ? { ...p, beat: r4(Math.max(0, p.beat + by)) } : p))
      .sort((a, b) => a.beat - b.beat);
  }
}

/** Every automation in the song: each track's and Main's. */
const automations = (song: Song): (Automation | undefined)[] => [...song.tracks.map((t) => t.auto), song.main?.auto];

/** The bars the song needs once its end moves by `beats`, within 1 and the ruler's limit. */
function resize(song: Song, beats: number): void {
  song.bars = Math.max(1, Math.min(MAX_BARS, Math.round(song.bars + beats / barBeats(song))));
}

/**
 * Puts `beats` of silence in at `at`: every clip across it is cut there, and everything from there on moves later.
 * Returns false when the song would pass its longest.
 */
export function insertSilence(song: Song, at: number, beats: number): boolean {
  if (beats <= 0 || song.bars + beats / barBeats(song) > MAX_BARS + 1e-9) return false;
  for (const t of song.tracks) {
    t.clips = recordOver(t.clips, at, at, song.tempo, namer(t.clips)).map((c) => (c.start >= at - 1e-9 ? { ...c, start: r4(c.start + beats) } : c));
  }
  for (const a of automations(song)) shiftAuto(a, at, beats);
  if (song.locators) song.locators = song.locators.map((l) => (l.beat >= at - 1e-9 ? { ...l, beat: r4(l.beat + beats) } : l));
  resize(song, beats);
  return true;
}

/**
 * Takes the time from `from` to `to` out of the song: what is in it goes (clips across an edge are cut there), and
 * everything after moves earlier to close the gap. The song keeps at least one bar. Returns false for an empty stretch.
 */
export function deleteTime(song: Song, from: number, to: number): boolean {
  const len = to - from;
  if (len <= 1e-9) return false;
  for (const t of song.tracks) {
    t.clips = recordOver(t.clips, from, to, song.tempo, namer(t.clips)).map((c) => (c.start >= to - 1e-9 ? { ...c, start: r4(c.start - len) } : c));
  }
  for (const a of automations(song)) shiftAuto(a, to, -len);
  if (song.locators) {
    song.locators = song.locators.filter((l) => l.beat < from - 1e-9 || l.beat >= to - 1e-9).map((l) => (l.beat >= to - 1e-9 ? { ...l, beat: r4(l.beat - len) } : l));
  }
  resize(song, -len);
  return true;
}

/**
 * Plays the time from `from` to `to` twice: silence is put in at `to` and filled with a copy of what is in the
 * stretch, clips (cut at its edges) and automation alike. Returns false when the song would pass its longest.
 */
export function duplicateTime(song: Song, from: number, to: number): boolean {
  const len = to - from;
  if (len <= 1e-9) return false;
  // Cut at the stretch's start so a clip coming into it is copied only from there.
  for (const t of song.tracks) t.clips = recordOver(t.clips, from, from, song.tempo, namer(t.clips));
  const copies = song.tracks.map((t) => t.clips.filter((c) => c.start >= from - 1e-9 && c.start < to - 1e-9));
  const points = automations(song).map((a) => (a ? Object.fromEntries(Object.entries(a).map(([k, pts]) => [k, pts.filter((p) => p.beat >= from - 1e-9 && p.beat < to - 1e-9)])) : null));
  if (!insertSilence(song, to, len)) return false;
  song.tracks.forEach((t, i) => {
    const next = namer(t.clips);
    // A copy is cut at the stretch's end, as the original's tail is.
    const made = copies[i]!.map((c) => ({ ...structuredClone(c), id: next(), start: r4(c.start + len) }));
    t.clips = [...t.clips, ...recordOver(made, to + len, to + len + 1e6, song.tempo, next)].sort((a, b) => a.start - b.start);
  });
  automations(song).forEach((a, i) => {
    const add = points[i];
    if (!a || !add) return;
    for (const [k, pts] of Object.entries(add)) a[k] = [...(a[k] ?? []), ...pts.map((p) => ({ ...p, beat: r4(p.beat + len) }))].sort((x, y) => x.beat - y.beat);
  });
  return true;
}
