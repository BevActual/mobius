import { Extension } from '@tiptap/core';
import { Table, TableKit, TableRow } from '@tiptap/extension-table';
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

/** Each row's fill in a look (`fills 1F4E79 - F2F2F2`), as `#rrggbb` or null, top to bottom. */
export function lookFills(look: unknown): (string | null)[] {
  if (typeof look !== 'string') return [];
  const part = look.split(';').map((p) => p.trim()).find((p) => p.startsWith('fills '));
  return part ? part.slice(6).split(/\s+/).slice(0, 500).map((f) => (/^[0-9a-f]{6}$/i.test(f) ? `#${f.toUpperCase()}` : null)) : [];
}

/** The look with its fills part made from the rows' own fills (so added or removed rows keep theirs). */
export function withRowFills(look: unknown, fills: readonly (string | null)[]): string | null {
  const parts = (typeof look === 'string' ? look.split(';') : []).map((p) => p.trim()).filter((p) => p && !p.startsWith('fills '));
  const kept = [...fills];
  while (kept.length && !kept[kept.length - 1]) kept.pop();
  if (kept.length) {
    const fillsPart = `fills ${kept.map((f) => (f ? f.replace('#', '').toUpperCase() : '-')).join(' ')}`;
    // Word's order: widths, style, fills, borders.
    const at = parts.findIndex((p) => p.startsWith('borders '));
    parts.splice(at < 0 ? parts.length : at, 0, fillsPart);
  }
  return parts.length ? parts.join('; ') : null;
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
    const look = withRowFills(node.attrs?.look, (node.content ?? []).map((row) => (typeof row.attrs?.fill === 'string' ? row.attrs.fill : null)));
    return typeof look === 'string' && look.trim() && atTop(ctx as { parentType?: unknown }) ? `<!-- table: ${look.trim()} -->\n${text.replace(/^\n+/, '')}` : text;
  },
});

/** Whether words on this fill read better light, as Word's automatic colour turns white on a dark fill. */
export function darkFill(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.18;
}

/** A row with its own fill from Word, drawn behind its cells (its words light on a dark fill, as in Word). */
export const DocTableRow = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      fill: {
        default: null as string | null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-fill'),
        renderHTML: (attrs: { fill?: unknown }) => (typeof attrs.fill === 'string' && /^#[0-9A-F]{6}$/i.test(attrs.fill)
          ? { 'data-fill': attrs.fill, ...(darkFill(attrs.fill) ? { 'data-dark': '' } : {}), style: `--row-fill: ${attrs.fill}` }
          : {}),
      },
    };
  },
});

/** The kit with Docs' table and rows in place of its own. */
export const DocTableKit = [TableKit.configure({ table: false, tableRow: false }), DocTable, DocTableRow];

/** About the width of a page's text in Docs, in pixels: a look's shares become each column's width on it. */
const PAGE_PX = 680;

/** Gives each row its fill from the look. */
function withFills(table: JSONContent): JSONContent {
  const fills = lookFills(table.attrs?.look);
  if (!fills.some(Boolean)) return table;
  return { ...table, content: (table.content ?? []).map((row, i) => (fills[i] ? { ...row, attrs: { ...row.attrs, fill: fills[i] } } : row)) };
}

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
    return nodes.map((n) => (n.type === 'table' ? withFills(withWidths({ ...n, attrs: { ...n.attrs, look: token.look } })) : n));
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
