import { describe, expect, it } from 'vitest';
import { springAt } from '../../common/basics/spring';

describe('the spring things on the Desk move on', () => {
  it('starts where the thing is, at the speed it has, and comes to rest at its place without passing it', () => {
    expect(springAt(300, -40, 0)).toEqual({ x: 300, v: -40 });
    const way = Array.from({ length: 53 }, (_, i) => springAt(300, 0, i / 100).x);
    expect(way.every((x, i) => x > 0 && (i === 0 || x < way[i - 1]!))).toBe(true);
    expect(way.at(-1)).toBeLessThan(1);
  });
  it('goes on from any moment as if nothing had been asked', () => {
    const half = springAt(300, 0, 0.1), on = springAt(half.x, half.v, 0.15), whole = springAt(300, 0, 0.25);
    expect(on.x).toBeCloseTo(whole.x, 6);
    expect(on.v).toBeCloseTo(whole.v, 6);
  });
});
