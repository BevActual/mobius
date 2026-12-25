/**
 * Contacts' state (docs/design/contacts-app.md): everyone in every address book, the place and words that pick who
 * shows, who is chosen, and the app's own Undo. Each change keeps what the card held before it, so Undo puts the card
 * back whole, extra lines and all. The address book also changes from Mail, Calendar, Mobius and a CardDAV sync;
 * `mobius:contacts-changed` reads it again.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type Contact, type ContactDraft, type NotesFailure } from '@mobius/shared';
import { keeperOf, keyOf, mergedDraft, type ContactsPlace } from '../../common/people/contacts-logic';

interface Step { label: string; undo(): Promise<void>; redo(): Promise<void> }

export interface ContactsState {
  people: Contact[] | null;
  /** The people (keyOf) Mobius added last. */
  made: ReadonlySet<string>;
  books: string[];
  place: ContactsPlace;
  setPlace(place: ContactsPlace): void;
  query: string;
  setQuery(query: string): void;
  /** The one shown on the right, as `book/id`. */
  chosen: string | null;
  setChosen(key: string | null): void;
  /** Everyone picked in the list (Ctrl or Shift click); always holds the chosen one. */
  picked: ReadonlySet<string>;
  setPicked(keys: ReadonlySet<string>): void;
  message: string;
  setMessage(text: string): void;
  /** Adds (no `id`) or changes a contact; returns the problem, if any. */
  save(book: string, before: Contact | null, fields: ContactDraft): Promise<Contact | string>;
  remove(people: readonly Contact[]): Promise<void>;
  move(people: readonly Contact[], to: string): Promise<void>;
  merge(set: readonly Contact[]): Promise<void>;
  addBook(name: string): Promise<string | null>;
  bringIn(book: string, text: string): Promise<void>;
  exportCards(people: readonly Contact[], name: string): Promise<void>;
  undo(): Promise<void>;
  redo(): Promise<void>;
  canUndo: boolean;
  canRedo: boolean;
}

const failed = (r: unknown): r is NotesFailure => isNotesFailure(r as never);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function useContacts(active: boolean): ContactsState {
  const api = window.mobius.contacts;
  const [people, setPeople] = useState<Contact[] | null>(null);
  const [books, setBooks] = useState<string[]>([]);
  const [place, setPlace] = useState<ContactsPlace>('all');
  const [query, setQuery] = useState('');
  const [chosen, setChosenState] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState('');
  // The people (keyOf) Mobius added last, to be seen arriving (arrive.ts).
  const [made, setMade] = useState<ReadonlySet<string>>(new Set());
  const shown = useRef(people);
  shown.current = people;
  const back = useRef<Step[]>([]);
  const ahead = useRef<Step[]>([]);
  const [, bump] = useState(0);

  // Reads overlap (every change on disk asks for one, and so does each action when it is done), and an older read
  // can come back after a newer one: only the read asked for last is shown, or the list goes back a step (a person
  // put back by Undo was missing until the next change).
  const reads = useRef(0);
  const load = useCallback(async (byMobius = false) => {
    if (!api) { setPeople([]); return; }
    const mine = ++reads.current;
    const [list, names] = await Promise.all([api.list(), api.books()]);
    if (mine !== reads.current) return;
    if (byMobius && shown.current && !failed(list)) {
      const had = new Set(shown.current.map(keyOf));
      setMade(new Set(list.map(keyOf).filter((k) => !had.has(k))));
    }
    setPeople(failed(list) ? [] : list);
    setBooks(failed(names) ? [] : names);
  }, [api]);

  useEffect(() => {
    if (!active || !api) return undefined;
    void load();
    return api.onChanged((change) => void load(change.by !== 'person' && change.by !== 'undo'));
  }, [active, api, load]);

  const setChosen = useCallback((key: string | null) => { setChosenState(key); setPicked((was) => (key === null ? (was.size ? new Set() : was) : was.size === 1 && was.has(key) ? was : new Set([key]))); }, []);

  const did = useCallback((step: Step) => {
    back.current = [...back.current.slice(-49), step];
    ahead.current = [];
    bump((n) => n + 1);
  }, []);

  const textOf = useCallback(async (c: Pick<Contact, 'book' | 'id'>) => {
    const got = await api?.card(c.book, c.id);
    return got && !failed(got) ? got.text : null;
  }, [api]);

  const save = useCallback(async (book: string, before: Contact | null, fields: ContactDraft): Promise<Contact | string> => {
    if (!api) return 'Contacts are not available.';
    const was = before ? await textOf(before) : null;
    const saved = await api.save(before?.book ?? book, before?.id ?? null, fields, before?.version);
    if (failed(saved)) return saved.conflict ? 'This contact changed elsewhere. It has been read again.' : saved.message;
    const now = await textOf(saved);
    if (before && was && now) {
      did({ label: `change ${saved.name}`, undo: async () => { await api.replace(saved.book, saved.id, was); }, redo: async () => { await api.replace(saved.book, saved.id, now); } });
    } else if (!before && now) {
      did({ label: `add ${saved.name}`, undo: async () => { await api.remove(saved.book, saved.id); }, redo: async () => { await api.restore(saved.book, saved.id, now); } });
    }
    await load();
    return saved;
  }, [api, did, load, textOf]);

  const remove = useCallback(async (list: readonly Contact[]) => {
    if (!api || !list.length) return;
    const gone: { book: string; id: string; text: string }[] = [];
    for (const c of list) {
      const r = await api.remove(c.book, c.id, c.version);
      if (failed(r)) { setMessage(r.conflict ? `${c.name} changed elsewhere, so it was kept.` : r.message); continue; }
      gone.push({ book: c.book, id: c.id, text: r.text });
    }
    if (gone.length) {
      did({ label: `delete ${plural(gone.length, 'contact')}`,
        undo: async () => { for (const g of gone) await api.restore(g.book, g.id, g.text); },
        redo: async () => { for (const g of gone) await api.remove(g.book, g.id); } });
      setMessage(`Deleted ${list.length === 1 && list[0] ? list[0].name : plural(gone.length, 'contact')}. Undo puts ${gone.length === 1 ? 'it' : 'them'} back.`);
      setChosen(null);
    }
    await load();
  }, [api, did, load, setChosen]);

  const move = useCallback(async (list: readonly Contact[], to: string) => {
    if (!api) return;
    const moved: { from: string; to: string; id: string; was: string }[] = [];
    for (const c of list.filter((x) => x.book !== to)) {
      const r = await api.move(c.book, c.id, to, c.version);
      if (failed(r)) { setMessage(r.message); continue; }
      moved.push({ from: c.book, to: r.book, id: r.id, was: c.id });
      if (chosen === keyOf(c)) setChosen(keyOf(r));
    }
    if (moved.length) {
      let where = moved.map((m) => ({ ...m }));
      did({ label: `move ${plural(moved.length, 'contact')}`,
        undo: async () => { const next = []; for (const m of where) { const r = await api.move(m.to, m.id, m.from); if (!failed(r)) next.push({ ...m, id: r.id }); } where = next; },
        redo: async () => { const next = []; for (const m of where) { const r = await api.move(m.from, m.id, m.to); if (!failed(r)) next.push({ ...m, id: r.id }); } where = next; } });
      setMessage(`Moved ${moved.length === 1 && list[0] ? list[0].name : plural(moved.length, 'contact')} to ${to}.`);
    }
    await load();
  }, [api, chosen, did, load, setChosen]);

  const merge = useCallback(async (set: readonly Contact[]) => {
    if (!api || set.length < 2) return;
    const keeper = keeperOf(set);
    const others = set.filter((c) => c !== keeper);
    const keeperWas = await textOf(keeper);
    const saved = await api.save(keeper.book, keeper.id, mergedDraft(keeper, others), keeper.version);
    if (failed(saved) || !keeperWas) { setMessage(failed(saved) ? saved.message : 'That contact is gone.'); await load(); return; }
    const gone: { book: string; id: string; text: string }[] = [];
    for (const c of others) {
      const r = await api.remove(c.book, c.id);
      if (!failed(r)) gone.push({ book: c.book, id: c.id, text: r.text });
    }
    const keeperNow = await textOf(saved);
    did({ label: `merge ${saved.name}`,
      undo: async () => { await api.replace(saved.book, saved.id, keeperWas); for (const g of gone) await api.restore(g.book, g.id, g.text); },
      redo: async () => { if (keeperNow) await api.replace(saved.book, saved.id, keeperNow); for (const g of gone) await api.remove(g.book, g.id); } });
    setMessage(`Merged ${plural(set.length, 'card')} into ${saved.name}.`);
    setChosen(keyOf(saved));
    await load();
  }, [api, did, load, setChosen, textOf]);

  const addBook = useCallback(async (name: string) => {
    const r = await api?.addBook(name);
    if (!r || failed(r)) return r?.message ?? 'Contacts are not available.';
    await load();
    setPlace(`book:${r.book}`);
    return null;
  }, [api, load]);

  const bringIn = useCallback(async (book: string, text: string) => {
    if (!api) return;
    const r = await api.importCards(book, text);
    if (failed(r)) { setMessage(r.message); return; }
    const added = r.added.map((id) => ({ book: r.book, id, text: '' }));
    if (added.length) {
      did({ label: `bring in ${plural(added.length, 'contact')}`,
        undo: async () => { for (const a of added) { const g = await api.remove(a.book, a.id); if (!failed(g)) a.text = g.text; } },
        redo: async () => { for (const a of added) if (a.text) await api.restore(a.book, a.id, a.text); } });
    }
    const left = [r.skipped ? `${plural(r.skipped, 'was', 'were')} already here` : '', r.unreadable ? `${r.unreadable} could not be read` : ''].filter(Boolean).join(', ');
    setMessage(`Brought in ${plural(added.length, 'contact')} to ${r.book}${left ? ` (${left})` : ''}.`);
    await load();
  }, [api, did, load]);

  const exportCards = useCallback(async (list: readonly Contact[], name: string) => {
    if (!api || !list.length) return;
    const r = await api.exportCards(name, list.map((c) => [c.book, c.id]));
    setMessage(failed(r) ? r.message : `Saved ${plural(r.count, 'contact')} as ${r.path}.`);
  }, [api]);

  const undo = useCallback(async () => {
    const step = back.current.at(-1);
    if (!step) return;
    back.current = back.current.slice(0, -1);
    await step.undo();
    ahead.current = [...ahead.current, step];
    setMessage(`Undid: ${step.label}.`);
    bump((n) => n + 1);
    await load();
  }, [load]);

  const redo = useCallback(async () => {
    const step = ahead.current.at(-1);
    if (!step) return;
    ahead.current = ahead.current.slice(0, -1);
    await step.redo();
    back.current = [...back.current, step];
    setMessage(`Redid: ${step.label}.`);
    bump((n) => n + 1);
    await load();
  }, [load]);

  return useMemo(() => ({
    people, made, books, place, setPlace, query, setQuery, chosen, setChosen, picked, setPicked, message, setMessage,
    save, remove, move, merge, addBook, bringIn, exportCards, undo, redo,
    canUndo: back.current.length > 0, canRedo: ahead.current.length > 0,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [people, books, place, query, chosen, setChosen, picked, message, save, remove, move, merge, addBook, bringIn, exportCards, undo, redo, back.current.length, ahead.current.length]);
}
