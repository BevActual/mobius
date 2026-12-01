/**
 * Music's pitch editor, first step: the notes sung or played in an audio clip, one at a time, as the engine finds them
 * (crates/mobius-audio/src/pitch.rs), laid out as blobs on a pitch grid with the line the pitch drifts along. Kept apart
 * from the screen so the layout can be tested.
 */
import { noteName, type ClipAudio, type SongNote, type Tune } from './song-format';

export interface PitchNote { start: number; end: number; pitch: number; level: number }
export interface PitchAnalysis { hop: number; curve: (number | null)[]; notes: PitchNote[] }

const cache = new Map<string, Promise<PitchAnalysis | null>>();

/** A file's notes from the engine, asked once per song and file; null when there is no engine or it couldn't read it. */
export function loadPitch(songPath: string, file: string): Promise<PitchAnalysis | null> {
  const key = `${songPath}\u0000${file}`;
  let got = cache.get(key);
  if (!got) {
    const m = typeof window === 'undefined' ? undefined : window.mobius?.music;
    got = m?.pitchNotes ? m.pitchNotes(songPath, file).then((r) => (r.ok ? { hop: r.hop, curve: r.curve, notes: r.notes } : null), () => null) : Promise.resolve(null);
    cache.set(key, got);
    void got.then((v) => { if (!v) cache.delete(key); });
  }
  return got;
}

/** The notes heard in the part of the file a clip plays (`offset` seconds in, for `seconds`), cut to it. */
export function notesIn(a: PitchAnalysis, offset: number, seconds: number): PitchNote[] {
  const end = offset + seconds;
  return a.notes.filter((n) => n.end > offset && n.start < end).map((n) => ({ ...n, start: Math.max(n.start, offset), end: Math.min(n.end, end) }));
}

/** The rows shown: whole notes from a little under the lowest to a little over the highest, at least an octave. */
export function pitchRange(notes: readonly PitchNote[]): { lo: number; hi: number } {
  if (!notes.length) return { lo: 48, hi: 72 };
  let lo = Math.floor(Math.min(...notes.map((n) => n.pitch))) - 2;
  let hi = Math.ceil(Math.max(...notes.map((n) => n.pitch))) + 2;
  while (hi - lo < 12) { lo -= 1; hi += 1; }
  return { lo, hi };
}

/** Where a note's blob goes, as fractions of the view: left and width across the clip's time, top and height down its rows. */
export function blobBox(n: PitchNote, offset: number, seconds: number, range: { lo: number; hi: number }): { left: number; width: number; top: number; height: number } {
  const rows = range.hi - range.lo + 1;
  return { left: (n.start - offset) / seconds, width: (n.end - n.start) / seconds, top: (range.hi - Math.round(n.pitch)) / rows, height: 1 / rows };
}

/** How far a note is from its nearest whole note, in cents (−50 to 50). */
export const centsOff = (pitch: number): number => Math.round((pitch - Math.round(pitch)) * 100);

/** A note as words: its name, how far off it is, and when (for screen readers and tooltips). */
export function pitchWords(n: PitchNote): string {
  const c = centsOff(n.pitch);
  return `${noteName(Math.round(n.pitch))}${c ? ` ${c > 0 ? '+' : '−'}${Math.abs(c)} cents` : ''}, ${n.start.toFixed(2)} to ${n.end.toFixed(2)} s`;
}

/**
 * The pitch line across the clip as SVG path data in a box `cols` wide and `rows` high (a row a semitone, the top row
 * `range.hi`), broken where nothing sounds.
 */
export function curvePath(a: PitchAnalysis, offset: number, seconds: number, range: { lo: number; hi: number }, cols: number): string {
  const first = Math.max(0, Math.floor(offset / a.hop));
  const last = Math.min(a.curve.length - 1, Math.ceil((offset + seconds) / a.hop));
  let d = '';
  let pen = false;
  // One point per column at most, so a long clip stays a light path.
  const step = Math.max(1, Math.floor((last - first + 1) / Math.max(1, cols)));
  for (let i = first; i <= last; i += step) {
    const p = a.curve[i];
    if (p === null || p === undefined || p < range.lo - 1 || p > range.hi + 1) { pen = false; continue; }
    const x = ((i * a.hop - offset) / seconds) * cols;
    const y = range.hi - p + 0.5;
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(3)}`;
    pen = true;
  }
  return d;
}

/* ------------------------------------------------------------------------------------------------ Moving notes */


/** Whether a moved stretch is a note's: they cover the same part of the file (to 20 ms). */
const sameNote = (u: Tune, n: PitchNote) => Math.abs(u.start - n.start) < 0.02 && Math.abs(u.end - n.end) < 0.02;

/** How far a note found in the file is moved, in semitones (0 when it is not). */
export function shiftOf(a: Pick<ClipAudio, 'tune'>, n: PitchNote): number {
  return a.tune?.find((u) => sameNote(u, n))?.shift ?? 0;
}

/** How much of a note's drift and vibrato is taken out: 0 (as sung) to 1 (held steady). */
export function driftOf(a: Pick<ClipAudio, 'tune'>, n: PitchNote): number {
  return a.tune?.find((u) => sameNote(u, n))?.drift ?? 0;
}

/** How far a note is moved in time, in seconds (0 when it is not). */
export function timeOf(a: Pick<ClipAudio, 'tune'>, n: PitchNote): number {
  return a.tune?.find((u) => sameNote(u, n))?.time ?? 0;
}

/** How far a note's formants are moved, in semitones (0 when they are not). */
export function formantOf(a: Pick<ClipAudio, 'tune'>, n: PitchNote): number {
  return a.tune?.find((u) => sameNote(u, n))?.formant ?? 0;
}

/** The clip's moved notes with one note changed: moved to `shift` semitones, to hundredths, −24 to 24; with `drift` of
 *  its drift taken out; moved `time` seconds, to thousandths; and/or its formants moved `formant` semitones, to tenths,
 *  −12 to 12 (each kept as it was when left out). A note back as sung is left out. */
export function withMove(tune: readonly Tune[] | undefined, n: PitchNote, change: { shift?: number; drift?: number; time?: number; formant?: number }): Tune[] | undefined {
  const was = { tune: tune ? [...tune] : undefined };
  const s = Math.round(Math.max(-24, Math.min(24, change.shift ?? shiftOf(was, n))) * 100) / 100;
  const d = Math.round(Math.max(0, Math.min(1, change.drift ?? driftOf(was, n))) * 100) / 100;
  const t = Math.round(Math.max(-10, Math.min(10, change.time ?? timeOf(was, n))) * 1000) / 1000;
  const f = Math.round(Math.max(-12, Math.min(12, change.formant ?? formantOf(was, n))) * 10) / 10;
  const rest = (tune ?? []).filter((u) => !sameNote(u, n));
  const next = s || d || t || f ? [...rest, { start: n.start, end: n.end, shift: s, ...(d ? { drift: d } : {}), ...(t ? { time: t } : {}), ...(f ? { formant: f } : {}) }].sort((x, y) => x.start - y.start) : rest;
  return next.length ? next : undefined;
}

/** A note where it now plays in the file: moved by its time. */
export function heard(tune: readonly Tune[] | undefined, n: PitchNote): PitchNote {
  const t = timeOf({ tune: tune ? [...tune] : undefined }, n);
  return t ? { ...n, start: n.start + t, end: n.end + t } : n;
}

/** The nearest time a note (`i` of `notes`, in order) may be moved by: no nearer than 20 ms to the notes either side
 *  where they now play, nor past `bounds` (the part of the file the clip plays). */
export function roomFor(tune: readonly Tune[] | undefined, notes: readonly PitchNote[], i: number, time: number, bounds: { start: number; end: number }): number {
  const n = notes[i]!;
  const lo = Math.max(bounds.start, i > 0 ? heard(tune, notes[i - 1]!).end + 0.02 : -Infinity) - n.start;
  const hi = Math.min(bounds.end, i + 1 < notes.length ? heard(tune, notes[i + 1]!).start - 0.02 : Infinity) - n.end;
  if (lo > hi) return timeOf({ tune: tune ? [...tune] : undefined }, n);
  return Math.round(Math.max(lo, Math.min(hi, time)) * 1000) / 1000;
}

/** Every note in `notes` (in order) moved to start on its nearest line of a grid (`step` seconds apart, one line at
 *  `zero`), where there is room (Quantize Time). */
export function quantizeAll(tune: readonly Tune[] | undefined, notes: readonly PitchNote[], grid: { zero: number; step: number }, bounds: { start: number; end: number }): Tune[] | undefined {
  let next = tune ? [...tune] : undefined;
  if (!(grid.step > 0)) return next;
  notes.forEach((n, i) => {
    const line = grid.zero + Math.round((n.start - grid.zero) / grid.step) * grid.step;
    next = withMove(next, n, { time: roomFor(next, notes, i, line - n.start, bounds) });
  });
  return next;
}

/* The engine's time map (pitch.rs `time_map`), for drawing: where the sound heard at a moment comes from in the file. */
export function timeMap(tune: readonly Tune[] | undefined, found: readonly { start: number; end: number }[], seconds: number): [number, number][] {
  const moved = (tune ?? []).filter((u) => u.end > u.start && u.time).sort((x, y) => x.start - y.start);
  const map: [number, number][] = [[0, 0]];
  const kept: Tune[] = [];
  for (const u of moved) {
    const [heardAt, from] = map[map.length - 1]!;
    const t = u.time!;
    if (u.start + t > heardAt + 0.01 && u.start > from + 0.01 && u.end + t < seconds - 0.01 && u.end < seconds) {
      map.push([u.start + t, u.start], [u.end + t, u.end]);
      kept.push(u);
    }
  }
  map.push([seconds, seconds]);
  const fixed: number[] = [];
  for (const u of kept) {
    const others = found.filter((n) => Math.abs(n.start - u.start) > 0.02 || Math.abs(n.end - u.end) > 0.02);
    const before = others.filter((n) => n.end <= u.start + 0.02).sort((x, y) => y.end - x.end)[0];
    if (before) fixed.push(u.start - before.end > 0.03 ? before.end : before.start);
    const after = others.filter((n) => n.start >= u.end - 0.02).sort((x, y) => x.start - y.start)[0];
    if (after) fixed.push(after.start - u.end > 0.03 ? after.start : after.end);
  }
  for (const f of fixed) {
    const k = map.findIndex((m) => m[1] >= f);
    const a = map[k - 1], b = map[k];
    if (a && b && f > a[1] + 0.01 && f > a[0] + 0.01 && f < b[1] - 0.01 && f < b[0] - 0.01) map.splice(k, 0, [f, f]);
  }
  return map;
}
export function sourceAt(map: readonly [number, number][], t: number): number {
  let k = 0;
  while (k < map.length && map[k]![0] <= t) k++;
  const a = map[k - 1], b = map[k];
  if (a && b && b[0] > a[0]) return a[1] + ((t - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
  return a ? a[1] + (t - a[0]) : t;
}

/** The clip's moved notes with one note moved to `shift` semitones (0 puts its pitch back), keeping its drift. */
export const withShift = (tune: readonly Tune[] | undefined, n: PitchNote, shift: number) => withMove(tune, n, { shift });

/** The nearest whole note to `pitch` in `key` (pitch classes, 0 for C), or any whole note with no key. */
export function nearestIn(pitch: number, key?: ReadonlySet<number>): number {
  const near = Math.round(pitch);
  if (!key?.size) return near;
  for (let d = 0; d < 12; d++) {
    // Nearer first; of two as near, the one the pitch leans toward.
    const order = pitch >= near ? [near + d, near - d] : [near - d, near + d];
    const hit = order.filter((p) => key.has(((p % 12) + 12) % 12)).sort((x, y) => Math.abs(x - pitch) - Math.abs(y - pitch))[0];
    if (hit !== undefined) return hit;
  }
  return near;
}

/** The next whole note up (`by` 1) or down (−1) from `pitch` in `key` (any with no key). */
export function stepIn(pitch: number, by: 1 | -1, key?: ReadonlySet<number>): number {
  let p = by > 0 ? Math.floor(pitch + 1e-6) + 1 : Math.ceil(pitch - 1e-6) - 1;
  for (let k = 0; k < 12 && key?.size && !key.has(((p % 12) + 12) % 12); k++) p += by;
  return p;
}

/** The shift that puts a note right on its nearest note (Correct Pitch), from where it now sounds: in `key` when one is
 *  given (snapped to the song's scale). */
export function correctShift(n: PitchNote, shift: number, key?: ReadonlySet<number>): number {
  const now = n.pitch + shift;
  return Math.round((nearestIn(now, key) - n.pitch) * 100) / 100;
}

/** Every note in `notes` corrected to its nearest note (in `key` when given), keeping how far each was moved. */
export function correctAll(tune: readonly Tune[] | undefined, notes: readonly PitchNote[], key?: ReadonlySet<number>): Tune[] | undefined {
  let next = tune ? [...tune] : undefined;
  for (const n of notes) next = withShift(next, n, correctShift(n, shiftOf({ tune: next }, n), key));
  return next;
}

/** The pitch line with the moved notes' stretches moved with them, in pitch and in time. */
export function movedCurve(a: PitchAnalysis, tune: readonly Tune[] | undefined): PitchAnalysis {
  if (!tune?.length) return a;
  // Each stretch's own pitch (the middle of its readings), which its drift is drawn in toward.
  const centers = tune.map((u) => {
    const v = a.curve.slice(Math.floor(u.start / a.hop), Math.ceil(u.end / a.hop)).filter((p): p is number => p !== null).sort((x, y) => x - y);
    return v.length ? v[Math.floor(v.length / 2)]! : null;
  });
  const at = (j: number) => {
    const p = a.curve[j];
    if (p === null || p === undefined) return null;
    const t = j * a.hop;
    const k = tune.findIndex((x) => t >= x.start && t < x.end);
    if (k < 0) return p;
    const u = tune[k]!, c = centers[k];
    return (c === null || c === undefined ? p : c + (p - c) * (1 - (u.drift ?? 0))) + u.shift;
  };
  const map = tune.some((u) => u.time) ? timeMap(tune, a.notes, a.curve.length * a.hop) : null;
  return { ...a, curve: a.curve.map((_, i) => at(map ? Math.round(sourceAt(map, i * a.hop) / a.hop) : i)) };
}

/* ------------------------------------------------------------------------------------------------ Voice layers */

/**
 * Voice layers: another part made from one take, as a singer double-tracks a line or sings a harmony over it. A copy of
 * the clip on a track of its own, with its notes moved by the engine (no model): a double, the same notes a few cents
 * and milliseconds apart, as a second take is; or a harmony, each note moved along the song's scale (a third above is
 * two notes of the scale up from the note as corrected), so it stays in key.
 */
export type LayerKind = 'double' | 'thirdUp' | 'thirdDown' | 'fifthUp' | 'sixthDown' | 'octaveUp' | 'octaveDown';
export const LAYERS: readonly { kind: LayerKind; name: string; detail: string }[] = [
  { kind: 'double', name: 'Double', detail: 'The same notes, a little apart, as a second take' },
  { kind: 'thirdUp', name: 'Third above', detail: 'Two notes of the scale up' },
  { kind: 'thirdDown', name: 'Third below', detail: 'Two notes of the scale down' },
  { kind: 'fifthUp', name: 'Fifth above', detail: 'Four notes of the scale up' },
  { kind: 'sixthDown', name: 'Sixth below', detail: 'Five notes of the scale down' },
  { kind: 'octaveUp', name: 'Octave above', detail: 'Twelve semitones up' },
  { kind: 'octaveDown', name: 'Octave below', detail: 'Twelve semitones down' },
];
/** Scale steps each harmony moves by (an octave is 12 semitones, whatever the scale). */
const STEPS: Partial<Record<LayerKind, number>> = { thirdUp: 2, thirdDown: -2, fifthUp: 4, sixthDown: -5 };

/** A number from -1 to 1 that is always the same for a note and a salt, so a double comes out the same each time. */
function wobble(start: number, salt: number): number {
  let h = Math.round(start * 1000) * 2654435761 + salt * 40503;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (((h ^ (h >>> 15)) >>> 0) / 0xffffffff) * 2 - 1;
}

/** The note `steps` notes of `key` away from `pitch` (a whole note in the key). */
export function scaleStep(pitch: number, steps: number, key: ReadonlySet<number>): number {
  let p = pitch;
  for (let k = 0; k < Math.abs(steps); k++) p = stepIn(p, steps > 0 ? 1 : -1, key);
  return p;
}

/**
 * The clip's moved notes for a layer of `kind`, from the take's own (`tune`): every note in `notes` (the ones the clip
 * plays, in order) moved for the layer, keeping how each was moved in time and its drift and formant. `key` is the
 * song's scale; `bounds` the part of the file the clip plays, which a double's notes stay inside.
 */
export function layerTune(tune: readonly Tune[] | undefined, notes: readonly PitchNote[], kind: LayerKind, key: ReadonlySet<number>, bounds: { start: number; end: number }): Tune[] | undefined {
  let next = tune ? [...tune] : undefined;
  notes.forEach((n, i) => {
    const shift = shiftOf({ tune: next }, n);
    if (kind === 'double') {
      // A few cents off (5 to 12) and 8 to 25 ms late or early, as a second take is; a little of its drift taken out.
      const cents = Math.sign(wobble(n.start, 1) || 1) * (0.05 + Math.abs(wobble(n.start, 2)) * 0.07);
      const ms = Math.sign(wobble(n.start, 3) || 1) * (0.008 + Math.abs(wobble(n.start, 4)) * 0.017);
      next = withMove(next, n, { shift: shift + cents, drift: Math.max(driftOf({ tune: next }, n), 0.15) });
      next = withMove(next, n, { time: roomFor(next, notes, i, timeOf({ tune: next }, n) + ms, bounds) });
      return;
    }
    const octave = kind === 'octaveUp' ? 12 : kind === 'octaveDown' ? -12 : 0;
    const target = octave ? n.pitch + shift + octave : scaleStep(nearestIn(n.pitch + shift, key), STEPS[kind]!, key);
    next = withShift(next, n, target - n.pitch);
  });
  return next;
}

/** How a layer's track is set: its name, and for a double, panned off to one side with the take, a little quieter. */
export function layerTrack(name: string, kind: LayerKind, take: { volume: number; pan: number }): { name: string; volume: number; pan: number } {
  const label = LAYERS.find((l) => l.kind === kind)!.name;
  const volume = Math.round(take.volume * (kind === 'double' ? 0.8 : 0.7) * 100) / 100;
  const pan = kind === 'double' ? (take.pan > 0 ? -0.4 : 0.4) : take.pan;
  return { name: `${name} ${label.toLowerCase()}`.slice(0, 60), volume, pan };
}

/* ------------------------------------------------------------------------------------------------ Notes to an instrument */

/**
 * The notes of a take as MIDI notes (as Live 12's Convert Melody to New MIDI Track does), for playing a hummed or sung
 * line on any instrument: each note where it now plays and at the pitch it now sounds (the pitch editor's moves kept),
 * in the clip's beats (`beat` seconds of the file a beat, the clip's beat 0 at `offset`), cut to the clip's `length`.
 * Louder notes play harder: -50 dBFS and below at 0.3, 0 dBFS at 1. Times are kept to 1/64 of a beat.
 */
export function melodyNotes(notes: readonly PitchNote[], tune: readonly Tune[] | undefined, offset: number, beat: number, length: number): SongNote[] {
  if (!(beat > 0)) return [];
  const q = (b: number) => Math.round(b * 64) / 64;
  return notes.flatMap((n): SongNote[] => {
    const at = heard(tune, n);
    const start = q(Math.max(0, (at.start - offset) / beat));
    const end = q(Math.min(length, (at.end - offset) / beat));
    if (end - start < 1 / 64) return [];
    const pitch = Math.max(0, Math.min(127, Math.round(n.pitch + shiftOf({ tune: tune ? [...tune] : undefined }, n))));
    const velocity = Math.round((0.3 + 0.7 * Math.max(0, Math.min(1, (n.level + 50) / 50))) * 100) / 100;
    return [{ pitch, start, length: end - start, velocity }];
  }).sort((a, b) => a.start - b.start);
}
