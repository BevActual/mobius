import type { CodePart } from '@mobius/shared';
import { changeGroups, type DiffRow } from './code-view';

/**
 * Staging part of a file from Compare: which of git's own changes each change shown there stands for. Git's changes are
 * between the last commit, what is staged and the file; Compare's are between the last commit and the file, so an
 * unstaged one is matched by its lines in the file, and a staged one by its lines in the last commit.
 */

/** What can be done with one change in Compare: git's names for what would be staged, and for what is. */
export interface GroupParts { stage: string[]; unstage: string[] }

type Span = [from: number, to: number];
/** [first line, count] as a span of edges between lines; with a count of 0 it is the edge after that line. */
const span = ([start, count]: readonly [number, number]): Span => (count === 0 ? [start, start] : [start - 1, start - 1 + count]);
// Changes are at least a line apart, so spans that only touch are still the same change.
const meets = (a: Span, b: Span) => a[0] <= b[1] && b[0] <= a[1];

export function groupParts(rows: readonly DiffRow[], unstaged: readonly CodePart[], staged: readonly CodePart[]): GroupParts[] {
  let old = 0;
  let now = 0;
  let at = 0;
  return changeGroups(rows).map(([first, last]) => {
    for (; at < first; at += 1) { old += 1; now += 1; }
    const before: Span = [old, old];
    const after: Span = [now, now];
    for (; at <= last; at += 1) { if (rows[at]!.kind === 'del') before[1] = old += 1; else after[1] = now += 1; }
    return { stage: unstaged.filter((p) => meets(span(p.new), after)).map((p) => p.id), unstage: staged.filter((p) => meets(span(p.old), before)).map((p) => p.id) };
  });
}
