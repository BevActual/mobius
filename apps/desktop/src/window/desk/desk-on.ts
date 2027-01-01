import { useSyncExternalStore } from 'react';

/**
 * Whether the Desk stands in place of the old Home (docs/design/desk.md): always, for everyone. The old one has no way in
 * left; only window tests written for it still turn it on, by this key (e2e/harness.ts), until each is moved over and
 * the old Home's code goes.
 */
const TESTS_KEY = 'mobius.tests.old-home';
const CHANGED = 'mobius:tests-old-home';

export function deskOn(): boolean {
  try { return localStorage.getItem(TESTS_KEY) !== '1'; } catch { return true; }
}

/** The apps with no side bar while the Desk is on. The others follow (docs/design/desk.md, Build order). */
export const NO_SIDE_APPS: ReadonlySet<string> = new Set([
  'docs', 'sheets', 'slides', 'mail', 'calendar', 'photo',
  'messages', 'contacts', 'passwords', 'tasks', 'notes', 'files', 'money', 'health', 'maps', 'database', 'forms', 'board', 'publish', 'recorder', 'reader', 'wiki', 'cards', 'pdf', 'views', 'media', 'type', 'notebook', 'research',
  'browser', 'code', 'scene', 'cad', 'circuits', 'rooms', 'studio', 'video', 'canvas', 'design', 'motion', 'terminal', 'skills',
]);

const watch = (heard: () => void) => {
  window.addEventListener(CHANGED, heard);
  window.addEventListener('storage', heard);
  return () => { window.removeEventListener(CHANGED, heard); window.removeEventListener('storage', heard); };
};
export const useDeskOn = (): boolean => useSyncExternalStore(watch, deskOn, () => true);
