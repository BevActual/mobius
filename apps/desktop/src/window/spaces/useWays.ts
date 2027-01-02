import { useCallback, useEffect, useRef, useState } from 'react';
import type { Way } from '@mobius/shared';
import { saveTyped } from '../../common/basics/saveBeforeQuit';
import { workWindow } from '../../common/work/work-window';

/** A window for one piece of work shows what the main window does, and never changes it. */
const FOLLOWS = workWindow() !== null;
/** Which way each space showed last, on this device. */
const KEY = 'mobius.way';
const chosen = (space: string): string | null => { try { return localStorage.getItem(`${KEY}.${space}`); } catch { return null; } };
const choose = (space: string, id: string | null) => {
  try { if (id) localStorage.setItem(`${KEY}.${space}`, id); else localStorage.removeItem(`${KEY}.${space}`); } catch { /* kept while Mobius is open */ }
};

/** The most ways listed to go back to. */
const MAX_LAST = 3;

/** What the switch at the left says: with three, the short names, which fit. */
export function wayChoices(open: readonly Pick<Way, 'id' | 'name' | 'other'>[]): { value: string; label: string }[] {
  const said = (name: string) => { const s = open.length > 1 ? shortWay(name) : name; return s.charAt(0).toUpperCase() + s.slice(1); };
  return open.length === 0 ? [] : [{ value: '', label: said(open[0]!.other) }, ...open.map((w) => ({ value: w.id, label: said(w.name) }))];
}

/** A way's name as a button says it: "Keep March" for "In March", "Keep as planned" for "As planned". */
export function shortWay(name: string): string {
  const bare = name.replace(/^(in|with|on|to) (?=\S)/i, '');
  return /^as\b/i.test(bare) ? bare.charAt(0).toLowerCase() + bare.slice(1) : bare;
}

/** More words than a name has: some of what the person said. */
const long = (name: string) => name.split(' ').length > 3;

/** The same after Keep, in quotes where it is a few words of the person's own: "Keep “It moves a week later”". */
export const wayKept = (name: string): string => (long(name) ? `“${name}”` : shortWay(name));

/** The same where it is brought back: "Put January back", and in quotes where the words would not read: "Put “As planned” back". */
export const wayBack = (name: string): string => (/^as\b/i.test(name) ? `“${name}”` : wayKept(name));

export interface WaysHere {
  /** The ones being tried in this space, up to two, the first one first. */
  open: Way[];
  /** The last ones kept or left, to go back to, newest first. */
  last: Way[];
  /** The id of the way every app shows, or null for the real one. */
  showing: string | null;
  show(id: string | null): Promise<void>;
  refresh(): Promise<void>;
}

/** The ways, as a choice of which one every app shows; none while none is being tried. */
export function waysChoice({ open, showing, show }: WaysHere): { choices: { value: string; label: string }[]; value: string; choose: (id: string) => void } | null {
  if (open.length === 0) return null;
  return { choices: wayChoices(open), value: open.find((w) => w.id === showing)?.id ?? '', choose: (id) => void show(id || null) };
}

/**
 * The ways of the space at the left (Try it both ways). The way showing is the space's: leaving the space shows the real
 * files again, and coming back shows the one chosen there. What is typed is saved before any switch, so it always lands
 * in the way it was typed in.
 */
export function useWays(space: string): WaysHere {
  const api = window.mobius.ways;
  const [ways, setWays] = useState<{ space: string; list: Way[]; showing: string | null }>({ space: '', list: [], showing: null });
  const here = useRef(space);
  here.current = space;
  const refresh = useCallback(async () => {
    const of = here.current;
    if (!api || !of) return;
    const got = await api.of(of).catch(() => null);
    if (got && Array.isArray(got.ways) && here.current === of) setWays({ space: of, list: got.ways, showing: got.showing });
  }, [api]);
  const show = useCallback(async (id: string | null) => {
    if (!api) return;
    choose(here.current, id);
    await saveTyped();
    await api.show(id).catch(() => undefined);
    await refresh();
  }, [api, refresh]);
  useEffect(() => {
    if (!api) return undefined;
    if (FOLLOWS) { void refresh(); return undefined; }
    let live = true;
    void (async () => {
      const got = space ? await api.of(space).catch(() => null) : null;
      if (!live) return;
      const want = got && Array.isArray(got.ways) ? got.ways.find((w) => w.state === 'open' && w.id === chosen(space)) : undefined;
      await saveTyped();
      if (!live) return;
      await api.show(want?.id ?? null).catch(() => undefined);
      if (live) await refresh();
    })();
    return () => { live = false; };
  }, [api, space, refresh]);
  useEffect(() => api?.onChanged((change) => {
    if (change.space !== here.current) return;
    // One Mobius has just made is shown at once: what it changes is seen as it changes it.
    if (change.started && !FOLLOWS) void show(change.started); else void refresh();
  }), [api, refresh, show]);
  const list = ways.space === space ? ways.list : [];
  return { open: list.filter((w) => w.state === 'open').reverse(), last: list.filter((w) => w.state !== 'open').slice(0, MAX_LAST), showing: ways.space === space ? ways.showing : null, show, refresh };
}
