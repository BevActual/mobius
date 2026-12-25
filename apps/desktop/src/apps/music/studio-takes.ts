/**
 * Take lanes and comping, our take on Live 12's take lanes: each pass recorded in Arrange is kept as a take lane under
 * its track, and the best parts of each are put together in the track's main lane, the one that plays.
 *
 * - A recording lands in the main lane as before, and a copy goes in a new take lane ("Take 1", "Take 2", ...); the
 *   main lane's clip remembers which take it came from.
 * - Comping copies a stretch of a take lane into the main lane, in place of what the main lane had there (a stretch
 *   where the take is silent comps silence, as in Live).
 * - A comped stretch can be swapped for the same stretch of the take before or after it.
 *
 * Every function changes the track it is given (inside the song's `change`), so each is one Undo step.
 */
import { MAX_TAKES, newClipId, type ArrangeClip, type SongNote, type Take, type Track } from './song-format';
import { recordOver } from './studio-view';
import { apartId } from '../../common/basics/apart-id';

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** Makes ids not yet used by `clips` (or by ones made before). */
function namer(clips: readonly ArrangeClip[]): () => string {
  const made: ArrangeClip[] = [...clips];
  return () => {
    const id = newClipId(made);
    made.push({ id, start: 0, length: 0, notes: [] });
    return id;
  };
}

/** A name for a new take lane: one more than the highest "Take N" there is. */
export function nextTakeName(track: Pick<Track, 'takes'>): string {
  const n = Math.max(0, ...(track.takes ?? []).map((t) => /^Take (\d+)$/.exec(t.name)?.[1]).filter((v): v is string => !!v).map(Number));
  return `Take ${n + 1}`;
}

function newTakeId(track: Pick<Track, 'takes'>): string {
  const taken = new Set((track.takes ?? []).map((t) => t.id));
  return apartId('k', taken.size + 1, taken);
}

/**
 * Adds a take lane holding copies of `clips` (none for an empty lane made by hand). Past [`MAX_TAKES`] the oldest lane
 * goes. Returns the new lane.
 */
export function addTake(track: Track, clips: readonly ArrangeClip[] = [], name?: string): Take {
  const take: Take = { id: newTakeId(track), name: name ?? nextTakeName(track), clips: [] };
  const next = namer([]);
  take.clips = clips.map((c) => {
    const { take: _from, ...rest } = structuredClone(c);
    return { ...rest, id: next() };
  }).sort((a, b) => a.start - b.start);
  const takes = [...(track.takes ?? []), take];
  while (takes.length > MAX_TAKES) {
    const gone = takes.shift()!;
    forgetTake(track, gone.id);
  }
  track.takes = takes;
  return take;
}

/** A recording that just landed in the main lane as `clip`: kept as a new take lane too, and marked as from it. The
 *  lanes show themselves once a track has two takes, when there is something to choose between. */
export function keepTake(track: Track, clip: ArrangeClip): Take {
  const take = addTake(track, [clip]);
  const main = track.clips.find((c) => c.id === clip.id);
  if (main) main.take = take.id;
  if ((track.takes?.length ?? 0) >= 2) track.takesShown = true;
  return take;
}

/** A MIDI recording pass (its notes, in song time), kept as a new take lane: one clip over the bars it played in. The
 *  main lane keeps the notes as recorded (MIDI recording adds to what is there). Null when nothing was played. */
export function keepNotesTake(track: Track, notes: readonly SongNote[], perBar: number): Take | null {
  if (notes.length === 0) return null;
  const from = Math.floor(Math.min(...notes.map((n) => n.start)) / perBar + 1e-9) * perBar;
  const to = Math.max(from + perBar, Math.ceil(Math.max(...notes.map((n) => n.start + n.length)) / perBar - 1e-9) * perBar);
  const clip: ArrangeClip = { id: 'c1', start: from, length: to - from, notes: notes.map((n) => ({ ...n, start: r4(n.start - from) })).sort((a, b) => a.start - b.start || a.pitch - b.pitch) };
  const take = addTake(track, [clip]);
  if ((track.takes?.length ?? 0) >= 2) track.takesShown = true;
  return take;
}

function forgetTake(track: Track, id: string): void {
  for (const c of track.clips) if (c.take === id) delete c.take;
}

export function renameTake(track: Track, id: string, name: string): void {
  const take = track.takes?.find((t) => t.id === id);
  if (take && name.trim()) take.name = name.trim().slice(0, 60);
}

/** Removes a take lane. What was comped from it stays in the main lane. */
export function removeTake(track: Track, id: string): void {
  if (!track.takes) return;
  track.takes = track.takes.filter((t) => t.id !== id);
  forgetTake(track, id);
  if (track.takes.length === 0) {
    delete track.takes;
    delete track.takesShown;
  }
}

/** What take lane `id` has from `from` to `to`, cut at both ends. */
export function takeStretch(take: Take, from: number, to: number, tempo: number): ArrangeClip[] {
  const next = namer(take.clips);
  return recordOver(recordOver(take.clips, 0, from, tempo, next), to, Number.MAX_SAFE_INTEGER, tempo, next);
}

/**
 * Comps: puts what take lane `id` has from `from` to `to` in the track's main lane, in place of what was there.
 * Returns false when there is no such lane or no stretch.
 */
export function compFrom(track: Track, id: string, from: number, to: number, tempo: number): boolean {
  const take = track.takes?.find((t) => t.id === id);
  if (!take || to - from < 1e-6) return false;
  const pieces = takeStretch(take, from, to, tempo);
  const next = namer([...track.clips, ...pieces]);
  const kept = recordOver(track.clips, from, to, tempo, next);
  const ids = namer(kept);
  const placed = pieces.map((c) => ({ ...structuredClone(c), id: ids(), start: r4(c.start), take: id }));
  track.clips = [...kept, ...placed].sort((a, b) => a.start - b.start);
  return true;
}

/** The take lanes that have something from `from` to `to`, in lane order. */
function takesWith(track: Track, from: number, to: number): Take[] {
  return (track.takes ?? []).filter((t) => t.clips.some((c) => c.start < to - 1e-9 && c.start + c.length > from + 1e-9));
}

/**
 * Swaps the main lane's clip `clipId` (comped from a take) for the same stretch of the take lane before (`by` -1) or
 * after (`by` 1) it that has something there, going round. Returns the take now playing there, or null.
 */
export function swapComp(track: Track, clipId: string, by: 1 | -1, tempo: number): Take | null {
  const clip = track.clips.find((c) => c.id === clipId);
  if (!clip) return null;
  const from = clip.start, to = clip.start + clip.length;
  const choices = takesWith(track, from, to);
  if (choices.length === 0) return null;
  const at = choices.findIndex((t) => t.id === clip.take);
  const take = choices[at < 0 ? (by > 0 ? 0 : choices.length - 1) : (at + by + choices.length) % choices.length]!;
  if (take.id === clip.take && choices.length === 1) return null;
  return compFrom(track, take.id, from, to, tempo) ? take : null;
}

/** The song as the engine hears it: take lanes left out (they never play), and while one is auditioned, that lane
 *  played in place of its track's main lane. */
export function forEngine<S extends { tracks: Track[] }>(song: S, hearing: { track: string; take: string } | null): S {
  if (!song.tracks.some((t) => t.takes)) return song;
  return {
    ...song,
    tracks: song.tracks.map((t) => {
      if (!t.takes) return t;
      const { takes, takesShown: _shown, ...rest } = t;
      const heard = hearing?.track === t.id ? takes.find((k) => k.id === hearing.take) : undefined;
      return heard ? { ...rest, clips: heard.clips } : rest;
    }),
  };
}

/** Every lane of a track's clips (main first, then each take lane), changed by `fn`: for edits of the song's time. */
export function mapLanes(track: Track, fn: (clips: ArrangeClip[]) => ArrangeClip[]): void {
  track.clips = fn(track.clips);
  if (track.takes) for (const t of track.takes) t.clips = fn(t.clips);
}

/** One pass of a recording made with the loop on: where it lands in the song (beats), and how far into the take it
 *  starts (beats of the take). */
export interface LoopPass { start: number; length: number; skip: number }

/**
 * A take recorded while the loop played (Live 12, 19.4 "Recording in the Arrangement with the loop on"), cut into the
 * passes it made: the first from where it started to the loop's end, then one per time round from the loop's start,
 * the last stopping where the take does. A take that started outside the loop, or that never went round, is one pass.
 * Slivers under a sixty-fourth note are let go.
 */
export function loopPasses(start: number, length: number, cycle: { from: number; to: number } | null): LoopPass[] {
  const whole = [{ start, length, skip: 0 }];
  if (!cycle || cycle.to - cycle.from <= 1e-6 || start < cycle.from - 1e-6 || start >= cycle.to - 1e-6 || start + length <= cycle.to + 1e-6) return whole;
  const loop = cycle.to - cycle.from;
  const passes: LoopPass[] = [{ start, length: cycle.to - start, skip: 0 }];
  for (let skip = cycle.to - start; skip < length - 1 / 16; skip += loop) passes.push({ start: cycle.from, length: Math.min(loop, length - skip), skip });
  return passes;
}
