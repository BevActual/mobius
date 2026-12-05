import { describe, expect, it } from 'vitest';
import { parseDesign, type DesignDoc } from './design-format';
import { frameSvg } from './design-svg';
import { makePdf, rgbOf } from './design-pdf';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if (!('doc' in r)) throw new Error(r.error); return r.doc; };

describe('SVG and PDF export', () => {
  const doc = read({ version: 1, styles: [{ name: 'Ink', color: '#1d1d1f80' }], frames: [{ id: 'f1', name: 'Home & more', w: 200, h: 100, fill: '#ffffff', groups: [{ id: 'g1', op: 'subtract' }], children: [
    { id: 'a', type: 'text', name: 'T', x: 10, y: 10, w: 180, h: 20, text: 'Hi <there>', size: 16, color: 'style:Ink', align: 'center' },
    { id: 'b', type: 'rect', x: 0, y: 40, w: 50, h: 50, fill: '#ff0000', rotate: 45, shadow: { y: 2 }, stroke: '#000000', strokeWidth: 2 },
    { id: 'c', type: 'rect', x: 100, y: 40, w: 50, h: 50, group: 'g1', gradient: { angle: 90, from: '#ffffff', to: '#000000' } },
    { id: 'd', type: 'ellipse', x: 120, y: 50, w: 20, h: 20, group: 'g1' },
    { id: 'e', type: 'line', x: 0, y: 95, w: 200, h: 0, ends: 'end' },
  ] }] });
  const svg = frameSvg(doc, doc.frames[0]!, {}, (s) => s.length * 8);

  it('writes text as text, escaped, and shapes as paths with their effects', () => {
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="200" height="100"/);
    expect(svg).toContain('<title>Home &amp; more</title>');
    expect(svg).toContain('Hi &lt;there&gt;');
    expect(svg).toContain('text-anchor="middle"');
    expect(svg).toContain('fill="#1d1d1f" fill-opacity="0.502"');
    expect(svg).toContain('transform="rotate(45 25 65)"');
    expect(svg).toContain('<feOffset in="SourceAlpha" dx="0" dy="2" result="o0"/><feGaussianBlur in="o0" stdDeviation="6"');
    expect(svg).toContain('stroke-width="2"');
    expect(svg).toContain('marker-end="url(#');
  });

  it('draws a boolean group once, with a mask for subtract, in the back layer’s gradient', () => {
    expect(svg.match(/<mask /g)).toHaveLength(1);
    expect(svg).toContain('<linearGradient');
    expect(svg).toMatch(/mask="url\(#m\d+\)"/);
  });

  it('makes a PDF with a page per picture and a cross-reference that points at each object', async () => {
    const px = rgbOf(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]));
    expect([...px]).toEqual([255, 0, 0, 255, 255, 255]);
    const bytes = await makePdf([{ width: 1.5, height: 0.75, rgb: px, pixelsWide: 2, pixelsHigh: 1 }, { width: 1.5, height: 0.75, rgb: px, pixelsWide: 2, pixelsHigh: 1 }], 'Home');
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    const offsets = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(9);
    offsets.forEach((o, i) => expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });
});

describe('turned layers and boolean borders', () => {
  it('resizes a turned layer along its own sides, keeping the opposite side in place', async () => {
    const { turnedResize, unturn } = await import('./design-view');
    expect(unturn(90, 10, 0).map((v) => Math.round(v) + 0)).toEqual([0, -10]);
    // Turned a half turn, its east handle is on the left on screen: dragging it right takes that side in, the other stays.
    const b = turnedResize({ x: 0, y: 0, w: 100, h: 50, rotate: 180 }, 'e', 10, 0, false);
    expect([b.x, b.y, b.w, b.h].map((v) => v + 0)).toEqual([10, 0, 90, 50]);
    expect(turnedResize({ x: 0, y: 0, w: 100, h: 50 }, 'e', 10, 0, false)).toEqual({ x: 0, y: 0, w: 110, h: 50 });
  });

  it('gives a boolean group a border only on its outline', () => {
    const d = read({ version: 1, frames: [{ id: 'f1', w: 100, h: 100, groups: [{ id: 'g1', op: 'union' }], children: [
      { id: 'a', type: 'rect', w: 50, h: 50, group: 'g1', stroke: '#ff0000', strokeWidth: 3 },
      { id: 'b', type: 'ellipse', x: 25, y: 25, w: 50, h: 50, group: 'g1' },
    ] }] });
    const svg = frameSvg(d, d.frames[0]!, {}, () => 0);
    expect(svg).toContain('<feMorphology in="SourceAlpha" operator="erode" radius="3"');
    expect(svg).toContain('flood-color="#ff0000"');
    expect(svg.match(/<g filter="url\(#b\d+\)">/g)).toHaveLength(1);
  });
});
