import { describe, expect, it } from 'vitest';
import type { CadDrawingData, CadDrawingView } from '@mobius/shared';
import { layOut, pickScale, roundSizes, scaleWords, sheetsFor, toDxf, toSvg } from './cad-drawing';

/** A plain box's views, as the kernel draws them: one rectangle each, plus a hidden line in the front. */
function boxDrawing(w: number, d: number, h: number): CadDrawingData {
  const rect = (x0: number, y0: number, x1: number, y1: number): CadDrawingView => ({
    lines: [{ hidden: false, points: [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0] }], min: [x0, y0], max: [x1, y1],
  });
  const front = rect(-w / 2, 0, w / 2, h);
  front.lines.push({ hidden: true, points: [0, 0, 0, h] });
  return { views: { front, top: rect(-w / 2, -d / 2, w / 2, d / 2), right: rect(-d / 2, 0, d / 2, h), iso: rect(-w, 0, w, h + d) }, size: [w, d, h], problems: [] };
}

/** A whole circle, as the kernel draws one. */
const ring = (x: number, y: number, r: number) => Array.from({ length: 33 }, (_, i) => [x + r * Math.cos((i / 32) * 2 * Math.PI), y + r * Math.sin((i / 32) * 2 * Math.PI)]).flat();

describe('CAD drawings', () => {
  it('picks the biggest standard scale that fits the sheet', () => {
    expect(pickScale([40, 30, 5], 'A4')).toBe(2);
    expect(pickScale([10, 8, 4], 'A4')).toBe(5);
    expect(pickScale([400, 300, 100], 'A4')).toBe(1 / 5);
    expect(pickScale([400, 300, 100], 'A3')).toBe(1 / 5);
    expect(pickScale([200, 150, 50], 'A3')).toBe(1 / 2);
    expect([2, 1, 0.5, 0.2].map(scaleWords)).toEqual(['2:1', '1:1', '1:2', '1:5']);
  });

  it('offers the sheets used where the person is first, and lays out on them', () => {
    expect(sheetsFor('en-US').slice(0, 2)).toEqual(['Letter', 'Tabloid']);
    expect(sheetsFor('de-DE').slice(0, 2)).toEqual(['A4', 'A3']);
    const s = layOut(boxDrawing(40, 30, 10), { sheet: 'Tabloid' });
    expect([s.w, s.h]).toEqual([431.8, 279.4]);
    expect(Math.max(...s.lines.flatMap((l) => l.points.map((p) => p[0])))).toBeLessThan(431.8);
  });

  it('lines the views up: the top above the front and the right beside it, or the other way round', () => {
    const third = layOut(boxDrawing(40, 30, 10), { title: 'Plate', date: '2026-12-08' });
    const boxes = third.lines.filter((l) => l.layer === 'part').slice(0, 3).map((l) => [Math.min(...l.points.map((p) => p[0])), Math.min(...l.points.map((p) => p[1])), Math.max(...l.points.map((p) => p[0])), Math.max(...l.points.map((p) => p[1]))]);
    const [front, top, right] = boxes as [number[], number[], number[]];
    expect(third.scale).toBe(2);
    expect(front[2]! - front[0]!).toBeCloseTo(80);
    expect(top[0]).toBeCloseTo(front[0]!);
    expect(top[3]!).toBeLessThan(front[1]!);
    expect(right[1]).toBeCloseTo(front[1]!);
    expect(right[0]!).toBeGreaterThan(front[2]!);
    const first = layOut(boxDrawing(40, 30, 10), { projection: 'first', hidden: false });
    const [f, t, r] = first.lines.filter((l) => l.layer === 'part').slice(0, 3).map((l) => [Math.min(...l.points.map((p) => p[0])), Math.min(...l.points.map((p) => p[1]))]) as [number[], number[], number[]];
    expect(t[1]!).toBeGreaterThan(f[1]!);
    expect(r[0]!).toBeLessThan(f[0]!);
    expect(first.lines.some((l) => l.hidden)).toBe(false);
    // Sizes in real millimetres, whatever the scale.
    expect(third.texts.filter((x) => x.layer === 'size').map((x) => x.text)).toEqual(['40', '10', '30']);
    expect(third.texts.map((x) => x.text)).toEqual(expect.arrayContaining(['Plate', '2:1', 'Third angle', '2026-12-08']));
  });

  it('calls out round holes seen from the top with their diameter', () => {
    const d = boxDrawing(40, 30, 10);
    d.views.top.lines.push({ hidden: false, points: ring(0, 0, 5) });
    expect(layOut(d).texts.map((t) => t.text)).toContain('⌀10');
    expect(layOut(boxDrawing(40, 30, 10)).texts.some((t) => t.text.startsWith('⌀'))).toBe(false);
  });

  it('keeps hole places clear of the front view\'s sizes in first angle', () => {
    const d = boxDrawing(40, 30, 10);
    d.views.top.lines.push({ hidden: false, points: ring(0, 0, 3) });
    const top = (s: ReturnType<typeof layOut>) => s.texts.filter((t) => t.turned && t.size === 2.8).map((t) => t.at[1]);
    const width = (s: ReturnType<typeof layOut>) => s.texts.find((t) => t.text === '40')!.at[1];
    // Under the top view, away from the width, which stands between it and the front view.
    const first = layOut(d, { projection: 'first' });
    expect(top(first)).toHaveLength(2);
    expect(Math.min(...top(first))).toBeGreaterThan(width(first) + 30 * first.scale);
    // Over it in third angle, where nothing else is.
    const third = layOut(d, { projection: 'third' });
    expect(Math.max(...top(third))).toBeLessThan(width(third) - 30 * third.scale);
  });

  it('names holes of one size once, says where they are from the corner, and marks their tolerance', () => {
    const d = boxDrawing(40, 30, 10);
    for (const [x, y] of [[-15, -10], [15, -10], [-15, 10], [15, 10], [15, 10]] as const) d.views.top.lines.push({ hidden: false, points: ring(x, y, 2) });
    d.views.front.lines.push({ hidden: false, points: ring(0, 5, 3) });
    expect(roundSizes(d)).toEqual([4, 6]);
    const tolerances = { sizes: { d4: 'H7', width: '±0.1' }, general: 'm' };
    const words = layOut(d, { tolerances }).texts.map((t) => t.text);
    expect(words).toEqual(expect.arrayContaining(['40 ±0.1', '4× ⌀4 H7 (+0.012/0)', '⌀6', '5', '35', '25', '20', 'Tolerances not shown: ISO 2768-m']));
    expect(layOut(d, { places: false }).texts.map((t) => t.text)).not.toContain('35');
    expect(toDxf(layOut(d, { tolerances }))).toContain('4x %%c4 H7 (+0.012/0)');
  });

  it('writes the sheet as SVG and as DXF with layers, hidden lines dashed', () => {
    const sheet = layOut(boxDrawing(40, 30, 10), { title: 'A <plate>' });
    const svg = toSvg(sheet);
    expect(svg).toContain('width="297mm"');
    expect(svg).toContain('A &lt;plate&gt;');
    expect(svg).toContain('stroke-dasharray');
    const dxf = toDxf(sheet).split('\n');
    expect(dxf.slice(0, 2)).toEqual(['0', 'SECTION']);
    expect(dxf.at(-2)).toBe('EOF');
    expect(dxf.filter((x) => x === 'LINE').length).toBeGreaterThan(20);
    expect(dxf.join('\n')).toContain('LAYER\n2\nHIDDEN\n70\n0\n62\n7\n6\nDASHED');
    // y turned up: the title sits near the bottom of the sheet, so high up in DXF numbers it is low.
    const title = dxf.indexOf('A <plate>');
    expect(Number(dxf[dxf.lastIndexOf('20', title) + 1])).toBeLessThan(40);
  });
});
