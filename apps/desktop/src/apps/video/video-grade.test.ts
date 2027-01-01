import { describe, expect, it } from 'vitest';
import { FILM_LOOKS, barHeight, graded, matchGrade, matchTarget, readGrade, tones, type Grade } from './video-grade';

describe('a grade', () => {
  it('keeps what is set, within its bounds, and nothing at rest', () => {
    expect(readGrade({ temp: 400, tint: 0, shadows: { h: -90, s: 20, l: 0 }, mids: { h: 40, s: 0, l: 0 }, grain: 12.4, other: 1 })).toEqual({ temp: 100, shadows: { h: 270, s: 20, l: 0 }, grain: 12 });
    expect(readGrade({ highs: { h: 10, s: 0 } })).toBeUndefined();
    expect(readGrade('warm')).toBeUndefined();
    for (const l of FILM_LOOKS) expect(readGrade(l.grade)).toEqual(l.grade);
  });
  it('leaves the picture alone at rest', () => {
    for (const v of [0, 0.2, 0.5, 0.84, 1]) for (const c of [0, 1, 2] as const) expect(graded({}, c, v)).toBeCloseTo(v, 6);
  });
  it('pushes the darks with the shadows wheel and the lights with the highlights one', () => {
    const blue: Grade = { shadows: { h: 240, s: 100, l: 0 } }, warm: Grade = { highs: { h: 0, s: 100, l: 0 } };
    expect(graded(blue, 2, 0.1) - 0.1).toBeGreaterThan(0.1);
    expect(Math.abs(graded(blue, 2, 0.84) - 0.84)).toBeLessThan(0.02);
    expect(graded(warm, 0, 0.6) - 0.6).toBeGreaterThan(0.1);
    expect(Math.abs(graded(warm, 0, 0.02) - 0.02)).toBeLessThan(0.02);
    expect(graded({ mids: { h: 0, s: 0, l: 50 } }, 1, 0.5)).toBeGreaterThan(0.55);
  });
  it('never turns brighter into darker, in any of the ready looks', () => {
    for (const l of FILM_LOOKS) for (const c of [0, 1, 2] as const) { let last = -1; for (let v = 0; v <= 1; v += 0.02) { const g = graded(l.grade, c, v); expect(g).toBeGreaterThanOrEqual(last - 1e-9); last = g; } }
  });
  it('matches one picture to another: the colors land where the other\'s are', () => {
    const cold = new Uint8ClampedArray(4 * 1000), warm = new Uint8ClampedArray(4 * 1000);
    for (let i = 0; i < 1000; i++) { const v = i / 999; cold.set([v * 150, 20 + v * 170, 50 + v * 190, 255], i * 4); warm.set([30 + v * 205, 14 + v * 180, 10 + v * 130, 255], i * 4); }
    const g = matchGrade(tones(cold), tones(warm)), is = tones(cold), want = tones(warm);
    for (const c of [0, 1, 2] as const) for (const k of ['low', 'mid', 'high'] as const) expect(Math.abs(graded(g, c, is[c][k]) - want[c][k])).toBeLessThan(0.05);
    expect(matchGrade(is, is)).toEqual({});
  });
  it('takes the other picture\u2019s colors in full and half of its light', () => {
    const grey = [0, 1, 2].map(() => ({ low: 0.1, mid: 0.4, high: 0.7 })), warm = [{ low: 0.2, mid: 0.6, high: 0.95 }, { low: 0.2, mid: 0.5, high: 0.9 }, { low: 0.2, mid: 0.4, high: 0.7 }];
    const to = matchTarget(grey, warm);
    expect(to[0]!.mid - to[2]!.mid).toBeCloseTo(0.2, 6);
    expect((to[0]!.mid + to[1]!.mid + to[2]!.mid) / 3).toBeCloseTo(0.45, 6);
  });
  it('has bars that leave a 2.39 to 1 picture', () => {
    expect(barHeight(1920, 1080)).toBe(138);
    expect(barHeight(2390, 1000)).toBe(0);
  });
});
