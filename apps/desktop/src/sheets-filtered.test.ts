import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SheetData } from '@mobius/shared';
import { FILTERS_KEY, filtersFollow, laidOver, otherFilters, readKept, runsOf, writeKept } from './sheets-filtered';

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

describe('filters kept on this device', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } });
    writeKept(FILTERS_KEY, 'W/S', { 0: ['1'] });
    writeKept(FILTERS_KEY, 'W/T', { 1: ['x'], 2: [] });
    writeKept(FILTERS_KEY, 'W/U', { 0: [] });
    writeKept(FILTERS_KEY, 'W 2/T', { 1: ['y'] });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('tells a sheet of the other sheets of its workbook that hide something', () => {
    expect(otherFilters({ workbook: 'W', sheet: 'S', sheets: ['S', 'T', 'U'] })).toEqual({ T: { 1: ['x'] } });
    expect(otherFilters({ workbook: 'W', sheet: 'T', sheets: ['S', 'T', 'U'] })).toEqual({ S: { 0: ['1'] } });
  });
  it('go along with a sheet or workbook that is renamed, and go with one taken away', () => {
    filtersFollow({ workbook: 'W', sheet: 'T' }, { workbook: 'W', sheet: 'Sales' });
    filtersFollow({ workbook: 'W', sheet: 'S' }, null);
    filtersFollow({ workbook: 'W' }, { workbook: 'V' });
    expect(readKept(FILTERS_KEY)).toEqual({ 'V/Sales': { 1: ['x'], 2: [] }, 'V/U': { 0: [] }, 'W 2/T': { 1: ['y'] } });
  });
});
