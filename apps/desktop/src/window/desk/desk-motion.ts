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
  const moved = new Set<HTMLElement>();
  for (const el of still ? [] : cards(root)) {
    const was = from.get(el.dataset.thing!), now = el.getBoundingClientRect();
    if (!was || !now.width || !was.width) continue;
    moved.add(el);
    el.animate([{ transformOrigin: '0 0', transform: `translate(${was.left - now.left}px, ${was.top - now.top}px) scale(${was.width / now.width})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: SPRING_MS, easing: SPRING });
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-thing], [data-fades]')) if (!moved.has(el)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS * 2, easing: 'linear' });
}
