import { describe, expect, it } from 'vitest';
import { rememberTitles } from '../../common/work/titles';
import type { Item } from '../../mobius/conversation';
import { firstWords, thingsIn, threadGroups } from './desk-threads';

const chat = (id: string, title: string, updated_ms: number, messages = 2) => ({ id, title, updated_ms, messages });
const spaces = [{ id: 'k', name: 'Kestrel', threads: ['a', 'b'] }, { id: 'h', name: 'Hiring', threads: ['c'] }];
const list = [chat('a', 'Cell quotes', 1), chat('b', 'Build week', 5), chat('c', 'Shortlist', 9), chat('d', 'Porto', 3), chat('e', 'Not begun', 9, 0)];
const said = (groups: { label: string; chats: { id: string }[] }[]) => groups.map((g) => `${g.label}: ${g.chats.map((c) => c.id).join(' ')}`);
const did = (name: string, args: unknown, status = 'done') => ({ kind: 'tool', id: name, callId: name, name, args, status }) as unknown as Item;

describe('threads on the Desk', () => {
  it('are listed by space, this one first, then the Desk, newest first', () => {
    expect(said(threadGroups(list, spaces, 'k'))).toEqual(['Kestrel: b a', 'Desk: d', 'Hiring: c']);
    expect(said(threadGroups(list, spaces, ''))).toEqual(['Desk: d', 'Kestrel: b a', 'Hiring: c']);
  });
  it('are found by name, and the one about what is open comes first', () => {
    expect(said(threadGroups(list, spaces, 'k', 'BUILD'))).toEqual(['Kestrel: b']);
    expect(said(threadGroups(list, spaces, 'k', '', { id: 'd', label: 'Brief' }))).toEqual(['About Brief: d', 'Kestrel: b a', 'Hiring: c']);
  });
  it('show what they changed before what they read, each once, and nothing still running', () => {
    const items = [did('files.read', { path: 'docs/P2/Brief.md' }), did('files.read', { path: 'notes/P2/Supplier.md' }), did('files.read', { path: 'notes/P2/Later.md' }, 'running')];
    expect(thingsIn(items, ['docs/P2/Brief.md']).map((t) => [t.thing.path, t.changed])).toEqual([['docs/P2/Brief.md', true], ['notes/P2/Supplier.md', false]]);
  });
  it('name a page by its title, and show a database they read from or wrote to', () => {
    rememberTitles('docs', [{ pages: [{ path: 'Work/Untitled.md', title: 'Round 1 plan' }] }]);
    const items = [did('db.execute', { database: 'Findings', sql: 'insert' }), did('db.query', { database: 'Findings.sqlite', sql: 'select' })];
    expect(thingsIn(items, ['docs/Work/Untitled.md']).map((t) => [t.thing.label, t.changed])).toEqual([['Round 1 plan', true], ['Findings', false]]);
    rememberTitles('docs', []);
  });
  it('are called by the first line asked until they have a name', () => {
    expect(firstWords([{ kind: 'user', id: 'u', text: ' Are we ready?\nFor Thursday' } as Item])).toBe('Are we ready?');
    expect(firstWords([])).toBe('');
  });
});
