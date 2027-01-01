import { describe, expect, it } from 'vitest';
import { blankAdjustment } from './photo-edit';
import { cutFor, gridShare, lightOf, partBox } from './photo-parts';

const area = (over: Partial<ReturnType<typeof blankAdjustment>['area']>) => ({ ...blankAdjustment('a').area, ...over });
const top = { w: 4, h: 4, data: Uint8Array.from([255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0]) };

describe('the parts of a photo', () => {
  it('knows how much of the photo a found part covers, and where it is', () => {
    expect(gridShare(top)).toBe(0.5);
    const box = partBox(area({ kind: 'sky', grid: top }))!;
    expect(box).toMatchObject({ x: 0, y: 0, w: 1 });
    expect(box.h).toBeCloseTo(0.5, 1);
    expect(partBox(area({ kind: 'sky', grid: top, invert: true }))!.y).toBeCloseTo(0.5, 1);
  });
  it('has no box for the whole photo, or a part nothing was painted or found in', () => {
    expect(partBox(area({ kind: 'all' }))).toBeNull();
    expect(partBox(area({ kind: 'brush' }))).toBeNull();
    expect(partBox(area({ kind: 'subject', grid: null }))).toBeNull();
  });
  it('follows an ellipse and a line', () => {
    const e = partBox(area({ kind: 'ellipse', cx: 0.25, cy: 0.5, rx: 0.1, ry: 0.2, soft: 0 }))!;
    expect(e.x).toBeCloseTo(0.15, 1);
    expect(e.w).toBeCloseTo(0.2, 1);
    expect(partBox(area({ kind: 'below', at: 0.75, soft: 0 }))!.y).toBeCloseTo(0.75, 1);
  });
  it('cuts a piece the tile’s shape, inside the photo and never a sliver', () => {
    for (const box of [null, { x: 0, y: 0, w: 1, h: 0.4 }, { x: 0.98, y: 0.98, w: 0.02, h: 0.02 }]) {
      const cut = cutFor(box, 320, 180, 1.4);
      expect(cut.w / cut.h).toBeCloseTo(1.4, 5);
      expect(cut.x).toBeGreaterThanOrEqual(0);
      expect(cut.y).toBeGreaterThanOrEqual(0);
      expect(cut.x + cut.w).toBeLessThanOrEqual(320.001);
      expect(cut.y + cut.h).toBeLessThanOrEqual(180.001);
      expect(cut.h).toBeGreaterThan(30);
    }
  });
  it('tells a dark strip from a light one', () => {
    expect(lightOf(Uint8ClampedArray.from([255, 255, 255, 255]))).toBeCloseTo(255);
    expect(lightOf(Uint8ClampedArray.from([10, 10, 10, 255, 30, 30, 30, 255]))).toBeCloseTo(20);
  });
});
