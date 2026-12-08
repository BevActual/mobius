import { describe, expect, it } from 'vitest';
import { afterInsert, afterRemove, freedom, readConstraints, solve, type Constraint, type Pt } from './cad-sketch';

const square: Pt[] = [[0, 0], [10, 1], [11, 9], [-1, 10]];
const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;

describe('CAD sketch rules', () => {
  it('squares a rough quadrilateral up with horizontal, vertical and length rules', () => {
    const rules: Constraint[] = [
      { kind: 'fix', point: 0, at: [0, 0] },
      { kind: 'horizontal', edge: 0 }, { kind: 'vertical', edge: 1 }, { kind: 'horizontal', edge: 2 }, { kind: 'vertical', edge: 3 },
      { kind: 'length', edge: 0, value: 20 }, { kind: 'length', edge: 1, value: 12 },
    ];
    const s = solve(square, rules);
    expect(s.broken).toEqual([]);
    expect(s.points.map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4])).toEqual([[0, 0], [20, 0], [20, 12], [0, 12]]);
    // Two lengths, four directions and a fixed point hold all eight numbers but one: the last vertical/horizontal pair
    // repeats what the others say, so it is fully defined.
    expect(s.free).toBe(0);
  });

  it('counts what is still free, and moves as little as it can', () => {
    expect(freedom(square, [])).toBe(8);
    const s = solve(square, [{ kind: 'horizontal', edge: 0 }]);
    expect(s.free).toBe(7);
    // Only the first edge's two points move, and only in y, to meet in the middle.
    expect(near(s.points[0]![1], 0.5) && near(s.points[1]![1], 0.5)).toBe(true);
    expect(s.points[2]).toEqual([11, 9]);
  });

  it('follows a dragged point where the rules let it', () => {
    const rules: Constraint[] = [{ kind: 'fix', point: 0, at: [0, 0] }, { kind: 'length', edge: 0, value: 10 }];
    const s = solve([[0, 0], [10, 0], [5, 8]], rules, { point: 1, to: [0, 30] });
    expect(near(s.points[1]![0], 0) && near(s.points[1]![1], 10)).toBe(true);
    expect(s.points[0]).toEqual([0, 0]);
  });

  it('keeps equal, parallel and right-angled edges', () => {
    const s = solve(square, [{ kind: 'equal', edges: [0, 1] }, { kind: 'parallel', edges: [0, 2] }, { kind: 'perpendicular', edges: [0, 1] }]);
    expect(s.broken).toEqual([]);
    const d = (e: number) => { const a = s.points[e]!, b = s.points[(e + 1) % 4]!; return [b[0] - a[0], b[1] - a[1]] as Pt; };
    expect(near(Math.hypot(...d(0)), Math.hypot(...d(1)))).toBe(true);
    expect(near(d(0)[0] * d(2)[1] - d(0)[1] * d(2)[0], 0)).toBe(true);
    expect(near(d(0)[0] * d(1)[0] + d(0)[1] * d(1)[1], 0)).toBe(true);
  });

  it('says which rules disagree', () => {
    const s = solve(square, [{ kind: 'horizontal', edge: 0 }, { kind: 'vertical', edge: 0 }, { kind: 'length', edge: 0, value: 5 }]);
    expect(s.broken.length).toBeGreaterThan(0);
  });

  it('renumbers rules as points go in and out, dropping the ones on a split or joined edge', () => {
    const rules: Constraint[] = [{ kind: 'length', edge: 0, value: 5 }, { kind: 'vertical', edge: 2 }, { kind: 'fix', point: 3, at: [1, 1] }, { kind: 'parallel', edges: [1, 3] }];
    expect(afterInsert(rules, 0)).toEqual([{ kind: 'vertical', edge: 3 }, { kind: 'fix', point: 4, at: [1, 1] }, { kind: 'parallel', edges: [2, 4] }]);
    expect(afterRemove(rules, 2, 4)).toEqual([{ kind: 'length', edge: 0, value: 5 }, { kind: 'fix', point: 2, at: [1, 1] }]);
  });

  it('reads rules from a file and leaves out what does not fit', () => {
    expect(readConstraints([{ kind: 'length', edge: 1, value: 4 }, { kind: 'length', edge: 9, value: 4 }, { kind: 'equal', edges: [1, 1] }, { kind: 'teapot' }, { kind: 'fix', point: 0, at: [1, 2] }], 4))
      .toEqual([{ kind: 'length', edge: 1, value: 4 }, { kind: 'fix', point: 0, at: [1, 2] }]);
  });
});
