import { describe, expect, it } from 'vitest';
import { parseDesign, writeDesign, type DesignDoc } from './design-format';
import { contours, parsePathData, parseTransform, placeSvg, readSvg, svgColour } from './design-svg-import';

const doc = (): DesignDoc => {
  const r = parseDesign(JSON.stringify({ version: 1, styles: [], frames: [{ id: 'f1', name: 'Home', w: 400, h: 300, children: [] }] }));
  if ('error' in r) throw new Error(r.error);
  return r.doc;
};
const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 3));

describe('SVG import', () => {
  it('reads path data, relative and shorthand commands made absolute', () => {
    const segs = parsePathData('M10 10 h20 v20 H10 z m5 5 l5 0 c0 5 5 5 5 0 s5 -5 5 0 q5 5 10 0 t10 0');
    expect(segs.map((s) => s.c).join('')).toBe('MLLLZMLCCCC');
    near(segs[1]!.p, [30, 10]);
    near(segs[2]!.p, [30, 30]);
    near(segs[5]!.p, [15, 15]);
    near(segs[6]!.p, [20, 15]);
    // S mirrors the last handle.
    near(segs[8]!.p, [25, 10, 30, 10, 30, 15]);
    // Q becomes a cubic ending where the quadratic does.
    near(segs[9]!.p.slice(4), [40, 15]);
    near(segs[10]!.p.slice(4), [50, 15]);
  });

  it('turns arcs into curves that end at the arc’s end', () => {
    const segs = parsePathData('M0 50 A50 50 0 0 1 100 50');
    expect(segs.every((s) => s.c === 'M' || s.c === 'C')).toBe(true);
    expect(segs.length).toBeGreaterThan(2);
    near(segs[segs.length - 1]!.p.slice(4), [100, 50]);
    // A half circle above the line passes through (50, 0).
    const mids = segs.slice(1).map((s) => s.p.slice(4));
    expect(mids.some(([x, y]) => Math.abs(x! - 50) < 0.5 && Math.abs(y!) < 0.5)).toBe(true);
  });

  it('reads transforms and colours', () => {
    near(parseTransform('translate(10 20) scale(2)'), [2, 0, 0, 2, 10, 20]);
    near(parseTransform('rotate(90)'), [0, 1, -1, 0, 0, 0]);
    expect(svgColour('red')).toBe('#ff0000');
    expect(svgColour('#abc')).toBe('#aabbcc');
    expect(svgColour('rgb(0, 128, 255)')).toBe('#0080ff');
    expect(svgColour('none')).toBe('transparent');
    expect(svgColour('#000000', 0.5)).toBe('#00000080');
  });

  it('reads shapes with the size, viewBox, groups’ transforms and paint', () => {
    const svg = readSvg(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24"><title>Star icon</title>
      <defs><linearGradient id="a"/><rect width="5" height="5"/></defs>
      <g fill="#ff0000" transform="translate(2 2)"><rect id="box" width="10" height="10" rx="0"/><circle cx="15" cy="15" r="3" stroke="blue" stroke-width="1"/></g>
      <line x1="0" y1="0" x2="24" y2="0" stroke="#000"/><text>Hi</text></svg>`);
    expect(svg).not.toBeNull();
    expect(svg!.w).toBe(48);
    expect(svg!.name).toBe('Star icon');
    expect(svg!.shapes.map((s) => s.name)).toEqual(['box', 'Circle', 'Line']);
    const [box, circle, line] = svg!.shapes;
    expect(box!.fill).toBe('#ff0000');
    near(box!.segs[0]!.p, [4, 4]);
    expect(circle!.stroke).toBe('#0000ff');
    expect(circle!.strokeWidth).toBe(2);
    expect(line!.fill).toBe('transparent');
    expect(readSvg('<div>no</div>')).toBeNull();
    expect(readSvg('<svg width="10" height="10"></svg>')).toBeNull();
  });

  it('makes outlines into points, corners as two numbers', () => {
    const parts = contours(parsePathData('M0 0 L10 0 L10 10 Z M2 2 C2 4 4 4 4 2'));
    expect(parts).toHaveLength(2);
    expect(parts[0]).toEqual({ closed: true, points: [[0, 0], [10, 0], [10, 10]] });
    expect(parts[1]!.closed).toBe(false);
    expect(parts[1]!.points[0]).toEqual([2, 2, 2, 2, 2, 4]);
    expect(parts[1]!.points[1]).toEqual([4, 2, 4, 4, 4, 2]);
  });

  it('places an SVG in a frame as path layers in a group, holes in an Exclude group', () => {
    const d = doc();
    const f = d.frames[0]!;
    const ids = placeSvg(d, f, '<svg width="100" height="100"><path id="ring" d="M0 0H100V100H0Z M25 25H75V75H25Z" fill="#336699"/><rect x="0" y="0" width="10" height="10" fill="none" stroke="#000" stroke-width="2"/></svg>', undefined, 'logo.svg');
    expect(ids).toHaveLength(3);
    const top = f.groups!.find((g) => !g.parent)!;
    expect(top.name).toBe('logo.svg');
    const ring = f.groups!.find((g) => g.parent === top.id)!;
    expect(ring).toMatchObject({ name: 'ring', op: 'exclude' });
    const [outer, inner, square] = ids!.map((id) => f.children.find((c) => c.id === id)!);
    expect(outer).toMatchObject({ type: 'path', x: 150, y: 100, w: 100, h: 100, fill: '#336699', closed: true, group: ring.id });
    expect(inner).toMatchObject({ x: 175, y: 125, w: 50, h: 50 });
    expect(square).toMatchObject({ fill: 'transparent', stroke: '#000000', strokeWidth: 2, group: top.id });
    // It survives a save.
    const again = parseDesign(writeDesign(d));
    if ('error' in again) throw new Error(again.error);
    expect(again.doc.frames[0]!.groups).toHaveLength(2);
    expect(again.doc.frames[0]!.groups).toEqual(expect.arrayContaining(f.groups!));
    expect(again.doc.frames[0]!.children).toEqual(f.children);
  });

  it('shrinks a large SVG to fit the frame and centres it where asked', () => {
    const d = doc();
    const f = d.frames[0]!;
    const ids = placeSvg(d, f, '<svg viewBox="0 0 1000 1000"><rect width="1000" height="1000"/></svg>', { x: 100, y: 120 })!;
    const n = f.children.find((c) => c.id === ids[0])!;
    expect(n.w).toBe(240);
    expect(n.x).toBe(-20);
    expect(n.y).toBe(0);
    expect(placeSvg(d, f, 'not svg')).toBeNull();
    expect(f.children).toHaveLength(1);
  });
});
