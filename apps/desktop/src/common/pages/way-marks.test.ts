import { describe, expect, it } from 'vitest';
import { changedWords, wordMarks } from './way-marks';

describe('the words that differ this way', () => {
  const words = (was: string, now: string) => { const at = changedWords(was, now); return at && now.slice(at.from, at.to); };
  it('are whole words, once for a line', () => {
    expect(words('The build is on January 11 at Northfield.', 'The build is on March 8 at Northfield.')).toBe('March 8');
    expect(words('Packs arrive at Dock 2', 'Packs arrive at Dock 2, and wait')).toBe('2, and wait');
    expect(words('Lunch at one, maybe', 'Lunch at one,')).toBe(null);
    expect(words('', 'A new line')).toBe('A new line');
  });
  it('are found block by block', () => {
    expect(wordMarks(['Plan', 'On January 11', 'Sam comes'], ['Plan', 'On March 8', 'Sam comes', 'So does Ada'])).toEqual([
      { block: 1, from: 3, to: 10 }, { block: 3, from: 0, to: 11 },
    ]);
    expect(wordMarks(['Plan', 'One', 'Two'], ['Plan', 'Two'])).toEqual([]);
    expect(wordMarks(['Same'], ['Same'])).toEqual([]);
  });
});
