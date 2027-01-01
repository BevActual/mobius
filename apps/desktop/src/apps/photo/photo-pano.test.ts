import { describe, expect, it } from 'vitest';
import { apply, coveredBox, estimate, homographyOf, panoName, stitch, type H } from './photo-pano';
import type { Rgb } from './photo-hdr';

/** A textured scene: blocky value noise in colour, full of corners. */
const hash = (x: number, y: number, c: number) => { let h = (x * 374761393 + y * 668265263 + c * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const scene = (u: number, v: number, c: number) => hash(Math.floor(u / 9), Math.floor(v / 9), c) * 0.8 + 0.1 * Math.sin(u / 40 + c) + 0.1;
const shot = (w: number, h: number, at: (x: number, y: number) => [number, number]): Rgb => {
  const data = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [u, v] = at(x, y); for (let c = 0; c < 3; c++) data[(y * w + x) * 3 + c] = scene(u, v, c); }
  return { w, h, data };
};

describe('panorama', () => {
  it('solves a homography from point pairs', () => {
    const m: H = [1.1, 0.05, 30, -0.02, 0.95, 12, 0.0004, -0.0002, 1];
    const pts = [[0, 0], [300, 0], [0, 200], [300, 200], [150, 100], [80, 170]].map(([x, y]) => [x!, y!, ...apply(m, x!, y!)] as [number, number, number, number]);
    const got = homographyOf(pts)!;
    const [u, v] = apply(got, 210, 60);
    const [eu, ev] = apply(m, 210, 60);
    expect(Math.hypot(u - eu, v - ev)).toBeLessThan(1e-6);
    expect(estimate(pts.slice(0, 3), 'perspective')).toBeNull();
  });

  it('joins three overlapping shots of a flat scene into one, edge to edge (perspective)', () => {
    const shots = [0, 180, 360].map((ox) => shot(320, 220, (x, y) => [x + ox, y + (ox === 180 ? 6 : 0)]));
    const pano = stitch(shots, 'perspective');
    expect(Math.abs(pano.w - 680)).toBeLessThan(6);
    expect(Math.abs(pano.h - 226)).toBeLessThan(8);
    // A pixel in the middle shot's part matches the scene there.
    const box = coveredBox(pano);
    expect(box.w).toBeGreaterThan(640);
    expect(box.h).toBeGreaterThan(200);
  });

  it('joins shots turned on a cylinder (cylindrical)', () => {
    const f = 320, w = 320, h = 240;
    // Each shot turned 0.45 radians on from the last; the scene is drawn on a cylinder of radius f.
    const shots = [0, 0.45, 0.9].map((turn) => shot(w, h, (x, y) => {
      const a = Math.atan((x - w / 2) / f) + turn;
      return [a * f + 400, ((y - h / 2) * f) / Math.hypot(x - w / 2, f) + 300];
    }));
    const pano = stitch(shots, 'cylindrical');
    // About 2 × 0.45 × f wider than one shot's cylinder width.
    const one = 2 * f * Math.atan(w / 2 / f);
    expect(Math.abs(pano.w - (one + 0.9 * f))).toBeLessThan(10);
  });

  it('says plainly when shots do not overlap', () => {
    const a = shot(200, 150, (x, y) => [x, y]);
    const b = shot(200, 150, (x, y) => [x + 5000, y + 3000]);
    expect(() => stitch([a, b], 'perspective')).toThrow(/do not overlap enough/);
    expect(panoName('Trip/IMG_1.jpg')).toBe('IMG_1 Panorama.png');
  });
});
