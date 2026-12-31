import { useSyncExternalStore } from 'react';
import type { NotesState } from './useNotes';

/**
 * The work of the space showing, while the Desk is on (window/desk/useSpaceApp.ts says it): an app with nothing open
 * then shows that space's own files, and opens no other space's by itself. Null everywhere else.
 */
export interface OwnWork { name: string; holds: (kind: NotesState['kind'] | 'sheets', path: string) => boolean }
let own: OwnWork | null = null;
const heard = new Set<() => void>();
export const ownWork = (): OwnWork | null => own;
export function setOwnWork(next: OwnWork | null): void { own = next; for (const h of heard) h(); }
export const useOwnWork = (): OwnWork | null => useSyncExternalStore((h) => { heard.add(h); return () => { heard.delete(h); }; }, ownWork, () => null);
/** Whether an app may open a file on its own: not one from outside the space showing. */
export const mayOpen = (kind: NotesState['kind'] | 'sheets', path: string): boolean => own === null || own.holds(kind, path);
