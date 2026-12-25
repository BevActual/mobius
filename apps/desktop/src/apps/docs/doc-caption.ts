/**
 * Captions (docs/design/docs.md): "Figure 1: …" under a picture, "Table 2: …" over a table. Docs numbers them in
 * order down the page and numbers them again as they move, as Word does. In the file a caption is its words under a
 * comment line, with its number, so any Markdown reader shows it as written:
 *
 *     <!-- caption -->
 *     Figure 1: The team in Lisbon
 *
 * In Word it is Word's own Caption style with the number in a SEQ field (crates/mobius-workspace/src/docx.rs).
 */
import { Node, mergeAttributes, type JSONContent, type MarkdownToken } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';

export type CaptionKind = 'Figure' | 'Table' | 'Equation';
export const CAPTION_KINDS: readonly CaptionKind[] = ['Figure', 'Table', 'Equation'];
const isKind = (v: unknown): v is CaptionKind => CAPTION_KINDS.includes(v as CaptionKind);

/** The comment line and the caption's first words: its kind and number, then the rest. */
const CAPTION = /^<!-- caption -->[ \t]*\n(Figure|Table|Equation) (\d+)(?::|\.)?[ \t]?/;

/** Each caption's number, counted down the page by kind. */
export function captionNumbers(doc: PmNode): Map<number, number> {
  const count = new Map<string, number>();
  const at = new Map<number, number>();
  doc.descendants((n, pos) => {
    if (n.type.name !== 'caption') return true;
    const kind = String(n.attrs.kind);
    const next = (count.get(kind) ?? 0) + 1;
    count.set(kind, next);
    at.set(pos, next);
    return false;
  });
  return at;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    caption: {
      /** A caption for the picture or table at the caret: under a picture, over a table, else under this paragraph. */
      insertCaption: (kind?: CaptionKind) => ReturnType;
    };
  }
}

const numbering = new PluginKey('captionNumbers');

/** Keeps each caption's number in step with its place down the page, outside undo. */
export function captionNumbering(): Plugin {
  return new Plugin({
    key: numbering,
    appendTransaction: (trs, _old, state) => {
      if (!trs.some((t) => t.docChanged)) return null;
      const tr = state.tr;
      for (const [pos, n] of captionNumbers(state.doc)) {
        const node = state.doc.nodeAt(pos);
        if (node && node.attrs.number !== n) tr.setNodeMarkup(pos, undefined, { ...node.attrs, number: n });
      }
      return tr.docChanged ? tr.setMeta('addToHistory', false) : null;
    },
  });
}

export const DocCaption = Node.create({
  name: 'caption',
  group: 'block',
  content: 'inline*',
  defining: true,
  addAttributes: () => ({
    kind: { default: 'Figure', parseHTML: (el) => (isKind(el.dataset.kind) ? el.dataset.kind : 'Figure') },
    // Kept up to date down the page (the plugin below), so the file says what the page shows.
    number: { default: 1, parseHTML: (el) => Number(el.dataset.number) || 1, renderHTML: () => ({}) },
  }),
  parseHTML: () => [{ tag: 'p[data-caption]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['p', mergeAttributes(HTMLAttributes, {
    'data-caption': '', 'data-kind': String(node.attrs.kind), 'data-number': String(node.attrs.number), class: 'doc-caption',
    'data-label': `${String(node.attrs.kind)} ${String(node.attrs.number)}: `,
  }), 0],
  addProseMirrorPlugins: () => [captionNumbering()],
  addCommands() {
    return {
      insertCaption: (kind) => ({ state, chain }) => {
        const { selection } = state;
        const picked = (selection as { node?: PmNode }).node;
        const $from = selection.$from;
        // A table: the caption goes over it, as Word puts a table's.
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === 'table') {
            const at = $from.before(d);
            return chain().insertContentAt(at, { type: this.name, attrs: { kind: kind ?? 'Table' } }).setTextSelection(at + 1).run();
          }
        }
        // A picture, or the paragraph the caret is in: the caption goes under it.
        const after = picked ? selection.to : $from.depth > 0 ? $from.after(1) : selection.to;
        return chain().insertContentAt(after, { type: this.name, attrs: { kind: kind ?? 'Figure' } }).setTextSelection(after + 1).run();
      },
    };
  },
  markdownTokenName: 'caption',
  parseMarkdown: (token, helpers) => {
    const t = token as MarkdownToken & { kind?: CaptionKind; number?: number };
    return { type: 'caption', attrs: { kind: t.kind ?? 'Figure', number: t.number ?? 1 }, content: helpers.parseInline((t.tokens ?? []) as MarkdownToken[]) } as JSONContent;
  },
  renderMarkdown: (node, h) => {
    const words = h.renderChildren((node.content ?? []) as JSONContent[]);
    return `<!-- caption -->\n${String(node.attrs?.kind ?? 'Figure')} ${String(node.attrs?.number ?? 1)}: ${words}`;
  },
  markdownTokenizer: {
    name: 'caption',
    level: 'block',
    start: (src: string) => src.indexOf('<!-- caption -->'),
    tokenize: (src, _tokens, lexer) => {
      const head = CAPTION.exec(src);
      if (!head) return undefined;
      const rest = /^[^\n]*(?:\n(?![ \t]*(?:\n|$))[^\n]+)*/.exec(src.slice(head[0].length))?.[0] ?? '';
      const raw = head[0] + rest + (src.slice(head[0].length + rest.length).startsWith('\n') ? '\n' : '');
      return { type: 'caption', raw, kind: head[1] as CaptionKind, number: Number(head[2]), tokens: lexer.inlineTokens(rest.replace(/\n/g, ' ')) };
    },
  },
});
