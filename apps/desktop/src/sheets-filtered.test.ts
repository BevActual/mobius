import { describe, expect, it } from 'vitest';
import type { SheetData } from '@mobius/shared';
import { laidOver, runsOf } from './sheets-filtered';

const sheet: SheetData = { workbook: 'W', sheet: 'S', sheets: ['S'], cells: [['1'], ['2'], ['=SUBTOTAL(9,A1:A2)', '=A3*2']], values: [['1', ''], ['2', ''], ['3', '6']], version: 'a' };

describe('a sheet as its filter leaves it', () => {
  it('tells hidden rows as runs', () => {
    expect(runsOf(new Set([7, 2, 3, 4, 9]))).toEqual([[2, 4], [7, 7], [9, 9]]);
    expect(runsOf(new Set())).toEqual([]);
  });
  it('lays what SUBTOTAL comes to over the values, and leaves the sheet as it was', () => {
    const over = { place: 'W/S', values: [{ r: 2, c: 0, typed: '=SUBTOTAL(9,A1:A2)', shown: '2' }, { r: 2, c: 1, typed: '=A3*2', shown: '4' }] };
    const got = laidOver(sheet, over);
    expect(got).toEqual([['1', ''], ['2', ''], ['2', '4']]);
    expect(got[0]).toBe(sheet.values[0]);
    expect(sheet.values[2]).toEqual(['3', '6']);
  });
  it('leaves a cell typed in since, and another sheet, alone', () => {
    const over = { place: 'W/S', values: [{ r: 2, c: 0, typed: '=SUM(A1:A2)', shown: '2' }, { r: 8, c: 0, typed: '', shown: '2' }] };
    expect(laidOver(sheet, over)).toEqual(sheet.values);
    expect(laidOver({ ...sheet, sheet: 'T' }, over)).toBe(sheet.values);
    expect(laidOver(sheet, null)).toBe(sheet.values);
  });
});
