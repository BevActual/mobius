import { describe, expect, it } from 'vitest';
import { compareGuess, compareSheet, withoutTotal } from './sheets-compare';

const long = [['Plan', 'Who', 'Score'], ['Old', 'Ann', '24'], ['New', 'Bo', '30'], ['old', 'Cy', '19'], ['New', 'Di', '35'], ['', 'Ed', '99'], ['Trial', 'Flo', '']];
const longTable = { r0: 0, c0: 0, r1: 6, c1: 2 };
const wide = [['Who', 'Before', 'After', 'Later'], ['Ann', '24', '30', '31'], ['Bo', '19', '35', '33'], ['Cy', '31', '', '40']];
const wideTable = { r0: 0, c0: 0, r1: 3, c1: 3 };
const made = (r: ReturnType<typeof compareSheet>) => { if ('error' in r) throw new Error(r.error); return r; };

describe('comparing groups', () => {
  it('begins with a column of repeated names and the last column of numbers, or the columns of numbers', () => {
    expect(compareGuess(long, longTable)).toEqual({ shape: 'named', group: 0, value: 2 });
    expect(compareGuess(wide, wideTable)).toEqual({ shape: 'columns', columns: [1, 2, 3], paired: false });
  });

  it('leaves a total row out of the table', () => {
    const cells = [['Plan', 'Score'], ['Old', '1'], ['New', '2'], ['Total', '=SUM(B2:B3)']];
    expect(withoutTotal(cells, { r0: 0, c0: 0, r1: 3, c1: 1 })).toEqual({ r0: 0, c0: 0, r1: 2, c1: 1 });
    expect(withoutTotal(long, longTable)).toEqual(longTable);
    expect(withoutTotal(cells, null)).toBeNull();
  });

  it('sorts named groups into columns that follow the data, and compares two with a t-test', () => {
    const { cells, charts, view } = made(compareSheet('Data', long, longTable, { shape: 'named', group: 0, value: 2 }));
    // Trial has no numbers, so it is no group.
    expect(cells.slice(5, 7).map((r) => r[0])).toEqual(['New', 'Old']);
    expect(cells[0]).toEqual(['Score by Plan, compared']);
    const sorted = cells.findIndex((r) => r[0] === 'Each number');
    expect(cells[sorted]).toEqual(['Each number', 'New', 'Old']);
    expect(cells).toHaveLength(sorted + 7);
    expect(cells[sorted + 1]![1]).toBe(`=IF(AND('Data'!$A2<>"",'Data'!$A2=B$${sorted + 1},ISNUMBER('Data'!$C2)),'Data'!$C2,"")`);
    expect(cells.flat().find((t) => t.startsWith('=T.TEST'))).toBe(`=T.TEST(B$${sorted + 2}:B$${sorted + 7},C$${sorted + 2}:C$${sorted + 7},2,3)`);
    expect(charts).toEqual([{ at: 'H5', kind: 'column', range: 'A5:B7', title: 'Average Score' }]);
    expect(view.merges).toContain('A2:F2');
  });

  it('compares columns where they are, and the same things measured twice by their differences', () => {
    const three = made(compareSheet('Data', wide, wideTable, { shape: 'columns', columns: [1, 2, 3], paired: false })).cells;
    expect(three.flat()).toContain('One-way ANOVA');
    expect(three.flat().some((t) => t.includes("DEVSQ('Data'!$B$2:$B$4,'Data'!$C$2:$C$4,'Data'!$D$2:$D$4)"))).toBe(true);
    const twice = made(compareSheet('Data', wide, wideTable, { shape: 'columns', columns: [1, 2], paired: true })).cells;
    expect(twice.flat()).toContain("=T.TEST('Data'!$B$2:$B$4,'Data'!$C$2:$C$4,2,1)");
    expect(twice.at(-1)).toEqual(['', '', '', `=IF(AND(ISNUMBER('Data'!$B4),ISNUMBER('Data'!$C4)),'Data'!$C4-'Data'!$B4,"")`]);
  });

  it('says why it cannot', () => {
    const why = (r: ReturnType<typeof compareSheet>) => ('error' in r ? r.error : '');
    expect(why(compareSheet('Data', long, longTable, { shape: 'named', group: 2, value: 2 }))).toMatch(/other than/);
    expect(why(compareSheet('Data', wide, wideTable, { shape: 'columns', columns: [1], paired: false }))).toMatch(/at least two columns/);
    expect(why(compareSheet("Ann's", wide, wideTable, { shape: 'columns', columns: [1, 2], paired: false }))).toMatch(/apostrophe/);
  });
});
