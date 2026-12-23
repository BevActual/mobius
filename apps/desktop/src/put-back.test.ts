import { describe, expect, it } from 'vitest';
import { cellsBack, listBack, stillChanged } from './put-back';

const before = [['Item', 'Cost'], ['Hotel', '1200'], ['Total', '=SUM(B2:B2)']];
const after = [['Item', 'Cost', 'Each'], ['Hotel', '1300', '650'], ['Total', '=SUM(B2:B2)']];
const put = (now: string[][], cells: { row: number; col: number; text: string }[] | null) => {
  const out = now.map((r) => [...r]);
  for (const { row, col, text } of cells!) out[row]![col] = text;
  return out.map((r) => { while (r.at(-1) === '') r.pop(); return r; });
};

describe('taking Mobius\'s change out of a sheet', () => {
  it('puts its cells back and keeps cells typed since, in the same row and past the end', () => {
    const now = [['Item', 'Cost', 'Each'], ['Hotel Lisboa', '1300', '650'], ['Total', '=SUM(B2:B2)'], ['Note', 'paid']];
    expect(put(now, cellsBack(before, after, now))).toEqual([['Item', 'Cost'], ['Hotel Lisboa', '1200'], ['Total', '=SUM(B2:B2)'], ['Note', 'paid']]);
  });
  it('keeps what was typed over one of its cells', () => {
    const now = [['Item', 'Cost', 'Each'], ['Hotel', '1250', '650'], ['Total', '=SUM(B2:B2)']];
    expect(put(now, cellsBack(before, after, now))[1]).toEqual(['Hotel', '1250']);
    expect(stillChanged(before, after, now)).not.toContainEqual(expect.objectContaining({ row: 1, col: 1 }));
  });
  it('does not guess once rows or columns have moved', () => {
    expect(cellsBack(before, after, [after[0]!, ['Flights', '800'], after[1]!, ['Total', '=SUM(B2:B3)']]), 'a row put in').toBeNull();
    expect(cellsBack(before, after, [after[0]!, after[2]!, after[1]!]), 'sorted').toBeNull();
    expect(cellsBack(before, after, after.map((r) => ['', ...r])), 'a column put in').toBeNull();
    expect(cellsBack(before, after, [after[0]!, after[2]!]), 'a row taken out').toBeNull();
  });
});

describe('taking Mobius\'s change out of a deck', () => {
  const back = (b: string, a: string, n: string) => { const got = listBack([...b], [...a], [...n], (s) => s); return [got.items.join(''), got.stays]; };
  it('takes out what it added and puts back what it changed or took out', () => {
    expect(back('abc', 'abXc', 'aBXc')).toEqual(['aBc', 0]);
    expect(back('abc', 'aXc', 'aXcd')).toEqual(['abcd', 0]);
    expect(back('abc', 'ac', 'aCd')).toEqual(['abCd', 0]);
    expect(back('abcd', 'XYcd', 'XYcD')).toEqual(['abcD', 0]);
    expect(back('abc', 'abXY', 'ZabXY')).toEqual(['Zabc', 0]);
  });
  it('leaves a slide of its own that was edited since, and says so', () => {
    expect(back('ab', 'abXY', 'abxY')).toEqual(['abx', 1]);
    expect(back('abc', 'aXc', 'axc')).toEqual(['axc', 1]);
  });
  it('is the deck before the turn when nothing was edited since', () => {
    for (const [b, a] of [['abc', 'cab'], ['abc', ''], ['', 'abc'], ['abcd', 'aXYZd'], ['abc', 'c']] as const) expect(back(b, a, a)).toEqual([b, 0]);
  });
});
