import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DbColumn } from '@mobius/shared';
import { condWords, exampleFor, findIn, knownOf } from './db-find';
import { condSql } from './db-view';

const column = (name: string, type = 'TEXT', more: Partial<DbColumn> = {}): DbColumn => ({ name, type, ...more }) as DbColumn;
const COLUMNS = [column('id', 'INTEGER'), column('Part'), column('Supplier', 'INTEGER', { link: 'suppliers' }), column('Amount', 'INTEGER'), column('Price', 'REAL'), column('Due'), column('State'), column('Bay')];
const ROWS = [
  [1, 'Battery pack 72 kWh', 1, 21, 8420, '2026-12-23', 'Late', 'Dock 2'],
  [2, 'Cell module', 2, 8, 610, '2026-12-26', 'On its way', 'Dock 2'],
  [3, 'Side glass, left', 3, 4, 96, '2027-01-13', 'Ordered', 'Hall A'],
  [4, 'Cooling plate', 1, 15, 145, '2026-12-29', 'Received', null],
];
const parts = knownOf('parts', COLUMNS.map((c) => c.name), COLUMNS, ROWS, { suppliers: { 1: 'Veltro', 2: 'Ardent Cells', 3: 'Lumen Glass' } });
const now = new Date(2026, 11, 29);
const find = (typed: string) => { const f = findIn(typed, parts, now); return [f.where.map((c) => condWords(c, parts)).join(' + '), f.text]; };

describe('finding rows in words', () => {
  // Days of another year are named with it, so the year stands still here too.
  beforeAll(() => { vi.useFakeTimers({ now: new Date(2026, 11, 29, 12), toFake: ['Date'] }); });
  afterAll(() => { vi.useRealTimers(); });
  it('knows a value by the column that holds it, a linked row by its name', () => {
    expect(find('Show late parts from Veltro')).toEqual(['State is Late + Supplier is Veltro', '']);
    expect(findIn('veltro', parts, now).where).toEqual([{ column: 'Supplier', op: 'is', value: '1' }]);
    expect(find('on its way from Ardent')).toEqual(['State is On its way + Supplier is Ardent Cells', '']);
    expect(find('parts not ordered')).toEqual(['State is not Ordered', '']);
    expect(find('dock 2')).toEqual(['Bay is Dock 2', '']);
  });
  it('looks for the other words in every column, as they were typed', () => {
    expect(find('side glass')).toEqual(['', 'side glass']);
    expect(find('late battery pack')).toEqual(['State is Late', 'battery pack']);
    expect(find('show me all the parts')).toEqual(['', '']);
  });
  it('compares numbers in the column that was named, or the one of money', () => {
    expect(find('price over 500')).toEqual(['Price is more than 500', '']);
    expect(find('over $1,000')).toEqual(['Price is more than 1000', '']);
    expect(find('less than 10 amount')).toEqual(['Amount is less than 10', '']);
    expect(find('amount 21')).toEqual(['Amount is 21', '']);
  });
  it('reads days', () => {
    expect(find('due this month')).toEqual(['Due is after Nov 30 + Due is before Jan 1, 2027', '']);
    expect(find('due before Jan 1')).toEqual(['Due is before Jan 1, 2027', '']);
    expect(find('due after dec 23')).toEqual(['Due is after Dec 23', '']);
    expect(find('due today')).toEqual(['Due is Dec 29', '']);
    expect(find('overdue')).toEqual(['Due is before Dec 29 + State is not Received', '']);
  });
  it('finds what is not filled in', () => {
    expect(find('no bay')).toEqual(['Bay is empty', '']);
    expect(find('parts without a bay')).toEqual(['Bay is empty', '']);
  });
  it('shows what can be asked from the table itself', () => {
    expect(exampleFor(parts)).toBe('Show late parts from Veltro');
    expect(exampleFor(knownOf('notes', ['Text'], [column('Text')], [['a']]))).toBe('Find in notes');
  });
  it('compares a day by the day, also where a time follows it', () => {
    expect(condSql({ column: 'Due', op: 'gt', value: '2026-12-23' })).toBe(`(substr(CAST("Due" AS TEXT), 1, 10) > '2026-12-23' AND "Due" <> '')`);
  });
});
