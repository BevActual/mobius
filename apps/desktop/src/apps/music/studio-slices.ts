import { FIRST_SLICE, MAX_SLICES, type SamplerSound, type SongNote } from './song-format';
import type { Peaks } from './studio-wave';

/**
 * Slicing a sample, as Simpler's Slicing mode (Live 12 manual, 36.8.3): the region cut into slices that each play from
 * their own note, the first from C1 (MIDI 36). Slice By places the cuts: at the sample's hits (Transient, more of them
 * the higher the Sensitivity, up to 64), at beat divisions (Beat), or into equal parts (Region).
 */

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
/** Hits closer than this (seconds) are one hit. */
const HIT_GAP = 0.05;

/** The sample's length in seconds, as its peaks cover it. */
export const peaksSeconds = (p: Peaks): number => (p.rate > 0 ? (p.peaks.length * p.per) / p.rate : 0);

/** The region's slices at equal parts: `parts` of them from `start` to `end` (seconds). */
export function regionSlices(start: number, end: number, parts: number): number[] {
  const n = Math.max(1, Math.min(MAX_SLICES, Math.round(parts)));
  if (!(end > start)) return [r5(start)];
  return Array.from({ length: n }, (_, i) => r5(start + ((end - start) * i) / n));
}

/** The region's slices every `division` beats at `tempo`, from `start` (seconds), at most 64. */
export function beatSlices(start: number, end: number, tempo: number, division: number): number[] {
  const step = (division * 60) / tempo;
  if (!(end > start) || !(step > 0)) return [r5(start)];
  const out: number[] = [];
  for (let t = start; t < end - 1e-6 && out.length < MAX_SLICES; t = start + step * out.length) out.push(r5(t));
  return out;
}

/**
 * The region's slices at its hits: where the sound's level jumps up from what came before. `sensitivity` 0 to 1:
 * higher finds quieter and smaller jumps, so more slices, up to 64. The region's start is always the first.
 */
export function transientSlices(p: Peaks, start: number, end: number, sensitivity: number): number[] {
  const perSec = p.rate / p.per;
  if (!(perSec > 0) || !(end > start)) return [r5(start)];
  const level = p.peaks.map(([lo, hi]) => Math.max(Math.abs(lo), Math.abs(hi)));
  const a = Math.max(0, Math.floor(start * perSec));
  const b = Math.min(level.length, Math.ceil(end * perSec));
  const loudest = level.slice(a, b).reduce((m, v) => Math.max(m, v), 0);
  if (loudest <= 0) return [r5(start)];
  const s = Math.max(0, Math.min(1, sensitivity));
  // A hit must reach this share of the loudest, and jump by this much over the level just before it.
  const floor = loudest * (0.5 - 0.45 * s);
  const jump = 1.2 + 2.8 * (1 - s);
  // What came before: the highest level over the last 20 ms.
  const back = Math.max(1, Math.round(0.02 * perSec));
  const hits: { at: number; strength: number }[] = [];
  let last = -Infinity;
  for (let i = a + 1; i < b; i++) {
    let before = 0;
    for (let j = Math.max(a, i - back); j < i; j++) before = Math.max(before, level[j]!);
    const v = level[i]!;
    if (v < floor || v < before * jump) continue;
    const at = i / perSec;
    if (at - last < HIT_GAP || at - start < HIT_GAP) continue;
    hits.push({ at, strength: v / Math.max(before, loudest * 0.01) });
    last = at;
  }
  // The strongest 63 hits, in time order, after the region's start.
  const kept = hits.sort((x, y) => y.strength - x.strength).slice(0, MAX_SLICES - 1).map((h) => r5(h.at)).sort((x, y) => x - y);
  return [r5(start), ...kept];
}

/** The slices a sampler's settings make of its sample (`seconds` long), by its Slice By. Manual keeps its own. */
export function slicesFor(s: SamplerSound, peaks: Peaks | null, seconds: number, tempo: number): number[] {
  const start = s.start ?? 0;
  const end = Math.min(s.end ?? seconds, seconds || Infinity);
  switch (s.sliceBy ?? 'transient') {
    case 'manual': return s.slices?.length ? s.slices : [r5(start)];
    case 'beat': return beatSlices(start, end, tempo, s.division ?? 1);
    case 'region': return regionSlices(start, end, s.regions ?? 8);
    case 'transient': return peaks ? transientSlices(peaks, start, end, s.sensitivity ?? 0.5) : s.slices?.length ? s.slices : [r5(start)];
  }
}

/** A slice's note: C1 up. */
export const sliceNote = (k: number): number => FIRST_SLICE + k;

/**
 * The notes that play the slices back in order, each where it falls in the sample at `tempo` (Live's "Slice to New
 * MIDI Track": the clip plays the loop as it was), each as long as its slice. In beats from the region's start.
 */
export function slicesInOrder(slices: readonly number[], end: number, tempo: number): SongNote[] {
  const first = slices[0] ?? 0;
  const beat = (t: number) => Math.round(((t - first) * tempo) / 60 * 1e4) / 1e4;
  return slices.map((t, k) => {
    const next = slices[k + 1] ?? end;
    return { pitch: sliceNote(k), start: beat(t), length: Math.max(1 / 16, beat(next) - beat(t)), velocity: 1 };
  });
}
