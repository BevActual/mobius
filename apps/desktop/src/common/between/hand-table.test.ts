import { describe, expect, it } from 'vitest';
import { markdownTable, noRoom, tableOf } from './hand-table';

describe('a table on its way to another app', () => {
  it('loses the empty rows and columns at its end, and knows which columns are numbers', () => {
    const t = tableOf([['Part', 'Price', 'Note', ''], ['Lamp', '1,200', '', ''], ['Wire', '$4.50', 'red', ''], ['', '', '', '']], true, [['Part', 'Price', 'Note'], ['Lamp', '1200'], ['Wire', '4.5', 'red']]);
    expect(t.rows).toEqual([['Part', 'Price', 'Note'], ['Lamp', '1,200', ''], ['Wire', '$4.50', 'red']]);
    expect(t.plain![1]).toEqual(['Lamp', '1200', '']);
    expect(t.right).toEqual([false, true, false]);
    expect(tableOf([['2026-12-30', 'x']], false).right).toEqual([false, false]);
    expect(tableOf([['', '']], true).rows).toEqual([]);
  });
  it('is Markdown that says what its cells say', () => {
    expect(markdownTable(tableOf([['A|B', 'n'], ['*x*\ny', '-3'], ['my_file', '12%']], true))).toBe('| A\\|B | n |\n| --- | ---: |\n| \\*x\\* y | -3 |\n| my_file | 12% |');
  });
  it('says when a place has no room for it', () => {
    const long = tableOf(Array.from({ length: 21 }, () => ['1']), false);
    expect([noRoom('slides', long), noRoom('docs', long)]).toEqual(['A slide has room for 20 rows and 10 columns, and this has more. Pick a part of it.', null]);
  });
});
