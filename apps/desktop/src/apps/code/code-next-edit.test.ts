import { describe, expect, it } from 'vitest';
import { editedWord, nextPlaces } from './code-next-edit';

describe('editedWord', () => {
  it('finds a word changed into another', () => {
    expect(editedWord('const total = 1\nuse(total)', 'const sum = 1\nuse(total)')).toEqual({ old: 'total', now: 'sum', at: 6 });
    expect(editedWord('let people = 2', 'let guests = 2')).toEqual({ old: 'people', now: 'guests', at: 4 });
    // A letter added at the end still changes the word.
    expect(editedWord('fn(item)', 'fn(items)')).toEqual({ old: 'item', now: 'items', at: 3 });
  });
  it('is not a rename when more than one word changed or a word was added', () => {
    expect(editedWord('a b', 'a b c')).toBeNull();
    expect(editedWord('total + tax', 'sum + fee')).toBeNull();
    expect(editedWord('x = 1', 'y = 1')).toBeNull(); // one letter: too short to look for
    expect(editedWord('foo()', 'foo(1)')).toBeNull();
    expect(editedWord('same', 'same')).toBeNull();
  });
});

describe('nextPlaces', () => {
  it('lists whole words from the cursor on, then from the top', () => {
    const text = 'total; subtotal; total; totals; total';
    expect(nextPlaces(text, 'total', 10)).toEqual([17, 32, 0]);
  });
});
