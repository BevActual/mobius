import { expect, it } from 'vitest';
import type { HelpersState } from '@mobius/shared';
import type { LauncherItem } from './Launcher';
import { asksForPhotos, inThem, meaningRows, type MeaningAsk } from './launcher-meaning';

const finding = { on: '' as const, done: 0, of: 0, problem: null };
const state = (more: Partial<HelpersState> = {}): HelpersState => ({
  words: { state: 'missing', size: 34_800_000 }, photos: { state: 'missing', size: 155_800_000 }, find: { documents: finding, photos: finding },
  mail: { on: '', learns: '', learned: 0, problem: null }, ...more,
});
const ask: LauncherItem = { id: 'ask', kind: 'ask', label: 'Ask Mobius', run: () => {} };
const given = (typed: string, more: Partial<MeaningAsk> = {}): MeaningAsk => ({ typed, list: [ask], scope: null, open: () => {}, turnOn: () => {}, ...more });
const labels = (rows: LauncherItem[]) => rows.map((r) => `${r.label}|${r.detail}${r.press ? `|${r.press}` : ''}`);

it('is offered only where it would have helped, each with its own download', () => {
  expect(labels(meaningRows(given('can I have a pet'), state(), null))).toEqual(['Find documents and notes by meaning|On this computer. A 35 MB download.|Turn on']);
  expect(labels(meaningRows(given('photos of boats'), state(), null))).toEqual(['Find photos by what is in them|On this computer. A 156 MB download.|Turn on']);
  expect(labels(meaningRows(given('boats', { scope: 'photo' }), state(), null))[0]).toMatch(/^Find photos/);
  expect(meaningRows(given('second cafe'), state(), null)).toEqual([]);
  // The words themselves found something, or the person said no.
  expect(meaningRows(given('can I have a pet', { list: [ask, { id: 'item-docs-docs:Home/Pets.md', kind: 'item', app: 'docs', label: 'Pets', run: () => {} }] }), state(), null)).toEqual([]);
  expect(meaningRows(given('can I have a pet'), state({ find: { documents: { ...finding, on: 'off' }, photos: finding } }), null)).toEqual([]);
  expect(meaningRows(given('can I have a pet'), null, null)).toEqual([]);
});

it('says how far it is while it comes and while it reads, and why it stopped', () => {
  const on = { documents: { ...finding, on: 'on' as const, done: 40, of: 312 }, photos: finding };
  expect(labels(meaningRows(given('can I have a pet'), state({ find: on, words: { state: 'getting', size: 34_800_000, done: 12_000_000 } }), null))).toEqual(['Getting it ready|12 of 35 MB']);
  expect(labels(meaningRows(given('can I have a pet'), state({ find: on, words: { state: 'ready', size: 1 } }), null))).toEqual(['Reading your documents and notes|40 of 312']);
  expect(labels(meaningRows(given('can I have a pet'), state({ find: on, words: { state: 'missing', size: 1, message: 'It could not be reached.' } }), null))).toEqual(['Find documents and notes by meaning|It could not be reached.|Try again']);
});

it('shows each file once, in the app asked for, with the line that fits', () => {
  const found = { text: 'a pet', found: { documents: [{ path: 'docs/Home/Lease.md', title: 'Lease', line: 5, text: 'One cat is fine.' }, { path: 'notes/Notes/Vet.md', title: 'Vet', line: 3, text: 'The dog on Friday.' }], photos: [{ path: 'photos/Trip/a.jpg', title: 'a.jpg' }] } };
  const opened: unknown[] = [];
  const open = (...what: unknown[]) => { opened.push(what); };
  const rows = meaningRows(given('a pet ', { open }), state(), found);
  expect(rows.map((r) => [r.kind, r.app, r.label, r.says])).toEqual([['meaning', 'docs', 'Lease', 'One cat is fine.'], ['meaning', 'notes', 'Vet', 'The dog on Friday.'], ['photo', 'photo', 'a.jpg', undefined]]);
  rows[0]!.run();
  expect(opened).toEqual([['docs/Home/Lease.md', 'One cat is fine.']]);
  expect(meaningRows(given('a pet', { list: [ask, { id: 'item-docs-text:Home/Lease.md', kind: 'item', app: 'docs', label: 'Lease', run: () => {} }] }), state(), found).map((r) => r.label)).toEqual(['Vet', 'a.jpg']);
  expect(meaningRows(given('a pet', { scope: 'notes' }), state(), found).map((r) => r.label)).toEqual(['Vet']);
  expect(meaningRows(given('another thing'), state(), found)).toEqual([]);
});

it('looks for what should be in the photos, without the word photo', () => {
  expect(inThem('photos of the sea')).toBe('the sea');
  expect(inThem('find my pictures of boats at night')).toBe('boats at night');
  expect(inThem('sunset photo')).toBe('sunset');
  expect(asksForPhotos('Photoshop file')).toBe(false);
});
