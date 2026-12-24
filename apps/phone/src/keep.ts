/** What the phone keeps, in its own database: its key, the computer it belongs to, and what waits for the computer. */

export interface Computer { key: Uint8Array; computer: string; relay: string }
/** Something added while the computer was off. `act`: a voice note is kept as a note, or asked. */
export type Waiting = { id: string; at: number } & (
  | { kind: 'photo'; data: Blob }
  | { kind: 'voice'; data: Blob; seconds: number; act: 'note' | 'ask' }
  | { kind: 'text'; text: string }
);

const wait = <T>(r: IDBRequest<T>): Promise<T> => new Promise((done, no) => { r.onsuccess = () => done(r.result); r.onerror = () => no(r.error); });
let opened: Promise<IDBDatabase> | undefined;
const open = () => (opened ??= (() => {
  const r = indexedDB.open('mobius', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('computer'); r.result.createObjectStore('waiting', { keyPath: 'id' }); };
  return wait(r);
})());
const store = async (name: 'computer' | 'waiting', mode: IDBTransactionMode) => (await open()).transaction(name, mode).objectStore(name);

export const computer = async (): Promise<Computer | undefined> => wait((await store('computer', 'readonly')).get('it') as IDBRequest<Computer | undefined>);
export const setComputer = async (c: Computer): Promise<void> => { await wait((await store('computer', 'readwrite')).put(c, 'it')); };
export const forget = async (): Promise<void> => { await wait((await store('computer', 'readwrite')).clear()); await wait((await store('waiting', 'readwrite')).clear()); };

export const waiting = async (): Promise<Waiting[]> => (await wait((await store('waiting', 'readonly')).getAll() as IDBRequest<Waiting[]>)).sort((a, b) => a.at - b.at);
export const add = async (w: Waiting): Promise<void> => { await wait((await store('waiting', 'readwrite')).put(w)); };
export const drop = async (id: string): Promise<void> => { await wait((await store('waiting', 'readwrite')).delete(id)); };
