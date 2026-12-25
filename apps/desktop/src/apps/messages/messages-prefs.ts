import { useSyncExternalStore } from 'react';

/**
 * What the person sets on conversations in Mobius alone, kept on this computer: the ones pinned to the top of the
 * list, the ones muted (no count, no bold), and what they wrote and did not send. Keys are `account/channel`, and
 * `account/channel/thread` for a draft in a thread.
 */
export interface MessagesPrefs { pinned: string[]; muted: string[]; drafts: Record<string, string> }

const KEY = 'mobius.messages.prefs';
const EMPTY: MessagesPrefs = { pinned: [], muted: [], drafts: {} };
/** A draft longer than this is kept only up to it, so one pasted log can't fill the storage. */
const MAX_DRAFT = 40_000;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 500) : []);

export function readMessagesPrefs(raw: string | null): MessagesPrefs {
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<MessagesPrefs> | null;
    if (!v || typeof v !== 'object') return EMPTY;
    const drafts: Record<string, string> = {};
    if (v.drafts && typeof v.drafts === 'object') for (const [k, d] of Object.entries(v.drafts)) if (typeof d === 'string' && d) drafts[k] = d.slice(0, MAX_DRAFT);
    return { pinned: strings(v.pinned), muted: strings(v.muted), drafts };
  } catch { return EMPTY; }
}

const storage = (): Storage | null => (typeof window === 'undefined' ? null : (() => { try { return window.localStorage; } catch { return null; } })());
let now: MessagesPrefs = readMessagesPrefs(storage()?.getItem(KEY) ?? null);
const listeners = new Set<() => void>();

function set(next: MessagesPrefs) {
  now = next;
  try { storage()?.setItem(KEY, JSON.stringify(next)); } catch { /* kept for this session only */ }
  for (const l of listeners) l();
}

export const messagesPrefs = (): MessagesPrefs => now;
export const useMessagesPrefs = (): MessagesPrefs => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => now, () => now);

export const conversationKey = (account: string, channel: string): string => `${account}/${channel}`;

const toggle = (list: string[], key: string, on: boolean) => (on ? (list.includes(key) ? list : [...list, key]) : list.filter((k) => k !== key));
export const setPinned = (key: string, on: boolean) => set({ ...now, pinned: toggle(now.pinned, key, on) });
export const setMuted = (key: string, on: boolean) => set({ ...now, muted: toggle(now.muted, key, on) });

/** Keeps (or, when empty, forgets) what was written in a conversation and not sent. */
export function setDraft(key: string, text: string) {
  if ((now.drafts[key] ?? '') === text) return;
  const drafts = { ...now.drafts };
  if (text.trim()) drafts[key] = text.slice(0, MAX_DRAFT); else delete drafts[key];
  set({ ...now, drafts });
}

/** Whether a conversation (not counting its threads) has a draft waiting. */
export const hasDraft = (prefs: MessagesPrefs, key: string): boolean => !!prefs.drafts[key]?.trim();
