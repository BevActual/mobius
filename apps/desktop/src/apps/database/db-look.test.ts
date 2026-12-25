import { describe, expect, it } from 'vitest';
import type { DbCell } from '@mobius/shared';
import { dateWords, looksOf, statesOf, titleColumn, wordsIn } from './db-look';

const text = (name: string) => ({ name, type: 'TEXT' });
const now = new Date(2026, 11, 23);

describe('states', () => {
  it('get the color that says what they mean, the same on every page', () => {
    const all = statesOf(text('Status'), ['Ordered', 'Received', 'Ordered', null, 'In transit', 'Lost', '']);
    expect(all).toEqual([{ name: 'Ordered', colour: 'amber' }, { name: 'In transit', colour: 'blue' }, { name: 'Received', colour: 'green' }, { name: 'Lost', colour: 'red' }]);
  });
  it('are found by their words too, whatever the column is called', () => {
    expect(statesOf(text('Where it is'), ['Done', 'In progress'])?.map((c) => c.colour)).toEqual(['blue', 'green']);
    expect(statesOf(text('Supplier'), ['Veltro', 'Harlow Steel', 'Veltro'])).toBeUndefined();
  });
  it('are not names, numbers, dates or long lines, and the ones given win', () => {
    expect(statesOf(text('Type'), ['one', 'two', 'three'])).toBeUndefined();
    expect(statesOf({ name: 'Priority', type: 'INTEGER' }, [1, 2, 1])).toBeUndefined();
    expect(statesOf(text('State'), ['2026-01-02', '2026-01-02'])).toBeUndefined();
    expect(statesOf(text('Result'), ['It went very well for everybody', 'It went very well for everybody'])).toBeUndefined();
    expect(statesOf({ ...text('Status'), choices: [{ name: 'Done', colour: 'pink' }] }, ['Done'])).toEqual([{ name: 'Done', colour: 'pink' }]);
  });
  it('without a known meaning take colors no meaning has', () => {
    expect(statesOf(text('Category'), ['Paper', 'Done', 'Paper', 'Glass'])).toEqual([{ name: 'Glass', colour: 'blue' }, { name: 'Paper', colour: 'amber' }, { name: 'Done', colour: 'green' }]);
  });
});

describe('dates', () => {
  it('read as people write them', () => {
    expect(dateWords('2026-12-17', now)).toBe('Dec 17');
    expect(dateWords('2027-01-04', now)).toBe('Jan 4, 2027');
    expect(dateWords('2026-12-17 09:30', now)).toMatch(/^Dec 17, 9:30\sAM$/);
    expect(dateWords('Tuesday', now)).toBeNull();
    expect(dateWords('2026-12-17 maybe', now)).toBeNull();
  });
});

describe('a table', () => {
  const names = ['id', 'Part', 'Qty', 'Price', 'Due', 'Status'];
  const columns = [{ name: 'id', type: 'INTEGER' }, text('Part'), { name: 'Qty', type: 'INTEGER' }, { name: 'Price', type: 'REAL' }, text('Due'), text('Status')];
  const rows: DbCell[][] = [[1, 'Cell', 8, 610, '2020-12-17', 'Ordered'], [2, 'Plate', 5, 145.5, null, 'Received']];
  it('knows its key, what names a row, its dates and its states', () => {
    const looks = looksOf(names, columns, rows);
    expect(looks.map((l) => l.look)).toEqual(['key', 'title', 'plain', 'plain', 'date', 'state']);
    expect(rows[0]!.map((v, j) => wordsIn(v, looks[j]))).toEqual(['1', 'Cell', '8', '610.00', 'Dec 17, 2020', 'Ordered']);
    expect(wordsIn(null, looks[4])).toBe('');
  });
  it('takes the next column of words when the first is what groups it', () => {
    expect(titleColumn(names, columns, [1])).toBe(4);
    expect(titleColumn(['id', 'Qty'], columns)).toBe(-1);
  });
});
