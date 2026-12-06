import { describe, expect, it } from 'vitest';
import { cellName, changedCells, chartData, columnName, isNumeric, nextError, parseCsv, pasted, sheetContext, withoutDuplicates } from './sheets-view';

describe('sheets', () => {
  it('names columns and cells as spreadsheets do', () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
    expect(cellName(1, 3)).toBe('D2');
  });
  it('reads the CSV the sheets are kept in', () => {
    expect(parseCsv('Item,Note\n"Hotel, Lisbon","He said ""yes""\nthen left"\n=SUM(A1:A2)\n')).toEqual([['Item', 'Note'], ['Hotel, Lisbon', 'He said "yes"\nthen left'], ['=SUM(A1:A2)']]);
  });
  it('finds the cells a turn changed, including new rows and cleared cells', () => {
    expect([...changedCells([['a', 'b'], ['c']], [['a', 'B'], [''], ['', 'x']])].sort()).toEqual(['0:1', '1:0', '2:1']);
  });
  it('lines numbers up and pastes from other spreadsheets', () => {
    expect(['4480', '$6,000', '-3.5', '12%', 'Hotel', '#DIV/0!'].map(isNumeric)).toEqual([true, true, true, true, false, false]);
    expect(pasted('a\tb\r\nc\td\n', 2, 1)).toEqual([{ row: 2, col: 1, text: 'a' }, { row: 2, col: 2, text: 'b' }, { row: 3, col: 1, text: 'c' }, { row: 3, col: 2, text: 'd' }]);
  });
  it('writes a sheet out for the agent with its formulas', () => {
    expect(sheetContext({ workbook: 'Trip', sheet: 'Budget', cells: [['Hotel', '320'], ['', '=B1*2']], values: [['Hotel', '320'], ['', '640']] })).toBe('# Trip › Budget\nA1: Hotel\nB1: 320\nB2: 640 (=B1*2)');
  });
});

describe('a chart on a sheet', () => {
  const values = [['Month', 'Units', 'Revenue'], ['Jan', '120', '$1,200'], ['Feb', '41', '$410'], ['Total', '161', '']];
  it('reads categories down the first column and a series for each other column', () => {
    expect(chartData('A1:C3', values)).toEqual({ categories: ['Jan', 'Feb'], series: [{ name: 'Units', values: [120, 41] }, { name: 'Revenue', values: [1200, 410] }] });
  });
  it('leaves a gap for a cell that is not a number, and draws nothing from words alone or a bad range', () => {
    expect(chartData('a1:c4', values)?.series[1]?.values).toEqual([1200, 410, null]);
    expect(chartData('A1:A3', values)).toBeNull();
    expect(chartData('A1:B1', values)).toBeNull();
    expect(chartData('nonsense', values)).toBeNull();
    expect(chartData('A1:B3', [['Month', 'Note'], ['Jan', 'quiet'], ['Feb', 'busy']])).toBeNull();
  });
  it('removes duplicate rows, keeping the first and closing the gaps, and finds the next error', () => {
    const cells = [['Name', 'Pay'], ['Ann', '3'], ['Bo', '4'], ['Ann', '3'], ['Cy', '5']];
    const got = withoutDuplicates(cells, cells, 1, 4);
    expect(got.removed).toBe(1);
    expect(got.changes).toEqual([{ row: 3, col: 0, text: 'Cy' }, { row: 3, col: 1, text: '5' }, { row: 4, col: 0, text: '' }, { row: 4, col: 1, text: '' }]);
    expect(withoutDuplicates(cells, cells, 1, 2)).toEqual({ changes: [], removed: 0 });
    const values = [['1', '#DIV/0!'], ['#REF!', '2']];
    expect(nextError(values, { r: 0, c: 0 })).toEqual({ r: 0, c: 1 });
    expect(nextError(values, { r: 0, c: 1 })).toEqual({ r: 1, c: 0 });
    expect(nextError(values, { r: 1, c: 0 })).toEqual({ r: 0, c: 1 });
    expect(nextError([['1']], { r: 0, c: 0 })).toBeNull();
  });
});

describe('the function library', () => {
  it('puts every function in exactly one group, and names no function it lacks', async () => {
    const { FUNCTIONS, FUNCTION_GROUPS } = await import('./sheets-view');
    const grouped = FUNCTION_GROUPS.flatMap((g) => g.names);
    expect([...grouped].sort()).toEqual(FUNCTIONS.map((f) => f.name).sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });
});
