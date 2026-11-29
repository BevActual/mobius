/**
 * Music's pitch editor, first step: the notes sung or played in an audio clip, one at a time, as the engine finds them
 * (crates/mobius-audio/src/pitch.rs), laid out as blobs on a pitch grid with the line the pitch drifts along. Kept apart
 * from the screen so the layout can be tested.
 */
import { noteName } from './song-format';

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
