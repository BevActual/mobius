import { useCallback, useSyncExternalStore, type SetStateAction } from 'react';
import { isContextList, type ContextItem } from '@mobius/shared';
import type { TurnSeen } from './conversation';
import { EMPTY_QUEUE, afterTurn, type MessageQueue, type Queued, type TurnEnd } from './message-queue';

/** What is in a thread's message box: the words, what is attached, the pictures, and the messages waiting to go. */
export interface MessageBox { draft: string; context: ContextItem[]; pictures: string[]; queue: MessageQueue }

const EMPTY: MessageBox = { draft: '', context: [], pictures: [], queue: EMPTY_QUEUE };

/**
 * Each thread has one message box, wherever the thread shows: as a page, over the Desk, or beside an app. Those are
 * separate panels that come and go, so what is in the box is kept here, by thread. The words and what is attached are
 * also there after Mobius is closed and started again; pictures and messages waiting to go last until it closes.
 */
const boxes = new Map<string, MessageBox>();

/** What is kept of a box while Mobius is closed. */
type Unsent = Pick<MessageBox, 'draft' | 'context'>;
const UNSENT_KEY = 'mobius.unsent';
/** The most threads whose unsent words are kept, and the most characters altogether: the oldest go first. */
const UNSENT_THREADS = 50;
const UNSENT_CHARS = 400_000;

export function readUnsent(text: string | null): Map<string, Unsent> {
  const kept = new Map<string, Unsent>();
  try {
    const list: unknown = JSON.parse(text ?? '[]');
    for (const one of Array.isArray(list) ? list : []) {
      const [thread, draft, context] = Array.isArray(one) ? one as unknown[] : [];
      if (typeof thread === 'string' && typeof draft === 'string') kept.set(thread, { draft, context: isContextList(context) ? context : [] });
    }
  } catch { /* Not ours to read: nothing is brought back. */ }
  return kept;
}

/** `kept` with this thread's box as it is now, the newest last. */
export function withUnsent(kept: ReadonlyMap<string, Unsent>, thread: string, { draft, context }: Unsent): string {
  const list = [...kept].filter(([id]) => id !== thread).map(([id, box]) => [id, box.draft, box.context] as const);
  if (draft.trim() !== '' || context.length > 0) list.push([thread, draft, context]);
  const newest = list.slice(-UNSENT_THREADS);
  while (newest.length > 1 && JSON.stringify(newest).length > UNSENT_CHARS) newest.shift();
  return JSON.stringify(newest);
}

const stored = (): string | null => { try { return window.localStorage.getItem(UNSENT_KEY); } catch { return null; } };
const unsaved = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** Writes what changed since the last time. Read again first: the floating Mobius is a window of its own with the same storage. */
function save(): void {
  clearTimeout(timer);
  timer = undefined;
  if (unsaved.size === 0) return;
  let text = stored();
  for (const thread of unsaved) text = withUnsent(readUnsent(text), thread, boxOf(thread));
  unsaved.clear();
  try { window.localStorage.setItem(UNSENT_KEY, text ?? '[]'); } catch { /* Kept until Mobius closes. */ }
}
/** Words are written a moment after the last key; a box that was emptied (sent) at once, so it can't come back. */
function keep(thread: string): void {
  if (typeof window === 'undefined') return;
  unsaved.add(thread);
  const { draft, context } = boxOf(thread);
  if (draft === '' && context.length === 0) save();
  else { clearTimeout(timer); timer = setTimeout(save, 250); }
}

let back = false;
/** The words of last time, once, as the first box is looked at: by then this profile's own storage is in place (main.tsx). */
function bringBack(): void {
  if (back || typeof window === 'undefined') return;
  back = true;
  for (const [thread, unsent] of readUnsent(stored())) boxes.set(thread, { ...EMPTY, ...unsent });
  window.addEventListener('pagehide', save);
  // Changed in the other window: the thread's box here follows, unless something is being typed in it here.
  window.addEventListener('storage', (e) => {
    if (e.key !== UNSENT_KEY) return;
    const was = readUnsent(e.oldValue), now = readUnsent(e.newValue);
    for (const thread of new Set([...was.keys(), ...now.keys()])) {
      const next = now.get(thread) ?? { draft: '', context: [] };
      if (unsaved.has(thread) || JSON.stringify(was.get(thread)) === JSON.stringify(next)) continue;
      boxes.set(thread, { ...boxOf(thread), ...next });
    }
    for (const told of [...listeners]) told();
  });
}

const seen = new Map<string, TurnSeen>();
const listeners = new Set<() => void>();
const listen = (told: () => void) => { listeners.add(told); return () => { listeners.delete(told); }; };

export const boxOf = (thread: string): MessageBox => { bringBack(); return boxes.get(thread) ?? EMPTY; };

export function changeBox<K extends keyof MessageBox>(thread: string, part: K, next: SetStateAction<MessageBox[K]>): void {
  const box = boxOf(thread);
  const value = typeof next === 'function' ? next(box[part]) : next;
  if (Object.is(value, box[part])) return;
  boxes.set(thread, { ...box, [part]: value });
  if (part === 'draft' || part === 'context') keep(thread);
  for (const told of [...listeners]) told();
}

/**
 * A thread nothing was said in gave way to another (a new one at the start, one picked from the list): what was being
 * written goes along, as it was written for no thread yet. Words the other already holds stay.
 */
export function bringAlong(from: string, to: string): void {
  const { draft, context, pictures, queue } = boxOf(from), there = boxOf(to);
  if (draft === '' && context.length === 0 && pictures.length === 0) return;
  if (there.draft !== '' || there.context.length > 0 || there.pictures.length > 0) return;
  boxes.set(to, { ...there, draft, context, pictures });
  boxes.set(from, { ...EMPTY, queue });
  keep(to);
  keep(from);
  for (const told of [...listeners]) told();
}

/**
 * The waiting message to send now that the thread's state is `now`, if any. Each end of a turn counts once, also when
 * two panels show the thread. One that ended while no panel showed it (`arriving`) leaves the queue for the person.
 */
export function nextToSend(thread: string, now: TurnSeen & { ended?: TurnEnd }, before: boolean, arriving: boolean): Queued | null {
  const { queue } = boxOf(thread);
  if (arriving && before && !now.busy && queue.items.length > 0) {
    changeBox(thread, 'queue', { ...queue, paused: true });
    return null;
  }
  const step = afterTurn(queue, before, now.busy, now.ended);
  changeBox(thread, 'queue', step.queue);
  return step.send;
}

/** The thread was deleted: what was in its box goes with it. */
export function forgetBox(thread: string): void {
  if (!boxes.delete(thread)) return;
  keep(thread);
  for (const told of [...listeners]) told();
}

/** How the thread's state was when any panel last looked, and `now` in its place. */
export function lookedAt(thread: string, now: TurnSeen): TurnSeen {
  const was = seen.get(thread) ?? now;
  seen.set(thread, now);
  return was;
}

/** The thread's message box, and how to change each part of it. */
export function useMessageBox(thread: string) {
  const box = useSyncExternalStore(listen, () => boxOf(thread), () => boxOf(thread));
  const setDraft = useCallback((next: SetStateAction<string>) => changeBox(thread, 'draft', next), [thread]);
  const setContext = useCallback((next: SetStateAction<ContextItem[]>) => changeBox(thread, 'context', next), [thread]);
  const setPictures = useCallback((next: SetStateAction<string[]>) => changeBox(thread, 'pictures', next), [thread]);
  const setQueue = useCallback((next: SetStateAction<MessageQueue>) => changeBox(thread, 'queue', next), [thread]);
  return { ...box, setDraft, setContext, setPictures, setQueue };
}
