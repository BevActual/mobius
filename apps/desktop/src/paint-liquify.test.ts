import { describe, expect, it } from 'vitest';
import { liquifyDab } from './paint-liquify';

/** A 21 × 21 picture: white, with a black column at x = 10 and nothing (clear) in the top row. */
function picture(): Uint8ClampedArray {
  const W = 21, d = new Uint8ClampedArray(W * W * 4);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, v = x === 10 ? 0 : 255;
    d[o] = v; d[o + 1] = v; d[o + 2] = v; d[o + 3] = y === 0 ? 0 : 255;
  }
  return d;
}
const red = (d: Uint8ClampedArray, x: number, y: number) => d[(y * 21 + x) * 4]!;

describe('liquify', () => {
  it('push drags the pixels along with the brush, and does nothing without moving', () => {
    const d = picture();
    expect(liquifyDab(d, 21, 21, 'push', { x: 10, y: 10, r: 6 }, { x: 10, y: 10 }, 100, 1)).toBeNull();
    const box = liquifyDab(d, 21, 21, 'push', { x: 13, y: 10, r: 6 }, { x: 10, y: 10 }, 98, 1);
    expect(box).not.toBeNull();
    // The black line has moved right under the brush; far from it nothing changed.
    expect(red(d, 13, 10)).toBe(0);
    expect(red(d, 10, 10)).toBe(255);
    expect(red(d, 10, 2)).toBe(0);
  });
  it('pinch draws the picture in to the centre and bloat swells it out', () => {
    const pinched = picture(), bloated = picture();
    for (let n = 0; n < 6; n++) {
      liquifyDab(pinched, 21, 21, 'pinch', { x: 13, y: 10, r: 8 }, null, 0, 1);
      liquifyDab(bloated, 21, 21, 'bloat', { x: 13, y: 10, r: 8 }, null, 0, 1);
    }
    // The column left of the centre comes nearer it when pinched (darker at 11) and goes further when bloated.
    expect(red(pinched, 11, 10)).toBeLessThan(255);
    expect(red(bloated, 11, 10)).toBe(255);
    expect(red(bloated, 9, 10)).toBeLessThan(255);
  });
  it('twirl turns round the centre, keeps the centre, and stays out of what the selection leaves out', () => {
    const d = picture(), inside = new Uint8ClampedArray(21 * 21 * 4);
    for (let y = 11; y < 21; y++) for (let x = 0; x < 21; x++) inside[(y * 21 + x) * 4 + 3] = 255;
    for (let n = 0; n < 8; n++) liquifyDab(d, 21, 21, 'twirl', { x: 10, y: 10, r: 9 }, null, 50, 1, inside);
    expect(red(d, 10, 10)).toBe(0);
    // Above the selection the line is untouched; below it, it has turned away from x = 10.
    expect(red(d, 10, 5)).toBe(0);
    expect(red(d, 10, 14)).toBeGreaterThan(0);
  });
  it('keeps clear pixels clear rather than darkening them', () => {
    const d = picture();
    liquifyDab(d, 21, 21, 'push', { x: 10, y: 3, r: 4 }, { x: 10, y: 0 }, 0, 1);
    // Half from the clear row above and half from white: partly see-through, and still white.
    const o = (1 * 21 + 12) * 4;
    expect(d[o + 3]).toBeGreaterThan(0);
    expect(d[o + 3]).toBeLessThan(255);
    expect(d[o]).toBe(255);
  });
});
