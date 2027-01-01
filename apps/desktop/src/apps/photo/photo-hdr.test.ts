import { describe, expect, it } from 'vitest';
import { alignShift, bracketAround, fromRgba, fuse, hdrName, mergeHdr, shifted, toRgba, type Rgb } from './photo-hdr';

/** A picture from a function of (x, y) giving one grey level. */
function picture(w: number, h: number, f: (x: number, y: number) => number): Rgb {
  const data = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.fill(f(x, y), (y * w + x) * 3, (y * w + x) * 3 + 3);
  return { w, h, data };
}
const at = (p: Rgb, x: number, y: number) => p.data[(y * p.w + x) * 3]!;

describe('merge to HDR', () => {
  it('fusing one scene shot the same way twice gives it back', () => {
    const p = picture(64, 48, (x, y) => 0.45 + 0.3 * Math.sin(x / 5) * Math.cos(y / 7));
    const out = fuse([p, p]);
    let worst = 0;
    for (let i = 0; i < p.data.length; i++) worst = Math.max(worst, Math.abs(out.data[i]! - p.data[i]!));
    expect(worst).toBeLessThan(1e-4);
  });

  it('keeps the well-exposed part of each shot: shadows from the bright one, highlights from the dark one', () => {
    // A scene whose left is dark and right is bright, with fine texture; the short exposure loses the left to black,
    // the long one blows the right out to white.
    const tex = (x: number, y: number) => 0.06 * Math.sin(x * 1.3 + y * 0.7);
    const short = picture(80, 40, (x, y) => (x < 40 ? 0.02 : 0.5 + tex(x, y)));
    const long = picture(80, 40, (x, y) => (x < 40 ? 0.5 + tex(x, y) : 0.98));
    const out = fuse([short, long]);
    // Each side comes from the shot that saw it: mid-grey with its texture, not black or white.
    expect(at(out, 10, 20)).toBeGreaterThan(0.35);
    expect(at(out, 70, 20)).toBeLessThan(0.65);
    expect(Math.abs(at(out, 10, 20) - (0.5 + tex(10, 20)))).toBeLessThan(0.12);
    expect(Math.abs(at(out, 70, 20) - (0.5 + tex(70, 20)))).toBeLessThan(0.12);
  });

  it('lines up a shot moved by hand, whatever its exposure', () => {
    const scene = (x: number, y: number) => (Math.sin(x / 6) * Math.cos(y / 9) > 0.1 ? 0.7 : 0.2) + 0.1 * Math.sin((x + y) / 3);
    const base = picture(160, 120, scene);
    // The same scene darker, and moved 7 right and 3 up.
    const moved = picture(160, 120, (x, y) => 0.5 * scene(x - 7, y + 3));
    expect(alignShift(base, moved)).toEqual({ dx: -7, dy: 3 });
    const back = shifted(moved, -7, 3);
    expect(at(back, 80, 60)).toBeCloseTo(0.5 * scene(80, 60), 5);
    const { shifts } = mergeHdr([base, moved]);
    expect(shifts).toEqual([{ dx: 0, dy: 0 }, { dx: -7, dy: 3 }]);
  });

  it('goes to and from image bytes', () => {
    const p = fromRgba(new Uint8ClampedArray([255, 0, 51, 255, 0, 255, 0, 128]), 2, 1);
    expect(Array.from(p.data).map((v) => Math.round(v * 255))).toEqual([255, 0, 51, 0, 255, 0]);
    expect(Array.from(toRgba(p))).toEqual([255, 0, 51, 255, 0, 255, 0, 255]);
  });

  it('picks the bracket around a photo by when the shots were taken', () => {
    const list = [
      { path: 'a/1.jpg', taken: '2025-07-14T18:00:00' },
      { path: 'a/2.jpg', taken: '2025-07-14T18:22:05' },
      { path: 'a/3.jpg', taken: '2025-07-14T18:22:06' },
      { path: 'a/4.jpg', taken: '2025-07-14T18:22:08' },
      { path: 'a/5.jpg', taken: '2025-07-14T18:30:00' },
    ];
    expect(bracketAround(list, 2).map((p) => p.path)).toEqual(['a/2.jpg', 'a/3.jpg', 'a/4.jpg']);
    // Alone in time, or with no times: it and the two after it.
    expect(bracketAround(list, 0).map((p) => p.path)).toEqual(['a/1.jpg', 'a/2.jpg', 'a/3.jpg']);
    expect(bracketAround([{ path: 'x' }, { path: 'y' }], 0).map((p) => p.path)).toEqual(['x', 'y']);
    expect(hdrName('Lisbon/harbour.jpg')).toBe('harbour HDR.png');
    expect(hdrName('Lisbon/harbour.jpg~2')).toBe('harbour HDR.png');
  });
});
