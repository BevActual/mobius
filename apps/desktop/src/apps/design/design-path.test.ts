import { describe, expect, it } from 'vitest';
import { fitPath, movePathPoint, placedSegs, pointSegs, segsD, shapeSegs, type PathPoint } from './design-path';
import { parseDesign, writeDesign } from './design-format';

describe('paths and boolean groups', () => {
  it('draws corners as lines and smooth points as curves, closing back to the start', () => {
    expect(segsD(pointSegs([[0, 0], [10, 0], [10, 10]], true))).toBe('M0 0L10 0L10 10L0 0Z');
    expect(segsD(pointSegs([[0, 0], [10, 0, 5, 0, 15, 0], [10, 10]], false))).toBe('M0 0C0 0 5 0 10 0C15 0 10 10 10 10');
  });

  it('outlines a rectangle, a rounded one, and a turned one where it sits', () => {
    const rect = { type: 'rect', x: 10, y: 20, w: 40, h: 20, radius: 0 };
    expect(segsD(shapeSegs(rect))).toBe('M0 0L40 0L40 20L0 20Z');
    expect(segsD(shapeSegs({ ...rect, radius: 4 }))).toMatch(/^M4 0L36 0C/);
    expect(segsD(placedSegs(rect))).toBe('M10 20L50 20L50 40L10 40Z');
    expect(segsD(placedSegs({ ...rect, rotate: 90 }))).toBe('M40 10L40 50L20 50L20 10Z');
  });

  it('fits a box around points and keeps them as fractions of it, handles included', () => {
    const f = fitPath([[10, 10], [30, 10, 20, 0, 40, 20], [30, 50]]);
    expect([f.x, f.y, f.w, f.h]).toEqual([10, 0, 30, 50]);
    expect(f.points[0]).toEqual([0, 0.2]);
    expect(f.points[1]).toEqual([0.6667, 0.2, 0.3333, 0, 1, 0.4]);
  });

  it('moves a point with its handles, or one handle with the other kept opposite', () => {
    const pts: PathPoint[] = [[0, 0], [10, 10, 5, 10, 15, 10]];
    expect(movePathPoint([...pts], 1, 0, 2, 3)[1]).toEqual([12, 13, 7, 13, 17, 13]);
    expect(movePathPoint([...pts], 1, 2, 0, 5)[1]).toEqual([10, 10, 5, 5, 15, 15]);
  });

  it('reads and writes path layers and boolean groups', () => {
    const r = parseDesign(JSON.stringify({ version: 1, frames: [{ id: 'f1', groups: [{ id: 'g1', name: 'Cut', op: 'subtract' }, { id: 'g2', op: 'melt' }], children: [
      { id: 'a', type: 'path', points: [[0, 0], [1, 0], [0.5, 1, 0.4, 1, 0.6, 1]], closed: true, group: 'g1' },
      { id: 'b', type: 'ellipse', group: 'g1' },
      { id: 'c', type: 'path', points: [[0, 0], [1, 1]] },
      { id: 'd', type: 'path', points: [[0, 0]] },
      { id: 'e', type: 'rect', group: 'g2' },
    ] }] }));
    if (!('doc' in r)) throw new Error(r.error);
    const [a, , c, d] = r.doc.frames[0]!.children;
    expect(a).toMatchObject({ type: 'path', closed: true, fill: '#d9d9de', strokeWidth: 0 });
    expect(c).toMatchObject({ type: 'path', fill: 'transparent', stroke: '#1d1d1f', strokeWidth: 2 });
    expect(c!.closed).toBeUndefined();
    expect(d!.type).toBe('rect');
    expect(r.doc.frames[0]!.groups).toEqual([{ id: 'g1', name: 'Cut', op: 'subtract' }, { id: 'g2', name: 'Group 2' }]);
    const again = parseDesign(writeDesign(r.doc));
    if (!('doc' in again)) throw new Error(again.error);
    expect(again.doc).toEqual(r.doc);
  });
});
