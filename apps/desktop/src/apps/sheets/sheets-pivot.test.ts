import { describe, expect, it } from 'vitest';
import { pivotCells, pivotGuess, pivotLabels, pivotTitle, tableAround } from './sheets-pivot';

const grid = [
  ['Region', 'Fruit', 'Sold'],
  ['North', 'Apple', '10'],
  ['South', 'Pear', '4'],
  ['north', 'Pear', '6'],
  ['East', 'Apple', ''],
  ['', 'Apple', '2'],
];
const table = { r0: 0, c0: 0, r1: 5, c1: 2 };

describe('pivot tables', () => {
  it('give rows with nothing in the column a line of their own, and never count rows that hold nothing', () => {
    const apps = [['Name', 'App', 'Kind'], ['Fix', 'Tasks', 'a'], ['Move', '', 'a'], ['Sort', 'Docs', '']];
    const spec = { rows: 1, columns: null, value: null, summary: 'count' as const };
    const made = pivotCells('S', apps, { r0: 0, c0: 0, r1: 3, c1: 2 }, spec) as string[][];
    expect(made.slice(3)).toEqual([['Docs', "=COUNTIFS('S'!$B$2:$B$4,$A4)"], ['Tasks', "=COUNTIFS('S'!$B$2:$B$4,$A5)"], ['(empty)', `=COUNTIFS('S'!$B$2:$B$4,"")`], ['Total', '=SUM(B4:B6)']]);
    // Room left under the table for more is not counted as rows with nothing in them.
    const longer = pivotCells('S', apps, { r0: 0, c0: 0, r1: 9, c1: 2 }, spec) as string[][];
    expect(longer[5]![1]).toBe(`=COUNTIFS('S'!$B$2:$B$10,"")-COUNTIFS('S'!$A$2:$A$10,"",'S'!$B$2:$B$10,"",'S'!$C$2:$C$10,"")`);
    const both = pivotCells('S', apps, { r0: 0, c0: 0, r1: 3, c1: 2 }, { ...spec, columns: 2 }) as string[][];
    expect(both[2]).toEqual(['App', 'a', '(empty)', 'Total']);
    expect(both[3]![2]).toBe(`=COUNTIFS('S'!$B$2:$B$4,$A4,'S'!$C$2:$C$4,"")`);
  });
  it('begin with the chosen column down the side, and count when the only numbers are an id', () => {
    const apps = [['id', 'Name', 'App'], ['1', 'Fix', 'Tasks'], ['2', 'Move', 'Docs'], ['4', 'Sort', 'Tasks']];
    const all = { r0: 0, c0: 0, r1: 3, c1: 2 };
    expect(pivotGuess(apps, all, 2)).toEqual({ rows: 2, columns: null, value: null, summary: 'count' });
    // From the id, or from names that are all different: the column that puts rows together.
    expect(pivotGuess(apps, all, 0).rows).toBe(2);
    expect(pivotGuess(apps, all, 1).rows).toBe(2);
    expect(pivotGuess(grid, table, 1)).toEqual({ rows: 1, columns: null, value: 2, summary: 'sum' });
    expect(pivotGuess(grid, table, 2)).toEqual({ rows: 0, columns: null, value: 2, summary: 'sum' });
    // Numbered rows are no amounts, whatever they are called; prices are.
    const priced = [['Line', 'Item', 'Price', 'Order'], ['1', 'Van', '5', '7'], ['2', 'Hall', '9', '8'], ['3', 'Van', '2', '9']];
    expect(pivotGuess(priced, { r0: 0, c0: 0, r1: 3, c1: 3 }, 1)).toEqual({ rows: 1, columns: null, value: 2, summary: 'sum' });
  });
  it('find the table around a cell, stopping at empty rows and columns', () => {
    const cells = [['', '', '', ''], ['', 'a', 'b', ''], ['', '1', '', ''], ['', '', '', ''], ['x', '', '', '']];
    expect(tableAround(cells, 2, 1)).toEqual({ r0: 1, c0: 1, r1: 2, c1: 2 });
    expect(tableAround(cells, 3, 3)).toBeNull();
    expect(tableAround(grid, 3, 1)).toEqual(table);
  });

  it('take each label once, ignoring case and empty cells, numbers first', () => {
    expect(pivotLabels(grid, table, 0)).toEqual(['East', 'North', 'South']);
    expect(pivotLabels([['n'], ['10'], ['b'], ['9'], ['a']], { r0: 0, c0: 0, r1: 4, c1: 0 }, 0)).toEqual(['9', '10', 'a', 'b']);
  });

  it('sum a column by one label as live formulas, with a total', () => {
    const out = pivotCells('Sales', grid, table, { rows: 0, columns: null, value: 2, summary: 'sum' });
    expect(out).toEqual([
      ['Sum of Sold by Region'], [], ['Region', 'Sum of Sold'],
      ['East', "=SUMIFS('Sales'!$C$2:$C$6,'Sales'!$A$2:$A$6,$A4)"],
      ['North', "=SUMIFS('Sales'!$C$2:$C$6,'Sales'!$A$2:$A$6,$A5)"],
      ['South', "=SUMIFS('Sales'!$C$2:$C$6,'Sales'!$A$2:$A$6,$A6)"],
      ['(empty)', `=SUMIFS('Sales'!$C$2:$C$6,'Sales'!$A$2:$A$6,"")`],
      ['Total', '=SUM(B4:B7)'],
    ]);
  });

  it('counts by two labels, across the top too', () => {
    const out = pivotCells('Sales', grid, table, { rows: 1, columns: 0, value: null, summary: 'count' }) as string[][];
    expect(out[0]).toEqual(['Count by Fruit and Region']);
    expect(out[2]).toEqual(['Fruit', 'East', 'North', 'South', '(empty)', 'Total']);
    expect(out[3]).toEqual(['Apple', "=COUNTIFS('Sales'!$B$2:$B$6,$A4,'Sales'!$A$2:$A$6,B$3)", "=COUNTIFS('Sales'!$B$2:$B$6,$A4,'Sales'!$A$2:$A$6,C$3)", "=COUNTIFS('Sales'!$B$2:$B$6,$A4,'Sales'!$A$2:$A$6,D$3)", `=COUNTIFS('Sales'!$B$2:$B$6,$A4,'Sales'!$A$2:$A$6,"")`, "=COUNTIFS('Sales'!$B$2:$B$6,$A4)"]);
    expect(out[5]).toEqual(['Total', '=SUM(B4:B5)', '=SUM(C4:C5)', '=SUM(D4:D5)', '=SUM(E4:E5)', '=SUM(F4:F5)']);
  });

  it('averages leave an empty cell for nothing, and totals work over the data', () => {
    const out = pivotCells('Sales', grid, table, { rows: 0, columns: 1, value: 2, summary: 'average' }) as string[][];
    expect(out[3]![1]).toBe("=IFERROR(AVERAGEIFS('Sales'!$C$2:$C$6,'Sales'!$A$2:$A$6,$A4,'Sales'!$B$2:$B$6,B$3),\"\")");
    expect(out[6]![0]).toBe('(empty)');
    expect(out[7]).toEqual(['Total', "=IFERROR(AVERAGEIFS('Sales'!$C$2:$C$6,'Sales'!$B$2:$B$6,B$3),\"\")", "=IFERROR(AVERAGEIFS('Sales'!$C$2:$C$6,'Sales'!$B$2:$B$6,C$3),\"\")", "=IFERROR(AVERAGE('Sales'!$C$2:$C$6),\"\")"]);
    const max = pivotCells('Sales', grid, table, { rows: 0, columns: null, value: 2, summary: 'max' }) as string[][];
    expect(max[7]).toEqual(['Total', "=MAX('Sales'!$C$2:$C$6)"]);
    expect(pivotTitle(['Region', 'Fruit', 'Sold'], { rows: 0, columns: null, value: 2, summary: 'min' })).toBe('Min of Sold by Region');
  });

  it('says why it cannot be made', () => {
    expect(pivotCells("Bob's", grid, table, { rows: 0, columns: null, value: 2, summary: 'sum' })).toHaveProperty('error');
    expect(pivotCells('S', grid, { ...table, r1: 0 }, { rows: 0, columns: null, value: 2, summary: 'sum' })).toHaveProperty('error');
    expect(pivotCells('S', [['A'], ['']], { r0: 0, c0: 0, r1: 1, c1: 0 }, { rows: 0, columns: null, value: null, summary: 'count' })).toEqual({ error: 'A has nothing in it to group by.' });
  });
});
