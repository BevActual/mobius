import { describe, expect, it } from 'vitest';
import { cornerRadii, cornersCss, insetRadii, polyPoints, readCorners, readShape } from './design-shapes';
import { parseDesign, writeDesign, type DesignDoc } from './design-format';
import { shapeSegs } from './design-path';
import { lookOf, matchingLayers, pasteLook } from './design-look';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };

describe('polygons and stars', () => {
  it('a polygon has its sides as points filling the box, the first at the top', () => {
    const tri = polyPoints({ sides: 3 });
    expect(tri).toHaveLength(3);
    expect(tri[0]).toEqual([0.5, 0]);
    for (const axis of [0, 1]) {
      expect(Math.min(...tri.map((p) => p[axis]!))).toBe(0);
      expect(Math.max(...tri.map((p) => p[axis]!))).toBe(1);
    }
  });
  it('a star has twice its points, the inner ones nearer the middle', () => {
    const star = polyPoints({ sides: 5, inner: 0.4 });
    expect(star).toHaveLength(10);
    const d = (p: number[]) => Math.hypot(p[0]! - 0.5, p[1]! - 0.5);
    expect(d(star[1]!)).toBeLessThan(d(star[0]!) * 0.6);
  });
  it('reads its shape only with sides, kept in range', () => {
    expect(readShape({ sides: 2 })).toEqual({ sides: 3 });
    expect(readShape({ sides: 99, inner: 3 })).toEqual({ sides: 60, inner: 1 });
    expect(readShape({ inner: 0.5 })).toBeUndefined();
  });
  it('a closed path keeps its shape in the file; an open one does not', () => {
    const doc = read({ version: 1, frames: [{ id: 'f1', children: [
      { id: 'a', type: 'path', points: polyPoints({ sides: 6 }), closed: true, shape: { sides: 6 } },
      { id: 'b', type: 'path', points: [[0, 0], [1, 1]], shape: { sides: 4 } },
    ] }] });
    expect(doc.frames[0]!.children[0]!.shape).toEqual({ sides: 6 });
    expect(doc.frames[0]!.children[1]!.shape).toBeUndefined();
    expect(read(JSON.parse(writeDesign(doc))).frames[0]!.children[0]!.shape).toEqual({ sides: 6 });
  });
});

describe('corners one by one', () => {
  it('reads four corners, and none when they match', () => {
    expect(readCorners([0, 8, 16, 24])).toEqual([0, 8, 16, 24]);
    expect(readCorners([4, 4, 4, 4])).toBeUndefined();
    expect(readCorners([1, 2])).toBeUndefined();
    expect(readCorners([-3, 1, 1, 1])).toEqual([0, 1, 1, 1]);
  });
  it('shrinks corners that would overlap, as CSS does', () => {
    expect(cornerRadii({ w: 100, h: 40, radius: 0, corners: [40, 40, 0, 0] })).toEqual([40, 40, 0, 0]);
    expect(cornerRadii({ w: 60, h: 40, radius: 0, corners: [40, 40, 0, 0] })).toEqual([30, 30, 0, 0]);
  });
  it('is drawn as four lengths in CSS and in the outline', () => {
    expect(cornersCss({ radius: 8, corners: [0, 8, 16, 24] })).toBe('0px 8px 16px 24px');
    expect(cornersCss({ radius: 8 })).toBe(8);
    const segs = shapeSegs({ type: 'rect', x: 0, y: 0, w: 100, h: 100, radius: 0, corners: [0, 20, 0, 0] });
    expect(segs[0]).toEqual({ c: 'M', p: [0, 0] });
    expect(segs.filter((s) => s.c === 'C' && s.p[4] === 100 && s.p[5] === 20)).toHaveLength(1);
    expect(insetRadii({ w: 100, h: 100, radius: 0, corners: [0, 20, 0, 0] }, 2)).toEqual([0, 18, 0, 0]);
  });
  it('a rectangle keeps them in the file', () => {
    const doc = read({ version: 1, frames: [{ id: 'f1', children: [{ id: 'a', type: 'rect', corners: [0, 12, 12, 0] }, { id: 'b', type: 'ellipse', corners: [0, 12, 12, 0] }] }] });
    expect(doc.frames[0]!.children[0]!.corners).toEqual([0, 12, 12, 0]);
    expect(doc.frames[0]!.children[1]!.corners).toBeUndefined();
    expect(writeDesign(doc)).toContain('"corners":[0,12,12,0]');
  });
});

describe('comments, hover links and frames that go on', () => {
  const doc = read({ version: 1, frames: [{ id: 'f1', after: { ms: 1500, to: 'f2' }, children: [{ id: 'a', type: 'rect', link: 'f2', trigger: 'hover' }] }, { id: 'f2', children: [] }],
    comments: [{ id: 'c1', frame: 'f1', x: 10, y: 20, text: 'Bigger title?' }, { id: 'c2', x: 900, y: 0, text: 'Mobius: the button is low', by: 'mobius', done: true }, { id: 'c3', text: '  ' }, { id: 'c4', frame: 'gone', x: 1, y: 2, text: 'Left over' }] });
  it('reads and writes them', () => {
    expect(doc.frames[0]!.after).toEqual({ ms: 1500, to: 'f2' });
    expect(doc.frames[0]!.children[0]!.trigger).toBe('hover');
    expect(doc.comments?.map((c) => c.id)).toEqual(['c1', 'c2', 'c4']);
    expect(doc.comments?.[1]).toMatchObject({ by: 'mobius', done: true });
    expect(doc.comments?.[2]!.frame).toBeUndefined();
    const again = read(JSON.parse(writeDesign(doc)));
    expect(again.comments).toEqual(doc.comments);
    expect(again.frames[0]!.after).toEqual({ ms: 1500, to: 'f2' });
    expect(again.frames[0]!.children[0]!.trigger).toBe('hover');
  });
  it('a file with no comments has no comments line', () => {
    expect(writeDesign(read({ version: 1, frames: [] }))).not.toContain('comments');
  });
});

describe('a layer’s look', () => {
  const doc = read({ version: 1, frames: [{ id: 'f1', children: [
    { id: 'a', type: 'rect', fill: '#ff0000', radius: 8, stroke: '#000000', strokeWidth: 2, shadow: { x: 0, y: 2, blur: 4, color: '#00000033' } },
    { id: 'b', type: 'rect', fill: '#ff0000', radius: 8, stroke: '#000000', strokeWidth: 2 },
    { id: 'c', type: 'rect', fill: '#00ff00' },
    { id: 'd', type: 'ellipse', fill: '#ff0000', radius: 8, stroke: '#000000', strokeWidth: 2 },
    { id: 't', type: 'text', text: 'Hi', size: 24, weight: 700, color: '#333333' },
    { id: 'u', type: 'text', text: 'Yo', size: 12 },
    { id: 'l', type: 'line', x: 0, y: 0, w: 10, h: 0 },
  ] }] });
  const [a, b, c, d, t, u, l] = doc.frames[0]!.children;
  it('pastes fills, border and effects onto another layer', () => {
    const into = structuredClone(c!);
    expect(pasteLook(into, lookOf(a!))).toBe(true);
    expect(into).toMatchObject({ fill: '#ff0000', radius: 8, stroke: '#000000', strokeWidth: 2, shadow: a!.shadow });
  });
  it('type goes only onto text; a line takes only its stroke', () => {
    const text = structuredClone(u!);
    pasteLook(text, lookOf(t!));
    expect(text).toMatchObject({ size: 24, weight: 700, color: '#333333', text: 'Yo' });
    const shape = structuredClone(c!);
    pasteLook(shape, lookOf(t!));
    expect(shape.size).toBe(c!.size);
    const line = structuredClone(l!);
    pasteLook(line, lookOf(a!));
    expect(line).toMatchObject({ stroke: '#000000', strokeWidth: 2, fill: 'transparent' });
  });
  it('select matching finds layers of the same kind that look the same', () => {
    expect(matchingLayers(b!, doc.frames[0]!.children)).toEqual(['a', 'b']);
    expect(matchingLayers(d!, doc.frames[0]!.children)).toEqual(['d']);
  });
});
