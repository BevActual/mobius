import { describe, expect, it } from 'vitest';
import type { SheetData } from '@mobius/shared';
import { withCells, withReached } from './sheets-change';

const sheet = (cells: string[][], values: string[][]): SheetData => ({ workbook: 'W', sheet: 'S', sheets: ['S'], cells, values, version: 'a' });

describe('a change to a sheet', () => {
  it('copies only the rows it is in', () => {
    const before = [['1'], ['2'], ['3']];
    const after = withCells(before, [{ row: 1, col: 2, text: 'x' }]);
    expect(after).toEqual([['1'], ['2', '', 'x'], ['3']]);
    expect(before).toEqual([['1'], ['2'], ['3']]);
    expect(after[0]).toBe(before[0]);
  });
  it('puts what it reached onto the sheet, keeping the rest', () => {
    const before = sheet([['2', '=A1*3'], ['5']], [['2', '6'], ['5', '']]);
    const after = withReached(before, [{ row: 0, col: 0, text: '4' }], { workbook: 'W', sheet: 'S', version: 'b', rows: 2, cols: 2, values: [[0, 0, '4'], [0, 1, '12']] });
    expect(after.cells).toEqual([['4', '=A1*3'], ['5']]);
    expect(after.values).toEqual([['4', '12'], ['5', '']]);
    expect(after.version).toBe('b');
    expect(after.values[1]).toBe(before.values[1]);
  });
  it('grows and shrinks with the sheet', () => {
    const before = sheet([['1']], [['1']]);
    const grown = withReached(before, [{ row: 2, col: 1, text: 'a\r\nb' }], { workbook: 'W', sheet: 'S', version: 'b', rows: 3, cols: 2, values: [[2, 1, 'a\nb']] });
    expect(grown.cells).toEqual([['1'], [], ['', 'a\nb']]);
    expect(grown.values).toEqual([['1', ''], ['', ''], ['', 'a\nb']]);
    const back = withReached(grown, [{ row: 2, col: 1, text: '' }], { workbook: 'W', sheet: 'S', version: 'a', rows: 1, cols: 1, values: [] });
    expect(back.cells).toEqual([['1']]);
    expect(back.values).toEqual([['1']]);
  });
});
