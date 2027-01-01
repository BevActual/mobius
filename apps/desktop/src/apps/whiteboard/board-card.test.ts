import { expect, it } from 'vitest';
import type { BoardItem, Sticky } from './board-format';
import { madeInto, sized } from './BoardCard';

const note: Sticky = { id: 's1', type: 'sticky', x: 0, y: 0, w: 200, h: 100, color: 'pink', text: 'Walkable', votes: 2, by: 'Priya' };

it('a note becomes a shape and a note again, with its words, color, votes and place', () => {
  const shape = madeInto(note, 'diamond');
  expect(shape).toMatchObject({ id: 's1', type: 'shape', shape: 'diamond', x: 0, w: 200, color: 'pink', text: 'Walkable', votes: 2 });
  expect(madeInto(shape, 'pill')).toMatchObject({ type: 'shape', shape: 'pill' });
  expect(madeInto(shape, 'note')).toEqual(note);
});

it('Size scales about the middle, from the size it had when it was chosen', () => {
  const it2: BoardItem = { ...note };
  sized(it2, { x: 0, y: 0, w: 200, h: 100 }, 1.5);
  expect(it2).toMatchObject({ x: -50, y: -25, w: 300, h: 150 });
  sized(it2, { x: 0, y: 0, w: 200, h: 100 }, 1);
  expect(it2).toMatchObject({ x: 0, y: 0, w: 200, h: 100 });
});
