import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Range } from './sheets-view';

/**
 * Which rows of a sheet are drawn: all of a short one, and of a long one those in view and a little either side, with a
 * gap as tall as the rows left out between them. Drawing every row of a sheet of thousands makes each key take seconds.
 */

/** A sheet of up to this many rows is drawn whole. */
export const DRAW_ALL = 150;
/** Pixels drawn above and below what is in view, and how near its edge the view comes before more is drawn. */
const BEYOND = 900;
const NEAR = 300;

/** Rows drawn one after another (`from` to `to`), or the height of the ones left out there. */
export type Stretch = { from: number; to: number } | { gap: number };

/** The rows of a stretch that is drawn. */
export const rowsOf = ({ from, to }: { from: number; to: number }): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Where each row starts, in pixels under the column names; one more than there are rows, for where the last ends. */
export function rowTops(count: number, usual: number, heights: Readonly<Record<string, number>>, hidden: ReadonlySet<number>): Float64Array {
  const tops = new Float64Array(count + 1);
  for (let r = 0; r < count; r++) tops[r + 1] = tops[r]! + (hidden.has(r) ? 0 : heights[r] ?? usual);
  return tops;
}

/** The row at a height: the last one that starts at or above it. */
function rowAt(tops: Float64Array, y: number): number {
  let lo = 0;
  let hi = tops.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid]! <= y) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/**
 * The rows to draw for a view from `top` to `bottom`, and always those in `keep` (the header, the cell being typed in).
 * A merged block is drawn whole or not at all, since its cell spans its rows.
 */
export function rowsToDraw(tops: Float64Array, top: number, bottom: number, keep: readonly number[], merges: readonly Range[]): Stretch[] {
  const count = tops.length - 1;
  if (count <= DRAW_ALL) return count > 0 ? [{ from: 0, to: count - 1 }] : [];
  const whole = (from: number, to: number) => {
    for (let grew = true; grew;) {
      grew = false;
      for (const m of merges) {
        const end = Math.min(m.r1, count - 1);
        if (m.r0 > to || end < from || (m.r0 >= from && end <= to)) continue;
        from = Math.min(from, m.r0);
        to = Math.max(to, end);
        grew = true;
      }
    }
    return { from, to };
  };
  const wanted = [whole(rowAt(tops, top), rowAt(tops, bottom)), ...keep.filter((r) => r >= 0 && r < count).map((r) => whole(r, r))].sort((a, b) => a.from - b.from);
  const out: Stretch[] = [];
  let next = 0;
  for (const { from, to } of wanted) {
    if (to < next) continue;
    const last = out[out.length - 1];
    if (from > next) out.push({ gap: tops[from]! - tops[next]! }, { from, to });
    else if (last && 'to' in last) last.to = to;
    else out.push({ from: next, to });
    next = to + 1;
  }
  if (next < count) out.push({ gap: tops[count]! - tops[next]! });
  return out;
}

/** The rows of the grid to draw now; it follows the grid as it scrolls and changes size. */
export function useRowsToDraw(grid: HTMLElement | null, count: number, heights: Readonly<Record<string, number>>, hidden: ReadonlySet<number>, keep: readonly number[], merges: readonly Range[]): Stretch[] {
  const [view, setView] = useState({ top: 0, bottom: 2 * BEYOND });
  // A row's usual height comes from the theme and the text size, so it is read from one that is drawn.
  const [usual, setUsual] = useState(32);
  const long = count > DRAW_ALL;
  useLayoutEffect(() => {
    if (!grid || !long) return;
    // As laid out, not as drawn: a page that is coming in is drawn a little smaller for a moment.
    const row = grid.querySelector('tbody tr:not([data-height]):not(.sheet-gap)');
    const height = row ? Number.parseFloat(getComputedStyle(row).height) : 0;
    if (height) setUsual(height);
  });
  useEffect(() => {
    if (!grid || !long) return undefined;
    const follow = (now: (f: () => void) => void) => {
      const top = grid.scrollTop;
      const bottom = top + grid.clientHeight;
      const next = (v: { top: number; bottom: number }) => ((v.top > 0 && top - NEAR < v.top) || bottom + NEAR > v.bottom || v.bottom - v.top > grid.clientHeight + 3 * BEYOND ? { top: Math.max(0, top - BEYOND), bottom: bottom + BEYOND } : v);
      now(() => setView(next));
    };
    // Drawn before the scroll is shown, so no blank strip is seen.
    const scrolled = () => follow(flushSync);
    const sized = new ResizeObserver(() => follow((f) => f()));
    sized.observe(grid);
    grid.addEventListener('scroll', scrolled, { passive: true });
    return () => { sized.disconnect(); grid.removeEventListener('scroll', scrolled); };
  }, [grid, long]);
  const tops = useMemo(() => rowTops(count, usual, heights, hidden), [count, usual, heights, hidden]);
  return rowsToDraw(tops, view.top, view.bottom, keep, merges);
}
