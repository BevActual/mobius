import { describe, expect, it } from 'vitest';
import { DRAW_ALL, rowsToDraw, rowTops } from './sheets-rows';

const none = new Set<number>();

describe('the rows of a sheet that are drawn', () => {
  it('a short sheet is drawn whole', () => {
    expect(rowsToDraw(rowTops(DRAW_ALL, 32, {}, none), 0, 500, [0], [])).toEqual([{ from: 0, to: DRAW_ALL - 1 }]);
  });
  it('a long one is drawn where it is looked at, with its header and what is kept, and stays as tall', () => {
    const tops = rowTops(5000, 30, {}, none);
    const got = rowsToDraw(tops, 30_000, 30_900, [0, 4000], []);
    expect(got).toEqual([{ from: 0, to: 0 }, { gap: 29_970 }, { from: 1000, to: 1030 }, { gap: 89_070 - 0 }, { from: 4000, to: 4000 }, { gap: 999 * 30 }]);
    const tall = got.reduce((n, s) => n + ('gap' in s ? s.gap : (s.to - s.from + 1) * 30), 0);
    expect(tall).toBe(5000 * 30);
  });
  it('counts rows with a height of their own and leaves out hidden ones', () => {
    const tops = rowTops(1000, 30, { 1: 100 }, new Set([2, 3]));
    expect([tops[1], tops[2], tops[4], tops[5]]).toEqual([30, 130, 130, 160]);
  });
  it('rows next to each other are one stretch', () => {
    expect(rowsToDraw(rowTops(1000, 30, {}, none), 0, 300, [0, 5, 11], [])[0]).toEqual({ from: 0, to: 11 });
  });
  it('a merged block is drawn whole', () => {
    const got = rowsToDraw(rowTops(1000, 30, {}, none), 3000, 3300, [500], [{ r0: 95, c0: 0, r1: 101, c1: 0 }, { r0: 90, c0: 1, r1: 95, c1: 1 }, { r0: 499, c0: 0, r1: 502, c1: 2 }]);
    expect(got.filter((s) => 'to' in s)).toEqual([{ from: 90, to: 110 }, { from: 499, to: 502 }]);
  });
});
