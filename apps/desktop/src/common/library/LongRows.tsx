import { useEffect, useLayoutEffect, useReducer, useRef, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

/**
 * The rows of a list that may be thousands long, for inside its `<ul>`: those in view and a little beyond are drawn, and
 * the rest stand as gaps about as tall, so the scrollbar is right and the list opens as fast as a short one
 * (docs/developers/speed.md). What has been drawn stays drawn.
 */

/** A list of up to this many rows is drawn whole. */
export const DRAW_ALL = 150;
/** Rows drawn together. */
export const STRETCH = 40;

/** Every long list on screen, so that something that needs all its rows at once can have them. */
const lists = new Set<() => void>();
/** Draws every row of every long list now, before something that reads them off the page (a range chosen with Shift). */
export const drawAllRows = (): void => { if (lists.size > 0) flushSync(() => { for (const all of lists) all(); }); };

/** The stretches drawn before anything is scrolled: the first of the page, and the one with the row that is chosen. */
export function drawnFirst(count: number, before: number, keep: number): number[] {
  const first = before < STRETCH && count > 0 ? [0] : [];
  return keep >= 0 && keep < count && !(first.length && keep < STRETCH) ? [...first, Math.floor(keep / STRETCH)] : first;
}

/** What the list scrolls in: a margin round the window alone counts for nothing inside it. A box that may scroll but is
 *  as tall as what it holds is not it: the gaps would all be in it at once. */
function scrollerOf(el: Element): Element | null {
  for (let up = el.parentElement; up; up = up.parentElement) if (up.clientHeight < up.scrollHeight && /auto|scroll/.test(getComputedStyle(up).overflowY)) return up;
  return null;
}

function Gap({ height, onNear }: { height: number; onNear: () => void }) {
  const el = useRef<HTMLLIElement>(null);
  const near = useRef(onNear);
  near.current = onNear;
  useEffect(() => {
    if (!el.current || typeof IntersectionObserver === 'undefined') { near.current(); return undefined; }
    const seen = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) near.current(); }, { root: scrollerOf(el.current), rootMargin: '1000px 0px' });
    seen.observe(el.current);
    return () => seen.disconnect();
  }, []);
  return <li ref={el} className="long-gap" role="presentation" aria-hidden="true" style={{ height }} />;
}

export function LongRows<T>({ items, row, height, keep = -1, before = 0, total = items.length }: {
  items: readonly T[]; row: (item: T, index: number) => ReactNode;
  /** About how tall a row is, in pixels. */
  height: number;
  /** A row that is always drawn: the one chosen, so it can be scrolled to. */
  keep?: number;
  /** For a page of several lists: how many rows stand above this one, and how many the page has. */
  before?: number; total?: number;
}) {
  const drawn = useRef(new Set<number>());
  const everything = useRef(false);
  const [, again] = useReducer((n: number) => n + 1, 0);
  const long = total > DRAW_ALL;
  useLayoutEffect(() => {
    if (!long) return undefined;
    const all = () => { everything.current = true; again(); };
    lists.add(all);
    return () => { lists.delete(all); };
  }, [long]);
  // The rows are one flat list, drawn or not, so a row keeps what it holds (the keyboard, words half typed) as rows come and go above it.
  if (!long || everything.current) return <>{items.map(row)}</>;
  for (const s of drawnFirst(items.length, before, keep)) drawn.current.add(s);
  const shown: ReactNode[] = [];
  for (let from = 0, s = 0; from < items.length; from += STRETCH, s++) {
    const to = Math.min(items.length, from + STRETCH);
    if (drawn.current.has(s)) for (let i = from; i < to; i++) shown.push(row(items[i]!, i));
    else shown.push(<Gap key={`gap ${s}`} height={(to - from) * height} onNear={() => { drawn.current.add(s); again(); }} />);
  }
  return <>{shown}</>;
}
