import { useSyncExternalStore } from 'react';

/*
 * Look, pressed for a change that waits for Keep: the app goes to the change each time. Opened any other way, a page that
 * has shown its change stays where it was left. One ask at a time, and it waits until the app has read the change.
 */
let file: string | null = null;
let count = 0;
const heard = new Set<() => void>();

/** Look was pressed for the change in this workspace file. */
export function askToLook(path: string): void {
  file = path;
  count += 1;
  heard.forEach((tell) => tell());
}
export const lookAsked = (path: string): boolean => file === path;
/** The change is in view: coming back later keeps the place. */
export function lookShown(path: string): void { if (file === path) file = null; }

const listen = (tell: () => void) => { heard.add(tell); return () => { heard.delete(tell); }; };
/** How often Look was pressed, so that a page already open hears it too. */
export const useLooks = (): number => useSyncExternalStore(listen, () => count);
