import { describe, expect, it } from 'vitest';
import { complete, completingAt, emojiFor, peopleFor } from './messages-complete';

describe('completingAt', () => {
  it('finds an @ or :name just before the caret', () => {
    expect(completingAt('hi @an', 6)).toEqual({ kind: 'person', query: 'an', start: 3 });
    expect(completingAt('@', 1)).toEqual({ kind: 'person', query: '', start: 0 });
    expect(completingAt('nice :ta', 8)).toEqual({ kind: 'emoji', query: 'ta', start: 5 });
  });
  it('leaves addresses, times and a single letter alone', () => {
    expect(completingAt('mail ana@x.io', 13)).toBeNull();
    expect(completingAt('at 10:30', 8)).toBeNull();
    expect(completingAt('so :t', 5)).toBeNull();
  });
});

describe('suggestions', () => {
  it('offers emoji by name, starting matches first', () => {
    expect(emojiFor('thu').map((e) => e.emoji)).toEqual(['👍', '👎']);
    expect(emojiFor('smile')[0]).toEqual({ name: 'smile', emoji: '😄' });
  });
  it('offers people by any word of their name', () => {
    expect(peopleFor('l', ['Ana Lima', 'Lee Park', 'Sam'])).toEqual(['Ana Lima', 'Lee Park']);
    expect(peopleFor('', ['Ana', 'Sam'], 1)).toEqual(['Ana']);
  });
  it('puts the pick in place of what was typed', () => {
    expect(complete('hi @an there', { kind: 'person', query: 'an', start: 3 }, 6, '@Ana Lima')).toEqual({ text: 'hi @Ana Lima there', caret: 13 });
    expect(complete('yes :ta', { kind: 'emoji', query: 'ta', start: 4 }, 7, '🎉')).toEqual({ text: 'yes 🎉 ', caret: 7 });
  });
});
