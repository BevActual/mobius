import { expect, it } from 'vitest';
import { holdTheirs, letGo, type Step, type Steps } from './sheets-steps';

const typed = (row: number, col: number, was: string, now: string): Step & { kind: 'cells' } => ({ kind: 'cells', before: [{ row, col, text: was }], after: [{ row, col, text: now }] });

it('steps go when a cell they change was changed somewhere else, and stay when only others were', () => {
  const a = typed(1, 1, '3', '5'), b = typed(2, 1, '', '7');
  const steps: Steps = { undo: [a], redo: [b] };
  letGo(steps, new Set(['4:4']));
  expect(steps).toEqual({ undo: [a], redo: [b] });
  letGo(steps, new Set(['2:1']));
  expect(steps).toEqual({ undo: [], redo: [] });
  const moved: Steps = { undo: [{ kind: 'shift', what: 'row', at: 1, insert: true, held: [] }], redo: [] };
  letGo(moved, new Set(['4:4']));
  expect(moved.undo).toEqual([]);
});

it('a value from somewhere else that was written over comes back with Undo, or with Redo after an Undo', () => {
  const older = typed(1, 1, '3', '5'), mine = typed(1, 1, '5', '7');
  const steps: Steps = { undo: [older, mine], redo: [] };
  const elsewhere = { changed: new Set(['1:1']), theirs: [{ row: 1, col: 1, text: '900' }] };
  expect(holdTheirs(steps, mine, false, elsewhere)).toBe('B2 was changed to “900” somewhere else meanwhile. Undo brings that back.');
  expect(steps.undo).toEqual([mine]);
  expect(mine).toEqual(typed(1, 1, '900', '7'));
  // Let go when the sheet was read again just before the write: it is there again to undo.
  const gone: Steps = { undo: [], redo: [] };
  holdTheirs(gone, mine, false, elsewhere);
  expect(gone.undo).toEqual([mine]);
  const undone = typed(1, 1, '3', '5');
  expect(holdTheirs({ undo: [], redo: [undone] }, undone, true, { ...elsewhere, theirs: [{ row: 1, col: 1, text: '' }] })).toBe('B2 was emptied somewhere else meanwhile. Redo brings that back.');
  expect(undone).toEqual(typed(1, 1, '3', ''));
  expect(holdTheirs({ undo: [mine], redo: [] }, mine, false, { changed: new Set(['4:4']), theirs: [] })).toBeNull();
});
