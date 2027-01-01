import { useEffect, useRef, useState } from 'react';
import type { WatchInfo, WatchTold } from '@mobius/shared';
import type { AppId } from '../../apps';
import type { HubTarget } from '../work/search-hub';
import { dayLabel, timeLabel } from '../time/dates';

interface All { watches: WatchInfo[]; told: WatchTold[] }
const NONE: All = { watches: [], told: [] };
/** What was last read, so a page that opens again draws it at once. */
let last: All = NONE;

/** What Mobius is watching for, and what it has to tell, read again whenever that changes. `ready` once it was read. */
export function useWatches(): All & { ready: boolean } {
  const [all, setAll] = useState({ ...last, ready: last !== NONE });
  useEffect(() => {
    const api = window.mobius.watches;
    if (!api) return undefined;
    let live = true;
    const load = () => void api.list().then((got) => { last = got; if (live) setAll({ ...got, ready: true }); }).catch(() => undefined);
    load();
    const off = api.onChange(load);
    return () => { live = false; off(); };
  }, []);
  return all;
}

/** Those going on, and those over this week, which the list says too. */
export const going = (all: readonly WatchInfo[]): WatchInfo[] => all.filter((w) => w.state === 'on' || w.state === 'paused');
export const past = (all: readonly WatchInfo[]): WatchInfo[] => all.filter((w) => w.state === 'told' || w.state === 'over').sort((a, b) => b.lookedMs - a.lookedMs).slice(0, 5);

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};
/** The offer a thread's call made, newest first where it was made twice. */
export const offerOf = (all: readonly WatchInfo[], conversation: string, asked: unknown): WatchInfo | undefined => all.findLast((w) => w.conversation === conversation && same(w.asked, asked));

/** How long ago it was looked at, in words: "looked just now", "looked 12 minutes ago". */
export function lookedLabel(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (at <= 0) return '';
  if (min < 1) return 'looked just now';
  if (min < 60) return `looked ${min === 1 ? 'a minute' : `${min} minutes`} ago`;
  const d = new Date(at);
  return new Date(now).toDateString() === d.toDateString() ? `looked at ${timeLabel(d)}` : `looked on ${dayLabel(d, { weekday: 'long', now: new Date(now) })}`;
}

const day = (ms: number, now: number) => dayLabel(new Date(ms), { now: new Date(now) });

/** The line under a watch in the list: what it saw, and when it looked where that is not always. */
export function watchLine(w: WatchInfo, now: number): string {
  if (w.state === 'told') return `It happened ${day(w.lookedMs, now)}`;
  if (w.state === 'over') return w.what.kind === 'noReply' ? w.saw || 'Over' : `Ended ${day(w.lookedMs, now)}`;
  if (w.state === 'paused') return 'Paused';
  if (w.trouble) return w.trouble.said;
  const looked = w.what.kind === 'page' ? lookedLabel(w.lookedMs, now) : '';
  return [w.saw, looked].filter(Boolean).join(', ') || 'Nothing yet';
}

/** How it is looked at, for the card's small line. */
export const howOften = (w: Pick<WatchInfo, 'what' | 'then'>): string =>
  (w.then ? 'Each one waits for your Keep' : w.what.kind === 'page' ? 'Looks every hour while Mobius is open' : 'Looks while Mobius is open');

/** Where a page is, for the line under what it waits for. */
export const placeOf = (w: WatchInfo): string => { try { return w.what.url ? new URL(w.what.url).host.replace(/^www\./, '') : ''; } catch { return ''; } };

const named = (path: string) => (path.split('/').pop() ?? path).replace(/\.\w+$/, '');
/** What a told one opens in Mobius; null for a file outside it, and where there is nothing to open. */
export function targetOfTold(t: WatchTold): HubTarget | null {
  const o = t.open;
  if (!o) return null;
  if (o.mail) return { app: 'mail', id: o.mail };
  if (o.url) return { app: 'browser', url: o.url };
  if (o.sheet) { const at = o.sheet.lastIndexOf('/'); return { app: 'sheets', workbook: o.sheet.slice(0, at), sheet: o.sheet.slice(at + 1) }; }
  if (o.database) return { app: 'database', name: o.database };
  if (o.event) return { app: 'calendar', event: o.event, ...(o.day ? { date: o.day } : {}) };
  if (o.book) return { app: 'money', path: o.book.replace(/^money\//, ''), title: named(o.book) };
  if (o.from) return { app: 'open', id: 'mail' as AppId };
  return null;
}

/** Says each new one as it happens; what waited already when the window opened is only under Needs you. */
export function useToldToast(say: (text: string) => void, active: boolean): void {
  const { told, ready } = useWatches(), known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!ready || !active) return;
    const fresh = known.current ? told.filter((t) => !known.current!.has(t.id)) : [];
    known.current = new Set(told.map((t) => t.id));
    if (fresh.length > 0) say(fresh.length === 1 ? `${fresh[0]!.title}${fresh[0]!.line ? `. ${fresh[0]!.line}` : ''}` : `${fresh.length} things you were waiting for happened`);
  }, [told, ready, active]); // eslint-disable-line react-hooks/exhaustive-deps
}
