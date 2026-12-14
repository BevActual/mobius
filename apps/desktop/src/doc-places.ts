/**
 * Where you were in a document: how far down, and what was chosen. Kept while Mobius is open, so going back to a
 * document (by its work tab, the launcher, its app's list) shows it as it was left, not from its top.
 */
export interface DocPlace { top: number; from: number; to: number }

const MAX_PLACES = 200;
const places = new Map<string, DocPlace>();

/** `key` names the document across apps: "docs:Work/Plan.md". */
export function notePlace(key: string, place: DocPlace): void {
  places.delete(key);
  places.set(key, place);
  if (places.size > MAX_PLACES) places.delete(places.keys().next().value as string);
}

/** The place kept, fitted to a document `size` long now (it may have been changed since). */
export function placeOf(key: string, size: number): DocPlace | null {
  const p = places.get(key);
  if (!p) return null;
  const fit = (n: number) => Math.max(1, Math.min(Math.round(n), Math.max(1, size - 1)));
  return { top: Math.max(0, p.top), from: fit(p.from), to: fit(p.to) };
}

export function forgetPlaces(): void { places.clear(); }
