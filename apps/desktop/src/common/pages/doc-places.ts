/**
 * Where you were in a document: how far down, and what was chosen. Kept (useKeptPlace.ts), so going back to a
 * document (by its work tab, the launcher, its app's list) shows it as it was left, not from its top.
 */
export interface DocPlace { top: number; from: number; to: number }

const MAX_PLACES = 200;
const places = new Map<string, unknown>();

/** `key` names the document across apps: "docs:Work/Plan.md". */
export function notePlace(key: string, place: DocPlace): void { noteView(key, place); }

/** The same for an app whose place is not a run of text (a sheet's cells): whatever it needs to show it as it was. */
export function noteView<T>(key: string, view: T): void {
  places.delete(key);
  places.set(key, view);
  if (places.size > MAX_PLACES) places.delete(places.keys().next().value as string);
}
export function viewOf<T>(key: string): T | null { return (places.get(key) as T | undefined) ?? null; }

const KEPT = 'mobius.places';
const kept = (): Array<[string, unknown]> => { try { const all = JSON.parse(window.localStorage.getItem(KEPT) ?? '[]') as unknown; return Array.isArray(all) ? all.filter((e): e is [string, unknown] => Array.isArray(e) && typeof e[0] === 'string') : []; } catch { return []; } };
/** `noteView`, kept over a restart too (per device). For a small view, such as the slide a deck was left on. */
export function keepView<T>(key: string, view: T): void {
  noteView(key, view);
  try { window.localStorage.setItem(KEPT, JSON.stringify([...kept().filter(([k]) => k !== key), [key, view]].slice(-MAX_PLACES))); } catch { /* Kept while Mobius is open. */ }
}
export function keptView<T>(key: string): T | null { return viewOf<T>(key) ?? (kept().find(([k]) => k === key)?.[1] as T | undefined) ?? null; }

/** The place kept, fitted to a document `size` long now (it may have been changed since). */
export function placeOf(key: string, size: number): DocPlace | null {
  const p = keptView<DocPlace>(key);
  if (!p || typeof p !== 'object') return null;
  const fit = (n: number) => Math.max(1, Math.min(Math.round(n), Math.max(1, size - 1)));
  return { top: Math.max(0, p.top), from: fit(p.from), to: fit(p.to) };
}

export function forgetPlaces(): void { places.clear(); }
