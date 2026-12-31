import { describe, expect, it } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { ownMarked } from '../../common/library/note-files';
import { DocWatermark, cleanWatermark, parseWatermark, watermarkLine, watermarkOf } from './doc-watermark';

const extensions = [StarterKit, DocWatermark];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });
const roundTrip = (md: string) => markdown.serialize(markdown.parse(md)).trim();

describe('a document\'s watermark', () => {
  it('is one line at the end of the file, read and written the same', () => {
    const md = '# Plan\n\nHi\n\n<!-- watermark: DRAFT -->';
    expect((markdown.parse(md).content ?? []).map((n) => n.type)).toEqual(['heading', 'paragraph', 'watermark']);
    expect(roundTrip(md)).toBe(md);
    expect(parseWatermark('<!-- watermark:  Do not copy  -->')).toBe('Do not copy');
    expect(parseWatermark('<!-- watermark: -->')).toBeNull();
    expect(parseWatermark('<!-- section break -->')).toBeNull();
  });

  it('keeps its words to one short line that cannot end the comment early', () => {
    expect(cleanWatermark('a -- b\nc')).toBe('a – b c');
    expect(cleanWatermark('x'.repeat(100))).toHaveLength(80);
    expect(watermarkLine('Draft -->')).toBe('<!-- watermark: Draft –> -->');
  });

  it('is set, changed and taken off at the end, one a document', () => {
    const editor = new Editor({ extensions, content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Plan' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] } });
    editor.commands.setWatermark('DRAFT');
    expect(watermarkOf(editor.state.doc)).toBe('DRAFT');
    editor.commands.setWatermark('CONFIDENTIAL');
    const kinds: string[] = [];
    editor.state.doc.forEach((n) => kinds.push(n.type.name));
    expect(kinds).toEqual(['heading', 'paragraph', 'watermark']);
    expect(watermarkOf(editor.state.doc)).toBe('CONFIDENTIAL');
    editor.commands.setWatermark(null);
    expect(watermarkOf(editor.state.doc)).toBeNull();
    editor.destroy();
  });
});
