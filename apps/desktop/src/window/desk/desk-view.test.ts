import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkItem } from '../work-tabs';
const kept = new Map<string, string>();
const session = new Map<string, string>();
vi.stubGlobal('sessionStorage', { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => void session.set(k, v) });
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), clear: () => kept.clear() });
import { alsoIn, byUse, isBlank, countsOf, keepRows, keepView, needWords, openIn, readRows, readView, noteReply, thingOf, withReply, withSpaces } from './desk-view';
import { plainLines } from '../../common/pages/markdown';

const doc = (path: string) => JSON.stringify({ app: 'docs', path, title: path });
const tab = (id: string, over: Partial<WorkItem> = {}): WorkItem => ({ id, app: 'docs', ref: doc(`${id}.md`), label: id, at: 1, ...over } as WorkItem);
const kestrel = { id: 'k', name: 'Kestrel', threads: ['c1'], items: [] };

describe('what the Desk shows', () => {
  beforeEach(() => localStorage.clear());

  it('shows an answer on a card as words, not as it is written', () => {
    expect(plainLines('## Prices\n\n| Item | Price |\n| --- | ---: |\n| Wall bracket | $38 |\n\n- Total: **$746**\n1. See [the quote](docs/q.md) and `B4`\n\nA_b stays 3 * 4.')).toBe('Prices\nItem, Price\nWall bracket, $38\nTotal: $746\nSee the quote and B4\nA_b stays 3 * 4.');
  });

  it('says which space a card is kept in, and nothing for one in no space', () => {
    const held = { ...kestrel, items: [{ app: 'docs', ref: doc('a.md'), label: 'a' }] } as never;
    const cards = withSpaces([thingOf(tab('a')), thingOf(tab('b'))], [tab('a'), tab('b')], [held]);
    expect(cards.map((c) => c.space)).toEqual(['Kestrel', undefined]);
  });

  it('starts on Overview, a space on Open, and each remembers its own view', () => {
    expect([readView(''), readView('k')]).toEqual(['overview', 'open']);
    keepView('k', 'overview');
    expect([readView(''), readView('k'), readView('other')]).toEqual(['overview', 'overview', 'open']);
    localStorage.setItem('mobius.desk.views', 'not json');
    expect(readView('')).toBe('overview');
  });

  it('remembers for each space whether Open is a compact list', () => {
    keepRows('k', true);
    expect([readRows(''), readRows('k')]).toEqual([false, true]);
    keepRows('', true);
    keepRows('k', false);
    expect([readRows(''), readRows('k')]).toEqual([true, false]);
    localStorage.setItem('mobius.desk.rows', 'not json');
    expect(readRows('')).toBe(false);
  });

  it('puts pinned things first, a space’s own in the space, and leaves out a Home not begun', () => {
    const tabs = [tab('a'), tab('b', { pinned: true }), tab('c', { group: 'k' }), { id: 'h', app: 'agent', ref: '', label: 'Home', at: 1 } as WorkItem];
    expect(openIn(tabs, [kestrel], '').map((t) => t.tab)).toEqual(['b', 'a']);
    expect(openIn(tabs, [kestrel], 'k').map((t) => t.tab)).toEqual(['c']);
  });

  it('leaves out the empty page the Browser keeps once its last one is closed', () => {
    const page = (id: string, url: string) => tab(id, { app: 'browser', ref: JSON.stringify({ app: 'browser', tab: id, url }) });
    expect(openIn([page('a', ''), page('b', 'about:blank'), page('c', 'https://axion.example/'), tab('d', { app: 'browser', ref: '' })], [], '').map((t) => t.tab)).toEqual(['c', 'd']);
  });

  it('gives no card to a place looked at, and one to a message being written, where it is written', () => {
    const at = (id: string, app: string, label: string) => tab(id, { app, ref: '', label });
    expect(openIn([at('a', 'tasks', 'Today'), at('b', 'files', 'Workspace'), at('c', 'calendar', 'January'), at('d', 'mail', 'Inbox')], [], '').map((x) => x.tab)).toEqual(['d']);
    noteReply('k');
    const draft = { subject: 'Re: Second cafe', body: 'Yes, Tuesday.' }, mail = [at('d', 'mail', 'Inbox')];
    expect(withReply([], mail, draft, 'k').map((x) => [x.tab, x.label])).toEqual([['d', 'Re: Second cafe']]);
    expect(withReply([], mail, draft, '')).toEqual([]);
    expect(withReply([], mail, null, 'k')).toEqual([]);
  });

  it('keeps a document that is in a window of its own, marked, with its space\'s others', () => {
    expect(openIn([tab('a', { away: 'w1' }), tab('b')], [], '').map((t) => [t.tab, t.away])).toEqual([['a', true], ['b', undefined]]);
  });

  it('gives one thing the same key open and kept, so its card is followed between the views', () => {
    const open = openIn([tab('a')], [], '')[0]!;
    expect(thingOf({ app: 'docs', ref: doc('a.md'), label: 'a' }).key).toBe(open.key);
  });

  it('counts the rest by what it is, without what is open', () => {
    const chats = [{ id: 'c1', title: 'One', messages: 2, updated_ms: 1 }, { id: 'c2', title: 'Two', messages: 2, updated_ms: 2 }, { id: 'c3', title: 'Empty', messages: 0, updated_ms: 3 }];
    const recent = [{ app: 'docs', ref: doc('a.md'), label: 'a' }, { app: 'docs', ref: doc('z.md'), label: 'z' }];
    const also = alsoIn(openIn([tab('a')], [kestrel], ''), [kestrel], '', chats, recent, [tab('a')]);
    expect(countsOf(also).map((c) => c.words).sort()).toEqual(['1 document', '1 thread']);
  });

  it('says how many wait in plain words', () => expect([0, 1, 3].map(needWords)).toEqual(['', '1 needs you', '3 need you']));

  it('puts what was worked in last first, and the rest as they were', () => {
    expect(byUse([{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }], ['c', 'x', 'b']).map((t) => t.key)).toEqual(['c', 'b', 'a', 'd']);
  });

  it('names Mail by itself wherever it was left, and leaves out a browser with no page', () => {
    expect(thingOf({ app: 'mail', ref: '', label: 'Important' }).label).toBe('Mail');
    expect([{ app: 'browser', ref: '' }, { app: 'browser', ref: '{"url":"https://axion.example/"}' }, { app: 'docs', ref: '' }].map(isBlank)).toEqual([true, false, false]);
  });
});
