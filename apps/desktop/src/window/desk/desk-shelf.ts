import { useSyncExternalStore } from 'react';
import type { AppId } from '../../apps';

/**
 * The apps whose work is started and found on the Desk (docs/design/apps-and-the-desk.md): each has a shelf in All apps,
 * with what a new one can start from and what there is already. Such an app needs no page of its own for that.
 */
export const SHELVES = ['docs', 'sheets', 'slides'] as const;
export type ShelfApp = (typeof SHELVES)[number];
export const hasShelf = (app: AppId): app is ShelfApp => (SHELVES as readonly string[]).includes(app);

let shown: ShelfApp | null = null;
const heard = new Set<() => void>();
export const shelfNow = (): ShelfApp | null => shown;
/** The app whose shelf shows on the Desk, or none. */
export function showShelf(app: ShelfApp | null): void { shown = app; for (const h of heard) h(); }
export const useShelf = (): ShelfApp | null => useSyncExternalStore((h) => { heard.add(h); return () => { heard.delete(h); }; }, shelfNow, () => null);

/** Whether the app would open on something by itself: what was open in it last. */
export function lastIn(app: ShelfApp): boolean {
  try { return !!window.localStorage.getItem(`mobius.${app}.last`); } catch { return false; }
}
