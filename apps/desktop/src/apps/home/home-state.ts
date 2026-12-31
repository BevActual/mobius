import { useEffect, useState } from 'react';
import type { AgentWaiting, ConversationInfo, ScheduleInfo } from '@mobius/shared';
import { trimKept, type InboxKept } from './inbox';

/** What Home and the Desk both keep track of: what was cleared or set aside, what waits to be allowed, and what is planned. */

const KEPT_KEY = 'mobius.inbox';
export function readKept(): InboxKept {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEPT_KEY) ?? '{}') as Partial<InboxKept>;
    return { done: Array.isArray(v.done) ? v.done.filter((k): k is string => typeof k === 'string') : [], later: v.later && typeof v.later === 'object' ? v.later : {} };
  } catch { return { done: [], later: {} }; }
}

/** Done and Later, kept on this device; a Later whose time comes shows the item again (checked each minute). */
export function useInboxKept() {
  const [kept, setKept] = useState<InboxKept>(readKept);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);
  // From what is kept now, not what this render saw: two rows done in quick succession both stay done.
  const put = (change: (was: InboxKept) => InboxKept) => setKept((was) => {
    const trimmed = trimKept(change(was), Date.now());
    try { window.localStorage.setItem(KEPT_KEY, JSON.stringify(trimmed)); } catch { /* Not kept. */ }
    return trimmed;
  });
  const without = (later: Readonly<Record<string, number>>, key: string) => Object.fromEntries(Object.entries(later).filter(([k]) => k !== key));
  return {
    kept, now,
    done: (key: string) => put((k) => ({ done: [...k.done.filter((d) => d !== key), key], later: without(k.later, key) })),
    later: (key: string, until: number) => put((k) => ({ ...k, later: { ...k.later, [key]: until } })),
    back: (key: string) => put((k) => ({ ...k, later: without(k.later, key) })),
  };
}

/** What these said last, for the first frame of a Desk or a Home come back to: each reads again at once. */
const last: { approvals: Record<string, AgentWaiting | null>; schedules: ScheduleInfo[] } = { approvals: {}, schedules: [] };

/** The first thing each waiting conversation asks for, so it can be allowed from the desk. Questions have no approval. */
export function useFirstApprovals(waiting: readonly ConversationInfo[]): Record<string, AgentWaiting | null> {
  const [found, setFound] = useState(last.approvals);
  last.approvals = found;
  const key = waiting.map((c) => `${c.id}:${c.waiting}`).join('|');
  useEffect(() => {
    let live = true;
    void Promise.all(waiting.map(async (c) => [c.id, (await window.mobius.agent.waiting(c.id).catch(() => []))[0] ?? null] as const))
      .then((pairs) => { if (live) setFound(Object.fromEntries(pairs)); });
    return () => { live = false; };
    // The key stands for the list: it changes only when what waits changes.
  }, [key]);
  return found;
}

export function useSchedules(): ScheduleInfo[] {
  const [list, setList] = useState(last.schedules);
  last.schedules = list;
  useEffect(() => {
    const api = window.mobius.schedules;
    if (!api) return undefined;
    let live = true;
    const load = () => void api.list().then((l) => { if (live) setList(l); }).catch(() => undefined);
    load();
    const off = api.onChange(load);
    return () => { live = false; off(); };
  }, []);
  return list;
}
