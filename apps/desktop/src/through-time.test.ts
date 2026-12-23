import { describe, expect, it } from 'vitest';
import { changeWords, pageChange, wordChange } from './through-time';

const added = (was: string, now: string) => wordChange(was, now)?.added.map((r) => now.slice(r.from, r.to));

describe('what changed on a page between two versions', () => {
  it('marks only the words that came in, as one run', () => {
    const now = 'Two chassis on the sled by Friday, with the battery packs fitted.';
    expect(added('Two chassis on the sled by Friday.', now)).toEqual([', with the battery packs fitted']);
  });
  it('keeps the words that went, where they stood', () => {
    const c = wordChange('The build runs the week of the 23rd.', 'The build runs the week of the 30th.')!;
    expect(c.gone.map((g) => g.text)).toEqual(['23rd']);
    expect(c.gone[0]!.at).toBe('The build runs the week of the '.length);
  });
  it('takes blocks with little in common as one gone and one new', () => {
    expect(wordChange('Eight packs from Veltro', 'Dinner is at seven tonight')).toBeNull();
    const c = pageChange(['Title', 'Eight packs from Veltro'], ['Title', 'Dinner is at seven tonight']);
    expect(c.gone).toEqual([{ before: 1, text: 'Eight packs from Veltro' }]);
    expect(c.blocks).toEqual([{ block: 1, added: [{ from: 0, to: 26 }], gone: [], whole: true }]);
  });
  it('finds a changed block among new ones, and leaves the rest alone', () => {
    const c = pageChange(['Goal', 'Ship on Friday', 'End'], ['Goal', 'A new line about cost', 'Ship on Friday at noon', 'End']);
    expect(c.blocks.map((b) => [b.block, b.whole])).toEqual([[1, true], [2, false]]);
    expect(c.gone).toEqual([]);
  });
  it('says what happened in words', () => {
    const words = (was: string[], now: string[], heading = -1, part = (i: number) => i) => changeWords(pageChange(was, now), now.map((text, i) => ({ text, part: part(i), heading: i === heading })));
    expect(words(['A'], ['A', 'Brand new words'])).toBe('added a paragraph');
    expect(words(['Ship on Friday', 'Something else entirely'], ['Ship on Friday at noon'])).toBe('changed a paragraph and took out a paragraph');
    expect(words(['A'], ['A'])).toBe('changed how it looks');
    // A table's cells are one part, and a new heading says what came.
    expect(words(['A'], ['A', 'Monday', 'Unload', 'Dana'], -1, (i) => Math.min(i, 1))).toBe('added a paragraph');
    expect(words(['A'], ['A', 'Schedule', 'Monday', 'Unload'], 1)).toBe('added “Schedule”');
  });
});
