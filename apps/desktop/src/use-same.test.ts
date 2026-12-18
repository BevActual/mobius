import { describe, expect, it } from 'vitest';
import { sameRows } from './use-same';

const key = (r: { id: string; n: number }) => [r.id, r.n];

describe('sameRows', () => {
  it('reads rows with the same keys as the same list, even as new objects', () => {
    expect(sameRows([{ id: 'a', n: 1 }], [{ id: 'a', n: 1 }], key)).toBe(true);
    expect(sameRows(undefined, undefined, key)).toBe(true);
  });
  it('sees a changed, added or missing row', () => {
    expect(sameRows([{ id: 'a', n: 1 }], [{ id: 'a', n: 2 }], key)).toBe(false);
    expect(sameRows([{ id: 'a', n: 1 }], [{ id: 'a', n: 1 }, { id: 'b', n: 1 }], key)).toBe(false);
    expect(sameRows(undefined, [], key)).toBe(false);
  });
});
