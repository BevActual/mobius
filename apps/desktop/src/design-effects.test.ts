import { describe, expect, it } from 'vitest';
import { parseDesign, shadowsOf, writeDesign, type DesignDoc } from './design-format';
import { frameReact } from './design-react';
import { frameSvg } from './design-svg';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const FILE = {
  version: 1, styles: [],
  frames: [{ id: 'f', name: 'Card', w: 300, h: 200, shadows: [{ x: 0, y: 1, blur: 2, color: '#00000020' }], children: [
    { id: 'glass', type: 'rect', name: 'Glass', x: 20, y: 20, w: 200, h: 100, fill: '#ffffff80', radius: 16, backdrop: 24, blend: 'multiply',
      shadow: { x: 0, y: 8, blur: 24, spread: -4, color: '#00000033' },
      shadows: [{ x: 0, y: 1, blur: 2, spread: 0, color: '#0000001a' }, { x: 0, y: 2, blur: 4, color: '#ffffff', inner: true }, { nope: true }] },
    { id: 'label', type: 'text', name: 'Label', x: 40, y: 40, w: 100, h: 24, text: 'Hi', backdrop: 10, blend: 'nonsense' },
  ] }],
};

describe('effects: many shadows, inner shadows, blend and background blur', () => {
  it('reads every shadow in order, blend and background blur, and keeps them on save', () => {
    const d = read(FILE);
    const [glass, label] = d.frames[0]!.children;
    expect(shadowsOf(glass!).map((s) => [s.y, s.inner ?? false])).toEqual([[8, false], [1, false], [2, true], [4, false]]);
    expect(glass!.blend).toBe('multiply');
    expect(glass!.backdrop).toBe(24);
    // Text has no background to blur, and a blend has to be one there is.
    expect(label!.backdrop).toBeUndefined();
    expect(label!.blend).toBeUndefined();
    expect(shadowsOf(d.frames[0]!)).toHaveLength(1);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('exports them to SVG: shadows merged under the shape, inner ones over it, and the blend', () => {
    const d = read(FILE);
    const svg = frameSvg(d, d.frames[0]!, {}, (s) => s.length * 8);
    expect(svg).toContain('<feComponentTransfer in="SourceAlpha" result="inv">');
    expect(svg).toContain('<feMorphology in="SourceAlpha" operator="erode" radius="4" result="m0"/>');
    expect(svg).toContain('<feMerge><feMergeNode in="s0"/><feMergeNode in="s1"/><feMergeNode in="s3"/><feMergeNode in="SourceGraphic"/><feMergeNode in="i2"/></feMerge>');
    expect(svg).toContain('style="mix-blend-mode:multiply"');
  });

  it('exports them to React as box shadows, mix-blend-mode and backdrop-filter', () => {
    const d = read(FILE);
    const text = frameReact(d, d.frames[0]!).text;
    expect(text).toContain("boxShadow: '0px 8px 24px -4px #00000033, 0px 1px 2px 0px #0000001a, inset 0px 2px 4px 0px #ffffff, 0px 4px 12px 0px #00000040'");
    expect(text).toContain("mixBlendMode: 'multiply', backdropFilter: 'blur(24px)'");
  });
});
