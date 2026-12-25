/**
 * Listening on this computer, as the words about it need to know: whether the hearing model chosen in Settings runs
 * here (then no sound leaves the computer), and whether it is listening on the processor now, which takes minutes.
 */
import { useEffect, useSyncExternalStore } from 'react';

let here = false;
let slow = false;
const told = new Set<() => void>();

/** `chosen` is the hearingModel preference: `gateway|model`, or `device|model` for the one on this computer. */
export function setHearing(chosen: string | undefined): void {
  here = chosen?.startsWith('device|') ?? false;
}
export const hearsHere = (): boolean => here;

export function setListeningSlow(now: boolean): void {
  if (slow === now) return;
  slow = now;
  for (const tell of told) tell();
}
export const listeningSlow = (): boolean => slow;

const watch = (tell: () => void): (() => void) => {
  told.add(tell);
  return () => { told.delete(tell); };
};

/** Draws again when listening turns slow or is done, so the step's words (activity.ts) are the ones for now. */
export function useListeningSlow(): boolean {
  useEffect(() => window.mobius.music?.onListeningNow?.((now) => setListeningSlow(now.slow)), []);
  return useSyncExternalStore(watch, listeningSlow, listeningSlow);
}
