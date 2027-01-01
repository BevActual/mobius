import { useEffect, useState } from 'react';
import type { Notebook } from '@mobius/shared';
import { parseDeck, readReviews, today } from './cards-format';

/**
 * How many flashcards wait across every deck, for Home's In your apps, and the deck with the most. Read only once
 * Cards has been used; read again when a deck or its reviews change, and every quarter hour as cards come due.
 */
export function useCardsDue(notebooks: readonly Notebook[], active: boolean): { count: number; deck: { path: string; title: string } | null; /** How many wait in each deck. */ of: ReadonlyMap<string, number> } | undefined {
  const [due, setDue] = useState<{ count: number; deck: { path: string; title: string } | null; of: ReadonlyMap<string, number> }>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setTick((n) => n + 1), 15 * 60_000);
    const off = window.mobius.cards?.onChanged(() => setTick((n) => n + 1));
    return () => { clearInterval(t); off?.(); };
  }, [active]);
  useEffect(() => {
    const api = window.mobius.cards;
    if (!active || !api) return undefined;
    let live = true;
    void (async () => {
      let count = 0;
      const of = new Map<string, number>();
      let best: { path: string; title: string; n: number } | null = null;
      const now = Date.now();
      for (const page of notebooks.flatMap((nb) => nb.pages).slice(0, 200)) {
        const [read, log] = await Promise.all([api.read(page.path), api.reviews(page.path)]);
        if (!('content' in read)) continue;
        const parsed = parseDeck(read.content);
        if (!('deck' in parsed)) continue;
        const t = today(parsed.deck, 'text' in log ? readReviews(log.text) : [], now);
        const n = t.due + t.learning + t.fresh;
        count += n;
        of.set(page.path, n);
        if (n > 0 && (!best || n > best.n)) best = { path: page.path, title: page.title, n };
      }
      if (live) setDue({ count, deck: best ? { path: best.path, title: best.title } : null, of });
    })();
    return () => { live = false; };
  }, [notebooks, active, tick]);
  return active ? due : undefined;
}
