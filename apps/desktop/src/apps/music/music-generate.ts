import { keyScale } from './midi-effects';
import type { SongNote } from './song-format';

/**
 * Music's generators, after Live 12's (Live 12 manual, 11.3 "Generative Tools"): Rhythm, Seed, Shape, Stacks and
 * Euclidean, each writing notes over a stretch of a clip from a few settings, on this computer with no model. Pitches
 * in Seed, Shape and Stacks are kept in the song's key when `inKey` is on, as Live keeps a clip's scale (11.1). Every
 * setting is clamped, and the same settings and seed always give the same notes.
 */

export type GeneratorId = 'rhythm' | 'seed' | 'shape' | 'stacks' | 'euclidean';
export const GENERATORS: { id: GeneratorId; name: string; about: string }[] = [
  { id: 'rhythm', name: 'Rhythm', about: 'A pattern of one note, repeated to fill the clip' },
  { id: 'seed', name: 'Seed', about: 'Random notes within a range of pitches, lengths and velocities' },
  { id: 'shape', name: 'Shape', about: 'Notes that follow a shape between two pitches' },
  { id: 'stacks', name: 'Stacks', about: 'Chords in the key, one after another' },
  { id: 'euclidean', name: 'Euclidean', about: 'Up to four voices of evenly spread hits' },
];

/** A small random source from a seed, so a generator's output is the same each time for the same settings. */
export function rng(seed: number): () => number {
  let s = (Math.floor(seed) >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** `pulses` hits spread as evenly as they go over `steps` (Bjorklund's pattern, the first step a hit). */
export function euclid(steps: number, pulses: number): boolean[] {
  const n = Math.round(clamp(steps, 1, 64));
  const k = Math.round(clamp(pulses, 0, n));
  return Array.from({ length: n }, (_, i) => k > 0 && Math.floor((i * k) / n) !== Math.floor(((i - 1) * k) / n));
}

/** How many patterns `density` notes in `steps` steps can make: every way of choosing those steps. */
export function patternCount(steps: number, density: number): number {
  const n = Math.round(clamp(steps, 1, 16)), k = Math.round(clamp(density, 0, n));
  let c = 1;
  for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1);
  return Math.round(c);
}

/** n choose k, 0 when k is out of range. */
function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let c = 1;
  for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1);
  return Math.round(c);
}

/** The `index`th way of choosing `k` of `n` steps, in order (index 0 is the first `k` steps). */
function nthPattern(n: number, k: number, index: number): boolean[] {
  const out = Array<boolean>(n).fill(false);
  let left = k, rank = index;
  for (let i = 0; i < n && left > 0; i++) {
    // Patterns that put a hit here come before any that leave it out.
    const withHere = choose(n - i - 1, left - 1);
    if (rank < withHere) { out[i] = true; left--; } else rank -= withHere;
  }
  return out;
}

/** The pattern index the evenly spread (Euclidean) pattern has, so Rhythm starts on it. */
export function evenPattern(steps: number, density: number): number {
  const n = Math.round(clamp(steps, 1, 16)), k = Math.round(clamp(density, 0, n));
  const even = euclid(n, k);
  let rank = 0, left = k;
  for (let i = 0; i < n && left > 0; i++) {
    if (even[i]) left--; else rank += choose(n - i - 1, left - 1);
  }
  return rank;
}

export interface RhythmSettings { pitch: number; steps: number; density: number; pattern: number; step: number; split: number; shift: number; velocity: number; accent: number; accentEvery: number; accentOffset: number; seed: number }
export const RHYTHM_DEFAULTS: RhythmSettings = { pitch: 36, steps: 16, density: 4, pattern: evenPattern(16, 4), step: 0.25, split: 0, shift: 0, velocity: 0.7, accent: 0.95, accentEvery: 0, accentOffset: 0, seed: 1 };

/**
 * Rhythm (11.3.1): `density` notes placed in `steps` steps by `pattern`, each step `step` beats, the pattern repeated
 * to fill `span` beats; `split` the chance a step is played as two halves, `shift` steps moved later (or earlier),
 * `accentEvery` notes between accented ones (0 for none) starting `accentOffset` notes in.
 */
export function rhythm(s: RhythmSettings, span: number): SongNote[] {
  const n = Math.round(clamp(s.steps, 1, 16));
  const k = Math.round(clamp(s.density, 0, n));
  const pattern = nthPattern(n, k, Math.round(clamp(s.pattern, 0, patternCount(n, k) - 1)));
  const step = clamp(s.step, 1 / 32, 4);
  const shift = Math.round(clamp(s.shift, -n, n));
  const roll = rng(s.seed);
  const out: SongNote[] = [];
  let hit = 0;
  for (let i = 0; i * step < span - 1e-9; i++) {
    if (!pattern[(((i - shift) % n) + n) % n]) continue;
    const every = Math.round(clamp(s.accentEvery, 0, k));
    const accented = every > 0 && (hit - Math.round(s.accentOffset)) % (every + 1) === 0;
    const velocity = r4(clamp(accented ? s.accent : s.velocity, 0.01, 1));
    hit++;
    const start = i * step;
    const parts = roll() < clamp(s.split, 0, 1) ? 2 : 1;
    for (let p = 0; p < parts; p++) {
      const at = start + (p * step) / parts;
      if (at < span - 1e-9) out.push({ pitch: Math.round(clamp(s.pitch, 0, 127)), start: r4(at), length: r4(Math.min((step / parts) * 0.9, span - at)), velocity });
    }
  }
  return out;
}

/** The pitches from `low` to `high`, only those in `key` when it is given. */
function pitchesIn(low: number, high: number, key?: string): number[] {
  const lo = Math.round(clamp(Math.min(low, high), 0, 127)), hi = Math.round(clamp(Math.max(low, high), 0, 127));
  const scale = key ? keyScale(key) : null;
  const all: number[] = [];
  for (let p = lo; p <= hi; p++) if (!scale || scale.notes.includes((((p - scale.base) % 12) + 12) % 12)) all.push(p);
  return all.length ? all : [lo];
}

export interface SeedSettings { low: number; high: number; shortest: number; longest: number; softest: number; loudest: number; voices: number; density: number; inKey: boolean; seed: number }
export const SEED_DEFAULTS: SeedSettings = { low: 60, high: 72, shortest: 0.25, longest: 1, softest: 0.5, loudest: 0.9, voices: 1, density: 0.5, inKey: true, seed: 1 };

/**
 * Seed (11.3.2): random notes between `low` and `high`, lasting `shortest` to `longest` beats (each a grid of the
 * shortest), at `softest` to `loudest`, at most `voices` at once; `density` the share of the room they fill.
 */
export function seed(s: SeedSettings, span: number, key?: string): SongNote[] {
  const pitches = pitchesIn(s.low, s.high, s.inKey ? key : undefined);
  const short = clamp(Math.min(s.shortest, s.longest), 1 / 32, 4), long = clamp(Math.max(s.shortest, s.longest), short, 4);
  const voices = Math.round(clamp(s.voices, 1, 8));
  const roll = rng(s.seed);
  const out: SongNote[] = [];
  // Each voice walks the clip a note at a time; a step it leaves empty is a rest.
  for (let v = 0; v < voices; v++) {
    let at = 0;
    while (at < span - 1e-9) {
      const steps = 1 + Math.floor(roll() * Math.max(1, Math.round(long / short)));
      const length = Math.min(steps * short, span - at);
      if (roll() < clamp(s.density, 0, 1)) {
        const pitch = pitches[Math.floor(roll() * pitches.length)]!;
        const lo = clamp(Math.min(s.softest, s.loudest), 0.01, 1), hi = clamp(Math.max(s.softest, s.loudest), lo, 1);
        if (!out.some((n) => n.pitch === pitch && n.start < at + length - 1e-9 && n.start + n.length > at + 1e-9)) out.push({ pitch, start: r4(at), length: r4(length), velocity: r4(lo + roll() * (hi - lo)) });
      }
      at += length;
    }
  }
  return out.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

export type ShapeKind = 'rise' | 'fall' | 'arch' | 'valley' | 'wave' | 'saw';
export const SHAPES: { id: ShapeKind; name: string }[] = [
  { id: 'rise', name: 'Rise' }, { id: 'fall', name: 'Fall' }, { id: 'arch', name: 'Arch' }, { id: 'valley', name: 'Valley' }, { id: 'wave', name: 'Wave' }, { id: 'saw', name: 'Saw' },
];
/** Where a shape is, 0 to 1, at `t` (0 to 1) of the way along. */
export function shapeAt(kind: ShapeKind, t: number): number {
  const x = clamp(t, 0, 1);
  switch (kind) {
    case 'rise': return x;
    case 'fall': return 1 - x;
    case 'arch': return 1 - Math.abs(2 * x - 1);
    case 'valley': return Math.abs(2 * x - 1);
    case 'wave': return 0.5 - 0.5 * Math.cos(2 * Math.PI * x * 2);
    case 'saw': return (x * 4) % 1;
  }
}

export interface ShapeSettings { shape: ShapeKind; low: number; high: number; rate: number; tie: number; density: number; jitter: number; inKey: boolean; seed: number }
export const SHAPE_DEFAULTS: ShapeSettings = { shape: 'arch', low: 60, high: 79, rate: 0.25, tie: 0, density: 1, jitter: 0, inKey: true, seed: 1 };

/**
 * Shape (11.3.3): a note every `rate` beats at the pitch the shape is at, between `low` and `high`; `density` the share
 * of steps that play, `tie` the chance a note is held into the next, `jitter` how far a note may stray from the shape.
 */
export function shape(s: ShapeSettings, span: number, key?: string): SongNote[] {
  const pitches = pitchesIn(s.low, s.high, s.inKey ? key : undefined);
  const rate = clamp(s.rate, 1 / 32, 4);
  const roll = rng(s.seed);
  const out: SongNote[] = [];
  const count = Math.max(1, Math.round(span / rate));
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const jitter = (roll() * 2 - 1) * clamp(s.jitter, 0, 1);
    const at = clamp(shapeAt(s.shape, t) + jitter * 0.5, 0, 1);
    const pitch = pitches[Math.round(at * (pitches.length - 1))]!;
    const plays = roll() < clamp(s.density, 0, 1);
    const last = out[out.length - 1];
    // A tie holds the note before over this step when it is the same pitch, or plays on through a rest.
    if (last && Math.abs(last.start + last.length - i * rate) < 1e-6 && roll() < clamp(s.tie, 0, 1) && (!plays || last.pitch === pitch)) { last.length = r4(last.length + rate); continue; }
    if (plays) out.push({ pitch, start: r4(i * rate), length: r4(Math.min(rate, span - i * rate)), velocity: 0.8 });
  }
  return out;
}

export type ChordKind = 'triad' | 'seventh' | 'sus2' | 'sus4' | 'power';
export const CHORD_KINDS: { id: ChordKind; name: string; steps: number[] }[] = [
  { id: 'triad', name: 'Triad', steps: [0, 2, 4] }, { id: 'seventh', name: 'Seventh', steps: [0, 2, 4, 6] },
  { id: 'sus2', name: 'Sus2', steps: [0, 1, 4] }, { id: 'sus4', name: 'Sus4', steps: [0, 3, 4] }, { id: 'power', name: 'Power', steps: [0, 4, 7] },
];

export interface StacksSettings { roots: number[]; kind: ChordKind; inversion: number; octave: number; length: number; offset: number }
export const STACKS_DEFAULTS: StacksSettings = { roots: [0, 5, 3, 4], kind: 'triad', inversion: 0, octave: 4, length: 1, offset: 0 };

/**
 * Stacks (11.3.4): a chord on each scale step in `roots`, in the song's key, one after another to fill the span;
 * `inversion` moves its lowest notes up an octave (below 0, its highest down), `length` the share of its time each
 * chord holds and `offset` how far into it each starts, both in eighths of its time.
 */
export function stacks(s: StacksSettings, span: number, key: string): SongNote[] {
  const roots = s.roots.slice(0, 16).map((r) => Math.round(clamp(r, 0, 6)));
  if (!roots.length) return [];
  const { base, notes } = keyScale(key);
  const steps = CHORD_KINDS.find((c) => c.id === s.kind)?.steps ?? [0, 2, 4];
  const at = (step: number) => 12 * (Math.round(clamp(s.octave, 1, 7)) + 1) + base + notes[((step % 7) + 7) % 7]! + 12 * Math.floor(step / 7);
  const each = span / roots.length;
  const inv = Math.round(clamp(s.inversion, -4, 4));
  const out: SongNote[] = [];
  roots.forEach((root, i) => {
    let chord = steps.map((st) => at(root + st)).sort((a, b) => a - b);
    for (let n = 0; n < Math.abs(inv); n++) {
      chord = inv > 0 ? [...chord.slice(1), chord[0]! + 12] : [chord[chord.length - 1]! - 12, ...chord.slice(0, -1)];
    }
    const start = i * each + (clamp(s.offset, 0, 7) / 8) * each;
    const length = Math.max(1 / 16, Math.min(clamp(s.length, 1 / 8, 1) * each, i * each + each - start));
    for (const pitch of chord) out.push({ pitch: clamp(pitch, 0, 127), start: r4(start), length: r4(length), velocity: 0.75 });
  });
  return out;
}

export interface EuclidVoice { on: boolean; pitch: number; pulses: number; rotation: number; velocity: number }
export interface EuclideanSettings { steps: number; division: number; voices: EuclidVoice[] }
export const EUCLIDEAN_DEFAULTS: EuclideanSettings = { steps: 16, division: 0.25, voices: [
  { on: true, pitch: 36, pulses: 4, rotation: 0, velocity: 0.9 }, { on: true, pitch: 38, pulses: 2, rotation: 4, velocity: 0.8 },
  { on: true, pitch: 42, pulses: 7, rotation: 0, velocity: 0.6 }, { on: false, pitch: 39, pulses: 3, rotation: 2, velocity: 0.7 },
] };

/**
 * Euclidean (11.3.5): up to four voices, each `pulses` hits spread over `steps` steps of `division` beats, turned
 * `rotation` steps later, repeated to fill the span.
 */
export function euclidean(s: EuclideanSettings, span: number): SongNote[] {
  const steps = Math.round(clamp(s.steps, 1, 32));
  const div = clamp(s.division, 1 / 32, 4);
  const out: SongNote[] = [];
  for (const v of s.voices.slice(0, 4)) {
    if (!v.on) continue;
    const hits = euclid(steps, v.pulses);
    const rot = Math.round(v.rotation);
    for (let i = 0; i * div < span - 1e-9; i++) {
      if (hits[(((i - rot) % steps) + steps) % steps]) out.push({ pitch: Math.round(clamp(v.pitch, 0, 127)), start: r4(i * div), length: r4(Math.min(div * 0.9, span - i * div)), velocity: r4(clamp(v.velocity, 0.01, 1)) });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

/**
 * Generated notes put with what was there (11.1): a note already there stays unless a new one of the same pitch
 * overlaps it, then the new one takes its place.
 */
export function mergeGenerated(base: readonly SongNote[], made: readonly SongNote[]): SongNote[] {
  const kept = base.filter((n) => !made.some((m) => m.pitch === n.pitch && m.start < n.start + n.length - 1e-9 && m.start + m.length > n.start + 1e-9));
  return [...kept, ...made].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

export type GeneratorSettings = { rhythm: RhythmSettings; seed: SeedSettings; shape: ShapeSettings; stacks: StacksSettings; euclidean: EuclideanSettings };
export const GENERATOR_DEFAULTS: GeneratorSettings = { rhythm: RHYTHM_DEFAULTS, seed: SEED_DEFAULTS, shape: SHAPE_DEFAULTS, stacks: STACKS_DEFAULTS, euclidean: EUCLIDEAN_DEFAULTS };

/** What generator `id` makes with `all` its settings over `span` beats in `key`. */
export function generate(id: GeneratorId, all: GeneratorSettings, span: number, key: string): SongNote[] {
  switch (id) {
    case 'rhythm': return rhythm(all.rhythm, span);
    case 'seed': return seed(all.seed, span, key);
    case 'shape': return shape(all.shape, span, key);
    case 'stacks': return stacks(all.stacks, span, key);
    case 'euclidean': return euclidean(all.euclidean, span);
  }
}
