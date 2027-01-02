import { describe, expect, it } from 'vitest';
import { arrowOutline, evened, shapeReach } from './paint-shape';

describe('shapes dragged out on the picture', () => {
  it('an arrow ends exactly where the drag does, and its head is wider than its shaft', () => {
    const p = arrowOutline({ x: 10, y: 50 }, { x: 110, y: 50 }, 6);
    expect(p[3]).toEqual({ x: 110, y: 50 });
    expect(p[0]!.x).toBeCloseTo(10);
    expect(Math.abs(p[2]!.y - p[4]!.y)).toBeGreaterThan(Math.abs(p[1]!.y - p[5]!.y));
  });
  it('a short arrow with a wide brush stays within its length, and nothing reaches past what is counted', () => {
    for (const length of [1, 5, 40, 400]) for (const width of [1, 12, 200]) {
      const p = arrowOutline({ x: 0, y: 0 }, { x: length, y: 0 }, width);
      for (const q of p) { expect(q.x).toBeGreaterThanOrEqual(-1e-9); expect(Math.abs(q.y)).toBeLessThanOrEqual(shapeReach(width)); }
    }
  });
  it('with Shift a box is square whichever way it is dragged, and an arrow keeps to 15° steps', () => {
    expect(evened('box', { x: 100, y: 100 }, { x: 60, y: 110 })).toEqual({ x: 60, y: 140 });
    const level = evened('arrow', { x: 0, y: 0 }, { x: 100, y: 6 });
    expect(level.y).toBeCloseTo(0);
  });
});
