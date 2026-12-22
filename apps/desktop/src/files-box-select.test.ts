import { describe, expect, it } from 'vitest';
import { boxOf, rowsIn } from './files-box-select';

const row = (path: string, top: number) => ({ path, rect: { left: 0, top, right: 400, bottom: top + 32 } });
const rows = [row('a', 0), row('b', 32), row('c', 64)];

describe('a box over the list of files', () => {
  it('is the same box whichever corner it starts from', () => {
    expect(boxOf({ x: 90, y: 70 }, { x: 10, y: 20 })).toEqual(boxOf({ x: 10, y: 20 }, { x: 90, y: 70 }));
  });
  it('picks each row it touches, in the order shown', () => {
    expect(rowsIn(boxOf({ x: 300, y: 80 }, { x: 200, y: 40 }), rows)).toEqual(['b', 'c']);
  });
  it('leaves rows it only reaches the edge of, or misses to the side', () => {
    expect(rowsIn(boxOf({ x: 300, y: 64 }, { x: 200, y: 90 }), rows)).toEqual(['c']);
    expect(rowsIn(boxOf({ x: 500, y: 0 }, { x: 450, y: 90 }), rows)).toEqual([]);
  });
});
