import { shotStart, speedOf, type Cut } from '../../common/media/cut-format';
import type { Piece } from './film-cuts';
import { GROW_MS } from '../../common/basics/motion';

/** The timeline closing up after something is cut out of it, so the eye sees what went. */

const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
/** Long enough to see where the gaps are. */
const HOLD_MS = 350;

/** How wide a second of the film was drawn before the cut. */
export interface Places { perSecond: number }
const blocks = (track: HTMLElement) => [...track.querySelectorAll<HTMLElement>('.video-shot')];

export function filmPlaces(track: HTMLElement | null | undefined, cut: Cut): Places | null {
  const last = track ? blocks(track).at(-1) : undefined;
  if (!track || !last || !cut.shots.length) return null;
  const total = shotStart(cut, cut.shots.length);
  return total > 0 ? { perSecond: (last.getBoundingClientRect().right - track.getBoundingClientRect().left) / total } : null;
}

/** Each piece starts where it was, as wide as it was, and moves up to the one before. With Reduce Motion it is just there. */
export function closeUp(track: HTMLElement | null | undefined, cut: Cut, pieces: readonly Piece[], were: Places | null): void {
  if (!track || !were || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const left = track.getBoundingClientRect().left;
  blocks(track).forEach((el, i) => {
    const shot = cut.shots[i], piece = pieces[i];
    if (!shot || !piece || typeof el.animate !== 'function') return;
    const box = el.getBoundingClientRect();
    const width = ((shot.out - shot.in) / speedOf(shot)) * were.perSecond;
    const from = `translateX(${piece.was * were.perSecond - (box.left - left)}px) scaleX(${width / Math.max(1, box.width)})`;
    el.animate([{ transform: from, transformOrigin: 'left' }, { transform: 'none', transformOrigin: 'left' }], { duration: GROW_MS * 2, delay: HOLD_MS, easing: EASE, fill: 'backwards' });
  });
}
