import { describe, expect, it } from 'vitest';
import { boxBlur, cutOut, dropFlecks, followEdges, stretch, subjectBox } from './photo-lift';

const W = 60, H = 40;
/** A red square on gray, from (20, 10) to (40, 30). */
const inside = (x: number, y: number) => x >= 20 && x < 40 && y >= 10 && y < 30;
const picture = () => {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set(inside(x, y) ? [200, 30, 30, 255] : [120, 120, 120, 255], (y * W + x) * 4);
  return px;
};
const maskOf = (at: (x: number, y: number) => number) => Float32Array.from({ length: W * H }, (_, i) => at(i % W, Math.floor(i / W)));
const at = (m: Float32Array, x: number, y: number) => m[y * W + x]!;

describe('lifting the subject out of a photo', () => {
  it('blurs evenly, edges included', () => {
    expect([...boxBlur(new Float32Array(9).fill(2), 3, 3, 1)]).toEqual(new Array(9).fill(2));
    expect(boxBlur(Float32Array.from([0, 0, 9, 0, 0]), 5, 1, 1)[1]).toBeCloseTo(3);
    // A square wider than the picture is the whole picture's average.
    expect(boxBlur(Float32Array.from([1, 2, 3]), 3, 1, 9)[0]).toBeCloseTo(2);
  });

  it('makes a soft outline follow the edge in the picture', () => {
    const soft = boxBlur(maskOf((x, y) => (inside(x, y) ? 1 : 0)), W, H, 2);
    expect(at(soft, 18, 20)).toBeGreaterThan(0.1);
    const firm = followEdges(picture(), soft, W, H);
    expect(at(firm, 18, 20)).toBeLessThan(0.05);
    expect(at(firm, 21, 20)).toBeGreaterThan(0.9);
    expect(subjectBox(firm, W, H)).toMatchObject({ x: expect.closeTo(20, -0.5) as number, y: expect.closeTo(10, -0.5) as number });
  });

  it('keeps the subject and pieces near its size, and drops flecks', () => {
    const m = dropFlecks(maskOf((x, y) => (inside(x, y) || (x > 50 && x < 57 && y > 10 && y < 25) || (x === 3 && y === 3) ? 1 : 0)), W, H);
    expect(at(m, 30, 20)).toBe(1);
    expect(at(m, 53, 20)).toBe(1);
    expect(at(m, 3, 3)).toBe(0);
  });

  it('finds no subject in nothing, nor in all of the picture', () => {
    expect(subjectBox(maskOf(() => 0), W, H)).toBeNull();
    expect(subjectBox(maskOf(() => 1), W, H)).toBeNull();
    expect(subjectBox(maskOf((x, y) => (inside(x, y) ? 1 : 0)), W, H)).toEqual({ x: 20, y: 10, w: 20, h: 20 });
  });

  it('cuts it out with no rim of the old background', () => {
    const px = picture();
    const m = maskOf((x, y) => (inside(x, y) ? 1 : x === 19 && y >= 10 && y < 30 ? 0.5 : 0));
    cutOut(px, m, W, H);
    const edge = (20 * W + 19) * 4;
    expect(px[(20 * W + 30) * 4 + 3]).toBe(255);
    expect(px[3]).toBe(0);
    expect(px[edge + 3]).toBe(128);
    // Halfway to the red just inside, rather than the gray that was there.
    expect(px[edge]).toBe(160);
    expect(px[edge + 1]).toBe(75);
  });

  it('reads a mask at another size', () => {
    const big = stretch(Float32Array.from([0, 1]), 2, 1, 8, 2);
    expect(big[0]).toBe(0);
    expect(big[7]).toBe(1);
    expect(big[4]).toBeGreaterThan(big[3]!);
  });
});
