import { describe, expect, it } from 'vitest';
import { boxSels } from './code-box';
import { lineStarts } from './code-doc';

describe('boxSels', () => {
  const text = 'abcdef\nab\nabcdefgh\n\tx';
  const st = lineStarts(text);
  it('selects the same columns on every line, skipping lines too short', () => {
    const got = boxSels(text, st, 0, 2, 2, 5);
    expect(got.map((s) => text.slice(s.anchor, s.head))).toEqual(['cde', 'cde']);
  });
  it('a drag straight down leaves a cursor on each line, at the end of short ones', () => {
    const got = boxSels(text, st, 0, 4, 2, 4);
    expect(got.map((s) => s.head - st[[0, 1, 2][got.indexOf(s)]!]!)).toEqual([4, 2, 4]);
  });
  it('counts a tab as the columns it shows', () => {
    const got = boxSels(text, st, 3, 2, 3, 3, 2);
    expect(got.map((s) => text.slice(s.anchor, s.head))).toEqual(['x']);
  });
  it('works upwards too', () => {
    expect(boxSels(text, st, 2, 0, 0, 1).length).toBe(3);
  });
});
