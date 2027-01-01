/**
 * Folding the piano roll (Live 12 manual, 10.3 "Fold" and 10.5.1 "Fold to Scale"): the notes editor shows every key,
 * only the keys its notes are on, or only the song's key's notes (with any note outside the key still shown, so no
 * note is hidden).
 */

export type RollFold = 'off' | 'notes' | 'scale';

export const ROLL_FOLDS: readonly { value: RollFold; label: string; detail: string }[] = [
  { value: 'off', label: 'Show every key', detail: 'All the rows' },
  { value: 'notes', label: 'Fold to notes', detail: 'Only the keys the notes are on' },
  { value: 'scale', label: 'Fold to scale', detail: 'Only the song key’s notes' },
];

/**
 * The pitches the roll shows, top first, from `top` down to `bottom`: all of them, or folded. `inKey` holds the key's
 * pitch classes (0 C to 11 B) and `used` the pitches notes are on. Folded to notes with no notes, every key shows.
 */
export function foldedRows(top: number, bottom: number, fold: RollFold, inKey: ReadonlySet<number>, used: readonly number[]): number[] {
  const all = Array.from({ length: top - bottom + 1 }, (_, i) => top - i);
  if (fold === 'off') return all;
  const on = new Set(used);
  if (fold === 'notes') return on.size > 0 ? all.filter((p) => on.has(p)) : all;
  return all.filter((p) => inKey.has(((p % 12) + 12) % 12) || on.has(p));
}
