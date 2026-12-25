import { Extension } from '@tiptap/core';
import Heading from '@tiptap/extension-heading';
import Paragraph from '@tiptap/extension-paragraph';
import type { JSONContent, MarkdownToken } from '@tiptap/core';

/** How a paragraph or heading sits between the page's edges. Left is the page's own way and is not written. */
export type DocAlign = 'center' | 'right' | 'justify';
export const DOC_ALIGNS: readonly DocAlign[] = ['center', 'right', 'justify'];
const isAlign = (v: unknown): v is DocAlign => DOC_ALIGNS.includes(v as DocAlign);

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    docAlign: { /** Centre, right or justify the paragraphs and headings in the selection; `null` is left. */ setDocAlign: (align: DocAlign | null) => ReturnType };
  }
}

/**
 * In the file an aligned block has a comment on the line above it:
 *
 *     <!-- align: center -->
 *     # Offsite plan
 *
 * Other Markdown readers pass over the comment and show the words at the left, and everything that reads a page's
 * title or its first line still finds them where they always were. Word gets and gives the same (`w:jc`, docx.rs).
 */
const COMMENT = /^<!-- align: (center|right|justify) -->[ \t]*\n(?=[ \t]*\S)/;
const comment = (align: unknown, text: string): string => (isAlign(align) && text.trim() ? `<!-- align: ${align} -->\n${text}` : text);
/** Only blocks of the page itself: in a list, a quote or a table the comment line would break what holds it. */
const atTop = (ctx: { parentType?: unknown } | undefined): boolean => !ctx?.parentType || ctx.parentType === 'doc' || (ctx.parentType as { name?: string }).name === 'doc';

const align = {
  default: null as DocAlign | null,
  parseHTML: (el: HTMLElement) => { const v = el.style.textAlign || el.getAttribute('align') || ''; return isAlign(v) ? v : v === 'end' ? 'right' : null; },
  renderHTML: (attrs: { align?: unknown }) => (isAlign(attrs.align) ? { style: `text-align: ${attrs.align}` } : {}),
};

type Render = (node: JSONContent, h: unknown, ctx: unknown) => string;
const base = (ext: { config: object }): Render => (ext.config as { renderMarkdown: Render }).renderMarkdown;

export const AlignedParagraph = Paragraph.extend({
  addAttributes() { return { ...this.parent?.(), align }; },
  renderMarkdown: (node, h, ctx) => { const text = base(Paragraph)(node, h, ctx); return atTop(ctx) ? comment(node.attrs?.align, text) : text; },
});

export const AlignedHeading = Heading.extend({
  addAttributes() { return { ...this.parent?.(), align }; },
  renderMarkdown: (node, h, ctx) => { const text = base(Heading)(node, h, ctx); return atTop(ctx) ? comment(node.attrs?.align, text) : text; },
});

/** Reads the comment with the block under it, and gives the command the toolbar uses. */
export const DocAlignment = Extension.create({
  name: 'docAlign',
  addCommands() {
    return {
      setDocAlign: (to) => ({ state, tr, dispatch }) => {
        const { from, to: end } = state.selection;
        let changed = false;
        state.doc.nodesBetween(from, end, (node, pos, parent) => {
          if (parent !== state.doc) return false;
          if ((node.type.name === 'paragraph' || node.type.name === 'heading') && (node.attrs.align ?? null) !== to) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, align: to });
            changed = true;
          }
          return false;
        });
        if (changed && dispatch) dispatch(tr);
        return changed;
      },
    };
  },
  markdownTokenName: 'docAligned',
  parseMarkdown: (token, helpers) => {
    const nodes = helpers.parseChildren((token.tokens ?? []) as MarkdownToken[]);
    // A picture on its own has its place in its look (doc-picture.ts); Word files once came in with this line above it.
    return nodes.map((n) => (n.type === 'paragraph' || n.type === 'heading' ? { ...n, attrs: { ...n.attrs, align: token.align } }
      : n.type === 'image' && token.align !== 'justify' ? { ...n, attrs: { ...n.attrs, look: token.align } } : n));
  },
  markdownTokenizer: {
    name: 'docAligned',
    level: 'block',
    start: (src: string) => src.indexOf('<!-- align: '),
    tokenize: (src, _tokens, lexer) => {
      const head = COMMENT.exec(src);
      if (!head) return undefined;
      const rest = src.slice(head[0].length);
      // The block under the comment: a heading is its one line, a paragraph runs to the next blank line.
      const block = (/^[ \t]{0,3}#{1,6}[ \t]/.test(rest) ? /^[^\n]*(?:\n|$)/ : /^[^\n]+(?:\n(?![ \t]*(?:\n|$))[^\n]+)*(?:\n|$)/).exec(rest)?.[0] ?? '';
      if (!block.trim()) return undefined;
      return { type: 'docAligned', raw: head[0] + block, align: head[1], tokens: lexer.blockTokens(block) };
    },
  },
});

/** The alignment of the block the caret is in (the first of a selection); `null` is left. */
export function alignAt(editor: { state: { selection: { $from: { depth: number; node: (d: number) => { attrs: Record<string, unknown> } } } } }): DocAlign | null {
  const { $from } = editor.state.selection;
  const v = $from.depth >= 1 ? $from.node(1).attrs.align : null;
  return isAlign(v) ? v : null;
}
