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

/** What was closed on purpose, as "app key", the newest last: its app shows its shelf, and doesn't open it again by itself. */
const CLOSED = 'mobius.shelf.closed';
export function closedThings(): readonly string[] {
  try { const v: unknown = JSON.parse(window.localStorage.getItem(CLOSED) ?? '[]'); return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : []; } catch { return []; }
}
/** The list once `was` has become `now`: what went is closed, what is open again is not. */
export function closedAfter(closed: readonly string[], was: readonly string[], now: readonly string[]): readonly string[] {
  const gone = was.filter((k) => !now.includes(k)), kept = closed.filter((k) => !now.includes(k) && !gone.includes(k));
  return gone.length || kept.length !== closed.length ? [...kept, ...gone].slice(-60) : closed;
}
export function keepClosed(closed: readonly string[]): void {
  try { window.localStorage.setItem(CLOSED, JSON.stringify(closed)); } catch { /* Not remembered. */ }
}
