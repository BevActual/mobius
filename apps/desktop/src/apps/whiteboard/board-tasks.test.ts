import { expect, test } from 'vitest';
import type { Board, BoardItem } from './board-format';
import { thingsToDo, wordsToDo } from './board-tasks';

const note = (id: string, x: number, y: number, text: string): BoardItem => ({ id, type: 'sticky', x, y, w: 180, h: 180, color: 'yellow', text });
const board: Board = { version: 1, items: [
  note('c', 0, 240, 'Call the\nplumber by Friday'),
  note('b', 220, -12, 'Order cups'),
  note('a', 0, 0, 'Pick a name'),
  note('d', 220, 230, '- [ ] Menu\n- [ ] Sign'),
  note('e', 440, 0, '  '),
  { id: 'l', type: 'arrow', from: 'a', to: 'b', text: 'then' },
] };

test('chosen notes are read row by row; broken lines are one thing to do, a list is one for each line', () => {
  expect(wordsToDo(board, new Set(['a', 'b', 'c', 'd', 'e', 'l']))).toEqual([
    { item: 'a', words: 'Pick a name' }, { item: 'b', words: 'Order cups' },
    { item: 'c', words: 'Call the plumber by Friday' }, { item: 'd', words: '- [ ] Menu\n- [ ] Sign' },
  ]);
  expect(wordsToDo(board, new Set(['b'])).map((n) => n.item)).toEqual(['b']);
});

test('on a whole board only what it says is to be done counts: a day, a box to tick, or a place under To do', () => {
  const now = new Date(2026, 11, 30, 9);
  const all: Board = { version: 1, items: [...board.items, note('f', 1000, 60, 'Book two nights'), { id: 's', type: 'section', x: 980, y: 0, w: 400, h: 400, color: 'grey', text: 'To do' }] };
  expect(thingsToDo(all, now).map((t) => [t.item, t.text, t.due !== null])).toEqual([['f', 'Book two nights', false], ['c', 'Call the plumber', true], ['d', 'Menu', false], ['d', 'Sign', false]]);
  expect(thingsToDo({ version: 1, items: [note('a', 0, 0, 'Long lunches')] }, now)).toEqual([]);
});
