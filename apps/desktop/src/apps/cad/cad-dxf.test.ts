import { describe, expect, it } from 'vitest';
import { area, depths, flatten, readDxf, shapesFromDxf, skippedWords, thin, type Loop } from './cad-dxf';
import type { Part } from './cad-format';

/** A DXF file from entities, each a type and its (code, value) pairs; `units` is $INSUNITS. */
function dxf(entities: [string, [number, number | string][]][], units?: number): string {
  const lines: (string | number)[] = [];
  if (units !== undefined) lines.push(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, units, 0, 'ENDSEC');
  lines.push(0, 'SECTION', 2, 'ENTITIES');
  for (const [type, codes] of entities) { lines.push(0, type); for (const [c, v] of codes) lines.push(c, v); }
  lines.push(0, 'ENDSEC', 0, 'EOF');
  return lines.join('\r\n');
}
const lw = (pts: [number, number, number?][], closed = true): [string, [number, number | string][]] =>
  ['LWPOLYLINE', [[8, '0'], [90, pts.length], [70, closed ? 1 : 0], ...pts.flatMap(([x, y, b]) => [[10, x], [20, y], ...(b ? [[42, b]] : [])] as [number, number][])]];
const circle = (x: number, y: number, r: number): [string, [number, number | string][]] => ['CIRCLE', [[10, x], [20, y], [30, 0], [40, r]]];
const line = (a: [number, number], b: [number, number]): [string, [number, number | string][]] => ['LINE', [[10, a[0]], [20, a[1]], [11, b[0]], [21, b[1]]]];
const arc = (x: number, y: number, r: number, from: number, to: number): [string, [number, number | string][]] => ['ARC', [[10, x], [20, y], [40, r], [50, from], [51, to]]];
const empty: Part = { version: 1, shapes: [] };
const areaOf = (l: Loop) => Math.abs(area(flatten(l, 64)));

describe('readDxf', () => {
  it('reads a closed polyline with an arc, and a circle inside it as a hole', () => {
    // A 40 × 20 plate whose right end is a half circle, with a 3 mm hole.
    const d = readDxf(dxf([lw([[0, 0], [40, 0, 1], [40, 20], [0, 20]]), circle(10, 10, 3)]));
    expect(d.loops).toHaveLength(2);
    expect(d.open).toBe(0);
    expect(d.unit).toBe('mm');
    expect(areaOf(d.loops[0]!)).toBeCloseTo(800 + (Math.PI * 100) / 2, 0);
    expect(areaOf(d.loops[1]!)).toBeCloseTo(Math.PI * 9, 1);
    expect(depths(d.loops)).toEqual([0, 1]);
    const { shapes } = shapesFromDxf(d, empty, 'Plate');
    expect(shapes.map((s) => [s.name, s.op, s.kind, s.h, s.at[2]])).toEqual([['Plate', 'add', 'prism', 10, 0], ['Plate hole 1', 'cut', 'prism', 12, -1]]);
    // Centred on the drawing's middle (x 0..50, y 0..20).
    expect(shapes[0]!.points![0]).toEqual([-25, -10]);
    expect(shapes[0]!.bulges).toEqual([0, 1, 0, 0]);
    expect(new Set(shapes.map((s) => s.id)).size).toBe(2);
  });

  it('joins lines and arcs drawn in any order and either way into one outline', () => {
    // A slot: two lines and two half circles, one line drawn backwards.
    const d = readDxf(dxf([line([30, 10], [0, 10]), arc(30, 5, 5, 270, 90), line([0, 0], [30, 0]), arc(0, 5, 5, 90, 270)]));
    expect(d.loops).toHaveLength(1);
    expect(d.open).toBe(0);
    expect(areaOf(d.loops[0]!)).toBeCloseTo(300 + Math.PI * 25, 0);
  });

  it('reads old POLYLINE/VERTEX outlines, a full circle drawn as two arcs, and inches', () => {
    const text = dxf([
      ['POLYLINE', [[66, 1], [70, 1]]], ['VERTEX', [[10, 0], [20, 0]]], ['VERTEX', [[10, 2], [20, 0]]], ['VERTEX', [[10, 2], [20, 1]]], ['VERTEX', [[10, 0], [20, 1]]], ['SEQEND', []],
      arc(5, 5, 0.5, 0, 180), arc(5, 5, 0.5, 180, 360),
    ], 1);
    const d = readDxf(text);
    expect(d.unit).toBe('in');
    expect(d.loops).toHaveLength(2);
    expect(areaOf(d.loops[0]!)).toBeCloseTo(2 * 25.4 * 25.4, 0);
    // Two arcs make a round outline, split into three corners (a drawn shape needs three).
    expect(d.loops[1]!.points).toHaveLength(3);
    expect(areaOf(d.loops[1]!)).toBeCloseTo(Math.PI * 12.7 * 12.7, 0);
  });

  it('counts what it leaves out: open lines, splines, text', () => {
    const d = readDxf(dxf([line([0, 0], [10, 0]), ['SPLINE', [[70, 8]]], ['TEXT', [[1, 'Hello']]], ['MTEXT', [[1, 'Hi']]], lw([[0, 0], [5, 0], [5, 5]], false)]));
    expect(d.loops).toHaveLength(0);
    expect(d.open).toBe(2);
    expect(skippedWords(d.skipped)).toBe('1 spline, 2 texts');
  });

  it('nests: a solid inside a hole inside a solid stays solid', () => {
    const d = readDxf(dxf([lw([[0, 0], [100, 0], [100, 100], [0, 100]]), lw([[10, 10], [90, 10], [90, 90], [10, 90]]), lw([[40, 40], [60, 40], [60, 60], [40, 60]])]));
    expect(depths(d.loops)).toEqual([0, 1, 2]);
    expect(shapesFromDxf(d, empty, 'Frame').shapes.map((s) => [s.name, s.op])).toEqual([['Frame 1', 'add'], ['Frame hole 1', 'cut'], ['Frame 2', 'add']]);
  });

  it('thins straight runs past the corner limit, keeping arcs', () => {
    const many: Loop = { points: Array.from({ length: 1200 }, (_, i) => { const t = (2 * Math.PI * i) / 1200; return [Math.cos(t) * 50, Math.sin(t) * 50] as [number, number]; }), bulges: new Array(1200).fill(0) };
    const t = thin(many)!;
    expect(t.points.length).toBeLessThanOrEqual(500);
    expect(Math.abs(area(t.points))).toBeGreaterThan(Math.PI * 2500 * 0.99);
    const arcs: Loop = { points: many.points, bulges: new Array(1200).fill(0.01) };
    expect(thin(arcs)).toBeNull();
  });
});
