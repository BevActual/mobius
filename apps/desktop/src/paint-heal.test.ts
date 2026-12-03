import { describe, expect, it } from 'vitest';
import { healStroke } from './paint-heal';

const picture = (w: number, h: number, at: (x: number, y: number) => number) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = at(x, y); d[i + 3] = 255; }
  return d;
};

describe('paint healing brush', () => {
  it('fills a painted-over mark from nearby, its colour matched to round the mark', () => {
    const w = 60, h = 60;
    // A gentle slope left to right, with a dark mark in the middle.
    const data = picture(w, h, (x, y) => (Math.abs(x - 30) <= 2 && Math.abs(y - 30) <= 2 ? 10 : 80 + x));
    const cover = new Uint8ClampedArray(w * h * 4);
    for (let y = 26; y <= 34; y++) for (let x = 26; x <= 34; x++) cover[(y * w + x) * 4 + 3] = 255;
    const done = healStroke(data, w, h, cover, { x0: 26, y0: 26, x1: 34, y1: 34 })!;
    expect(done).not.toBeNull();
    const at = (x: number, y: number) => done.pixels[((y - done.y) * done.w + (x - done.x)) * 4]!;
    expect(Math.abs(at(30, 30) - 110)).toBeLessThan(12);
    expect(done.pixels[((30 - done.y) * done.w + (30 - done.x)) * 4 + 3]).toBe(255);
  });

  it('heals nothing where the stroke never went', () => {
    const data = picture(20, 20, () => 90);
    expect(healStroke(data, 20, 20, new Uint8ClampedArray(20 * 20 * 4), { x0: 5, y0: 5, x1: 8, y1: 8 })).toBeNull();
  });
});
