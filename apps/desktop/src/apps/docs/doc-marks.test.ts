import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { ownMarked } from '../../common/library/note-files';
import { Highlight } from '../../common/pages/note-highlight';
import { PageBreak, Subscript, Superscript, footnoteOrder, nextFootnote, shiftedAt } from './doc-marks';
import { Footnote, FootnoteRef } from '../../common/pages/note-kept';

const extensions = [StarterKit, Highlight, Superscript, Subscript, PageBreak, FootnoteRef, Footnote];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });
const roundTrip = (md: string) => markdown.serialize(markdown.parse(md)).trim();
const marksOf = (md: string) => (markdown.parse(md).content?.[0]?.content ?? []).map((n) => `${n.text}:${(n.marks ?? []).map((m) => m.type).join('+')}`);

describe('Docs marks beyond CommonMark', () => {
  it('reads ^raised^ and ~lowered~ words and writes them back the same', () => {
    expect(marksOf('H~2~O at 10^3^.')).toEqual(['H:', '2:subscript', 'O at 10:', '3:superscript', '.:']);
    expect(roundTrip('H~2~O at 10^3^.')).toBe('H~2~O at 10^3^.');
  });
  it('keeps ~~struck~~ words struck, and a mark with a space or a footnote as words', () => {
    expect(marksOf('~~gone~~')).toEqual(['gone:strike']);
    expect(roundTrip('~~gone~~ and ==kept==')).toBe('~~gone~~ and ==kept==');
    expect(marksOf('a ^ b ^ c')).toEqual(['a ^ b ^ c:']);
    expect(shiftedAt('^1] and [^', '^')).toBeNull();
    expect(shiftedAt('~2~O', '~')).toEqual({ raw: '~2~', text: '2' });
    expect(shiftedAt('~~x~~', '~')).toBeNull();
  });
  it('reads a page break on a line of its own and writes it back as the same comment', () => {
    const doc = markdown.parse('Before.\n\n<!-- page break -->\n\nAfter.');
    expect(doc.content?.map((n) => n.type)).toEqual(['paragraph', 'pageBreak', 'paragraph']);
    expect(roundTrip('Before.\n\n<!-- page break -->\n\nAfter.')).toBe('Before.\n\n<!-- page break -->\n\nAfter.');
  });
  it('numbers a new footnote one past the highest, passing over named ones', () => {
    expect(nextFootnote([])).toBe('1');
    expect(nextFootnote(['1', '2', '2'])).toBe('3');
    expect(nextFootnote(['web', '4', '1'])).toBe('5');
  });
  it('numbers footnotes as they are read, notes with no mark after, named ones as they are', () => {
    expect([...footnoteOrder(['1', '3', '2', '1', 'web'], ['1', '2', '3', '4', 'web'])]).toEqual([['1', '1'], ['3', '2'], ['2', '3'], ['4', '4']]);
  });
  it('reads footnotes next to raised words and writes both back', () => {
    const md = 'Water is H~2~O.[^1] And 10^3^.\n\n[^1]: A school book.';
    const doc = markdown.parse(md);
    expect(doc.content?.map((n) => n.type)).toEqual(['paragraph', 'footnote']);
    expect(roundTrip(md)).toBe(md);
  });
});
