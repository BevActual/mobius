/** Mail's own choices kept on this computer, read by Mail and set in Settings › Apps › Mail. */

/** How long Send waits, with Undo, before a message goes, in seconds. */
export const UNDO_SEND_KEY = 'mobius.mail.undoSendSeconds';
export const UNDO_SEND_RANGE = { min: 5, max: 30, unit: 'seconds' } as const;
export const UNDO_SEND_SECONDS = 5;

/** The undo-send wait in milliseconds: what Settings keeps, or 5 seconds when nothing (or nothing sensible) is kept. */
export function undoSendMs(): number {
  let kept: string | null = null;
  try { kept = window.localStorage.getItem(UNDO_SEND_KEY); } catch { /* Not readable: the usual wait. */ }
  const n = kept === null || kept.trim() === '' ? NaN : Number(kept);
  const seconds = Number.isFinite(n) && n >= UNDO_SEND_RANGE.min && n <= UNDO_SEND_RANGE.max ? Math.round(n) : UNDO_SEND_SECONDS;
  return seconds * 1000;
}
