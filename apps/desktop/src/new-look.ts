import { useSyncExternalStore } from 'react';

/**
 * The new look (docs/design/guide.md, The top bar): one row at the top, Ask in a small box, comments beside their words
 * and the app's colour behind the page. On from the start in the apps named here; the others keep the tabs until each is
 * moved over. View can turn it off. Kept on this device.
 */
const KEY = 'mobius.look.new';
const CHANGED = 'mobius:new-look';

/** The apps that have the new look when it is on. */
export const NEW_LOOK_APPS: ReadonlySet<string> = new Set(['docs', 'mail', 'messages', 'files', 'agent', 'browser', 'reader', 'photo', 'tasks', 'contacts', 'calendar', 'notes', 'passwords', 'money', 'health', 'maps', 'cards', 'forms', 'media', 'pdf', 'notebook', 'sheets', 'slides', 'wiki', 'database', 'studio', 'video', 'recorder', 'canvas', 'design', 'motion', 'code', 'publish', 'views', 'type', 'rooms', 'circuits', 'skills', 'scene', 'cad', 'board', 'terminal']);

/** Those with nothing of their own to undo: their bar has no Undo and Redo. */
export const NO_UNDO_APPS: ReadonlySet<string> = new Set(['mail', 'messages', 'files', 'agent', 'browser', 'reader', 'passwords', 'media', 'recorder', 'skills', 'terminal']);

export function newLookOn(): boolean {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
}

export function setNewLook(on: boolean): void {
  try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '0'); } catch { /* not remembered */ }
  window.dispatchEvent(new Event(CHANGED));
}

const watch = (heard: () => void) => {
  window.addEventListener(CHANGED, heard);
  window.addEventListener('storage', heard);
  return () => { window.removeEventListener(CHANGED, heard); window.removeEventListener('storage', heard); };
};

export const useNewLook = (): boolean => useSyncExternalStore(watch, newLookOn, () => true);
