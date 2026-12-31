/** What the phone keeps, in its own database: its key, the computer it belongs to, what waits for the computer, and a copy
 *  of what it last showed. */
import type { PhoneAct } from '@mobius/shared';

export interface Computer { key: Uint8Array; computer: string; relay: string }
/** What a voice note becomes once its words are written down. */
export type Then = { act: 'note' } | { act: 'ask' } | { act: 'task'; view: string } | { act: 'event'; day: string };
/** A press or words for one of the computer's apps, as it is asked. */
export type Doing = PhoneAct | { act: 'note'; text: string } | { act: 'keep' | 'send' | 'discard'; key: string; body?: string };
/** Something added while the computer was off. `problem`: the computer said why it could not be done, so it waits for the
 *  person and is not tried again by itself. */
export type Waiting = { id: string; at: number; problem?: string } & (
  | { kind: 'photo'; data: Blob; into?: 'notes' }
  | { kind: 'voice'; data: Blob; seconds: number; act: Then | 'note' | 'ask' }
  | { kind: 'text'; text: string }
  | { kind: 'do'; app: string; title: string; doing: Doing }
);
/** What was last seen of one page, and when. */
export interface Seen { value: unknown; at: number }

const wait = <T>(r: IDBRequest<T>): Promise<T> => new Promise((done, no) => { r.onsuccess = () => done(r.result); r.onerror = () => no(r.error); });
let opened: Promise<IDBDatabase> | undefined;
const open = () => (opened ??= (() => {
  const r = indexedDB.open('mobius', 2);
  r.onupgradeneeded = (e) => {
    if (e.oldVersion < 1) { r.result.createObjectStore('computer'); r.result.createObjectStore('waiting', { keyPath: 'id' }); }
    if (e.oldVersion < 2) r.result.createObjectStore('seen');
  };
  return wait(r);
})());
const store = async (name: 'computer' | 'waiting' | 'seen', mode: IDBTransactionMode) => (await open()).transaction(name, mode).objectStore(name);

export const computer = async (): Promise<Computer | undefined> => wait((await store('computer', 'readonly')).get('it') as IDBRequest<Computer | undefined>);
export const setComputer = async (c: Computer): Promise<void> => { await wait((await store('computer', 'readwrite')).put(c, 'it')); };
export const forget = async (): Promise<void> => { for (const s of ['computer', 'waiting', 'seen'] as const) await wait((await store(s, 'readwrite')).clear()); };
/** Takes away the copy alone: this phone was removed on the computer. */
export const clearSeen = async (): Promise<void> => { await wait((await store('seen', 'readwrite')).clear()); };

export const waiting = async (): Promise<Waiting[]> => (await wait((await store('waiting', 'readonly')).getAll() as IDBRequest<Waiting[]>)).sort((a, b) => a.at - b.at);
export const add = async (w: Waiting): Promise<void> => { await wait((await store('waiting', 'readwrite')).put(w)); };
export const drop = async (id: string): Promise<void> => { await wait((await store('waiting', 'readwrite')).delete(id)); };

export const seen = async (key: string): Promise<Seen | undefined> => wait((await store('seen', 'readonly')).get(key) as IDBRequest<Seen | undefined>);
export const setSeen = async (key: string, value: unknown): Promise<void> => { await wait((await store('seen', 'readwrite')).put({ value, at: Date.now() } satisfies Seen, key)); };
export const dropSeen = async (key: string): Promise<void> => { await wait((await store('seen', 'readwrite')).delete(key)); };

/** What hasn't been seen again for a month, or is past the newest 400 pages, goes. */
export const tooOld = (all: readonly { key: string; at: number }[], now: number, most = 400): string[] =>
  [...all].sort((a, b) => b.at - a.at).filter((s, i) => i >= most || now - s.at > 30 * 86_400_000).map((s) => s.key);
export const tidy = async (): Promise<void> => {
  const at = await store('seen', 'readonly'), [keys, all] = await Promise.all([wait(at.getAllKeys()), wait(at.getAll() as IDBRequest<Seen[]>)]);
  for (const k of tooOld(keys.map((key, i) => ({ key: String(key), at: all[i]!.at })), Date.now())) await dropSeen(k);
};
