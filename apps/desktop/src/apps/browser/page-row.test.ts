import { describe, expect, it } from 'vitest';
import { fitPages, nearest } from './page-row';

describe('the row of pages', () => {
  it('shows every page while there is room', () => {
    expect(fitPages(1000, 2, 3)).toEqual({ pinned: 2, open: 3, folded: false, small: false });
  });
  it('folds what does not fit, and never shows more than there is room for', () => {
    for (let room = 470; room < 1600; room += 7) for (const [pinned, open] of [[0, 30], [30, 0], [12, 12], [1, 4]] as const) {
      const fit = fitPages(room, pinned, open);
      expect(fit.pinned * 38 + fit.open * 104 + 300 + 38 + (fit.folded ? 38 : 0)).toBeLessThanOrEqual(room);
      expect(fit.folded).toBe(fit.pinned < pinned || fit.open < open);
    }
  });
  it('is only the address in a small window, and says so when there are other pages', () => {
    expect(fitPages(400, 1, 4)).toEqual({ pinned: 0, open: 0, folded: true, small: true });
    expect(fitPages(400, 0, 0).folded).toBe(false);
  });
  it('keeps the pages nearest the open one, in order', () => {
    const all = ['a', 'b', 'c', 'd', 'e'];
    expect(nearest(all, 0, 2)).toEqual({ before: [], after: ['a', 'b'] });
    expect(nearest(all, 5, 2)).toEqual({ before: ['d', 'e'], after: [] });
    expect(nearest(all, 3, 2)).toEqual({ before: ['c'], after: ['d'] });
    expect(nearest(all, 2, 9)).toEqual({ before: ['a', 'b'], after: ['c', 'd', 'e'] });
    expect(nearest(all, 2, 0)).toEqual({ before: [], after: [] });
  });
});
