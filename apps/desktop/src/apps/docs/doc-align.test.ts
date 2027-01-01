import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { ownMarked } from '../../common/library/note-files';
import { PageBreak } from './doc-marks';
import { AlignedHeading, AlignedParagraph, DocAlignment } from './doc-align';

const extensions = [StarterKit.configure({ paragraph: false, heading: false }), AlignedParagraph, AlignedHeading, PageBreak, DocAlignment];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });
const roundTrip = (md: string) => markdown.serialize(markdown.parse(md)).trim();
const blocks = (md: string) => (markdown.parse(md).content ?? []).map((n) => `${n.type}${n.attrs?.level ? n.attrs.level : ''}:${n.attrs?.align ?? 'left'}`);

describe('aligned paragraphs and headings in Docs', () => {
  const page = '<!-- align: center -->\n# Offsite plan\n\n<!-- align: center -->\n**Lisbon**, 13 to 15 May\n\nLeft as ever.\n\n<!-- align: right -->\nAna Sousa\n\n<!-- align: justify -->\nA long paragraph\nover two lines.';
  it('reads the comment above a block as its alignment, and the block as it always was', () => {
    expect(blocks(page)).toEqual(['heading1:center', 'paragraph:center', 'paragraph:left', 'paragraph:right', 'paragraph:justify']);
    const bold = markdown.parse(page).content?.[1]?.content?.[0];
    expect(bold?.marks?.[0]?.type).toBe('bold');
  });
  it('writes it back the same', () => {
    expect(roundTrip(page)).toBe(page);
    expect(roundTrip('Plain.\n\n## Still a heading')).toBe('Plain.\n\n## Still a heading');
  });
  it('leaves other comments, and a comment with nothing under it, alone', () => {
    expect(blocks('Before.\n\n<!-- page break -->\n\nAfter.')).toEqual(['paragraph:left', 'pageBreak:left', 'paragraph:left']);
    expect(blocks('<!-- align: center -->\n\nAfter.').at(-1)).toBe('paragraph:left');
  });
  it('does not write the comment inside a list, where it would break the list', () => {
    const doc = markdown.parse('- One');
    const item = doc.content?.[0]?.content?.[0]?.content?.[0];
    if (item) item.attrs = { ...item.attrs, align: 'center' };
    expect(markdown.serialize(doc).trim()).toBe('- One');
  });
});
