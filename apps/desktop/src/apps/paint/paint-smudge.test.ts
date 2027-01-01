import { describe, expect, it } from 'vitest';
import { falloff, smudgeDab } from './paint-smudge';

/** A 20 × 5 strip: red on the left half, white on the right. */
const strip = () => {
  const d = new Uint8ClampedArray(20 * 5 * 4);
  for (let i = 0; i < 100; i++) { const x = i % 20; d.set(x < 10 ? [255, 0, 0, 255] : [255, 255, 255, 255], i * 4); }
  return d;
};
const at = (d: Uint8ClampedArray, x: number, y: number) => [...d.slice((y * 20 + x) * 4, (y * 20 + x) * 4 + 4)];

describe('smudge', () => {
  it('eases from full at the core to nothing at the edge', () => {
    expect(falloff(0, 50)).toBe(1);
    expect(falloff(0.4, 50)).toBe(1);
    expect(falloff(0.75, 50)).toBeGreaterThan(0);
    expect(falloff(0.75, 50)).toBeLessThan(1);
    expect(falloff(1, 50)).toBe(0);
  });

  it('drags the red into the white, thinning as it goes, and the first dab only picks up', () => {
    const d = strip();
    let r = smudgeDab(d, 20, 5, null, { x: 8, y: 2, r: 2 }, 2, 100, 1);
    expect(r.box).toBeNull();
    expect(at(d, 8, 2)).toEqual([255, 0, 0, 255]);
    r = smudgeDab(d, 20, 5, r.carried, { x: 11, y: 2, r: 2 }, 2, 100, 0.8);
    const g1 = at(d, 11, 2)[1]!;
    expect(g1).toBeLessThan(120);
    r = smudgeDab(d, 20, 5, r.carried, { x: 14, y: 2, r: 2 }, 2, 100, 0.8);
    const g2 = at(d, 14, 2)[1]!;
    expect(g2).toBeGreaterThan(g1);
    expect(g2).toBeLessThan(255);
    expect(at(d, 19, 2)).toEqual([255, 255, 255, 255]);
  });

  it('changes nothing outside the selection', () => {
    const d = strip();
    const inside = new Uint8ClampedArray(d.length);
    let r = smudgeDab(d, 20, 5, null, { x: 8, y: 2, r: 2 }, 2, 100, 1, inside);
    r = smudgeDab(d, 20, 5, r.carried, { x: 11, y: 2, r: 2 }, 2, 100, 1, inside);
    expect(d).toEqual(strip());
  });
});
