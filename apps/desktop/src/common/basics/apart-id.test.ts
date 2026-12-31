import { afterEach, describe, expect, it } from 'vitest';
import { apartId, keepIdsApart } from './apart-id';
import { freshItemId, type Board } from '../../apps/whiteboard/board-format';

afterEach(() => keepIdsApart(false));

describe('ids for new things', () => {
  it('count up, skipping the ones in use', () => {
    expect(apartId('s', 1, new Set())).toBe('s1');
    expect(apartId('s', 2, new Set(['s2', 's3']))).toBe('s4');
  });

  it('are never the same on two computers that sync', () => {
    keepIdsApart(true);
    const board = { items: [] } as unknown as Board;
    const [a, b] = [freshItemId(board, 'sticky'), freshItemId(board, 'sticky')];
    expect(a).toMatch(/^s1[a-z]{4}$/);
    expect(a).not.toBe(b);
  });
});
