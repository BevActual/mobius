import { describe, expect, it } from 'vitest';
import { dHash, distance, duplicateGroups, greyOf } from './photo-dupes';

/** A grey test picture: a left-to-right ramp, or a pattern given by `f`. */
const picture = (w: number, h: number, f: (x: number, y: number) => number) => {
  const g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = Math.max(0, Math.min(255, Math.round(f(x, y))));
  return g;
};

describe('dHash', () => {
  it('gives the same picture at another size, or a little brighter, the same or a near hash', () => {
    const f = (s: number) => (x: number, y: number) => 128 + 100 * Math.sin((x / s) * 6) * Math.cos((y / s) * 4);
    const big = dHash(picture(180, 160, f(180)), 180, 160);
    const small = dHash(picture(45, 40, f(45)), 45, 40);
    const brighter = dHash(picture(180, 160, (x, y) => f(180)(x, y) + 20), 180, 160);
    expect(distance(big, small)).toBeLessThanOrEqual(5);
    expect(distance(big, brighter)).toBeLessThanOrEqual(3);
    const other = dHash(picture(180, 160, (x, y) => 128 + 100 * Math.cos((y / 160) * 9) * Math.sin((x / 180) * 2)), 180, 160);
    expect(distance(big, other)).toBeGreaterThan(10);
  });
  it('reads grey from RGBA', () => {
    expect([...greyOf([255, 255, 255, 255, 0, 0, 0, 255], 2, 1)]).toEqual([255, 0]);
  });
});

describe('duplicateGroups', () => {
  it('groups photos whose hashes are close, leaves out singles, unreadable photos and copies', () => {
    const hashes: Record<string, string | null> = { 'A/a.jpg': '00ff00ff00ff00ff', 'A/b.jpg': '00ff00ff00ff00fe', 'A/c.jpg': 'ffffffff00000000', 'A/d.jpg': null, 'A/a.jpg~1': '00ff00ff00ff00ff', 'B/e.jpg': '00ff00ff00ff00ff' };
    const photos = Object.keys(hashes).map((path) => ({ path }));
    expect(duplicateGroups(photos, (p) => hashes[p.path]).map((g) => g.map((p) => p.path))).toEqual([['A/a.jpg', 'A/b.jpg', 'B/e.jpg']]);
  });
});
