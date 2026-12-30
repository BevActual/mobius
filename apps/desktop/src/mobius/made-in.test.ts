import { expect, it } from 'vitest';
import type { Item } from './conversation';
import { madeIn } from './made-in';

const card = (id: string, args: object, status: 'done' | 'failed' = 'done') => ({ kind: 'tool', id, callId: id, name: 'show.card', status, args }) as Item;
const says = (id: string, text: string) => ({ kind: 'assistant', id, text, streaming: false }) as Item;
const asks = (id: string) => ({ kind: 'user', id, text: 'What is left?' }) as Item;

it('puts a turn’s cards under its last answer, and leaves out one that failed or is on the Desk', () => {
  const items = [asks('1'), says('2', 'Let me look.'), card('3', { title: 'Bad', rows: [] }, 'failed'), card('4', { title: 'Left', rows: ['a'] }), card('5', { title: 'Kept', on: 'desk', rows: ['a'] }), says('6', 'Two things.'), asks('7'), says('8', 'Fine.')];
  expect(items.map((i, at) => (i.kind === 'assistant' ? madeIn(items, at).map((c) => c.title) : []))).toEqual([[], [], [], [], [], ['Left'], [], []]);
  // A model that says its words before the card has it under them all the same.
  expect(madeIn([asks('1'), says('2', 'Two things.'), card('3', { title: 'Left', rows: ['a'] })], 1)).toHaveLength(1);
});
