import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Contact, ContactDraft, ContactValue } from '@mobius/shared';
import { addPerson, findPerson, gained } from './add-person';

const values = (v: ContactDraft['emails']): ContactValue[] => (v ?? []).map((x) => (typeof x === 'string' ? { value: x, label: '' } : x));
let book: Contact[];
let n: number;
const card = (id: string, name: string, emails: string[] = [], phones: string[] = []): Contact => ({ book: 'Contacts', id, name, emails: values(emails), phones: values(phones), org: '', title: '', note: '', birthday: '', addresses: [], urls: [], groups: [], photo: '', version: 'v0' });
const had = (globalThis as { window?: unknown }).window;

beforeEach(() => {
  book = [];
  n = 0;
  const contacts = {
    byEmail: async (e: string) => book.find((c) => c.emails.some((x) => x.value.toLowerCase() === e.toLowerCase())) ?? null,
    search: async (q: string) => book.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())),
    save: async (_b: string, id: string | null, d: ContactDraft, version?: string) => {
      n += 1;
      const was = book.find((c) => c.id === id);
      if (was && version !== was.version) return { ok: false, message: 'changed elsewhere' };
      const now: Contact = { ...(was ?? card(`new${n}`, '')), ...(d.name ? { name: d.name } : {}), ...(d.emails ? { emails: values(d.emails) } : {}), ...(d.phones ? { phones: values(d.phones) } : {}), ...(d.org !== undefined ? { org: d.org } : {}), ...(d.addresses ? { addresses: values(d.addresses) } : {}), version: `v${n}` };
      book = [...book.filter((c) => c.id !== now.id), now];
      return now;
    },
    remove: async (_b: string, id: string) => { book = book.filter((c) => c.id !== id); return { book: 'Contacts', removed: id, text: '' }; },
  };
  (globalThis as { window?: unknown }).window = { mobius: { contacts } };
});
afterEach(() => { (globalThis as { window?: unknown }).window = had; });

test('someone is known by their address, or by their exact name when there is none', async () => {
  book = [card('r', 'Ruth Ellis', ['ruth@x.com'])];
  expect(await findPerson({ name: 'R. Ellis', email: 'RUTH@x.com' })).toMatchObject({ state: 'known', contact: { id: 'r' } });
  expect(await findPerson({ name: 'ruth ellis' })).toMatchObject({ state: 'known' });
  expect(await findPerson({ name: 'Ruth' })).toEqual({ state: 'unknown' });
  expect(await findPerson({ name: 'Ruth Ellis', email: 'ruth@y.com' })).toMatchObject({ state: 'namesake' });
});

test('someone new gets one card with their number, named from the address when they give no name, and Undo removes it', async () => {
  const done = await addPerson({ name: '', email: 'sam.okafor@x.com', phone: { value: '+44 7700 900123', label: 'cell' } });
  expect(done).toMatchObject({ contact: { name: 'Sam Okafor', phones: [{ value: '+44 7700 900123', label: 'cell' }] } });
  if (typeof done === 'string') throw new Error(done);
  expect(await done.undo()).toBeNull();
  expect(book).toEqual([]);
});

test('a card there gains only what is new, and Undo puts back what it had', async () => {
  const ruth = card('r', 'Ruth Ellis', ['ruth@x.com'], ['+44 7700 900123']);
  book = [ruth];
  expect(gained(ruth, { name: 'Ruth Ellis', email: 'Ruth@X.com', phone: { value: '07700 900123', label: '' } })).toEqual({});
  const done = await addPerson({ name: 'Ruth Ellis', email: 'ruth@y.com' }, ruth);
  if (typeof done === 'string') throw new Error(done);
  expect(book[0]!.emails.map((e) => e.value)).toEqual(['ruth@x.com', 'ruth@y.com']);
  expect(await done.undo()).toBeNull();
  expect(book[0]!.emails.map((e) => e.value)).toEqual(['ruth@x.com']);
});

test('a customer keeps their company and postal address; a card there keeps its own company and gains only a new address', async () => {
  const made = await addPerson({ name: 'Mara Castell', email: 'mara@x.com', org: 'Harbour Books', address: '4 Quay Street\nBristol BS1 4DJ' });
  if (typeof made === 'string') throw new Error(made);
  expect(made.contact).toMatchObject({ org: 'Harbour Books', addresses: [{ value: '4 Quay Street\nBristol BS1 4DJ' }] });
  expect(gained(made.contact, { name: 'Mara Castell', org: 'Another', address: '4 Quay Street, Bristol, BS1 4DJ' })).toEqual({});
  const more = await addPerson({ name: 'Mara Castell', org: 'Another', address: '18 Mill Lane' }, made.contact);
  if (typeof more === 'string') throw new Error(more);
  expect(more.contact).toMatchObject({ org: 'Harbour Books' });
  expect(more.contact.addresses).toHaveLength(2);
  expect(await more.undo()).toBeNull();
  expect(book[0]!.addresses).toHaveLength(1);
});

test('an address someone has already never makes a second card', async () => {
  book = [card('r', 'Ruth Ellis', ['ruth@x.com'])];
  expect(await addPerson({ name: 'Ruthie', email: 'ruth@x.com' })).toBe('ruth@x.com is on Ruth Ellis’s card already.');
  expect(book).toHaveLength(1);
});

test('a change made elsewhere since is said, not written over', async () => {
  book = [card('r', 'Ruth Ellis', ['ruth@x.com'])];
  expect(await addPerson({ name: 'Ruth Ellis', email: 'r@y.com' }, { ...book[0]!, version: 'old' })).toBe('changed elsewhere');
});
