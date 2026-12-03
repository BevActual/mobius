import { describe, expect, it } from 'vitest';
import { alphaBounds, cornersOf, degrees, dragHandle, floodMask, insidePolygon, isUnmoved, maskEdges, modeOf, placedBounds, placementOf, toLocal, turnTo } from './paint-select';

/** A w × h RGBA picture from one letter per pixel: '.' see-through, 'r' red, 'b' blue. */
const picture = (rows: string[]) => {
  const w = rows[0]!.length, h = rows.length;
  const d = new Uint8ClampedArray(w * h * 4);
  rows.join('').split('').forEach((c, i) => {
    const px = c === 'r' ? [255, 0, 0, 255] : c === 'b' ? [0, 0, 255, 255] : c === 'R' ? [240, 10, 10, 255] : [0, 0, 0, 0];
    d.set(px, i * 4);
  });
  return { d, w, h };
};
const shown = (m: Uint8Array, w: number) => Array.from({ length: m.length / w }, (_, y) => Array.from(m.slice(y * w, y * w + w), (v) => (v ? '#' : '.')).join(''));

describe('selections', () => {
  it('chooses the mode from the keys held', () => {
    expect(modeOf(false, false)).toBe('replace');
    expect(modeOf(true, false)).toBe('add');
    expect(modeOf(false, true)).toBe('subtract');
    expect(modeOf(true, true)).toBe('intersect');
  });
  it('takes the touching pixels alike, or every alike pixel when not contiguous', () => {
    const { d, w, h } = picture(['rrb.', 'rbbr', 'rrbr']);
    expect(shown(floodMask(d, w, h, 0, 0, 0, true), w)).toEqual(['##..', '#...', '##..']);
    expect(shown(floodMask(d, w, h, 0, 0, 0, false), w)).toEqual(['##..', '#..#', '##.#']);
    expect(shown(floodMask(d, w, h, 3, 0, 0, true), w)).toEqual(['...#', '....', '....']);
    expect(shown(floodMask(d, w, h, 9, 9, 0, true), w)).toEqual(['....', '....', '....']);
  });
  it('lets close colours in by the tolerance', () => {
    const { d, w, h } = picture(['rR', 'Rb']);
    expect(shown(floodMask(d, w, h, 0, 0, 5, true), w)).toEqual(['#.', '..']);
    expect(shown(floodMask(d, w, h, 0, 0, 20, true), w)).toEqual(['##', '#.']);
  });
  it('finds the box of what is selected', () => {
    const { d, w, h } = picture(['....', '.rr.', '..r.']);
    expect(alphaBounds(d, w, h)).toEqual({ x: 1, y: 1, w: 2, h: 2 });
    expect(alphaBounds(picture(['..']).d, 2, 1)).toBeNull();
  });
  it('traces the outline along the pixels edges, joined along rows and columns', () => {
    const { d, w, h } = picture(['....', '.rr.', '.rr.', '....']);
    const e = maskEdges(d, w, h);
    const pieces = Array.from({ length: e.length / 4 }, (_, i) => e.slice(i * 4, i * 4 + 4).join(','));
    expect(pieces.sort()).toEqual(['1,1,1,3', '1,1,3,1', '1,3,3,3', '3,1,3,3'].sort());
  });
  it('tells inside a lasso from outside', () => {
    const tri: [number, number][] = [[0, 0], [10, 0], [0, 10]];
    expect(insidePolygon(tri, 2, 2)).toBe(true);
    expect(insidePolygon(tri, 8, 8)).toBe(false);
  });
});

describe('transform', () => {
  const box = { x: 10, y: 20, w: 100, h: 50 };
  it('starts where the pixels are', () => {
    const t = placementOf(box);
    expect(t).toEqual({ x: 60, y: 45, sx: 1, sy: 1, angle: 0 });
    expect(isUnmoved(t, box)).toBe(true);
    expect(cornersOf(t, 100, 50)).toEqual([[10, 20], [110, 20], [110, 70], [10, 70]]);
    expect(placedBounds(t, 100, 50)).toEqual(box);
  });
  it('scales from the opposite side, in proportion at a corner unless free', () => {
    const t = placementOf(box);
    // The right edge dragged 50 px right: twice as wide, the left edge stays.
    const wide = dragHandle(t, 100, 50, 1, 0, 160, 45, false);
    expect(wide.sx).toBeCloseTo(1.5);
    expect(wide.sy).toBe(1);
    expect(cornersOf(wide, 100, 50)[0]![0]).toBeCloseTo(10);
    // The bottom right corner dragged out: proportions kept, the top left stays.
    const big = dragHandle(t, 100, 50, 1, 1, 210, 80, false);
    expect(big.sx).toBeCloseTo(2);
    expect(big.sy).toBeCloseTo(2);
    expect(cornersOf(big, 100, 50)[0]![0]).toBeCloseTo(10);
    expect(cornersOf(big, 100, 50)[0]![1]).toBeCloseTo(20);
    const free = dragHandle(t, 100, 50, 1, 1, 210, 80, true);
    expect(free.sx).toBeCloseTo(2);
    expect(free.sy).toBeCloseTo(1.2);
    expect(isUnmoved(free, box)).toBe(false);
  });
  it('keeps a flip when scaled, and never goes under a pixel', () => {
    const t = { ...placementOf(box), sx: -1 };
    expect(dragHandle(t, 100, 50, 1, 0, 160, 45, false).sx).toBeCloseTo(-1.5);
    expect(dragHandle(placementOf(box), 100, 50, 1, 0, -500, 45, false).sx).toBeCloseTo(0.01);
  });
  it('turns around the centre, snapping to 15 degrees', () => {
    const t = placementOf(box);
    const a = turnTo(t, 0, { x: 160, y: 45 }, { x: 60, y: 145 }, false);
    expect(degrees(a)).toBe(90);
    expect(degrees(turnTo(t, 0, { x: 160, y: 45 }, { x: 160, y: 52 }, true))).toBe(0);
    const [lx, ly] = toLocal({ ...t, angle: a }, 60, 145);
    expect(lx).toBeCloseTo(100);
    expect(ly).toBeCloseTo(0);
  });
});
