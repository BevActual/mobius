/**
 * Arrange's time commands (Live 12 manual, 6.6 "Arrangement Editing", the Edit menu's Insert Silence, Delete Time and
 * Duplicate time): whole stretches of the song, on every track (and its take lanes) at once, put in, taken out or played twice. Mobius's
 * stretch is the loop picked on the ruler. Clips across an edge are cut there (as recording over them cuts them);
 * automation, locators and the song's length move with the time after it.
 */
import { barBeats, type ArrangeClip, type Automation, type Song } from './song-format';
import { recordOver } from './studio-view';
import { mapLanes } from './studio-takes';
import { layMoves, movesIn, shiftMoves, type Move } from './studio-perform';
import { apartId } from '../../common/basics/apart-id';

/** The longest a song may be, in bars (the ruler's own limit). */
const MAX_BARS = 512;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** A fresh clip id on a track: `c<n>`, past the ones it has. */
function namer(clips: readonly ArrangeClip[]): () => string {
  const taken = new Set(clips.map((c) => c.id));
  const from = clips.length + 1;
  return () => { const id = apartId('c', from, taken); taken.add(id); return id; };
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
    mapLanes(t, (clips) => recordOver(clips, at, at, song.tempo, namer(clips)).map((c) => (c.start >= at - 1e-9 ? { ...c, start: r4(c.start + beats) } : c)));
  }
  for (const a of automations(song)) shiftAuto(a, at, beats);
  shiftMoves(song, at, at, beats);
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
    mapLanes(t, (clips) => recordOver(clips, from, to, song.tempo, namer(clips)).map((c) => (c.start >= to - 1e-9 ? { ...c, start: r4(c.start - len) } : c)));
  }
  for (const a of automations(song)) shiftAuto(a, to, -len);
  shiftMoves(song, from, to, -len);
  if (song.locators) {
    song.locators = song.locators.filter((l) => l.beat < from - 1e-9 || l.beat >= to - 1e-9).map((l) => (l.beat >= to - 1e-9 ? { ...l, beat: r4(l.beat - len) } : l));
  }
  resize(song, -len);
  return true;
}

/**
 * A stretch of the song taken by Copy Time or Cut Time (Live 12, 6.6): its length, and what was in it on each track
 * (by track id, each lane: the main lane then the take lanes) and in each automation (by track id, Main as ""), in
 * beats from its start.
 */
export interface TimePiece {
  beats: number;
  lanes: Record<string, ArrangeClip[][]>;
  auto: Record<string, Automation>;
  /** What was played with the whole song in it. */
  moves: Move[];
}

/** What is in the time from `from` to `to`, clips cut at its edges; the song is left as it is. */
export function copyTime(song: Song, from: number, to: number): TimePiece | null {
  const beats = to - from;
  if (beats <= 1e-9) return null;
  const lanes: Record<string, ArrangeClip[][]> = {};
  const auto: Record<string, Automation> = {};
  const inside = (clips: readonly ArrangeClip[]) => {
    const next = namer(clips);
    // Cut at both edges, then keep what starts inside, moved to start from 0.
    const cut = recordOver(recordOver(structuredClone(clips as ArrangeClip[]), from, from, song.tempo, next), to, to, song.tempo, next);
    return cut.filter((c) => c.start >= from - 1e-9 && c.start < to - 1e-9).map((c) => ({ ...c, start: r4(c.start - from) }));
  };
  const points = (a: Automation | undefined): Automation =>
    Object.fromEntries(Object.entries(a ?? {}).map(([k, pts]) => [k, pts.filter((p) => p.beat >= from - 1e-9 && p.beat < to - 1e-9).map((p) => ({ ...p, beat: r4(p.beat - from) }))]).filter(([, pts]) => (pts as unknown[]).length > 0));
  for (const t of song.tracks) {
    lanes[t.id] = [inside(t.clips), ...(t.takes ?? []).map((k) => inside(k.clips))];
    auto[t.id] = points(t.auto);
  }
  auto[''] = points(song.main?.auto);
  return { beats, lanes, auto, moves: movesIn(song, from, to) };
}

/**
 * Puts a piece of time in at `at` (Paste time): silence first, then what the piece held, on the tracks that are still
 * in the song. Returns false when the song would pass its longest.
 */
export function pasteTime(song: Song, piece: TimePiece, at: number): boolean {
  if (!insertSilence(song, at, piece.beats)) return false;
  const end = at + piece.beats;
  for (const t of song.tracks) {
    const lanes = piece.lanes[t.id];
    if (!lanes) continue;
    let lane = 0;
    mapLanes(t, (clips) => {
      const next = namer(clips);
      // A clip that ran past the piece's end when it was taken is cut there, as the original was.
      const made = (lanes[lane++] ?? []).map((c) => ({ ...structuredClone(c), id: next(), start: r4(c.start + at) }));
      return [...clips, ...recordOver(made, end, end + 1e6, song.tempo, next)].sort((a, b) => a.start - b.start);
    });
  }
  const put = (a: Automation | undefined, add: Automation | undefined) => {
    if (!a || !add) return;
    for (const [k, pts] of Object.entries(add)) a[k] = [...(a[k] ?? []), ...pts.map((p) => ({ ...p, beat: r4(p.beat + at) }))].sort((x, y) => x.beat - y.beat);
  };
  for (const t of song.tracks) {
    const add = piece.auto[t.id];
    if (add && Object.keys(add).length) { t.auto ??= {}; put(t.auto, add); }
  }
  if (piece.auto[''] && Object.keys(piece.auto['']).length && song.main) { song.main.auto ??= {}; put(song.main.auto, piece.auto['']); }
  layMoves(song, piece.moves, at, end);
  return true;
}

/** Takes the time from `from` to `to` out of the song (Cut time), handing back what was in it. */
export function cutTime(song: Song, from: number, to: number): TimePiece | null {
  const piece = copyTime(song, from, to);
  return piece && deleteTime(song, from, to) ? piece : null;
}

/**
 * Plays the time from `from` to `to` twice: silence is put in at `to` and filled with a copy of what is in the
 * stretch, clips (cut at its edges) and automation alike. Returns false when the song would pass its longest.
 */
export function duplicateTime(song: Song, from: number, to: number): boolean {
  const piece = copyTime(song, from, to);
  if (!piece || song.bars + piece.beats / barBeats(song) > MAX_BARS + 1e-9) return false;
  // The original is cut at the stretch's start too, so it reads as the copy does.
  for (const t of song.tracks) mapLanes(t, (clips) => recordOver(clips, from, from, song.tempo, namer(clips)));
  return piece ? pasteTime(song, piece, to) : false;
}
