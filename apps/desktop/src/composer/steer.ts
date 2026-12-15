/** How close together two presses of Esc must be to stop Mobius. */
export const DOUBLE_ESCAPE_MS = 600;

/** This Esc, at `now`, follows the last one at `last` closely enough to count as Esc twice. */
export function isDoubleEscape(last: number, now: number): boolean {
  return last > 0 && now - last >= 0 && now - last <= DOUBLE_ESCAPE_MS;
}
