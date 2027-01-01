import { describe, expect, it } from 'vitest';
import { canvasTile, even, layOver, MediaStroke, paperTile, seeded, TILE, type MediaSettings } from './paint-media';

const W = 220, H = 80, BLUE = [30, 80, 170] as const;
const OIL: MediaSettings = { medium: 'oil', flow: 0.8, bristles: 0.6, mix: 0.4, body: 0.6, paper: 0.3 };
const run = (s: MediaSettings, under: Uint8ClampedArray | null = null, to = 200) => {
  const stroke = new MediaStroke({ x: 0, y: 0, w: W, h: H }, s, BLUE, under, 5);
  for (let x = 20; x <= to; x += 6) stroke.to({ x, y: 40, width: 40 });
  stroke.end();
  return stroke;
};
const pixel = (out: Uint8ClampedArray, x: number, y: number) => [...out.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];
const covered = (out: Uint8ClampedArray, x0 = 0, x1 = W) => { let n = 0; for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) n += out[(y * W + x) * 4 + 3]! / 255; return n; };

describe('paint, paper and canvas', () => {
  it('gives the same numbers for the same seed', () => {
    const a = seeded(4), b = seeded(4);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(seeded(5)()).not.toBe(seeded(4)());
  });
  it('spreads paper and canvas evenly, and repeats without a seam', () => {
    for (const t of [paperTile(), canvasTile()]) {
      expect(t.reduce((n, v) => n + (v < 0.25 ? 1 : 0), 0) / t.length).toBeCloseTo(0.25, 2);
    }
    // Across the seam it changes no more than anywhere else.
    const p = paperTile(), step = (x: number, x1: number) => { let n = 0; for (let y = 0; y < TILE; y++) n += Math.abs(p[y * TILE + x]! - p[y * TILE + x1]!); return n / TILE; };
    expect(step(TILE - 1, 0)).toBeLessThan(step(100, 101) * 1.6);
  });
  it('lays oil as wide as the brush, and stands it up in ridges', () => {
    const { out } = run(OIL);
    expect(pixel(out, 60, 40)[3]).toBeGreaterThan(150);
    expect(pixel(out, 60, 10)[3]).toBe(0);
    const flat = run({ ...OIL, body: 0 }).out;
    const rough = (o: Uint8ClampedArray) => { let n = 0; for (let y = 28; y < 52; y++) n += Math.abs(pixel(o, 60, y)[2]! - pixel(o, 60, y + 1)[2]!); return n; };
    expect(rough(out)).toBeGreaterThan(rough(flat) * 1.5);
  });
  it('runs dry along the stroke when it is loaded lightly', () => {
    const { out } = run({ ...OIL, flow: 0.05, bristles: 1 });
    expect(covered(out, 150, 190)).toBeLessThan(covered(out, 25, 65) * 0.6);
  });
  it('picks up the color it goes over, only as much as it mixes', () => {
    const red = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < red.length; i += 4) { red[i] = 220; red[i + 3] = 255; }
    const mean = (o: Uint8ClampedArray) => { let n = 0; for (let y = 30; y < 50; y++) n += pixel(o, 150, y)[0]!; return n / 20; };
    expect(mean(run({ ...OIL, mix: 0.6 }, red).out)).toBeGreaterThan(mean(run({ ...OIL, mix: 0 }, red).out) + 25);
  });
  it('gathers a wash at its edge, and never doubles within one stroke', () => {
    const wash: MediaSettings = { medium: 'wash', flow: 1, bristles: 0, mix: 0, body: 0, paper: 0 };
    const { out } = run(wash);
    let edge = 0, middle = 0;
    for (let x = 60; x < 160; x++) { let top = 0; for (let y = 18; y < 30; y++) top = Math.max(top, pixel(out, x, y)[3]!); edge += top; middle += pixel(out, x, 40)[3]!; }
    expect(edge).toBeGreaterThan(middle * 1.3);
    const twice = new MediaStroke({ x: 0, y: 0, w: W, h: H }, wash, BLUE, null, 5);
    for (const way of [1, -1]) for (let x = 20; x <= 200; x += 6) twice.to({ x: way > 0 ? x : 220 - x, y: 40, width: 40 });
    expect(Math.abs(pixel(twice.out, 100, 40)[3]! - pixel(out, 100, 40)[3]!)).toBeLessThanOrEqual(1);
  });
  it('leaves the hollows of the paper bare under charcoal, more of them when pressed lightly', () => {
    const coal: MediaSettings = { medium: 'dry', flow: 0.7, bristles: 0, mix: 0, body: 0, paper: 0.9 };
    const at = (pressure: number) => { const s = new MediaStroke({ x: 0, y: 0, w: W, h: H }, coal, BLUE, null, 5); for (let x = 20; x <= 200; x += 6) s.to({ x, y: 40, width: 40, pressure }); return covered(s.out); };
    expect(at(0.4)).toBeLessThan(at(1) * 0.8);
    expect(covered(run({ ...coal, paper: 0 }).out)).toBeGreaterThan(covered(run(coal).out));
  });
  it('marks the canvas at a touch, and starts again when cleared', () => {
    const s = new MediaStroke({ x: 0, y: 0, w: W, h: H }, OIL, BLUE);
    s.to({ x: 100, y: 40, width: 40 });
    expect(covered(s.out)).toBe(0);
    expect(s.end()).not.toBeNull();
    expect(covered(s.out)).toBeGreaterThan(20);
    s.clear();
    expect(covered(s.out)).toBe(0);
  });
  it('lays a stroke over see-through and painted pixels as a layer does', () => {
    const layer = new Uint8ClampedArray([0, 0, 0, 0, 200, 0, 0, 255]);
    layOver(layer, 2, { window: { x: 0, y: 0, w: 2, h: 1 }, out: new Uint8ClampedArray([0, 0, 200, 128, 0, 0, 200, 128]) });
    expect([...layer.subarray(0, 4)]).toEqual([0, 0, 200, 128]);
    expect(layer[4]).toBeCloseTo(100, -1); expect(layer[6]).toBeCloseTo(100, -1); expect(layer[7]).toBe(255);
  });
});

describe('spreading evenly', () => {
  it('puts numbers in order as sorting them does, negative and equal ones too', () => {
    const random = seeded(4), v = Float32Array.from({ length: 3000 }, (_, i) => (i % 7 === 0 ? 0 : i % 11 === 0 ? -0.25 : (random() - 0.5) * 10 ** Math.floor(random() * 6 - 3)));
    const order = [...v.keys()].sort((a, b) => v[a]! - v[b]!), want = new Float32Array(v.length);
    order.forEach((at, i) => { want[at] = i / (v.length - 1); });
    expect(even(v)).toEqual(want);
  });
});
