import { describe, expect, it } from 'vitest';
import { lineUp, type Box } from './scene-lineup';

const box = (x: number, y: number, z: number, half = 1): Box => ({ min: [x - half, y - half, z - half], max: [x + half, y + half, z + half] });
const shelf = { ...box(5, 0, 1), name: 'Shelf' };

describe('lining up what is moved', () => {
  it('puts sides against sides, and middles in line, when nearly there', () => {
    const got = lineUp({ own: box(0, 3, 1), others: [shelf] }, [2.95, -3.04, 0], [0, 1], 0.1);
    expect(got.d).toEqual([3, -3, 0]);
    expect(got.lines.map((l) => [l.axis, l.name])).toEqual([[0, 'Shelf'], [1, 'Shelf']]);
    expect(got.lines[0]!.from[0]).toBe(4);
    expect(got.lines[0]!.to[0]).toBe(4);
  });

  it('leaves a move alone that is not near anything, and the axes that are not moved', () => {
    expect(lineUp({ own: box(0, 0, 1), others: [shelf] }, [1.5, 0.5, 0], [0, 1], 0.1)).toEqual({ d: [1.5, 0.5, 0], lines: [] });
    expect(lineUp({ own: box(0, 0.05, 1), others: [shelf] }, [2.95, 0, 0], [0], 0.1).d).toEqual([3, 0, 0]);
  });

  it('stands on the floor or on top of another, with no line for the floor', () => {
    expect(lineUp({ own: box(0, 0, 3), others: [] }, [0, 0, -1.96], [2], 0.1)).toEqual({ d: [0, 0, -2], lines: [] });
    expect(lineUp({ own: box(5, 0, 4), others: [shelf] }, [0, 0, -0.95], [2], 0.1).d).toEqual([0, 0, -1]);
  });

  it('looks at the nearest things only', () => {
    const far = Array.from({ length: 40 }, (_, i) => ({ ...box(100 + i, 50 + i * 0.013, 1), name: `Far ${i}` }));
    expect(lineUp({ own: box(0, 0, 1), others: [...far, shelf] }, [2.95, 0, 0], [0], 0.1).lines[0]!.name).toBe('Shelf');
  });
});
