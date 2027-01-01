import type { Editor, JSONContent } from '@tiptap/core';
import type { MarkdownManager } from '@tiptap/markdown';
import type { Node } from '@tiptap/pm/model';
import { tidyMarkdown } from '../apps/notes/note-insert';

/**
 * An editor's Markdown and headings, asked for on every key in Docs and Notes. A page's blocks never change, a key
 * makes a new one in place of the one typed in, so what each block came to is kept with it and only the block that is
 * new is worked out: a long page costs about what a short one does.
 */

interface Written { before: Node | null; text: string }
const written = new WeakMap<Node, Written>();

/** The page as Markdown: the same, letter for letter, as `manager.serialize(doc.toJSON())`. */
export function pageMarkdown(manager: MarkdownManager, doc: Node): string {
  const parts: string[] = [];
  let before: Node | null = null;
  doc.forEach((node, _at, index) => {
    // A block's text can depend on the one before it (an empty paragraph's does), and on nothing else around it.
    let kept = written.get(node);
    if (!kept || kept.before !== before) {
      const content: JSONContent[] = [];
      if (before) content[index - 1] = before.toJSON() as JSONContent;
      const json = node.toJSON() as JSONContent;
      content[index] = json;
      kept = { before, text: manager.renderNodeToMarkdown(json, { type: doc.type.name, content }, index) };
      written.set(node, kept);
    }
    parts.push(kept.text);
    before = node;
  });
  const text = parts.join('\n\n');
  // A page of nothing but empty paragraphs is an empty page.
  return text.replace(/&nbsp;|\u00A0/g, '').trim() ? text : '';
}

/** The editor's page as the file is written. */
export const markdownOf = (editor: Editor): string => tidyMarkdown(editor.markdown ? pageMarkdown(editor.markdown, editor.state.doc) : editor.getMarkdown());

export interface PageHeading { level: number; text: string; pos: number }
const NONE: PageHeading[] = [];
const headings = new WeakMap<Node, PageHeading[]>();

/** The page's headings in order, each with its place, for the outline. */
export function headingsOf(doc: Node): PageHeading[] {
  const out: PageHeading[] = [];
  doc.forEach((block, at) => {
    let inside = headings.get(block);
    if (!inside) {
      const found: PageHeading[] = [];
      const look = (node: Node, pos: number): boolean => {
        if (node.type.name === 'heading') found.push({ level: Number(node.attrs.level) || 1, text: node.textContent, pos });
        return !node.isTextblock;
      };
      if (look(block, 0)) block.descendants((node, pos) => look(node, pos + 1));
      inside = found.length ? found : NONE;
      headings.set(block, inside);
    }
    for (const h of inside) out.push({ ...h, pos: h.pos + at });
  });
  return out;
}
