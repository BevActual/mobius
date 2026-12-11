import { Extension } from '@tiptap/core';
import { Table, TableKit } from '@tiptap/extension-table';
import type { JSONContent, MarkdownToken } from '@tiptap/core';

/**
 * A table's own look from Word (docx.rs `TableLook`), kept on a comment line above it in the page:
 *
 *     <!-- table: widths 19 51 29; style GridTable4-Accent1 -->
 *     | Item | What | Cost |
 *
 * The editor keeps the line with the table (its `look`), shows the widths, and writes the line back above it, so a
 * table from Word goes back to Word in its own widths and style. Other Markdown readers pass over the comment.
 */
const COMMENT = /^<!-- table: ([^\n]*?) -->[ \t]*\n(?=[ \t]*\|)/;

/** The column widths in a look, as shares of the table (percent); empty when it gives none. */
export function lookWidths(look: unknown): number[] {
  if (typeof look !== 'string') return [];
  const part = look.split(';').map((p) => p.trim()).find((p) => p.startsWith('widths '));
  return part ? part.slice(7).split(/\s+/).map(Number).filter((n) => Number.isFinite(n) && n > 0 && n <= 100) : [];
}

const atTop = (ctx: { parentType?: unknown } | undefined): boolean => !ctx?.parentType || ctx.parentType === 'doc' || (ctx.parentType as { name?: string }).name === 'doc';

type Render = (node: JSONContent, h: unknown, ctx: unknown) => string;
const base = (Table.config as unknown as { renderMarkdown: Render }).renderMarkdown;

/** Docs' table: the kit's, with its look kept and its widths shown as the columns' shares of the page. */
export const DocTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      look: {
        default: null as string | null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-look'),
        renderHTML: (attrs: { look?: unknown }) => (typeof attrs.look === 'string' ? { 'data-look': attrs.look } : {}),
      },
    };
  },
  renderHTML({ node, HTMLAttributes }) {
    const widths = lookWidths(node.attrs.look);
    const sum = widths.reduce((a, b) => a + b, 0) || 1;
    const cols: [string, Record<string, string>][] = widths.map((w) => ['col', { style: `width: ${((w / sum) * 100).toFixed(2)}%` }]);
    const attrs = { ...HTMLAttributes, ...(widths.length ? { style: 'width: 100%; table-layout: fixed' } : {}) };
    return widths.length ? ['table', attrs, ['colgroup', {}, ...cols], ['tbody', 0]] : ['table', attrs, ['tbody', 0]];
  },
  renderMarkdown: (node, h, ctx) => {
    const text = base(node, h, ctx);
    const look = node.attrs?.look;
    return typeof look === 'string' && look.trim() && atTop(ctx as { parentType?: unknown }) ? `<!-- table: ${look.trim()} -->\n${text.replace(/^\n+/, '')}` : text;
  },
});

/** The kit with Docs' table in place of its own. */
export const DocTableKit = [TableKit.configure({ table: false }), DocTable];

/** About the width of a page's text in Docs, in pixels: a look's shares become each column's width on it. */
const PAGE_PX = 680;

/** Gives each cell its column's width from the look (the table's view draws its columns from them). */
function withWidths(table: JSONContent): JSONContent {
  const widths = lookWidths(table.attrs?.look);
  const sum = widths.reduce((a, b) => a + b, 0);
  if (!sum) return table;
  return {
    ...table,
    content: (table.content ?? []).map((row) => {
      if ((row.content ?? []).length !== widths.length) return row;
      return { ...row, content: (row.content ?? []).map((cell, i) => ({ ...cell, attrs: { ...cell.attrs, colwidth: [Math.round((widths[i]! / sum) * PAGE_PX)] } })) };
    }),
  };
}

/** Reads the comment line with the table under it. */
export const DocTableLook = Extension.create({
  name: 'docTableLook',
  markdownTokenName: 'docTableLook',
  parseMarkdown: (token, helpers) => {
    const nodes = helpers.parseChildren((token.tokens ?? []) as MarkdownToken[]);
    return nodes.map((n) => (n.type === 'table' ? withWidths({ ...n, attrs: { ...n.attrs, look: token.look } }) : n));
  },
  markdownTokenizer: {
    name: 'docTableLook',
    level: 'block',
    start: (src: string) => src.indexOf('<!-- table: '),
    tokenize: (src, _tokens, lexer) => {
      const head = COMMENT.exec(src);
      if (!head) return undefined;
      const rest = src.slice(head[0].length);
      // The table under it runs to the first line that isn't a row.
      const block = /^(?:[ \t]*\|[^\n]*(?:\n|$))+/.exec(rest)?.[0] ?? '';
      if (!block.trim()) return undefined;
      return { type: 'docTableLook', raw: head[0] + block, look: head[1], tokens: lexer.blockTokens(block) };
    },
  },
});
