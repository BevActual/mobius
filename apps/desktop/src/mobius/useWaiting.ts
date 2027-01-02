import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConversationInfo } from '@mobius/shared';
import type { AppId } from '../apps';
import { appOf } from '../things';
import { KEPT_EVENT, fileKept, reviewable, turnId } from '../review/ReviewStrip';
import { NONE, marksOf, onPutRight, type TurnMarks } from './useTurnChanges';

/** What the marks know a thing by: a page's path, a list's or a database's name. */
type Kind = Exclude<keyof TurnMarks, 'files' | 'conversation'>;

/** How long a change nobody kept or discarded goes on being said. */
export const WAITS_MS = 7 * 86_400_000;

export interface Waits {
  /** What the thread in hand changed, and every other thread's changes that wait to be kept or discarded. */
  marks: TurnMarks;
  /** The thread whose change to this one waits, the one in hand first, for the app's Keep and Discard; null when none does. */
  reviewOf(kind: Kind, key: string | null | undefined): { conversation: string } | null;
  /** The same, for a file as the workspace has it. */
  reviewOfFile(path: string | null | undefined): { conversation: string } | null;
  /** The thread whose calendar changes wait, and which calendars they are in. */
  calendars: { conversation: string; calendars: string[] } | null;
  /** Whether what waits in an app is all another thread's: Try another asks in the thread in hand, so it isn't offered. */
  elsewhere(app: string): boolean;
}

/** The files that wait for Keep or Discard, by the app that shows them; those said elsewhere already (`said`) are left out. */
export function waitingByApp(files: readonly string[], said: readonly string[] = []): Map<AppId, string[]> {
  const out = new Map<AppId, string[]>();
  for (const file of files) {
    const app = said.includes(file) || !reviewable(file) ? null : appOf(file);
    if (app) out.set(app, [...(out.get(app) ?? []), file]);
  }
  return out;
}

interface Waiting { path: string; conversation: string }

/**
 * A change waits for the person whichever thread it was made in. The thread in hand says its own (`live`); the others'
 * are asked of the engine, newest first, as a thread put away keeps its changes waiting just the same.
 */
export function waitsOf(current: string, read: TurnMarks, known: readonly Waiting[]): Waits {
  // Just put away, a thread's marks are still the ones read last: they are its own, and not of the thread in hand now.
  const left = read.conversation !== undefined && read.conversation !== current ? read.conversation : null;
  const live = left === null ? read : NONE;
  const others = left === null ? known : [...read.files.map((path) => ({ path, conversation: left })), ...known.filter((o) => !read.files.includes(o.path))];
  const threads = new Map<string, string[]>();
  const mine = new Set(live.files);
  for (const { path, conversation } of others) {
    if (conversation === current || mine.has(path) || !reviewable(path)) continue;
    const files = threads.get(conversation);
    if (files) files.push(path); else threads.set(conversation, [path]);
  }
  const each = [...threads].map(([conversation, files]) => ({ conversation, marks: marksOf(files) }));
  const days = live.calendars.size > 0 ? { conversation: current, marks: live } : each.find((t) => t.marks.calendars.size > 0);
  const inApp = (files: readonly string[], app: string) => files.some((f) => appOf(f) === app);
  return {
    marks: each.length === 0 ? live : marksOf([...new Set([...live.files, ...[...threads.values()].flat()])]),
    reviewOf: (kind, key) => {
      if (!key) return null;
      const conversation = live[kind].has(key) ? current : each.find((t) => t.marks[kind].has(key))?.conversation;
      return conversation === undefined ? null : { conversation };
    },
    reviewOfFile: (path) => {
      if (!path) return null;
      const conversation = mine.has(path) ? current : each.find((t) => t.marks.files.includes(path))?.conversation;
      return conversation === undefined ? null : { conversation };
    },
    calendars: days ? { conversation: days.conversation, calendars: [...days.marks.calendars] } : null,
    elsewhere: (app) => !inApp(live.files, app) && each.some((t) => inApp(t.marks.files, app)),
  };
}

export function useWaiting(current: string, live: TurnMarks, conversations: readonly ConversationInfo[]): Waits {
  const [others, setOthers] = useState<readonly (Waiting & { start: string })[]>([]);
  const reads = useRef(0);
  const load = useCallback(async () => {
    const n = ++reads.current;
    const got = await window.mobius.changes?.waiting?.(Date.now() - WAITS_MS).catch(() => null);
    if (n === reads.current && got?.ok) setOthers(got.waiting);
  }, []);
  // A burst (Keep all over several apps, a whole turn put back) is one read: each is a look through every thread's last turn.
  const soon = useRef<number | undefined>(undefined);
  const later = useCallback(() => { window.clearTimeout(soon.current); soon.current = window.setTimeout(() => void load(), 250); }, [load]);
  useEffect(() => () => window.clearTimeout(soon.current), []);
  // A thread put away, and one that finishes elsewhere.
  const working = conversations.filter((c) => c.activity === 'working').map((c) => c.id).join(',');
  useEffect(later, [later, current, working]);
  useEffect(() => {
    // What was just kept goes at once, before the engine is asked again.
    const kept = () => { setOthers((was) => was.filter((o) => !fileKept(turnId(o.conversation, o.start)!, o.path))); later(); };
    window.addEventListener(KEPT_EVENT, kept);
    return () => window.removeEventListener(KEPT_EVENT, kept);
  }, [later]);
  useEffect(() => onPutRight(later), [later]);
  return useMemo(() => waitsOf(current, live, others), [current, live, others]);
}
