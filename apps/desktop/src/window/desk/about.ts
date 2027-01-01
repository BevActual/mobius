import { createContext } from 'react';
import type { MadeCard } from '@mobius/shared';
import { shownCard } from '../../mobius/made-in';
import type { Item } from '../../mobius/conversation';
import { calm, canMove, EASE_SPRING, springAt } from '../../common/basics/spring';

/** Asking about a card on the Desk (docs/design/desk.md, "A card grows into its answer"): which one, and how it goes there and back. */

/** The card the answer over the Desk has grown out of, by its `data-glide`: it is there and not in its place. */
export const TakenContext = createContext<string | null>(null);

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const sameTitle = (a: string, b: string): boolean => plain(a).trim() === plain(b).trim();

/** Words too common to say which card is meant. */
const COMMON = new Set(['about', 'after', 'before', 'budget', 'calendar', 'could', 'email', 'event', 'events', 'every', 'first', 'launch', 'march', 'april', 'meeting', 'month', 'night', 'notes', 'other', 'price', 'prices', 'project', 'should', 'tasks', 'their', 'there', 'these', 'thing', 'things', 'today', 'tomorrow', 'which', 'would', 'january', 'february', 'august', 'september', 'october', 'november', 'december', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
const wordsIn = (s: string) => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The one card a question names: by its whole title, or by a word of it that no other has. Two that fit are none. */
export function namedIn<T extends { title: string }>(question: string, cards: readonly T[]): T | null {
  const asked = wordsIn(question), line = ` ${asked.join(' ')} `;
  const whole = cards.filter((c) => { const t = wordsIn(c.title); return t.length > 1 && line.includes(` ${t.join(' ')} `); });
  const found = whole.length > 0 ? whole : cards.filter((c) => wordsIn(c.title).some((t) => t.length > 4 && !COMMON.has(t) && asked.includes(t)));
  return found.length === 1 ? found[0]! : null;
}

/** The card as the last answer would have it: shown again under its own title, and not the same as it is. */
export function changedCard(items: readonly Item[], title: string, card: MadeCard | undefined): MadeCard | null {
  const last = items.slice(items.findLastIndex((i) => i.kind === 'user') + 1).flatMap((i) => shownCard(i) ?? []).findLast((c) => sameTitle(c.title, title));
  return last && JSON.stringify({ ...last, title: '' }) !== JSON.stringify({ ...card, title: '' }) ? last : null;
}

const MS = 520;
/** The Desk's own card, in its place. */
const placeOf = (key: string): HTMLElement | null => {
  const at = document.querySelector<HTMLElement>(`.dk-page [data-glide="${CSS.escape(key)}"]`);
  return at?.querySelector<HTMLElement>(':scope > .dk-panel') ?? at;
};
/** A card at one place and size, seen from another. */
const at = (r: DOMRect, from: DOMRect, borderRadius: string) => ({ transform: `translate(${r.left - from.left}px, ${r.top - from.top}px)`, width: `${r.width}px`, height: `${r.height}px`, borderRadius });

/** The card opens up into the answer from where it stood. It really widens, so what is in it stays in order on the way. */
export function growOut(el: HTMLElement | null, key: string): void {
  const card = el?.querySelector<HTMLElement>('.dk-about-card'), from = placeOf(key), was = from?.getBoundingClientRect(), now = card?.getBoundingClientRect();
  if (!el || !card || !from || !was?.width || !now?.width || !canMove() || calm()) return;
  // Its room in the answer is kept meanwhile, so what is under it stays still.
  el.style.minHeight = `${now.height}px`;
  const size = ({ width, height, borderRadius }: ReturnType<typeof at>) => ({ width, height, borderRadius });
  const run = card.animate([size(at(was, now, getComputedStyle(from).borderRadius)), size(at(now, now, getComputedStyle(card).borderRadius))], { duration: MS, easing: EASE_SPRING });
  // The question comes in under it while it is on its way and moves where it is going, so the way is taken anew each frame.
  const follow = () => {
    if (run.playState !== 'running') return;
    const to = el.getBoundingClientRect(), left = springAt(1, 0, Number(run.currentTime ?? MS) / 1000).x;
    card.style.transform = `translate(${(was.left - to.left) * left}px, ${(was.top - to.top) * left}px)`;
    requestAnimationFrame(follow);
  };
  follow();
  run.onfinish = run.oncancel = () => { el.style.minHeight = ''; card.style.transform = ''; };
  el.parentElement?.querySelector('.dk-thread-head')?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: MS, easing: 'linear' });
}

/** The answer is about to be put away: what had grown out of the card folds back into it, once the Desk is drawn without it. */
export function foldBack(desk: HTMLElement | null, key: string | null): void {
  const el = desk?.querySelector<HTMLElement>('.dk-about-card'), was = el?.getBoundingClientRect();
  if (!desk || !el || !key || !was?.width || !canMove() || calm()) return;
  const ghost = el.cloneNode(true) as HTMLElement, radius = getComputedStyle(el).borderRadius;
  queueMicrotask(() => {
    const card = placeOf(key), to = card?.getBoundingClientRect(), from = desk.getBoundingClientRect();
    if (!desk.isConnected || !card || !to?.width || to.top > window.innerHeight) return;
    for (const one of ghost.querySelectorAll('[id]')) one.removeAttribute('id');
    ghost.classList.add('dk-ghost-about');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    Object.assign(ghost.style, { left: `${was.left - from.left}px`, top: `${was.top - from.top}px` });
    desk.append(ghost);
    // It stays whole until it is all but there, and only then gives way to the card itself.
    const how = { duration: MS, easing: EASE_SPRING }, there = at(to, was, getComputedStyle(card).borderRadius);
    const run = ghost.animate([at(was, was, radius), there], { ...how, fill: 'forwards' });
    ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.97 }, { opacity: 0 }], { ...how, fill: 'forwards' });
    card.animate([{ opacity: 0 }, { opacity: 0, offset: 0.96 }, { opacity: 1, offset: 0.97 }, { opacity: 1 }], how);
    run.onfinish = run.oncancel = () => ghost.remove();
  });
}
