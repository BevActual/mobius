import { describe, expect, it } from 'vitest';
import { dragTo, inkOf, jumpTo, mapPlace, type MapView } from './code-minimap';

const view = (rows: number, top = 0): MapView => ({ top, height: 400, line: 20, rows, content: rows * 20 + 48 });

describe('the minimap', () => {
  it('shows a short file whole, the slider over the part in view', () => {
    const v = view(100);
    expect(mapPlace(v, 400)).toEqual({ first: 0, sliderTop: 0, sliderHeight: 40, travel: 160 });
    const end = mapPlace({ ...v, top: v.content - v.height }, 400);
    expect(end.first).toBe(0);
    expect(end.sliderTop + end.sliderHeight).toBe(200);
  });
  it('scrolls a file taller than the map, reaching its last row at the end', () => {
    const v = view(2000);
    expect(mapPlace(v, 400).first).toBe(0);
    const end = mapPlace({ ...v, top: v.content - v.height }, 400);
    expect(end.first).toBe(1800);
    expect(end.sliderTop + end.sliderHeight).toBe(400);
  });
  it('goes to the row clicked, and a drag of the whole way is the whole file', () => {
    const v = view(2000, 0);
    // Row 100 is 200 px down; it lands in the middle of a view 20 rows tall.
    expect(jumpTo(v, 400, 200)).toBe(100.5 * 20 - 200);
    expect(jumpTo(v, 400, 0)).toBe(0);
    expect(dragTo(v, 400, 0, mapPlace(v, 400).travel)).toBe(v.content - v.height);
    expect(dragTo(v, 400, 0, -50)).toBe(0);
  });
  it('inks the words and not the spaces, tabs to their stop, cut at the edge', () => {
    expect(inkOf([{ t: '\tconst', k: 'kw' }, { t: ' a b', k: 'plain' }], 4, 80)).toEqual([{ from: 4, to: 9, k: 'kw' }, { from: 10, to: 11, k: 'plain' }, { from: 12, to: 13, k: 'plain' }]);
    expect(inkOf([{ t: 'x'.repeat(200), k: 'str' }], 2, 80)).toEqual([{ from: 0, to: 80, k: 'str' }]);
  });
});
