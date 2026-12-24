import { keyScale } from './midi-effects';
import { barBeats, type Clip, type Song, type SongNote, type Track } from './song-format';
import { rng } from './studio-generate';

/**
 * An idea for an empty place in Session: a loop that fits. Drums get a groove, a bass a line on the chords' roots,
 * something soft the chords themselves, anything else a short tune that says something twice. Every idea in one scene
 * is written over the same chords, in the song's key, near where the track already plays, so ideas side by side agree.
 */
const CHORDS: readonly (readonly number[])[] = [[0, 5, 3, 4], [0, 3, 5, 4], [5, 3, 0, 4], [0, 4, 5, 3], [0, 2, 3, 4], [0, 5, 2, 4], [3, 4, 0, 5], [0, 0, 3, 4]];
const SOFT = new Set(['pad', 'electric', 'wavetable', 'string']);
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** The chords of a scene, as steps of the scale, one a bar. */
export const chordsOf = (slot: number): readonly number[] => CHORDS[slot % CHORDS.length]!;

type Part = 'drums' | 'bass' | 'chords' | 'tune';
/** What a track is for: by what plays it, and how low what it already plays is. */
export function partOf(t: Pick<Track, 'instrument' | 'recorded' | 'clips' | 'slots' | 'name'>): { part: Part; middle: number } {
  const notes = [...(t.clips ?? []).flatMap((c) => c.notes), ...(t.slots ?? []).flatMap((c) => c?.notes ?? [])].map((n) => n.pitch).sort((a, b) => a - b);
  const middle = notes[Math.floor(notes.length / 2)];
  if (t.instrument === 'drums') return { part: 'drums', middle: 36 };
  if (t.instrument === 'bass' || /\bbass\b/i.test(t.name) || (middle !== undefined && middle < 50)) return { part: 'bass', middle: Math.min(middle ?? 40, 50) };
  if (SOFT.has(t.instrument) || /\b(pad|chords?|strings|organ)\b/i.test(t.name)) return { part: 'chords', middle: Math.max(52, Math.min(middle ?? 60, 72)) };
  return { part: 'tune', middle: Math.max(55, Math.min(middle ?? 69, 84)) };
}

function drums(r: () => number, perBar: number, bars: number): SongNote[] {
  const out: SongNote[] = [], hit = (pitch: number, start: number, velocity: number) => { out.push({ pitch, start: r4(start), length: 0.2, velocity: r4(velocity) }); };
  const four = r() < 0.45, open = r() < 0.6, sixteen = r() < 0.5;
  // The kicks between the beats, the same in every bar so it is a groove, with one more to turn the last round.
  const between = [0.75, 1.5, 1.75, 2.5, 2.75, 3.25, 3.5].filter(() => r() < 0.3);
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * perBar, last = bar === bars - 1;
    for (let b = 0; b < perBar; b++) {
      if (four || b === 0) hit(36, at + b, 0.95);
      if (b % 2 === 1) hit(38, at + b, 0.88);
      for (let k = 0; k < (sixteen ? 4 : 2); k++) {
        const t = b + k / (sixteen ? 4 : 2);
        if (open && t === perBar - 0.5) hit(46, at + t, 0.6); else hit(42, at + t, k === 0 ? 0.62 : t % 1 === 0.5 ? 0.5 : 0.32 + r() * 0.08);
      }
    }
    if (!four) for (const t of between) if (t < perBar) hit(36, at + t, 0.8);
    if (last) { hit(38, at + perBar - 0.25, 0.5); if (r() < 0.5) hit(38, at + perBar - 0.75, 0.4); }
  }
  return out;
}

/** An idea for `track` in scene `slot`; another `seed`, another idea. */
export function ideaFor(song: Song, track: Track, slot: number, seed: number): Clip {
  const r = rng(seed * 131 + slot * 17 + 7), perBar = barBeats(song), roots = chordsOf(slot);
  const { part, middle } = partOf(track);
  const { base, notes: scale } = keyScale(song.key);
  /** A step of the scale (7 to an octave) as the pitch nearest `middle` it can be, counted from the key's note below it. */
  const home = (part === 'bass' ? Math.floor((middle + 3 - base) / 12) : Math.round((middle - base) / 12)) * 12 + base;
  const pitch = (step: number) => home + scale[((step % 7) + 7) % 7]! + 12 * Math.floor(step / 7);
  const name = 'Idea';
  if (part === 'drums') return { name, bars: 2, notes: drums(r, perBar, 2) };
  const out: SongNote[] = [], add = (p: number, start: number, length: number, velocity: number) => { out.push({ pitch: Math.max(0, Math.min(127, p)), start: r4(start), length: r4(length), velocity: r4(velocity) }); };
  if (part === 'bass') {
    // One rhythm for all four bars: the root where it lands, then the octave, the fifth and the way to the next chord.
    const steps = Array.from({ length: perBar * 2 }, (_, i) => i / 2).filter((t) => t === 0 || r() < (t % 1 ? 0.55 : 0.4));
    const says = steps.map((t) => (t === 0 ? 0 : [0, 0, 7, 7, 4][Math.floor(r() * 5)]!));
    roots.forEach((root, bar) => steps.forEach((t, i) => {
      const turn = i === steps.length - 1 && t >= perBar - 1 && r() < 0.6;
      // Down an octave when the root is high, so the line stays low.
      add(pitch((root > 3 ? root - 7 : root) + (turn ? 6 : says[i]!)) , bar * perBar + t, Math.min(0.5, (steps[i + 1] ?? perBar) - t) * (r() < 0.3 ? 0.5 : 0.92), t === 0 ? 0.95 : 0.72 + r() * 0.15);
    }));
    return { name, bars: 4, notes: out };
  }
  if (part === 'chords') {
    const seventh = r() < 0.6, stabs = r() < 0.35 ? [0, 1.5, 3].filter((t) => t < perBar) : [0];
    let before: number[] = [];
    roots.forEach((root, bar) => {
      const steps = [0, 2, 4, ...(seventh ? [6] : [])];
      // The turn of the chord that moves least from the one before it.
      const turns = [-2, -1, 0, 1, 2].map((n) => steps.map((s, i) => pitch(root + s + 7 * Math.floor((i + n) / steps.length) - (root > 3 ? 7 : 0))).sort((a, b) => a - b));
      const far = (c: number[]) => (before.length ? c.reduce((m, p, i) => m + Math.abs(p - before[i]!), 0) : Math.abs(c.reduce((m, p) => m + p, 0) / c.length - middle));
      const chord = turns.reduce((a, b) => (far(b) < far(a) - 1e-9 ? b : a));
      before = chord;
      stabs.forEach((t, i) => { for (const p of chord) add(p, bar * perBar + t, ((stabs[i + 1] ?? perBar) - t) * (stabs.length > 1 ? 0.7 : 0.97), 0.62 + (i ? 0 : 0.08)); });
    });
    return { name, bars: 4, notes: out };
  }
  // A tune: a phrase of one bar, said, answered lower or higher, said again, and brought home.
  const rhythm: number[] = [];
  for (let t = r() < 0.3 ? 0.5 : 0; t < perBar - 0.25; t += [0.5, 0.5, 0.75, 1, 1.5][Math.floor(r() * 5)]!) rhythm.push(t);
  let step = [2, 4, 7][Math.floor(r() * 3)]!;
  const phrase = rhythm.map(() => { const now = step; step = Math.max(-1, Math.min(9, step + [-2, -1, -1, 1, 1, 2, 3][Math.floor(r() * 7)]!)); return now; });
  const lean = r() < 0.5 ? -2 : 2;
  roots.forEach((root, bar) => rhythm.forEach((t, i) => {
    if (bar === 3 && i > 0 && t >= perBar / 2) return;
    let s = phrase[i]! + (bar === 1 ? lean : 0);
    // On a strong beat, and at the end, a note of the chord.
    if (t % 2 === 0 || (bar === 3 && (rhythm[i + 1] ?? perBar) >= perBar / 2)) { const off = (((s - root) % 7) + 7) % 7; s += off === 1 || off === 5 ? -1 : off === 3 || off === 6 ? 1 : 0; }
    add(pitch(s), bar * perBar + t, Math.min((rhythm[i + 1] ?? perBar) - t, bar === 3 ? 2 : 1) * 0.92, 0.72 + (t % 1 === 0 ? 0.12 : 0) + r() * 0.06);
  }));
  return { name, bars: 4, notes: out };
}
