import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLocaleForTests } from '../../common/time/dates';
import { cellsCard, cellsOf, keptCells } from './sheets-kept';
import { parseRange } from './sheets-view';

const values = [['Item', 'Cost'], ['Van', '1200'], ['Fuel', '80'], ['Total', '1280']];
const data = { cells: values, values, workbook: 'Move', sheet: 'Costs', sheets: ['Costs', 'Notes'] };
const g = (t: string) => parseRange(t)!;
beforeEach(() => setLocaleForTests('en-US'));
afterEach(() => setLocaleForTests(null));
describe('cells kept on the Desk', () => {
  it('are named by their path, and by none once taken out', () => {
    expect(cellsOf('sheets/Move/Costs!A1:B3')).toEqual({ workbook: 'Move', sheet: 'Costs', range: g('A1:B3') });
    expect(cellsOf('sheets/Move/Costs!').range).toBeNull();
  });
  it('show as in the sheet, with their headings apart', () => {
    expect(keptCells(data, g('A1:B4'))).toEqual({ one: null, head: ['Item', 'Cost'], rows: [['Van', '1,200'], ['Fuel', '80'], ['Total', '1,280']], right: [false, true], more: 0 });
    expect(keptCells(data, g('B4')).one).toBe('1,280');
  });
  it('show the first column and the last ones of a wide block, and say how many rows are left', () => {
    const wide = Array.from({ length: 9 }, (_, r) => ['Row', 'a', 'b', 'c', 'd', String(r)]);
    const kept = keptCells({ cells: wide, values: wide }, g('A1:F9'));
    expect([kept.rows[0], kept.rows.length, kept.more]).toEqual([['Row', 'c', 'd', '0'], 6, 3]);
  });
  it('are called what stands beside them, their name, or their sheet', () => {
    expect(cellsCard(data, g('B4'))).toEqual({ title: 'Total, Move', shows: { from: 'sheets/cells', of: 'sheets/Move/Costs!B4' } });
    expect(cellsCard(data, g('A1:B4')).title).toBe('Costs, Move');
    expect(cellsCard({ ...data, names: [{ name: 'All_costs', sheet: 'Costs', range: 'A1:B4' }] }, g('A1:B4')).title).toBe('All costs');
  });
});
