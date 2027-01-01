import { expect, test } from 'vitest';
import { landOnItem, takeLanding } from './board-landing';

test('a board takes what was asked for on it, once, and another board leaves it waiting', () => {
  (globalThis as { window?: EventTarget }).window ??= new EventTarget();
  landOnItem('Offsite/Ideas.json', 's2');
  expect(takeLanding('Offsite/Other.json')).toBeNull();
  expect(takeLanding('Offsite/Ideas.json')).toBe('s2');
  expect(takeLanding('Offsite/Ideas.json')).toBeNull();
});
