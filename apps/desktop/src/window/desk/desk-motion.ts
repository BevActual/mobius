import { FADE_MS } from '../../common/basics/motion';

/** The one curve things on the Desk move on: a spring with no bounce, at rest within half a second. */
const SPRING = (() => {
  const w = 9.5, at = (t: number) => 1 - (1 + w * t) * Math.exp(-w * t), end = at(1);
  return `linear(${Array.from({ length: 25 }, (_, i) => (at(i / 24) / end).toFixed(4)).join(', ')})`;
})();
const SPRING_MS = 480;

const cards = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-thing]')];
export type Places = Map<string, DOMRect>;

/** Where each card stands now, to move from there. */
export const placesOf = (root: HTMLElement | null): Places => new Map(root ? cards(root).map((el) => [el.dataset.thing!, el.getBoundingClientRect()] as const) : []);

/**
 * The other view has just been drawn: a card that is in both goes from where it was to where it is, and the rest fade in.
 * With Reduce Motion everything only fades.
 */
export function moveOn(root: HTMLElement | null, from: Places): void {
  if (!root || typeof root.animate !== 'function' || document.visibilityState === 'hidden') return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A list that scrolls would cut off what comes from outside it.
  if (!still && from.size) root.animate([{ overflow: 'visible' }, { overflow: 'visible' }], { duration: SPRING_MS });
  const moved = new Set<HTMLElement>();
  for (const el of still ? [] : cards(root)) {
    const was = from.get(el.dataset.thing!), now = el.getBoundingClientRect();
    if (!was || !now.width || !was.width) continue;
    moved.add(el);
    // From an app, the card alone was the window: its name and an icon on it would be as large as a page.
    const card = was.width > now.width * 1.6 ? el.querySelector('.dk-card') : null;
    for (const rest of card ? el.querySelectorAll('.dk-name, .dk-web') : []) rest.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: SPRING_MS, easing: 'linear' });
    (card ?? el).animate([{ transformOrigin: '0 0', transform: `translate(${was.left - now.left}px, ${was.top - now.top}px) scale(${was.width / now.width})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: SPRING_MS, easing: SPRING });
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-thing], [data-fades]')) if (!moved.has(el)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS * 2, easing: 'linear' });
}

let kept: { rect: DOMRect; at: number } | null = null;
/** The card in Mobius's spot is about to be kept: it goes from there to its place in the row. */
export function keepLeaving(el: HTMLElement | null): void { const rect = el?.getBoundingClientRect(); kept = rect?.width ? { rect, at: performance.now() } : null; }

/**
 * The widgets have just been drawn: each goes from where it was (`was`, measured from the corner of the row) to where it is,
 * and one just kept comes from the spot. Gives back where they are now.
 */
export function moveWidgets(row: HTMLElement | null, was: ReadonlyMap<string, DOMRect>): Map<string, DOMRect> {
  const now = new Map<string, DOMRect>();
  if (!row) return now;
  const corner = row.getBoundingClientRect(), from = kept && performance.now() - kept.at < 1500 ? kept.rect : null;
  const still = typeof row.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const el of row.querySelectorAll<HTMLElement>('[data-widget]')) {
    // Its place in the layout, which one still on its way has already.
    const id = el.dataset.widget!, at = new DOMRect(el.offsetLeft - row.offsetLeft, el.offsetTop - row.offsetTop, el.offsetWidth, el.offsetHeight);
    now.set(id, at);
    const before = was.get(id) ?? (from && el === row.lastElementChild ? new DOMRect(from.left - corner.left, from.top - corner.top, from.width, from.height) : null);
    if (still || !before || (Math.abs(before.left - at.left) < 1 && Math.abs(before.top - at.top) < 1)) continue;
    el.animate([{ transform: `translate(${before.left - at.left}px, ${before.top - at.top}px)` }, { transform: 'none' }], { duration: SPRING_MS, easing: SPRING });
  }
  if (from && row.lastElementChild && !was.has((row.lastElementChild as HTMLElement).dataset.widget!)) kept = null;
  return now;
}

/** The answer on the Desk becomes a page: the messages go from where they were to where they are, and the page comes in around them. */
export function growFrom(el: HTMLElement | null, was: DOMRect | null): void {
  if (!el || !was || typeof el.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const now = el.getBoundingClientRect();
  el.animate([{ transform: `translate(${was.left + was.width / 2 - now.left - now.width / 2}px, ${was.bottom - now.bottom}px)` }, { transform: 'none' }], { duration: STEP_MS, easing: SPRING });
}

let hand: { rect: DOMRect; at: number } | null = null;
/** The thread on the Desk is about to come along beside a thing opened from it. */
export function handLeaving(): void {
  const rect = document.querySelector('.dk-hand:not([hidden]) .dk-thread')?.getBoundingClientRect();
  hand = rect?.width ? { rect, at: performance.now() } : null;
}
/** It is now the panel at the right: it goes there from where the thread was, in front of the thing that grows beside it. */
export function besideNow(): void {
  const was = hand, el = document.querySelector<HTMLElement>('.dock.right');
  hand = null;
  if (!was || !el || performance.now() - was.at > 1000 || typeof el.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const now = el.getBoundingClientRect();
  if (now.width) el.animate([{ opacity: 1, transform: `translateX(${Math.min(0, was.rect.right - now.right)}px)` }, { opacity: 1, transform: 'none' }], { duration: STEP_MS, easing: SPRING });
}

/** A panel that opened where it is, or folded again: its edge goes from where it was, and what is new comes in under it. */
export function grewFrom(el: HTMLElement | null, was: DOMRect | null): void {
  if (!el || !was || typeof el.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const now = el.getBoundingClientRect(), left = Math.max(0, was.left - now.left), foot = Math.max(0, now.bottom - was.bottom);
  if (left || foot) el.animate([{ clipPath: `inset(-40px -40px ${foot}px ${left}px round 14px)` }, { clipPath: 'inset(-40px -40px -40px -40px round 14px)' }], { duration: STEP_MS, easing: SPRING });
}

// ---- Stepping from an app to the Desk and into one: the real thing goes between its card and the whole window.
const STEP_MS = 420;
/** Where an app is drawn: under the bar, beside the list while there is one. */
const stage = () => document.querySelector('.stage')?.getBoundingClientRect();
let left: { key: string; rect: DOMRect; at: number } | null = null;

/** The app showing `key` is about to give way to the Desk. */
export function leaving(key: string | null): void {
  const rect = stage();
  left = key && rect ? { key, rect, at: performance.now() } : null;
}
/** What the Desk has just come from: its card starts at the size the app had. */
export function cameFrom(): Places {
  const was = left;
  return was && performance.now() - was.at < 1000 ? new Map([[was.key, was.rect]]) : new Map();
}

/**
 * The card of `key` on the Desk grows into its app: the page itself comes up from the card's place, and the card fades
 * over it while both are still small. A web page is drawn by the Browser over the window and cannot be moved, so only
 * its card grows. With Reduce Motion, nothing moves.
 */
export function growInto(key: string): void {
  const card = cards(document.body).find((el) => el.dataset.thing === key)?.querySelector<HTMLElement>('.dk-card');
  if (!card || typeof card.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = card.getBoundingClientRect(), web = card.dataset.app === 'browser';
  const grown = document.createElement('div');
  grown.className = 'dk dk-grown';
  grown.setAttribute('aria-hidden', 'true');
  grown.inert = true;
  Object.assign(grown.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  grown.append(card.cloneNode(true));
  document.body.append(grown);
  // The app is there, and the panel beside it, once this press has been drawn.
  requestAnimationFrame(() => {
    const page = document.querySelector<HTMLElement>('.stage'), to = page?.getBoundingClientRect();
    if (!page || !to?.width) { grown.remove(); return; }
    const scale = from.width / to.width, move = `translate(${from.left - to.left}px, ${from.top - to.top}px)`;
    if (!web) page.animate([
      { transformOrigin: '0 0', transform: `${move} scale(${scale})`, clipPath: `inset(0 0 ${Math.max(0, to.height - from.height / scale)}px 0 round ${16 / scale}px)` },
      { transformOrigin: '0 0', transform: 'none', clipPath: 'inset(0 0 0 0 round 0px)' },
    ], { duration: STEP_MS, easing: SPRING });
    grown.animate([{ transform: 'none' }, { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${1 / scale})` }], { duration: STEP_MS, easing: SPRING, fill: 'both' });
    const gone = grown.animate([{ opacity: 1 }, { opacity: 0, offset: web ? 1 : 0.3 }, { opacity: 0 }], { duration: STEP_MS, easing: 'linear', fill: 'both' });
    gone.onfinish = gone.oncancel = () => grown.remove();
  });
}
