import { describe, expect, it } from 'vitest';
import { getSchema, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { MarkdownManager } from '@tiptap/markdown';
import { Marked, marked } from 'marked';
import type { Node } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { AlignedHeading, AlignedParagraph, DocAlignment } from '../apps/docs/doc-align';
import { DocCaption } from '../apps/docs/doc-caption';
import { DocListLook, DocOrderedList } from '../apps/docs/doc-list';
import { docMarks } from '../apps/docs/doc-marks';
import { docMath } from '../apps/docs/doc-math';
import { DocTableKit, DocTableLook } from '../apps/docs/doc-table';
import { headingsOf, pageMarkdown } from './editor-markdown';
import { ownMarked } from '../common/library/note-files';
import { Footnote, FootnoteRef } from '../common/pages/note-kept';

// Docs' own blocks, as the editor there has them.
const extensions = [StarterKit.configure({ paragraph: false, heading: false, orderedList: false }), DocOrderedList, DocListLook, AlignedParagraph, AlignedHeading, DocAlignment,
  ...DocTableKit, DocTableLook, TaskList, TaskItem.configure({ nested: true }), ...docMarks, ...docMath, FootnoteRef, Footnote, DocCaption];
const schema = getSchema(extensions);
const manager = new MarkdownManager({ marked: ownMarked(), extensions });
const read = (md: string) => schema.nodeFromJSON(manager.parse(md));
const whole = (doc: Node) => manager.serialize(doc.toJSON() as JSONContent);

const page = [
  '# Plan', 'Some **bold *and* slanted** words, a [link](https://example.com)!', '<!-- align: center -->\n## In the middle',
  '- one\n- two\n  - under two\n\n- three', '3. third\n4. fourth', '- [ ] to do\n- [x] done', '> # Quoted heading\n>\n> and words', '```js\nlet a = 1;\n```',
  '| A | B |\n| --- | --- |\n| 1 | **2** |', '---', '<!-- caption -->\nFigure 1: A picture', '$$\nx^2\n$$', 'A claim.[^1]', '### Last', 'The end.', '[^1]: The source.',
].join('\n\n');

/** The same numbers every time, so a failure can be looked at again. */
const numbers = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

describe('a page as Markdown, only its new blocks worked out', () => {
  it('is what the whole page comes to, after any edits', () => {
    const next = numbers(7);
    let state = EditorState.create({ doc: read(page) });
    expect(state.doc.childCount).toBeGreaterThan(14);
    expect(pageMarkdown(manager, state.doc)).toBe(whole(state.doc));
    let changed = 0;
    for (let i = 0; i < 1500; i++) {
      const tr = state.tr;
      const at = Math.floor(next() * (state.doc.content.size + 1));
      const $at = state.doc.resolve(at);
      const kind = next();
      try {
        if (kind < 0.35 && $at.parent.inlineContent) tr.insertText('ab *c'.slice(0, 1 + Math.floor(next() * 5)), at);
        else if (kind < 0.55) tr.delete(at, Math.min(state.doc.content.size, at + Math.floor(next() * 12)));
        else if (kind < 0.7 && $at.parent.isTextblock) tr.split(at);
        else if (kind < 0.9) { // an empty paragraph, or a block from elsewhere, between two blocks
          const top = $at.depth ? $at.before(1) : at;
          const other = state.doc.child(Math.floor(next() * state.doc.childCount));
          tr.insert(top, next() < 0.6 ? schema.nodes.paragraph!.create() : other);
        } else if ($at.depth) tr.delete($at.before(1), $at.after(1));
      } catch { continue; } // not an edit this place allows
      if (!tr.docChanged || !tr.doc.childCount) continue;
      state = state.apply(tr);
      if (state.doc.childCount < 6) state = EditorState.create({ doc: read(page) });
      changed++;
      expect(pageMarkdown(manager, state.doc)).toBe(whole(state.doc));
    }
    expect(changed).toBeGreaterThan(800);
  });
  it('is empty for a page of empty paragraphs', () => {
    const empty = schema.nodes.paragraph!.create();
    for (const doc of [schema.node('doc', null, [empty]), schema.node('doc', null, [empty, empty, empty])]) expect(pageMarkdown(manager, doc)).toBe(whole(doc));
  });
  it('works out only the block typed in and the one after it', () => {
    const state = EditorState.create({ doc: read(page) });
    pageMarkdown(manager, state.doc);
    let asked = 0;
    const counting = Object.create(manager, { renderNodeToMarkdown: { value: (...a: Parameters<typeof manager.renderNodeToMarkdown>) => { asked++; return manager.renderNodeToMarkdown(...a); } } }) as MarkdownManager;
    pageMarkdown(counting, state.apply(state.tr.insertText('x', 2)).doc);
    expect(asked).toBe(2);
  });
});

describe('the headings of a page', () => {
  it('are found with their places, inside a quote too, and move with what is typed above them', () => {
    const state = EditorState.create({ doc: read(page) });
    const texts = headingsOf(state.doc).map((h) => `${h.level} ${h.text}`);
    expect(texts).toEqual(['1 Plan', '2 In the middle', '1 Quoted heading', '3 Last']);
    const later = state.apply(state.tr.insertText('ned', 5)).doc;
    for (const h of headingsOf(later)) { expect(later.nodeAt(h.pos)?.type.name).toBe('heading'); expect(later.nodeAt(h.pos)?.textContent).toBe(h.text); }
  });
});

describe('a long page read', () => {
  // The shared way of reading, in which every block searches all the rest of the page.
  const plain = new MarkdownManager({ marked: Object.assign(new Marked(), { getDefaults: marked.getDefaults }) as unknown as typeof marked, extensions });
  // (One thing differs on purpose: a lone `| --- | --- |` right under a paragraph was a part of it or not by whether a
  // special block stood anywhere further down. Now it never depends on that.)
  const lines = ['words', 'more **words**', '', '', '', ' ', '  a little in', '- one', '- [ ] to do', '  under it', '3. third', '> quoted', '# Title', '$$', 'x^2', '---', '```', '| A | B |\n| --- | --- |\n| 1 | 2 |',
    '<!-- pagebreak -->', '<!-- align: center -->', '<!-- caption -->', '<!-- list: a -->', '[^1]: A source.', 'A claim.[^1]', '<div>', '\ttabbed', '==='];
  it('comes to the same, whatever stands next to what', () => {
    const next = numbers(11);
    for (let i = 0; i < 1500; i++) {
      const md = Array.from({ length: 2 + Math.floor(next() * 14) }, () => lines[Math.floor(next() * lines.length)]).join('\n');
      expect(manager.parse(md), md).toEqual(plain.parse(md));
    }
  });
});
