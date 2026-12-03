import { describe, expect, it } from 'vitest';
import { applyFilter, within } from './paint-filter';

/** 20 × 1: black on the left half, white on the right. */
const edge = () => {
  const d = new Uint8ClampedArray(20 * 4);
  for (let x = 0; x < 20; x++) d.set(x < 10 ? [0, 0, 0, 255] : [255, 255, 255, 255], x * 4);
  return d;
};

describe('filters', () => {
  it('blurs an edge into a ramp and keeps flat parts flat', () => {
    const out = applyFilter(edge(), 20, 1, 'blur', 6);
    expect(out[0]).toBe(0);
    expect(out[19 * 4]).toBe(255);
    expect(out[9 * 4]).toBeGreaterThan(40);
    expect(out[10 * 4]).toBeLessThan(215);
    expect(out[9 * 4]!).toBeLessThan(out[10 * 4]!);
  });

  it('blurs a see-through edge without darkening it', () => {
    const d = new Uint8ClampedArray(20 * 4);
    for (let x = 0; x < 10; x++) d.set([255, 0, 0, 255], x * 4);
    const out = applyFilter(d, 20, 1, 'blur', 6);
    expect(out[11 * 4 + 3]).toBeGreaterThan(0);
    expect(out[11 * 4]).toBe(255);
  });

  it('sharpens by pushing each side of an edge away from the other', () => {
    const d = edge();
    for (let x = 0; x < 20; x++) d.set(x < 10 ? [60, 60, 60, 255] : [190, 190, 190, 255], x * 4);
    const out = applyFilter(d, 20, 1, 'sharpen', 100);
    expect(out[9 * 4]).toBeLessThan(60);
    expect(out[10 * 4]).toBeGreaterThan(190);
    expect(out[0]).toBe(60);
  });

  it('adds grey grain, the same each time, and keeps alpha', () => {
    const d = new Uint8ClampedArray(64 * 4).fill(128);
    const a = applyFilter(d, 8, 8, 'noise', 20), b = applyFilter(d, 8, 8, 'noise', 20);
    expect(a).toEqual(b);
    expect(new Set(Array.from({ length: 64 }, (_, i) => a[i * 4])).size).toBeGreaterThan(10);
    expect(a[0]).toBe(a[1]);
    expect(a[3]).toBe(128);
  });

  it('changes only what is selected', () => {
    const before = edge(), after = applyFilter(edge(), 20, 1, 'blur', 6);
    const inside = new Uint8ClampedArray(20 * 4);
    for (let x = 10; x < 20; x++) inside[x * 4 + 3] = 255;
    within(before, after, inside);
    expect(after[9 * 4]).toBe(0);
    expect(after[10 * 4]).toBeLessThan(255);
  });
});
