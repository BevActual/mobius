import { describe, expect, it } from 'vitest';
import { containBox, isMask, masksOf, parseDesign, writeDesign, type DesignDoc } from './design-format';
import { frameSvg } from './design-svg';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const FILE = {
  version: 1, styles: [],
  frames: [{ id: 'f1', name: 'Home', w: 200, h: 200, groups: [{ id: 'm', name: 'Avatar', mask: true }], children: [
    { id: 'circle', type: 'ellipse', x: 20, y: 20, w: 80, h: 80, group: 'm' },
    { id: 'pic', type: 'image', src: 'a.png', x: 0, y: 0, w: 120, h: 120, group: 'm', fit: 'contain' },
    { id: 'tint', type: 'rect', x: 0, y: 0, w: 50, h: 50, fill: '#ffffff', fills: [{ color: '#ff000080' }, { gradient: { angle: 90, from: '#000000', to: '#ffffff' } }, { nope: 1 }] },
  ] }],
};

describe('masks, fills and picture fit', () => {
  it('read and write a mask group, extra fills and a picture’s fit', () => {
    const d = read(FILE);
    const f = d.frames[0]!;
    expect(f.groups![0]).toEqual({ id: 'm', name: 'Avatar', mask: true });
    expect(f.children[1]!.fit).toBe('contain');
    expect(f.children[2]!.fills).toEqual([{ color: '#ff000080' }, { gradient: { angle: 90, from: '#000000', to: '#ffffff' } }]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('know the mask (its back-most shape) and what it clips', () => {
    const f = read(FILE).frames[0]!;
    const [circle, pic, tint] = f.children;
    expect(isMask(f, circle!)).toBe(true);
    expect(isMask(f, pic!)).toBe(false);
    expect(masksOf(f, pic!)).toEqual([circle]);
    expect(masksOf(f, circle!)).toEqual([]);
    expect(masksOf(f, tint!)).toEqual([]);
  });

  it('export the mask as a clip, not drawn itself, with fills over a shape and the picture fitted', () => {
    const svg = frameSvg(read(FILE), read(FILE).frames[0]!, { 'a.png': 'data:image/png;base64,AA' }, () => 10);
    expect(svg).toMatch(/<clipPath id="k\d+"><path d="M100 60/);
    expect(svg).toMatch(/<g clip-path="url\(#k\d+\)"><image[^>]*preserveAspectRatio="xMidYMid meet"/);
    expect(svg).toContain('fill="#ff0000" fill-opacity="0.502"');
    expect((svg.match(/<path d="M0 0L50 0/g) ?? []).length).toBe(3);
  });

  it('fit a whole picture in a box', () => {
    expect(containBox({ w: 200, h: 100 }, { w: 100, h: 100 })).toEqual({ x: 0, y: 25, w: 100, h: 50 });
  });
});
