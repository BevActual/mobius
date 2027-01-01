import { describe, expect, it } from 'vitest';
import type { Tile } from '../../../apps/database/views/views-format';
import { dataOf, oneRow, pressOf, saidOf } from './over-data';

const tile = (id: string, size: 'small' | 'wide' = 'small') => ({ id, kind: 'tasks', size }) as Tile;

describe('the Desk over other programs', () => {
  it('shows the first widgets that fill one row, a wide one counting for two', () => {
    expect(oneRow(['a', 'b', 'c', 'd', 'e'].map((id) => tile(id))).map((t) => t.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(oneRow([tile('a', 'wide'), tile('b'), tile('c', 'wide'), tile('d')]).map((t) => t.id)).toEqual(['a', 'b']);
    expect(oneRow([tile('a')])).toHaveLength(1);
  });
  it('takes only what it knows', () => {
    expect(pressOf({ what: 'do', key: 'k', said: 's' })).toBeTruthy();
    for (const bad of [null, 'do', {}, { what: 'delete' }]) expect(pressOf(bad)).toBeNull();
    expect(dataOf({ needs: [] })).toBeNull();
  });
  it('tells a row that now asks for something else from the one that was read', () => {
    const row = { verb: 'Allow', title: 'Trip', line: 'Wants to read a page' };
    expect(saidOf(row)).not.toBe(saidOf({ ...row, line: 'Wants to send an email' }));
  });
});
