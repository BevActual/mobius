import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { Node as PmNode } from '@tiptap/pm/model';
import { foldHeadings, hiddenBlocks } from './note-fold';

const extensions = [StarterKit];
const schema = getSchema(extensions);
const markdown = new MarkdownManager({ extensions });
const doc = (md: string) => PmNode.fromJSON(schema, markdown.parse(md));
const NOTE = '# Trip\n\n## Pack\n\nPassports\n\n### Clothes\n\nCoats\n\n## Book\n\nHotel\n\n## Pack\n\nAgain';

describe('folding a note’s sections', () => {
  it('names each heading but the title, two of one name apart', () => {
    expect(foldHeadings(doc(NOTE)).map((h) => h.key)).toEqual(['2:Pack', '3:Clothes', '2:Book', '2:Pack#2']);
  });
  it('hides what follows a folded heading up to the next one of its level or above', () => {
    const d = doc(NOTE);
    const heads = foldHeadings(d);
    // Blocks: 0 Trip, 1 Pack, 2 Passports, 3 Clothes, 4 Coats, 5 Book, 6 Hotel, 7 Pack, 8 Again.
    expect([...hiddenBlocks(heads, d.childCount, new Set(['2:Pack']))]).toEqual([2, 3, 4]);
    expect([...hiddenBlocks(heads, d.childCount, new Set(['3:Clothes']))]).toEqual([4]);
    expect([...hiddenBlocks(heads, d.childCount, new Set(['2:Pack#2']))]).toEqual([8]);
    expect(hiddenBlocks(heads, d.childCount, new Set()).size).toBe(0);
  });
});
