import { describe, expect, it } from 'vitest';
import { keyPitches } from './song-format';
import { EUCLIDEAN_DEFAULTS, RHYTHM_DEFAULTS, SEED_DEFAULTS, SHAPE_DEFAULTS, STACKS_DEFAULTS, euclid, euclidean, evenPattern, generate, GENERATOR_DEFAULTS, mergeGenerated, patternCount, rhythm, seed, shape, stacks } from './studio-generate';

const starts = (notes: { start: number }[]) => notes.map((n) => n.start);

describe('Euclidean patterns', () => {
  it('spread hits evenly, the first step a hit', () => {
    const show = (b: boolean[]) => b.map((x) => (x ? 'x' : '.')).join('');
    expect(show(euclid(8, 3))).toBe('x..x..x.');
    expect(show(euclid(16, 4))).toBe('x...x...x...x...');
    expect(show(euclid(5, 0))).toBe('.....');
    expect(show(euclid(4, 9))).toBe('xxxx');
  });
});

describe('Rhythm', () => {
  it('starts on the evenly spread pattern and repeats it to fill the clip', () => {
    expect(starts(rhythm(RHYTHM_DEFAULTS, 8))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(rhythm(RHYTHM_DEFAULTS, 4).every((n) => n.pitch === 36)).toBe(true);
  });
  it('steps through every pattern of its density, shifts, and splits steps', () => {
    expect(patternCount(4, 2)).toBe(6);
    const all = Array.from({ length: 6 }, (_, p) => starts(rhythm({ ...RHYTHM_DEFAULTS, steps: 4, density: 2, pattern: p, step: 1 }, 4)).join(','));
    expect(new Set(all).size).toBe(6);
    expect(all[0]).toBe('0,1');
    expect(evenPattern(4, 2)).toBe(all.indexOf('0,2'));
    expect(starts(rhythm({ ...RHYTHM_DEFAULTS, steps: 4, density: 1, pattern: 0, step: 1, shift: 1 }, 4))).toEqual([1]);
    const split = rhythm({ ...RHYTHM_DEFAULTS, split: 1 }, 4);
    expect(starts(split)).toEqual([0, 0.125, 1, 1.125, 2, 2.125, 3, 3.125]);
  });
  it('accents every so many notes, from the offset', () => {
    const v = rhythm({ ...RHYTHM_DEFAULTS, density: 8, pattern: evenPattern(16, 8), accentEvery: 1, accent: 1, velocity: 0.5 }, 4).map((n) => n.velocity);
    expect(v).toEqual([1, 0.5, 1, 0.5, 1, 0.5, 1, 0.5]);
  });
});

describe('Seed and Shape', () => {
  it('Seed stays in its range and the key, at most its voices at once, the same for the same seed', () => {
    const notes = seed({ ...SEED_DEFAULTS, voices: 2, density: 1 }, 8, 'D minor');
    const inKey = keyPitches('D minor');
    for (const n of notes) {
      expect(n.pitch).toBeGreaterThanOrEqual(60);
      expect(n.pitch).toBeLessThanOrEqual(72);
      expect(inKey.has(n.pitch % 12)).toBe(true);
      expect(n.start + n.length).toBeLessThanOrEqual(8 + 1e-9);
      expect(notes.filter((m) => m.start <= n.start && m.start + m.length > n.start).length).toBeLessThanOrEqual(2);
    }
    expect(seed(SEED_DEFAULTS, 8, 'D minor')).toEqual(seed(SEED_DEFAULTS, 8, 'D minor'));
    expect(seed(SEED_DEFAULTS, 8, 'D minor')).not.toEqual(seed({ ...SEED_DEFAULTS, seed: 2 }, 8, 'D minor'));
    expect(seed({ ...SEED_DEFAULTS, density: 0 }, 8, 'C major')).toEqual([]);
  });
  it('Shape rises, arches and falls between its pitches, in key, and ties notes when asked', () => {
    const rise = shape({ ...SHAPE_DEFAULTS, shape: 'rise', rate: 1 }, 8, 'C major');
    expect(rise.map((n) => n.pitch)).toEqual([...rise.map((n) => n.pitch)].sort((a, b) => a - b));
    expect([rise[0]!.pitch, rise[rise.length - 1]!.pitch]).toEqual([60, 79]);
    const arch = shape({ ...SHAPE_DEFAULTS, rate: 0.5 }, 8, 'C major').map((n) => n.pitch);
    expect(Math.max(...arch)).toBe(arch[Math.floor(arch.length / 2)]);
    expect(arch.every((p) => keyPitches('C major').has(p % 12))).toBe(true);
    const tied = shape({ ...SHAPE_DEFAULTS, shape: 'rise', low: 60, high: 60, rate: 1, tie: 1 }, 4, 'C major');
    expect(tied).toEqual([{ pitch: 60, start: 0, length: 4, velocity: 0.8 }]);
  });
});

describe('Stacks and Euclidean', () => {
  it('Stacks plays a chord on each step of the key, inverted when asked', () => {
    const c = stacks({ ...STACKS_DEFAULTS, roots: [0, 4] }, 8, 'C major');
    expect(c.filter((n) => n.start === 0).map((n) => n.pitch)).toEqual([60, 64, 67]);
    expect(c.filter((n) => n.start === 4).map((n) => n.pitch)).toEqual([67, 71, 74]);
    const inv = stacks({ ...STACKS_DEFAULTS, roots: [0], inversion: 1 }, 4, 'C major').map((n) => n.pitch);
    expect(inv).toEqual([64, 67, 72]);
    const down = stacks({ ...STACKS_DEFAULTS, roots: [0], inversion: -1 }, 4, 'C major').map((n) => n.pitch);
    expect(down).toEqual([55, 60, 64]);
    const seventh = stacks({ ...STACKS_DEFAULTS, roots: [1], kind: 'seventh' }, 4, 'A minor').map((n) => n.pitch % 12);
    // B, D, F, A: the minor key's ii7 (half-diminished).
    expect(seventh).toEqual([11, 2, 5, 9]);
    const offset = stacks({ ...STACKS_DEFAULTS, roots: [0], length: 0.5, offset: 4 }, 4, 'C major');
    expect([offset[0]!.start, offset[0]!.length]).toEqual([2, 2]);
    expect(stacks({ ...STACKS_DEFAULTS, roots: [] }, 4, 'C major')).toEqual([]);
  });
  it('Euclidean writes each voice that is on, rotated', () => {
    const notes = euclidean(EUCLIDEAN_DEFAULTS, 4);
    expect(starts(notes.filter((n) => n.pitch === 36))).toEqual([0, 1, 2, 3]);
    // Two snares in 16 steps, turned four steps: on beats 2 and 4.
    expect(starts(notes.filter((n) => n.pitch === 38))).toEqual([1, 3]);
    expect(notes.some((n) => n.pitch === 39)).toBe(false);
  });
});

describe('generated notes with what was there', () => {
  it('replace only notes of the same pitch they overlap', () => {
    const base = [{ pitch: 36, start: 0, length: 0.25, velocity: 1 }, { pitch: 38, start: 1, length: 0.25, velocity: 1 }, { pitch: 36, start: 1.5, length: 0.25, velocity: 1 }];
    const made = rhythm({ ...RHYTHM_DEFAULTS, density: 1, pattern: 0, steps: 4, step: 1 }, 2);
    const merged = mergeGenerated(base, made);
    expect(merged.map((n) => [n.pitch, n.start, n.velocity])).toEqual([[36, 0, 0.7], [38, 1, 1], [36, 1.5, 1]]);
  });
  it('come from each generator by id', () => {
    for (const id of ['rhythm', 'seed', 'shape', 'stacks', 'euclidean'] as const) expect(generate(id, GENERATOR_DEFAULTS, 4, 'C major').length, id).toBeGreaterThan(0);
  });
});
