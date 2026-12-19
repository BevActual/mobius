import { describe, expect, it } from 'vitest';
import { moveRows, segmentOf, segmentStart, sliceTokens, wrapBreaks, type RowLayout } from './code-wrap';
import { cursor, type DocState } from './code-doc';

describe('wrapBreaks', () => {
  it('leaves a line that fits alone', () => {
    expect(wrapBreaks('const a = 1;', 40)).toEqual([]);
    expect(wrapBreaks('', 10)).toEqual([]);
  });
  it('breaks after a space or punctuation, so a word is not cut', () => {
    const line = 'alpha beta gamma delta';
    const at = wrapBreaks(line, 12);
    expect(at).toEqual([11]);
    expect(line.slice(0, at[0])).toBe('alpha beta ');
    expect(line.slice(at[0])).toBe('gamma delta');
  });
  it('cuts a word longer than the view at the edge', () => {
    expect(wrapBreaks('abcdefghij', 4)).toEqual([4, 8]);
  });
  it('makes as many rows as it needs, none wider than the view', () => {
    const line = 'call(one, two, three, four, five, six, seven, eight, nine, ten)';
    const at = wrapBreaks(line, 16);
    const rows = [0, ...at].map((a, i) => line.slice(a, at[i] ?? line.length));
    expect(rows.join('')).toBe(line);
    for (const r of rows) expect(r.length).toBeLessThanOrEqual(16);
    expect(rows.length).toBeGreaterThan(3);
  });
});

describe('segments', () => {
  it('puts a place at a break on the next row', () => {
    expect(segmentOf([4, 8], 0)).toBe(0);
    expect(segmentOf([4, 8], 3)).toBe(0);
    expect(segmentOf([4, 8], 4)).toBe(1);
    expect(segmentOf([4, 8], 9)).toBe(2);
    expect(segmentOf(undefined, 9)).toBe(0);
    expect(segmentStart([4, 8], 2)).toBe(8);
    expect(segmentStart([4, 8], 0)).toBe(0);
  });
});

describe('moveRows', () => {
  // "abcdefghij\nxy" with the first line wrapped at 4 and 8: rows abcd | efgh | ij | xy.
  const text = 'abcdefghij\nxy';
  const rows = [{ from: 0, to: 4, last: false }, { from: 4, to: 8, last: false }, { from: 8, to: 10, last: true }, { from: 11, to: 13, last: true }];
  const layout: RowLayout = { count: rows.length, row: (r) => rows[r] ?? null, rowOf: (p) => rows.findIndex((r, i) => p >= r.from && (p < r.to || (r.last && p <= r.to)) && (i === 0 || p >= rows[i]!.from)) };
  const at = (head: number): DocState => ({ text, sels: [cursor(head)], primary: 0 } as DocState);
  it('goes down a row of the same line, keeping the column', () => {
    expect(moveRows(at(1), 1, false, [null], 2, layout).state.sels[0]!.head).toBe(5);
    expect(moveRows(at(5), 1, false, [null], 2, layout).state.sels[0]!.head).toBe(9);
    expect(moveRows(at(9), 1, false, [null], 2, layout).state.sels[0]!.head).toBe(12);
  });
  it('stops before the end of a row that is not its line’s last', () => {
    const moved = moveRows(at(13), -2, false, [null], 2, layout);
    expect(moved.state.sels[0]!.head).toBe(6);
    expect(moveRows(at(10), -1, false, [null], 2, layout).state.sels[0]!.head).toBe(6);
    expect(moveRows(at(10), -1, false, [3], 2, layout).state.sels[0]!.head).toBe(7);
  });
  it('goes to the very start or end past the first or last row', () => {
    expect(moveRows(at(2), -1, false, [null], 2, layout).state.sels[0]!.head).toBe(0);
    expect(moveRows(at(12), 1, false, [null], 2, layout).state.sels[0]!.head).toBe(13);
  });
});

describe('sliceTokens', () => {
  it('cuts coloured pieces to a part of the line', () => {
    const toks = [{ t: 'const', k: 'kw' }, { t: ' ', k: 'plain' }, { t: 'name', k: 'id' }];
    expect(sliceTokens(toks, 3, 8)).toEqual([{ t: 'st', k: 'kw' }, { t: ' ', k: 'plain' }, { t: 'na', k: 'id' }]);
    expect(sliceTokens(toks, 6, 10)).toEqual([{ t: 'name', k: 'id' }]);
  });
});
