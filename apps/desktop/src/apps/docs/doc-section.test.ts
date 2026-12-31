import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { ownMarked } from '../../common/library/note-files';
import { PageBreak } from './doc-marks';
import { DocSectionBreak, parseSection, sectionLabel, sectionLine } from './doc-section';

const extensions = [StarterKit, PageBreak, DocSectionBreak];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });

describe('section breaks from Word in Docs', () => {
  it('reads and writes the comment line as the Word side does', () => {
    expect(parseSection('<!-- section break -->')).toEqual({ start: 'next', landscape: null, columns: 1 });
    const look = parseSection('<!-- section break: Continuous; landscape; 2 columns; sideways -->');
    expect(look).toEqual({ start: 'continuous', landscape: true, columns: 2 });
    expect(sectionLine(look!)).toBe('<!-- section break: continuous; landscape; 2 columns -->');
    expect(parseSection('<!-- section break: 9 columns -->')?.columns).toBe(4);
    expect(parseSection('<!-- page break -->')).toBeNull();
  });
  it('says on screen how the section differs', () => {
    expect(sectionLabel({ start: 'odd', landscape: false, columns: 3 })).toBe('Section break · Next odd page · Upright pages · 3 columns');
    expect(sectionLabel({ start: 'next', landscape: null, columns: 1 })).toBe('Section break');
  });
  it('goes through the page and back unchanged, beside a page break', () => {
    const page = 'Upright.\n\n<!-- section break: landscape -->\n\nWide.\n\n<!-- page break -->\n\n<!-- section break: continuous; 2 columns -->\n\nTwo columns.';
    const doc = markdown.parse(page);
    expect(doc.content?.map((n) => n.type)).toEqual(['paragraph', 'sectionBreak', 'paragraph', 'pageBreak', 'sectionBreak', 'paragraph']);
    expect(doc.content?.[1]?.attrs).toEqual({ start: 'next', landscape: true, columns: 1 });
    expect(markdown.serialize(doc).trim()).toBe(page);
  });
});
