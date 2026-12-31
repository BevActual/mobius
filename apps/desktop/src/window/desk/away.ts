import { useEffect, useState } from 'react';

/**
 * While you were away (docs/design/desk.md): the person was gone for two hours or more, by their own keys and pointer
 * in Mobius, and is back. What happened in that time waits in one card until they are done with it, or are away again.
 */
export const AWAY_MS = 2 * 3_600_000;
/** How often being here is written down. */
const NOTE_MS = 30_000;
/** How many rows the card shows; more that only finished fold into one line. */
export const AWAY_ROWS = 4;

export interface Away { from: number; to: number }
const HERE = 'mobius.here', AWAY = 'mobius.away', EVENT = 'mobius:away';

/** Whether somebody last here then, and here now, was away. */
export const wasAway = (last: number | null, now: number): Away | null => (last !== null && last > 0 && now - last >= AWAY_MS ? { from: last, to: now } : null);

const read = (key: string): unknown => { try { return JSON.parse(window.localStorage.getItem(key) ?? 'null'); } catch { return null; } };
const write = (key: string, value: unknown): void => { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Not remembered: at worst there is no card. */ } };

export function readAway(): Away | null {
  const v = read(AWAY) as Partial<Away> | null;
  return v && typeof v.from === 'number' && typeof v.to === 'number' ? { from: v.from, to: v.to } : null;
}
export function setAway(away: Away | null): void {
  write(AWAY, away);
  window.dispatchEvent(new CustomEvent(EVENT));
}

function noteHere(now: number): void {
  const last = read(HERE), was = typeof last === 'number' ? last : null;
  if (was !== null && now >= was && now - was < NOTE_MS) return;
  write(HERE, now);
  const gone = wasAway(was, now);
  if (gone) setAway(gone);
}

/** Notes that the person is here at their keys and pointer, in every window and app of Mobius, and so when they come back. */
export function useWatchHere(): void {
  useEffect(() => {
    const here = () => noteHere(Date.now()), on = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    for (const e of on) window.addEventListener(e, here, { passive: true, capture: true });
    return () => { for (const e of on) window.removeEventListener(e, here, { capture: true }); };
  }, []);
}

/** Since when the person was away, until `setAway(null)`. */
export function useAway(): Away | null {
  const [away, set] = useState(readAway);
  useEffect(() => {
    const changed = () => set(readAway());
    window.addEventListener(EVENT, changed);
    window.addEventListener('storage', changed);
    return () => { window.removeEventListener(EVENT, changed); window.removeEventListener('storage', changed); };
  }, []);
  return away;
}

/** What the card holds of a row: when it happened, and whether it waits for a yes. */
interface Row { at?: number | undefined; yes?: boolean | undefined; finished?: boolean | undefined }

/**
 * What of the rows happened while the person was away, what needs a yes first. Only what fits is taken, so nothing that
 * waits is hidden: the rest of it stays under Needs you, and what only finished is counted.
 */
export function splitAway<T extends Row>(rows: readonly T[], away: Away | null): { shown: T[]; more: T[]; rest: T[] } {
  const inside = (r: T) => away !== null && r.at !== undefined && r.at >= away.from && r.at <= away.to;
  const rank = (r: T) => (r.yes ? 0 : r.finished ? 2 : 1);
  const all = rows.filter(inside).sort((a, b) => rank(a) - rank(b));
  const shown = all.slice(0, AWAY_ROWS), more = all.slice(AWAY_ROWS).filter((r) => r.finished), taken = new Set([...shown, ...more]);
  return { shown, more, rest: rows.filter((r) => !taken.has(r)) };
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
/** "Two things need a yes", under the card's name. */
export const awayLine = (yes: number): string => (yes === 0 ? 'Nothing needs a yes' : `${NUMBERS[yes] ?? yes} ${yes === 1 ? 'thing needs' : 'things need'} a yes`);
