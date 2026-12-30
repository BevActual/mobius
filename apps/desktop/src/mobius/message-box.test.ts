import { expect, it } from 'vitest';
import { boxOf, bringAlong, changeBox, lookedAt, nextToSend, readUnsent, withUnsent } from './message-box';
import { ranSince, type TurnSeen } from './conversation';
import { enqueue } from './message-queue';

const at = (conversation: string, busy: boolean, over = 0) => ({ conversation, busy, over, ended: 'done' as const });
/** What one panel does when its thread's state changes. */
const look = (now: TurnSeen & { ended: 'done' }, arriving = false) => nextToSend(now.conversation!, now, ranSince(lookedAt(now.conversation!, now), now), arriving);

it('keeps each thread’s words, attachments and pictures, and gives none to another thread', () => {
  changeBox('a', 'draft', 'half a line');
  changeBox('a', 'context', [{ kind: 'file', title: 'Quote', source: 'Quote.md', text: 'x' }]);
  changeBox('a', 'pictures', (was) => [...was, 'data:1']);
  expect(boxOf('a')).toMatchObject({ draft: 'half a line', context: [{ title: 'Quote' }], pictures: ['data:1'] });
  expect(boxOf('b')).toMatchObject({ draft: '', context: [], pictures: [] });
});

it('sends one waiting message for each turn that ends, also with two panels on the thread', () => {
  look(at('q', true), true);
  changeBox('q', 'queue', (q) => enqueue(enqueue(q, 'first'), 'second'));
  // The thread moved to another panel while Mobius works.
  expect(look(at('q', true), true)).toBeNull();
  expect(look(at('q', false, 1))?.text).toBe('first');
  expect(look(at('q', false, 1))).toBeNull();
  expect(boxOf('q').queue.items.map((i) => i.text)).toEqual(['second']);
});

it('leaves what waited to the person when the turn ended while no panel showed the thread', () => {
  look(at('w', true), true);
  changeBox('w', 'queue', (q) => enqueue(q, 'and then this'));
  expect(look(at('w', false, 1), true)).toBeNull();
  expect(boxOf('w').queue).toMatchObject({ paused: true, items: [{ text: 'and then this' }] });
});

it('brings what was being written along from a thread not begun, unless the other holds something already', () => {
  changeBox('new', 'draft', 'typed at the start');
  bringAlong('new', 'next');
  expect([boxOf('new').draft, boxOf('next').draft]).toEqual(['', 'typed at the start']);
  changeBox('new', 'draft', 'more');
  bringAlong('new', 'next');
  expect([boxOf('new').draft, boxOf('next').draft]).toEqual(['more', 'typed at the start']);
});

it('keeps the unsent words and attachments of the newest threads for the next start, and none of what was sent', () => {
  const quote = { kind: 'file' as const, title: 'Quote', source: 'Quote.md', text: 'x' };
  let kept = withUnsent(readUnsent(null), 'a', { draft: 'half a question', context: [quote] });
  kept = withUnsent(readUnsent(kept), 'b', { draft: 'other', context: [] });
  expect([...readUnsent(kept)]).toEqual([['a', { draft: 'half a question', context: [quote] }], ['b', { draft: 'other', context: [] }]]);
  kept = withUnsent(readUnsent(kept), 'a', { draft: '', context: [] });
  expect([...readUnsent(kept).keys()]).toEqual(['b']);
  for (let i = 0; i < 60; i++) kept = withUnsent(readUnsent(kept), `t${i}`, { draft: 'x'.repeat(20_000), context: [] });
  expect(kept.length).toBeLessThanOrEqual(400_000);
  expect([...readUnsent(kept).keys()].at(-1)).toBe('t59');
  expect([...readUnsent('not json'), ...readUnsent('[["a",1],3]')]).toEqual([]);
});
