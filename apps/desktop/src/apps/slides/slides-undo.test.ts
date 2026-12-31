import { expect, it } from 'vitest';
import { caretAfter } from './slides-undo';

it('the caret goes where the words changed', () => {
  expect(caretAfter('Lisbon again, together', 'Lisbon, together')).toBe(6);
  expect(caretAfter('Lisbon, together', 'Lisbon again, together')).toBe(12);
  expect(caretAfter('Lisbon Zq', 'Lisbon')).toBe(6);
  expect(caretAfter('aaa', 'aa')).toBe(2);
  expect(caretAfter('', 'Title')).toBe(5);
});
