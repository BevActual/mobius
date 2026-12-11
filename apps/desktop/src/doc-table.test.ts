import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { ownMarked } from './note-files';
import { DocTableKit, DocTableLook, lookWidths } from './doc-table';

const extensions = [StarterKit, ...DocTableKit, DocTableLook];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });
const roundTrip = (md: string) => markdown.serialize(markdown.parse(md)).trim();

describe('a table’s own look from Word in Docs', () => {
  const page = 'Costs:\n\n<!-- table: widths 19 51 29; style GridTable4-Accent1 -->\n| Item | What | Cost |\n| --- | --- | --- |\n| 1 | Chairs | 400 |\n\nAfter.';
  it('reads the comment above a table as its look, and the table as it always was', () => {
    const doc = markdown.parse(page);
    const table = doc.content?.find((n) => n.type === 'table');
    expect(table?.attrs?.look).toBe('widths 19 51 29; style GridTable4-Accent1');
    expect(table?.content).toHaveLength(2);
    expect(lookWidths(table?.attrs?.look)).toEqual([19, 51, 29]);
  });
  it('writes it back above the table', () => {
    const back = roundTrip(page);
    expect(back).toMatch(/<!-- table: widths 19 51 29; style GridTable4-Accent1 -->\n\| Item/);
    expect(back.startsWith('Costs:')).toBe(true);
    expect(back.endsWith('After.')).toBe(true);
  });
  it('leaves a plain table plain', () => {
    expect(roundTrip('| a | b |\n| --- | --- |\n| 1 | 2 |')).not.toContain('<!--');
    expect(lookWidths('style X')).toEqual([]);
  });
});
