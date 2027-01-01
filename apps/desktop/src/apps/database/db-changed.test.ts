import { describe, expect, it } from 'vitest';
import type { DbTurnChange, DbTableChange } from '@mobius/shared';
import { databaseChangeSaid, isMarked, marksIn } from './db-changed';

const none = { count: 0, name: null };
const table = (t: Partial<DbTableChange>): DbTableChange => ({ table: 'Findings', was: null, columns: { added: [], gone: [], renamed: null }, added: { ...none, rows: [] }, changed: { ...none, cells: {} }, removed: none, ...t });
const turn = (c: Partial<DbTurnChange>): DbTurnChange => ({ ok: true, made: [], gone: [], tables: [], ...c });

describe('what Mobius changed in a database', () => {
  it('names the table and the row, and counts more than one', () => {
    expect(databaseChangeSaid(turn({ tables: [table({ added: { count: 1, name: 'Typing opens Settings', rows: [4] } })] }))).toBe('added “Typing opens Settings” to Findings');
    expect(databaseChangeSaid(turn({ tables: [table({ added: { count: 1, name: null, rows: [4] }, changed: { count: 1200, name: 'A', cells: {} }, removed: { count: 1, name: 'B' } })] })))
      .toBe('added a row to Findings, changed 1,200 rows in Findings and deleted “B” from Findings');
    expect(databaseChangeSaid(turn({}))).toBeNull();
  });
  it('says tables and columns, and keeps a long list short', () => {
    expect(databaseChangeSaid(turn({ made: [{ table: 'Apps', rows: 3 }], gone: ['Old'] }))).toBe('made the table Apps and deleted the table Old');
    expect(databaseChangeSaid(turn({ tables: [table({ was: 'Notes', columns: { added: ['Done'], gone: [], renamed: null } })] }))).toBe('renamed the table Notes to Findings and added the column Done to Findings');
    expect(databaseChangeSaid(turn({ made: ['A', 'B', 'C', 'D'].map((t) => ({ table: t, rows: 0 })) }))).toBe('made the table A, made the table B and made 2 more changes');
  });
  it('marks the rows of the table shown only', () => {
    const change = turn({ tables: [table({ added: { count: 1, name: null, rows: [4] }, changed: { count: 1, name: null, cells: { 2: ['App'] } } })] });
    const marks = marksIn(change, 'Findings');
    expect([4, 2, 1].map((id) => isMarked(marks, id))).toEqual([true, true, false]);
    expect(isMarked(marksIn(change, 'Apps'), 4)).toBe(false);
  });
});
