import { describe, expect, it } from 'vitest';
import { symmetric, symmetryGuides } from './paint-symmetry';

const d = { x: 10, y: 20, width: 4, pressure: 1 };
const at = (ds: { x: number; y: number }[]) => ds.map((p) => [Math.round(p.x), Math.round(p.y)]);

describe('symmetry', () => {
  it('mirrors a dab across the centre lines', () => {
    expect(at(symmetric([d], 'off', 100, 60))).toEqual([[10, 20]]);
    expect(at(symmetric([d], 'mirror', 100, 60))).toEqual([[10, 20], [90, 20]]);
    expect(at(symmetric([d], 'flip', 100, 60))).toEqual([[10, 20], [10, 40]]);
    expect(at(symmetric([d], 'quad', 100, 60))).toEqual([[10, 20], [90, 20], [10, 40], [90, 40]]);
  });

  it('turns a dab round the centre, keeping its width', () => {
    const r = symmetric([{ ...d, x: 50, y: 10 }], 'radial8', 100, 100);
    expect(r).toHaveLength(8);
    expect(at(r)[2]).toEqual([90, 50]);
    expect(at(r)[4]).toEqual([50, 90]);
    expect(r.every((p) => p.width === 4)).toBe(true);
  });

  it('shows a guide for each line of symmetry', () => {
    expect(symmetryGuides('off', 100, 60)).toEqual([]);
    expect(symmetryGuides('quad', 100, 60)).toEqual([[50, 0, 50, 60], [0, 30, 100, 30]]);
    expect(symmetryGuides('radial6', 100, 60)).toHaveLength(6);
  });
});
