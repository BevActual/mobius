import { MAIN_VOLUME, type Song } from './song-format';

/**
 * Playing with the whole song in Session: six pads held and one finger over Move, all done by the engine after
 * everything else (mobius-audio `perform.rs`). What was played is kept in the song (`main.moves`), so a take sounds in
 * Arrange as it did when it was played.
 */
export type PadKind = 'close' | 'stutter' | 'echo' | 'out' | 'slow' | 'lift';
export const PADS: readonly { kind: PadKind; name: string; about: string; draw: string }[] = [
  { kind: 'close', name: 'Close the filter', about: 'The song goes dark, as if behind a door', draw: 'M2 5H12C16 5 18 12 22 18' },
  { kind: 'stutter', name: 'Stutter', about: 'The last half beat again and again', draw: 'M3 5V17M7 5V17M11 5V17M17 5V17' },
  { kind: 'echo', name: 'Echo out', about: 'The song leaves on its own echo', draw: 'M3 3V19M9 6V16M15 8V14M21 10V12' },
  { kind: 'out', name: 'Drop out', about: 'Silence, until you let go', draw: 'M2 6H11V17H22' },
  { kind: 'slow', name: 'Slow to a stop', about: 'Like a hand on a record', draw: 'M2 5C10 5 12 17 22 17' },
  { kind: 'lift', name: 'Lift off', about: 'The low end goes and the room opens', draw: 'M2 18C12 18 16 12 21 3' },
];

/** One thing played with the whole song: a pad held, or a path over Move, its points a beat (from its start), x and y. */
export type Move = { kind: PadKind; start: number; length: number } | { kind: 'path'; start: number; length: number; points: [number, number, number][] };
export const moveName = (m: Move): string => PADS.find((p) => p.kind === m.kind)?.name ?? 'Move';

/** Where a finger is on Move: darker -1 to brighter 1, and how much room, 0 to 1. */
export interface MoveAt { x: number; y: number }
export const AT_REST: MoveAt = { x: 0, y: 0 };

const MAX_MOVES = 2000, MAX_POINTS = 4000;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const within = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);

/** The moves in a song file, those that make sense, in order; undefined when there are none. */
export function readMoves(value: unknown, beats: number): Move[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: Move[] = [];
  for (const raw of value.slice(0, MAX_MOVES) as Record<string, unknown>[]) {
    if (!raw || typeof raw !== 'object') continue;
    const start = within(raw.start, 0, Infinity), length = within(raw.length, 0, Infinity);
    if (start === null || !length || start >= beats) continue;
    const at = { start: r4(start), length: r4(Math.min(length, beats - start)) };
    if (raw.kind === 'path') {
      const points = (Array.isArray(raw.points) ? raw.points.slice(0, MAX_POINTS) as unknown[] : []).flatMap((p): [number, number, number][] => {
        if (!Array.isArray(p)) return [];
        const beat = within(p[0], 0, Infinity), x = within(p[1], -1, 1), y = within(p[2], 0, 1);
        return beat === null || x === null || y === null ? [] : [[r4(beat), r4(x), r4(y)]];
      }).sort((a, b) => a[0] - b[0]);
      if (points.length) out.push({ kind: 'path', ...at, points });
    } else if (PADS.some((p) => p.kind === raw.kind)) out.push({ kind: raw.kind as PadKind, ...at });
  }
  return out.length ? out.sort((a, b) => a.start - b.start) : undefined;
}

/** The part of a move from `from` to `to` (beats of the song), where it was; null when none of it is there. */
export function cutMove(m: Move, from: number, to: number): Move | null {
  const start = Math.max(m.start, from), end = Math.min(m.start + m.length, to);
  if (end - start < 1e-4) return null;
  if (m.kind !== 'path') return { ...m, start: r4(start), length: r4(end - start) };
  const shift = start - m.start, over = end - m.start;
  // Where the finger was as the cut begins is the last point before it.
  const before = m.points.filter((p) => p[0] <= shift).pop();
  const points: [number, number, number][] = [...(before ? [[0, before[1], before[2]] as [number, number, number]] : []), ...m.points.filter((p) => p[0] > shift && p[0] < over).map(([b, x, y]): [number, number, number] => [r4(b - shift), x, y])];
  return points.length ? { kind: 'path', start: r4(start), length: r4(end - start), points } : null;
}

const set = (song: Song, moves: Move[]) => {
  if (moves.length) song.main = { ...(song.main ?? { volume: MAIN_VOLUME }), moves: moves.sort((a, b) => a.start - b.start) };
  else if (song.main) delete song.main.moves;
};

/** The moves in a stretch of the song, from its start (Copy time). */
export const movesIn = (song: Song, from: number, to: number): Move[] => (song.main?.moves ?? []).flatMap((m) => { const c = cutMove(m, from, to); return c ? [{ ...c, start: r4(c.start - from) }] : []; });

/** Takes the moves out of a stretch and moves what comes after it by `by` beats (put in at `from` when they are one place). */
export function shiftMoves(song: Song, from: number, to: number, by: number): void {
  if (!song.main?.moves) return;
  const parts = song.main.moves.flatMap((m) => [cutMove(m, 0, from), cutMove(m, to, Infinity)].flatMap((c, i) => (c ? [i ? { ...c, start: r4(c.start + by) } : c] : [])));
  set(song, parts);
}

/** Lays moves into the song from `at` over what was played there before, through to `end`. */
export function layMoves(song: Song, moves: readonly Move[], at: number, end: number): void {
  const kept = (song.main?.moves ?? []).flatMap((m) => [cutMove(m, 0, at), cutMove(m, end, Infinity)].filter((c) => c !== null));
  if (song.main?.moves || moves.length) set(song, [...kept, ...moves.map((m) => ({ ...structuredClone(m), start: r4(m.start + at) }))]);
}

/** Takes one move out of the song. */
export function dropMove(song: Song, i: number): void { set(song, (song.main?.moves ?? []).filter((_, k) => k !== i)); }

/** What a hand has played so far, as it plays: pads and paths begun and not yet let go run to now. */
export class Played {
  readonly moves: Move[] = [];
  private pads = new Map<PadKind, Move>();
  private path: (Move & { kind: 'path' }) | null = null;
  pad(kind: PadKind, on: boolean, beat: number): void {
    const now = this.pads.get(kind);
    if (on && !now) { const m: Move = { kind, start: r4(beat), length: 0 }; this.pads.set(kind, m); this.moves.push(m); }
    if (!on && now) { now.length = r4(beat - now.start); this.pads.delete(kind); }
  }
  move(at: MoveAt | null, beat: number): void {
    if (!at) { if (this.path) this.path.length = r4(beat - this.path.start); this.path = null; return; }
    if (!this.path) { this.path = { kind: 'path', start: r4(beat), length: 0, points: [] }; this.moves.push(this.path); }
    const t = r4(beat - this.path.start), last = this.path.points[this.path.points.length - 1];
    if (last && t - last[0] < 1 / 32) { last[1] = r4(at.x); last[2] = r4(at.y); } else this.path.points.push([t, r4(at.x), r4(at.y)]);
  }
  /** Everything up to `beat`, from `from`, with what is still held ending there. */
  until(from: number, beat: number): Move[] {
    const held = new Set<Move>([...this.pads.values(), ...(this.path ? [this.path] : [])]);
    return this.moves.flatMap((m) => { const c = cutMove(held.has(m) ? { ...m, length: beat - m.start } : m, from, beat); return c ? [{ ...c, start: r4(c.start - from) }] : []; });
  }
}
