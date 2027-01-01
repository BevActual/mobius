import { describe, expect, it } from 'vitest';
import { parseDesign, writeDesign, type DesignDoc } from './design-format';
import { distances, gridBoxes, rulerStep } from './design-view';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };

describe('layout grids, guides and distances', () => {
  it('read and write a frame’s grids and guides, dropping what is not one', () => {
    const d = read({ version: 1, frames: [{ id: 'f1', grids: [{ type: 'columns', count: 4, gutter: 16, margin: 24 }, { type: 'grid', size: 8 }, { type: 'dots' }], guides: [{ axis: 'x', at: 120 }, { axis: 'z', at: 1 }] }] });
    const f = d.frames[0]!;
    expect(f.grids).toEqual([{ type: 'columns', count: 4, gutter: 16, margin: 24 }, { type: 'grid', size: 8 }]);
    expect(f.guides).toEqual([{ axis: 'x', at: 120 }]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('lay out columns and rows between the margins, gutter apart', () => {
    expect(gridBoxes({ type: 'columns', count: 4, gutter: 16, margin: 24 }, 392, 800)).toEqual([
      { x: 24, y: 0, w: 74, h: 800 }, { x: 114, y: 0, w: 74, h: 800 }, { x: 204, y: 0, w: 74, h: 800 }, { x: 294, y: 0, w: 74, h: 800 },
    ]);
    expect(gridBoxes({ type: 'rows', count: 2, gutter: 0, margin: 0 }, 100, 200)).toEqual([{ x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 100, w: 100, h: 100 }]);
    expect(gridBoxes({ type: 'grid' }, 100, 100)).toEqual([]);
  });

  it('measure the gaps between two layers, or to the edges of what holds one', () => {
    const a = { x: 10, y: 10, w: 20, h: 20 };
    expect(distances(a, { x: 50, y: 0, w: 10, h: 40 })).toEqual([{ axis: 'x', from: 30, to: 50, at: 20 }]);
    expect(distances(a, { x: 40, y: 60, w: 10, h: 10 })).toEqual([{ axis: 'x', from: 30, to: 40, at: 20 }, { axis: 'y', from: 30, to: 60, at: 20 }]);
    expect(distances(a, { x: 0, y: 0, w: 100, h: 50 })).toEqual([
      { axis: 'x', from: 0, to: 10, at: 20 }, { axis: 'x', from: 30, to: 100, at: 20 }, { axis: 'y', from: 0, to: 10, at: 20 }, { axis: 'y', from: 30, to: 50, at: 20 },
    ]);
  });

  it('space ruler marks for the zoom', () => {
    expect(rulerStep(1)).toBe(100);
    expect(rulerStep(0.25)).toBe(500);
    expect(rulerStep(8)).toBe(10);
  });
});
