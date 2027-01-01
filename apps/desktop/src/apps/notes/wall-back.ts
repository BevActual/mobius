import { useStepBack } from '../../ui';
import { OPEN_SOURCE_EVENT } from '../../mobius/second-look';
import type { HubTarget } from '../../common/work/search-hub';
import { leaving } from '../../common/library/wall-motion';

/** What was opened from the wall of notes, and what goes back to its card there, by the card's key. */
export const wallWay: { out: string | null; back: string | null } = { out: null, back: null };

/** A deck or a page of Knowledge opened from the wall steps back to it. Opened from anywhere else, it steps back to the Desk. */
export function useBackToWall(app: 'cards' | 'wiki', path: string | undefined): void {
  const key = path === undefined ? null : `${app}/${path}`;
  useStepBack(app, key !== null && wallWay.out === key ? { label: 'Notes', run: () => {
    wallWay.back = key;
    leaving(key, document.querySelector('.stage'));
    window.dispatchEvent(new CustomEvent<HubTarget>(OPEN_SOURCE_EVENT, { detail: { app: 'open', id: 'notes' } }));
  } } : null);
}
