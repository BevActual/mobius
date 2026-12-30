import { useCallback, useEffect, useState } from 'react';
import type { MadeSpot } from '@mobius/shared';
import { parseMade } from './made-format';

/** The cards as last read, for the first frame of a Desk come back to. */
let last: readonly MadeSpot[] = [];

/** The card Mobius made that waits in a space's spot (no space: the Desk's own), or none. */
export function useMadeSpot(space: string): { spot: MadeSpot | null; tick: (row: number, done: boolean) => void; drop: () => Promise<void>; /** Puts a card just taken out back. */ restore: (was: MadeSpot) => Promise<void> } {
  const [all, setAll] = useState(last);
  last = all;
  const load = useCallback(() => window.mobius.made?.list().then((l) => setAll(l.flatMap((s) => { const card = parseMade(s.card); return card ? [{ ...s, card }] : []; }))).catch(() => undefined), []);
  useEffect(() => { void load(); return window.mobius.made?.onChanged(() => void load()); }, [load]);
  const spot = all.find((s) => s.space === space) ?? null;
  return {
    spot,
    tick: (row, done) => { if (spot) void window.mobius.made?.tick(space, spot.at, row, done).then(load); },
    restore: async (was) => { await window.mobius.made?.restore(was.space, was.at, was.conversation, was.card); await load(); },
    drop: async () => { if (spot) { await window.mobius.made?.drop(space, spot.at); await load(); } },
  };
}
