import { useSyncExternalStore } from 'react';

/**
 * Which of Code's three ways of working is in front in the one-row bar: writing, what changed since the last commit, or
 * running it. The bar, the list at the left and the editor all follow it, so it is kept here and not in one of them.
 */
export type CodeWay = 'write' | 'changes' | 'run';
let now: CodeWay = 'write';
const heard = new Set<() => void>();
export function setCodePart(part: CodeWay): void {
  if (part === now) return;
  now = part;
  heard.forEach((h) => h());
}
const listen = (h: () => void) => { heard.add(h); return () => { heard.delete(h); }; };
export const useCodePart = (): CodeWay => useSyncExternalStore(listen, () => now);
