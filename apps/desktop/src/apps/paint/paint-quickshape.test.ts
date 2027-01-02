import { describe, expect, it } from 'vitest';
import { dragShape, quickShape, shapePath } from './paint-quickshape';

describe('quickShape', () => {
  it('turns a wobbly stroke into a straight line from its start to its end', () => {
    const pts = Array.from({ length: 30 }, (_, i) => ({ x: i * 4, y: Math.sin(i) * 2 }));
    expect(quickShape(pts)).toEqual({ kind: 'line', x0: 0, y0: 0, x1: 116, y1: Math.sin(29) * 2 });
  });
  it('turns a loop into the ellipse around it', () => {
    const pts = Array.from({ length: 40 }, (_, i) => ({ x: 50 + 40 * Math.cos((i / 38) * 2 * Math.PI), y: 30 + 20 * Math.sin((i / 38) * 2 * Math.PI) }));
    const s = quickShape(pts)!;
    expect(s.kind).toBe('ellipse');
    if (s.kind === 'ellipse') { expect(s.cx).toBeCloseTo(50, 0); expect(s.rx).toBeCloseTo(40, 0); expect(s.ry).toBeCloseTo(20, 0); }
  });
  it('turns a loop with four corners into a box, drawn a little crooked too', () => {
    const c = [[10, 12], [200, 8], [204, 90], [8, 94], [14, 16]] as const;
    const pts = c.slice(1).flatMap(([x, y], i) => Array.from({ length: 12 }, (_, k) => ({ x: c[i]![0] + ((x - c[i]![0]) * k) / 11, y: c[i]![1] + ((y - c[i]![1]) * k) / 11 })));
    expect(quickShape(pts)).toEqual({ kind: 'box', x0: 8, y0: 8, x1: 204, y1: 94 });
    const path = shapePath({ kind: 'box', x0: 0, y0: 0, x1: 10, y1: 6 }, 2);
    expect(path[0]).toEqual(path.at(-1));
    expect(path).toContainEqual({ x: 10, y: 6 });
  });
  it('leaves a dab alone', () => {
    expect(quickShape([{ x: 0, y: 0 }, { x: 2, y: 1 }])).toBeNull();
    expect(quickShape([{ x: 0, y: 0 }])).toBeNull();
  });
});

describe('shapePath and dragShape', () => {
  it('walks a line and closes an ellipse', () => {
    const line = shapePath({ kind: 'line', x0: 0, y0: 0, x1: 10, y1: 0 }, 2);
    expect(line[0]).toEqual({ x: 0, y: 0 });
    expect(line.at(-1)).toEqual({ x: 10, y: 0 });
    const ring = shapePath({ kind: 'ellipse', cx: 0, cy: 0, rx: 10, ry: 5 }, 2);
    expect(ring[0]!.x).toBeCloseTo(ring.at(-1)!.x);
    expect(ring[0]!.y).toBeCloseTo(ring.at(-1)!.y);
  });
  it('swings a line to the pen, in 15° steps with snap', () => {
    const s = { kind: 'line' as const, x0: 0, y0: 0, x1: 10, y1: 0 };
    expect(dragShape(s, { x: 3, y: 4 })).toEqual({ ...s, x1: 3, y1: 4 });
    const snapped = dragShape(s, { x: 10, y: 1 }, true);
    if (snapped.kind === 'line') expect(snapped.y1).toBeCloseTo(0);
  });
});
