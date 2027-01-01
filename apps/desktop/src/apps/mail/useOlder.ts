import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type MailMessage } from '@mobius/shared';
import type { MailView } from './useMail';

/** The list an older page goes on from, as the host knows it. */
export type OlderBox = 'inbox' | 'sent' | 'archive' | 'flagged';

/**
 * Whether what is on screen has older mail on the server to go on with, and from where. Lists sorted or kept only here
 * (a label, a split, Later, Trash) have none, but a search from any of the inbox's looks through all of it.
 */
export function olderBox(v: MailView, query: string): OlderBox | null {
  if (v.kind !== 'box' || v.box === 'later' || v.box === 'trash') return null;
  if (v.box === 'inbox' && !query.trim() && (v.split || (v.category !== 'primary' && v.category !== 'all'))) return null;
  return v.box;
}

/** How long the typing of a search rests before the server is asked; what is kept here is looked through at every letter. */
const REST_MS = 700;

export interface OlderMail {
  /** There is a server to ask about this list. */
  offered: boolean;
  /** `idle` until it is asked for; `all` when there is no more. */
  state: 'idle' | 'looking' | 'more' | 'all' | 'failed';
  messages: readonly MailMessage[];
  /** The accounts whose server gave no answer, in words to show. */
  problem: string;
  next: () => void;
  /** These left the list: put in Trash, done with or put off. */
  drop: (ids: readonly string[]) => void;
}

const NONE = { state: 'idle' as OlderMail['state'], messages: [] as readonly MailMessage[], problem: '', more: null as string | null };

/** Mail that is not kept on this computer, asked for from its server when a search or the end of a list goes past what is. */
export function useOlder(view: MailView, query: string, account: string | null, servers: boolean): OlderMail {
  const api = window.mobius.mail;
  const box = servers && api?.older ? olderBox(view, query) : null;
  const q = query.trim();
  const key = `${box ?? ''}|${account ?? ''}|${q}`;
  const [got, setGot] = useState({ ...NONE, key });
  // What was found for another list or other words is not shown for a moment under these.
  const now = got.key === key ? got : { ...NONE, key };
  const live = useRef({ key, now });
  live.current = { key, now };
  const busy = useRef<string | null>(null);
  const next = useCallback(() => {
    const { key: mine, now: was } = live.current;
    if (!box || !api?.older || busy.current === mine || was.state === 'all') return;
    busy.current = mine;
    setGot({ ...was, state: 'looking', problem: '' });
    const done = (change: (cur: typeof was) => Omit<typeof was, 'key'>) => {
      if (busy.current === mine) busy.current = null;
      if (live.current.key === mine) setGot((cur) => ({ ...change(cur.key === mine ? cur : was), key: mine }));
    };
    api.older({ box, query: q, account, from: was.more }).then((page) => done((cur) => {
      // A look let go of meanwhile begins again at the next press.
      if (isNotesFailure(page)) return { ...cur, state: 'failed', problem: page.message, more: null, messages: [] };
      const had = new Set(cur.messages.map((m) => m.id));
      const problem = page.problems.map((p) => `${p.account}: ${p.message}`).join(' ');
      return { messages: [...cur.messages, ...page.messages.filter((m) => !had.has(m.id))].sort((a, b) => b.dateMs - a.dateMs), more: page.more, problem, state: problem ? 'failed' : page.more ? 'more' : 'all' };
    }), () => done((cur) => ({ ...cur, state: 'failed', problem: 'The mail server could not be asked.' })));
  }, [api, box, q, account]);
  useEffect(() => {
    if (!box || q.length < 2) return undefined;
    const t = window.setTimeout(next, REST_MS);
    return () => window.clearTimeout(t);
  }, [box, q, next]);
  const drop = useCallback((ids: readonly string[]) => setGot((cur) => (cur.messages.some((m) => ids.includes(m.id)) ? { ...cur, messages: cur.messages.filter((m) => !ids.includes(m.id)) } : cur)), []);
  return { offered: box !== null, state: now.state, messages: now.messages, problem: now.problem, next, drop };
}
