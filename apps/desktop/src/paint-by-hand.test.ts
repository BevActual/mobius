import { describe, expect, it } from 'vitest';
import { blurred, flowOf, Painting, PAINTING_STYLES } from './paint-by-hand';

const W = 160, H = 100;
/** A blue sky over an orange field, the line between them level. */
const picture = () => {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set(y < 50 ? [90, 150, 220, 255] : [210, 120, 50, 255], (y * W + x) * 4);
  return d;
};
const mean = (d: Uint8ClampedArray, y0: number, y1: number) => { const s = [0, 0, 0]; for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) s[c]! += d[(y * W + x) * 4 + c]! / ((y1 - y0) * W); return s as [number, number, number]; };
const make = (style: 'oil' | 'watercolor' | 'pastel', detail = 0.5) => { const p = new Painting(picture(), W, H, { style, detail, seed: 2 }); while (!p.done) p.next(1000); return p; };

describe('turning a picture into a painting', () => {
  it('follows the shapes: strokes run along an edge, not across it', () => {
    const rgb = new Float32Array(W * H * 3), d = picture();
    for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = d[i * 4 + c]!;
    const f = flowOf(blurred(rgb, W, H, 3, 2), W, H, 4);
    expect(Math.abs(f.x[50 * W + 80]!)).toBeGreaterThan(0.95);
  });
  it('keeps the picture’s colors where they were, with each kind of paint', () => {
    for (const { value } of PAINTING_STYLES) {
      const p = make(value), sky = mean(p.layer, 4, 40), field = mean(p.layer, 60, 96);
      expect(sky[2]).toBeGreaterThan(sky[0] + 50);
      expect(field[0]).toBeGreaterThan(field[2] + 60);
    }
  });
  it('covers the canvas in oil', () => {
    const p = make('oil');
    let bare = 0;
    for (let i = 3; i < p.layer.length; i += 4) if (p.layer[i]! < 128) bare++;
    expect(bare / (W * H)).toBeLessThan(0.02);
  });
  it('works from a wide brush down to a finer one for more detail', () => {
    const w = 900, h = 600, d = new Uint8ClampedArray(w * h * 4).fill(255), sizes = (detail: number) => new Painting(d, w, h, { style: 'oil', detail }).sizes;
    expect(sizes(0)[0]).toBe(sizes(1)[0]);
    expect(sizes(1).at(-1)!).toBeLessThan(sizes(0).at(-1)! / 3);
    for (const s of [sizes(0), sizes(1)]) expect([...s]).toEqual([...s].sort((a, b2) => b2 - a));
  });
  it('is made a little at a time, further along each time, and says what changed', () => {
    const p = new Painting(picture(), W, H, { style: 'oil', detail: 0.5 });
    let t = 0, was = 0, turns = 0;
    while (!p.done) {
      const at = p.next(5, () => (t += 1));
      expect(p.progress).toBeGreaterThanOrEqual(was);
      if (at) { expect(p.part(at).length).toBe(at.w * at.h * 4); expect(at.x + at.w).toBeLessThanOrEqual(W); }
      was = p.progress; turns++;
    }
    expect(turns).toBeGreaterThan(5);
    expect(p.progress).toBe(1);
  });
  it('paints the same picture the same way with the same seed', () => {
    expect(make('pastel').strokes).toBe(make('pastel').strokes);
  });
});
