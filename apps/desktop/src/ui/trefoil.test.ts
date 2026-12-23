import { describe, expect, it } from 'vitest';
import { BAND, knotAt } from './trefoil';

const loop = Array.from({ length: 240 }, (_, i) => knotAt(i / 240));

describe('the mark as a loop', () => {
  it('stays inside the unit box with its band, and closes without a seam', () => {
    for (const p of loop) expect(Math.max(Math.abs(p.x), Math.abs(p.y)) + BAND / 2).toBeLessThan(1.01);
    loop.forEach((p, i) => { const q = loop[(i + 1) % 240]!; expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(0.05); });
  });

  it('passes over and under itself three times', () => {
    const signs = loop.map((p) => p.z > 0);
    expect(signs.filter((s, i) => s !== signs[(i + 1) % 240]).length).toBe(6);
  });
});
