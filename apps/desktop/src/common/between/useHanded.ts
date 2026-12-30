import { useEffect, useRef } from 'react';
import type { AppId } from '../../apps';
import { onHanded, takeFor, type Handed } from './handing';

/** For an app that takes (its card's `takes`): `take` is called with what was handed to the thing open at `path`, once it is `ready`. */
export function useHanded(app: AppId, path: string | null | undefined, ready: boolean, take: (what: Handed) => void): void {
  const now = useRef(take);
  now.current = take;
  useEffect(() => {
    if (!path || !ready) return undefined;
    const look = () => { const what = takeFor(app, path); if (what) now.current(what); };
    // After the page is laid out, so what is put in can be scrolled to.
    const t = window.setTimeout(look, 0);
    const off = onHanded(look);
    return () => { window.clearTimeout(t); off(); };
  }, [app, path, ready]);
}
