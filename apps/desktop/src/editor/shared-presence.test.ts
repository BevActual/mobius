import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { offsetOf, posOf, present, QUIET_AFTER, type Someone } from './shared-presence';

const schema = getSchema([StarterKit]);
const doc = schema.node('doc', null, [
  schema.node('heading', { level: 1 }, [schema.text('Trip')]),
  schema.node('paragraph', null, [schema.text('Day '), schema.text('one', [schema.mark('bold')]), schema.text('.')]),
  schema.node('paragraph', null, [schema.text('Day two.')]),
]);

describe('shared presence', () => {
  it('turns a position into an offset in the text and back, the same in any order', () => {
    // "Trip\nDay one.\nDay two."
    for (let pos = 1; pos < doc.content.size; pos++) {
      const off = offsetOf(doc, pos);
      expect(offsetOf(doc, posOf(doc, off))).toBe(off);
    }
    expect(offsetOf(doc, posOf(doc, 9))).toBe(9);
    expect(doc.textBetween(posOf(doc, 5), posOf(doc, 13), '\n')).toBe('Day one.');
    expect(posOf(doc, 999)).toBe(doc.content.size);
  });
  it('shows each person once, at their newest word, until they go quiet or leave the page', () => {
    const now = 1_000_000;
    const at = (session: string, name: string, path: string, ago: number): Someone => ({ session, name, color: '#0090ff', path, from: 0, to: 0, at: now - ago });
    const heard = [at('b', 'Ben', 'docs/Trip/Plan.md', 5000), at('b', 'Ben', 'docs/Trip/Other.md', 1000), at('c', 'Cy', 'docs/Trip/Plan.md', 100), at('d', 'Di', 'docs/Trip/Plan.md', QUIET_AFTER + 1)];
    expect(present(heard, 'docs/Trip/Plan.md', now).map((p) => p.name)).toEqual(['Cy']);
    expect(present(heard, 'docs/Trip/Other.md', now).map((p) => p.name)).toEqual(['Ben']);
  });
});
