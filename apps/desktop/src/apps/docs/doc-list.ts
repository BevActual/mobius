import { Extension } from '@tiptap/core';
import { OrderedList } from '@tiptap/extension-list';
import type { JSONContent, MarkdownToken } from '@tiptap/core';
import { numberedTokenizer } from '../../common/pages/list-read';

/**
 * A numbered list's own counting from Word (docx.rs `ListLabel`), kept on a comment line above it in the page, one
 * label per level from the outside in:
 *
 *     <!-- list: A. (i) a) -->
 *     3. Gamma
 *        1. Inner
 *
 * The page keeps plain numbers so every Markdown reader still sees a list. Docs shows each level counting by its
 * label (letters, Roman numerals) and writes the line back above the list, so the Word copy counts the same way.
 */
const COMMENT = /^<!-- list: ([^\n]*?) -->[ \t]*\n(?=[ \t]*\d{1,9}[.)][ \t])/;

/** How a label's level counts in CSS terms, or null for plain numbers. */
export function countingOf(label: string | undefined): string | null {
  const mark = (label ?? '').replace(/[^0-9A-Za-z]/g, '');
  return ({ a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' } as Record<string, string>)[mark] ?? null;
}

/** The labels in a look, outermost first. */
export const lookLabels = (look: unknown): string[] => (typeof look === 'string' ? look.trim().split(/\s+/).filter(Boolean) : []);

const atTop = (ctx: { parentType?: unknown } | undefined): boolean => !ctx?.parentType || ctx.parentType === 'doc' || (ctx.parentType as { name?: string }).name === 'doc';

type Render = (node: JSONContent, h: unknown, ctx: unknown) => string;
const base = (OrderedList.config as unknown as { renderMarkdown: Render }).renderMarkdown;

/** Docs' numbered list: TipTap's, with its look kept and each level shown counting by its label. */
export const DocOrderedList = OrderedList.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      look: {
        default: null as string | null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-look'),
        renderHTML: (attrs: { look?: unknown }) => (typeof attrs.look === 'string' ? { 'data-look': attrs.look } : {}),
      },
      // Shown only: kept apart from TipTap's own `type`, which would write letters in place of the page's numbers.
      counting: {
        default: null as string | null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-counting'),
        renderHTML: (attrs: { counting?: unknown }) => (typeof attrs.counting === 'string' ? { 'data-counting': attrs.counting } : {}),
      },
    };
  },
  markdownTokenizer: numberedTokenizer,
  renderMarkdown: (node, h, ctx) => {
    const text = base(node, h, ctx);
    const look = node.attrs?.look;
    return typeof look === 'string' && look.trim() && atTop(ctx as { parentType?: unknown }) ? `<!-- list: ${look.trim()} -->\n${text.replace(/^\n+/, '')}` : text;
  },
});

/** Gives the list and the numbered lists inside it the counting of their level. */
function withCounting(node: JSONContent, labels: string[], depth = 0): JSONContent {
  const own = node.type === 'orderedList';
  const content = node.content?.map((child) => withCounting(child, labels, own ? depth + 1 : depth));
  const attrs = own ? { ...node.attrs, counting: countingOf(labels[depth]) } : node.attrs;
  return { ...node, ...(attrs ? { attrs } : {}), ...(content ? { content } : {}) };
}

/** The list under the comment: its lines, up to a line after a blank one that is neither indented nor an item. */
export function listBlock(src: string): string {
  const lines = src.split('\n');
  let end = 0;
  let blank = false;
  for (const line of lines) {
    if (!line.trim()) { blank = true; end += line.length + 1; continue; }
    const item = /^[ \t]*(?:\d{1,9}[.)]|[-*+])[ \t]/.test(line);
    if (blank && !item && !/^[ \t]/.test(line)) break;
    if (!blank && end > 0 && !item && !/^[ \t]/.test(line) && /^(#|>|```|\||<!--)/.test(line)) break;
    blank = false;
    end += line.length + 1;
  }
  return src.slice(0, Math.min(end, src.length)).replace(/\n+$/, '\n');
}

/** Reads the comment line with the list under it. */
export const DocListLook = Extension.create({
  name: 'docListLook',
  markdownTokenName: 'docListLook',
  parseMarkdown: (token, helpers) => {
    const nodes = helpers.parseChildren((token.tokens ?? []) as MarkdownToken[]);
    const labels = lookLabels(token.look);
    let done = false;
    return nodes.map((n) => {
      if (done || n.type !== 'orderedList') return n;
      done = true;
      const counted = withCounting(n, labels);
      return { ...counted, attrs: { ...counted.attrs, look: token.look } };
    });
  },
  markdownTokenizer: {
    name: 'docListLook',
    level: 'block',
    start: (src: string) => src.indexOf('<!-- list: '),
    tokenize: (src, _tokens, lexer) => {
      const head = COMMENT.exec(src);
      if (!head) return undefined;
      const block = listBlock(src.slice(head[0].length));
      if (!block.trim()) return undefined;
      return { type: 'docListLook', raw: head[0] + block, look: head[1], tokens: lexer.blockTokens(block) };
    },
  },
});
