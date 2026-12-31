import { describe, expect, it } from 'vitest';
import { allBold, boldAll, plainWords, toggleMark, wordRuns } from './slides-marks';

describe('slide word marks', () => {
  it('reads bold and italic words as runs', () => {
    expect(wordRuns('Grow **sales** by *ten* per cent')).toEqual([
      { text: 'Grow ', bold: false, italic: false },
      { text: 'sales', bold: true, italic: false },
      { text: ' by ', bold: false, italic: false },
      { text: 'ten', bold: false, italic: true },
      { text: ' per cent', bold: false, italic: false },
    ]);
    expect(wordRuns('***both***')).toEqual([{ text: 'both', bold: true, italic: true }]);
  });

  it('leaves stars that are not marks as they are', () => {
    expect(plainWords('2 * 3 = 6')).toBe('2 * 3 = 6');
    expect(plainWords('**open at the end')).toBe('**open at the end');
    expect(plainWords('a ** b')).toBe('a ** b');
    expect(wordRuns('plain words')).toEqual([{ text: 'plain words', bold: false, italic: false }]);
  });

  it('puts marks round the chosen words and takes them off again', () => {
    const on = toggleMark('Grow sales now', 5, 10, '**');
    expect(on).toEqual({ value: 'Grow **sales** now', start: 7, end: 12 });
    expect(toggleMark(on.value, on.start, on.end, '**')).toEqual({ value: 'Grow sales now', start: 5, end: 10 });
    // Spaces in the choice stay outside the marks.
    expect(toggleMark('Grow sales now', 4, 11, '*').value).toBe('Grow *sales* now');
    // Nothing chosen: the pair goes in with the caret between.
    expect(toggleMark('Grow ', 5, 5, '**')).toEqual({ value: 'Grow ****', start: 7, end: 7 });
    // Italic inside bold is not taken for an italic mark round the word.
    expect(toggleMark('**sales**', 2, 7, '*').value).toBe('***sales***');
  });
});

describe('all of a box bold', () => {
  it('puts every line in bold, whatever was bold in it, and takes it off again', () => {
    expect(boldAll('Grow **sales** now\n\nBy ten')).toBe('**Grow sales now**\n\n**By ten**');
    expect(boldAll('**Grow sales now**\n\n**By ten**')).toBe('Grow sales now\n\nBy ten');
  });
  it('keeps what is italic', () => {
    for (const words of ['by *ten*', '*ten* more', '*all*']) {
      const on = boldAll(words);
      expect(allBold(on)).toBe(true);
      expect(plainWords(on)).toBe(plainWords(words));
      expect(boldAll(on)).toBe(words);
    }
  });
  it('is not said of a box with no words', () => { expect(allBold(' ')).toBe(false); });
});
