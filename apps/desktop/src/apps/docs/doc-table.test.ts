import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { ownMarked } from '../../common/library/note-files';
import { darkFill, DocTableKit, DocTableLook, lookFills, lookWidths, withRowFills } from './doc-table';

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

/** A table without the padding the serializer puts in its columns. */
const tight = (md: string) => md.replace(/ *\| */g, '|').replace(/-{3,}/g, '---');

describe('a table’s row shading and lines from Word in Docs', () => {
  const page = '<!-- table: style X; fills 1F4E79 - EDF2F9; borders rows -->\n| Region | Sales |\n| --- | --- |\n| North | 40 |\n| South | 55 |';
  it('gives each row its fill', () => {
    const table = markdown.parse(page).content?.find((n) => n.type === 'table');
    expect(table?.content?.map((r) => r.attrs?.fill ?? null)).toEqual(['#1F4E79', null, '#EDF2F9']);
    expect(lookFills('fills 1f4e79 - zz')).toEqual(['#1F4E79', null, null]);
    expect([darkFill('#1F4E79'), darkFill('#EDF2F9'), darkFill('#E2EFD9'), darkFill('#000000')]).toEqual([true, false, false, true]);
  });
  it('writes the rows’ own fills back, so a row added or removed keeps the rest in place', () => {
    expect(tight(roundTrip(page))).toBe(tight(page));
    const doc = markdown.parse(page);
    const table = doc.content!.find((n) => n.type === 'table')!;
    table.content!.splice(1, 1);
    expect(tight(markdown.serialize(doc).trim())).toBe(tight('<!-- table: style X; fills 1F4E79 EDF2F9; borders rows -->\n| Region | Sales |\n| --- | --- |\n| South | 55 |'));
  });
  it('drops the fills part when no row has one, and the line when nothing is left', () => {
    expect(withRowFills('fills 1F4E79; borders none', [null, null])).toBe('borders none');
    expect(withRowFills('fills 1F4E79', [])).toBeNull();
    expect(withRowFills(null, ['#ABCDEF'])).toBe('fills ABCDEF');
  });
});
