import { useSyncExternalStore } from 'react';

/**
 * Whether the Desk stands in place of Home (docs/design/desk.md). It is being built beside today's Mobius, so it is off
 * until someone turns it on: Ctrl+K, "Try the Desk". Kept on this device.
 */
const KEY = 'mobius.desk';
const CHANGED = 'mobius:desk';

export function deskOn(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setDesk(on: boolean): void {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* not remembered */ }
  window.dispatchEvent(new Event(CHANGED));
}

/** The apps with no side bar while the Desk is on. The others follow (docs/design/desk.md, Build order). */
export const NO_SIDE_APPS: ReadonlySet<string> = new Set([
  'docs', 'sheets', 'slides', 'mail', 'calendar', 'photo',
  'messages', 'contacts', 'passwords', 'tasks', 'notes', 'files', 'money', 'database', 'forms', 'board', 'publish', 'recorder', 'reader', 'wiki', 'cards', 'pdf', 'views', 'media', 'type', 'notebook', 'research',
  'browser', 'code', 'scene', 'cad', 'circuits', 'rooms', 'studio', 'video', 'canvas', 'design', 'motion', 'terminal', 'skills',
]);

const watch = (heard: () => void) => {
  window.addEventListener(CHANGED, heard);
  window.addEventListener('storage', heard);
  return () => { window.removeEventListener(CHANGED, heard); window.removeEventListener('storage', heard); };
};
export const useDeskOn = (): boolean => useSyncExternalStore(watch, deskOn, () => false);
