import { useEffect, useState } from 'react';
import type { Spot } from './maps-format';
import { metres } from './maps-geo';
import { tileBytes } from './maps-tiles';
import { FARTHEST, readTile, tilesFor, walk, type Walk } from './maps-walk';

export type Way = { is: 'looking' } | { is: 'found'; walk: Walk } | { is: 'none'; why: string };
/** The way on foot between two places, worked out here from the streets' own map. Four parts of it are asked for at a time. */
export function useWay(from: Spot | null, to: Spot | null): Way | null {
  const [way, setWay] = useState<Way | null>(null), key = from && to ? [from.lat, from.lon, to.lat, to.lon].join() : '';
  useEffect(() => {
    if (!from || !to) { setWay(null); return undefined; }
    const far = metres(from, to);
    if (far > FARTHEST) { setWay({ is: 'none', why: 'Too far to walk. Maps only knows ways on foot so far.' }); return undefined; }
    if (far < 15) { setWay({ is: 'none', why: 'You are there.' }); return undefined; }
    let still = true;
    setWay({ is: 'looking' });
    void (async () => {
      const left = tilesFor(from, to), read: ReturnType<typeof readTile>[] = [], lang = (navigator.language.split('-')[0] ?? 'en').toLowerCase();
      try { await Promise.all([0, 1, 2, 3].map(async () => { for (let t = left.pop(); t && still; t = left.pop()) read.push(readTile(await tileBytes(14, t[0], t[1]), t[0], t[1], lang)); })); }
      catch { if (still) setWay({ is: 'none', why: 'The streets there can’t be reached right now.' }); return; }
      if (!still) return;
      const w = walk(read.flatMap((r) => r.streets), read.flatMap((r) => r.names), from, to);
      setWay('none' in w ? { is: 'none', why: w.none } : { is: 'found', walk: w });
    })();
    return () => { still = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return way;
}
