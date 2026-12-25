import { useLayoutEffect, useRef, type RefObject } from 'react';
import { FADE_MS, GROW_MS } from './motion';

/**
 * What Mobius has just made is seen arriving, instead of being there all at once: each thing grows from where it
 * belongs, one after another, under a light tint that fades. The rule is in docs/design/guide.md, Motion.
 *
 * The things are real from the first frame: they can be pressed and read, and nothing waits for this to end. It leaves
 * nothing behind on them, so a row scrolled away and back does not play again.
 */

/**
 * How a thing arrives:
 * - `row`: a row in a list opens to its height, so the rows under it make room.
 * - `down`: what has a length in time drawn downward (an event in a day) opens from its start.
 * - `across`: the same drawn sideways (a clip, a bar on a timeline).
 * - `card`: a card, a slide or a picture settles from a little smaller.
 * - `words`: a paragraph, heading or list in a page comes down into its place.
 * - `cell`: what can't change size (a cell in a table) keeps its lines while its words fade in, under a stronger tint.
 */
export type Arrival = 'row' | 'down' | 'across' | 'card' | 'words' | 'cell';

const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
/** Between one thing and the next, when there are few. */
const GAP_MS = 60;
/** From the first thing starting to the last one starting: however many there are, all have arrived by 700ms. */
const SPREAD_MS = 450;
/** The tint outlasts the movement, so the eye finds what is new. */
const TINT_MS = 900;
const tintOf = (as: Arrival) => `color-mix(in srgb, var(--mobius) ${as === 'cell' ? 26 : 16}%, transparent)`;
/** A result lands a moment after the work that made it is over: read from disk, worked out, drawn. */
const LANDING_MS = 3000;

const unseen = () => document.visibilityState === 'hidden' && !document.documentElement.hasAttribute('data-motion-always');
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

let working = false;
let stopped = -Infinity;
/** Told by the window whenever Mobius starts or stops working, in any conversation. */
export function mobiusWorks(now: boolean): void {
  if (working && !now) stopped = performance.now();
  working = now;
}
/** Whether what turns up now can be Mobius's: it is working, or finished a moment ago. */
export const landing = (): boolean => working || performance.now() - stopped < LANDING_MS;

/** How long after one of `count` things the next one starts. What is drawn from the same numbers keeps this beat too. */
export const arriveGap = (count: number): number => Math.min(GAP_MS, SPREAD_MS / Math.max(1, count - 1));

function framesOf(el: HTMLElement, as: Arrival): Keyframe[] {
  switch (as) {
    case 'row': {
      const css = getComputedStyle(el);
      return [
        { opacity: 0, overflow: 'clip', height: '0px', minHeight: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px' },
        { opacity: 1, overflow: 'clip', height: css.height, minHeight: css.minHeight, paddingTop: css.paddingTop, paddingBottom: css.paddingBottom, marginTop: css.marginTop, marginBottom: css.marginBottom },
      ];
    }
    // (Open to a little past its edges, so its shadow and outline are not cut off and then back at the end.)
    case 'down': return [{ opacity: 0, clipPath: 'inset(-8px -8px 100% -8px)' }, { opacity: 1, clipPath: 'inset(-8px)' }];
    case 'across': return [{ opacity: 0, clipPath: 'inset(-8px 100% -8px -8px)' }, { opacity: 1, clipPath: 'inset(-8px)' }];
    // `scale` and `translate`, not `transform`: a thing turned or placed by its own transform keeps it.
    case 'card': return [{ opacity: 0, scale: '0.96' }, { opacity: 1, scale: '1' }];
    case 'words': return [{ opacity: 0, translate: '0 -8px' }, { opacity: 1, translate: '0 0' }];
    // (Not its opacity: its lines would go too, and leave a hole in the table.)
    case 'cell': return [{ color: 'transparent', offset: 0 }];
  }
}

const inView = (el: Element): el is HTMLElement => {
  if (typeof (el as HTMLElement).animate !== 'function') return false;
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth;
};

/**
 * Plays the arrival of `things`, in the order given; those in a list of their own come together (the cells of a sheet's
 * row). Call it before they are first painted (a layout effect, or straight after putting them on the page), or they
 * are seen, gone, and seen again. Those out of view are left alone. Under Reduce Motion they fade in together; with the
 * window not shown nothing happens.
 */
export function arrive(things: Iterable<Element | readonly Element[]>, as: Arrival): void {
  if (unseen()) return;
  const seen = [...things].map((one) => (one instanceof Element ? [one] : one).filter(inView)).filter((one) => one.length > 0);
  if (reduced()) {
    for (const el of seen.flat()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'linear' });
    return;
  }
  // Every size is read before anything moves: an arrival changes the layout under the next one.
  const gap = arriveGap(seen.length);
  const parts = seen.flatMap((one, i) => one.map((el) => ({ el, frames: framesOf(el, as), delay: gap * i })));
  for (const { el, frames, delay } of parts) {
    el.animate(frames, { duration: GROW_MS, delay, easing: EASE, fill: 'backwards' });
    // To whatever its own color is, which may be a tint of its own while it waits to be kept.
    el.animate([{ backgroundColor: tintOf(as), offset: 0 }], { duration: TINT_MS, delay, easing: 'linear', fill: 'backwards' });
  }
}

/** Which of `ids` were not in `before`. */
export const newIn = (before: ReadonlySet<string>, ids: Iterable<string>): string[] => [...new Set(ids)].filter((id) => !before.has(id));

/**
 * Plays the arrival of what Mobius makes in a view, as it turns up. `ids` are the things it has made there (its events,
 * tasks, cells), and `find` gives the element of one. `where` is what is open (a file's path, a week): what is already
 * there when it opens does not play, and nor does anything that turns up while Mobius is not at work.
 */
export function useArrivals(root: RefObject<HTMLElement | null>, where: string | null, ids: ReadonlySet<string>, as: Arrival, find: (root: HTMLElement, id: string) => Element | null): void {
  const known = useRef<{ where: string | null; ids: ReadonlySet<string> } | null>(null);
  useLayoutEffect(() => {
    const before = known.current;
    known.current = { where, ids };
    if (!root.current || !before || before.where !== where || before.ids === ids || !landing()) return;
    const made = newIn(before.ids, ids).map((id) => find(root.current!, id)).filter((el) => el !== null);
    // In the order they stand on the page, whatever order they were made in.
    made.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    arrive(made, as);
  });
}

/** Which blocks of a page (by place) are new in it: not there before, nor one that was and has only grown at its end. */
export function newBlocks(before: ReadonlySet<string>, now: readonly string[]): number[] {
  const still = new Set(now);
  const gone = [...before].filter((words) => !still.has(words));
  return now.flatMap((words, i) => (before.has(words) || gone.some((was) => words.startsWith(was)) ? [] : [i]));
}

const wordsOf = (block: Element) => (block.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * Runs `put`, which puts a page's text as Mobius left it into the editor, and plays the arrival of the blocks that were
 * not there before. A paragraph that only grew at its end (Mobius is still writing it) stays as it is, so it does not
 * blink with each line.
 */
export function arriveInPage(page: HTMLElement, put: () => void): void {
  if (!landing() || unseen()) { put(); return; }
  // (The answers under a change, and the words it took out, are marks on the page, not its text.)
  const blocks = () => [...page.children].filter((el) => !el.matches('.doc-change, .doc-change-old')).map((el) => ({ el, words: wordsOf(el) })).filter((b) => b.words);
  const before = new Set(blocks().map((b) => b.words));
  put();
  const now = blocks();
  arrive(newBlocks(before, now.map((b) => b.words)).map((i) => now[i]!.el), 'words');
}
