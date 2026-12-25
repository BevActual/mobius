/**
 * A word goal for a document, as Scrivener's and Ulysses' writing targets: the count under the title reads "640 of
 * 1500 words" with a line filling toward it. Kept per document on this device, by its path.
 */
const KEY = 'mobius.docs.goals';
export const MOST_GOAL = 1_000_000;

function all(): Record<string, number> {
  try { const v = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown; return v && typeof v === 'object' ? v as Record<string, number> : {}; } catch { return {}; }
}

/** The document's word goal, or null when it has none. */
export function wordGoal(path: string | null | undefined): number | null {
  if (!path) return null;
  const n = all()[path];
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.min(MOST_GOAL, Math.round(n)) : null;
}

/** Sets (or, with null, takes off) the document's word goal. */
export function setWordGoal(path: string, goal: number | null): void {
  const next = all();
  if (goal && goal > 0) next[path] = Math.min(MOST_GOAL, Math.round(goal)); else delete next[path];
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Not kept. */ }
}

/** How far along the goal is, 0 to 1. */
export const goalShare = (words: number, goal: number) => Math.max(0, Math.min(1, goal > 0 ? words / goal : 0));
