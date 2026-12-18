/**
 * A watermark (docs/design/docs.md): faint words across every page, such as DRAFT or CONFIDENTIAL. It belongs to the
 * document, so it is kept in its file as one line at the end, `<!-- watermark: DRAFT -->`, as
 * `crates/mobius-workspace/src/docx.rs` reads and writes it; in Word it is Word's own watermark, behind the text in
 * the header. In the page it is drawn behind the words; on paper and in PDFs it is on every page.
 */
import { Node } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';

const LINE = /^<!--\s*watermark:\s*([^\n]*?)\s*-->[ \t]*(?:\n|$)/i;
/** As Word lets you pick them in Design › Watermark. */
export const WATERMARKS = ['DRAFT', 'CONFIDENTIAL', 'DO NOT COPY', 'SAMPLE'] as const;
const MOST = 80;

/** The words as kept: one line, at most 80 characters, no `--` (which would end the comment). */
export function cleanWatermark(words: string): string {
  return words.replace(/[\r\n]+/g, ' ').replace(/-{2,}/g, '–').trim().slice(0, MOST);
}

export const watermarkLine = (words: string) => `<!-- watermark: ${cleanWatermark(words)} -->`;

export function parseWatermark(line: string): string | null {
  const m = LINE.exec(line.trim() + '\n');
  const words = m ? cleanWatermark(m[1] ?? '') : '';
  return words || null;
}

/** The document's watermark, if it has one. */
export function watermarkOf(doc: PmNode): string | null {
  let found: string | null = null;
  doc.descendants((n) => {
    if (found !== null) return false;
    if (n.type.name === 'watermark') found = String(n.attrs.words ?? '') || null;
    return n.isBlock && n.type.name !== 'watermark';
  });
  return found;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    watermark: { setWatermark: (words: string | null) => ReturnType };
  }
}

export const DocWatermark = Node.create({
  name: 'watermark',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes: () => ({ words: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-watermark]', getAttrs: (el) => ({ words: (el as HTMLElement).dataset.watermark ?? '' }) }],
  renderHTML: ({ node }) => {
    const words = String(node.attrs.words ?? '');
    return ['div', { 'data-watermark': words, class: 'doc-watermark', contenteditable: 'false' },
      ['span', { class: 'doc-watermark-chip' }, `Watermark: ${words}`],
      ['span', { class: 'doc-watermark-words', 'aria-hidden': 'true' }, words]];
  },
  renderText: () => '',
  addCommands() {
    return {
      // One watermark a document, kept at its end.
      setWatermark: (words) => ({ tr, state, dispatch }) => {
        const clean = words === null ? '' : cleanWatermark(words);
        const found: { pos: number; size: number }[] = [];
        state.doc.descendants((n, pos) => {
          if (n.type.name === this.name) found.push({ pos, size: n.nodeSize });
          return n.type.name !== this.name;
        });
        if (!dispatch) return true;
        for (const f of found.reverse()) tr.delete(tr.mapping.map(f.pos), tr.mapping.map(f.pos + f.size));
        if (clean) tr.insert(tr.doc.content.size, this.type.create({ words: clean }));
        dispatch(tr);
        return true;
      },
    };
  },
  markdownTokenName: 'watermark',
  parseMarkdown: (token, helpers) => helpers.createNode('watermark', { words: (token as { words?: string }).words ?? '' }),
  renderMarkdown: (node) => watermarkLine(String(node.attrs?.words ?? '')),
  markdownTokenizer: {
    name: 'watermark',
    level: 'block',
    start: (src: string) => src.search(/^<!--\s*watermark:/im),
    tokenize: (src: string) => {
      const m = LINE.exec(src);
      const words = m ? cleanWatermark(m[1] ?? '') : '';
      return m && words ? { type: 'watermark', raw: m[0], words } : undefined;
    },
  },
});
