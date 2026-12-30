import { useCallback, useSyncExternalStore, type SetStateAction } from 'react';
import type { ContextItem } from '@mobius/shared';
import type { TurnSeen } from './conversation';
import { EMPTY_QUEUE, afterTurn, type MessageQueue, type Queued, type TurnEnd } from './message-queue';

/** What is in a thread's message box: the words, what is attached, the pictures, and the messages waiting to go. */
export interface MessageBox { draft: string; context: ContextItem[]; pictures: string[]; queue: MessageQueue }

const EMPTY: MessageBox = { draft: '', context: [], pictures: [], queue: EMPTY_QUEUE };

/**
 * Each thread has one message box, wherever the thread shows: as a page, over the Desk, or beside an app. Those are
 * separate panels that come and go, so what is in the box is kept here, by thread, until Mobius closes.
 */
const boxes = new Map<string, MessageBox>();
const seen = new Map<string, TurnSeen>();
const listeners = new Set<() => void>();
const listen = (told: () => void) => { listeners.add(told); return () => { listeners.delete(told); }; };

export const boxOf = (thread: string): MessageBox => boxes.get(thread) ?? EMPTY;

export function changeBox<K extends keyof MessageBox>(thread: string, part: K, next: SetStateAction<MessageBox[K]>): void {
  const box = boxOf(thread);
  const value = typeof next === 'function' ? next(box[part]) : next;
  if (Object.is(value, box[part])) return;
  boxes.set(thread, { ...box, [part]: value });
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
