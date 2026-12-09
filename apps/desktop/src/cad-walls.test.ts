import { describe, expect, it } from 'vitest';
import { thinWalls } from './cad-walls';

/** A closed box's triangles, wound outward (or inward, for the inside of a hollow), corner at `at`. */
function box(w: number, d: number, h: number, at = [0, 0, 0], inward = false): { positions: number[]; triangles: number[] } {
  const c = (i: number) => [at[0]! + (i & 1 ? w : 0), at[1]! + (i & 2 ? d : 0), at[2]! + (i & 4 ? h : 0)];
  const faces = [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]];
  const positions = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(c);
  return { positions, triangles: faces.flatMap((f) => (inward ? [f[0]!, f[2]!, f[1]!] : f)) };
}
function mesh(parts: { positions: number[]; triangles: number[] }[]) {
  const positions: number[] = [], triangles: number[] = [];
  for (const p of parts) { const base = positions.length / 3; positions.push(...p.positions); triangles.push(...p.triangles.map((i) => i + base)); }
  const xs = [0, 1, 2].map((k) => positions.filter((_, i) => i % 3 === k));
  return { positions: new Float32Array(positions), triangles: new Uint32Array(triangles), min: xs.map((v) => Math.min(...v)) as [number, number, number], max: xs.map((v) => Math.max(...v)) as [number, number, number] };
}

describe('thin walls', () => {
  it('finds nothing thin in a solid block', () => {
    expect(thinWalls(mesh([box(20, 20, 5)]))).toEqual({ thinArea: 0, thinnest: null });
  });

  it('finds a half-millimetre plate thin across both its faces', () => {
    const got = thinWalls(mesh([box(20, 20, 0.5)]));
    expect(got.thinnest).toBeCloseTo(0.5, 6);
    // Top and bottom (400 mm² each) at least; the narrow sides are 0.5 mm tall and 20 apart, so they are not.
    expect(got.thinArea).toBeGreaterThanOrEqual(800 - 1e-6);
    expect(got.thinArea).toBeLessThan(800 + 20 + 1e-6);
  });

  it('finds the thin side of a hollow box, not its thick floor', () => {
    // 20 × 20 × 20 outside; inside 19.4 wide (0.3 mm walls on x), 18 deep (1 mm on y), from z 2 to 20.5 (open top beyond).
    const got = thinWalls(mesh([box(20, 20, 20), box(19.4, 18, 17, [0.3, 1, 2], true)]));
    expect(got.thinnest).toBeCloseTo(0.3, 5);
    // The two thin walls, inside and out: about 4 × 20 × 17 mm² of their faces lie on 0.3 mm of wall.
    expect(got.thinArea).toBeGreaterThan(4 * 17 * 18 * 0.9);
    expect(got.thinArea).toBeLessThan(4 * 20 * 20);
  });
});
