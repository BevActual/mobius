import { useRef } from 'react';
import { beforeOf, carryEdits, diffLines, type DiffLine } from './line-diff';

/**
 * What Mobius changed on an open page, worked out when the page before its turn has been read. That takes a moment, and
 * the person may be typing by then: the change is what stood on the page as it was last read from disk, and what they
 * typed since is carried in as theirs. `was` is the page before the turn, with their words in it, so putting the
 * change back never takes them away.
 */
export function useLanded(page: { text: string; asRead: string }): (before: string) => { was: string; lines: DiffLine[] } {
  const now = useRef(page);
  now.current = page;
  return (before) => changesLanded(before, now.current.asRead, now.current.text);
}

export function changesLanded(before: string, landed: string, now: string): { was: string; lines: DiffLine[] } {
  const lines = diffLines(before, landed);
  if (landed === now) return { was: before, lines };
  const carried = carryEdits(lines, now);
  return { was: beforeOf(carried), lines: carried };
}
