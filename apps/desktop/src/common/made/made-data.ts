import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { CalendarEvent, MadeCard, TaskItem } from '@mobius/shared';
import { addDays, isoDay } from '../time/calendar-view';
import type { HubTarget } from '../work/search-hub';

/** What cards read and press: the person's own things as the window has them, so a tick shows everywhere at once. */
export interface MadeWorld {
  tasks: Readonly<Record<string, readonly TaskItem[]>>;
  /** The events the calendar has at hand: when they change, a day shown is read again. */
  events: readonly CalendarEvent[];
  tick: (list: string, task: TaskItem, done: boolean) => Promise<boolean>;
  open: (target: HubTarget) => void;
  /** Asks Mobius with a button's own words, the card going along as what they are about. */
  say: (words: string, card: MadeCard) => void;
  /** The live parts apps bring themselves, by `<app>/<id>`. */
  parts: Readonly<Record<string, (props: { of: string }) => ReactNode>>;
  /** Keeps something of an app's on the Desk as a widget, from inside the app; not there with the Desk off. */
  keep?: ((card: MadeCard) => void) | undefined;
}

/** The title of the card an answer changes, shown above it: the answer does not show it a second time. */
export const ShownAbove = createContext<string | null>(null);

const NOTHING: MadeWorld = { tasks: {}, events: [], tick: () => Promise.resolve(false), open: () => undefined, say: () => undefined, parts: {} };
export const MadeWorldContext = createContext<MadeWorld>(NOTHING);
export const useMadeWorld = (): MadeWorld => useContext(MadeWorldContext);

/** The events of a day (YYYY-MM-DD, or "today"), live. Null until they are read. */
export function useDay(day: string): readonly CalendarEvent[] | null {
  const { events } = useMadeWorld();
  const [got, setGot] = useState<{ at: string; events: readonly CalendarEvent[] } | null>(null);
  const at = day === 'today' ? isoDay(new Date()) : day;
  useEffect(() => {
    const api = window.mobius.calendar;
    if (!api) return undefined;
    let live = true;
    const load = () => void api.events(at, at).then((now) => { if (live && Array.isArray(now)) setGot({ at, events: now }); }).catch(() => undefined);
    load();
    const off = api.onChanged(load);
    return () => { live = false; off(); };
  }, [at, events]);
  return got?.at === at ? got.events : null;
}

/**
 * Where the thing an address names is now, as a file may have been renamed or deleted since the card was made: looked at
 * when it is drawn, when something moves, and by `look` before it is opened. `gone` when it is nowhere.
 */
export function usePlace(place: string | undefined): { at: string | undefined; gone: boolean; look: () => Promise<string | null> } {
  const [found, setFound] = useState<{ of: string; at: string | null } | null>(null);
  const look = useCallback(async (): Promise<string | null> => {
    if (!place) return null;
    const now = await window.mobius.made?.places?.([place]).catch(() => null);
    const at = now && now.length === 1 ? now[0]! : now ? null : place;
    setFound({ of: place, at });
    return at;
  }, [place]);
  useEffect(() => {
    void look();
    const again = () => void look();
    const off = window.mobius.files?.onMoved?.(again);
    window.addEventListener('focus', again);
    return () => { off?.(); window.removeEventListener('focus', again); };
  }, [look]);
  const here = found && found.of === place ? found : null;
  return { at: here?.at ?? place, gone: here !== null && here.at === null && place !== undefined, look };
}

/** The day an event with this id is on next, when a card names only the id. */
export async function dayOfEvent(id: string): Promise<string | undefined> {
  const today = new Date();
  const got = await window.mobius.calendar?.events(isoDay(addDays(today, -60)), isoDay(addDays(today, 330))).catch(() => null);
  const starts = Array.isArray(got) ? got.filter((e) => e.id === id).map((e) => e.start.slice(0, 10)) : [];
  return starts.find((s) => s >= isoDay(today)) ?? starts.at(-1);
}
