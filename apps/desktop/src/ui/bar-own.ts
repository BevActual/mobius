import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * What the app on screen puts in the bar's own places: a step back of its own at the top left (an open note goes back
 * to Notes first), and a name it draws itself (the Browser's address). Each is told with the app's id, so an app kept
 * open out of sight changes nothing.
 */
export interface StepBack { /** Where it goes, in a word or two: "Notes". */ label: string; run: () => void }

const steps = new Map<symbol, { app: string; step: StepBack }>();
const names = new Map<symbol, string>();
const heard = new Set<() => void>();
const say = () => heard.forEach((h) => h());
const on = (h: () => void) => { heard.add(h); return () => { heard.delete(h); }; };

/** Tells the bar of a step, or of a name, and gives what takes it back. */
export function putStep(app: string, step: StepBack): () => void { const id = Symbol('step'); steps.set(id, { app, step }); say(); return () => { steps.delete(id); say(); }; }
export function putName(app: string): () => void { const id = Symbol('name'); names.set(id, app); say(); return () => { names.delete(id); say(); }; }
export const stepOf = (app: string): StepBack | null => [...steps.values()].findLast((s) => s.app === app)?.step ?? null;
export const nameOf = (app: string): boolean => [...names.values()].includes(app);

/** While `step` is set and `app` is on screen, the button at the top left goes there. The keys for the Desk still go to the Desk, and the arrow beside it lists the space. */
export function useStepBack(app: string, step: StepBack | null): void {
  const run = useRef(step?.run);
  useEffect(() => { run.current = step?.run; });
  const label = step?.label;
  useEffect(() => {
    if (label === undefined) return undefined;
    return putStep(app, { label, run: () => run.current?.() });
  }, [app, label]);
}
export function useStepBackOf(app: string): StepBack | null {
  const read = () => stepOf(app);
  return useSyncExternalStore(on, read, read);
}

/** The app draws its own name in the bar while this is mounted (`OneBarName`). */
export function useOwnName(app: string): void {
  useEffect(() => putName(app), [app]);
}
export function useHasOwnName(app: string): boolean {
  const read = () => nameOf(app);
  return useSyncExternalStore(on, read, read);
}

/** A list an app has at its left now, told by `useSideList` (PanelLayout.tsx) while there is room for it. */
interface SideList { app: string; open: boolean; toggle: () => void; /** The app has places over the page as well (Mail's Mailboxes): they keep the dock's key, and the list has Alt+L. */ places: boolean }
const lists = new Map<symbol, SideList>();
const listOf = (app: string) => [...lists.values()].findLast((l) => l.app === app);
export function putSideList(app: string, open: boolean, toggle: () => void, places = false): () => void { const id = Symbol('list'); lists.set(id, { app, open, toggle, places }); say(); return () => { lists.delete(id); say(); }; }
export const sideListOf = (app: string): 'open' | 'folded' | null => { const l = listOf(app); return l ? (l.open ? 'open' : 'folded') : null; };
/** Folds the app's list away, or brings it back. False when it has none now, so the key can do what it did. */
export function toggleSideList(app: string, byDock = false): boolean { const l = listOf(app); if (!l || (byDock && l.places)) return false; l.toggle(); return true; }
export const hasPlacesToo = (app: string): boolean => listOf(app)?.places === true;
export function useSideListOf(app: string): 'open' | 'folded' | null {
  const read = () => sideListOf(app);
  return useSyncExternalStore(on, read, read);
}

/** How much of what runs up behind the bar is under it: the bar's own height, with the window's strip on it. */
export const barHeight = (el: Element | null): number => (el ? parseFloat(getComputedStyle(el).getPropertyValue('--bar-h')) || 0 : 0);
