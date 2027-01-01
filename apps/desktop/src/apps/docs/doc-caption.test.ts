import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { ownMarked } from '../../common/library/note-files';
import { DocCaption, captionNumbering, captionNumbers } from './doc-caption';

const extensions = [StarterKit, DocCaption];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });
const roundTrip = (md: string) => markdown.serialize(markdown.parse(md)).trim();

describe('captions in Docs', () => {
  it('reads a caption under its comment line, with its kind, number and words, and writes it back', () => {
    const md = 'Before.\n\n<!-- caption -->\nFigure 1: The team in **Lisbon**\n\nAfter.';
    const doc = markdown.parse(md);
    expect((doc.content ?? []).map((n) => n.type)).toEqual(['paragraph', 'caption', 'paragraph']);
    expect(doc.content?.[1]?.attrs).toEqual({ kind: 'Figure', number: 1 });
    expect(roundTrip(md)).toBe(md);
    expect(roundTrip('<!-- caption -->\nTable 3. Costs')).toBe('<!-- caption -->\nTable 3: Costs');
  });

  it('leaves words that only start like a caption as words', () => {
    expect((markdown.parse('Figure 2 was taken later.').content ?? []).map((n) => n.type)).toEqual(['paragraph']);
  });

  it('numbers captions of each kind down the page, again as they move', () => {
    const schema = getSchema(extensions);
    const cap = (kind: string, text?: string) => schema.nodes.caption!.create({ kind }, text ? schema.text(text) : undefined);
    let state = EditorState.create({ schema, plugins: [captionNumbering()], doc: schema.nodes.doc!.create(null, [schema.nodes.paragraph!.create(null, schema.text('One')), cap('Figure', 'A')]) });
    const put = (at: number, node: ReturnType<typeof cap>) => { state = state.apply(state.tr.insert(at, node)); };
    put(5, cap('Table'));
    put(5, cap('Figure'));
    const caps: string[] = [];
    state.doc.forEach((n) => { if (n.type.name === 'caption') caps.push(`${String(n.attrs.kind)} ${String(n.attrs.number)}:${n.textContent}`); });
    expect(caps).toEqual(['Figure 1:', 'Table 1:', 'Figure 2:A']);
    expect([...captionNumbers(state.doc).values()]).toEqual([1, 1, 2]);
  });
});
