import { describe, expect, it } from 'vitest';
import { groupParts } from './code-parts';
import { lineDiff } from './code-view';

const part = (id: string, old: [number, number], now: [number, number]) => ({ id, old, new: now });

describe('staging part of a file', () => {
  // Line 1 is taken away, c is changed, and two lines are added at the end.
  const rows = lineDiff('a\nb\nc\nd\n', 'b\nC\nd\ne\nf\n');

  it('matches each change in Compare to the ones git can stage', () => {
    const unstaged = [part('gone', [1, 1], [0, 0]), part('changed', [3, 1], [2, 1]), part('added', [4, 0], [4, 2])];
    expect(groupParts(rows, unstaged, [])).toEqual([{ stage: ['gone'], unstage: [] }, { stage: ['changed'], unstage: [] }, { stage: ['added'], unstage: [] }]);
  });

  it('matches what is staged by the last commit\'s lines, though the lines before it moved', () => {
    // c is staged; what is left is counted from what is staged to the file.
    const staged = [part('in', [3, 1], [3, 1])];
    const unstaged = [part('gone', [1, 1], [0, 0]), part('added', [4, 0], [4, 2])];
    expect(groupParts(rows, unstaged, staged)).toEqual([{ stage: ['gone'], unstage: [] }, { stage: [], unstage: ['in'] }, { stage: ['added'], unstage: [] }]);
  });

  it('offers both for a change staged and then changed again', () => {
    expect(groupParts(rows, [part('more', [3, 1], [2, 1])], [part('in', [3, 1], [3, 1])])[1]).toEqual({ stage: ['more'], unstage: ['in'] });
  });
});
