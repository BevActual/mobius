import { describe, expect, it } from 'vitest';
import { readStyle, strokeOffsets } from './paint-style';

describe('layer styles', () => {
  it('reads a style from a file, each part checked', () => {
    expect(readStyle('{"shadow":{"distance":8,"blur":500,"opacity":"x"}}')).toEqual({ shadow: { distance: 8, blur: 200, opacity: 45 } });
    expect(readStyle({ stroke: { size: 4, color: 'red' } })).toEqual({ stroke: { size: 4, color: '#000000' } });
    expect(readStyle('{}')).toBeNull();
    expect(readStyle('nonsense')).toBeNull();
  });

  it('rings the outline out to its size, all the way round', () => {
    const o = strokeOffsets(6);
    expect(Math.max(...o.map(([x, y]) => Math.hypot(x, y)))).toBeCloseTo(6);
    expect(o.some(([x]) => x < -5.9)).toBe(true);
    expect(o.some(([, y]) => y > 5.9)).toBe(true);
    expect(o.length).toBeLessThanOrEqual(48 * 3);
  });
});
