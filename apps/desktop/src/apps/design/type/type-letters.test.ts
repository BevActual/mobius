import { describe, expect, it } from 'vitest';
import { drawnRuns, firstWords, glyphWords, isDrawn } from './TypeLetters';
import { starterFace } from './type-format';

const face = starterFace();

describe('the words a typeface is tried in', () => {
  it('cuts a line where a letter is not drawn yet, a space staying with what is before it', () => {
    expect(drawnRuns(face, 'Hon to')).toEqual([{ text: 'Hon ', drawn: true }, { text: 't', drawn: false }, { text: 'o', drawn: true }]);
    expect(isDrawn(face, 'z')).toBe(false);
  });
  it('begins with words it can mostly draw', () => {
    const words = firstWords(face);
    const all = [...words].filter((c) => c !== ' ');
    expect(all.filter((c) => isDrawn(face, c)).length / all.length).toBeGreaterThanOrEqual(0.7);
  });
});

describe('what a glyph is called', () => {
  it('says capital and small, and a name where there is no letter', () => {
    const g = (chars: string | undefined, name = 'x') => glyphWords({ name, chars, advance: 1, contours: [] });
    expect([g('H'), g('n'), g('4'), g(' '), g(undefined, 'fi.alt')]).toEqual(['Capital H', 'Small n', '4', 'Space', 'fi.alt']);
  });
});
