import { describe, expect, it } from 'vitest';
import { grow, mergeMap, mergeNames, merged, parseMerges, stepFrom, touchesMerge, unmerged } from './sheets-merge';

const g = (r0: number, c0: number, r1: number, c1: number) => ({ r0, c0, r1, c1 });

describe('merged cells in Sheets', () => {
  it('reads blocks, leaving out single cells and ones that overlap', () => {
    expect(parseMerges(['A1:C1', 'B1:B2', 'D4', 'nope', 'A3:B4'])).toEqual([g(0, 0, 0, 2), g(2, 0, 3, 1)]);
    expect(mergeNames([g(0, 0, 0, 2)])).toEqual(['A1:C1']);
  });
  it('grows a selection over every block it touches, block by block', () => {
    const blocks = [g(0, 0, 0, 1), g(1, 1, 2, 2)];
    expect(grow(g(0, 1, 0, 1), blocks)).toEqual(g(0, 0, 0, 1));
    expect(grow(g(0, 1, 1, 1), blocks)).toEqual(g(0, 0, 2, 2));
    expect(grow(g(4, 4, 4, 4), blocks)).toEqual(g(4, 4, 4, 4));
  });
  it('merges a selection, taking in the blocks inside it, and unmerges what it touches', () => {
    const blocks = [g(0, 0, 0, 1), g(5, 5, 6, 5)];
    expect(merged(blocks, g(0, 0, 1, 2))).toEqual([g(5, 5, 6, 5), g(0, 0, 1, 2)]);
    expect(merged(blocks, g(3, 3, 3, 3))).toEqual(blocks);
    expect(unmerged(blocks, g(6, 5, 6, 5))).toEqual([g(0, 0, 0, 1)]);
    expect(touchesMerge(blocks, g(1, 1, 2, 2))).toBe(false);
  });
  it('moves past a block with the arrow keys, and onto another block’s first cell', () => {
    const map = mergeMap([g(0, 0, 1, 2), g(0, 3, 0, 4)]);
    expect(stepFrom({ r: 0, c: 0 }, 0, 1, map)).toEqual({ r: 0, c: 3 });
    expect(stepFrom({ r: 0, c: 0 }, 1, 0, map)).toEqual({ r: 2, c: 0 });
    expect(stepFrom({ r: 2, c: 1 }, -1, 0, map)).toEqual({ r: 0, c: 0 });
    expect(stepFrom({ r: 5, c: 5 }, 0, -1, map)).toEqual({ r: 5, c: 4 });
  });
});

describe('merged blocks and sizes when rows and columns come and go', () => {
  it('moves, grows and shrinks blocks', async () => {
    const { shiftMerges, shiftSizes } = await import('./sheets-merge');
    const blocks = [g(0, 0, 0, 2), g(3, 1, 5, 1)];
    expect(shiftMerges(blocks, 'row', 0, true)).toEqual([g(1, 0, 1, 2), g(4, 1, 6, 1)]);
    expect(shiftMerges(blocks, 'row', 4, true)).toEqual([g(0, 0, 0, 2), g(3, 1, 6, 1)]);
    expect(shiftMerges(blocks, 'row', 4, false)).toEqual([g(0, 0, 0, 2), g(3, 1, 4, 1)]);
    expect(shiftMerges(blocks, 'column', 1, false)).toEqual([g(0, 0, 0, 1)]);
    expect(shiftMerges(blocks, 'column', 0, true)).toEqual([g(0, 1, 0, 3), g(3, 2, 5, 2)]);
    expect(shiftSizes({ 0: 40, 2: 30 }, 1, true)).toEqual({ 0: 40, 3: 30 });
    expect(shiftSizes({ 0: 40, 2: 30 }, 2, false)).toEqual({ 0: 40 });
  });
});
