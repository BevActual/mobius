import { describe, expect, it } from 'vitest';
import { copiesOf, partsOf, shiftByHalf } from './paint-repeat';
import { MediaStroke, type MediaSettings } from './paint-media';

const size = { w: 100, h: 60 };
const sorted = (all: [number, number][]) => [...all].sort((a, b) => a[0] - b[0] || a[1] - b[1]);

describe('a picture that repeats', () => {
  it('lays paint once inside, and again at the other side of each edge it goes over', () => {
    expect(copiesOf(50, 30, 10, size)).toEqual([[50, 30]]);
    expect(sorted(copiesOf(97, 30, 10, size))).toEqual([[-3, 30], [97, 30]]);
    expect(sorted(copiesOf(2, 1, 10, size))).toEqual([[2, 1], [2, 61], [102, 1], [102, 61]]);
    // Carried on past the edge, it is still in the picture.
    expect(copiesOf(350, -90, 5, size)).toEqual([[50, 30]]);
  });
  it('says which parts of the picture a box over its edges covers', () => {
    expect(partsOf({ x: 10, y: 10, w: 20, h: 20 }, size)).toEqual([{ x: 10, y: 10, w: 20, h: 20 }]);
    expect(partsOf({ x: -10, y: 10, w: 20, h: 20 }, size)).toEqual([{ x: 90, y: 10, w: 10, h: 20 }, { x: 0, y: 10, w: 10, h: 20 }]);
    expect(partsOf({ x: 5, y: 10, w: 400, h: 20 }, size)).toEqual([{ x: 0, y: 10, w: 100, h: 20 }]);
  });
  it('shifts by half so that the edges meet in the middle, and back again', () => {
    const at: [number, number][] = [];
    shiftByHalf({ drawImage: (_, x, y) => { at.push([x, y]); } }, {} as HTMLCanvasElement, size);
    expect(sorted(at)).toEqual([[-50, -30], [-50, 30], [50, -30], [50, 30]]);
  });
  // The same stroke laid in the middle and over the corner is the same paint, only moved: so it has no seam.
  const MEDIA: [string, MediaSettings][] = [
    ['oil', { medium: 'oil', flow: 0.8, bristles: 0.6, mix: 0.4, body: 0.6, paper: 0.3 }],
    ['watercolor', { medium: 'wash', flow: 0.6, bristles: 0, mix: 0.5, body: 0, paper: 0.5 }],
    ['charcoal', { medium: 'dry', flow: 0.7, bristles: 0, mix: 0, body: 0, paper: 0.6 }],
  ];
  it.each(MEDIA)('carries %s over the edges', (_, settings) => {
    // As large as the paper, so that moving by it moves over the same paper.
    const n = 512, paint = (dx: number, dy: number) => {
      const s = new MediaStroke({ x: 0, y: 0, w: n, h: n }, settings, [30, 80, 170], null, 5, true);
      for (let i = 0; i <= 20; i++) s.to({ x: 200 + i * 6 + dx, y: 250 + i * 2 + dy, width: 40 });
      s.end();
      return s.out;
    };
    const inside = paint(0, 0);
    expect(inside.some((v) => v > 0)).toBe(true);
    expect(Buffer.compare(Buffer.from(inside), Buffer.from(paint(-n, 2 * n)))).toBe(0);
    // Over the right edge: paint at both sides of it, as strong on one as on the other.
    const over = new MediaStroke({ x: 0, y: 0, w: 300, h: 90 }, settings, [30, 80, 170], null, 5, true);
    for (let i = 0; i <= 20; i++) over.to({ x: 240 + i * 6, y: 45, width: 40 });
    over.end();
    const column = (x: number) => { let sum = 0; for (let y = 0; y < 90; y++) sum += over.out[(y * 300 + x) * 4 + 3]!; return sum; };
    expect(column(0)).toBeGreaterThan(1000);
    expect(Math.abs(column(0) - column(299)) / column(299)).toBeLessThan(0.3);
  });
});
