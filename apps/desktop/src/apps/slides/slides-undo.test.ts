import { expect, it } from 'vitest';
import { caretAfter, caretStays, indexAfter } from './slides-undo';

it('the caret goes where the words changed', () => {
  expect(caretAfter('Lisbon again, together', 'Lisbon, together')).toBe(6);
  expect(caretAfter('Lisbon, together', 'Lisbon again, together')).toBe(12);
  expect(caretAfter('Lisbon Zq', 'Lisbon')).toBe(6);
  expect(caretAfter('aaa', 'aa')).toBe(2);
  expect(caretAfter('', 'Title')).toBe(5);
});

it('the caret stays in its words when someone else changes the field', () => {
  expect(caretStays('one two', 'one two three', 7)).toBe(7);
  expect(caretStays('Three days by', 'Theirs. Three days by the sea', 13)).toBe(21);
  expect(caretStays('one two', 'zero one two', 3)).toBe(8);
  expect(caretStays('one two', 'one and two', 3)).toBe(3);
  expect(caretStays('one two', 'one and two', 5)).toBe(9);
});

it('a slide or box is followed to where it is now', () => {
  expect(indexAfter(['a', 'b', 'c'], ['z', 'a', 'b', 'c'], 1)).toBe(2);
  expect(indexAfter(['a', 'b', 'c'], ['b', 'c'], 0)).toBe(null);
  expect(indexAfter(['a', 'b', 'c'], ['a', 'c'], 2)).toBe(1);
  expect(indexAfter(['a', 'b', 'c'], ['a', 'b2', 'c'], 1)).toBe(1);
  expect(indexAfter(['a', 'b'], ['a', 'b', 'c'], 1)).toBe(1);
});
