import { describe, expect, it } from 'vitest';
import { layoutFrame, parseDesign, writeDesign, type DesignDoc } from './design-format';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const chip = (id: string, w: number, extra: Record<string, unknown> = {}) => ({ id, type: 'rect', name: id, x: 0, y: 0, w, h: 30, ...extra });

describe('auto layout: wrap, limits and layers it leaves alone', () => {
  it('wraps a row onto new lines in its width, and hugs only its height', () => {
    const d = read({ version: 1, styles: [], frames: [{ id: 'f', name: 'Tags', w: 200, h: 10, layout: { dir: 'row', gap: 10, pad: 10, align: 'start', hug: true, wrap: true }, children: [chip('a', 80), chip('b', 80), chip('c', 120), chip('d', 40)] }] });
    const f = d.frames[0]!;
    expect(f.layout!.wrap).toBe(true);
    expect(f.children.map((c) => [c.x, c.y])).toEqual([[10, 10], [100, 10], [10, 50], [140, 50]]);
    expect([f.w, f.h]).toEqual([200, 90]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('centres each wrapped line when lined up to the middle', () => {
    const d = read({ version: 1, styles: [], frames: [{ id: 'f', name: 'Tags', w: 200, h: 200, layout: { dir: 'row', gap: 10, pad: 10, align: 'center', wrap: true }, children: [chip('a', 80), chip('b', 80), chip('c', 120)] }] });
    expect(d.frames[0]!.children.map((c) => c.x)).toEqual([15, 105, 40]);
  });

  it('keeps a stretched layer inside its min and max', () => {
    const d = read({ version: 1, styles: [], frames: [{ id: 'f', name: 'Row', w: 600, h: 60, layout: { dir: 'row', gap: 0, pad: 0, align: 'start' }, children: [chip('a', 50, { stretch: 'w', limits: { maxW: 200 } }), chip('b', 50, { stretch: 'w', limits: { minW: 1, bogus: 4 } })] }] });
    const [a, b] = d.frames[0]!.children;
    expect(a!.limits).toEqual({ maxW: 200 });
    expect(b!.limits).toEqual({ minW: 1 });
    expect([a!.w, b!.w]).toEqual([200, 300]);
  });

  it('leaves a layer that ignores the layout where it is, and places the rest without it', () => {
    const d = read({ version: 1, styles: [], frames: [{ id: 'f', name: 'List', w: 300, h: 300, layout: { dir: 'column', gap: 8, pad: 16, align: 'start' }, children: [chip('a', 100), chip('badge', 20, { x: 250, y: 4, absolute: true }), chip('b', 100)] }] });
    const f = d.frames[0]!;
    layoutFrame(f);
    expect(f.children.map((c) => [c.id, c.x, c.y])).toEqual([['a', 16, 16], ['badge', 250, 4], ['b', 16, 54]]);
    expect(f.children[1]!.absolute).toBe(true);
  });
});
