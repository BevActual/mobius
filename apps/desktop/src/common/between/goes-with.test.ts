import { describe, expect, it } from 'vitest';
import type { Message } from '@mobius/shared';
import { madeIn, targetOf, taskOf } from './goes-with';

const call = (id: string, name: string, args: unknown, content = '{}', is_error = false): Message[] => [
  { role: 'assistant', text: '', tool_calls: [{ id, name, arguments: args }] } as Message,
  { role: 'tool', call_id: id, name, content, is_error } as Message,
];

it('opens a chat message where it was written, whatever its ids hold', () => {
  const id = ['matrix:@ana:x', '!ops/1:x', '$m 1'].map(encodeURIComponent).join('/');
  expect(targetOf({ kind: 'message', id, title: '#Ops' })).toEqual({ app: 'messages', account: 'matrix:@ana:x', channel: '!ops/1:x', message: '$m 1', title: '#Ops' });
  expect(targetOf({ kind: 'message', id: 'only', title: '' })).toBeNull();
});

describe('what goes together', () => {
  it('finds what the last job made, once each, and not what failed', () => {
    const history: Message[] = [
      { role: 'user', text: 'Before' } as Message, ...call('0', 'tasks.add', { text: 'Old' }),
      { role: 'user', text: 'Take care of it' } as Message,
      ...call('1', 'mail.read', { id: 'a/inbox/1' }),
      ...call('2', 'files.write', { path: 'docs/P2/Brief.md', text: 'x' }),
      ...call('3', 'files.write', { path: 'docs/P2/Brief.md', text: 'y' }),
      ...call('4', 'tasks.add', { tasks: [{ text: 'Send the figures', due: '2026-12-24' }, { text: 'Book it' }] }),
      ...call('5', 'calendar.add', { calendar: 'Work', title: 'Call', start: '2026-12-24T10:00' }, '{"id":"e1","calendar":"Work","title":"Call","start":"2026-12-24T10:00"}'),
      ...call('6', 'calendar.add', { calendar: 'Work', title: 'No', start: '2026-12-25T10:00' }, 'refused', true),
    ];
    expect(madeIn(history)).toEqual([
      { kind: 'doc', path: 'P2/Brief.md', title: 'Brief' },
      { kind: 'task', list: 'Inbox', text: 'Send the figures', due: '2026-12-24' },
      { kind: 'task', list: 'Inbox', text: 'Book it', due: null },
      { kind: 'event', id: 'e1', calendar: 'Work', title: 'Call', start: '2026-12-24T10:00' },
    ]);
  });
  it('opens each where it lives, and only web pages on the web', () => {
    expect(taskOf('Kestrel/Send a/b')).toEqual({ list: 'Kestrel', text: 'Send a/b' });
    expect(targetOf({ kind: 'page', id: 'https://a.example', title: '' })).toEqual({ app: 'browser', url: 'https://a.example' });
    expect(targetOf({ kind: 'page', id: 'file:///etc/passwd', title: '' })).toBeNull();
  });
});
